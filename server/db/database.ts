import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { extractCardAssetIds } from '../../shared/card-assets.js';

export interface DbMigration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

export interface OpenDatabaseOptions {
  /** Directory for pre-migration SQLite backups. Defaults to `<dirname(dbPath)>/backups/db` for file-backed DBs. */
  backupDir?: string;
  /** Maximum number of DB backups to retain (default: 10). Set <= 0 to disable pruning. */
  maxBackups?: number;
  /** Optional override for testing custom migration chains. */
  migrations?: readonly DbMigration[];
}

export interface BackupDatabaseOptions {
  backupDir?: string;
  version?: number;
  maxBackups?: number;
}

export interface DbBackupInfo {
  filename: string;
  path: string;
  version: number;
  sizeBytes: number;
  createdAt: string;
}

export const DEFAULT_MAX_DB_BACKUPS = 10;

const BACKUP_FILE_RE = /^data-v(\d+)-(\d{8}-\d{6}(?:-\d{3})?)(?:-(\d+))?\.db$/;

export const MIGRATIONS: readonly DbMigration[] = [
  {
    version: 1,
    name: 'baseline_v1_schema',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS assets (
          id TEXT PRIMARY KEY,
          filename TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          width INTEGER NOT NULL,
          height INTEGER NOT NULL,
          size_bytes INTEGER NOT NULL,
          storage_path TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS reading_notes (
          id TEXT PRIMARY KEY,
          source TEXT NOT NULL DEFAULT 'kobo',
          source_id TEXT UNIQUE,
          source_device_key TEXT,
          type TEXT NOT NULL CHECK (type IN ('highlight', 'note', 'dogear')),
          book_title TEXT NOT NULL DEFAULT '',
          author TEXT NOT NULL DEFAULT '',
          chapter_title TEXT NOT NULL DEFAULT '',
          chapter_progress INTEGER,
          quote_text TEXT NOT NULL DEFAULT '',
          annotation TEXT NOT NULL DEFAULT '',
          tags_json TEXT NOT NULL DEFAULT '[]',
          starred INTEGER NOT NULL DEFAULT 0,
          highlighted_at TEXT NOT NULL,
          imported_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_reading_notes_book ON reading_notes(book_title, highlighted_at DESC);
        CREATE INDEX IF NOT EXISTS idx_reading_notes_highlighted ON reading_notes(highlighted_at DESC);

        CREATE TABLE IF NOT EXISTS cards (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL CHECK (kind IN ('library', 'memo')),
          template_id TEXT NOT NULL,
          title TEXT NOT NULL,
          tags_json TEXT NOT NULL DEFAULT '[]',
          data_json TEXT NOT NULL,
          notes_markdown TEXT NOT NULL DEFAULT '',
          asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
          in_deck INTEGER NOT NULL DEFAULT 0,
          deck_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          last_printed_at TEXT,
          source_note_id TEXT REFERENCES reading_notes(id) ON DELETE SET NULL,
          pinned INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_cards_kind_updated ON cards(kind, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_cards_deck ON cards(in_deck, deck_order ASC);

        CREATE TABLE IF NOT EXISTS deployments (
          id TEXT PRIMARY KEY,
          device_key TEXT NOT NULL,
          device_name TEXT NOT NULL,
          mode TEXT NOT NULL CHECK (mode IN ('single', 'deck')),
          card_ids_json TEXT NOT NULL,
          files_json TEXT NOT NULL,
          deployed_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_deployments_device ON deployments(device_key, deployed_at DESC);

        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);

      // 向後相容遷移：既有 v0.1.0 或早期資料庫可能缺少 source_note_id 或 pinned 欄位
      const cardCols = db.prepare('PRAGMA table_info(cards)').all() as Array<{ name: string }>;
      if (!cardCols.some((c) => c.name === 'source_note_id')) {
        db.exec('ALTER TABLE cards ADD COLUMN source_note_id TEXT REFERENCES reading_notes(id) ON DELETE SET NULL;');
      }
      if (!cardCols.some((c) => c.name === 'pinned')) {
        db.exec('ALTER TABLE cards ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;');
      }
      db.exec('CREATE INDEX IF NOT EXISTS idx_cards_pinned ON cards(pinned, updated_at DESC);');
    },
  },
  {
    version: 2,
    name: 'add_card_assets_table',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS card_assets (
          card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
          asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
          PRIMARY KEY (card_id, asset_id)
        );

        CREATE INDEX IF NOT EXISTS idx_card_assets_asset ON card_assets(asset_id);
      `);

      // 回填既有卡片的單圖（cards.asset_id）與自由版型多圖積木（data_json.blocks）關聯
      const rows = db.prepare('SELECT id, asset_id, data_json FROM cards').all() as Array<{
        id: string;
        asset_id: string | null;
        data_json: string;
      }>;
      const linkStmt = db.prepare(
        `INSERT OR IGNORE INTO card_assets (card_id, asset_id)
         SELECT ?, id FROM assets WHERE id = ?`,
      );

      for (const row of rows) {
        let parsedData: Record<string, unknown> | null = null;
        try {
          const parsed = JSON.parse(row.data_json || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            parsedData = parsed as Record<string, unknown>;
          }
        } catch {
          parsedData = null;
        }

        const assetIds = extractCardAssetIds({
          assetId: row.asset_id,
          data: parsedData,
        });
        for (const assetId of assetIds) {
          linkStmt.run(row.id, assetId);
        }
      }
    },
  },
];

export const CURRENT_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export function getDatabaseVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined;
  return typeof row?.user_version === 'number' ? row.user_version : 0;
}

export function openDatabase(dbPath: string, options: OpenDatabaseOptions = {}): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  try {
    migrateSchema(db, dbPath, options);
  } catch (err) {
    db.close();
    throw err;
  }

  return db;
}

export function backupDatabase(
  db: DatabaseSync,
  dbPath: string,
  options: BackupDatabaseOptions = {},
): DbBackupInfo | null {
  if (!isFileBackedDb(dbPath) || !existsSync(dbPath)) {
    return null;
  }

  const backupDir = options.backupDir ?? join(dirname(dbPath), 'backups', 'db');
  const version = options.version ?? getDatabaseVersion(db);
  const maxBackups = options.maxBackups ?? DEFAULT_MAX_DB_BACKUPS;

  mkdirSync(backupDir, { recursive: true });

  // 先將 WAL 變更刷回主資料庫檔並截斷 WAL，確保單一 .db 備份檔完整自洽
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');

  const now = new Date();
  const stamp = formatBackupTimestamp(now);
  let filename = `data-v${version}-${stamp}.db`;
  let destPath = join(backupDir, filename);
  let seq = 1;
  while (existsSync(destPath)) {
    filename = `data-v${version}-${stamp}-${String(seq).padStart(2, '0')}.db`;
    destPath = join(backupDir, filename);
    seq += 1;
  }

  const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    copyFileSync(dbPath, tmpPath);
    renameSync(tmpPath, destPath);
  } catch (err) {
    rmSync(tmpPath, { force: true });
    throw err;
  }

  if (maxBackups > 0) {
    pruneDatabaseBackups(backupDir, maxBackups, filename);
  }

  const st = statSync(destPath);
  return {
    filename,
    path: destPath,
    version,
    sizeBytes: st.size,
    createdAt: st.mtime.toISOString(),
  };
}

export function listDatabaseBackups(backupDir: string): DbBackupInfo[] {
  if (!existsSync(backupDir)) {
    return [];
  }

  const entries: Array<DbBackupInfo & { timestamp: string; seq: number; mtimeMs: number }> = [];
  for (const filename of readdirSync(backupDir)) {
    const match = BACKUP_FILE_RE.exec(filename);
    if (!match) continue;

    const fullPath = join(backupDir, filename);
    let st;
    try {
      st = statSync(fullPath);
    } catch {
      continue;
    }
    if (!st.isFile()) continue;

    entries.push({
      filename,
      path: fullPath,
      version: Number(match[1]),
      sizeBytes: st.size,
      createdAt: st.mtime.toISOString(),
      timestamp: match[2],
      seq: match[3] ? Number(match[3]) : 0,
      mtimeMs: st.mtimeMs,
    });
  }

  entries.sort((a, b) => {
    const tsCmp = b.timestamp.localeCompare(a.timestamp);
    if (tsCmp !== 0) return tsCmp;
    if (b.seq !== a.seq) return b.seq - a.seq;
    return b.mtimeMs - a.mtimeMs;
  });

  return entries.map(({ filename, path, version, sizeBytes, createdAt }) => ({
    filename,
    path,
    version,
    sizeBytes,
    createdAt,
  }));
}

function migrateSchema(db: DatabaseSync, dbPath: string, options: OpenDatabaseOptions): void {
  const migrations = options.migrations ?? MIGRATIONS;
  validateMigrations(migrations);

  const targetVersion = migrations.length > 0 ? migrations[migrations.length - 1].version : 0;
  const currentVersion = getDatabaseVersion(db);

  if (currentVersion > targetVersion) {
    throw new Error(
      `資料庫版本（v${currentVersion}）高於目前應用程式支援的版本（v${targetVersion}），請升級 eink-board 後再開啟。`,
    );
  }

  if (currentVersion === targetVersion) {
    return;
  }

  // 僅於既有資料庫升級時自動備份（全新空庫不留下 0-byte 備份）
  if (isFileBackedDb(dbPath) && (currentVersion > 0 || hasExistingUserTables(db))) {
    backupDatabase(db, dbPath, {
      backupDir: options.backupDir,
      version: currentVersion,
      maxBackups: options.maxBackups,
    });
  }

  for (const migration of migrations) {
    if (migration.version <= currentVersion) continue;

    db.exec('BEGIN IMMEDIATE;');
    try {
      migration.up(db);
      db.exec(`PRAGMA user_version = ${migration.version};`);
      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore secondary rollback failure
      }
      throw new Error(
        `資料庫遷移至 v${migration.version}（${migration.name}）失敗：${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }
  }
}

function validateMigrations(migrations: readonly DbMigration[]): void {
  let prev = 0;
  for (const m of migrations) {
    if (!Number.isInteger(m.version) || m.version <= prev) {
      throw new Error(`無效的資料庫遷移版本序列：${m.version}（前一個版本為 ${prev}）`);
    }
    prev = m.version;
  }
}

function hasExistingUserTables(db: DatabaseSync): boolean {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .get() as { count?: number } | undefined;
  return (row?.count ?? 0) > 0;
}

function isFileBackedDb(dbPath: string): boolean {
  return Boolean(dbPath) && dbPath !== ':memory:' && !dbPath.startsWith('file::memory:');
}

function formatBackupTimestamp(date: Date): string {
  const yyyy = String(date.getUTCFullYear()).padStart(4, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  const ms = String(date.getUTCMilliseconds()).padStart(3, '0');
  return `${yyyy}${mm}${dd}-${hh}${mi}${ss}-${ms}`;
}

function pruneDatabaseBackups(backupDir: string, maxBackups: number, keepFilename: string): void {
  const backups = listDatabaseBackups(backupDir);
  if (backups.length <= maxBackups) return;

  const hasKeep = backups.some((b) => b.filename === keepFilename);
  let remainingOtherSlots = hasKeep ? Math.max(0, maxBackups - 1) : maxBackups;

  for (const item of backups) {
    if (item.filename === keepFilename) {
      continue;
    }
    if (remainingOtherSlots > 0) {
      remainingOtherSlots -= 1;
      continue;
    }
    rmSync(item.path, { force: true });
  }
}

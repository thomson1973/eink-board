import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, it } from 'node:test';
import sharp from 'sharp';
import { resolveAppPaths } from '../server/config/paths.js';
import { createAppContext } from '../server/context.js';
import { AssetsRepo } from '../server/db/assets.repo.js';
import { CardsRepo } from '../server/db/cards.repo.js';
import {
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  backupDatabase,
  getDatabaseVersion,
  listDatabaseBackups,
  openDatabase,
} from '../server/db/database.js';
import { KOBO_MODELS_BY_CODE } from '../server/device/kobo-models.js';
import { TEMPLATE_PLUGINS } from '../server/templates/registry.js';

/**
 * 凍結的 v0.1.0 SQLite DDL（對應 git tag v0.1.0 的 server/db/database.ts）：
 * - 無 PRAGMA user_version（預設為 0）
 * - cards 含 source_note_id，但尚未有 pinned 欄位與 idx_cards_pinned 索引
 */
const FROZEN_V010_SCHEMA_SQL = `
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
    last_printed_at TEXT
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

  ALTER TABLE cards ADD COLUMN source_note_id TEXT REFERENCES reading_notes(id) ON DELETE SET NULL;
`;

async function createSamplePng(r: number, g: number, b: number): Promise<{ buf: Buffer; id: string }> {
  const buf = await sharp({
    create: { width: 120, height: 160, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
  const id = createHash('sha256').update(buf).digest('hex').slice(0, 16);
  return { buf, id };
}

describe('SQLite Versioned Migration, Backup & Asset Path Portability', () => {
  const tempDirs: string[] = [];

  function makeTmpDir(prefix = 'eink-board-mig-test-'): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('upgrades a frozen v0.1.0 database losslessly, creates a standalone pre-migration backup, and renders legacy cards', async () => {
    const tmpHome = makeTmpDir();
    const paths = resolveAppPaths(tmpHome);

    const posixImg = await createSamplePng(180, 180, 180);
    const winImg = await createSamplePng(90, 110, 130);
    writeFileSync(join(paths.assetsDir, `${posixImg.id}.png`), posixImg.buf);
    writeFileSync(join(paths.assetsDir, `${winImg.id}.png`), winImg.buf);

    // 1. 以凍結 v0.1.0 schema 建立舊版資料庫並寫入各表測試資料（模擬跨機搬移後的失效絕對路徑）
    const legacyDb = new DatabaseSync(paths.dbPath);
    legacyDb.exec('PRAGMA journal_mode = WAL;');
    legacyDb.exec('PRAGMA foreign_keys = ON;');
    legacyDb.exec(FROZEN_V010_SCHEMA_SQL);

    const ts = '2026-01-15T08:00:00.000Z';
    legacyDb
      .prepare(
        `INSERT INTO assets (id, filename, mime_type, width, height, size_bytes, storage_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        posixImg.id,
        'legacy-mac.png',
        'image/png',
        120,
        160,
        posixImg.buf.length,
        `/Users/previous-owner/.eink-board/assets/${posixImg.id}.png`,
        ts,
      );
    legacyDb
      .prepare(
        `INSERT INTO assets (id, filename, mime_type, width, height, size_bytes, storage_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        winImg.id,
        'legacy-win.png',
        'image/png',
        120,
        160,
        winImg.buf.length,
        `C:\\Users\\previous-owner\\.eink-board\\assets\\${winImg.id}.png`,
        ts,
      );

    legacyDb
      .prepare(
        `INSERT INTO reading_notes
          (id, source, source_id, source_device_key, type, book_title, author, chapter_title,
           chapter_progress, quote_text, annotation, tags_json, starred, highlighted_at, imported_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'note-v010-1',
        'kobo',
        'kobo-bm-001',
        'kobo-clara-2e-0001',
        'highlight',
        '活版印刷入門',
        '張三',
        '第一章',
        25,
        '紙張與墨色的呼吸感，來自克制的留白。',
        '非常適合做成待機書摘卡',
        JSON.stringify(['設計', '印刷']),
        1,
        ts,
        ts,
        ts,
      );

    const posterData = TEMPLATE_PLUGINS['gallery-poster'].meta.defaultData;
    const excerptData = TEMPLATE_PLUGINS['reading-excerpt'].meta.defaultData;
    const recipeData = TEMPLATE_PLUGINS['recipe-kitchen'].meta.defaultData;

    const insertCard = legacyDb.prepare(
      `INSERT INTO cards
        (id, kind, template_id, title, tags_json, data_json, notes_markdown, asset_id,
         in_deck, deck_order, created_at, updated_at, last_printed_at, source_note_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    insertCard.run(
      'card-v010-poster',
      'library',
      'gallery-poster',
      '舊版海報卡',
      JSON.stringify(['海報']),
      JSON.stringify({ ...posterData, title: '舊版海報卡' }),
      '舊版備註內容',
      posixImg.id,
      1,
      0,
      ts,
      ts,
      null,
      null,
    );
    insertCard.run(
      'card-v010-excerpt',
      'library',
      'reading-excerpt',
      '舊版書摘卡',
      JSON.stringify(['閱讀']),
      JSON.stringify({ ...excerptData, quote: '紙張與墨色的呼吸感，來自克制的留白。' }),
      '',
      null,
      1,
      1,
      ts,
      ts,
      null,
      'note-v010-1',
    );
    insertCard.run(
      'card-v010-memo',
      'memo',
      'recipe-kitchen',
      '舊版臨時食譜',
      JSON.stringify(['廚房']),
      JSON.stringify({ ...recipeData, title: '舊版臨時食譜' }),
      '備忘：鹽少許',
      winImg.id,
      0,
      0,
      ts,
      ts,
      null,
      null,
    );

    legacyDb
      .prepare(
        `INSERT INTO deployments (id, device_key, device_name, mode, card_ids_json, files_json, deployed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'dep-v010-1',
        'kobo-clara-2e-0001',
        'Kobo Clara 2E',
        'deck',
        JSON.stringify(['card-v010-poster', 'card-v010-excerpt']),
        JSON.stringify([{ name: '01-poster.png', size: 12345, sha256: 'abc123' }]),
        ts,
      );

    legacyDb.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('defaultDevice', 'clara-2e');

    // 確認升級前確實為 v0.1.0 狀態（user_version=0 且無 pinned 欄位）
    assert.equal(getDatabaseVersion(legacyDb), 0);
    const legacyCols = legacyDb.prepare('PRAGMA table_info(cards)').all() as Array<{ name: string }>;
    assert.equal(
      legacyCols.some((c) => c.name === 'pinned'),
      false,
    );
    legacyDb.close();

    // 2. 以新版 AppContext 開啟舊庫，應自動備份並無損升級至 CURRENT_SCHEMA_VERSION
    const ctx = await createAppContext({ homeDir: tmpHome, seed: false, startWatcher: false });
    try {
      assert.equal(getDatabaseVersion(ctx.db), CURRENT_SCHEMA_VERSION);

      // 驗證新增欄位、索引與 v2 card_assets 回填
      const upgradedCols = ctx.db.prepare('PRAGMA table_info(cards)').all() as Array<{ name: string }>;
      assert.equal(
        upgradedCols.some((c) => c.name === 'pinned'),
        true,
      );
      const indexes = ctx.db.prepare("PRAGMA index_list('cards')").all() as Array<{ name: string }>;
      assert.equal(
        indexes.some((i) => i.name === 'idx_cards_pinned'),
        true,
      );
      assert.deepEqual(ctx.cardsRepo.getAssetIds('card-v010-poster'), [posixImg.id]);
      assert.deepEqual(ctx.cardsRepo.getAssetIds('card-v010-memo'), [winImg.id]);
      assert.deepEqual(ctx.cardsRepo.getAssetIds('card-v010-excerpt'), []);

      // 驗證既有資料 100% 保留
      const cards = ctx.cardsRepo.list();
      assert.equal(cards.length, 3);
      for (const card of cards) {
        assert.equal(card.pinned, false);
      }

      const poster = ctx.cardsRepo.getById('card-v010-poster');
      assert.ok(poster);
      assert.equal(poster.assetId, posixImg.id);
      assert.equal(poster.notesMarkdown, '舊版備註內容');
      assert.equal(poster.inDeck, true);

      const excerpt = ctx.cardsRepo.getById('card-v010-excerpt');
      assert.ok(excerpt);
      assert.equal(excerpt.sourceNoteId, 'note-v010-1');

      const note = ctx.readingNotesRepo.getById('note-v010-1');
      assert.ok(note);
      assert.equal(note.bookTitle, '活版印刷入門');
      assert.equal(note.starred, true);

      const dep = ctx.deploymentsRepo.getLatestForDevice('kobo-clara-2e-0001');
      assert.ok(dep);
      assert.equal(dep.id, 'dep-v010-1');

      const setting = ctx.db.prepare('SELECT value FROM settings WHERE key = ?').get('defaultDevice') as
        | { value: string }
        | undefined;
      assert.equal(setting?.value, 'clara-2e');

      // 升級後可正常釘選舊卡
      const pinnedPoster = ctx.cardsRepo.update(poster.id, { pinned: true });
      assert.equal(pinnedPoster?.pinned, true);

      // 3. 驗證資產跨機路徑 fallback（POSIX 與 Windows 絕對路徑皆可解析至本機 assetsDir）
      const resolvedPosix = ctx.assetsRepo.getStoragePath(posixImg.id);
      assert.ok(resolvedPosix);
      assert.equal(resolvedPosix.path, join(paths.assetsDir, `${posixImg.id}.png`));

      const resolvedWin = ctx.assetsRepo.getStoragePath(winImg.id);
      assert.ok(resolvedWin);
      assert.equal(resolvedWin.path, join(paths.assetsDir, `${winImg.id}.png`));

      // 4. 驗證舊版卡片（含跨機遷移資產）可由 RenderEngine 無損渲染
      const clara2e = KOBO_MODELS_BY_CODE['386'];
      const renderedPoster = await ctx.renderEngine.render({
        templateId: 'gallery-poster',
        data: poster.data,
        device: clara2e,
        assetFilePath: resolvedPosix.path,
        assetCacheKey: posixImg.id,
        useCache: false,
      });
      assert.equal(renderedPoster.meta.pages, 1);
      assert.equal(renderedPoster.meta.overflow, false);
      const renderedMeta = await sharp(renderedPoster.pngBuffer).metadata();
      assert.equal(renderedMeta.width, 1072);
      assert.equal(renderedMeta.height, 1448);
      assert.equal(renderedMeta.channels, 1);

      const renderedExcerpt = await ctx.renderEngine.render({
        templateId: 'reading-excerpt',
        data: excerpt.data,
        device: clara2e,
        useCache: false,
      });
      assert.equal(renderedExcerpt.meta.pages, 1);
      assert.equal(renderedExcerpt.meta.overflow, false);

      // 5. 驗證升級前自動備份檔已產生且為完整獨立的舊版快照（WAL 已 checkpoint）
      const backups = listDatabaseBackups(paths.dbBackupsDir);
      assert.equal(backups.length, 1);
      assert.equal(backups[0].version, 0);
      assert.match(backups[0].filename, /^data-v0-\d{8}-\d{6}-\d{3}\.db$/);
      assert.ok(backups[0].sizeBytes > 0);

      // 將備份檔複製到孤立目錄（確保沒有伴隨的 -wal/-shm），驗證內容完整且為升級前結構
      const inspectDir = makeTmpDir('eink-board-backup-inspect-');
      const isolatedBackupPath = join(inspectDir, 'isolated-backup.db');
      copyFileSync(backups[0].path, isolatedBackupPath);

      const backupDb = new DatabaseSync(isolatedBackupPath, { readOnly: true });
      try {
        assert.equal(getDatabaseVersion(backupDb), 0);
        const backupCols = backupDb.prepare('PRAGMA table_info(cards)').all() as Array<{ name: string }>;
        assert.equal(
          backupCols.some((c) => c.name === 'pinned'),
          false,
          'Pre-migration backup must reflect schema before migration',
        );
        const cardCount = backupDb.prepare('SELECT COUNT(*) AS count FROM cards').get() as { count: number };
        assert.equal(cardCount.count, 3);
        const noteCount = backupDb.prepare('SELECT COUNT(*) AS count FROM reading_notes').get() as { count: number };
        assert.equal(noteCount.count, 1);
      } finally {
        backupDb.close();
      }
    } finally {
      ctx.close();
    }

    // 6. 再次開啟已升級的資料庫應為冪等，不應重複產生新備份
    const reopened = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });
    try {
      assert.equal(getDatabaseVersion(reopened), CURRENT_SCHEMA_VERSION);
      assert.equal(listDatabaseBackups(paths.dbBackupsDir).length, 1);
    } finally {
      reopened.close();
    }
  });

  it('does not create an empty backup on brand-new database initialization and supports :memory:', () => {
    const tmpHome = makeTmpDir();
    const paths = resolveAppPaths(tmpHome);

    const db = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });
    try {
      assert.equal(getDatabaseVersion(db), CURRENT_SCHEMA_VERSION);
      assert.equal(listDatabaseBackups(paths.dbBackupsDir).length, 0);
    } finally {
      db.close();
    }

    const memDb = openDatabase(':memory:');
    try {
      assert.equal(getDatabaseVersion(memDb), CURRENT_SCHEMA_VERSION);
    } finally {
      memDb.close();
    }
  });

  it('handles pre-M2-1 database that already has pinned column idempotently', () => {
    const tmpHome = makeTmpDir();
    const paths = resolveAppPaths(tmpHome);

    const preM21 = new DatabaseSync(paths.dbPath);
    preM21.exec(FROZEN_V010_SCHEMA_SQL);
    preM21.exec('ALTER TABLE cards ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;');
    preM21
      .prepare(
        `INSERT INTO cards (id, kind, template_id, title, data_json, created_at, updated_at, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('c1', 'library', 'focus-card', '已釘選卡片', '{}', '2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z', 1);
    assert.equal(getDatabaseVersion(preM21), 0);
    preM21.close();

    const db = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });
    try {
      assert.equal(getDatabaseVersion(db), CURRENT_SCHEMA_VERSION);
      const repo = new CardsRepo(db);
      const card = repo.getById('c1');
      assert.ok(card);
      assert.equal(card.pinned, true);
      assert.equal(listDatabaseBackups(paths.dbBackupsDir).length, 1);
    } finally {
      db.close();
    }
  });

  it('upgrades a v1 database to v2 with backup and backfills card_assets for single-image and freeform cards', async () => {
    const tmpHome = makeTmpDir();
    const paths = resolveAppPaths(tmpHome);

    const imgA = await createSamplePng(40, 40, 40);
    const imgB = await createSamplePng(200, 200, 200);
    writeFileSync(join(paths.assetsDir, `${imgA.id}.png`), imgA.buf);
    writeFileSync(join(paths.assetsDir, `${imgB.id}.png`), imgB.buf);

    // 僅執行 v1 遷移建立舊版 v1 資料庫
    const v1Db = openDatabase(paths.dbPath, {
      backupDir: paths.dbBackupsDir,
      migrations: MIGRATIONS.filter((m) => m.version <= 1),
    });
    assert.equal(getDatabaseVersion(v1Db), 1);

    const ts = '2026-06-01T00:00:00.000Z';
    const insertAsset = v1Db.prepare(
      `INSERT INTO assets (id, filename, mime_type, width, height, size_bytes, storage_path, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertAsset.run(imgA.id, 'a.png', 'image/png', 120, 160, imgA.buf.length, join(paths.assetsDir, `${imgA.id}.png`), ts);
    insertAsset.run(imgB.id, 'b.png', 'image/png', 120, 160, imgB.buf.length, join(paths.assetsDir, `${imgB.id}.png`), ts);

    const insertCard = v1Db.prepare(
      `INSERT INTO cards (id, kind, template_id, title, data_json, asset_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertCard.run('v1-poster', 'library', 'gallery-poster', 'v1 單圖海報', '{}', imgA.id, ts, ts);
    insertCard.run(
      'v1-freeform',
      'library',
      'freeform',
      'v1 自由版型多圖',
      JSON.stringify({
        schemaVersion: 1,
        page: { frame: 'none', margin: 'normal', verticalAlign: 'top' },
        blocks: [
          { id: 'img-1', type: 'image', assetId: imgA.id, widthPct: 80, aspect: '4:3' },
          { id: 'img-2', type: 'image', assetId: imgB.id, widthPct: 60, aspect: '1:1' },
          { id: 'img-gone', type: 'image', assetId: 'deleted-asset-id', widthPct: 60, aspect: '1:1' },
        ],
      }),
      null,
      ts,
      ts,
    );
    v1Db.close();

    // 以新版（v2）開啟：應自動建立 v1 備份並無損回填 card_assets（略過不存在的 deleted-asset-id）
    const upgraded = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });
    try {
      assert.equal(getDatabaseVersion(upgraded), CURRENT_SCHEMA_VERSION);
      const backups = listDatabaseBackups(paths.dbBackupsDir);
      assert.equal(backups.length, 1);
      assert.equal(backups[0].version, 1);

      const cardsRepo = new CardsRepo(upgraded);
      const assetsRepo = new AssetsRepo(upgraded, paths.assetsDir);

      assert.deepEqual(cardsRepo.getAssetIds('v1-poster'), [imgA.id]);
      assert.deepEqual(cardsRepo.getAssetIds('v1-freeform').sort(), [imgA.id, imgB.id].sort());

      const refsA = assetsRepo.getReferencingCards(imgA.id).map((c) => c.id).sort();
      assert.deepEqual(refsA, ['v1-freeform', 'v1-poster']);

      const refsB = assetsRepo.getReferencingCards(imgB.id).map((c) => c.id);
      assert.deepEqual(refsB, ['v1-freeform']);
    } finally {
      upgraded.close();
    }
  });

  it('rolls back failed migrations atomically, blocks downgrades, and prunes backups to maxBackups', () => {
    const tmpHome = makeTmpDir();
    const paths = resolveAppPaths(tmpHome);
    const nextVersion = CURRENT_SCHEMA_VERSION + 1;

    // 建立目前版本資料庫並寫入資料
    const dbCurrent = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });
    const repo1 = new CardsRepo(dbCurrent);
    repo1.create({
      kind: 'library',
      templateId: 'focus-card',
      title: '目前版本測試卡',
      data: { dateLabel: '2026.12.24' },
    });
    dbCurrent.close();

    // 1. 模擬失敗的下一版遷移：中途建立資料表後拋錯，應完整 rollback 且保留升級前備份
    assert.throws(
      () =>
        openDatabase(paths.dbPath, {
          backupDir: paths.dbBackupsDir,
          migrations: [
            ...MIGRATIONS,
            {
              version: nextVersion,
              name: `broken_v${nextVersion}`,
              up(db) {
                db.exec('CREATE TABLE should_not_exist (id TEXT PRIMARY KEY);');
                throw new Error('simulated migration crash');
              },
            },
          ],
        }),
      /simulated migration crash/,
    );

    const afterRollback = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });
    try {
      assert.equal(getDatabaseVersion(afterRollback), CURRENT_SCHEMA_VERSION);
      const tableCheck = afterRollback
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'should_not_exist'")
        .get();
      assert.equal(tableCheck, undefined);
      assert.equal(listDatabaseBackups(paths.dbBackupsDir).length, 1);
      assert.equal(listDatabaseBackups(paths.dbBackupsDir)[0].version, CURRENT_SCHEMA_VERSION);
    } finally {
      afterRollback.close();
    }

    // 2. 成功升級至下一版後，較舊版本開啟應拒絕並報錯
    const dbNext = openDatabase(paths.dbPath, {
      backupDir: paths.dbBackupsDir,
      migrations: [
        ...MIGRATIONS,
        {
          version: nextVersion,
          name: 'add_future_table',
          up(db) {
            db.exec('CREATE TABLE future_meta (key TEXT PRIMARY KEY, val TEXT NOT NULL);');
          },
        },
      ],
    });
    try {
      assert.equal(getDatabaseVersion(dbNext), nextVersion);

      // 3. 驗證 maxBackups 保留上限（連續備份 5 次、maxBackups = 3，應僅保留最新 3 份）
      for (let i = 0; i < 5; i++) {
        const info = backupDatabase(dbNext, paths.dbPath, {
          backupDir: paths.dbBackupsDir,
          maxBackups: 3,
        });
        assert.ok(info);
        assert.equal(existsSync(info.path), true);
      }
      const remaining = listDatabaseBackups(paths.dbBackupsDir);
      assert.equal(remaining.length, 3);
      for (const item of remaining) {
        assert.equal(item.version, nextVersion);
      }
    } finally {
      dbNext.close();
    }

    assert.throws(
      () => openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir }),
      /高於目前應用程式支援的版本/,
    );
  });

  it('deduplicates and deletes migrated assets cleanly without clearing card assetId on re-upload', async () => {
    const tmpHome = makeTmpDir();
    const paths = resolveAppPaths(tmpHome);
    const db = openDatabase(paths.dbPath, { backupDir: paths.dbBackupsDir });

    try {
      const assetsRepo = new AssetsRepo(db, paths.assetsDir);
      const cardsRepo = new CardsRepo(db);

      const img = await createSamplePng(140, 160, 180);
      const localFile = join(paths.assetsDir, `${img.id}.png`);
      writeFileSync(localFile, img.buf);

      // 模擬跨機搬移後 DB 仍記錄舊電腦的 storage_path
      db.prepare(
        `INSERT INTO assets (id, filename, mime_type, width, height, size_bytes, storage_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        img.id,
        'migrated.png',
        'image/png',
        120,
        160,
        img.buf.length,
        `/Volumes/OldDisk/users/alice/.eink-board/assets/${img.id}.png`,
        new Date().toISOString(),
      );

      const card = cardsRepo.create({
        kind: 'library',
        templateId: 'gallery-poster',
        title: '跨機資產測試卡',
        data: { title: '跨機資產測試卡' },
        assetId: img.id,
      });

      // 重新上傳相同圖片不應觸發 ON DELETE SET NULL 清空卡片的 assetId
      const deduped = await assetsRepo.saveBuffer(img.buf, 'reupload.png');
      assert.equal(deduped.id, img.id);
      assert.equal(cardsRepo.getById(card.id)?.assetId, img.id);

      // 刪除跨機搬移後的資產應正確移除本機 assetsDir 實體檔並解除卡片引用
      const del = assetsRepo.delete(img.id);
      assert.equal(del.deleted, true);
      assert.deepEqual(del.clearedCardIds, [card.id]);
      assert.equal(existsSync(localFile), false);
      assert.equal(cardsRepo.getById(card.id)?.assetId, null);

      // 不存在的檔案應回傳 null
      db.prepare(
        `INSERT INTO assets (id, filename, mime_type, width, height, size_bytes, storage_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'missing000000000',
        'missing.png',
        'image/png',
        10,
        10,
        100,
        '/non-existent/path/missing000000000.png',
        new Date().toISOString(),
      );
      assert.equal(assetsRepo.getStoragePath('missing000000000'), null);
    } finally {
      db.close();
    }
  });
});

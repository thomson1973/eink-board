import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep, win32 } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import type { AssetRecord } from '../../shared/types.js';

interface AssetRow {
  id: string;
  filename: string;
  mime_type: string;
  width: number;
  height: number;
  size_bytes: number;
  storage_path: string;
  created_at: string;
}

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const EXT_BY_FORMAT: Record<string, string> = {
  jpeg: '.jpg',
  png: '.png',
  webp: '.webp',
};

function rowToAsset(row: AssetRow): AssetRecord {
  return {
    id: row.id,
    filename: row.filename,
    mimeType: row.mime_type,
    width: row.width,
    height: row.height,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at,
    url: `/api/assets/${row.id}`,
  };
}

export class AssetsRepo {
  constructor(
    private readonly db: DatabaseSync,
    private readonly assetsDir: string,
  ) {}

  async saveBuffer(buffer: Buffer, originalFilename: string): Promise<AssetRecord> {
    const meta = await sharp(buffer).metadata();
    if (!meta.width || !meta.height || !meta.format) {
      throw new Error('無效的影像檔案，請上傳 PNG、JPG 或 WebP 圖片。');
    }

    const hash = createHash('sha256').update(buffer).digest('hex');
    const id = hash.slice(0, 16);

    const existing = this.getRowById(id);
    if (existing) {
      const existingFile = this.resolveStorageFile(existing.storage_path);
      if (existingFile) {
        if (existingFile !== existing.storage_path) {
          this.db.prepare('UPDATE assets SET storage_path = ? WHERE id = ?').run(existingFile, id);
        }
        return rowToAsset(existing);
      }
    }

    const ext = EXT_BY_FORMAT[meta.format] || extname(originalFilename).toLowerCase() || '.png';
    const mimeType = MIME_BY_EXT[ext] || `image/${meta.format}`;
    const storagePath = join(this.assetsDir, `${id}${ext}`);
    writeFileSync(storagePath, buffer);

    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO assets
          (id, filename, mime_type, width, height, size_bytes, storage_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           filename = excluded.filename,
           mime_type = excluded.mime_type,
           width = excluded.width,
           height = excluded.height,
           size_bytes = excluded.size_bytes,
           storage_path = excluded.storage_path`,
      )
      .run(id, originalFilename, mimeType, meta.width, meta.height, buffer.length, storagePath, createdAt);

    return {
      id,
      filename: originalFilename,
      mimeType,
      width: meta.width,
      height: meta.height,
      sizeBytes: buffer.length,
      createdAt,
      url: `/api/assets/${id}`,
    };
  }

  async importFile(filePath: string, filename?: string): Promise<AssetRecord> {
    const buf = readFileSync(filePath);
    return this.saveBuffer(buf, filename || win32.basename(filePath) || 'image.jpg');
  }

  list(): AssetRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM assets ORDER BY created_at DESC')
      .all() as unknown as AssetRow[];
    return rows.map(rowToAsset);
  }

  getById(id: string): AssetRecord | null {
    const row = this.getRowById(id);
    return row ? rowToAsset(row) : null;
  }

  getStoragePath(id: string): { path: string; mimeType: string; filename: string } | null {
    const row = this.getRowById(id);
    if (!row) return null;
    const resolvedPath = this.resolveStorageFile(row.storage_path);
    if (!resolvedPath) return null;
    return { path: resolvedPath, mimeType: row.mime_type, filename: row.filename };
  }

  getReferencingCards(id: string): Array<{ id: string; title: string }> {
    return this.db
      .prepare(
        `SELECT c.id, c.title
         FROM cards c
         WHERE c.asset_id = ?
            OR EXISTS (
              SELECT 1 FROM card_assets ca
              WHERE ca.card_id = c.id AND ca.asset_id = ?
            )
         ORDER BY c.updated_at DESC`,
      )
      .all(id, id) as Array<{ id: string; title: string }>;
  }

  delete(id: string): { deleted: boolean; clearedCardIds: string[] } {
    const row = this.getRowById(id);
    if (!row) {
      return { deleted: false, clearedCardIds: [] };
    }

    const referencing = this.getReferencingCards(id);
    const clearedCardIds = referencing.map((c) => c.id);

    this.db.exec('SAVEPOINT sp_asset_delete;');
    try {
      const now = new Date().toISOString();
      this.db
        .prepare('UPDATE cards SET asset_id = NULL, updated_at = ? WHERE asset_id = ?')
        .run(now, id);

      // card_assets 亦具 ON DELETE CASCADE，刪除 assets 主紀錄時會自動清除所有關聯列
      this.db.prepare('DELETE FROM assets WHERE id = ?').run(id);
      this.db.exec('RELEASE SAVEPOINT sp_asset_delete;');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK TO SAVEPOINT sp_asset_delete;');
        this.db.exec('RELEASE SAVEPOINT sp_asset_delete;');
      } catch {
        // ignore secondary rollback failure
      }
      throw err;
    }

    // 僅刪除位於本機 assetsDir 內的資產實體檔，避免誤刪外部路徑
    const resolvedAssetsDir = resolve(this.assetsDir);
    const existingFile = this.resolveStorageFile(row.storage_path);
    if (existingFile) {
      const resolvedFile = resolve(existingFile);
      if (resolvedFile.startsWith(resolvedAssetsDir + sep) && existsSync(resolvedFile)) {
        rmSync(resolvedFile, { force: true });
      }
    }

    return { deleted: true, clearedCardIds };
  }

  /**
   * 優先使用資料庫記錄的 storage_path；若跨機搬移 `~/.eink-board` 導致原絕對路徑失效，
   * 自動 fallback 解析 `<assetsDir>/<basename>`（相容 POSIX 與 Windows 路徑分隔符）。
   */
  private resolveStorageFile(storagePath: string): string | null {
    if (existsSync(storagePath)) {
      return storagePath;
    }

    const base = win32.basename(storagePath);
    if (!base || base === '.' || base === '..') {
      return null;
    }

    const resolvedAssetsDir = resolve(this.assetsDir);
    const fallback = resolve(this.assetsDir, base);
    if (fallback.startsWith(resolvedAssetsDir + sep) && existsSync(fallback)) {
      return fallback;
    }

    return null;
  }

  private getRowById(id: string): AssetRow | null {
    const row = this.db
      .prepare('SELECT * FROM assets WHERE id = ?')
      .get(id) as unknown as AssetRow | undefined;
    return row ?? null;
  }
}

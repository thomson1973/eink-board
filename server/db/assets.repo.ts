import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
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
    if (existing && existsSync(existing.storage_path)) {
      return rowToAsset(existing);
    }

    const ext = EXT_BY_FORMAT[meta.format] || extname(originalFilename).toLowerCase() || '.png';
    const mimeType = MIME_BY_EXT[ext] || `image/${meta.format}`;
    const storagePath = join(this.assetsDir, `${id}${ext}`);
    writeFileSync(storagePath, buffer);

    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR REPLACE INTO assets
          (id, filename, mime_type, width, height, size_bytes, storage_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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
    return this.saveBuffer(buf, filename || filePath.split('/').pop() || 'image.jpg');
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
    if (!row || !existsSync(row.storage_path)) return null;
    return { path: row.storage_path, mimeType: row.mime_type, filename: row.filename };
  }

  getReferencingCards(id: string): Array<{ id: string; title: string }> {
    return this.db
      .prepare('SELECT id, title FROM cards WHERE asset_id = ? ORDER BY updated_at DESC')
      .all(id) as Array<{ id: string; title: string }>;
  }

  delete(id: string): { deleted: boolean; clearedCardIds: string[] } {
    const row = this.getRowById(id);
    if (!row) {
      return { deleted: false, clearedCardIds: [] };
    }

    const referencing = this.getReferencingCards(id);
    const clearedCardIds = referencing.map((c) => c.id);

    if (clearedCardIds.length > 0) {
      const now = new Date().toISOString();
      this.db
        .prepare('UPDATE cards SET asset_id = NULL, updated_at = ? WHERE asset_id = ?')
        .run(now, id);
    }

    this.db.prepare('DELETE FROM assets WHERE id = ?').run(id);

    // 僅刪除位於本機 assetsDir 內的資產實體檔，避免誤刪外部路徑
    const resolvedAssetsDir = resolve(this.assetsDir);
    const resolvedFile = resolve(row.storage_path);
    if (
      resolvedFile.startsWith(resolvedAssetsDir + sep) &&
      existsSync(resolvedFile)
    ) {
      rmSync(resolvedFile, { force: true });
    }

    return { deleted: true, clearedCardIds };
  }

  private getRowById(id: string): AssetRow | null {
    const row = this.db
      .prepare('SELECT * FROM assets WHERE id = ?')
      .get(id) as unknown as AssetRow | undefined;
    return row ?? null;
  }
}

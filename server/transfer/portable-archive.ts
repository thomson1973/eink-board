import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import sharp, { type Metadata as SharpMetadata } from 'sharp';
import { z } from 'zod';
import { extractCardAssetIds, remapCardDataAssetIds } from '../../shared/card-assets.js';
import type {
  AppSettingsPatch,
  ArchiveCardConflictItem,
  ArchiveCardConflictStrategy,
  ArchiveEntityDiffSummary,
  ArchiveImportMode,
  ArchiveImportOptions,
  ArchiveImportResult,
  ArchiveManifest,
  ArchivePreviewResult,
  CardKind,
  ReadingNoteType,
} from '../../shared/types.js';
import { APP_VERSION } from '../config/paths.js';
import type { AppContext } from '../context.js';
import { backupDatabase, getDatabaseVersion } from '../db/database.js';
import { sanitizePortableSettingsPatch } from '../db/settings.repo.js';

export const PORTABLE_ARCHIVE_FORMAT_VERSION = 1;
export const MAX_ARCHIVE_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MB
const MAX_ARCHIVE_UNZIPPED_BYTES = 512 * 1024 * 1024; // 512 MB
const MAX_ARCHIVE_ENTRIES = 5000;

const EXT_BY_FORMAT: Record<string, string> = {
  jpeg: '.jpg',
  png: '.png',
  webp: '.webp',
};

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export class ArchiveValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveValidationError';
  }
}

export const DEFAULT_ARCHIVE_IMPORT_OPTIONS: Readonly<ArchiveImportOptions> = Object.freeze({
  mode: 'merge',
  cardConflict: 'keep-newer',
  includeSettings: true,
});

interface ExportedCard {
  id: string;
  kind: CardKind;
  templateId: string;
  title: string;
  tags: string[];
  data: Record<string, unknown>;
  notesMarkdown: string;
  assetId: string | null;
  sourceNoteId: string | null;
  pinned: boolean;
  inDeck: boolean;
  deckOrder: number;
  createdAt: string;
  updatedAt: string;
  lastPrintedAt: string | null;
}

interface ExportedReadingNote {
  id: string;
  source: 'kobo' | 'manual';
  sourceId: string | null;
  type: ReadingNoteType;
  bookTitle: string;
  author: string;
  chapterTitle: string;
  chapterProgress: number | null;
  quoteText: string;
  annotation: string;
  tags: string[];
  starred: boolean;
  highlightedAt: string;
  importedAt: string;
  updatedAt: string;
}

interface ExportedAssetMeta {
  id: string;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: string;
  archivePath: string;
}

interface ParsedAssetEntry {
  archiveId: string;
  actualId: string;
  filename: string;
  mimeType: string;
  ext: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: string;
  buffer: Buffer;
}

interface ParsedArchive {
  manifest: ArchiveManifest;
  cards: ExportedCard[];
  readingNotes: ExportedReadingNote[];
  assets: ParsedAssetEntry[];
  rawSettings: Record<string, unknown>;
  warnings: string[];
}

interface CardDbRow {
  id: string;
  kind: CardKind;
  template_id: string;
  title: string;
  tags_json: string;
  data_json: string;
  notes_markdown: string;
  asset_id: string | null;
  source_note_id: string | null;
  pinned: number;
  in_deck: number;
  deck_order: number;
  created_at: string;
  updated_at: string;
  last_printed_at: string | null;
}

interface ReadingNoteDbRow {
  id: string;
  source: 'kobo' | 'manual';
  source_id: string | null;
  type: ReadingNoteType;
  book_title: string;
  author: string;
  chapter_title: string;
  chapter_progress: number | null;
  quote_text: string;
  annotation: string;
  tags_json: string;
  starred: number;
  highlighted_at: string;
  imported_at: string;
  updated_at: string;
}

interface AssetDbRow {
  id: string;
  filename: string;
  mime_type: string;
  width: number;
  height: number;
  size_bytes: number;
  storage_path: string;
  created_at: string;
}

const manifestSchema = z.object({
  formatVersion: z.number().int().min(1),
  appVersion: z.string().default('unknown'),
  exportedAt: z.string().default(() => new Date().toISOString()),
  schemaVersion: z.number().int().min(0).default(1),
  counts: z
    .object({
      cards: z.number().int().min(0).default(0),
      readingNotes: z.number().int().min(0).default(0),
      assets: z.number().int().min(0).default(0),
      settings: z.number().int().min(0).default(0),
    })
    .default({ cards: 0, readingNotes: 0, assets: 0, settings: 0 }),
});

const archiveCardSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['library', 'memo']).default('library'),
  templateId: z.string().min(1),
  title: z.string().default('未命名卡片'),
  tags: z.array(z.string()).default([]),
  data: z.record(z.unknown()).default({}),
  notesMarkdown: z.string().default(''),
  assetId: z.string().nullable().optional().default(null),
  sourceNoteId: z.string().nullable().optional().default(null),
  pinned: z.boolean().default(false),
  inDeck: z.boolean().default(false),
  deckOrder: z.number().int().min(0).default(0),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  lastPrintedAt: z.string().nullable().optional().default(null),
});

const archiveReadingNoteSchema = z.object({
  id: z.string().min(1),
  source: z.enum(['kobo', 'manual']).default('kobo'),
  sourceId: z.string().nullable().optional().default(null),
  type: z.enum(['highlight', 'note', 'dogear']).default('highlight'),
  bookTitle: z.string().default(''),
  author: z.string().default(''),
  chapterTitle: z.string().default(''),
  chapterProgress: z.number().nullable().optional().default(null),
  quoteText: z.string().default(''),
  annotation: z.string().default(''),
  tags: z.array(z.string()).default([]),
  starred: z.boolean().default(false),
  highlightedAt: z.string().optional(),
  importedAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

const archiveAssetMetaSchema = z.object({
  id: z.string().min(1),
  filename: z.string().min(1).default('image.png'),
  mimeType: z.string().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
  createdAt: z.string().optional(),
  archivePath: z.string().optional(),
});

function readAppVersion(): string {
  return APP_VERSION;
}

export function formatArchiveFilename(date = new Date()): string {
  const yyyy = String(date.getFullYear()).padStart(4, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `eink-board-backup-${yyyy}${mm}${dd}-${hh}${mi}${ss}.zip`;
}

function normalizeImportOptions(input?: Partial<ArchiveImportOptions>): ArchiveImportOptions {
  const mode: ArchiveImportMode = input?.mode === 'replace' ? 'replace' : 'merge';
  const cardConflict: ArchiveCardConflictStrategy =
    input?.cardConflict === 'skip' || input?.cardConflict === 'duplicate'
      ? input.cardConflict
      : 'keep-newer';
  const includeSettings = input?.includeSettings !== false;
  return { mode, cardConflict, includeSettings };
}

function safeJsonParse(raw: string, fallback: unknown): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

function compareIsoTime(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isFinite(ta) && Number.isFinite(tb)) {
    return ta - tb;
  }
  return a.localeCompare(b);
}

function isSafeArchiveEntryName(name: string): boolean {
  if (!name || name.startsWith('/') || name.startsWith('\\')) return false;
  if (name.includes('\0') || /^[a-zA-Z]:/.test(name)) return false;
  const normalized = name.replace(/\\/g, '/');
  const segments = normalized.split('/');
  return !segments.some((seg) => seg === '..');
}

function isIgnoredZipEntry(name: string): boolean {
  const normalized = name.replace(/\\/g, '/');
  if (normalized.endsWith('/')) return true;
  if (normalized.startsWith('__MACOSX/')) return true;
  const base = normalized.split('/').pop() ?? '';
  return base === '.DS_Store' || base.startsWith('._');
}

function makeEmptySummary(total = 0): ArchiveEntityDiffSummary {
  return { total, create: 0, update: 0, skip: 0, conflict: 0, duplicate: 0 };
}

function parseJsonZipEntry(
  entries: Record<string, Uint8Array>,
  filename: string,
): { present: false } | { present: true; value: unknown } {
  const bytes = entries[filename];
  if (!bytes) return { present: false };
  try {
    return { present: true, value: JSON.parse(strFromU8(bytes)) };
  } catch (err) {
    throw new ArchiveValidationError(
      `封存檔內的 ${filename} 不是有效的 JSON：${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export interface ExportPortableArchiveResult {
  buffer: Buffer;
  filename: string;
  manifest: ArchiveManifest;
  warnings: string[];
}

/**
 * 將目前 SQLite 內的卡片、閱讀書摘、圖片資產與可攜偏好設定打包為系統可讀 `.zip` 封存檔。
 * 排除本機硬體路徑、裝置序號（deployments / Kobo 原始備份 / reading_notes.source_device_key）。
 */
export function exportPortableArchive(ctx: AppContext): ExportPortableArchiveResult {
  const exportedAt = new Date().toISOString();
  const warnings: string[] = [];

  const cardRows = ctx.db
    .prepare('SELECT * FROM cards ORDER BY in_deck DESC, deck_order ASC, created_at ASC, id ASC')
    .all() as unknown as CardDbRow[];

  const cards: ExportedCard[] = cardRows.map((row) => ({
    id: row.id,
    kind: row.kind,
    templateId: row.template_id,
    title: row.title,
    tags: Array.isArray(safeJsonParse(row.tags_json || '[]', []))
      ? (safeJsonParse(row.tags_json || '[]', []) as string[])
      : [],
    data:
      typeof safeJsonParse(row.data_json || '{}', {}) === 'object' &&
      safeJsonParse(row.data_json || '{}', {}) !== null
        ? (safeJsonParse(row.data_json || '{}', {}) as Record<string, unknown>)
        : {},
    notesMarkdown: row.notes_markdown ?? '',
    assetId: row.asset_id ?? null,
    sourceNoteId: row.source_note_id ?? null,
    pinned: row.pinned === 1,
    inDeck: row.in_deck === 1,
    deckOrder: row.deck_order ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastPrintedAt: row.last_printed_at ?? null,
  }));

  const noteRows = ctx.db
    .prepare('SELECT * FROM reading_notes ORDER BY highlighted_at ASC, id ASC')
    .all() as unknown as ReadingNoteDbRow[];

  const readingNotes: ExportedReadingNote[] = noteRows.map((row) => ({
    id: row.id,
    source: row.source,
    sourceId: row.source_id ?? null,
    type: row.type,
    bookTitle: row.book_title ?? '',
    author: row.author ?? '',
    chapterTitle: row.chapter_title ?? '',
    chapterProgress: row.chapter_progress ?? null,
    quoteText: row.quote_text ?? '',
    annotation: row.annotation ?? '',
    tags: Array.isArray(safeJsonParse(row.tags_json || '[]', []))
      ? (safeJsonParse(row.tags_json || '[]', []) as string[])
      : [],
    starred: row.starred === 1,
    highlightedAt: row.highlighted_at,
    importedAt: row.imported_at,
    updatedAt: row.updated_at,
  }));

  const assetRows = ctx.db
    .prepare('SELECT * FROM assets ORDER BY created_at ASC, id ASC')
    .all() as unknown as AssetDbRow[];

  const zipFiles: Zippable = {};
  const exportedAssets: ExportedAssetMeta[] = [];

  for (const row of assetRows) {
    const storage = ctx.assetsRepo.getStoragePath(row.id);
    if (!storage || !existsSync(storage.path)) {
      warnings.push(`找不到圖片資產「${row.filename}」（${row.id}）的實體檔案，已於封存中略過。`);
      continue;
    }

    const buf = readFileSync(storage.path);
    const ext =
      extname(storage.path).toLowerCase() ||
      EXT_BY_MIME[row.mime_type] ||
      extname(row.filename).toLowerCase() ||
      '.png';
    const archivePath = `assets/${row.id}${ext}`;

    // 圖片已壓縮，採 STORE (level 0) 以提升速度並節省 CPU
    zipFiles[archivePath] = [new Uint8Array(buf), { level: 0 }];
    exportedAssets.push({
      id: row.id,
      filename: row.filename,
      mimeType: row.mime_type,
      width: row.width,
      height: row.height,
      sizeBytes: buf.length,
      createdAt: row.created_at,
      archivePath,
    });
  }

  const portableSettings = ctx.settingsRepo.getPortableSettings();

  const manifest: ArchiveManifest = {
    formatVersion: PORTABLE_ARCHIVE_FORMAT_VERSION,
    appVersion: readAppVersion(),
    exportedAt,
    schemaVersion: getDatabaseVersion(ctx.db),
    counts: {
      cards: cards.length,
      readingNotes: readingNotes.length,
      assets: exportedAssets.length,
      settings: Object.keys(portableSettings).length,
    },
  };

  zipFiles['manifest.json'] = strToU8(`${JSON.stringify(manifest, null, 2)}\n`);
  zipFiles['cards.json'] = strToU8(`${JSON.stringify(cards, null, 2)}\n`);
  zipFiles['reading-notes.json'] = strToU8(`${JSON.stringify(readingNotes, null, 2)}\n`);
  zipFiles['settings.json'] = strToU8(`${JSON.stringify(portableSettings, null, 2)}\n`);
  zipFiles['assets.json'] = strToU8(`${JSON.stringify(exportedAssets, null, 2)}\n`);

  const zipped = zipSync(zipFiles, { level: 6 });

  return {
    buffer: Buffer.from(zipped),
    filename: formatArchiveFilename(new Date(exportedAt)),
    manifest,
    warnings,
  };
}

async function parsePortableArchive(zipBytes: Uint8Array): Promise<ParsedArchive> {
  if (!zipBytes || zipBytes.byteLength === 0) {
    throw new ArchiveValidationError('封存檔內容為空。');
  }

  let entryCount = 0;
  let totalUncompressed = 0;
  let rawEntries: Record<string, Uint8Array>;

  try {
    rawEntries = unzipSync(zipBytes, {
      filter(file) {
        if (isIgnoredZipEntry(file.name)) {
          return false;
        }
        if (!isSafeArchiveEntryName(file.name)) {
          throw new ArchiveValidationError(`封存檔包含不安全的檔案路徑：${file.name}`);
        }
        entryCount += 1;
        if (entryCount > MAX_ARCHIVE_ENTRIES) {
          throw new ArchiveValidationError(`封存檔內檔案數量超過上限（${MAX_ARCHIVE_ENTRIES} 個）。`);
        }
        totalUncompressed += file.originalSize || 0;
        if (totalUncompressed > MAX_ARCHIVE_UNZIPPED_BYTES) {
          throw new ArchiveValidationError('封存檔解壓後容量超過安全上限（512 MB）。');
        }
        return true;
      },
    });
  } catch (err) {
    if (err instanceof ArchiveValidationError) {
      throw err;
    }
    throw new ArchiveValidationError(
      `無法解析 ZIP 封存檔，請確認檔案未損毀：${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // 統一轉成正斜線鍵名（相容 Windows 產生的 ZIP）
  const entries: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(rawEntries)) {
    entries[k.replace(/\\/g, '/')] = v;
  }

  const warnings: string[] = [];

  const manifestEntry = parseJsonZipEntry(entries, 'manifest.json');
  if (!manifestEntry.present) {
    throw new ArchiveValidationError('這不是有效的 eink-board 封存檔（缺少 manifest.json）。');
  }

  const parsedManifest = manifestSchema.safeParse(manifestEntry.value);
  if (!parsedManifest.success) {
    throw new ArchiveValidationError('封存檔 manifest.json 格式無效。');
  }

  const manifest: ArchiveManifest = parsedManifest.data;
  if (manifest.formatVersion > PORTABLE_ARCHIVE_FORMAT_VERSION) {
    throw new ArchiveValidationError(
      `封存檔格式版本（v${manifest.formatVersion}）高於目前應用程式支援的版本（v${PORTABLE_ARCHIVE_FORMAT_VERSION}），請升級 eink-board 後再匯入。`,
    );
  }

  const fallbackNow = manifest.exportedAt || new Date().toISOString();

  // 解析 cards.json
  const cards: ExportedCard[] = [];
  const cardsEntry = parseJsonZipEntry(entries, 'cards.json');
  if (!cardsEntry.present) {
    warnings.push('封存檔缺少 cards.json，將視為 0 張卡片。');
  } else if (!Array.isArray(cardsEntry.value)) {
    throw new ArchiveValidationError('封存檔 cards.json 格式無效（應為陣列）。');
  } else {
    cardsEntry.value.forEach((item, idx) => {
      const res = archiveCardSchema.safeParse(item);
      if (!res.success) {
        warnings.push(`略過第 ${idx + 1} 筆格式不完整的卡片資料。`);
        return;
      }
      const c = res.data;
      const createdAt = c.createdAt || fallbackNow;
      const updatedAt = c.updatedAt || createdAt;
      cards.push({
        id: c.id,
        kind: c.kind,
        templateId: c.templateId,
        title: c.title.trim() || '未命名卡片',
        tags: c.tags,
        data: c.data,
        notesMarkdown: c.notesMarkdown,
        assetId: c.assetId ?? null,
        sourceNoteId: c.sourceNoteId ?? null,
        pinned: c.pinned,
        inDeck: c.inDeck,
        deckOrder: c.deckOrder,
        createdAt,
        updatedAt,
        lastPrintedAt: c.lastPrintedAt ?? null,
      });
    });
  }

  // 解析 reading-notes.json
  const readingNotes: ExportedReadingNote[] = [];
  const notesEntry = parseJsonZipEntry(entries, 'reading-notes.json');
  if (!notesEntry.present) {
    warnings.push('封存檔缺少 reading-notes.json，將視為 0 筆書摘。');
  } else if (!Array.isArray(notesEntry.value)) {
    throw new ArchiveValidationError('封存檔 reading-notes.json 格式無效（應為陣列）。');
  } else {
    notesEntry.value.forEach((item, idx) => {
      const res = archiveReadingNoteSchema.safeParse(item);
      if (!res.success) {
        warnings.push(`略過第 ${idx + 1} 筆格式不完整的書摘資料。`);
        return;
      }
      const n = res.data;
      const highlightedAt = n.highlightedAt || fallbackNow;
      const importedAt = n.importedAt || highlightedAt;
      const updatedAt = n.updatedAt || importedAt;
      readingNotes.push({
        id: n.id,
        source: n.source,
        sourceId: n.sourceId ?? null,
        type: n.type,
        bookTitle: n.bookTitle,
        author: n.author,
        chapterTitle: n.chapterTitle,
        chapterProgress: n.chapterProgress ?? null,
        quoteText: n.quoteText,
        annotation: n.annotation,
        tags: n.tags,
        starred: n.starred,
        highlightedAt,
        importedAt,
        updatedAt,
      });
    });
  }

  // 解析 settings.json（可選）
  let rawSettings: Record<string, unknown> = {};
  const settingsEntry = parseJsonZipEntry(entries, 'settings.json');
  if (settingsEntry.present) {
    if (
      typeof settingsEntry.value === 'object' &&
      settingsEntry.value !== null &&
      !Array.isArray(settingsEntry.value)
    ) {
      rawSettings = settingsEntry.value as Record<string, unknown>;
    } else {
      warnings.push('封存檔 settings.json 格式無效，將略過設定還原。');
    }
  }

  // 解析 assets.json（可選）與 assets/<id>.<ext> 二進位檔案
  const metaByArchivePath = new Map<string, z.infer<typeof archiveAssetMetaSchema>>();
  const metaById = new Map<string, z.infer<typeof archiveAssetMetaSchema>>();
  const assetsMetaEntry = parseJsonZipEntry(entries, 'assets.json');
  if (assetsMetaEntry.present && Array.isArray(assetsMetaEntry.value)) {
    for (const rawMeta of assetsMetaEntry.value) {
      const parsedMeta = archiveAssetMetaSchema.safeParse(rawMeta);
      if (!parsedMeta.success) continue;
      metaById.set(parsedMeta.data.id, parsedMeta.data);
      if (parsedMeta.data.archivePath) {
        metaByArchivePath.set(parsedMeta.data.archivePath.replace(/\\/g, '/'), parsedMeta.data);
      }
    }
  }

  const assetFilePaths = Object.keys(entries)
    .filter((name) => name.startsWith('assets/') && name.length > 'assets/'.length && !name.slice('assets/'.length).includes('/'))
    .sort((a, b) => a.localeCompare(b));

  const parsedAssets: ParsedAssetEntry[] = [];
  const seenArchivePaths = new Set<string>();

  for (const archivePath of assetFilePaths) {
    seenArchivePaths.add(archivePath);
    const rawBytes = entries[archivePath];
    if (!rawBytes || rawBytes.byteLength === 0) {
      warnings.push(`略過空白圖片資產：${archivePath}`);
      continue;
    }

    const baseName = archivePath.slice('assets/'.length);
    const fileExt = extname(baseName).toLowerCase();
    const idFromPath = fileExt ? baseName.slice(0, -fileExt.length) : baseName;
    const meta = metaByArchivePath.get(archivePath) ?? metaById.get(idFromPath);

    const buffer = Buffer.from(rawBytes);
    let sharpMeta: SharpMetadata;
    try {
      sharpMeta = await sharp(buffer).metadata();
    } catch {
      warnings.push(`圖片資產 ${archivePath} 無法解碼，已略過。`);
      continue;
    }

    if (!sharpMeta.width || !sharpMeta.height || !sharpMeta.format) {
      warnings.push(`圖片資產 ${archivePath} 缺少有效尺寸或格式，已略過。`);
      continue;
    }

    const actualId = createHash('sha256').update(buffer).digest('hex').slice(0, 16);
    const ext = EXT_BY_FORMAT[sharpMeta.format] || fileExt || '.png';
    const mimeType = MIME_BY_EXT[ext] || meta?.mimeType || `image/${sharpMeta.format}`;
    const filename = meta?.filename || baseName;
    const createdAt = meta?.createdAt || fallbackNow;
    const archiveId = meta?.id || idFromPath || actualId;

    parsedAssets.push({
      archiveId,
      actualId,
      filename,
      mimeType,
      ext,
      width: sharpMeta.width,
      height: sharpMeta.height,
      sizeBytes: buffer.length,
      createdAt,
      buffer,
    });
  }

  // 若 assets.json 紀錄的資產在 ZIP 內找不到對應檔案，記錄警告
  for (const meta of metaById.values()) {
    const expectedPath = meta.archivePath?.replace(/\\/g, '/');
    const matched =
      (expectedPath && seenArchivePaths.has(expectedPath)) ||
      parsedAssets.some((a) => a.archiveId === meta.id || a.actualId === meta.id);
    if (!matched) {
      warnings.push(`封存檔內的圖片資產「${meta.filename}」（${meta.id}）缺少實體檔案，已略過。`);
    }
  }

  return {
    manifest: {
      ...manifest,
      counts: {
        cards: cards.length,
        readingNotes: readingNotes.length,
        assets: parsedAssets.length,
        settings: Object.keys(rawSettings).length,
      },
    },
    cards,
    readingNotes,
    assets: parsedAssets,
    rawSettings,
    warnings,
  };
}

interface AssetPlanItem {
  action: 'create' | 'update' | 'skip';
  asset: ParsedAssetEntry;
}

interface NotePlanItem {
  action: 'create' | 'update' | 'skip';
  targetId: string;
  note: ExportedReadingNote;
}

interface CardPlanItem {
  action: 'create' | 'update' | 'duplicate' | 'skip';
  card: ExportedCard;
  resolvedAssetId: string | null;
  resolvedSourceNoteId: string | null;
}

interface ImportExecutionPlan {
  options: ArchiveImportOptions;
  manifest: ArchiveManifest;
  warnings: string[];
  currentCounts: {
    cards: number;
    readingNotes: number;
    assets: number;
  };
  assetPlans: AssetPlanItem[];
  notePlans: NotePlanItem[];
  cardPlans: CardPlanItem[];
  settingsPlan: {
    patch: AppSettingsPatch;
    keys: string[];
    changedKeys: string[];
    willApply: boolean;
  };
  summary: ArchivePreviewResult['summary'];
  cardConflicts: ArchiveCardConflictItem[];
}

function isSameReadingNote(incoming: ExportedReadingNote, existing: ReadingNoteDbRow): boolean {
  const existingTags = safeJsonParse(existing.tags_json || '[]', []);
  return (
    incoming.source === existing.source &&
    (incoming.sourceId ?? null) === (existing.source_id ?? null) &&
    incoming.type === existing.type &&
    incoming.bookTitle === (existing.book_title ?? '') &&
    incoming.author === (existing.author ?? '') &&
    incoming.chapterTitle === (existing.chapter_title ?? '') &&
    (incoming.chapterProgress ?? null) === (existing.chapter_progress ?? null) &&
    incoming.quoteText === (existing.quote_text ?? '') &&
    incoming.annotation === (existing.annotation ?? '') &&
    canonicalJson(incoming.tags) === canonicalJson(Array.isArray(existingTags) ? existingTags : []) &&
    incoming.starred === (existing.starred === 1) &&
    incoming.highlightedAt === existing.highlighted_at
  );
}

function isSameCard(
  incoming: ExportedCard,
  resolvedAssetId: string | null,
  resolvedSourceNoteId: string | null,
  existing: CardDbRow,
): boolean {
  const existingTags = safeJsonParse(existing.tags_json || '[]', []);
  const existingData = safeJsonParse(existing.data_json || '{}', {});
  return (
    incoming.kind === existing.kind &&
    incoming.templateId === existing.template_id &&
    incoming.title === existing.title &&
    canonicalJson(incoming.tags) === canonicalJson(Array.isArray(existingTags) ? existingTags : []) &&
    canonicalJson(incoming.data) === canonicalJson(existingData) &&
    incoming.notesMarkdown === (existing.notes_markdown ?? '') &&
    resolvedAssetId === (existing.asset_id ?? null) &&
    resolvedSourceNoteId === (existing.source_note_id ?? null) &&
    incoming.pinned === (existing.pinned === 1) &&
    incoming.inDeck === (existing.in_deck === 1) &&
    incoming.deckOrder === (existing.deck_order ?? 0)
  );
}

function buildImportPlan(
  ctx: AppContext,
  parsed: ParsedArchive,
  rawOptions?: Partial<ArchiveImportOptions>,
): ImportExecutionPlan {
  const options = normalizeImportOptions(rawOptions);
  const warnings = [...parsed.warnings];

  const existingAssetRows = ctx.db.prepare('SELECT * FROM assets').all() as unknown as AssetDbRow[];
  const existingNoteRows = ctx.db.prepare('SELECT * FROM reading_notes').all() as unknown as ReadingNoteDbRow[];
  const existingCardRows = ctx.db.prepare('SELECT * FROM cards').all() as unknown as CardDbRow[];

  const existingAssetsById = new Map(existingAssetRows.map((r) => [r.id, r]));
  const existingNotesById = new Map(existingNoteRows.map((r) => [r.id, r]));
  const existingNotesBySourceId = new Map<string, ReadingNoteDbRow>();
  for (const row of existingNoteRows) {
    if (row.source_id) {
      existingNotesBySourceId.set(row.source_id, row);
    }
  }
  const existingCardsById = new Map(existingCardRows.map((r) => [r.id, r]));

  const currentCounts = {
    cards: existingCardRows.length,
    readingNotes: existingNoteRows.length,
    assets: existingAssetRows.length,
  };

  if (
    options.mode === 'replace' &&
    (currentCounts.cards > 0 || currentCounts.readingNotes > 0 || currentCounts.assets > 0)
  ) {
    warnings.push(
      `完整還原模式將會先清空本機現有的 ${currentCounts.cards} 張卡片、${currentCounts.readingNotes} 筆書摘與 ${currentCounts.assets} 個圖片資產（寫入前系統會自動建立 SQLite 備份）。`,
    );
  }

  // ── 1. Assets Plan (SHA-256 內容雜湊去重) ────────────────────────────────────
  const assetPlans: AssetPlanItem[] = [];
  const assetSummary = makeEmptySummary();
  const assetIdMap = new Map<string, string>();
  const availableAssetIds = new Set<string>(
    options.mode === 'merge' ? existingAssetsById.keys() : [],
  );
  const seenArchiveAssetActualIds = new Set<string>();

  for (const asset of parsed.assets) {
    assetIdMap.set(asset.archiveId, asset.actualId);
    assetIdMap.set(asset.actualId, asset.actualId);

    if (seenArchiveAssetActualIds.has(asset.actualId)) {
      continue;
    }
    seenArchiveAssetActualIds.add(asset.actualId);
    availableAssetIds.add(asset.actualId);
    assetSummary.total += 1;

    if (options.mode === 'replace') {
      assetPlans.push({ action: 'create', asset });
      assetSummary.create += 1;
      continue;
    }

    const existing = existingAssetsById.get(asset.actualId);
    if (!existing) {
      assetPlans.push({ action: 'create', asset });
      assetSummary.create += 1;
    } else {
      const storage = ctx.assetsRepo.getStoragePath(asset.actualId);
      if (storage && existsSync(storage.path)) {
        assetPlans.push({ action: 'skip', asset });
        assetSummary.skip += 1;
      } else {
        assetPlans.push({ action: 'update', asset });
        assetSummary.update += 1;
      }
    }
  }

  // ── 2. Reading Notes Plan (以 source_id 或 id 去重) ──────────────────────────
  const notePlans: NotePlanItem[] = [];
  const noteSummary = makeEmptySummary();
  const noteIdMap = new Map<string, string>();
  const availableNoteIds = new Set<string>(
    options.mode === 'merge' ? existingNotesById.keys() : [],
  );
  const seenArchiveNoteIds = new Set<string>();
  const seenArchiveSourceIds = new Set<string>();

  for (const note of parsed.readingNotes) {
    if (seenArchiveNoteIds.has(note.id)) {
      continue;
    }
    if (note.sourceId && seenArchiveSourceIds.has(note.sourceId)) {
      continue;
    }
    seenArchiveNoteIds.add(note.id);
    if (note.sourceId) {
      seenArchiveSourceIds.add(note.sourceId);
    }

    noteSummary.total += 1;

    if (options.mode === 'replace') {
      noteIdMap.set(note.id, note.id);
      availableNoteIds.add(note.id);
      notePlans.push({ action: 'create', targetId: note.id, note });
      noteSummary.create += 1;
      continue;
    }

    const matchedBySource = note.sourceId ? existingNotesBySourceId.get(note.sourceId) : undefined;
    const matchedById = existingNotesById.get(note.id);
    const existing = matchedBySource ?? matchedById;

    if (!existing) {
      noteIdMap.set(note.id, note.id);
      availableNoteIds.add(note.id);
      notePlans.push({ action: 'create', targetId: note.id, note });
      noteSummary.create += 1;
      continue;
    }

    noteIdMap.set(note.id, existing.id);
    availableNoteIds.add(existing.id);

    if (isSameReadingNote(note, existing)) {
      notePlans.push({ action: 'skip', targetId: existing.id, note });
      noteSummary.skip += 1;
      continue;
    }

    // 避免 matchedById 且 incoming.sourceId 與另一筆既有紀錄衝突
    const sourceIdOwner = note.sourceId ? existingNotesBySourceId.get(note.sourceId) : undefined;
    if (sourceIdOwner && sourceIdOwner.id !== existing.id) {
      notePlans.push({ action: 'skip', targetId: existing.id, note });
      noteSummary.skip += 1;
      warnings.push(`書摘（${note.bookTitle || note.id}）的來源識別碼與既有紀錄重疊，已略過覆寫。`);
      continue;
    }

    if (compareIsoTime(note.updatedAt, existing.updated_at) > 0) {
      notePlans.push({ action: 'update', targetId: existing.id, note });
      noteSummary.update += 1;
    } else {
      notePlans.push({ action: 'skip', targetId: existing.id, note });
      noteSummary.skip += 1;
    }
  }

  // ── 3. Cards Plan (以 id 比對，支援 keep-newer / skip / duplicate) ───────────
  const cardPlans: CardPlanItem[] = [];
  const cardSummary = makeEmptySummary();
  const cardConflicts: ArchiveCardConflictItem[] = [];
  const seenArchiveCardIds = new Set<string>();

  for (const card of parsed.cards) {
    if (seenArchiveCardIds.has(card.id)) {
      continue;
    }
    seenArchiveCardIds.add(card.id);
    cardSummary.total += 1;

    const remappedData = remapCardDataAssetIds(card.data, assetIdMap);
    const normalizedCard: ExportedCard =
      remappedData === card.data ? card : { ...card, data: remappedData };

    let resolvedAssetId: string | null = null;
    if (normalizedCard.assetId) {
      const mapped = assetIdMap.get(normalizedCard.assetId) ?? normalizedCard.assetId;
      if (availableAssetIds.has(mapped)) {
        resolvedAssetId = mapped;
      } else {
        warnings.push(`卡片「${normalizedCard.title}」引用的圖片資產（${normalizedCard.assetId}）不存在，將清除該圖片關聯。`);
      }
    }

    let resolvedSourceNoteId: string | null = null;
    if (normalizedCard.sourceNoteId) {
      const mapped = noteIdMap.get(normalizedCard.sourceNoteId) ?? normalizedCard.sourceNoteId;
      if (availableNoteIds.has(mapped)) {
        resolvedSourceNoteId = mapped;
      } else {
        warnings.push(`卡片「${normalizedCard.title}」引用的來源書摘（${normalizedCard.sourceNoteId}）不存在，將清除該書摘關聯。`);
      }
    }

    if (options.mode === 'replace') {
      cardPlans.push({ action: 'create', card: normalizedCard, resolvedAssetId, resolvedSourceNoteId });
      cardSummary.create += 1;
      continue;
    }

    const existing = existingCardsById.get(normalizedCard.id);
    if (!existing) {
      cardPlans.push({ action: 'create', card: normalizedCard, resolvedAssetId, resolvedSourceNoteId });
      cardSummary.create += 1;
      continue;
    }

    // 內容完全一致時直接略過（確保重複合併匯入 100% 冪等，即使衝突策略為 duplicate）
    if (isSameCard(normalizedCard, resolvedAssetId, resolvedSourceNoteId, existing)) {
      cardPlans.push({ action: 'skip', card: normalizedCard, resolvedAssetId, resolvedSourceNoteId });
      cardSummary.skip += 1;
      continue;
    }

    cardSummary.conflict += 1;

    if (options.cardConflict === 'skip') {
      cardPlans.push({ action: 'skip', card: normalizedCard, resolvedAssetId, resolvedSourceNoteId });
      cardSummary.skip += 1;
      cardConflicts.push({
        id: normalizedCard.id,
        title: normalizedCard.title,
        templateId: normalizedCard.templateId,
        incomingUpdatedAt: normalizedCard.updatedAt,
        existingTitle: existing.title,
        existingUpdatedAt: existing.updated_at,
        resolution: 'skip',
        reason: '依策略略過衝突卡片，保留本機版本',
      });
    } else if (options.cardConflict === 'duplicate') {
      cardPlans.push({ action: 'duplicate', card: normalizedCard, resolvedAssetId, resolvedSourceNoteId });
      cardSummary.duplicate += 1;
      cardConflicts.push({
        id: normalizedCard.id,
        title: normalizedCard.title,
        templateId: normalizedCard.templateId,
        incomingUpdatedAt: normalizedCard.updatedAt,
        existingTitle: existing.title,
        existingUpdatedAt: existing.updated_at,
        resolution: 'duplicate',
        reason: '依策略另存為新副本，不覆寫本機版本',
      });
    } else {
      // keep-newer
      if (compareIsoTime(normalizedCard.updatedAt, existing.updated_at) > 0) {
        cardPlans.push({ action: 'update', card: normalizedCard, resolvedAssetId, resolvedSourceNoteId });
        cardSummary.update += 1;
        cardConflicts.push({
          id: normalizedCard.id,
          title: normalizedCard.title,
          templateId: normalizedCard.templateId,
          incomingUpdatedAt: normalizedCard.updatedAt,
          existingTitle: existing.title,
          existingUpdatedAt: existing.updated_at,
          resolution: 'update',
          reason: '封存檔版本較新，將更新本機卡片',
        });
      } else {
        cardPlans.push({ action: 'skip', card: normalizedCard, resolvedAssetId, resolvedSourceNoteId });
        cardSummary.skip += 1;
        cardConflicts.push({
          id: normalizedCard.id,
          title: normalizedCard.title,
          templateId: normalizedCard.templateId,
          incomingUpdatedAt: normalizedCard.updatedAt,
          existingTitle: existing.title,
          existingUpdatedAt: existing.updated_at,
          resolution: 'skip',
          reason: '本機版本較新或時間相同，保留本機卡片',
        });
      }
    }
  }

  // ── 4. Portable Settings Plan ────────────────────────────────────────────────
  const { patch: sanitizedSettings, ignoredKeys } = sanitizePortableSettingsPatch(parsed.rawSettings);
  if (ignoredKeys.length > 0) {
    warnings.push(`略過非可攜或不相容的設定欄位：${ignoredKeys.join(', ')}`);
  }

  const currentSettings = ctx.settingsRepo.getAll();
  const settingsKeys = Object.keys(sanitizedSettings);
  const changedSettingsKeys = settingsKeys.filter((k) => {
    const key = k as keyof AppSettingsPatch;
    return sanitizedSettings[key] !== currentSettings[key];
  });
  const willApplySettings = options.includeSettings && settingsKeys.length > 0;

  return {
    options,
    manifest: parsed.manifest,
    warnings,
    currentCounts,
    assetPlans,
    notePlans,
    cardPlans,
    settingsPlan: {
      patch: sanitizedSettings,
      keys: settingsKeys,
      changedKeys: changedSettingsKeys,
      willApply: willApplySettings,
    },
    summary: {
      assets: assetSummary,
      readingNotes: noteSummary,
      cards: cardSummary,
      settings: {
        keys: settingsKeys,
        changedKeys: changedSettingsKeys,
        willApply: willApplySettings,
      },
    },
    cardConflicts,
  };
}

/**
 * Dry-run 解析封存檔並計算差異統計與衝突清單，絕不寫入資料庫或磁碟。
 */
export async function previewPortableArchiveImport(
  ctx: AppContext,
  zipBytes: Uint8Array,
  rawOptions?: Partial<ArchiveImportOptions>,
): Promise<ArchivePreviewResult> {
  const parsed = await parsePortableArchive(zipBytes);
  const plan = buildImportPlan(ctx, parsed, rawOptions);

  return {
    manifest: plan.manifest,
    options: plan.options,
    warnings: plan.warnings,
    currentCounts: plan.currentCounts,
    summary: plan.summary,
    cardConflicts: plan.cardConflicts,
  };
}

function writeAssetAtomic(targetPath: string, buffer: Buffer): void {
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  try {
    writeFileSync(tmpPath, buffer);
    renameSync(tmpPath, targetPath);
  } catch (err) {
    rmSync(tmpPath, { force: true });
    throw err;
  }
}

/**
 * 執行封存檔匯入：
 * 1. 先完整解析與驗證封存檔
 * 2. 寫入前強制建立一次 SQLite 自動備份
 * 3. 依外鍵順序 `assets → reading_notes → cards → settings` 於單一交易內原子寫入
 */
export async function importPortableArchive(
  ctx: AppContext,
  zipBytes: Uint8Array,
  rawOptions?: Partial<ArchiveImportOptions>,
): Promise<ArchiveImportResult> {
  const parsed = await parsePortableArchive(zipBytes);
  const plan = buildImportPlan(ctx, parsed, rawOptions);

  // 強制於任何資料庫寫入前先做一次 SQLite 自動備份
  const backup = backupDatabase(ctx.db, ctx.paths.dbPath, {
    backupDir: ctx.paths.dbBackupsDir,
    maxBackups: ctx.settingsRepo.getAll().maxDbBackups,
  });

  mkdirSync(ctx.paths.assetsDir, { recursive: true });
  const resolvedAssetsDir = resolve(ctx.paths.assetsDir);

  // 在 replace 模式前記錄既有位於 assetsDir 內的檔案，待交易成功後清理已失效的舊檔
  const previousLocalAssetFiles: string[] = [];
  if (plan.options.mode === 'replace') {
    const existingRows = ctx.db.prepare('SELECT id FROM assets').all() as Array<{ id: string }>;
    for (const r of existingRows) {
      const storage = ctx.assetsRepo.getStoragePath(r.id);
      if (storage) {
        const abs = resolve(storage.path);
        if (abs.startsWith(resolvedAssetsDir + sep)) {
          previousLocalAssetFiles.push(abs);
        }
      }
    }
  }

  // 先將需要落盤的圖片寫入 assetsDir（以內容雜湊命名，不覆蓋不同內容）
  const writtenFilePaths = new Set<string>();
  const keptAssetFilePaths = new Set<string>();
  const assetStoragePathById = new Map<string, string>();

  for (const item of plan.assetPlans) {
    const targetPath = join(ctx.paths.assetsDir, `${item.asset.actualId}${item.asset.ext}`);
    const absTarget = resolve(targetPath);
    assetStoragePathById.set(item.asset.actualId, absTarget);
    keptAssetFilePaths.add(absTarget);

    if (item.action === 'skip') {
      continue;
    }
    if (!existsSync(absTarget)) {
      writeAssetAtomic(absTarget, item.asset.buffer);
      writtenFilePaths.add(absTarget);
    }
  }

  const applied = {
    assets: { created: 0, updated: 0, skipped: 0 },
    readingNotes: { created: 0, updated: 0, skipped: 0 },
    cards: { created: 0, updated: 0, duplicated: 0, skipped: 0 },
    settings: { appliedKeys: [] as string[] },
  };

  ctx.db.exec('BEGIN IMMEDIATE;');
  try {
    if (plan.options.mode === 'replace') {
      // 依外鍵反序清空
      ctx.db.exec('DELETE FROM cards;');
      ctx.db.exec('DELETE FROM reading_notes;');
      ctx.db.exec('DELETE FROM assets;');
    }

    // 1. assets
    const upsertAssetStmt = ctx.db.prepare(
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
    );

    for (const item of plan.assetPlans) {
      if (item.action === 'skip') {
        applied.assets.skipped += 1;
        continue;
      }
      const storagePath = assetStoragePathById.get(item.asset.actualId)!;
      upsertAssetStmt.run(
        item.asset.actualId,
        item.asset.filename,
        item.asset.mimeType,
        item.asset.width,
        item.asset.height,
        item.asset.sizeBytes,
        storagePath,
        item.asset.createdAt,
      );
      if (item.action === 'create') {
        applied.assets.created += 1;
      } else {
        applied.assets.updated += 1;
      }
    }

    // 2. reading_notes
    const insertNoteStmt = ctx.db.prepare(
      `INSERT INTO reading_notes
        (id, source, source_id, source_device_key, type, book_title, author, chapter_title,
         chapter_progress, quote_text, annotation, tags_json, starred, highlighted_at, imported_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const updateNoteStmt = ctx.db.prepare(
      `UPDATE reading_notes
       SET source = ?, source_id = ?, type = ?, book_title = ?, author = ?, chapter_title = ?,
           chapter_progress = ?, quote_text = ?, annotation = ?, tags_json = ?, starred = ?,
           highlighted_at = ?, updated_at = ?
       WHERE id = ?`,
    );

    for (const item of plan.notePlans) {
      const n = item.note;
      if (item.action === 'skip') {
        applied.readingNotes.skipped += 1;
        continue;
      }
      if (item.action === 'create') {
        insertNoteStmt.run(
          item.targetId,
          n.source,
          n.sourceId,
          n.type,
          n.bookTitle,
          n.author,
          n.chapterTitle,
          n.chapterProgress,
          n.quoteText,
          n.annotation,
          JSON.stringify(n.tags),
          n.starred ? 1 : 0,
          n.highlightedAt,
          n.importedAt,
          n.updatedAt,
        );
        applied.readingNotes.created += 1;
      } else {
        updateNoteStmt.run(
          n.source,
          n.sourceId,
          n.type,
          n.bookTitle,
          n.author,
          n.chapterTitle,
          n.chapterProgress,
          n.quoteText,
          n.annotation,
          JSON.stringify(n.tags),
          n.starred ? 1 : 0,
          n.highlightedAt,
          n.updatedAt,
          item.targetId,
        );
        applied.readingNotes.updated += 1;
      }
    }

    // 3. cards
    const insertCardStmt = ctx.db.prepare(
      `INSERT INTO cards
        (id, kind, template_id, title, tags_json, data_json, notes_markdown, asset_id,
         source_note_id, pinned, in_deck, deck_order, created_at, updated_at, last_printed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const updateCardStmt = ctx.db.prepare(
      `UPDATE cards
       SET kind = ?, template_id = ?, title = ?, tags_json = ?, data_json = ?, notes_markdown = ?,
           asset_id = ?, source_note_id = ?, pinned = ?, in_deck = ?, deck_order = ?,
           updated_at = ?, last_printed_at = ?
       WHERE id = ?`,
    );

    const existingIdCheckStmt = ctx.db.prepare('SELECT 1 FROM cards WHERE id = ?');
    const clearCardAssetsStmt = ctx.db.prepare('DELETE FROM card_assets WHERE card_id = ?');
    const linkCardAssetStmt = ctx.db.prepare(
      `INSERT OR IGNORE INTO card_assets (card_id, asset_id)
       SELECT ?, id FROM assets WHERE id = ?`,
    );
    const syncImportedCardAssets = (
      cardId: string,
      assetId: string | null,
      data: Record<string, unknown>,
    ) => {
      clearCardAssetsStmt.run(cardId);
      const ids = extractCardAssetIds({ assetId, data });
      for (const aid of ids) {
        linkCardAssetStmt.run(cardId, aid);
      }
    };
    const generateUniqueCardId = (): string => {
      for (let i = 0; i < 16; i++) {
        const candidate = randomUUID().slice(0, 12);
        if (!existingIdCheckStmt.get(candidate)) return candidate;
      }
      return randomUUID();
    };

    for (const item of plan.cardPlans) {
      const c = item.card;
      if (item.action === 'skip') {
        applied.cards.skipped += 1;
        continue;
      }
      if (item.action === 'create') {
        insertCardStmt.run(
          c.id,
          c.kind,
          c.templateId,
          c.title,
          JSON.stringify(c.tags),
          JSON.stringify(c.data),
          c.notesMarkdown,
          item.resolvedAssetId,
          item.resolvedSourceNoteId,
          c.pinned ? 1 : 0,
          c.inDeck ? 1 : 0,
          c.deckOrder,
          c.createdAt,
          c.updatedAt,
          c.lastPrintedAt,
        );
        syncImportedCardAssets(c.id, item.resolvedAssetId, c.data);
        applied.cards.created += 1;
      } else if (item.action === 'update') {
        updateCardStmt.run(
          c.kind,
          c.templateId,
          c.title,
          JSON.stringify(c.tags),
          JSON.stringify(c.data),
          c.notesMarkdown,
          item.resolvedAssetId,
          item.resolvedSourceNoteId,
          c.pinned ? 1 : 0,
          c.inDeck ? 1 : 0,
          c.deckOrder,
          c.updatedAt,
          c.lastPrintedAt,
          c.id,
        );
        syncImportedCardAssets(c.id, item.resolvedAssetId, c.data);
        applied.cards.updated += 1;
      } else {
        // duplicate
        const newId = generateUniqueCardId();
        const dupTitle = c.title.endsWith('（匯入副本）') ? c.title : `${c.title}（匯入副本）`;
        insertCardStmt.run(
          newId,
          c.kind,
          c.templateId,
          dupTitle,
          JSON.stringify(c.tags),
          JSON.stringify(c.data),
          c.notesMarkdown,
          item.resolvedAssetId,
          item.resolvedSourceNoteId,
          c.pinned ? 1 : 0,
          c.inDeck ? 1 : 0,
          c.deckOrder,
          c.createdAt,
          c.updatedAt,
          c.lastPrintedAt,
        );
        syncImportedCardAssets(newId, item.resolvedAssetId, c.data);
        applied.cards.duplicated += 1;
      }
    }

    // 4. settings
    if (plan.settingsPlan.willApply) {
      ctx.settingsRepo.update(plan.settingsPlan.patch, { useTransaction: false });
      applied.settings.appliedKeys = [...plan.settingsPlan.keys];
    }

    ctx.db.exec('COMMIT;');
  } catch (err) {
    try {
      ctx.db.exec('ROLLBACK;');
    } catch {
      // ignore secondary rollback failure
    }
    // 清除本次才新寫入的資產暫存檔，避免失敗後殘留孤兒檔
    for (const filePath of writtenFilePaths) {
      rmSync(filePath, { force: true });
    }
    throw err;
  }

  // replace 模式交易成功後，清理不再被引用的本機舊資產檔
  if (plan.options.mode === 'replace') {
    for (const oldPath of previousLocalAssetFiles) {
      if (!keptAssetFilePaths.has(oldPath) && existsSync(oldPath)) {
        rmSync(oldPath, { force: true });
      }
    }
  }

  ctx.renderEngine.clearCache();

  return {
    ok: true,
    mode: plan.options.mode,
    cardConflict: plan.options.cardConflict,
    backup,
    manifest: plan.manifest,
    warnings: plan.warnings,
    applied,
  };
}

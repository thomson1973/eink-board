import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  cpSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { extname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type {
  ConnectedKoboDevice,
  DeviceSpec,
  KoboReadingStatus,
  PowerOptionsCheck,
  ReadingNoteType,
} from '../../shared/types.js';
import { LEGACY_POC_BACKUP_DIR } from '../config/paths.js';
import type { KoboImportedBookmarkInput } from '../db/reading-notes.repo.js';
import { KOBO_MODELS_BY_CODE } from './kobo-models.js';

const execFileAsync = promisify(execFile);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const VALID_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg']);

function sha256Buffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath: string): string {
  return sha256Buffer(readFileSync(filePath));
}

function isJunkFileName(name: string): boolean {
  return (
    name.startsWith('._') ||
    name === '.DS_Store' ||
    name === 'Thumbs.db' ||
    name === 'desktop.ini'
  );
}

function isValidScreensaverImage(name: string): boolean {
  if (isJunkFileName(name) || name.startsWith('.')) return false;
  return VALID_IMAGE_EXTS.has(extname(name).toLowerCase());
}

/**
 * 容忍 ENOENT 的刪除：macOS msdosfs 刪除主圖時會自動連帶刪除成對 `._*`，
 * 但先前遺留的孤兒 `._*` 仍須顯式移除。
 */
function safeUnlinkSync(filePath: string): boolean {
  try {
    unlinkSync(filePath);
    return true;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

function writeFileCleanSync(destPath: string, buffer: Buffer): void {
  const fd = openSync(destPath, 'w', 0o644);
  try {
    writeSync(fd, buffer, 0, buffer.length, 0);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export interface ParsedKoboVersion {
  serialPrefix: string;
  serialMasked: string;
  deviceKey: string;
  firmware: string;
  modelCode: string | null;
  model: DeviceSpec;
}

export function parseKoboVersion(versionText: string): ParsedKoboVersion {
  const parts = versionText.trim().split(',');
  const serialRaw = parts[0] || '';
  const firmware = parts[2] || 'unknown';
  const modelUuid = parts[5] || '';
  const modelCodeMatch = modelUuid.match(/(\d{3})$/);
  const modelCode = modelCodeMatch ? modelCodeMatch[1] : null;
  const knownModel = modelCode ? KOBO_MODELS_BY_CODE[modelCode] : undefined;

  const serialPrefix = serialRaw.slice(0, 4) || 'KOBO';
  const serialHash = createHash('sha256')
    .update(serialRaw || 'unknown')
    .digest('hex')
    .slice(0, 8);
  const modelId = knownModel ? knownModel.id : `kobo-unknown-${modelCode || '000'}`;

  return {
    serialPrefix,
    serialMasked: serialRaw.length > 6 ? `${serialRaw.slice(0, 4)}***${serialRaw.slice(-3)}` : '***',
    deviceKey: `${modelId}-${serialHash}`,
    firmware,
    modelCode,
    model: knownModel ?? {
      id: modelId,
      name: `Unknown Kobo (code ${modelCode || '?'})`,
      label: `KOBO ${modelCode || 'READER'}`,
      width: 1072,
      height: 1448,
      ppi: 300,
      inches: 6.0,
      color: false,
    },
  };
}

export function readPowerOptions(koboDir: string): PowerOptionsCheck {
  const confPath = join(koboDir, 'Kobo', 'Kobo eReader.conf');
  if (!existsSync(confPath)) {
    return { exists: false, options: {}, warnings: ['找不到 Kobo eReader.conf'] };
  }

  const text = readFileSync(confPath, 'utf8');
  const options: Record<string, string> = {};
  let inPowerSection = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      inPowerSection = line.toLowerCase() === '[poweroptions]';
      continue;
    }
    if (!inPowerSection) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    options[line.slice(0, eqIdx).trim()] = line.slice(eqIdx + 1).trim();
  }

  const warnings: string[] = [];
  if (options.ShowBookCover !== 'true') {
    warnings.push('請在 Kobo「設定 → 省電和隱私權設定」開啟「顯示目前正在閱讀」，自訂待機圖才會生效。');
  }
  const hasFullscreenCover =
    options.FullscreenCoverStretch === 'true' ||
    options.FullScreenBookCover === 'true' ||
    options.BookCoverFullScreen === 'true';
  if (!hasFullscreenCover) {
    warnings.push('請在 Kobo「設定 → 省電和隱私權設定」開啟「顯示全螢幕書封」，待機圖才能滿版顯示。');
  }
  if (options.FullscreenCoverInfoPanel === 'true') {
    warnings.push('目前待機畫面會顯示「休眠中」資訊黑框，建議在 Kobo「設定 → 省電和隱私權設定」關閉「顯示資訊面板」。');
  }

  return { exists: true, options, warnings };
}

const readingStatusCache = new Map<
  string,
  { mtimeMs: number; size: number; status: KoboReadingStatus }
>();

/**
 * 以純唯讀＋immutable 模式查詢 `.kobo/KoboReader.sqlite`，
 * 檢查是否至少有一本「已下載且閱讀中（ReadStatus = 1）」的書籍。
 * 不會寫入任何資料或建立 -wal/-shm，並以檔案 mtime/size 快取避免輪詢重複開檔。
 */
export function readKoboReadingStatus(koboDir: string): KoboReadingStatus {
  const dbPath = join(koboDir, 'KoboReader.sqlite');
  if (!existsSync(dbPath)) {
    return { checked: false, activeBookCount: null, bookmarkCount: null };
  }

  let st;
  try {
    st = statSync(dbPath);
  } catch {
    return { checked: false, activeBookCount: null, bookmarkCount: null };
  }

  const cached = readingStatusCache.get(dbPath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached.status;
  }

  let db: DatabaseSync | null = null;
  try {
    const uri = `${pathToFileURL(dbPath).href}?mode=ro&immutable=1`;
    db = new DatabaseSync(uri, { readOnly: true });
    const row = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM content
         WHERE ContentType = '6'
           AND ReadStatus = 1
           AND (IsDownloaded = 'true' OR IsDownloaded = 1)`,
      )
      .get() as { cnt?: number } | undefined;

    let bookmarkCount: number | null = null;
    try {
      const bmRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM Bookmark
           WHERE (Hidden IS NULL OR (Hidden != 'true' AND Hidden != 1))
             AND (
               (Text IS NOT NULL AND length(trim(Text)) > 0)
               OR (Annotation IS NOT NULL AND length(trim(Annotation)) > 0)
               OR (ContextString IS NOT NULL AND length(trim(ContextString)) > 0)
             )`,
        )
        .get() as { cnt?: number } | undefined;
      bookmarkCount = Number(bmRow?.cnt ?? 0);
    } catch {
      bookmarkCount = null;
    }

    const status: KoboReadingStatus = {
      checked: true,
      activeBookCount: Number(row?.cnt ?? 0),
      bookmarkCount,
    };
    readingStatusCache.set(dbPath, { mtimeMs: st.mtimeMs, size: st.size, status });
    return status;
  } catch {
    return { checked: false, activeBookCount: null, bookmarkCount: null };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close error
    }
  }
}

function normalizeBookmarkType(rawType: string | null | undefined, annotation: string): ReadingNoteType {
  const lower = (rawType || '').toLowerCase();
  if (lower === 'dogear') return 'dogear';
  if (lower === 'note' || annotation.trim().length > 0) return 'note';
  return 'highlight';
}

function cleanExcerptText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function appendEllipsisIfNeeded(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (/(?:…|\.{3})$/.test(trimmed)) return trimmed;
  return `${trimmed}…`;
}

function cleanChapterTitle(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  // 排除 Kobo 內部章節檔名（如 xhtml/p-001.xhtml）
  if (/\.(x?html?|xml)$/i.test(trimmed) || trimmed.includes('/')) return '';
  return trimmed;
}

/**
 * 以純唯讀＋immutable 模式讀取 Kobo `.kobo/KoboReader.sqlite` 的劃線、筆記與書籤摘錄。
 */
export function readKoboBookmarks(koboDir: string): KoboImportedBookmarkInput[] {
  const dbPath = join(koboDir, 'KoboReader.sqlite');
  if (!existsSync(dbPath)) {
    throw new Error('在 Kobo 裝置中找不到 .kobo/KoboReader.sqlite。');
  }

  let db: DatabaseSync | null = null;
  try {
    const uri = `${pathToFileURL(dbPath).href}?mode=ro&immutable=1`;
    db = new DatabaseSync(uri, { readOnly: true });

    const rows = db
      .prepare(
        `SELECT b.BookmarkID AS bookmarkId,
                b.Type AS rawType,
                b.Text AS text,
                b.Annotation AS annotation,
                b.ContextString AS contextString,
                b.ChapterProgress AS chapterProgress,
                b.DateCreated AS dateCreated,
                b.DateModified AS dateModified,
                book.Title AS bookTitle,
                book.Attribution AS author,
                ch.Title AS chapterTitle
         FROM Bookmark b
         LEFT JOIN content book ON b.VolumeID = book.ContentID
         LEFT JOIN content ch ON b.ContentID = ch.ContentID
         WHERE (b.Hidden IS NULL OR (b.Hidden != 'true' AND b.Hidden != 1))
         ORDER BY COALESCE(b.DateModified, b.DateCreated) DESC`,
      )
      .all() as Array<{
      bookmarkId: string;
      rawType: string | null;
      text: string | null;
      annotation: string | null;
      contextString: string | null;
      chapterProgress: number | null;
      dateCreated: string | null;
      dateModified: string | null;
      bookTitle: string | null;
      author: string | null;
      chapterTitle: string | null;
    }>;

    const results: KoboImportedBookmarkInput[] = [];
    for (const row of rows) {
      if (!row.bookmarkId) continue;
      const annotation = cleanExcerptText(row.annotation);
      const type = normalizeBookmarkType(row.rawType, annotation);
      const primaryText = cleanExcerptText(row.text);
      const fallbackContext = cleanExcerptText(row.contextString);
      const rawQuote = primaryText || fallbackContext;
      const quoteText = type === 'dogear' && rawQuote ? appendEllipsisIfNeeded(rawQuote) : rawQuote;

      // 略過既無原文也無筆記的空標記
      if (!quoteText && !annotation) continue;

      const progress =
        typeof row.chapterProgress === 'number' && Number.isFinite(row.chapterProgress)
          ? Math.max(0, Math.min(100, Math.round(row.chapterProgress * 100)))
          : null;

      results.push({
        bookmarkId: row.bookmarkId,
        type,
        bookTitle: (row.bookTitle || '').trim() || '未命名書籍',
        author: (row.author || '').trim(),
        chapterTitle: cleanChapterTitle(row.chapterTitle),
        chapterProgress: progress,
        quoteText,
        annotation,
        highlightedAt: row.dateCreated || row.dateModified || new Date().toISOString(),
      });
    }

    return results;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close error
    }
  }
}

export interface ScreensaverInspection {
  exists: boolean;
  images: Array<{ name: string; size: number; path: string }>;
  junk: Array<{ name: string; size: number; path: string }>;
  other: Array<{ name: string; size: number; path: string }>;
}

export function inspectScreensaverDir(screensaverDir: string): ScreensaverInspection {
  if (!existsSync(screensaverDir)) {
    return { exists: false, images: [], junk: [], other: [] };
  }

  const entries = readdirSync(screensaverDir).sort();
  const images: ScreensaverInspection['images'] = [];
  const junk: ScreensaverInspection['junk'] = [];
  const other: ScreensaverInspection['other'] = [];

  for (const name of entries) {
    const fullPath = join(screensaverDir, name);
    let st;
    try {
      st = statSync(fullPath);
    } catch {
      continue;
    }
    if (!st.isFile()) continue;

    if (isJunkFileName(name)) {
      junk.push({ name, size: st.size, path: fullPath });
    } else if (isValidScreensaverImage(name)) {
      images.push({ name, size: st.size, path: fullPath });
    } else {
      other.push({ name, size: st.size, path: fullPath });
    }
  }

  return { exists: true, images, junk, other };
}

export function cleanScreensaverJunk(screensaverDir: string): string[] {
  if (!existsSync(screensaverDir)) return [];
  const removed: string[] = [];
  for (const name of readdirSync(screensaverDir)) {
    if (!isJunkFileName(name)) continue;
    if (safeUnlinkSync(join(screensaverDir, name))) {
      removed.push(name);
    }
  }
  return removed;
}

export interface BackupManifest {
  version: number;
  createdAt: string;
  deviceKey: string;
  modelName: string;
  firmware: string;
  hadScreensaverDir: boolean;
  skippedJunkFiles: string[];
  files: Array<{ name: string; size: number; sha256: string }>;
}

export interface EjectResult {
  elapsedMs: number;
  output: string;
  unmounted: boolean;
  attempts: number;
  error?: string;
}

export interface EjectOptions {
  /** 寫入磁碟後先稍候片刻再退片，避開系統索引／檔案管理員短暫佔用 */
  settleMs?: number;
  maxAttempts?: number;
  retryDelaysMs?: number[];
  /** 僅供測試注入 */
  execCommand?: (file: string, args: string[], timeoutMs: number) => Promise<{ stdout: string; stderr: string }>;
  checkMounted?: (mountPoint: string) => boolean;
}

export interface MountCandidate {
  volumeName: string;
  mountPoint: string;
}

async function defaultExecCommand(
  file: string,
  args: string[],
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string }> {
  const res = await execFileAsync(file, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
  });
  return { stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

export function extractWindowsDriveLetter(mountPoint: string): string | null {
  const match = mountPoint.trim().match(/^([A-Za-z]):(?:[\\/].*)?$/);
  return match ? `${match[1].toUpperCase()}:` : null;
}

export function buildWindowsEjectScript(driveLetter: string): string {
  if (!/^[A-Z]:$/.test(driveLetter)) {
    throw new Error(`無效的 Windows 磁碟機代號：${driveLetter}`);
  }
  return [
    `$drive = '${driveLetter}'`,
    `$shell = New-Object -ComObject Shell.Application`,
    `$item = $shell.Namespace(17).ParseName($drive + '\\')`,
    `if (-not $item) { $item = $shell.Namespace(17).ParseName($drive) }`,
    `if (-not $item) { Write-Output "Already unmounted $drive"; exit 0 }`,
    `$item.InvokeVerb('Eject')`,
    `for ($i = 0; $i -lt 30; $i++) {`,
    `  Start-Sleep -Milliseconds 150`,
    `  if (-not (Test-Path ($drive + '\\'))) { Write-Output "Ejected $drive"; exit 0 }`,
    `}`,
    `Write-Error "Drive $drive is still mounted"`,
    `exit 1`,
  ].join('; ');
}

function listSubdirMounts(rootDir: string, maxDepth = 1): MountCandidate[] {
  if (!existsSync(rootDir)) return [];
  let entries: string[];
  try {
    entries = readdirSync(rootDir);
  } catch {
    return [];
  }

  const results: MountCandidate[] = [];
  for (const entry of entries) {
    const mountPoint = join(rootDir, entry);
    results.push({ volumeName: entry, mountPoint });

    if (maxDepth > 1) {
      let subEntries: string[] = [];
      try {
        subEntries = readdirSync(mountPoint);
      } catch {
        continue;
      }
      for (const sub of subEntries) {
        if (sub.startsWith('.')) continue;
        results.push({
          volumeName: sub,
          mountPoint: join(mountPoint, sub),
        });
      }
    }
  }
  return results;
}

export function listDefaultMountCandidates(platform: NodeJS.Platform = process.platform): MountCandidate[] {
  if (platform === 'darwin') {
    return listSubdirMounts('/Volumes', 1);
  }

  if (platform === 'win32') {
    const candidates: MountCandidate[] = [];
    // 掃描 D:\ 至 Z:\（略過軟碟 A:/B: 與系統磁碟 C:）
    for (let code = 68; code <= 90; code++) {
      const letter = String.fromCharCode(code);
      const volumeName = `${letter}:`;
      const mountPoint = `${letter}:\\`;
      if (existsSync(mountPoint)) {
        candidates.push({ volumeName, mountPoint });
      }
    }
    return candidates;
  }

  // Linux / 其他 POSIX：常見自動掛載根目錄（含 /media/<user>/<vol>、/run/media/<user>/<vol>）
  const seen = new Set<string>();
  const candidates: MountCandidate[] = [];
  for (const [root, depth] of [
    ['/run/media', 2],
    ['/media', 2],
    ['/mnt', 1],
  ] as const) {
    for (const item of listSubdirMounts(root, depth)) {
      if (seen.has(item.mountPoint)) continue;
      seen.add(item.mountPoint);
      candidates.push(item);
    }
  }
  return candidates;
}

function parseLsofCommandNames(stdout: string): string[] {
  const names = new Set<string>();
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.startsWith('c')) continue;
    const name = line.slice(1).trim();
    if (name && name !== 'lsof') names.add(name);
  }
  return Array.from(names).slice(0, 4);
}
export interface KoboSyncOptions {
  volumesRoot?: string;
  backupRoot: string;
  platform?: NodeJS.Platform;
  listMountCandidates?: () => MountCandidate[];
}

export class KoboSyncService {
  private readonly volumesRoot?: string;
  private readonly backupRoot: string;
  private readonly platform: NodeJS.Platform;
  private readonly listMountCandidates?: () => MountCandidate[];

  constructor(opts: KoboSyncOptions) {
    this.volumesRoot = opts.volumesRoot;
    this.backupRoot = opts.backupRoot;
    this.platform = opts.platform ?? process.platform;
    this.listMountCandidates = opts.listMountCandidates;
    mkdirSync(this.backupRoot, { recursive: true });
  }

  private getBackupPaths(deviceKey: string) {
    const deviceDir = join(this.backupRoot, deviceKey);
    const originalDir = join(deviceDir, 'original');
    return {
      deviceDir,
      originalDir,
      originalFilesDir: join(originalDir, 'files'),
      manifestPath: join(originalDir, 'manifest.json'),
    };
  }

  /**
   * 若新目錄尚無備份但舊 PoC `.kobo-backup/<deviceKey>/original/manifest.json` 存在，
   * 自動安全複製遷移，確保絕不遺失或覆寫使用者的原始待機圖。
   */
  private migrateLegacyBackupIfNeeded(deviceKey: string): void {
    const target = this.getBackupPaths(deviceKey);
    if (existsSync(target.manifestPath)) return;

    const legacyOriginal = join(LEGACY_POC_BACKUP_DIR, deviceKey, 'original');
    if (existsSync(join(legacyOriginal, 'manifest.json'))) {
      mkdirSync(target.deviceDir, { recursive: true });
      cpSync(legacyOriginal, target.originalDir, { recursive: true });
    }
  }

  detectDevices(): ConnectedKoboDevice[] {
    const candidates: MountCandidate[] = this.listMountCandidates
      ? this.listMountCandidates()
      : this.volumesRoot
        ? listSubdirMounts(this.volumesRoot, 1)
        : listDefaultMountCandidates(this.platform);

    const devices: ConnectedKoboDevice[] = [];
    for (const { volumeName, mountPoint } of candidates) {
      const koboDir = join(mountPoint, '.kobo');
      const versionFile = join(koboDir, 'version');

      try {
        if (!existsSync(versionFile)) continue;
        const versionText = readFileSync(versionFile, 'utf8');
        const parsed = parseKoboVersion(versionText);
        this.migrateLegacyBackupIfNeeded(parsed.deviceKey);

        const screensaverDir = join(koboDir, 'screensaver');
        const ss = inspectScreensaverDir(screensaverDir);
        const powerOptions = readPowerOptions(koboDir);
        const readingStatus = readKoboReadingStatus(koboDir);
        if (readingStatus.checked && readingStatus.activeBookCount === 0) {
          powerOptions.warnings.push(
            '偵測到 Kobo 目前沒有已下載的「閱讀中」書籍，休眠時將不會顯示自訂待機圖；請在閱讀器下載並打開任一本書。',
          );
        }
        const backupPaths = this.getBackupPaths(parsed.deviceKey);

        devices.push({
          volumeName,
          mountPoint,
          ...parsed,
          powerOptions,
          readingStatus,
          screensaver: {
            exists: ss.exists,
            images: ss.images.map((i) => ({ name: i.name, size: i.size })),
            junkCount: ss.junk.length,
            junkFiles: ss.junk.map((j) => j.name),
          },
          hasOriginalBackup: existsSync(backupPaths.manifestPath),
        });
      } catch {
        // 略過無權限或非 Kobo 磁碟區
      }
    }

    return devices;
  }

  backupOriginal(device: ConnectedKoboDevice, force = false): {
    alreadyBackedUp: boolean;
    manifestPath: string;
    manifest: BackupManifest;
  } {
    this.migrateLegacyBackupIfNeeded(device.deviceKey);
    const paths = this.getBackupPaths(device.deviceKey);

    if (existsSync(paths.manifestPath) && !force) {
      const existing = JSON.parse(readFileSync(paths.manifestPath, 'utf8')) as BackupManifest;
      return { alreadyBackedUp: true, manifestPath: paths.manifestPath, manifest: existing };
    }

    if (force && existsSync(paths.originalDir)) {
      rmSync(paths.originalDir, { recursive: true, force: true });
    }

    mkdirSync(paths.originalFilesDir, { recursive: true });
    const screensaverDir = join(device.mountPoint, '.kobo', 'screensaver');
    const current = inspectScreensaverDir(screensaverDir);
    const files: BackupManifest['files'] = [];

    for (const img of current.images) {
      const buf = readFileSync(img.path);
      const hash = sha256Buffer(buf);
      writeFileSync(join(paths.originalFilesDir, img.name), buf);
      files.push({ name: img.name, size: buf.length, sha256: hash });
    }

    const manifest: BackupManifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      deviceKey: device.deviceKey,
      modelName: device.model.name,
      firmware: device.firmware,
      hadScreensaverDir: current.exists,
      skippedJunkFiles: current.junk.map((j) => j.name),
      files,
    };

    writeFileSync(paths.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    return { alreadyBackedUp: false, manifestPath: paths.manifestPath, manifest };
  }

  deployBuffers(
    device: ConnectedKoboDevice,
    items: Array<{ filename: string; buffer: Buffer }>,
  ): {
    elapsedMs: number;
    backupCreated: boolean;
    clearedImages: number;
    clearedJunk: number;
    remainingJunk: number;
    files: Array<{ name: string; size: number; sha256: string }>;
  } {
    if (items.length === 0) {
      throw new Error('至少需要一張卡片才能部署至 Kobo。');
    }

    const t0 = performance.now();
    const backup = this.backupOriginal(device);

    const screensaverDir = join(device.mountPoint, '.kobo', 'screensaver');
    mkdirSync(screensaverDir, { recursive: true });

    const before = inspectScreensaverDir(screensaverDir);
    for (const f of [...before.images, ...before.junk]) {
      safeUnlinkSync(f.path);
    }

    const deployed: Array<{ name: string; size: number; sha256: string }> = [];
    for (const item of items) {
      const destPath = join(screensaverDir, item.filename);
      const srcHash = sha256Buffer(item.buffer);
      writeFileCleanSync(destPath, item.buffer);

      const verifyHash = sha256File(destPath);
      if (verifyHash !== srcHash) {
        throw new Error(`寫入驗證失敗（SHA-256 不一致）：${item.filename}`);
      }
      deployed.push({ name: item.filename, size: item.buffer.length, sha256: verifyHash });
    }

    // 寫入後必須立即清掃 macOS 於 FAT32 自動衍生的 `._*.png`
    const postSwept = cleanScreensaverJunk(screensaverDir);
    const after = inspectScreensaverDir(screensaverDir);

    return {
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      backupCreated: !backup.alreadyBackedUp,
      clearedImages: before.images.length,
      clearedJunk: before.junk.length + postSwept.length,
      remainingJunk: after.junk.length,
      files: deployed,
    };
  }

  restoreOriginal(device: ConnectedKoboDevice): {
    elapsedMs: number;
    restored: Array<{ name: string; size: number; sha256: string }>;
    removedScreensaverDir: boolean;
    remainingJunk: number;
  } {
    this.migrateLegacyBackupIfNeeded(device.deviceKey);
    const paths = this.getBackupPaths(device.deviceKey);
    if (!existsSync(paths.manifestPath)) {
      throw new Error(`找不到裝置 ${device.model.name} 的原始備份，無法還原。`);
    }

    const t0 = performance.now();
    const manifest = JSON.parse(readFileSync(paths.manifestPath, 'utf8')) as BackupManifest;
    const screensaverDir = join(device.mountPoint, '.kobo', 'screensaver');

    if (existsSync(screensaverDir)) {
      const current = inspectScreensaverDir(screensaverDir);
      for (const f of [...current.images, ...current.junk]) {
        safeUnlinkSync(f.path);
      }
    }

    if (!manifest.hadScreensaverDir) {
      if (existsSync(screensaverDir)) {
        rmSync(screensaverDir, { recursive: true, force: true });
      }
      return {
        elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
        restored: [],
        removedScreensaverDir: true,
        remainingJunk: 0,
      };
    }

    mkdirSync(screensaverDir, { recursive: true });
    const restored: Array<{ name: string; size: number; sha256: string }> = [];

    for (const entry of manifest.files) {
      const srcPath = join(paths.originalFilesDir, entry.name);
      if (!existsSync(srcPath)) {
        throw new Error(`原始備份檔遺失：${entry.name}`);
      }
      const buf = readFileSync(srcPath);
      const destPath = join(screensaverDir, entry.name);
      writeFileCleanSync(destPath, buf);

      const verifyHash = sha256File(destPath);
      if (verifyHash !== entry.sha256) {
        throw new Error(`還原驗證失敗（SHA-256 不一致）：${entry.name}`);
      }
      restored.push({ name: entry.name, size: buf.length, sha256: verifyHash });
    }

    cleanScreensaverJunk(screensaverDir);
    const after = inspectScreensaverDir(screensaverDir);

    return {
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      restored,
      removedScreensaverDir: false,
      remainingJunk: after.junk.length,
    };
  }

  async eject(device: ConnectedKoboDevice, opts: EjectOptions = {}): Promise<EjectResult> {
    const platform = this.platform;
    if (platform !== 'darwin' && platform !== 'win32' && platform !== 'linux' && !opts.execCommand) {
      throw new Error(`目前尚未自動支援此作業系統的安全退片，請於系統手動安全移除 ${device.mountPoint}`);
    }

    const t0 = performance.now();
    const settleMs = opts.settleMs ?? 0;
    const maxAttempts = opts.maxAttempts ?? 4;
    const retryDelaysMs = opts.retryDelaysMs ?? [450, 900, 1400];
    const run = opts.execCommand ?? defaultExecCommand;
    const isMounted = opts.checkMounted ?? ((p: string) => existsSync(p));

    if (settleMs > 0) {
      await sleep(settleMs);
    }

    let lastErrorText = '';
    let output = '';

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (!isMounted(device.mountPoint)) {
        return {
          elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
          output: output || 'Volume already unmounted',
          unmounted: true,
          attempts: attempt,
        };
      }

      try {
        if (platform === 'win32') {
          const driveLetter = extractWindowsDriveLetter(device.mountPoint);
          if (!driveLetter) {
            throw new Error(`無法解析 Windows 磁碟機代號：${device.mountPoint}`);
          }
          const script = buildWindowsEjectScript(driveLetter);
          const res = await run(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-STA', '-Command', script],
            15_000,
          );
          output = res.stdout.trim();
        } else if (platform === 'linux') {
          const res = await run('umount', [device.mountPoint], 15_000);
          output = res.stdout.trim();
        } else {
          const res = await run('diskutil', ['eject', device.mountPoint], 15_000);
          output = res.stdout.trim();
        }

        const deadline = Date.now() + 4000;
        while (isMounted(device.mountPoint) && Date.now() < deadline) {
          await sleep(100);
        }

        if (!isMounted(device.mountPoint)) {
          return {
            elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
            output,
            unmounted: true,
            attempts: attempt,
          };
        }

        lastErrorText = `磁碟 ${device.mountPoint} 尚未卸載`;
        if (attempt < maxAttempts) {
          const delay = retryDelaysMs[attempt - 1] ?? retryDelaysMs[retryDelaysMs.length - 1] ?? 1000;
          await sleep(delay);
        }
      } catch (err: unknown) {
        const e = err as { stderr?: string; stdout?: string; message?: string };
        lastErrorText = (e.stderr || e.stdout || e.message || '').trim();

        if (!isMounted(device.mountPoint)) {
          return {
            elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
            output: lastErrorText,
            unmounted: true,
            attempts: attempt,
          };
        }

        if (attempt < maxAttempts) {
          const delay = retryDelaysMs[attempt - 1] ?? retryDelaysMs[retryDelaysMs.length - 1] ?? 1000;
          await sleep(delay);
        }
      }
    }

    if (platform === 'win32') {
      throw new Error(
        `無法自動安全退片（磁碟 ${device.volumeName} 可能正被檔案總管或背景程式佔用），請關閉相關視窗後再按「安全退片」，或點選工作列「安全地移除硬體並退出媒體」。${lastErrorText ? `（${lastErrorText.split(/\r?\n/)[0]}）` : ''}`,
      );
    }

    if (platform === 'linux') {
      throw new Error(
        `無法自動安全退片（${device.mountPoint} 可能正被佔用），請於檔案管理員手動卸載。${lastErrorText ? `（${lastErrorText.split(/\r?\n/)[0]}）` : ''}`,
      );
    }

    // macOS：多次重試仍被佔用時，嘗試查詢佔用程序以提供具體指引
    let holders: string[] = [];
    try {
      const lsofRes = await run('lsof', ['-F', 'c', '+f', '--', device.mountPoint], 1500);
      holders = parseLsofCommandNames(lsofRes.stdout);
    } catch {
      // root 權限程序（如 Spotlight mds_stores）或無權限時忽略
    }

    if (holders.length > 0) {
      throw new Error(
        `無法自動安全退片（磁碟正被 ${holders.join('、')} 佔用），請關閉相關視窗後再按「安全退片」，或由 Finder 手動退出。`,
      );
    }

    throw new Error(
      `無法自動安全退片（磁碟正被 Finder、終端機或 macOS Spotlight 佔用），請稍候再按「安全退片」或由 Finder 手動退出。${lastErrorText ? `（${lastErrorText.split(/\r?\n/)[0]}）` : ''}`,
    );
  }
}

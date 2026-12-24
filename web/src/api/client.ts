import type {
  AppSettings,
  AppSettingsPatch,
  ArchiveImportOptions,
  ArchiveImportResult,
  ArchivePreviewResult,
  AssetRecord,
  CardKind,
  CardRecord,
  ConnectedKoboDevice,
  DbBackupRecord,
  DeployMode,
  DeviceSpec,
  ExcerptAlign,
  ExcerptFrame,
  FontPackStatus,
  ReadingNoteBookSummary,
  ReadingNoteRecord,
  ReadingNoteType,
  RenderMeta,
  StorageOverview,
  TemplateId,
  TemplateMeta,
} from '../../../shared/types';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((payload as { error?: string }).error || `請求失敗 (${res.status})`);
  }
  return payload as T;
}

export async function fetchTemplatesAndDevices(): Promise<{
  templates: TemplateMeta[];
  devices: DeviceSpec[];
}> {
  return apiJson('/api/templates');
}

export async function fetchCards(params?: {
  kind?: CardKind;
  templateId?: TemplateId;
  search?: string;
  pinned?: boolean;
  inDeck?: boolean;
}): Promise<CardRecord[]> {
  const sp = new URLSearchParams();
  if (params?.kind) sp.set('kind', params.kind);
  if (params?.templateId) sp.set('templateId', params.templateId);
  if (params?.search) sp.set('search', params.search);
  if (params?.pinned !== undefined) sp.set('pinned', String(params.pinned));
  if (params?.inDeck !== undefined) sp.set('inDeck', String(params.inDeck));
  const qs = sp.toString();
  const res = await apiJson<{ cards: CardRecord[] }>(`/api/cards${qs ? `?${qs}` : ''}`);
  return res.cards;
}

export async function createCard(input: {
  kind?: CardKind;
  templateId: TemplateId;
  title?: string;
  tags?: string[];
  data?: Record<string, unknown>;
  notesMarkdown?: string;
  assetId?: string | null;
  pinned?: boolean;
  inDeck?: boolean;
  useSample?: boolean;
}): Promise<CardRecord> {
  const res = await apiJson<{ card: CardRecord }>('/api/cards', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.card;
}

export async function updateCard(
  id: string,
  patch: Partial<{
    kind: CardKind;
    title: string;
    tags: string[];
    data: Record<string, unknown>;
    notesMarkdown: string;
    assetId: string | null;
    pinned: boolean;
    inDeck: boolean;
    deckOrder: number;
  }>,
): Promise<CardRecord> {
  const res = await apiJson<{ card: CardRecord }>(`/api/cards/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.card;
}

export async function promoteCard(id: string): Promise<CardRecord> {
  const res = await apiJson<{ card: CardRecord }>(`/api/cards/${id}/promote`, {
    method: 'POST',
  });
  return res.card;
}

export async function reorderDeck(cardIds: string[]): Promise<CardRecord[]> {
  const res = await apiJson<{ deck: CardRecord[] }>('/api/cards/deck/reorder', {
    method: 'POST',
    body: JSON.stringify({ cardIds }),
  });
  return res.deck;
}

export async function deleteCard(id: string): Promise<void> {
  await apiJson(`/api/cards/${id}`, { method: 'DELETE' });
}

export async function fetchAssets(): Promise<AssetRecord[]> {
  const res = await apiJson<{ assets: AssetRecord[] }>('/api/assets');
  return res.assets;
}

export async function uploadAsset(file: File): Promise<AssetRecord> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/assets', { method: 'POST', body: form });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((payload as { error?: string }).error || '圖片上傳失敗');
  }
  return (payload as { asset: AssetRecord }).asset;
}

export async function deleteAsset(
  id: string,
): Promise<{ ok: boolean; id: string; clearedCardIds: string[] }> {
  return apiJson(`/api/assets/${id}`, { method: 'DELETE' });
}

export async function renderPreview(
  input: {
    templateId: TemplateId;
    deviceId: string;
    data: Record<string, unknown>;
    assetId: string | null;
  },
  signal?: AbortSignal,
): Promise<{ blob: Blob; meta: RenderMeta }> {
  const res = await fetch('/api/render/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || `渲染失敗 (${res.status})`);
  }

  const blob = await res.blob();
  const meta: RenderMeta = {
    pages: Number(res.headers.get('X-Eink-Pages') || '1'),
    overflow: res.headers.get('X-Eink-Overflow') === 'true',
    width: Number(res.headers.get('X-Eink-Width') || '1072'),
    height: Number(res.headers.get('X-Eink-Height') || '1448'),
    renderMs: Number(res.headers.get('X-Eink-Render-Ms') || '0'),
    ditherMs: Number(res.headers.get('X-Eink-Dither-Ms') || '0'),
    bytes: Number(res.headers.get('X-Eink-Bytes') || String(blob.size)),
    cached: res.headers.get('X-Eink-Cached') === 'true',
  };

  return { blob, meta };
}

export interface DeviceStatusPayload {
  connected: boolean;
  device: ConnectedKoboDevice | null;
  devices: ConnectedKoboDevice[];
}

export async function fetchDeviceStatus(): Promise<DeviceStatusPayload> {
  return apiJson('/api/device/status');
}

export function subscribeDeviceEvents(onUpdate: (payload: DeviceStatusPayload) => void): () => void {
  const es = new EventSource('/api/device/events');
  es.addEventListener('device', (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent).data) as DeviceStatusPayload;
      onUpdate(data);
    } catch {
      // ignore malformed event
    }
  });
  return () => es.close();
}

export async function deployToKobo(input: {
  mode: DeployMode;
  cardId?: string;
  templateId?: TemplateId;
  data?: Record<string, unknown>;
  assetId?: string | null;
  cardIds?: string[];
  ejectAfter: boolean;
}): Promise<{
  ok: boolean;
  mode: DeployMode;
  sync: { elapsedMs: number; files: Array<{ name: string; size: number }>; clearedJunk: number };
  eject: { elapsedMs: number; unmounted: boolean; error?: string } | null;
}> {
  return apiJson('/api/device/deploy', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function restoreKobo(ejectAfter = false): Promise<{
  ok: boolean;
  restore: { restored: Array<{ name: string }>; elapsedMs: number };
  eject: { unmounted: boolean; error?: string } | null;
}> {
  return apiJson('/api/device/restore', {
    method: 'POST',
    body: JSON.stringify({ ejectAfter }),
  });
}

export async function ejectKobo(): Promise<{ ok: boolean; eject: { unmounted: boolean; elapsedMs: number } }> {
  return apiJson('/api/device/eject', { method: 'POST' });
}

export async function fetchFontStatus(): Promise<FontPackStatus> {
  return apiJson('/api/fonts/status');
}

export async function installFonts(): Promise<FontPackStatus> {
  return apiJson('/api/fonts/install', {
    method: 'POST',
    body: JSON.stringify({ background: true }),
  });
}

// ── 管線 A：閱讀書摘庫 API ────────────────────────────────────────────────────

export interface ReadingNotesQuery {
  bookTitle?: string;
  type?: ReadingNoteType;
  starred?: boolean;
  search?: string;
}

function buildNotesQueryString(params?: ReadingNotesQuery): string {
  const sp = new URLSearchParams();
  if (params?.bookTitle) sp.set('bookTitle', params.bookTitle);
  if (params?.type) sp.set('type', params.type);
  if (params?.starred !== undefined) sp.set('starred', String(params.starred));
  if (params?.search) sp.set('search', params.search);
  return sp.toString();
}

export async function fetchReadingNotes(params?: ReadingNotesQuery): Promise<{
  notes: ReadingNoteRecord[];
  books: ReadingNoteBookSummary[];
  total: number;
}> {
  const qs = buildNotesQueryString(params);
  return apiJson(`/api/notes${qs ? `?${qs}` : ''}`);
}

export async function syncKoboReadingNotes(): Promise<{
  ok: boolean;
  deviceName: string;
  sync: { created: number; updated: number; unchanged: number; total: number };
  notes: ReadingNoteRecord[];
  books: ReadingNoteBookSummary[];
}> {
  return apiJson('/api/notes/sync-kobo', { method: 'POST' });
}

export async function updateReadingNote(
  id: string,
  patch: Partial<{
    bookTitle: string;
    author: string;
    chapterTitle: string;
    quoteText: string;
    annotation: string;
    tags: string[];
    starred: boolean;
  }>,
): Promise<{ note: ReadingNoteRecord; books: ReadingNoteBookSummary[] }> {
  return apiJson(`/api/notes/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function deleteReadingNote(id: string): Promise<{ ok: boolean; books: ReadingNoteBookSummary[] }> {
  return apiJson(`/api/notes/${id}`, { method: 'DELETE' });
}

export async function convertNotesToCards(input: {
  noteIds: string[];
  inDeck?: boolean;
  align?: ExcerptAlign;
  frameStyle?: ExcerptFrame;
}): Promise<{ ok: boolean; cards: CardRecord[] }> {
  return apiJson('/api/notes/to-cards', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getNotesExportUrl(format: 'markdown' | 'json', params?: ReadingNotesQuery): string {
  const qs = buildNotesQueryString(params);
  return `/api/notes/export/${format}${qs ? `?${qs}` : ''}`;
}

// ── 設定中心（Settings & Storage）API ─────────────────────────────────────────

export async function fetchSettings(): Promise<AppSettings> {
  const res = await apiJson<{ settings: AppSettings }>('/api/settings');
  return res.settings;
}

export async function updateSettings(patch: AppSettingsPatch): Promise<AppSettings> {
  const res = await apiJson<{ settings: AppSettings }>('/api/settings', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.settings;
}

export async function fetchStorageOverview(): Promise<StorageOverview> {
  const res = await apiJson<{ storage: StorageOverview }>('/api/settings/storage');
  return res.storage;
}

export async function createManualDbBackup(): Promise<{
  ok: boolean;
  backup: DbBackupRecord;
  storage: StorageOverview;
}> {
  return apiJson('/api/settings/backups', { method: 'POST' });
}

// ── 系統可讀封存檔（Portable Archive）API ─────────────────────────────────────

function parseAttachmentFilename(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      // fallback below
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(header);
  return plainMatch?.[1]?.trim() || fallback;
}

export async function exportPortableArchiveFile(): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch('/api/transfer/export-archive', { method: 'GET' });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error((payload as { error?: string }).error || `封存匯出失敗 (${res.status})`);
  }
  const blob = await res.blob();
  const filename = parseAttachmentFilename(
    res.headers.get('Content-Disposition'),
    'eink-board-backup.zip',
  );
  return { blob, filename };
}

function buildArchiveImportFormData(
  file: File,
  options?: Partial<ArchiveImportOptions>,
): FormData {
  const form = new FormData();
  form.append('file', file);
  if (options?.mode) form.append('mode', options.mode);
  if (options?.cardConflict) form.append('cardConflict', options.cardConflict);
  if (options?.includeSettings !== undefined) {
    form.append('includeSettings', String(options.includeSettings));
  }
  return form;
}

export async function previewArchiveImport(
  file: File,
  options?: Partial<ArchiveImportOptions>,
): Promise<ArchivePreviewResult> {
  const res = await fetch('/api/transfer/import-archive/preview', {
    method: 'POST',
    body: buildArchiveImportFormData(file, options),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((payload as { error?: string }).error || `封存預覽失敗 (${res.status})`);
  }
  return payload as ArchivePreviewResult;
}

export async function importArchiveFile(
  file: File,
  options?: Partial<ArchiveImportOptions>,
): Promise<ArchiveImportResult> {
  const res = await fetch('/api/transfer/import-archive', {
    method: 'POST',
    body: buildArchiveImportFormData(file, options),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((payload as { error?: string }).error || `封存匯入失敗 (${res.status})`);
  }
  return payload as ArchiveImportResult;
}

// ── M2-4：人可讀匯出（單卡 PDF / Markdown / HTML & 整庫 Markdown .zip / 離線 HTML） ──

export async function exportCardFile(
  format: 'pdf' | 'markdown' | 'html',
  input: {
    cardId?: string;
    templateId: TemplateId;
    kind?: CardKind;
    title?: string;
    tags?: string[];
    data: Record<string, unknown>;
    notesMarkdown?: string;
    assetId?: string | null;
    pinned?: boolean;
    inDeck?: boolean;
    deviceId?: string;
  },
): Promise<{ blob: Blob; filename: string; pages?: number; overflow?: boolean }> {
  const res = await fetch(`/api/transfer/export-card/${format}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error((payload as { error?: string }).error || `卡片匯出失敗 (${res.status})`);
  }

  const blob = await res.blob();
  const ext = format === 'markdown' ? 'md' : format;
  const filename = parseAttachmentFilename(
    res.headers.get('Content-Disposition'),
    `${input.templateId}.${ext}`,
  );
  const pagesHeader = res.headers.get('X-Eink-Pages');
  return {
    blob,
    filename,
    pages: pagesHeader ? Number(pagesHeader) : undefined,
    overflow: res.headers.get('X-Eink-Overflow') === 'true',
  };
}

export async function exportLibraryMarkdownZipFile(): Promise<{
  blob: Blob;
  filename: string;
  counts: { cards: number; readingNotes: number; assets: number };
}> {
  const res = await fetch('/api/transfer/export-markdown', { method: 'GET' });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error((payload as { error?: string }).error || `整庫 Markdown 匯出失敗 (${res.status})`);
  }
  const blob = await res.blob();
  const filename = parseAttachmentFilename(
    res.headers.get('Content-Disposition'),
    'eink-board-markdown.zip',
  );
  return {
    blob,
    filename,
    counts: {
      cards: Number(res.headers.get('X-Eink-Export-Cards') || '0'),
      readingNotes: Number(res.headers.get('X-Eink-Export-Notes') || '0'),
      assets: Number(res.headers.get('X-Eink-Export-Assets') || '0'),
    },
  };
}

export async function exportLibraryHtmlFile(): Promise<{
  blob: Blob;
  filename: string;
  counts: { cards: number; readingNotes: number; assets: number };
}> {
  const res = await fetch('/api/transfer/export-html', { method: 'GET' });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error((payload as { error?: string }).error || `整庫 HTML 匯出失敗 (${res.status})`);
  }
  const blob = await res.blob();
  const filename = parseAttachmentFilename(
    res.headers.get('Content-Disposition'),
    'eink-board-library.html',
  );
  return {
    blob,
    filename,
    counts: {
      cards: Number(res.headers.get('X-Eink-Export-Cards') || '0'),
      readingNotes: Number(res.headers.get('X-Eink-Export-Notes') || '0'),
      assets: Number(res.headers.get('X-Eink-Export-Assets') || '0'),
    },
  };
}

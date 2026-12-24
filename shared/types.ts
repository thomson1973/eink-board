export type CardKind = 'library' | 'memo';

export type TemplateId =
  | 'recipe-kitchen'
  | 'focus-card'
  | 'market-receipt'
  | 'gallery-poster'
  | 'botanical-poster'
  | 'reading-excerpt';

export type ReadingNoteType = 'highlight' | 'note' | 'dogear';
export type ExcerptAlign = 'left' | 'center';
export type ExcerptFrame = 'corners' | 'notched' | 'minimal';

export type ImageDitherStyle = 'atkinson' | 'grayscale-16';
export type ImageCropPosition = 'attention' | 'centre' | 'entropy';
export type DeployMode = 'single' | 'deck';

export interface DeviceSpec {
  id: string;
  name: string;
  label: string;
  width: number;
  height: number;
  ppi: number;
  inches: number;
  color: boolean;
}

export interface PowerOptionsCheck {
  exists: boolean;
  options: Record<string, string>;
  warnings: string[];
}

export interface KoboReadingStatus {
  checked: boolean;
  activeBookCount: number | null;
  bookmarkCount: number | null;
}

export interface ScreensaverFileEntry {
  name: string;
  size: number;
}

export interface ConnectedKoboDevice {
  volumeName: string;
  mountPoint: string;
  deviceKey: string;
  serialPrefix: string;
  serialMasked: string;
  firmware: string;
  modelCode: string | null;
  model: DeviceSpec;
  powerOptions: PowerOptionsCheck;
  readingStatus: KoboReadingStatus;
  screensaver: {
    exists: boolean;
    images: ScreensaverFileEntry[];
    junkCount: number;
    junkFiles: string[];
  };
  hasOriginalBackup: boolean;
  lastDeploy?: DeploymentRecord | null;
}

export interface AssetRecord {
  id: string;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: string;
  url: string;
}

export interface CardRecord {
  id: string;
  kind: CardKind;
  templateId: TemplateId;
  title: string;
  tags: string[];
  data: Record<string, unknown>;
  notesMarkdown: string;
  assetId: string | null;
  sourceNoteId?: string | null;
  pinned: boolean;
  inDeck: boolean;
  deckOrder: number;
  createdAt: string;
  updatedAt: string;
  lastPrintedAt: string | null;
}

export interface DeploymentRecord {
  id: string;
  deviceKey: string;
  deviceName: string;
  mode: DeployMode;
  cardIds: string[];
  files: Array<{ name: string; size: number; sha256: string }>;
  deployedAt: string;
}

export interface TemplateMeta {
  id: TemplateId;
  name: string;
  categoryLabel: string;
  englishName: string;
  metaphor: string;
  description: string;
  recommendedKind: CardKind;
  readingDistance: '30cm' | '50cm';
  hasImage: boolean;
  sweetSpot: string;
  defaultData: Record<string, unknown>;
  defaultTitle: string;
  defaultNotesMarkdown?: string;
}

export interface RenderMeta {
  pages: number;
  overflow: boolean;
  width: number;
  height: number;
  renderMs: number;
  ditherMs: number;
  bytes: number;
  cached: boolean;
}

export interface PdfRenderMeta {
  pages: number;
  overflow: boolean;
  width: number;
  height: number;
  renderMs: number;
  ditherMs: number;
  bytes: number;
}

export type CardExportFormat = 'png' | 'pdf' | 'markdown' | 'html';

export interface ReadingNoteRecord {
  id: string;
  source: 'kobo' | 'manual';
  sourceId: string | null;
  sourceDeviceKey: string | null;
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
  linkedCardCount: number;
}

export interface ReadingNoteBookSummary {
  bookTitle: string;
  author: string;
  count: number;
  latestAt: string;
}

export interface FontFileStatus {
  id: string;
  family: string;
  weight: string;
  filename: string;
  installed: boolean;
  sizeBytes: number;
}

export interface FontPackStatus {
  mode: 'curated' | 'partial' | 'system-fallback';
  downloading: boolean;
  progress: { completed: number; total: number; currentFile: string | null };
  error: string | null;
  fontsDir: string;
  files: FontFileStatus[];
}

export interface AppSettings {
  defaultDeviceId: string;
  ejectAfterDeploy: boolean;
  maxDbBackups: number;
  notesDefaultAlign: ExcerptAlign;
  notesDefaultFrame: ExcerptFrame;
}

export type AppSettingsPatch = Partial<AppSettings>;

export interface DbBackupRecord {
  filename: string;
  path: string;
  version: number;
  sizeBytes: number;
  createdAt: string;
}

export interface StorageDirectoryStats {
  key: 'assets' | 'fonts' | 'backups' | 'dbBackups';
  label: string;
  path: string;
  exists: boolean;
  fileCount: number;
  sizeBytes: number;
}

export interface StorageOverview {
  homeDir: string;
  homeDirSource: 'env' | 'custom' | 'default';
  dbPath: string;
  assetsDir: string;
  fontsDir: string;
  backupsDir: string;
  dbBackupsDir: string;
  dbSizeBytes: number;
  dbWalSizeBytes: number;
  totalSizeBytes: number;
  totalFileCount: number;
  schemaVersion: number;
  currentSchemaVersion: number;
  counts: {
    cards: number;
    assets: number;
    readingNotes: number;
    deployments: number;
  };
  directories: StorageDirectoryStats[];
  dbBackups: DbBackupRecord[];
}

export type ArchiveImportMode = 'merge' | 'replace';
export type ArchiveCardConflictStrategy = 'keep-newer' | 'skip' | 'duplicate';

export interface ArchiveImportOptions {
  mode: ArchiveImportMode;
  cardConflict: ArchiveCardConflictStrategy;
  includeSettings: boolean;
}

export interface ArchiveManifest {
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  schemaVersion: number;
  counts: {
    cards: number;
    readingNotes: number;
    assets: number;
    settings: number;
  };
}

export interface ArchiveEntityDiffSummary {
  total: number;
  create: number;
  update: number;
  skip: number;
  conflict: number;
  duplicate: number;
}

export interface ArchiveCardConflictItem {
  id: string;
  title: string;
  templateId: string;
  incomingUpdatedAt: string;
  existingTitle: string;
  existingUpdatedAt: string;
  resolution: 'update' | 'skip' | 'duplicate';
  reason: string;
}

export interface ArchivePreviewResult {
  manifest: ArchiveManifest;
  options: ArchiveImportOptions;
  warnings: string[];
  currentCounts: {
    cards: number;
    readingNotes: number;
    assets: number;
  };
  summary: {
    assets: ArchiveEntityDiffSummary;
    readingNotes: ArchiveEntityDiffSummary;
    cards: ArchiveEntityDiffSummary;
    settings: {
      keys: string[];
      changedKeys: string[];
      willApply: boolean;
    };
  };
  cardConflicts: ArchiveCardConflictItem[];
}

export interface ArchiveImportResult {
  ok: true;
  mode: ArchiveImportMode;
  cardConflict: ArchiveCardConflictStrategy;
  backup: DbBackupRecord | null;
  manifest: ArchiveManifest;
  warnings: string[];
  applied: {
    assets: { created: number; updated: number; skipped: number };
    readingNotes: { created: number; updated: number; skipped: number };
    cards: { created: number; updated: number; duplicated: number; skipped: number };
    settings: { appliedKeys: string[] };
  };
}

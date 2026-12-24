import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Check,
  CheckCircle2,
  CloudCog,
  Copy,
  Database,
  Download,
  FileCode2,
  FileText,
  FolderOpen,
  Globe,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  BARCODE_TYPE_OPTIONS,
  normalizeBarcodeInput,
  validateBarcodeValue,
} from '../../../shared/barcode';
import { formatBytes, formatDateTimeLabel } from '../../../shared/format';
import type {
  AppSettings,
  AppSettingsPatch,
  ArchiveCardConflictStrategy,
  ArchiveImportMode,
  ArchiveImportOptions,
  ArchiveImportResult,
  ArchivePreviewResult,
  DeviceSpec,
  ExcerptAlign,
  ExcerptFrame,
  StorageOverview,
} from '../../../shared/types';
import {
  exportLibraryHtmlFile,
  exportLibraryMarkdownZipFile,
  exportPortableArchiveFile,
  importArchiveFile,
  previewArchiveImport,
} from '../api/client';

export type SettingsTab = 'general' | 'storage' | 'transfer' | 'sync';

export interface SettingsTabMeta {
  id: SettingsTab;
  label: string;
  subtitle: string;
}

export const SETTINGS_TABS: readonly SettingsTabMeta[] = [
  { id: 'general', label: '一般偏好', subtitle: '預設機型與閱讀器習慣' },
  { id: 'storage', label: '資料與儲存', subtitle: '本機路徑、容量與備份' },
  { id: 'transfer', label: '匯出與匯入', subtitle: '封存備份與跨工具移轉' },
  { id: 'sync', label: '跨裝置同步', subtitle: '同步資料夾（v0.5.0）' },
];

export interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  settings: AppSettings;
  savingSettings?: boolean;
  devices: DeviceSpec[];
  storage: StorageOverview | null;
  loadingStorage?: boolean;
  storageError?: string | null;
  creatingBackup?: boolean;
  onClose: () => void;
  onUpdateSettings: (patch: AppSettingsPatch) => void | Promise<void>;
  onRefreshStorage: () => void | Promise<void>;
  onCreateBackup: () => void | Promise<void>;
  onOpenNotesWorkspace?: () => void;
  onArchiveImported?: (result: ArchiveImportResult) => void | Promise<void>;
  onNotify?: (tone: 'ok' | 'warn' | 'error', message: string) => void;
  initialArchivePreview?: ArchivePreviewResult | null;
}

const TAB_ICON: Record<SettingsTab, typeof SlidersHorizontal> = {
  general: SlidersHorizontal,
  storage: HardDrive,
  transfer: Archive,
  sync: CloudCog,
};

const HOME_SOURCE_LABEL: Record<StorageOverview['homeDirSource'], string> = {
  env: 'EINK_BOARD_HOME 環境變數',
  default: '預設路徑（~/.eink-board）',
  custom: '自訂啟動目錄',
};

const FRAME_OPTIONS: Array<{ value: ExcerptFrame; label: string }> = [
  { value: 'corners', label: '四角書角框' },
  { value: 'notched', label: '古典缺角框' },
  { value: 'minimal', label: '極簡留白' },
];

const ALIGN_OPTIONS: Array<{ value: ExcerptAlign; label: string }> = [
  { value: 'left', label: '齊左（長文閱讀）' },
  { value: 'center', label: '置中（金句海報）' },
];

const CONFLICT_STRATEGY_OPTIONS: Array<{
  value: ArchiveCardConflictStrategy;
  label: string;
  desc: string;
}> = [
  { value: 'keep-newer', label: '保留較新版本', desc: '依更新時間自動保留較新版' },
  { value: 'skip', label: '略過衝突卡片', desc: '一律維持本機現有卡片' },
  { value: 'duplicate', label: '另存為新副本', desc: '保留兩邊，匯入端另存副本' },
];

const CONFLICT_RESOLUTION_LABEL: Record<'update' | 'skip' | 'duplicate', string> = {
  update: '更新本機',
  skip: '保留本機',
  duplicate: '另存副本',
};

export function SettingsModal({
  open,
  initialTab = 'general',
  settings,
  savingSettings = false,
  devices,
  storage,
  loadingStorage = false,
  storageError = null,
  creatingBackup = false,
  onClose,
  onUpdateSettings,
  onRefreshStorage,
  onCreateBackup,
  onOpenNotesWorkspace,
  onArchiveImported,
  onNotify,
  initialArchivePreview = null,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [backupLimitDraft, setBackupLimitDraft] = useState(String(settings.maxDbBackups));
  const [barcodeValueDraft, setBarcodeValueDraft] = useState(settings.defaultBarcodeValue);

  const archiveInputRef = useRef<HTMLInputElement | null>(null);
  const previewSeqRef = useRef(0);
  const [exportingArchive, setExportingArchive] = useState(false);
  const [exportingHumanFormat, setExportingHumanFormat] = useState<'markdown' | 'html' | null>(
    null,
  );
  const [humanExportError, setHumanExportError] = useState<string | null>(null);
  const [selectedArchiveFile, setSelectedArchiveFile] = useState<File | null>(null);
  const [importOptions, setImportOptions] = useState<ArchiveImportOptions>({
    mode: initialArchivePreview?.options.mode ?? 'merge',
    cardConflict: initialArchivePreview?.options.cardConflict ?? 'keep-newer',
    includeSettings: initialArchivePreview?.options.includeSettings ?? true,
  });
  const [archivePreview, setArchivePreview] = useState<ArchivePreviewResult | null>(
    initialArchivePreview,
  );
  const [previewingArchive, setPreviewingArchive] = useState(false);
  const [importingArchive, setImportingArchive] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiveResult, setArchiveResult] = useState<ArchiveImportResult | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    setBackupLimitDraft(String(settings.maxDbBackups));
  }, [settings.maxDbBackups]);

  useEffect(() => {
    setBarcodeValueDraft(settings.defaultBarcodeValue);
  }, [settings.defaultBarcodeValue]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopyPath = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      // clipboard unavailable in restricted environments
    }
  };

  const commitBackupLimit = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) {
      setBackupLimitDraft(String(settings.maxDbBackups));
      return;
    }
    const clamped = Math.min(50, Math.max(1, parsed));
    setBackupLimitDraft(String(clamped));
    if (clamped !== settings.maxDbBackups) {
      void onUpdateSettings({ maxDbBackups: clamped });
    }
  };

  const activeDefaultBarcodeOption =
    BARCODE_TYPE_OPTIONS.find((opt) => opt.value === settings.defaultBarcodeType) ??
    BARCODE_TYPE_OPTIONS[0];
  const defaultBarcodeValidation = validateBarcodeValue(
    settings.defaultBarcodeType,
    barcodeValueDraft,
  );

  const commitDefaultBarcodeValue = (raw: string) => {
    const normalized =
      settings.defaultBarcodeType === 'tw-carrier'
        ? normalizeBarcodeInput('tw-carrier', raw)
        : raw.trim();
    setBarcodeValueDraft(normalized);
    if (normalized !== settings.defaultBarcodeValue) {
      void onUpdateSettings({ defaultBarcodeValue: normalized });
    }
  };

  const runArchivePreview = async (file: File, options: ArchiveImportOptions) => {
    const seq = ++previewSeqRef.current;
    setPreviewingArchive(true);
    setArchiveError(null);
    setArchiveResult(null);
    try {
      const preview = await previewArchiveImport(file, options);
      if (seq !== previewSeqRef.current) return;
      setArchivePreview(preview);
    } catch (err) {
      if (seq !== previewSeqRef.current) return;
      setArchivePreview(null);
      setArchiveError(err instanceof Error ? err.message : '解析封存檔失敗');
    } finally {
      if (seq === previewSeqRef.current) {
        setPreviewingArchive(false);
      }
    }
  };

  const handleExportArchive = async () => {
    setExportingArchive(true);
    setArchiveError(null);
    try {
      const { blob, filename } = await exportPortableArchiveFile();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      onNotify?.('ok', `已下載完整封存檔：${filename}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '匯出封存檔失敗';
      setArchiveError(message);
      onNotify?.('error', message);
    } finally {
      setExportingArchive(false);
    }
  };

  const handleExportLibraryHuman = async (format: 'markdown' | 'html') => {
    setExportingHumanFormat(format);
    setHumanExportError(null);
    try {
      const { blob, filename, counts } =
        format === 'markdown'
          ? await exportLibraryMarkdownZipFile()
          : await exportLibraryHtmlFile();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      const label = format === 'markdown' ? 'Markdown 合集' : '離線 HTML 合集';
      onNotify?.(
        'ok',
        `已下載整庫 ${label}（${counts.cards} 張卡片、${counts.readingNotes} 筆書摘）：${filename}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : '整庫人可讀匯出失敗';
      setHumanExportError(message);
      onNotify?.('error', message);
    } finally {
      setExportingHumanFormat(null);
    }
  };

  const handleSelectArchiveFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSelectedArchiveFile(file);
    void runArchivePreview(file, importOptions);
  };

  const handleUpdateImportOptions = (patch: Partial<ArchiveImportOptions>) => {
    const next: ArchiveImportOptions = { ...importOptions, ...patch };
    setImportOptions(next);
    if (selectedArchiveFile) {
      void runArchivePreview(selectedArchiveFile, next);
    }
  };

  const handleCancelArchiveImport = () => {
    previewSeqRef.current += 1;
    setSelectedArchiveFile(null);
    setArchivePreview(null);
    setArchiveError(null);
    setPreviewingArchive(false);
  };

  const handleConfirmArchiveImport = async () => {
    if (!selectedArchiveFile) return;
    setImportingArchive(true);
    setArchiveError(null);
    try {
      const result = await importArchiveFile(selectedArchiveFile, importOptions);
      setArchiveResult(result);
      setSelectedArchiveFile(null);
      setArchivePreview(null);
      await onArchiveImported?.(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : '匯入封存檔失敗';
      setArchiveError(message);
      onNotify?.('error', message);
    } finally {
      setImportingArchive(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141414]/45 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[min(86vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-[#D4CEC2] bg-[#FAF8F4] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DFD9CE] bg-[#FAF8F4] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div>
              <h2
                id="settings-modal-title"
                className="font-editorial text-base font-bold text-[#141414]"
              >
                設定中心
              </h2>
              <p className="mt-0.5 text-xs text-[#6B665E]">
                管理系統偏好、本機資料與備份狀態，以及未來匯出與跨裝置同步入口
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            {savingSettings && (
              <span className="flex items-center gap-1 text-[11px] text-[#6B665E]">
                <Loader2 className="h-3 w-3 animate-spin" />
                儲存中...
              </span>
            )}
            <button
              type="button"
              aria-label="關閉設定中心"
              onClick={onClose}
              className="cursor-pointer rounded p-1.5 text-[#6B665E] transition hover:bg-[#EFECE4] hover:text-[#141414]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body: Left tab rail + Right scrollable content */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            aria-label="設定分類"
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#DFD9CE] bg-[#F4F1EA] p-2.5 sm:w-56 sm:flex-col sm:border-b-0 sm:border-r"
          >
            {SETTINGS_TABS.map((tabItem) => {
              const Icon = TAB_ICON[tabItem.id];
              const active = activeTab === tabItem.id;
              return (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setActiveTab(tabItem.id)}
                  className={`flex shrink-0 cursor-pointer items-start gap-2.5 rounded-md px-3 py-2 text-left transition sm:w-full ${
                    active
                      ? 'bg-[#141414] text-[#F7F5F0] shadow-xs'
                      : 'text-[#423E38] hover:bg-[#E9E4D8] hover:text-[#141414]'
                  }`}
                >
                  <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold leading-tight">{tabItem.label}</div>
                    <div
                      className={`mt-0.5 hidden text-[10px] leading-snug sm:block ${
                        active ? 'text-[#CFC9BE]' : 'text-[#7A746B]'
                      }`}
                    >
                      {tabItem.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {activeTab === 'general' && (
              <div className="space-y-5">
                <div>
                  <h3 className="font-editorial text-sm font-bold text-[#141414]">
                    一般偏好設定
                  </h3>
                  <p className="mt-0.5 text-xs text-[#6B665E]">
                    變更會立即寫入本機 SQLite <code className="font-mono-tech">settings</code> 資料表，清除瀏覽器快取或更換瀏覽器皆可保留。
                  </p>
                </div>

                <div className="space-y-3">
                  {/* 預設預覽裝置 */}
                  <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <label
                          htmlFor="setting-default-device"
                          className="text-xs font-semibold text-[#141414]"
                        >
                          預設預覽機型（離線模式）
                        </label>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-[#6B665E]">
                          未接上 Kobo USB 時預覽面板使用的目標螢幕尺寸；插入閱讀器後會自動偵測實機型號。
                        </p>
                      </div>
                      <select
                        id="setting-default-device"
                        value={settings.defaultDeviceId}
                        onChange={(e) => void onUpdateSettings({ defaultDeviceId: e.target.value })}
                        className="rounded border border-[#D4CEC2] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-medium text-[#141414] focus:border-[#141414] focus:outline-none"
                      >
                        {!devices.some((d) => d.id === settings.defaultDeviceId) && (
                          <option value={settings.defaultDeviceId}>{settings.defaultDeviceId}</option>
                        )}
                        {devices.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}（{d.inches}&quot; · {d.width}×{d.height}）
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 印製後自動安全退片 */}
                  <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-xs font-semibold text-[#141414]">
                          印製完成後自動安全退片
                        </div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-[#6B665E]">
                          部署待機圖並通過 SHA-256 驗證後，自動卸載 Kobo 磁碟讓閱讀器直接進入待機畫面。
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.ejectAfterDeploy}
                        aria-label="印製完成後自動安全退片"
                        onClick={() =>
                          void onUpdateSettings({ ejectAfterDeploy: !settings.ejectAfterDeploy })
                        }
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition ${
                          settings.ejectAfterDeploy ? 'bg-[#141414]' : 'bg-[#D4CEC2]'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                            settings.ejectAfterDeploy ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* 書摘轉卡預設版面 */}
                  <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                    <div className="text-xs font-semibold text-[#141414]">
                      書摘轉卡預設排版
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#6B665E]">
                      從「書摘庫」批次轉製為活版書摘卡時的預設對齊與邊框樣式。
                    </p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div>
                        <div className="mb-1.5 text-[11px] font-medium text-[#5E5952]">文字對齊</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {ALIGN_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => void onUpdateSettings({ notesDefaultAlign: opt.value })}
                              className={`cursor-pointer rounded border px-2.5 py-1.5 text-xs font-medium transition ${
                                settings.notesDefaultAlign === opt.value
                                  ? 'border-[#141414] bg-[#141414] text-[#F7F5F0]'
                                  : 'border-[#DFD9CE] bg-[#FAF8F4] text-[#5E5952] hover:border-[#141414]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1.5 text-[11px] font-medium text-[#5E5952]">框線樣式</div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {FRAME_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => void onUpdateSettings({ notesDefaultFrame: opt.value })}
                              className={`cursor-pointer rounded border px-2 py-1.5 text-xs font-medium transition ${
                                settings.notesDefaultFrame === opt.value
                                  ? 'border-[#141414] bg-[#141414] text-[#F7F5F0]'
                                  : 'border-[#DFD9CE] bg-[#FAF8F4] text-[#5E5952] hover:border-[#141414]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 採買便條預設條碼 */}
                  <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                    <div className="text-xs font-semibold text-[#141414]">
                      採買便條預設條碼
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#6B665E]">
                      新建空白採買便條時自動帶入的條碼類型與內容（例如固定放自己的電子發票手機載具）；既有卡片也能於編輯器一鍵套用。
                    </p>
                    <div className="mt-3 space-y-2.5">
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {BARCODE_TYPE_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              const patch: AppSettingsPatch = { defaultBarcodeType: opt.value };
                              if (opt.value === 'tw-carrier' && barcodeValueDraft) {
                                const normalized = normalizeBarcodeInput(
                                  'tw-carrier',
                                  barcodeValueDraft,
                                );
                                setBarcodeValueDraft(normalized);
                                patch.defaultBarcodeValue = normalized;
                              }
                              void onUpdateSettings(patch);
                            }}
                            className={`cursor-pointer rounded border px-2 py-1.5 text-xs font-medium transition ${
                              settings.defaultBarcodeType === opt.value
                                ? 'border-[#141414] bg-[#141414] text-[#F7F5F0]'
                                : 'border-[#DFD9CE] bg-[#FAF8F4] text-[#5E5952] hover:border-[#141414]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {settings.defaultBarcodeType !== 'none' && (
                        <div>
                          <label
                            htmlFor="setting-default-barcode-value"
                            className="mb-1 block text-[11px] font-medium text-[#5E5952]"
                          >
                            預設條碼內容
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              id="setting-default-barcode-value"
                              type="text"
                              value={barcodeValueDraft}
                              placeholder={activeDefaultBarcodeOption.placeholder}
                              onChange={(e) => setBarcodeValueDraft(e.target.value)}
                              onBlur={() => commitDefaultBarcodeValue(barcodeValueDraft)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  commitDefaultBarcodeValue(barcodeValueDraft);
                                }
                              }}
                              className="font-mono-tech min-w-0 flex-1 rounded border border-[#DFD9CE] bg-[#FAF8F4] px-2.5 py-1.5 text-xs text-[#141414] placeholder:text-[#A39D92] focus:border-[#141414] focus:bg-white focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={
                                savingSettings ||
                                barcodeValueDraft.trim() === settings.defaultBarcodeValue
                              }
                              onClick={() => commitDefaultBarcodeValue(barcodeValueDraft)}
                              className="shrink-0 cursor-pointer rounded border border-[#141414] bg-[#141414] px-3 py-1.5 text-xs font-medium text-[#F7F5F0] transition hover:bg-[#2E2E2E] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              套用
                            </button>
                          </div>

                          {settings.defaultBarcodeType !== 'decorative' &&
                            barcodeValueDraft.trim().length > 0 &&
                            (defaultBarcodeValidation.ok ? (
                              <p className="mt-1.5 flex items-center gap-1 text-[11px] text-[#2F6B3E]">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  格式正確（
                                  {settings.defaultBarcodeType === 'tw-carrier'
                                    ? '台灣手機載具 · Code 39'
                                    : '通用條碼 · Code 128'}
                                  ）
                                </span>
                              </p>
                            ) : (
                              <p className="mt-1.5 flex items-center gap-1 text-[11px] text-[#8F5312]">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                <span>{defaultBarcodeValidation.message}</span>
                              </p>
                            ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 資料庫自動備份保留上限 */}
                  <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <label
                          htmlFor="setting-max-db-backups"
                          className="text-xs font-semibold text-[#141414]"
                        >
                          資料庫自動備份保留上限
                        </label>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-[#6B665E]">
                          於版本遷移、封存匯入前或手動快照時最多保留的 SQLite 備份份數（1–50 份）。
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {[5, 10, 20].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => void onUpdateSettings({ maxDbBackups: preset })}
                            className={`cursor-pointer rounded border px-2 py-1 font-mono-tech text-[11px] transition ${
                              settings.maxDbBackups === preset
                                ? 'border-[#141414] bg-[#141414] text-[#F7F5F0]'
                                : 'border-[#DFD9CE] bg-[#FAF8F4] text-[#5E5952] hover:border-[#141414]'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                        <input
                          id="setting-max-db-backups"
                          type="number"
                          min={1}
                          max={50}
                          value={backupLimitDraft}
                          onChange={(e) => setBackupLimitDraft(e.target.value)}
                          onBlur={() => commitBackupLimit(backupLimitDraft)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitBackupLimit(backupLimitDraft);
                          }}
                          className="w-16 rounded border border-[#D4CEC2] bg-[#FAF8F4] px-2 py-1 text-right font-mono-tech text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                        />
                        <span className="text-[11px] text-[#6B665E]">份</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'storage' && (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-editorial text-sm font-bold text-[#141414]">
                      資料與儲存空間
                    </h3>
                    <p className="mt-0.5 text-xs text-[#6B665E]">
                      檢視本機資料根目錄、各子目錄容量與資料庫自動備份歷史。
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={loadingStorage}
                    onClick={() => void onRefreshStorage()}
                    className="flex cursor-pointer items-center gap-1.5 rounded border border-[#D4CEC2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#141414] transition hover:border-[#141414] disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingStorage ? 'animate-spin' : ''}`} />
                    <span>重新整理</span>
                  </button>
                </div>

                {storageError && (
                  <div className="rounded-md border border-[#E5B4AA] bg-[#FDECE8] px-3.5 py-2.5 text-xs text-[#962E1B]">
                    讀取儲存空間資訊失敗：{storageError}
                  </div>
                )}

                {!storage ? (
                  <div className="flex items-center justify-center gap-2 rounded-md border border-[#DFD9CE] bg-white py-12 text-xs text-[#6B665E]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>正在掃描本機資料目錄...</span>
                  </div>
                ) : (
                  <>
                    {/* 資料根目錄與 EINK_BOARD_HOME 說明 */}
                    <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <FolderOpen className="h-4 w-4 text-[#141414]" />
                          <span className="text-xs font-semibold text-[#141414]">
                            目前資料目錄（Data Home）
                          </span>
                        </div>
                        <span className="rounded bg-[#EFECE4] px-2 py-0.5 font-mono-tech text-[10px] text-[#5E5952]">
                          {HOME_SOURCE_LABEL[storage.homeDirSource]}
                        </span>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-2 rounded border border-[#E5DFD3] bg-[#F7F5F0] px-3 py-2">
                        <code className="min-w-0 flex-1 truncate font-mono-tech text-xs text-[#141414]">
                          {storage.homeDir}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyPath('homeDir', storage.homeDir)}
                          className="flex shrink-0 cursor-pointer items-center gap-1 rounded border border-[#D4CEC2] bg-white px-2 py-1 text-[11px] font-medium text-[#141414] hover:border-[#141414]"
                        >
                          {copiedKey === 'homeDir' ? (
                            <>
                              <Check className="h-3 w-3 text-[#2F6B48]" />
                              <span>已複製</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>複製路徑</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="mt-3 flex items-start gap-2 rounded border border-[#E6DFCE] bg-[#FAF8F4] px-3 py-2 text-[11px] leading-relaxed text-[#5E5952]">
                        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2F6B48]" />
                        <div>
                          為避免執行中靜默切換造成找不到既有資料，系統不提供未經搬移的即時路徑切換。如需使用其他資料目錄，請於啟動時設定環境變數{' '}
                          <code className="rounded bg-[#EFECE4] px-1 py-0.5 font-mono-tech text-[10px] text-[#141414]">
                            EINK_BOARD_HOME=/你的目錄 eink-board
                          </code>
                          ，或先整包備份此目錄後再搬移。
                        </div>
                      </div>
                    </div>

                    {/* 資料庫摘要與資料計數 */}
                    <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Database className="h-4 w-4 text-[#141414]" />
                          <span className="text-xs font-semibold text-[#141414]">
                            SQLite 資料庫狀態
                          </span>
                        </div>
                        <span className="rounded bg-[#EDF6F0] px-2 py-0.5 font-mono-tech text-[10px] font-medium text-[#1F5134]">
                          Schema v{storage.schemaVersion} / 最新 v{storage.currentSchemaVersion}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B665E]">
                        <code className="truncate font-mono-tech">{storage.dbPath}</code>
                        <span className="font-mono-tech shrink-0">
                          主檔 {formatBytes(storage.dbSizeBytes)}
                          {storage.dbWalSizeBytes > 0 && ` · WAL ${formatBytes(storage.dbWalSizeBytes)}`}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {[
                          { label: '卡片', value: storage.counts.cards },
                          { label: '圖片資產', value: storage.counts.assets },
                          { label: '閱讀書摘', value: storage.counts.readingNotes },
                          { label: '部署紀錄', value: storage.counts.deployments },
                        ].map((item) => (
                          <div
                            key={item.label}
                            className="rounded border border-[#EFECE4] bg-[#FAF8F4] px-3 py-2"
                          >
                            <div className="text-[11px] text-[#6B665E]">{item.label}</div>
                            <div className="mt-0.5 font-mono-tech text-base font-semibold text-[#141414]">
                              {item.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 各子目錄容量表 */}
                    <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                      <div className="mb-2.5 flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#141414]">
                          子目錄容量與檔案統計
                        </span>
                        <span className="font-mono-tech text-[11px] text-[#6B665E]">
                          資料根目錄總計：{formatBytes(storage.totalSizeBytes)}（{storage.totalFileCount} 檔）
                        </span>
                      </div>

                      <div className="divide-y divide-[#EFECE4] rounded border border-[#EFECE4]">
                        {storage.directories.map((dir) => (
                          <div
                            key={dir.key}
                            className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[#141414]">{dir.label}</div>
                              <div className="truncate font-mono-tech text-[10px] text-[#8A847A]">
                                {dir.path}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-3 font-mono-tech text-xs text-[#423E38]">
                              <span className="text-[11px] text-[#6B665E]">{dir.fileCount} 檔</span>
                              <span className="w-20 text-right font-medium text-[#141414]">
                                {formatBytes(dir.sizeBytes)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 資料庫自動備份列表 */}
                    <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-[#141414]">
                            資料庫自動備份（保留上限 {settings.maxDbBackups} 份）
                          </div>
                          <div className="mt-0.5 font-mono-tech text-[10px] text-[#8A847A]">
                            {storage.dbBackupsDir}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={creatingBackup}
                          onClick={() => void onCreateBackup()}
                          className="flex cursor-pointer items-center gap-1.5 rounded bg-[#141414] px-3 py-1.5 text-xs font-medium text-[#F7F5F0] transition hover:bg-[#2C2C2C] disabled:opacity-50"
                        >
                          {creatingBackup ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Database className="h-3.5 w-3.5" />
                          )}
                          <span>{creatingBackup ? '備份中...' : '立即備份資料庫'}</span>
                        </button>
                      </div>

                      {storage.dbBackups.length === 0 ? (
                        <div className="mt-3 rounded border border-dashed border-[#D4CEC2] bg-[#FAF8F4] px-3.5 py-4 text-center text-xs leading-relaxed text-[#6B665E]">
                          目前尚無資料庫備份檔。系統會在未來資料庫升級或封存匯入前自動執行 WAL checkpoint 並建立獨立快照，你也可隨時點擊右上方手動建立。
                        </div>
                      ) : (
                        <div className="mt-3 divide-y divide-[#EFECE4] rounded border border-[#EFECE4]">
                          {storage.dbBackups.map((backup) => (
                            <div
                              key={backup.filename}
                              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <code className="truncate font-mono-tech font-medium text-[#141414]">
                                    {backup.filename}
                                  </code>
                                  <span className="rounded bg-[#EFECE4] px-1.5 py-0.5 font-mono-tech text-[10px] text-[#5E5952]">
                                    v{backup.version}
                                  </span>
                                </div>
                                <div className="mt-0.5 font-mono-tech text-[10px] text-[#8A847A]">
                                  {formatDateTimeLabel(backup.createdAt)}
                                </div>
                              </div>
                              <span className="font-mono-tech text-xs font-medium text-[#423E38]">
                                {formatBytes(backup.sizeBytes)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'transfer' && (
              <div className="space-y-5">
                <div>
                  <h3 className="font-editorial text-sm font-bold text-[#141414]">
                    資料匯出與匯入
                  </h3>
                  <p className="mt-0.5 text-xs text-[#6B665E]">
                    你的卡片、圖片與書摘永遠屬於你自己；系統規劃雙層次可攜格式，確保隨時可無損帶走或分享。
                  </p>
                </div>

                {/* M2-3 完整封存備份入口 */}
                <section className="rounded-md border border-[#DFD9CE] bg-white p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#F7F5F0] text-[#141414]">
                        <Archive className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-xs font-semibold text-[#141414]">
                            完整資料封存（系統可讀 .zip）
                          </h4>
                          <span className="rounded bg-[#EDF6F0] px-1.5 py-0.5 font-mono-tech text-[10px] font-medium text-[#1F5134]">
                            format v1 · 跨版本可攜
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#6B665E]">
                          打包所有卡片、閱讀書摘、原始圖片（以 SHA-256 去重）與可攜偏好設定；匯入時支援差異預覽、安全合併或完整還原，並於寫入前強制建立 SQLite 自動備份。
                        </p>
                      </div>
                    </div>
                  </div>

                  <input
                    ref={archiveInputRef}
                    type="file"
                    accept=".zip,.einkboard.zip,application/zip"
                    onChange={handleSelectArchiveFile}
                    className="hidden"
                    aria-label="選擇封存備份檔"
                  />

                  <div className="mt-3.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={exportingArchive || importingArchive}
                      onClick={() => void handleExportArchive()}
                      className="flex cursor-pointer items-center gap-1.5 rounded bg-[#141414] px-3 py-1.5 text-xs font-medium text-[#F7F5F0] transition hover:bg-[#2C2C2C] disabled:opacity-50"
                    >
                      {exportingArchive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      <span>{exportingArchive ? '打包封存中...' : '匯出完整封存檔（.zip）'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={previewingArchive || importingArchive}
                      onClick={() => archiveInputRef.current?.click()}
                      className="flex cursor-pointer items-center gap-1.5 rounded border border-[#D4CEC2] bg-[#FAF8F4] px-3 py-1.5 text-xs font-medium text-[#141414] transition hover:border-[#141414] disabled:opacity-50"
                    >
                      {previewingArchive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {archivePreview ? '更換封存檔' : '匯入封存檔並預覽差異'}
                      </span>
                    </button>
                  </div>

                  {archiveError && (
                    <div className="mt-3 flex items-start gap-2 rounded border border-[#E5B4AA] bg-[#FDECE8] px-3 py-2 text-xs text-[#962E1B]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{archiveError}</span>
                    </div>
                  )}

                  {archiveResult && (
                    <div className="mt-3 rounded-md border border-[#B8D8C4] bg-[#EDF6F0] p-3 text-xs text-[#1F5134]">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>
                          封存檔匯入完成（{archiveResult.mode === 'replace' ? '完整還原' : '安全合併'}）
                        </span>
                      </div>
                      <div className="mt-1.5 space-y-0.5 text-[11px] leading-relaxed">
                        <div>
                          卡片：新增 {archiveResult.applied.cards.created}、更新{' '}
                          {archiveResult.applied.cards.updated}、副本{' '}
                          {archiveResult.applied.cards.duplicated}、略過{' '}
                          {archiveResult.applied.cards.skipped}
                        </div>
                        <div>
                          書摘：新增 {archiveResult.applied.readingNotes.created}、更新{' '}
                          {archiveResult.applied.readingNotes.updated}、略過{' '}
                          {archiveResult.applied.readingNotes.skipped} ｜ 圖片：新增{' '}
                          {archiveResult.applied.assets.created}、更新{' '}
                          {archiveResult.applied.assets.updated}、略過{' '}
                          {archiveResult.applied.assets.skipped}
                        </div>
                        {archiveResult.backup && (
                          <div className="font-mono-tech text-[10px] text-[#2F6B48]">
                            匯入前自動備份：{archiveResult.backup.filename}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {archivePreview && (
                    <div className="mt-4 space-y-3.5 rounded-md border border-[#D4CEC2] bg-[#FAF8F4] p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5DFD3] pb-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-semibold text-[#141414]">
                            <span>匯入差異預覽（Dry-Run）</span>
                            {previewingArchive && (
                              <Loader2 className="h-3 w-3 animate-spin text-[#6B665E]" />
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-tech text-[10px] text-[#6B665E]">
                            {selectedArchiveFile && (
                              <span className="truncate font-medium text-[#141414]">
                                {selectedArchiveFile.name}（{formatBytes(selectedArchiveFile.size)}）
                              </span>
                            )}
                            <span>匯出時間：{formatDateTimeLabel(archivePreview.manifest.exportedAt)}</span>
                            <span>Schema v{archivePreview.manifest.schemaVersion}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleCancelArchiveImport}
                          className="cursor-pointer rounded px-2 py-1 text-[11px] text-[#6B665E] hover:bg-[#EFECE4] hover:text-[#141414]"
                        >
                          取消
                        </button>
                      </div>

                      {/* 匯入模式選擇 */}
                      <div>
                        <div className="mb-1.5 text-[11px] font-medium text-[#5E5952]">匯入模式</div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {(
                            [
                              {
                                value: 'merge' as ArchiveImportMode,
                                title: '安全合併（預設）',
                                desc: '保留本機既有資料，依 ID 與 SHA-256 自動去重',
                              },
                              {
                                value: 'replace' as ArchiveImportMode,
                                title: '完整還原（取代現有資料）',
                                desc: '清空目前卡片、書摘與圖片後 100% 還原封存檔',
                              },
                            ] as const
                          ).map((modeOpt) => {
                            const selected = importOptions.mode === modeOpt.value;
                            return (
                              <button
                                key={modeOpt.value}
                                type="button"
                                disabled={importingArchive}
                                onClick={() => handleUpdateImportOptions({ mode: modeOpt.value })}
                                className={`cursor-pointer rounded border p-2.5 text-left transition ${
                                  selected
                                    ? modeOpt.value === 'replace'
                                      ? 'border-[#962E1B] bg-[#FDECE8] text-[#141414]'
                                      : 'border-[#141414] bg-white text-[#141414]'
                                    : 'border-[#DFD9CE] bg-white/70 text-[#5E5952] hover:border-[#141414]'
                                }`}
                              >
                                <div className="text-xs font-semibold">{modeOpt.title}</div>
                                <div className="mt-0.5 text-[10px] leading-snug text-[#6B665E]">
                                  {modeOpt.desc}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* 衝突策略（僅合併模式） */}
                      {importOptions.mode === 'merge' && (
                        <div>
                          <div className="mb-1.5 text-[11px] font-medium text-[#5E5952]">
                            卡片 ID 衝突處理策略
                          </div>
                          <div className="grid gap-1.5 sm:grid-cols-3">
                            {CONFLICT_STRATEGY_OPTIONS.map((opt) => (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={importingArchive}
                                onClick={() =>
                                  handleUpdateImportOptions({ cardConflict: opt.value })
                                }
                                className={`cursor-pointer rounded border px-2.5 py-2 text-left transition ${
                                  importOptions.cardConflict === opt.value
                                    ? 'border-[#141414] bg-[#141414] text-[#F7F5F0]'
                                    : 'border-[#DFD9CE] bg-white text-[#423E38] hover:border-[#141414]'
                                }`}
                              >
                                <div className="text-[11px] font-semibold">{opt.label}</div>
                                <div
                                  className={`mt-0.5 text-[10px] ${
                                    importOptions.cardConflict === opt.value
                                      ? 'text-[#CFC9BE]'
                                      : 'text-[#7A746B]'
                                  }`}
                                >
                                  {opt.desc}
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* 設定還原勾選 */}
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-[#423E38]">
                        <input
                          type="checkbox"
                          checked={importOptions.includeSettings}
                          disabled={importingArchive}
                          onChange={(e) =>
                            handleUpdateImportOptions({ includeSettings: e.target.checked })
                          }
                          className="h-3.5 w-3.5 accent-[#141414]"
                        />
                        <span>
                          一併還原可攜偏好設定（{archivePreview.summary.settings.keys.length} 項，其中{' '}
                          {archivePreview.summary.settings.changedKeys.length} 項與目前不同）
                        </span>
                      </label>

                      {/* 統計卡片 */}
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div className="rounded border border-[#E5DFD3] bg-white p-2.5">
                          <div className="text-[10px] text-[#6B665E]">活版卡片</div>
                          <div className="mt-0.5 font-mono-tech text-sm font-semibold text-[#141414]">
                            {archivePreview.summary.cards.total} 張
                          </div>
                          <div className="mt-1 space-y-0.5 font-mono-tech text-[10px] text-[#5E5952]">
                            <div>
                              +{archivePreview.summary.cards.create} 新增 · ~
                              {archivePreview.summary.cards.update} 更新
                            </div>
                            <div>
                              {archivePreview.summary.cards.duplicate > 0
                                ? `+${archivePreview.summary.cards.duplicate} 副本 · `
                                : ''}
                              {archivePreview.summary.cards.skip} 略過
                              {archivePreview.summary.cards.conflict > 0
                                ? ` · ${archivePreview.summary.cards.conflict} 衝突`
                                : ''}
                            </div>
                          </div>
                        </div>

                        <div className="rounded border border-[#E5DFD3] bg-white p-2.5">
                          <div className="text-[10px] text-[#6B665E]">閱讀書摘</div>
                          <div className="mt-0.5 font-mono-tech text-sm font-semibold text-[#141414]">
                            {archivePreview.summary.readingNotes.total} 筆
                          </div>
                          <div className="mt-1 font-mono-tech text-[10px] text-[#5E5952]">
                            +{archivePreview.summary.readingNotes.create} 新增 · ~
                            {archivePreview.summary.readingNotes.update} 更新 ·{' '}
                            {archivePreview.summary.readingNotes.skip} 略過
                          </div>
                        </div>

                        <div className="rounded border border-[#E5DFD3] bg-white p-2.5">
                          <div className="text-[10px] text-[#6B665E]">圖片資產</div>
                          <div className="mt-0.5 font-mono-tech text-sm font-semibold text-[#141414]">
                            {archivePreview.summary.assets.total} 個
                          </div>
                          <div className="mt-1 font-mono-tech text-[10px] text-[#5E5952]">
                            +{archivePreview.summary.assets.create} 新增 · ~
                            {archivePreview.summary.assets.update} 補檔 ·{' '}
                            {archivePreview.summary.assets.skip} 去重略過
                          </div>
                        </div>

                        <div className="rounded border border-[#E5DFD3] bg-white p-2.5">
                          <div className="text-[10px] text-[#6B665E]">可攜設定</div>
                          <div className="mt-0.5 font-mono-tech text-sm font-semibold text-[#141414]">
                            {archivePreview.summary.settings.willApply ? '將套用' : '不套用'}
                          </div>
                          <div className="mt-1 font-mono-tech text-[10px] text-[#5E5952]">
                            變更 {archivePreview.summary.settings.changedKeys.length} /{' '}
                            {archivePreview.summary.settings.keys.length} 項
                          </div>
                        </div>
                      </div>

                      {/* 卡片衝突清單 */}
                      {archivePreview.cardConflicts.length > 0 && (
                        <div className="rounded border border-[#E6D4B8] bg-[#FFFBF2] p-2.5">
                          <div className="mb-1.5 text-[11px] font-semibold text-[#7A4B10]">
                            偵測到 {archivePreview.cardConflicts.length} 張卡片 ID 衝突
                          </div>
                          <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                            {archivePreview.cardConflicts.map((c) => (
                              <div
                                key={c.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#EFE3CC] bg-white px-2.5 py-1.5 text-[11px]"
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-medium text-[#141414]">
                                    {c.title}
                                    {c.existingTitle !== c.title && (
                                      <span className="ml-1 text-[#7A746B]">
                                        （本機：{c.existingTitle}）
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-mono-tech text-[10px] text-[#8A847A]">
                                    封存 {formatDateTimeLabel(c.incomingUpdatedAt)} · 本機{' '}
                                    {formatDateTimeLabel(c.existingUpdatedAt)}
                                  </div>
                                </div>
                                <span className="shrink-0 rounded bg-[#EFECE4] px-2 py-0.5 font-mono-tech text-[10px] font-medium text-[#423E38]">
                                  {CONFLICT_RESOLUTION_LABEL[c.resolution]}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* 警告訊息 */}
                      {archivePreview.warnings.length > 0 && (
                        <div
                          className={`space-y-1 rounded border px-3 py-2 text-[11px] leading-relaxed ${
                            importOptions.mode === 'replace'
                              ? 'border-[#E5B4AA] bg-[#FDECE8] text-[#962E1B]'
                              : 'border-[#E6D4B8] bg-[#FFFBF2] text-[#7A4B10]'
                          }`}
                        >
                          {archivePreview.warnings.map((w, idx) => (
                            <div key={idx} className="flex items-start gap-1.5">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>{w}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* 確認匯入列 */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5DFD3] pt-2.5">
                        <div className="flex items-center gap-1.5 text-[11px] text-[#5E5952]">
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#2F6B48]" />
                          <span>寫入前系統會強制自動備份目前 SQLite 資料庫</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={importingArchive}
                            onClick={handleCancelArchiveImport}
                            className="cursor-pointer rounded border border-[#D4CEC2] bg-white px-3 py-1.5 text-xs font-medium text-[#423E38] hover:border-[#141414] disabled:opacity-50"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={importingArchive || previewingArchive || !selectedArchiveFile}
                            onClick={() => void handleConfirmArchiveImport()}
                            className={`flex cursor-pointer items-center gap-1.5 rounded px-3.5 py-1.5 text-xs font-medium text-[#F7F5F0] transition disabled:opacity-50 ${
                              importOptions.mode === 'replace'
                                ? 'bg-[#962E1B] hover:bg-[#7A2415]'
                                : 'bg-[#141414] hover:bg-[#2C2C2C]'
                            }`}
                          >
                            {importingArchive ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {importingArchive
                                ? '匯入中...'
                                : importOptions.mode === 'replace'
                                  ? '確認完整還原'
                                  : '確認合併匯入'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {/* M2-4 人可讀匯出入口（整庫 Markdown 合集 / 離線 HTML + 書摘捷徑） */}
                <section className="rounded-md border border-[#DFD9CE] bg-white p-4">
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#F7F5F0] text-[#141414]">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-xs font-semibold text-[#141414]">
                          閱讀與分享型匯出（Markdown / 離線 HTML / 向量 PDF）
                        </h4>
                        <span className="rounded bg-[#EDF6F0] px-1.5 py-0.5 font-mono-tech text-[10px] font-medium text-[#1F5134]">
                          Obsidian / Notion / 離線閱讀
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#6B665E]">
                        將整庫卡片與書摘轉出為依模板分資料夾的 Markdown 壓縮包（含 YAML frontmatter 與 <code className="font-mono-tech">assets/</code> 原圖），或單一離線 HTML 閱讀合集，免安裝即可閱讀、分享與列印。
                      </p>

                      <div className="mt-3.5 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={exportingHumanFormat !== null}
                          onClick={() => void handleExportLibraryHuman('markdown')}
                          className="flex cursor-pointer items-center gap-1.5 rounded bg-[#141414] px-3 py-1.5 text-xs font-medium text-[#F7F5F0] transition hover:bg-[#2C2C2C] disabled:opacity-50"
                        >
                          {exportingHumanFormat === 'markdown' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileCode2 className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {exportingHumanFormat === 'markdown'
                              ? '打包 Markdown 中...'
                              : '匯出整庫 Markdown 合集（.zip）'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={exportingHumanFormat !== null}
                          onClick={() => void handleExportLibraryHuman('html')}
                          className="flex cursor-pointer items-center gap-1.5 rounded border border-[#D4CEC2] bg-[#FAF8F4] px-3 py-1.5 text-xs font-medium text-[#141414] transition hover:border-[#141414] disabled:opacity-50"
                        >
                          {exportingHumanFormat === 'html' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Globe className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {exportingHumanFormat === 'html'
                              ? '產生離線 HTML 中...'
                              : '匯出整庫離線 HTML（.html）'}
                          </span>
                        </button>
                      </div>

                      {humanExportError && (
                        <div className="mt-3 flex items-start gap-2 rounded border border-[#E5B4AA] bg-[#FDECE8] px-3 py-2 text-xs text-[#962E1B]">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{humanExportError}</span>
                        </div>
                      )}

                      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2.5">
                        <span className="text-[11px] text-[#5E5952]">
                          單張卡片的 <strong>PNG / 向量 PDF / Markdown / HTML</strong> 匯出，可於印刷台右側預覽列「匯出」選單使用。
                        </span>
                        {onOpenNotesWorkspace && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenNotesWorkspace();
                            }}
                            className="flex shrink-0 cursor-pointer items-center gap-1 rounded bg-[#141414] px-2.5 py-1 text-[11px] font-medium text-[#F7F5F0] transition hover:bg-[#2C2C2C]"
                          >
                            <span>前往書摘庫</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'sync' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-editorial text-sm font-bold text-[#141414]">
                        跨裝置同步（同步資料夾）
                      </h3>
                      <span className="rounded bg-[#EFECE4] px-1.5 py-0.5 font-mono-tech text-[10px] text-[#5E5952]">
                        v0.5.0 規劃中
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#6B665E]">
                      此分頁已為 v0.5.0 Tier 2 同步引擎預留介面，支援 iCloud Drive、Google Drive 桌面版、Dropbox、Syncthing 與 Git 目錄。
                    </p>
                  </div>
                </div>

                <div className="rounded-md border border-[#E6DFCE] bg-[#FAF8F4] p-3.5 text-xs leading-relaxed text-[#5E5952]">
                  <div className="font-semibold text-[#141414]">安全同步架構承諾</div>
                  <p className="mt-1">
                    為避免雲端磁碟多機同步造成 SQLite WAL 鎖定或損毀，本機永遠保留獨立 SQLite 資料庫；同步資料夾內僅存放每張卡片與書摘的獨立 JSON、刪除紀錄（tombstones）與不可變原圖，並隔離本機 Kobo 裝置備份紀錄。
                  </p>
                </div>

                {/* 預留設定欄位骨架（停用態） */}
                <fieldset disabled className="space-y-3 opacity-65">
                  <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                    <label
                      htmlFor="sync-folder-placeholder"
                      className="text-xs font-semibold text-[#141414]"
                    >
                      同步資料夾路徑
                    </label>
                    <p className="mt-0.5 text-[11px] text-[#6B665E]">
                      指定欲用來跨電腦交換卡片與書摘 JSON 的資料夾。
                    </p>
                    <input
                      id="sync-folder-placeholder"
                      type="text"
                      readOnly
                      value=""
                      placeholder="尚未設定（將於 v0.5.0 開放選擇同步目錄）"
                      className="mt-2 w-full rounded border border-[#D4CEC2] bg-[#FAF8F4] px-3 py-1.5 font-mono-tech text-xs text-[#5E5952]"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                      <label
                        htmlFor="sync-frequency-placeholder"
                        className="text-xs font-semibold text-[#141414]"
                      >
                        同步頻率
                      </label>
                      <select
                        id="sync-frequency-placeholder"
                        defaultValue="manual"
                        className="mt-2 w-full rounded border border-[#D4CEC2] bg-[#FAF8F4] px-2.5 py-1.5 text-xs text-[#5E5952]"
                      >
                        <option value="manual">手動觸發同步</option>
                        <option value="startup">啟動時自動同步</option>
                        <option value="interval-5m">背景定時同步（每 5 分鐘）</option>
                      </select>
                    </div>

                    <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
                      <label
                        htmlFor="sync-conflict-placeholder"
                        className="text-xs font-semibold text-[#141414]"
                      >
                        衝突處理策略
                      </label>
                      <select
                        id="sync-conflict-placeholder"
                        defaultValue="keep-conflict-copy"
                        className="mt-2 w-full rounded border border-[#D4CEC2] bg-[#FAF8F4] px-2.5 py-1.5 text-xs text-[#5E5952]"
                      >
                        <option value="keep-conflict-copy">自動保留衝突副本（推薦）</option>
                        <option value="latest-wins">保留最新修改時間</option>
                      </select>
                    </div>
                  </div>
                </fieldset>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

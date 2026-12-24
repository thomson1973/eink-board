import {
  Archive,
  ArrowRight,
  Check,
  CloudCog,
  Copy,
  Database,
  Download,
  FileText,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatBytes, formatDateTimeLabel } from '../../../shared/format';
import type {
  AppSettings,
  AppSettingsPatch,
  DeviceSpec,
  ExcerptAlign,
  ExcerptFrame,
  StorageOverview,
} from '../../../shared/types';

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
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [backupLimitDraft, setBackupLimitDraft] = useState(String(settings.maxDbBackups));

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    setBackupLimitDraft(String(settings.maxDbBackups));
  }, [settings.maxDbBackups]);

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

                {/* M2-3 完整封存備份入口（預留） */}
                <section className="rounded-md border border-[#DFD9CE] bg-white p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#F7F5F0] text-[#141414]">
                        <Archive className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-xs font-semibold text-[#141414]">
                            完整資料封存（系統可讀 .zip）
                          </h4>
                          <span className="rounded bg-[#EFECE4] px-1.5 py-0.5 font-mono-tech text-[10px] text-[#5E5952]">
                            M2-3 即將推出
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#6B665E]">
                          打包所有卡片、閱讀書摘、原始圖片（以 SHA-256 去重）與可攜偏好設定；匯入時支援差異預覽、安全合併或完整還原，並於寫入前強制建立 SQLite 自動備份。
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled
                      className="flex items-center gap-1.5 rounded border border-[#DFD9CE] bg-[#F7F5F0] px-3 py-1.5 text-xs font-medium text-[#8A847A] opacity-80"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>匯出完整封存檔（.zip）</span>
                    </button>
                    <button
                      type="button"
                      disabled
                      className="flex items-center gap-1.5 rounded border border-[#DFD9CE] bg-[#F7F5F0] px-3 py-1.5 text-xs font-medium text-[#8A847A] opacity-80"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>匯入封存檔並預覽差異</span>
                    </button>
                  </div>
                </section>

                {/* M2-4 人可讀匯出入口（預留 + 現有書摘匯出捷徑） */}
                <section className="rounded-md border border-[#DFD9CE] bg-white p-4">
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#F7F5F0] text-[#141414]">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-semibold text-[#141414]">
                          閱讀與分享型匯出（Markdown / 離線 HTML / 向量 PDF）
                        </h4>
                        <span className="rounded bg-[#EFECE4] px-1.5 py-0.5 font-mono-tech text-[10px] text-[#5E5952]">
                          M2-4 即將推出
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#6B665E]">
                        將整庫卡片轉出為可直接放進 Obsidian / Notion 的 Markdown 合集、單檔離線 HTML，或以內建 Typst 輸出零依賴向量 PDF。
                      </p>

                      {onOpenNotesWorkspace && (
                        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2.5">
                          <span className="text-[11px] text-[#5E5952]">
                            目前「書摘庫」已支援匯出閱讀書摘為 Markdown 或 JSON。
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenNotesWorkspace();
                            }}
                            className="flex cursor-pointer items-center gap-1 rounded bg-[#141414] px-2.5 py-1 text-[11px] font-medium text-[#F7F5F0] transition hover:bg-[#2C2C2C]"
                          >
                            <span>前往書摘庫</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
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

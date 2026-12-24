import {
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  Download,
  Loader2,
  Printer,
  RotateCcw,
  Settings,
  Type,
  Unplug,
  Usb,
} from 'lucide-react';
import { useState } from 'react';
import type { ConnectedKoboDevice, FontPackStatus } from '../../../shared/types';
import { KoboRequirementsNote } from './KoboRequirementsNote';

export type WorkspaceMode = 'studio' | 'notes';

interface TopBarProps {
  workspace: WorkspaceMode;
  onWorkspaceChange: (mode: WorkspaceMode) => void;
  notesCount: number;
  device: ConnectedKoboDevice | null;
  fontStatus: FontPackStatus | null;
  busyDeviceAction: boolean;
  onEject: () => void;
  onRestore: () => void;
  onInstallFonts: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  workspace,
  onWorkspaceChange,
  notesCount,
  device,
  fontStatus,
  busyDeviceAction,
  onEject,
  onRestore,
  onInstallFonts,
  onOpenSettings,
}: TopBarProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);

  const hasWarnings = (device?.powerOptions.warnings.length ?? 0) > 0;
  const fontsInstalled = fontStatus?.mode === 'curated';

  return (
    <header className="relative z-30 flex h-14 items-center justify-between border-b border-[#DFD9CE] bg-[#FAF8F4] px-5">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-sm bg-[#141414] text-[#F7F5F0]">
            <span className="font-editorial text-sm font-bold leading-none">紙</span>
          </div>
          <div className="flex items-baseline gap-2">
            <h1 className="font-mono-tech text-sm font-semibold tracking-wider text-[#141414]">
              EINK-BOARD
            </h1>
            <span
              className="hidden text-xs text-[#6B665E] lg:inline"
              title="喚醒時是閱讀器，休眠時是安靜的態度。"
            >
              開著是閱讀，關著是生活
            </span>
          </div>
        </div>

        {/* 頂部平行工作區切換：印刷台 | 書摘庫 */}
        <nav
          aria-label="工作區切換"
          className="flex items-center rounded-md border border-[#DFD9CE] bg-[#EFECE4]/70 p-0.5 text-xs"
        >
          <button
            type="button"
            onClick={() => onWorkspaceChange('studio')}
            className={`flex cursor-pointer items-center gap-1.5 rounded px-3 py-1 font-medium transition ${
              workspace === 'studio'
                ? 'bg-white text-[#141414] shadow-xs'
                : 'text-[#6B665E] hover:text-[#141414]'
            }`}
          >
            <Printer className="h-3.5 w-3.5" />
            <span>印刷台</span>
          </button>
          <button
            type="button"
            onClick={() => onWorkspaceChange('notes')}
            className={`flex cursor-pointer items-center gap-1.5 rounded px-3 py-1 font-medium transition ${
              workspace === 'notes'
                ? 'bg-white text-[#141414] shadow-xs'
                : 'text-[#6B665E] hover:text-[#141414]'
            }`}
          >
            <BookMarked className="h-3.5 w-3.5" />
            <span>書摘庫</span>
            {notesCount > 0 && (
              <span className="font-mono-tech rounded bg-[#141414]/10 px-1.5 text-[10px] text-[#141414]">
                {notesCount}
              </span>
            )}
          </button>
        </nav>
      </div>

      <div className="flex items-center gap-2.5">
        {/* 開源字型包狀態膠囊 */}
        {fontStatus && (
          <button
            type="button"
            onClick={() => {
              if (!fontsInstalled && !fontStatus.downloading) onInstallFonts();
            }}
            disabled={fontsInstalled || fontStatus.downloading}
            title={
              fontsInstalled
                ? `已啟用策展開源字型包（${fontStatus.fontsDir}）`
                : '點擊下載開源字型包（Noto Serif/Sans TC + EB Garamond + IBM Plex Mono + 辰宇落雁體 2.0）'
            }
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
              fontsInstalled
                ? 'border-[#DFD9CE] bg-white text-[#5E5952]'
                : fontStatus.downloading
                  ? 'border-[#141414]/20 bg-[#EFECE4] text-[#141414]'
                  : 'cursor-pointer border-[#C9C1B3] bg-white text-[#141414] hover:border-[#141414]'
            }`}
          >
            {fontStatus.downloading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span className="font-mono-tech text-[11px]">
                  字型下載 {fontStatus.progress.completed}/{fontStatus.progress.total}
                </span>
              </>
            ) : fontsInstalled ? (
              <>
                <Type className="h-3.5 w-3.5 text-[#2F6B48]" />
                <span>開源字型包就緒</span>
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                <span>下載開源字型包</span>
              </>
            )}
          </button>
        )}

        {/* Kobo USB 即時連線狀態膠囊 */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setPopoverOpen((v) => !v)}
            className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              device
                ? hasWarnings
                  ? 'border-[#C47C2B] bg-[#FFF8EC] text-[#7A4B10]'
                  : 'border-[#2F6B48]/40 bg-[#EDF6F0] text-[#1F5134]'
                : 'border-[#DFD9CE] bg-white text-[#6B665E] hover:border-[#B5AE9F]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                device ? (hasWarnings ? 'bg-[#C47C2B]' : 'bg-[#2F6B48]') : 'bg-[#B5AE9F]'
              }`}
            />
            <Usb className="h-3.5 w-3.5" />
            <span>
              {device
                ? hasWarnings
                  ? `${device.model.name} · 需檢查設定`
                  : `${device.model.name} 已連線`
                : '等待連接 Kobo USB'}
            </span>
          </button>

          {popoverOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setPopoverOpen(false)} />
              <div className="absolute right-0 top-11 z-20 w-80 rounded-md border border-[#D4CEC2] bg-white p-4 shadow-lg">
                {!device ? (
                  <div className="space-y-3 text-xs text-[#5E5952]">
                    <div className="space-y-1.5">
                      <div className="font-medium text-[#141414]">尚未偵測到 Kobo 閱讀器</div>
                      <p className="leading-relaxed">
                        請將 Kobo 接上 USB 傳輸線，並在閱讀器螢幕點選「連線」。偵測到磁碟後會自動切換至該機型解析度。
                      </p>
                      <p className="font-mono-tech text-[11px] text-[#8A847A]">
                        未連線時仍可自由編輯並下載 1:1 灰階 PNG。
                      </p>
                    </div>
                    <KoboRequirementsNote />
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-start justify-between border-b border-[#EFECE4] pb-2.5">
                      <div>
                        <div className="font-semibold text-[#141414]">{device.model.name}</div>
                        <div className="font-mono-tech mt-0.5 text-[11px] text-[#6B665E]">
                          {device.model.width}×{device.model.height} · {device.model.ppi} PPI · v{device.firmware}
                        </div>
                      </div>
                      <span className="rounded bg-[#EFECE4] px-1.5 py-0.5 font-mono-tech text-[10px] text-[#5E5952]">
                        {device.volumeName}
                      </span>
                    </div>

                    {/* PowerOptions 與閱讀狀態健檢 */}
                    {device.powerOptions.warnings.length === 0 ? (
                      <div className="flex items-center gap-1.5 text-[#1F5134]">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Kobo 待機條件就緒
                          {device.readingStatus?.checked && device.readingStatus.activeBookCount !== null
                            ? `（${device.readingStatus.activeBookCount} 本閱讀中書籍）`
                            : '（滿版無資訊黑框）'}
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-1 rounded border border-[#E5C496] bg-[#FFF8EC] p-2 text-[#7A4B10]">
                        {device.powerOptions.warnings.map((w, i) => (
                          <div key={i} className="flex items-start gap-1.5 leading-snug">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {!device.readingStatus?.checked && <KoboRequirementsNote onlyReadingHint />}

                    {/* 目前裝置待機圖摘要 */}
                    <div className="space-y-1 rounded bg-[#F7F5F0] p-2.5">
                      <div className="flex items-center justify-between text-[11px] text-[#5E5952]">
                        <span>目前 .kobo/screensaver/</span>
                        <span className="font-mono-tech">
                          {device.screensaver.images.length} 張圖
                          {device.screensaver.junkCount > 0 && ` · ${device.screensaver.junkCount} 垃圾檔`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#5E5952]">
                        <span>首次原始待機圖備份</span>
                        <span className={device.hasOriginalBackup ? 'text-[#1F5134]' : 'text-[#8A847A]'}>
                          {device.hasOriginalBackup ? '已安全備份' : '首次印製時自動備份'}
                        </span>
                      </div>
                    </div>

                    {/* 裝置快捷操作 */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyDeviceAction || !device.hasOriginalBackup}
                        onClick={() => {
                          setPopoverOpen(false);
                          onRestore();
                        }}
                        className="flex cursor-pointer items-center justify-center gap-1.5 rounded border border-[#D4CEC2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#141414] transition hover:bg-[#F7F5F0] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>還原原待機圖</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyDeviceAction}
                        onClick={() => {
                          setPopoverOpen(false);
                          onEject();
                        }}
                        className="flex cursor-pointer items-center justify-center gap-1.5 rounded bg-[#141414] px-2.5 py-1.5 text-xs font-medium text-[#F7F5F0] transition hover:bg-[#2C2C2C] disabled:opacity-50"
                      >
                        <Unplug className="h-3.5 w-3.5" />
                        <span>安全退片</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* 設定中心按鈕 */}
        <button
          type="button"
          aria-label="開啟設定中心"
          title="設定中心（偏好、本機儲存空間與備份）"
          onClick={() => {
            setPopoverOpen(false);
            onOpenSettings();
          }}
          className="flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DFD9CE] bg-white px-2.5 py-1.5 text-xs font-medium text-[#5E5952] transition hover:border-[#141414] hover:text-[#141414]"
        >
          <Settings className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">設定</span>
        </button>
      </div>
    </header>
  );
}

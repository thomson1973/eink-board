import {
  AlertOctagon,
  AlertTriangle,
  ChevronDown,
  Download,
  FileCode2,
  FileImage,
  FileText,
  Globe,
  HelpCircle,
  Loader2,
  Printer,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  CardExportFormat,
  ConnectedKoboDevice,
  DeviceSpec,
  RenderMeta,
} from '../../../shared/types';
import { KoboRequirementsNote } from './KoboRequirementsNote';

interface EinkPreviewProps {
  previewUrl: string | null;
  meta: RenderMeta | null;
  loading: boolean;
  error: string | null;
  devices: DeviceSpec[];
  selectedDeviceId: string;
  connectedDevice: ConnectedKoboDevice | null;
  onSelectDeviceId: (id: string) => void;
  ejectAfter: boolean;
  onEjectAfterChange: (v: boolean) => void;
  deploying: boolean;
  onDeploySingle: () => void;
  onDownloadPng: () => void;
  canExportCard?: boolean;
  exportingFormat?: CardExportFormat | null;
  onExportCard?: (format: Exclude<CardExportFormat, 'png'>) => void;
  initialExportMenuOpen?: boolean;
}

export function EinkPreview({
  previewUrl,
  meta,
  loading,
  error,
  devices,
  selectedDeviceId,
  connectedDevice,
  onSelectDeviceId,
  ejectAfter,
  onEjectAfterChange,
  deploying,
  onDeploySingle,
  onDownloadPng,
  canExportCard = true,
  exportingFormat = null,
  onExportCard,
  initialExportMenuOpen = false,
}: EinkPreviewProps) {
  const [showRequirements, setShowRequirements] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(initialExportMenuOpen);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen]);

  const activeDevice =
    connectedDevice?.model ?? devices.find((d) => d.id === selectedDeviceId) ?? devices[0];
  const isOverflow = Boolean(meta?.overflow);
  const deviceWarnings = connectedDevice?.powerOptions.warnings ?? [];
  const isExporting = Boolean(exportingFormat);
  const canOpenExport = canExportCard || Boolean(previewUrl);

  return (
    <aside className="flex w-[420px] shrink-0 flex-col border-l border-[#DFD9CE] bg-[#EFECE4]/65">
      {/* 裝置解析度選擇與渲染效能標示 */}
      <div className="flex items-center justify-between border-b border-[#DFD9CE] bg-[#FAF8F4] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[#6B665E]">
            PREVIEW
          </span>
          {connectedDevice ? (
            <span className="rounded bg-[#EDF6F0] px-2 py-0.5 font-mono-tech text-[11px] font-medium text-[#1F5134]">
              {connectedDevice.model.name}（實機）
            </span>
          ) : (
            <select
              value={selectedDeviceId}
              onChange={(e) => onSelectDeviceId(e.target.value)}
              className="rounded border border-[#DFD9CE] bg-white px-2 py-0.5 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
            >
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.inches}&quot;)
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-1.5 font-mono-tech text-[10px] text-[#6B665E]">
          {loading && <Loader2 className="h-3 w-3 animate-spin text-[#141414]" />}
          {meta && (
            <span>
              {meta.cached ? 'CACHE' : `${meta.renderMs}ms`} · {(meta.bytes / 1024).toFixed(0)}KB
            </span>
          )}
        </div>
      </div>

      {/* 單頁溢位紅線警告 */}
      {isOverflow && (
        <div className="flex items-start gap-2 border-b border-[#E5B4AA] bg-[#FDECE8] px-4 py-2.5 text-xs text-[#8F2815]">
          <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-semibold">內容超出單頁（共 {meta?.pages} 頁）</div>
            <div className="mt-0.5 text-[11px]">
              電子紙待機卡僅支援單頁顯示，請精簡文字或減少項目直至恢復為 1 頁即可印製。
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="border-b border-[#E5B4AA] bg-[#FDECE8] px-4 py-2 text-xs text-[#8F2815]">
          {error}
        </div>
      )}

      {/* 擬真 Kobo 電子紙機框預覽舞台 */}
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto p-5">
        <div className="my-auto flex w-full shrink-0 flex-col items-center">
          <div className="max-w-full rounded-[20px] border border-[#2C2C2C] bg-[#1E1E1E] p-3.5 shadow-[0_18px_40px_rgba(20,20,20,0.18)]">
            {/* 微霧面 Carta 電子紙底色（模擬自然光反射紙感） */}
            <div className="relative overflow-hidden rounded-[4px] bg-[#ECEAE4] ring-1 ring-black/40">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="電子紙預覽"
                  className="block max-h-[540px] w-auto select-none"
                  style={{
                    filter: 'contrast(0.96) brightness(0.95)',
                    imageRendering: 'auto',
                  }}
                />
              ) : (
                <div className="flex h-[440px] w-[326px] items-center justify-center text-xs text-[#6B665E]">
                  {loading ? '排版光柵化中...' : '等待預覽'}
                </div>
              )}
            </div>

            <div className="mt-2.5 flex items-center justify-between px-1 font-mono-tech text-[10px] tracking-wider text-[#9A968E]">
              <span>{activeDevice?.label ?? 'KOBO'}</span>
              <span>
                {activeDevice?.width}×{activeDevice?.height} · {activeDevice?.ppi} PPI
              </span>
            </div>
          </div>

          <p
            className="font-editorial mt-3.5 text-center text-[11px] italic tracking-wide text-[#8A847A]"
            title="喚醒時是閱讀器，休眠時是安靜的態度。"
          >
            A reader when on. A quiet statement when off.
          </p>
        </div>
      </div>

      {/* 底部印刷操作區 */}
      <div className="space-y-2.5 border-t border-[#DFD9CE] bg-[#FAF8F4] p-4">
        {deviceWarnings.length > 0 && (
          <div className="space-y-1 rounded border border-[#E5C496] bg-[#FFF8EC] p-2.5 text-[11px] leading-snug text-[#7A4B10]">
            {deviceWarnings.map((warning, i) => (
              <div key={i} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{warning}</span>
              </div>
            ))}
          </div>
        )}

        <label className="flex cursor-pointer items-center justify-between text-xs text-[#5E5952]">
          <span className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={ejectAfter}
              onChange={(e) => onEjectAfterChange(e.target.checked)}
              className="accent-[#141414]"
            />
            <span>印製完成後自動安全退片（拔線即看）</span>
          </span>
        </label>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={!connectedDevice || isOverflow || deploying || !previewUrl}
            onClick={onDeploySingle}
            className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded bg-[#141414] py-2.5 text-xs font-semibold text-[#F7F5F0] transition hover:bg-[#2B2B2B] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {deploying ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Printer className="h-4 w-4" />
            )}
            <span>
              {deploying
                ? '寫入並驗證 SHA-256...'
                : connectedDevice
                  ? '印製此卡到 Kobo'
                  : '請先連接 Kobo USB'}
            </span>
          </button>

          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              disabled={!canOpenExport || isExporting}
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              aria-label="匯出此卡"
              onClick={() => setExportMenuOpen((v) => !v)}
              className="flex cursor-pointer items-center justify-center gap-1.5 rounded border border-[#D4CEC2] bg-white px-3 py-2.5 text-xs font-medium text-[#141414] transition hover:border-[#141414] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isExporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              <span>{isExporting ? '匯出中...' : '匯出'}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${exportMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                aria-label="選擇匯出格式"
                className="absolute right-0 bottom-full z-30 mb-2 w-64 overflow-hidden rounded-md border border-[#D4CEC2] bg-white p-1 shadow-xl"
              >
                <div className="px-2.5 py-1.5 font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[#8A847A]">
                  EXPORT CARD · 匯出此卡
                </div>

                <button
                  type="button"
                  role="menuitem"
                  disabled={!previewUrl || isOverflow}
                  onClick={() => {
                    setExportMenuOpen(false);
                    onDownloadPng();
                  }}
                  className="flex w-full cursor-pointer items-start gap-2.5 rounded px-2.5 py-2 text-left transition hover:bg-[#F7F5F0] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <FileImage className="mt-0.5 h-4 w-4 shrink-0 text-[#141414]" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#141414]">電子紙影像（PNG）</div>
                    <div className="text-[10px] leading-snug text-[#6B665E]">
                      1:1 灰階點陣圖，可直接存入閱讀器
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={!canExportCard || isExporting}
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportCard?.('pdf');
                  }}
                  className="flex w-full cursor-pointer items-start gap-2.5 rounded px-2.5 py-2 text-left transition hover:bg-[#F7F5F0] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#141414]" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#141414]">向量活版（PDF）</div>
                    <div className="text-[10px] leading-snug text-[#6B665E]">
                      內建 Typst 原生輸出，保留字型與清晰列印
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={!canExportCard || isExporting}
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportCard?.('markdown');
                  }}
                  className="flex w-full cursor-pointer items-start gap-2.5 rounded px-2.5 py-2 text-left transition hover:bg-[#F7F5F0] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <FileCode2 className="mt-0.5 h-4 w-4 shrink-0 text-[#141414]" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#141414]">結構化 Markdown（.md）</div>
                    <div className="text-[10px] leading-snug text-[#6B665E]">
                      附 YAML Frontmatter 與筆記，適用 Obsidian / Notion
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={!canExportCard || isExporting}
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExportCard?.('html');
                  }}
                  className="flex w-full cursor-pointer items-start gap-2.5 rounded px-2.5 py-2 text-left transition hover:bg-[#F7F5F0] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Globe className="mt-0.5 h-4 w-4 shrink-0 text-[#141414]" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#141414]">單檔離線網頁（HTML）</div>
                    <div className="text-[10px] leading-snug text-[#6B665E]">
                      內嵌圖片與活版樣式，免安裝瀏覽器直接分享
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setShowRequirements((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between text-[11px] text-[#6B665E] transition hover:text-[#141414]"
          >
            <span className="flex items-center gap-1">
              <HelpCircle className="h-3.5 w-3.5" />
              <span>Kobo 顯示必備條件（拔線後沒顯示？）</span>
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${showRequirements ? 'rotate-180' : ''}`}
            />
          </button>

          {showRequirements && (
            <div className="mt-2">
              <KoboRequirementsNote />
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

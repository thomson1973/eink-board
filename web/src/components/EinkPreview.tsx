import {
  AlertOctagon,
  AlertTriangle,
  ChevronDown,
  Download,
  HelpCircle,
  Loader2,
  Printer,
} from 'lucide-react';
import { useState } from 'react';
import type { ConnectedKoboDevice, DeviceSpec, RenderMeta } from '../../../shared/types';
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
}: EinkPreviewProps) {
  const [showRequirements, setShowRequirements] = useState(false);
  const activeDevice =
    connectedDevice?.model ?? devices.find((d) => d.id === selectedDeviceId) ?? devices[0];
  const isOverflow = Boolean(meta?.overflow);
  const deviceWarnings = connectedDevice?.powerOptions.warnings ?? [];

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
      <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-5">
        <div className="rounded-[20px] border border-[#2C2C2C] bg-[#1E1E1E] p-3.5 shadow-[0_18px_40px_rgba(20,20,20,0.18)]">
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

          <button
            type="button"
            disabled={!previewUrl || isOverflow}
            onClick={onDownloadPng}
            title="下載 1:1 灰階 PNG"
            className="flex cursor-pointer items-center justify-center gap-1.5 rounded border border-[#D4CEC2] bg-white px-3 py-2.5 text-xs font-medium text-[#141414] transition hover:border-[#141414] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-4 w-4" />
            <span>PNG</span>
          </button>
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

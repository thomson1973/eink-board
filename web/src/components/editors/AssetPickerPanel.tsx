import { AlertTriangle, ImagePlus, Trash2, Upload, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { extractCardAssetIds } from '../../../../shared/card-assets';
import type {
  AssetRecord,
  CardRecord,
  ImageCropPosition,
  ImageDitherStyle,
} from '../../../../shared/types';
import { inputCls, labelCls } from './editor-styles';

export interface AssetDitherSettings {
  imageStyle?: ImageDitherStyle;
  cropPosition?: ImageCropPosition;
  contrast?: number;
  dotScale?: number;
  whiteClipEnabled?: boolean;
  whiteClip?: number;
}

export interface AssetPickerPanelProps {
  selectedAssetId: string | null;
  assets: AssetRecord[];
  cards: CardRecord[];
  currentCardId?: string;
  /** 自訂資產引用卡片查詢（預設比對 card.assetId，可供未來多圖積木擴充） */
  getReferencingCards?: (asset: AssetRecord, cards: CardRecord[]) => CardRecord[];
  title?: string;
  dither?: AssetDitherSettings;
  ditherVariant?: 'dot-scale' | 'white-clip' | 'none';
  onChangeDither?: (patch: Partial<AssetDitherSettings>) => void;
  onSelectAsset: (assetId: string) => void;
  onUploadImage: (file: File) => Promise<void>;
  onDeleteAsset: (asset: AssetRecord) => Promise<void>;
  /** 額外插入在面板內的客製控制項（如自由版型圖片積木的寬度、比例、對齊設定） */
  children?: ReactNode;
  /** 測試輔助：預先開啟指定圖片的刪除確認對話框 */
  initialConfirmDeleteAsset?: AssetRecord | null;
}

function defaultGetReferencingCards(asset: AssetRecord, cards: CardRecord[]): CardRecord[] {
  return cards.filter((c) => extractCardAssetIds(c).includes(asset.id));
}

export function AssetPickerPanel({
  selectedAssetId,
  assets,
  cards,
  currentCardId,
  getReferencingCards = defaultGetReferencingCards,
  title = '影像資產與電子紙抖動風格',
  dither,
  ditherVariant = 'white-clip',
  onChangeDither,
  onSelectAsset,
  onUploadImage,
  onDeleteAsset,
  children,
  initialConfirmDeleteAsset = null,
}: AssetPickerPanelProps) {
  const [uploading, setUploading] = useState(false);
  const [confirmDeleteAsset, setConfirmDeleteAsset] = useState<AssetRecord | null>(
    initialConfirmDeleteAsset,
  );
  const [deletingAsset, setDeletingAsset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!confirmDeleteAsset) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deletingAsset) {
        setConfirmDeleteAsset(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDeleteAsset, deletingAsset]);

  const referencingCards = confirmDeleteAsset
    ? getReferencingCards(confirmDeleteAsset, cards)
    : [];

  const handleConfirmDeleteAsset = async () => {
    if (!confirmDeleteAsset) return;
    setDeletingAsset(true);
    try {
      await onDeleteAsset(confirmDeleteAsset);
      setConfirmDeleteAsset(null);
    } catch {
      // 錯誤訊息已由外層 toast 顯示，維持對話框開啟供使用者決定
    } finally {
      setDeletingAsset(false);
    }
  };

  const handleFilePicked = async (file: File | null | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      await onUploadImage(file);
    } finally {
      setUploading(false);
    }
  };

  const imageStyle: ImageDitherStyle = dither?.imageStyle || 'atkinson';
  const cropPosition: ImageCropPosition = dither?.cropPosition || 'attention';
  const contrast = Number(dither?.contrast ?? 1.06);
  const dotScale = Number(dither?.dotScale ?? 1);
  const whiteClipEnabled = dither?.whiteClipEnabled !== false;
  const whiteClip = Number(dither?.whiteClip ?? 244);

  return (
    <>
      <div className="space-y-3 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="flex items-center justify-between">
          <span className={labelCls + ' mb-0'}>{title}</span>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="flex cursor-pointer items-center gap-1.5 rounded border border-[#141414] px-2.5 py-1 text-xs font-medium text-[#141414] transition hover:bg-[#141414] hover:text-white disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{uploading ? '上傳中...' : '上傳圖片'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              void handleFilePicked(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        {/* 拖放區 + 既有圖片快選 */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void handleFilePicked(e.dataTransfer.files?.[0]);
          }}
          className="rounded border border-dashed border-[#C9C1B3] bg-[#FAF8F4] p-3"
        >
          <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-1">
            {assets.map((asset) => {
              const active = selectedAssetId === asset.id;
              const usageCount = getReferencingCards(asset, cards).length;
              return (
                <div key={asset.id} className="group relative shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectAsset(asset.id)}
                    className={`relative block h-14 w-14 cursor-pointer overflow-hidden rounded border-2 transition ${
                      active
                        ? 'border-[#141414]'
                        : 'border-transparent opacity-75 hover:opacity-100'
                    }`}
                    title={`${asset.filename} (${asset.width}×${asset.height})${usageCount > 0 ? ` · 已被 ${usageCount} 張卡片使用` : ''}`}
                  >
                    <img
                      src={asset.url}
                      alt={asset.filename}
                      className="h-full w-full object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDeleteAsset(asset);
                    }}
                    aria-label={`刪除圖片 ${asset.filename}`}
                    title={`刪除圖片「${asset.filename}」`}
                    className="absolute -right-1 -top-1 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border border-white bg-[#141414]/85 text-white opacity-0 shadow-xs transition hover:bg-[#B53B24] focus:opacity-100 group-hover:opacity-100"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-14 w-14 shrink-0 cursor-pointer flex-col items-center justify-center rounded border border-dashed border-[#B5AE9F] text-[#6B665E] hover:border-[#141414] hover:text-[#141414]"
            >
              <ImagePlus className="h-4 w-4" />
              <span className="mt-0.5 text-[9px]">拖放新增</span>
            </button>
          </div>
        </div>

        {/* 1-bit Atkinson vs 16 階銀鹽灰階切換與對比度／裁切 */}
        {onChangeDither && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>抖動風格（實機雙模式可選）</label>
                <div className="grid grid-cols-2 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                  {(
                    [
                      { id: 'atkinson', label: '1-bit 點陣印刷' },
                      { id: 'grayscale-16', label: '16 階銀鹽灰階' },
                    ] as Array<{ id: ImageDitherStyle; label: string }>
                  ).map((opt) => {
                    const active = imageStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeDither({ imageStyle: opt.id })}
                        className={`cursor-pointer rounded py-1.5 text-center font-medium transition ${
                          active
                            ? 'bg-[#141414] text-white'
                            : 'text-[#5E5952] hover:text-[#141414]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className={labelCls}>智慧裁切錨點</label>
                <select
                  value={cropPosition}
                  onChange={(e) =>
                    onChangeDither({ cropPosition: e.target.value as ImageCropPosition })
                  }
                  className={inputCls}
                >
                  <option value="attention">主體焦點（Attention）</option>
                  <option value="centre">置中裁切（Centre）</option>
                  <option value="entropy">細節豐富區（Entropy）</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>對比度調整（{contrast.toFixed(2)}）</label>
                <input
                  type="range"
                  min="0.8"
                  max="1.4"
                  step="0.02"
                  value={contrast}
                  onChange={(e) => onChangeDither({ contrast: Number(e.target.value) })}
                  className="w-full accent-[#141414]"
                />
              </div>

              {ditherVariant === 'dot-scale' && (
                <div>
                  <label className={labelCls}>點陣顆粒尺寸</label>
                  <div className="grid grid-cols-2 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                    {[
                      { v: 1, label: '300 PPI 細點' },
                      { v: 2, label: '150 PPI 復古粗點' },
                    ].map((opt) => (
                      <button
                        key={opt.v}
                        type="button"
                        onClick={() => onChangeDither({ dotScale: opt.v })}
                        className={`cursor-pointer rounded py-1 font-medium ${
                          dotScale === opt.v
                            ? 'bg-white text-[#141414] shadow-xs'
                            : 'text-[#6B665E]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {ditherVariant === 'white-clip' && (
                <div className="space-y-1">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#141414]">
                    <input
                      type="checkbox"
                      checked={whiteClipEnabled}
                      onChange={(e) => onChangeDither({ whiteClipEnabled: e.target.checked })}
                      className="accent-[#141414]"
                    />
                    <span>白底吸白無框融合（門檻 {whiteClip}）</span>
                  </label>
                  {whiteClipEnabled && (
                    <input
                      type="range"
                      min="215"
                      max="254"
                      step="1"
                      value={whiteClip}
                      onChange={(e) => onChangeDither({ whiteClip: Number(e.target.value) })}
                      className="w-full accent-[#141414]"
                    />
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {children}
      </div>

      {/* 刪除圖片資產確認對話框 */}
      {confirmDeleteAsset && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-asset-dialog-title"
          onClick={() => {
            if (!deletingAsset) setConfirmDeleteAsset(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-lg border border-[#DFD9CE] bg-[#FAF8F4] p-5 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded border border-[#DFD9CE] bg-white">
                <img
                  src={confirmDeleteAsset.url}
                  alt={confirmDeleteAsset.filename}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <h3
                  id="delete-asset-dialog-title"
                  className="font-editorial text-sm font-bold text-[#141414]"
                >
                  確定要刪除這張圖片？
                </h3>
                <p className="mt-1 truncate font-mono-tech text-[11px] text-[#5E5952]">
                  {confirmDeleteAsset.filename}
                </p>
                <p className="mt-0.5 font-mono-tech text-[10px] text-[#8A847A]">
                  {confirmDeleteAsset.width}×{confirmDeleteAsset.height} px ·{' '}
                  {Math.max(1, Math.round(confirmDeleteAsset.sizeBytes / 1024))} KB
                </p>
              </div>
            </div>

            {referencingCards.length > 0 ? (
              <div className="mt-4 rounded border border-[#E6C596] bg-[#FFF8EC] p-3 text-xs text-[#7A4B10]">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#C47C2B]" />
                  <span>目前有 {referencingCards.length} 張卡片正在使用此圖片</span>
                </div>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[11px]">
                  {referencingCards.slice(0, 5).map((refCard) => (
                    <li key={refCard.id} className="truncate">
                      {refCard.title}
                      {currentCardId && refCard.id === currentCardId ? '（目前編輯中）' : ''}
                    </li>
                  ))}
                  {referencingCards.length > 5 && (
                    <li>以及其他 {referencingCards.length - 5} 張卡片</li>
                  )}
                </ul>
                <p className="mt-2 text-[11px] leading-relaxed text-[#8C5B1A]">
                  刪除後單圖模板將恢復預設範例圖、自由版型圖片積木將顯示「圖片已移除」佔位框，且本機圖檔將永久移除無法復原。
                </p>
              </div>
            ) : (
              <p className="mt-4 rounded border border-[#E5DFD3] bg-white px-3 py-2 text-xs text-[#5E5952]">
                此圖片目前未被任何卡片使用，刪除後本機圖檔將永久移除無法復原。
              </p>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingAsset}
                onClick={() => setConfirmDeleteAsset(null)}
                className="cursor-pointer rounded border border-[#D4CEC2] bg-white px-3 py-1.5 text-xs font-medium text-[#141414] transition hover:border-[#141414] disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deletingAsset}
                onClick={() => void handleConfirmDeleteAsset()}
                className="flex cursor-pointer items-center gap-1.5 rounded bg-[#B53B24] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#962E1B] disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{deletingAsset ? '刪除中...' : '確認刪除'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

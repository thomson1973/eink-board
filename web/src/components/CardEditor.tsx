import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ImagePlus,
  Layers,
  Pin,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  formatDotDate,
  formatFocusCardDate,
  formatReceiptDateTime,
  parseDotDate,
  parseFocusCardDate,
  parseReceiptDateTime,
  syncReceiptOrderNo,
} from '../../../shared/date-format';
import type {
  AssetRecord,
  CardRecord,
  ImageCropPosition,
  ImageDitherStyle,
  TemplateMeta,
} from '../../../shared/types';
import { DateFieldControl, FocusDateQuickBar } from './DateTimePicker';
import { SortableItem, useSortableList } from './SortableList';

interface CardEditorProps {
  card: CardRecord;
  cards: CardRecord[];
  template: TemplateMeta;
  assets: AssetRecord[];
  saving: boolean;
  onChangeCard: (patch: Partial<CardRecord>) => void;
  onUploadImage: (file: File) => Promise<void>;
  onDeleteAsset: (asset: AssetRecord) => Promise<void>;
}

const inputBaseCls =
  'rounded border border-[#DFD9CE] bg-white px-2.5 py-1.5 text-xs text-[#141414] placeholder:text-[#A39D92] focus:border-[#141414] focus:outline-none';
const inputCls = `w-full ${inputBaseCls}`;
const labelCls = 'block font-mono-tech text-[10px] font-medium uppercase tracking-wider text-[#6B665E] mb-1';

export function CardEditor({
  card,
  cards,
  template,
  assets,
  saving,
  onChangeCard,
  onUploadImage,
  onDeleteAsset,
}: CardEditorProps) {
  const [notesOpen, setNotesOpen] = useState(Boolean(card.notesMarkdown));
  const [uploading, setUploading] = useState(false);
  const [confirmDeleteAsset, setConfirmDeleteAsset] = useState<AssetRecord | null>(null);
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
    ? cards.filter((c) => c.assetId === confirmDeleteAsset.id)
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

  const data = card.data as Record<string, unknown>;

  const setFields = (fieldsPatch: Record<string, unknown>) => {
    const nextData = { ...data, ...fieldsPatch };
    const patch: Partial<CardRecord> = { data: nextData };
    // 若標題欄位變更，同步更新卡片清單標題
    if (typeof fieldsPatch.title === 'string' && fieldsPatch.title.trim()) {
      patch.title = fieldsPatch.title.trim();
    } else if (
      typeof fieldsPatch.storeName === 'string' &&
      fieldsPatch.storeName.trim() &&
      card.templateId === 'market-receipt'
    ) {
      patch.title = fieldsPatch.storeName.trim();
    }
    onChangeCard(patch);
  };

  const setField = (key: string, value: unknown) => {
    setFields({ [key]: value });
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

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#FAF8F4]">
      {/* 卡片標頭操作列 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFD9CE] bg-white px-5 py-3">
        <div className="min-w-0 flex-1">
          <input
            type="text"
            value={card.title}
            onChange={(e) => onChangeCard({ title: e.target.value })}
            placeholder="卡片名稱"
            className="font-editorial w-full truncate bg-transparent text-base font-bold text-[#141414] focus:outline-none"
          />
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#6B665E]">
            <span>{template.name}</span>
            <span>·</span>
            <span className="text-[#8A847A]">{saving ? '儲存中...' : '已自動儲存'}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeCard({ pinned: !card.pinned })}
            className={`flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition ${
              card.pinned
                ? 'border-[#141414] bg-[#EFECE4] text-[#141414]'
                : 'border-[#D4CEC2] bg-white text-[#141414] hover:border-[#141414]'
            }`}
            title={card.pinned ? '取消常用釘選' : '釘選至左側常用區，方便隨時修改印製'}
          >
            <Pin className="h-3.5 w-3.5" />
            <span>{card.pinned ? '已釘選' : '釘選常用'}</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeCard({ inDeck: !card.inDeck })}
            className={`flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition ${
              card.inDeck
                ? 'border-[#141414] bg-[#141414] text-white'
                : 'border-[#D4CEC2] bg-white text-[#141414] hover:border-[#141414]'
            }`}
          >
            {card.inDeck ? <Check className="h-3.5 w-3.5" /> : <Layers className="h-3.5 w-3.5" />}
            <span>{card.inDeck ? '已在輪播組' : '加入輪播組'}</span>
          </button>
        </div>
      </div>

      {/* 表單內容捲動區 */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <div className="mx-auto max-w-2xl space-y-5 pb-10">
          {/* 最佳物理容量提醒 */}
          <div className="rounded border border-[#E5DFD3] bg-[#F3EFE6] px-3 py-2 text-[11px] text-[#5E5952]">
            <span className="font-mono-tech mr-2 font-semibold text-[#141414]">
              SWEET SPOT · {template.readingDistance}
            </span>
            {template.sweetSpot}
          </div>

          {/* 圖片上傳與電子紙抖動風格面板（影像模板共用） */}
          {template.hasImage && (
            <div className="space-y-3 rounded-md border border-[#DFD9CE] bg-white p-4">
              <div className="flex items-center justify-between">
                <span className={labelCls + ' mb-0'}>影像資產與電子紙抖動風格</span>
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
                    const active = card.assetId === asset.id;
                    const usageCount = cards.filter((c) => c.assetId === asset.id).length;
                    return (
                      <div key={asset.id} className="group relative shrink-0">
                        <button
                          type="button"
                          onClick={() => onChangeCard({ assetId: asset.id })}
                          className={`relative block h-14 w-14 cursor-pointer overflow-hidden rounded border-2 transition ${
                            active ? 'border-[#141414]' : 'border-transparent opacity-75 hover:opacity-100'
                          }`}
                          title={`${asset.filename} (${asset.width}×${asset.height})${usageCount > 0 ? ` · 已被 ${usageCount} 張卡片使用` : ''}`}
                        >
                          <img src={asset.url} alt={asset.filename} className="h-full w-full object-cover" />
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

              {/* 1-bit Atkinson vs 16 階銀鹽灰階切換 */}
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
                      const active = (data.imageStyle || 'atkinson') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setField('imageStyle', opt.id)}
                          className={`cursor-pointer rounded py-1.5 text-center font-medium transition ${
                            active ? 'bg-[#141414] text-white' : 'text-[#5E5952] hover:text-[#141414]'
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
                    value={(data.cropPosition as ImageCropPosition) || 'attention'}
                    onChange={(e) => setField('cropPosition', e.target.value)}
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
                  <label className={labelCls}>
                    對比度調整（{Number(data.contrast ?? 1.06).toFixed(2)}）
                  </label>
                  <input
                    type="range"
                    min="0.8"
                    max="1.4"
                    step="0.02"
                    value={Number(data.contrast ?? 1.06)}
                    onChange={(e) => setField('contrast', Number(e.target.value))}
                    className="w-full accent-[#141414]"
                  />
                </div>

                {card.templateId === 'gallery-poster' ? (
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
                          onClick={() => setField('dotScale', opt.v)}
                          className={`cursor-pointer rounded py-1 font-medium ${
                            Number(data.dotScale ?? 1) === opt.v
                              ? 'bg-white text-[#141414] shadow-xs'
                              : 'text-[#6B665E]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-[#141414]">
                      <input
                        type="checkbox"
                        checked={data.whiteClipEnabled !== false}
                        onChange={(e) => setField('whiteClipEnabled', e.target.checked)}
                        className="accent-[#141414]"
                      />
                      <span>白底吸白無框融合（門檻 {Number(data.whiteClip ?? 244)}）</span>
                    </label>
                    {data.whiteClipEnabled !== false && (
                      <input
                        type="range"
                        min="215"
                        max="254"
                        step="1"
                        value={Number(data.whiteClip ?? 244)}
                        onChange={(e) => setField('whiteClip', Number(e.target.value))}
                        className="w-full accent-[#141414]"
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 各模板專屬表單 */}
          {card.templateId === 'recipe-kitchen' && (
            <RecipeForm data={data} setField={setField} />
          )}
          {card.templateId === 'focus-card' && (
            <FocusForm data={data} setField={setField} setFields={setFields} />
          )}
          {card.templateId === 'market-receipt' && (
            <ReceiptForm data={data} setField={setField} setFields={setFields} />
          )}
          {card.templateId === 'gallery-poster' && <GalleryForm data={data} setField={setField} />}
          {card.templateId === 'botanical-poster' && (
            <BotanicalForm data={data} setField={setField} />
          )}
          {card.templateId === 'reading-excerpt' && (
            <ReadingExcerptForm data={data} setField={setField} />
          )}

          {/* 完整長文筆記（持久化保存，但不印上電子紙） */}
          <div className="rounded-md border border-[#DFD9CE] bg-white">
            <button
              type="button"
              onClick={() => setNotesOpen((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-[#141414]"
            >
              <span className="flex items-center gap-1.5">
                {notesOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                <span>完整詳細筆記（僅存於本機卡片庫，不印上電子紙）</span>
              </span>
              <span className="font-mono-tech text-[10px] text-[#8A847A]">
                {card.notesMarkdown.length} 字
              </span>
            </button>
            {notesOpen && (
              <div className="border-t border-[#EFECE4] p-4">
                <textarea
                  rows={5}
                  value={card.notesMarkdown}
                  onChange={(e) => onChangeCard({ notesMarkdown: e.target.value })}
                  placeholder="在這裡保留詳細料理故事、原始食譜連結、酒水搭配或採購心得，而上方的卡片欄位只留最精簡的看板速查文字。"
                  className={inputCls + ' resize-y leading-relaxed'}
                />
              </div>
            )}
          </div>
        </div>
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
                      {refCard.id === card.id ? '（目前編輯中）' : ''}
                    </li>
                  ))}
                  {referencingCards.length > 5 && (
                    <li>以及其他 {referencingCards.length - 5} 張卡片</li>
                  )}
                </ul>
                <p className="mt-2 text-[11px] leading-relaxed text-[#8C5B1A]">
                  刪除後這些卡片會自動恢復為模板預設範例圖，且本機圖檔將永久移除無法復原。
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
    </section>
  );
}

// ── 01 廚房食譜卡表單 ────────────────────────────────────────────────────────
function RecipeForm({
  data,
  setField,
}: {
  data: Record<string, unknown>;
  setField: (k: string, v: unknown) => void;
}) {
  const ingredients = (data.ingredients as Array<{ name: string; amount: string }>) || [];
  const steps = (data.steps as Array<{ title: string; time: string; body: string }>) || [];

  const ingredientSort = useSortableList('recipe-ingredients', ingredients, (next) =>
    setField('ingredients', next),
  );
  const stepSort = useSortableList('recipe-steps', steps, (next) => setField('steps', next));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className={labelCls}>料理名稱</label>
          <input
            className={inputCls}
            value={String(data.title ?? '')}
            onChange={(e) => setField('title', e.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <label className={labelCls}>英文副標（選填）</label>
          <input
            className={inputCls}
            value={String(data.subtitle ?? '')}
            onChange={(e) => setField('subtitle', e.target.value)}
          />
        </div>
        <div className="grid grid-cols-3 gap-2 sm:col-span-2">
          <div>
            <label className={labelCls}>備料時間</label>
            <input
              className={inputCls}
              value={String(data.prepTime ?? '')}
              onChange={(e) => setField('prepTime', e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>烹調時間</label>
            <input
              className={inputCls}
              value={String(data.cookTime ?? '')}
              onChange={(e) => setField('cookTime', e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>份量</label>
            <input
              className={inputCls}
              value={String(data.servings ?? '')}
              onChange={(e) => setField('servings', e.target.value)}
            />
          </div>
        </div>
        <div>
          <label className={labelCls}>出處標記</label>
          <input
            className={inputCls}
            value={String(data.source ?? '')}
            onChange={(e) => setField('source', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>卡片編號</label>
          <input
            className={inputCls}
            value={String(data.cardNo ?? '')}
            onChange={(e) => setField('cardNo', e.target.value)}
          />
        </div>
      </div>

      {/* 食材雙欄清單 */}
      <div className="space-y-2.5 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="flex items-center justify-between">
          <span className={labelCls + ' mb-0'}>食材清單（{ingredients.length} 項）</span>
          <button
            type="button"
            onClick={() => setField('ingredients', [...ingredients, { name: '', amount: '' }])}
            className="flex cursor-pointer items-center gap-1 rounded border border-[#DFD9CE] px-2 py-1 text-[11px] hover:border-[#141414]"
          >
            <Plus className="h-3 w-3" /> 新增食材
          </button>
        </div>
        <div className="space-y-1.5">
          {ingredients.map((item, idx) => (
            <SortableItem key={idx} controller={ingredientSort} index={idx}>
              {(dragHandle) => (
                <div className="flex items-center gap-1.5">
                  {dragHandle}
                  <input
                    className={`${inputBaseCls} min-w-0 flex-1`}
                    placeholder="食材名稱"
                    value={item.name}
                    onChange={(e) => {
                      const next = [...ingredients];
                      next[idx] = { ...item, name: e.target.value };
                      setField('ingredients', next);
                    }}
                  />
                  <input
                    className={`${inputBaseCls} w-28 shrink-0`}
                    placeholder="份量"
                    value={item.amount}
                    onChange={(e) => {
                      const next = [...ingredients];
                      next[idx] = { ...item, amount: e.target.value };
                      setField('ingredients', next);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setField(
                        'ingredients',
                        ingredients.filter((_, i) => i !== idx),
                      )
                    }
                    className="cursor-pointer rounded p-1.5 text-[#8A847A] hover:bg-[#FDECE8] hover:text-[#B53B24]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </SortableItem>
          ))}
        </div>
      </div>

      {/* 料理步驟 */}
      <div className="space-y-3 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="flex items-center justify-between">
          <span className={labelCls + ' mb-0'}>速查步驟（{steps.length} 步）</span>
          <button
            type="button"
            onClick={() => setField('steps', [...steps, { title: '', time: '', body: '' }])}
            className="flex cursor-pointer items-center gap-1 rounded border border-[#DFD9CE] px-2 py-1 text-[11px] hover:border-[#141414]"
          >
            <Plus className="h-3 w-3" /> 新增步驟
          </button>
        </div>
        {steps.map((step, idx) => (
          <SortableItem key={idx} controller={stepSort} index={idx}>
            {(dragHandle) => (
              <div className="space-y-2 rounded border border-[#EFECE4] bg-[#FAF8F4] p-3">
                <div className="flex items-center gap-1.5">
                  {dragHandle}
                  <span className="font-mono-tech flex h-5 w-6 shrink-0 items-center justify-center rounded-xs bg-[#141414] text-[10px] font-bold text-white">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <input
                    className={`${inputBaseCls} min-w-0 flex-1`}
                    placeholder="步驟短標題"
                    value={step.title}
                    onChange={(e) => {
                      const next = [...steps];
                      next[idx] = { ...step, title: e.target.value };
                      setField('steps', next);
                    }}
                  />
                  <input
                    className={`${inputBaseCls} w-24 shrink-0`}
                    placeholder="時間如 7m"
                    value={step.time}
                    onChange={(e) => {
                      const next = [...steps];
                      next[idx] = { ...step, time: e.target.value };
                      setField('steps', next);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setField(
                        'steps',
                        steps.filter((_, i) => i !== idx),
                      )
                    }
                    className="cursor-pointer rounded p-1.5 text-[#8A847A] hover:bg-[#FDECE8] hover:text-[#B53B24]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <textarea
                  rows={2}
                  className={inputCls}
                  placeholder="精簡執行步驟"
                  value={step.body}
                  onChange={(e) => {
                    const next = [...steps];
                    next[idx] = { ...step, body: e.target.value };
                    setField('steps', next);
                  }}
                />
              </div>
            )}
          </SortableItem>
        ))}
      </div>

      {/* 主廚重點提醒 */}
      <div className="rounded-md border border-[#DFD9CE] bg-white p-4">
        <label className={labelCls}>底部重點提示（TIP）</label>
        <input
          className={inputCls}
          value={String(data.tip ?? '')}
          onChange={(e) => setField('tip', e.target.value)}
        />
      </div>
    </div>
  );
}

// ── 02 書桌專注工作卡表單 ────────────────────────────────────────────────────
function FocusForm({
  data,
  setField,
  setFields,
}: {
  data: Record<string, unknown>;
  setField: (k: string, v: unknown) => void;
  setFields: (patch: Record<string, unknown>) => void;
}) {
  const tasks =
    (data.tasks as Array<{
      title: string;
      detail: string;
      tag: string;
      primary: boolean;
      done: boolean;
    }>) || [];
  const notes = (data.notes as string[]) || [];

  const taskSort = useSortableList('focus-tasks', tasks, (next) => setField('tasks', next));
  const noteSort = useSortableList('focus-notes', notes, (next) => setField('notes', next));
  const parsedFocusDate = parseFocusCardDate({
    day: data.day,
    monthYear: data.monthYear,
    cardCode: data.cardCode,
  });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-3">
        <FocusDateQuickBar
          selectedDate={parsedFocusDate}
          onPickDate={(date) => {
            const formatted = formatFocusCardDate(date);
            setFields({ ...formatted });
          }}
        />
        <div>
          <label className={labelCls}>日期大數字</label>
          <input
            className={inputCls}
            value={String(data.day ?? '')}
            onChange={(e) => setField('day', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>月份年份</label>
          <input
            className={inputCls}
            value={String(data.monthYear ?? '')}
            onChange={(e) => setField('monthYear', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>星期（英文）</label>
          <input
            className={inputCls}
            value={String(data.weekdayEn ?? '')}
            onChange={(e) => setField('weekdayEn', e.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <label className={labelCls}>中文日期標示</label>
          <input
            className={inputCls}
            value={String(data.weekdayZh ?? '')}
            onChange={(e) => setField('weekdayZh', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>卡片代碼</label>
          <input
            className={inputCls}
            value={String(data.cardCode ?? '')}
            onChange={(e) => setField('cardCode', e.target.value)}
          />
        </div>
        <div className="sm:col-span-3">
          <label className={labelCls}>今日主題意圖（INTENTION）</label>
          <input
            className={inputCls}
            value={String(data.intention ?? '')}
            onChange={(e) => setField('intention', e.target.value)}
          />
        </div>
      </div>

      {/* 任務清單 */}
      <div className="space-y-3 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="flex items-center justify-between">
          <span className={labelCls + ' mb-0'}>核心焦點（{tasks.length} 項）</span>
          <button
            type="button"
            onClick={() =>
              setField('tasks', [
                ...tasks,
                { title: '', detail: '', tag: 'FOCUS', primary: false, done: false },
              ])
            }
            className="flex cursor-pointer items-center gap-1 rounded border border-[#DFD9CE] px-2 py-1 text-[11px] hover:border-[#141414]"
          >
            <Plus className="h-3 w-3" /> 新增任務
          </button>
        </div>

        {tasks.map((task, idx) => (
          <SortableItem key={idx} controller={taskSort} index={idx}>
            {(dragHandle) => (
              <div className="space-y-2 rounded border border-[#EFECE4] bg-[#FAF8F4] p-3">
                <div className="flex items-center gap-2">
                  {dragHandle}
                  <label className="flex cursor-pointer items-center gap-1 text-[11px] text-[#5E5952]">
                    <input
                      type="checkbox"
                      checked={task.done}
                      onChange={(e) => {
                        const next = [...tasks];
                        next[idx] = { ...task, done: e.target.checked };
                        setField('tasks', next);
                      }}
                      className="accent-[#141414]"
                    />
                    <span>完成</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1 text-[11px] text-[#5E5952]">
                    <input
                      type="checkbox"
                      checked={task.primary}
                      onChange={(e) => {
                        const next = [...tasks];
                        next[idx] = { ...task, primary: e.target.checked };
                        setField('tasks', next);
                      }}
                      className="accent-[#141414]"
                    />
                    <span>加粗</span>
                  </label>
                  <input
                    className={`${inputBaseCls} ml-auto w-28 shrink-0`}
                    placeholder="標籤"
                    value={task.tag}
                    onChange={(e) => {
                      const next = [...tasks];
                      next[idx] = { ...task, tag: e.target.value };
                      setField('tasks', next);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setField(
                        'tasks',
                        tasks.filter((_, i) => i !== idx),
                      )
                    }
                    className="cursor-pointer rounded p-1 text-[#8A847A] hover:bg-[#FDECE8] hover:text-[#B53B24]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <input
                  className={inputCls}
                  placeholder="任務標題"
                  value={task.title}
                  onChange={(e) => {
                    const next = [...tasks];
                    next[idx] = { ...task, title: e.target.value };
                    setField('tasks', next);
                  }}
                />
                <input
                  className={inputCls}
                  placeholder="補充說明（選填）"
                  value={task.detail}
                  onChange={(e) => {
                    const next = [...tasks];
                    next[idx] = { ...task, detail: e.target.value };
                    setField('tasks', next);
                  }}
                />
              </div>
            )}
          </SortableItem>
        ))}
      </div>

      {/* 備忘清單 */}
      <div className="space-y-2 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="flex items-center justify-between">
          <span className={labelCls + ' mb-0'}>下方備忘（{notes.length} 條）</span>
          <button
            type="button"
            onClick={() => setField('notes', [...notes, ''])}
            className="flex cursor-pointer items-center gap-1 rounded border border-[#DFD9CE] px-2 py-1 text-[11px] hover:border-[#141414]"
          >
            <Plus className="h-3 w-3" /> 新增備忘
          </button>
        </div>
        {notes.map((note, idx) => (
          <SortableItem key={idx} controller={noteSort} index={idx}>
            {(dragHandle) => (
              <div className="flex items-center gap-1.5">
                {dragHandle}
                <input
                  className={inputCls}
                  value={note}
                  onChange={(e) => {
                    const next = [...notes];
                    next[idx] = e.target.value;
                    setField('notes', next);
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    setField(
                      'notes',
                      notes.filter((_, i) => i !== idx),
                    )
                  }
                  className="cursor-pointer rounded p-1.5 text-[#8A847A] hover:bg-[#FDECE8] hover:text-[#B53B24]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </SortableItem>
        ))}
      </div>
    </div>
  );
}

// ── 03 熱感紙採買便條表單 ────────────────────────────────────────────────────
interface ReceiptSectionData {
  category: string;
  items: Array<{ name: string; memo: string; qty: string }>;
}

function ReceiptSectionBlock({
  section,
  sectionIndex,
  dragHandle,
  onChangeSection,
  onRemoveSection,
}: {
  section: ReceiptSectionData;
  sectionIndex: number;
  dragHandle: ReactNode;
  onChangeSection: (next: ReceiptSectionData) => void;
  onRemoveSection: () => void;
}) {
  const itemSort = useSortableList(`receipt-items-${sectionIndex}`, section.items, (nextItems) =>
    onChangeSection({ ...section, items: nextItems }),
  );

  return (
    <div className="space-y-2 rounded border border-[#EFECE4] bg-[#FAF8F4] p-3">
      <div className="flex items-center gap-1.5">
        {dragHandle}
        <input
          className={`${inputBaseCls} min-w-0 flex-1 font-semibold`}
          value={section.category}
          onChange={(e) => onChangeSection({ ...section, category: e.target.value })}
        />
        <button
          type="button"
          onClick={() =>
            onChangeSection({
              ...section,
              items: [...section.items, { name: '', memo: '', qty: '1' }],
            })
          }
          className="shrink-0 cursor-pointer rounded border border-[#DFD9CE] bg-white px-2 py-1 text-[11px] hover:border-[#141414]"
        >
          + 品項
        </button>
        <button
          type="button"
          onClick={onRemoveSection}
          className="cursor-pointer rounded p-1 text-[#8A847A] hover:bg-[#FDECE8] hover:text-[#B53B24]"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-1.5">
        {section.items.map((item, iIdx) => (
          <SortableItem key={iIdx} controller={itemSort} index={iIdx}>
            {(itemDragHandle) => (
              <div className="flex items-center gap-1.5">
                {itemDragHandle}
                <input
                  className={`${inputBaseCls} min-w-0 flex-1`}
                  placeholder="品項名稱"
                  value={item.name}
                  onChange={(e) => {
                    const items = [...section.items];
                    items[iIdx] = { ...item, name: e.target.value };
                    onChangeSection({ ...section, items });
                  }}
                />
                <input
                  className={`${inputBaseCls} w-28 shrink-0`}
                  placeholder="備註"
                  value={item.memo}
                  onChange={(e) => {
                    const items = [...section.items];
                    items[iIdx] = { ...item, memo: e.target.value };
                    onChangeSection({ ...section, items });
                  }}
                />
                <input
                  className={`${inputBaseCls} w-20 shrink-0`}
                  placeholder="數量"
                  value={item.qty}
                  onChange={(e) => {
                    const items = [...section.items];
                    items[iIdx] = { ...item, qty: e.target.value };
                    onChangeSection({ ...section, items });
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    onChangeSection({
                      ...section,
                      items: section.items.filter((_, i) => i !== iIdx),
                    })
                  }
                  className="cursor-pointer rounded p-1 text-[#8A847A] hover:bg-[#FDECE8] hover:text-[#B53B24]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}
          </SortableItem>
        ))}
      </div>
    </div>
  );
}

function ReceiptForm({
  data,
  setField,
  setFields,
}: {
  data: Record<string, unknown>;
  setField: (k: string, v: unknown) => void;
  setFields: (patch: Record<string, unknown>) => void;
}) {
  const sections = (data.sections as ReceiptSectionData[]) || [];
  const sectionSort = useSortableList('receipt-sections', sections, (next) =>
    setField('sections', next),
  );
  const dateText = String(data.date ?? '');
  const parsedReceipt = parseReceiptDateTime(dateText);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-2">
        <div>
          <label className={labelCls}>商店／清單抬頭</label>
          <input
            className={inputCls}
            value={String(data.storeName ?? '')}
            onChange={(e) => setField('storeName', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>副標題</label>
          <input
            className={inputCls}
            value={String(data.storeSubtitle ?? '')}
            onChange={(e) => setField('storeSubtitle', e.target.value)}
          />
        </div>
        <DateFieldControl
          label="日期時間"
          value={dateText}
          placeholder="2026-12-24  18:30"
          mode="datetime"
          parsedDate={parsedReceipt.date}
          parsedTime={parsedReceipt.time}
          quickPresets={['now', 'today', 'tomorrow']}
          allowClear
          onChangeText={(next) => setField('date', next)}
          onPick={(date, time) => {
            const nextDate = formatReceiptDateTime(date, time);
            const nextOrderNo = syncReceiptOrderNo(String(data.orderNo ?? ''), date);
            setFields({ date: nextDate, orderNo: nextOrderNo });
          }}
          onClear={() => setField('date', '')}
        />
        <div>
          <label className={labelCls}>單號</label>
          <input
            className={inputCls}
            value={String(data.orderNo ?? '')}
            onChange={(e) => setField('orderNo', e.target.value)}
          />
        </div>
      </div>

      {/* 分區品項 */}
      <div className="space-y-3 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="flex items-center justify-between">
          <span className={labelCls + ' mb-0'}>採買分區（{sections.length} 區）</span>
          <button
            type="button"
            onClick={() =>
              setField('sections', [
                ...sections,
                { category: '新分區', items: [{ name: '', memo: '', qty: '1' }] },
              ])
            }
            className="flex cursor-pointer items-center gap-1 rounded border border-[#DFD9CE] px-2 py-1 text-[11px] hover:border-[#141414]"
          >
            <Plus className="h-3 w-3" /> 新增分區
          </button>
        </div>

        {sections.map((sec, sIdx) => (
          <SortableItem key={sIdx} controller={sectionSort} index={sIdx}>
            {(dragHandle) => (
              <ReceiptSectionBlock
                section={sec}
                sectionIndex={sIdx}
                dragHandle={dragHandle}
                onChangeSection={(nextSection) => {
                  const next = [...sections];
                  next[sIdx] = nextSection;
                  setField('sections', next);
                }}
                onRemoveSection={() =>
                  setField(
                    'sections',
                    sections.filter((_, i) => i !== sIdx),
                  )
                }
              />
            )}
          </SortableItem>
        ))}
      </div>

      <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className={labelCls}>底部提醒（MEMO）</label>
          <input
            className={inputCls}
            value={String(data.reminder ?? '')}
            onChange={(e) => setField('reminder', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>條碼文字</label>
          <input
            className={inputCls}
            value={String(data.barcodeLabel ?? '')}
            onChange={(e) => setField('barcodeLabel', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>頁尾結語</label>
          <input
            className={inputCls}
            value={String(data.footerNote ?? '')}
            onChange={(e) => setField('footerNote', e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}

// ── 04 藝廊攝影海報表單 ──────────────────────────────────────────────────────
function GalleryForm({
  data,
  setField,
}: {
  data: Record<string, unknown>;
  setField: (k: string, v: unknown) => void;
}) {
  const dateText = String(data.date ?? '');
  return (
    <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-2">
      <div>
        <label className={labelCls}>展覽徽章</label>
        <input
          className={inputCls}
          value={String(data.badge ?? '')}
          onChange={(e) => setField('badge', e.target.value)}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <DateFieldControl
          label="日期"
          value={dateText}
          placeholder="2026.12.24"
          mode="date"
          parsedDate={parseDotDate(dateText)}
          quickPresets={['today']}
          allowClear
          onChangeText={(next) => setField('date', next)}
          onPick={(date) => setField('date', formatDotDate(date))}
          onClear={() => setField('date', '')}
        />
        <div>
          <label className={labelCls}>地點</label>
          <input
            className={inputCls}
            value={String(data.location ?? '')}
            onChange={(e) => setField('location', e.target.value)}
          />
        </div>
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>作品標題</label>
        <input
          className={inputCls}
          value={String(data.title ?? '')}
          onChange={(e) => setField('title', e.target.value)}
        />
      </div>
      <div>
        <label className={labelCls}>英文副標</label>
        <input
          className={inputCls}
          value={String(data.subtitle ?? '')}
          onChange={(e) => setField('subtitle', e.target.value)}
        />
      </div>
      <div>
        <label className={labelCls}>圖版編號（PLATE）</label>
        <input
          className={inputCls}
          value={String(data.plateNo ?? '')}
          onChange={(e) => setField('plateNo', e.target.value)}
        />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>策展短文</label>
        <textarea
          rows={3}
          className={inputCls}
          value={String(data.caption ?? '')}
          onChange={(e) => setField('caption', e.target.value)}
        />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>頁尾署名（CREDIT）</label>
        <input
          className={inputCls}
          value={String(data.credit ?? '')}
          onChange={(e) => setField('credit', e.target.value)}
        />
      </div>
    </div>
  );
}

// ── 05 季節插畫金句海報表單 ──────────────────────────────────────────────────
function BotanicalForm({
  data,
  setField,
}: {
  data: Record<string, unknown>;
  setField: (k: string, v: unknown) => void;
}) {
  const dateText = String(data.date ?? '');
  return (
    <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-3">
      <div>
        <label className={labelCls}>節氣／主題章</label>
        <input
          className={inputCls}
          value={String(data.termZh ?? '')}
          onChange={(e) => setField('termZh', e.target.value)}
        />
      </div>
      <div>
        <label className={labelCls}>英文節氣</label>
        <input
          className={inputCls}
          value={String(data.termEn ?? '')}
          onChange={(e) => setField('termEn', e.target.value)}
        />
      </div>
      <DateFieldControl
        label="日期"
        value={dateText}
        placeholder="2026.12.24"
        mode="date"
        parsedDate={parseDotDate(dateText)}
        quickPresets={['today']}
        allowClear
        onChangeText={(next) => setField('date', next)}
        onPick={(date) => setField('date', formatDotDate(date))}
        onClear={() => setField('date', '')}
      />
      <div className="sm:col-span-3">
        <label className={labelCls}>中文金句（支援換行）</label>
        <textarea
          rows={3}
          className={inputCls}
          value={String(data.quote ?? '')}
          onChange={(e) => setField('quote', e.target.value)}
        />
      </div>
      <div className="sm:col-span-3">
        <label className={labelCls}>英文副句（選填）</label>
        <input
          className={inputCls}
          value={String(data.quoteEn ?? '')}
          onChange={(e) => setField('quoteEn', e.target.value)}
        />
      </div>
      <div>
        <label className={labelCls}>出處／作者</label>
        <input
          className={inputCls}
          value={String(data.author ?? '')}
          onChange={(e) => setField('author', e.target.value)}
        />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>頁尾版權印記</label>
        <input
          className={inputCls}
          value={String(data.colophon ?? '')}
          onChange={(e) => setField('colophon', e.target.value)}
        />
      </div>
    </div>
  );
}

// ── 06 活版書摘筆記卡表單 ────────────────────────────────────────────────────
function ReadingExcerptForm({
  data,
  setField,
}: {
  data: Record<string, unknown>;
  setField: (k: string, v: unknown) => void;
}) {
  const align = (data.align as string) || 'left';
  const frameStyle = (data.frameStyle as string) || 'corners';
  const quoteFont = (data.quoteFont as string) || 'serif-bold';
  const fontSize = (data.fontSize as string) || 'auto';

  return (
    <div className="space-y-4">
      {/* 版面視覺風格：對齊、邊角裝飾、字級 */}
      <div className="space-y-3 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls}>排版對齊</label>
            <div className="grid grid-cols-2 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
              {[
                { id: 'left', label: '左對齊書頁' },
                { id: 'center', label: '置中扉頁' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setField('align', opt.id)}
                  className={`cursor-pointer rounded py-1.5 text-center font-medium transition ${
                    align === opt.id ? 'bg-[#141414] text-white' : 'text-[#5E5952] hover:text-[#141414]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className={labelCls}>邊角裝飾</label>
            <div className="grid grid-cols-3 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
              {[
                { id: 'corners', label: '四角飾角' },
                { id: 'notched', label: '內凹細框' },
                { id: 'minimal', label: '無框留白' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setField('frameStyle', opt.id)}
                  className={`cursor-pointer rounded py-1.5 text-center font-medium transition ${
                    frameStyle === opt.id ? 'bg-[#141414] text-white' : 'text-[#5E5952] hover:text-[#141414]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls}>主文字體（書名維持細明體落款）</label>
            <div className="grid grid-cols-3 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
              {[
                { id: 'serif-bold', label: '活版粗明體' },
                { id: 'sans-medium', label: '現代中黑體' },
                { id: 'serif-regular', label: '輕盈細明體' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setField('quoteFont', opt.id)}
                  className={`cursor-pointer rounded py-1 text-center font-medium transition ${
                    quoteFont === opt.id
                      ? 'bg-[#141414] text-white'
                      : 'text-[#5E5952] hover:text-[#141414]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className={labelCls}>主引文字級</label>
            <div className="grid grid-cols-4 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
              {[
                { id: 'auto', label: '自動' },
                { id: 'large', label: '大字' },
                { id: 'medium', label: '標準' },
                { id: 'compact', label: '長段' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setField('fontSize', opt.id)}
                  className={`cursor-pointer rounded py-1 text-center font-medium transition ${
                    fontSize === opt.id
                      ? 'bg-white text-[#141414] shadow-xs'
                      : 'text-[#6B665E] hover:text-[#141414]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 摘錄原文與個人筆記 */}
      <div className="space-y-3 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div>
          <label className={labelCls}>劃線原文（QUOTE）</label>
          <textarea
            rows={4}
            className={inputCls + ' leading-relaxed'}
            placeholder="貼上或精簡自 Kobo 書摘的句子（支援換行）"
            value={String(data.quote ?? '')}
            onChange={(e) => setField('quote', e.target.value)}
          />
        </div>

        <div>
          <label className={labelCls}>個人筆記（NOTE，留白不填即自動隱藏）</label>
          <textarea
            rows={2}
            className={inputCls + ' leading-relaxed'}
            placeholder="寫下你對這句話的想法，或留空保留最大留白"
            value={String(data.note ?? '')}
            onChange={(e) => setField('note', e.target.value)}
          />
        </div>
      </div>

      {/* 書目出處 */}
      <div className="grid gap-3 rounded-md border border-[#DFD9CE] bg-white p-4 sm:grid-cols-2">
        <div>
          <label className={labelCls}>書名（自動加上《》）</label>
          <input
            className={inputCls}
            placeholder="例如：陰翳禮讚"
            value={String(data.bookTitle ?? '')}
            onChange={(e) => setField('bookTitle', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>作者</label>
          <input
            className={inputCls}
            placeholder="例如：谷崎潤一郎"
            value={String(data.author ?? '')}
            onChange={(e) => setField('author', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>頂部眉標（留空即隱藏）</label>
          <input
            className={inputCls}
            placeholder="EXCERPT / READING NOTE"
            value={String(data.eyebrow ?? '')}
            onChange={(e) => setField('eyebrow', e.target.value)}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelCls}>進度（選填）</label>
            <input
              className={inputCls}
              placeholder="42%"
              value={String(data.progress ?? '')}
              onChange={(e) => setField('progress', e.target.value)}
            />
          </div>
          <DateFieldControl
            label="日期（選填）"
            value={String(data.date ?? '')}
            placeholder="2026.12.24"
            mode="date"
            parsedDate={parseDotDate(String(data.date ?? ''))}
            quickPresets={['today']}
            allowClear
            onChangeText={(next) => setField('date', next)}
            onPick={(date) => setField('date', formatDotDate(date))}
            onClear={() => setField('date', '')}
          />
        </div>
      </div>
    </div>
  );
}

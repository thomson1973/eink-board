import { Check, ChevronDown, ChevronRight, Layers, Pin } from 'lucide-react';
import { useState } from 'react';
import type {
  AssetRecord,
  BarcodeType,
  CardRecord,
  DeviceSpec,
  ImageCropPosition,
  ImageDitherStyle,
  TemplateMeta,
} from '../../../shared/types';
import {
  AssetPickerPanel,
  inputCls,
  TEMPLATE_EDITOR_MAP,
  type AssetDitherSettings,
} from './editors';

export interface CardEditorProps {
  card: CardRecord;
  cards: CardRecord[];
  template: TemplateMeta;
  assets: AssetRecord[];
  saving: boolean;
  defaultBarcode?: { type: BarcodeType; value: string };
  previewDevice?: DeviceSpec;
  onChangeCard: (patch: Partial<CardRecord>) => void;
  onUploadImage: (file: File) => Promise<void>;
  onUploadAsset?: (file: File) => Promise<AssetRecord | null>;
  onDeleteAsset: (asset: AssetRecord) => Promise<void>;
}

export function CardEditor({
  card,
  cards,
  template,
  assets,
  saving,
  defaultBarcode,
  previewDevice,
  onChangeCard,
  onUploadImage,
  onUploadAsset,
  onDeleteAsset,
}: CardEditorProps) {
  const [notesOpen, setNotesOpen] = useState(Boolean(card.notesMarkdown));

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

  const ditherSettings: AssetDitherSettings = {
    imageStyle: data.imageStyle as ImageDitherStyle | undefined,
    cropPosition: data.cropPosition as ImageCropPosition | undefined,
    contrast: data.contrast !== undefined ? Number(data.contrast) : undefined,
    dotScale: data.dotScale !== undefined ? Number(data.dotScale) : undefined,
    whiteClipEnabled: data.whiteClipEnabled as boolean | undefined,
    whiteClip: data.whiteClip !== undefined ? Number(data.whiteClip) : undefined,
  };

  const ActiveTemplateEditor = TEMPLATE_EDITOR_MAP[card.templateId];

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
            <AssetPickerPanel
              selectedAssetId={card.assetId}
              assets={assets}
              cards={cards}
              currentCardId={card.id}
              dither={ditherSettings}
              ditherVariant={card.templateId === 'gallery-poster' ? 'dot-scale' : 'white-clip'}
              onChangeDither={(patch) => setFields(patch)}
              onSelectAsset={(assetId) => onChangeCard({ assetId })}
              onUploadImage={onUploadImage}
              onDeleteAsset={onDeleteAsset}
            />
          )}

          {/* 各模板專屬表單 */}
          {ActiveTemplateEditor && (
            <ActiveTemplateEditor
              data={data}
              setField={setField}
              setFields={setFields}
              defaultBarcode={defaultBarcode}
              previewDevice={previewDevice}
              assets={assets}
              cards={cards}
              currentCardId={card.id}
              onUploadAsset={onUploadAsset}
              onDeleteAsset={onDeleteAsset}
            />
          )}

          {/* 完整長文筆記（持久化保存，但不印上電子紙） */}
          <div className="rounded-md border border-[#DFD9CE] bg-white">
            <button
              type="button"
              onClick={() => setNotesOpen((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-[#141414]"
            >
              <span className="flex items-center gap-1.5">
                {notesOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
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
    </section>
  );
}

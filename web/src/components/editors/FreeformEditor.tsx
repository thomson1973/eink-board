import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Calendar,
  ChevronDown,
  ChevronRight,
  Copy,
  ListChecks,
  Minus,
  MoveVertical,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
} from 'lucide-react';
import { useState } from 'react';
import { pad2, parseReceiptDateTime } from '../../../../shared/date-format';
import {
  createDefaultFreeformPage,
  createFreeformBlock,
  formatFreeformDateTime,
  FREEFORM_STARTER_PRESETS,
  generateFreeformBlockId,
  isKnownFreeformBlock,
  type FreeformStarterPreset,
} from '../../../../shared/freeform';
import type {
  FreeformAlign,
  FreeformBarConfig,
  FreeformBlock,
  FreeformDateTimeBlock,
  FreeformDateTimeDisplay,
  FreeformDividerBlock,
  FreeformDividerStyle,
  FreeformDividerWidth,
  FreeformFrame,
  FreeformKnownBlockType,
  FreeformListBlock,
  FreeformListFont,
  FreeformListItem,
  FreeformListSize,
  FreeformListStyle,
  FreeformMargin,
  FreeformPageConfig,
  FreeformSpacerBlock,
  FreeformSpacerMode,
  FreeformTextBlock,
  FreeformTextFont,
  FreeformTextSize,
  FreeformTextTone,
  FreeformTextWeight,
  FreeformVerticalAlign,
} from '../../../../shared/types';
import { DateFieldControl } from '../DateTimePicker';
import { SortableItem, useSortableList } from '../SortableList';
import { inputBaseCls, inputCls, labelCls, type TemplateEditorProps } from './editor-styles';

const FRAME_OPTIONS: Array<{ id: FreeformFrame; label: string }> = [
  { id: 'none', label: '無框' },
  { id: 'thin', label: '細單框' },
  { id: 'double', label: '雙細框' },
  { id: 'corners', label: '四角飾角' },
  { id: 'notched', label: '內凹細框' },
];

const MARGIN_OPTIONS: Array<{ id: FreeformMargin; label: string }> = [
  { id: 'compact', label: '緊湊' },
  { id: 'normal', label: '標準' },
  { id: 'generous', label: '寬裕' },
];

const VALIGN_OPTIONS: Array<{ id: FreeformVerticalAlign; label: string }> = [
  { id: 'top', label: '靠上' },
  { id: 'middle', label: '垂直置中' },
  { id: 'bottom', label: '靠下' },
];

const TEXT_FONT_OPTIONS: Array<{ id: FreeformTextFont; label: string; title?: string }> = [
  { id: 'serif', label: '明體', title: 'Noto Serif CJK TC' },
  { id: 'sans', label: '黑體', title: 'Noto Sans CJK TC' },
  { id: 'mono', label: '等寬', title: 'IBM Plex Mono' },
  {
    id: 'latin-serif',
    label: '西文襯線',
    title: 'EB Garamond（搭配斜體即為食譜／海報英文副標字體）',
  },
];

const TEXT_STYLE_OPTIONS: Array<{
  id: FreeformTextWeight | 'italic';
  label: string;
}> = [
  { id: 'regular', label: '標準' },
  { id: 'medium', label: '中等' },
  { id: 'bold', label: '粗體' },
  { id: 'italic', label: '斜體' },
];

const TEXT_SIZE_OPTIONS: Array<{ id: FreeformTextSize; label: string }> = [
  { id: 'xs', label: 'XS' },
  { id: 'sm', label: 'SM' },
  { id: 'md', label: 'MD' },
  { id: 'lg', label: 'LG' },
  { id: 'xl', label: 'XL' },
  { id: '2xl', label: '2XL' },
];

const TEXT_TONE_OPTIONS: Array<{ id: FreeformTextTone; label: string }> = [
  { id: 'black', label: '純黑' },
  { id: 'strong', label: '深墨' },
  { id: 'secondary', label: '次要灰' },
  { id: 'muted', label: '淡墨灰' },
];

const DIVIDER_STYLE_OPTIONS: Array<{ id: FreeformDividerStyle; label: string }> = [
  { id: 'solid', label: '實線' },
  { id: 'dashed', label: '虛線' },
  { id: 'double', label: '雙線' },
  { id: 'ornament', label: '菱形裝飾' },
];

const DIVIDER_WIDTH_OPTIONS: Array<{ id: FreeformDividerWidth; label: string }> = [
  { id: 30, label: '30%' },
  { id: 60, label: '60%' },
  { id: 100, label: '100%' },
];

const LIST_STYLE_OPTIONS: Array<{ id: FreeformListStyle; label: string }> = [
  { id: 'bullet', label: '圓點' },
  { id: 'number', label: '編號' },
  { id: 'checkbox', label: '勾選框' },
];

const LIST_FONT_OPTIONS: Array<{ id: FreeformListFont; label: string }> = [
  { id: 'serif', label: '明體' },
  { id: 'sans', label: '黑體' },
  { id: 'mono', label: '等寬' },
];

const LIST_SIZE_OPTIONS: Array<{ id: FreeformListSize; label: string }> = [
  { id: 'sm', label: '小' },
  { id: 'md', label: '中' },
  { id: 'lg', label: '大' },
];

const DATETIME_DISPLAY_OPTIONS: Array<{ id: FreeformDateTimeDisplay; label: string }> = [
  { id: 'calendar-hero', label: '日曆大字' },
  { id: 'inline-date', label: '單行日期' },
  { id: 'date-weekday', label: '日期＋星期' },
  { id: 'datetime', label: '日期時間' },
];

const ADD_BLOCK_MENU: Array<{
  type: FreeformKnownBlockType;
  label: string;
  Icon: typeof Type;
}> = [
  { type: 'text', label: '文字', Icon: Type },
  { type: 'divider', label: '分隔線', Icon: Minus },
  { type: 'spacer', label: '留白', Icon: MoveVertical },
  { type: 'list', label: '清單', Icon: ListChecks },
  { type: 'datetime', label: '日期時間', Icon: Calendar },
];

function normalizePage(raw: unknown): FreeformPageConfig {
  const defaults = createDefaultFreeformPage();
  if (!raw || typeof raw !== 'object') return defaults;
  const p = raw as Partial<FreeformPageConfig>;
  return {
    frame: p.frame ?? defaults.frame,
    margin: p.margin ?? defaults.margin,
    verticalAlign: p.verticalAlign ?? defaults.verticalAlign,
    header: { ...defaults.header, ...(p.header ?? {}) },
    footer: { ...defaults.footer, ...(p.footer ?? {}) },
  };
}

function getBlockMeta(blk: FreeformBlock): {
  badge: string;
  summary: string;
  Icon: typeof Type;
} {
  switch (blk.type) {
    case 'text': {
      const tb = blk as FreeformTextBlock;
      const firstLine = tb.content.trim().split(/\r?\n/)[0] ?? '';
      return {
        badge: '文字',
        summary: firstLine ? firstLine.slice(0, 32) : '（空白文字）',
        Icon: Type,
      };
    }
    case 'divider': {
      const db = blk as FreeformDividerBlock;
      const styleLabel =
        DIVIDER_STYLE_OPTIONS.find((o) => o.id === db.style)?.label ?? db.style;
      return {
        badge: '分隔線',
        summary: `${styleLabel} · ${db.widthPct}%`,
        Icon: Minus,
      };
    }
    case 'spacer': {
      const sb = blk as FreeformSpacerBlock;
      return {
        badge: '留白',
        summary: sb.mode === 'flex' ? '彈性推開 (1fr)' : `固定 ${sb.heightPt} pt`,
        Icon: MoveVertical,
      };
    }
    case 'list': {
      const lb = blk as FreeformListBlock;
      const styleLabel =
        LIST_STYLE_OPTIONS.find((o) => o.id === lb.style)?.label ?? lb.style;
      const count = (lb.items ?? []).filter((it) => it.text.trim()).length;
      return {
        badge: '清單',
        summary: `${styleLabel} · ${count} 項`,
        Icon: ListChecks,
      };
    }
    case 'datetime': {
      const dt = blk as FreeformDateTimeBlock;
      const resolved = formatFreeformDateTime(dt.isoDate, dt.display);
      return {
        badge: '日期時間',
        summary: resolved.inlineText || '（未設定日期）',
        Icon: Calendar,
      };
    }
    default:
      return {
        badge: '未知積木',
        summary: `保留自較新版本（${blk.type}）`,
        Icon: AlertTriangle,
      };
  }
}

function AlignButtonGroup({
  value,
  onChange,
}: {
  value: FreeformAlign;
  onChange: (next: FreeformAlign) => void;
}) {
  const options: Array<{ id: FreeformAlign; label: string; Icon: typeof AlignLeft }> = [
    { id: 'left', label: '靠左', Icon: AlignLeft },
    { id: 'center', label: '置中', Icon: AlignCenter },
    { id: 'right', label: '靠右', Icon: AlignRight },
  ];

  return (
    <div className="grid grid-cols-3 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
      {options.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          title={label}
          className={`flex cursor-pointer items-center justify-center gap-1 rounded py-1 font-medium transition ${
            value === id
              ? 'bg-[#141414] text-white'
              : 'text-[#5E5952] hover:text-[#141414]'
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
          <span className="text-[11px]">{label}</span>
        </button>
      ))}
    </div>
  );
}

function FreeformListItemsEditor({
  block,
  onChangeItems,
}: {
  block: FreeformListBlock;
  onChangeItems: (nextItems: FreeformListItem[]) => void;
}) {
  const items = block.items ?? [];
  const itemSort = useSortableList(`freeform-list-${block.id}`, items, onChangeItems);

  const updateItem = (idx: number, patch: Partial<FreeformListItem>) => {
    const next = [...items];
    next[idx] = { ...next[idx], ...patch };
    onChangeItems(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className={labelCls + ' mb-0'}>清單項目（{items.length} 項）</span>
        <button
          type="button"
          onClick={() => onChangeItems([...items, { text: '', checked: false }])}
          className="flex cursor-pointer items-center gap-1 rounded border border-[#DFD9CE] px-2 py-0.5 text-[11px] hover:border-[#141414]"
        >
          <Plus className="h-3 w-3" />
          <span>新增項目</span>
        </button>
      </div>

      <div className="space-y-1.5">
        {items.map((item, idx) => (
          <SortableItem key={idx} controller={itemSort} index={idx}>
            {(dragHandle) => (
              <div className="flex items-center gap-1.5">
                {dragHandle}
                {block.style === 'checkbox' && (
                  <input
                    type="checkbox"
                    checked={Boolean(item.checked)}
                    onChange={(e) => updateItem(idx, { checked: e.target.checked })}
                    className="h-3.5 w-3.5 shrink-0 accent-[#141414]"
                    title="標記已完成"
                  />
                )}
                {block.style === 'number' && (
                  <span className="font-mono-tech w-5 shrink-0 text-right text-[10px] text-[#8A847A]">
                    {idx + 1}.
                  </span>
                )}
                <input
                  className={inputBaseCls + ' min-w-0 flex-1'}
                  placeholder="項目內容"
                  value={item.text}
                  onChange={(e) => updateItem(idx, { text: e.target.value })}
                />
                <button
                  type="button"
                  onClick={() => onChangeItems(items.filter((_, i) => i !== idx))}
                  className="cursor-pointer rounded p-1 text-[#8A847A] hover:bg-[#FDECE8] hover:text-[#B53B24]"
                  title="刪除項目"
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

// ── 07 自由版型工作台表單 ────────────────────────────────────────────────────
export function FreeformEditor({ data, setField, setFields }: TemplateEditorProps) {
  const page = normalizePage(data.page);
  const blocks: FreeformBlock[] = Array.isArray(data.blocks)
    ? (data.blocks as FreeformBlock[])
    : [];

  const [pageSettingsOpen, setPageSettingsOpen] = useState(false);
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(
    blocks[0]?.id ?? null,
  );
  const [pendingPreset, setPendingPreset] = useState<FreeformStarterPreset | null>(null);

  const blockSort = useSortableList('freeform-blocks', blocks, (next) =>
    setField('blocks', next),
  );

  const updatePage = (patch: Partial<FreeformPageConfig>) => {
    setField('page', { ...page, ...patch });
  };

  const updateBar = (which: 'header' | 'footer', patch: Partial<FreeformBarConfig>) => {
    setField('page', {
      ...page,
      [which]: { ...page[which], ...patch },
    });
  };

  const updateBlock = (blockId: string, updater: (prev: FreeformBlock) => FreeformBlock) => {
    setField(
      'blocks',
      blocks.map((blk) => (blk.id === blockId ? updater(blk) : blk)),
    );
  };

  const addBlock = (type: FreeformKnownBlockType) => {
    const created = createFreeformBlock(type);
    setField('blocks', [...blocks, created]);
    setExpandedBlockId(created.id);
  };

  const duplicateBlock = (index: number) => {
    const source = blocks[index];
    if (!source || !isKnownFreeformBlock(source)) return;
    const cloned = {
      ...structuredClone(source),
      id: generateFreeformBlockId(source.type),
    };
    const next = [...blocks];
    next.splice(index + 1, 0, cloned);
    setField('blocks', next);
    setExpandedBlockId(cloned.id);
  };

  const removeBlock = (blockId: string) => {
    const next = blocks.filter((b) => b.id !== blockId);
    setField('blocks', next);
    if (expandedBlockId === blockId) {
      setExpandedBlockId(next[0]?.id ?? null);
    }
  };

  const applyPreset = (preset: FreeformStarterPreset) => {
    const next = preset.createData();
    setFields({
      schemaVersion: next.schemaVersion,
      page: next.page,
      blocks: next.blocks,
    });
    setExpandedBlockId(next.blocks[0]?.id ?? null);
    setPendingPreset(null);
  };

  const handlePresetClick = (preset: FreeformStarterPreset) => {
    if (blocks.length === 0) {
      applyPreset(preset);
    } else {
      setPendingPreset(preset);
    }
  };

  const frameLabel = FRAME_OPTIONS.find((o) => o.id === page.frame)?.label ?? '無框';
  const marginLabel = MARGIN_OPTIONS.find((o) => o.id === page.margin)?.label ?? '標準';
  const valignLabel = VALIGN_OPTIONS.find((o) => o.id === page.verticalAlign)?.label ?? '靠上';

  return (
    <div className="space-y-4">
      {/* 快速套用起始範本 */}
      <div className="rounded-md border border-[#DFD9CE] bg-white p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#5E5952]" />
            <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[#5E5952]">
              起始範本（快速起手）
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {FREEFORM_STARTER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handlePresetClick(preset)}
                title={preset.description}
                className="cursor-pointer rounded border border-[#DFD9CE] bg-[#FAF8F4] px-2.5 py-1 text-[11px] font-medium text-[#141414] transition hover:border-[#141414] hover:bg-white"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>

        {pendingPreset && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded border border-[#D4CEC2] bg-[#F7F5F0] px-3 py-2 text-xs text-[#423E38]">
            <span>
              套用「<strong>{pendingPreset.name}</strong>」將會覆蓋目前的頁面設定與 {blocks.length} 個積木，確定要套用嗎？
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPendingPreset(null)}
                className="cursor-pointer rounded border border-[#D4CEC2] bg-white px-2 py-1 text-[11px] text-[#5E5952] hover:border-[#141414]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => applyPreset(pendingPreset)}
                className="cursor-pointer rounded bg-[#141414] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#2C2C2C]"
              >
                確認套用
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 頁面設定折疊區 */}
      <div className="rounded-md border border-[#DFD9CE] bg-white">
        <button
          type="button"
          onClick={() => setPageSettingsOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-medium text-[#141414]"
        >
          <span className="flex items-center gap-1.5">
            {pageSettingsOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#6B665E]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#6B665E]" />
            )}
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#5E5952]" />
            <span>頁面設定（框線、邊距、對齊與頁首頁尾）</span>
          </span>
          <span className="font-mono-tech text-[10px] text-[#8A847A]">
            {frameLabel} · {marginLabel} · {valignLabel}
          </span>
        </button>

        {pageSettingsOpen && (
          <div className="space-y-4 border-t border-[#EFECE4] p-4">
            {/* 框線 */}
            <div>
              <label className={labelCls}>頁面框線</label>
              <div className="grid grid-cols-5 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                {FRAME_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updatePage({ frame: opt.id })}
                    className={`cursor-pointer rounded py-1.5 text-center text-[11px] font-medium transition ${
                      page.frame === opt.id
                        ? 'bg-[#141414] text-white'
                        : 'text-[#5E5952] hover:text-[#141414]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 邊距與垂直對齊 */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>頁面邊距</label>
                <div className="grid grid-cols-3 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                  {MARGIN_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updatePage({ margin: opt.id })}
                      className={`cursor-pointer rounded py-1.5 text-center text-[11px] font-medium transition ${
                        page.margin === opt.id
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
                <label className={labelCls}>垂直對齊</label>
                <div className="grid grid-cols-3 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                  {VALIGN_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updatePage({ verticalAlign: opt.id })}
                      className={`cursor-pointer rounded py-1.5 text-center text-[11px] font-medium transition ${
                        page.verticalAlign === opt.id
                          ? 'bg-[#141414] text-white'
                          : 'text-[#5E5952] hover:text-[#141414]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 頁首／頁尾設定 */}
            {(['header', 'footer'] as const).map((slot) => {
              const bar = page[slot];
              const isHeader = slot === 'header';
              return (
                <div
                  key={slot}
                  className="space-y-2 rounded border border-[#EFECE4] bg-[#FAF8F4] p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#141414]">
                      <input
                        type="checkbox"
                        checked={bar.enabled}
                        onChange={(e) => updateBar(slot, { enabled: e.target.checked })}
                        className="accent-[#141414]"
                      />
                      <span>{isHeader ? '啟用頁首（Header）' : '啟用頁尾（Footer）'}</span>
                    </label>
                    {bar.enabled && (
                      <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#5E5952]">
                        <input
                          type="checkbox"
                          checked={bar.divider}
                          onChange={(e) => updateBar(slot, { divider: e.target.checked })}
                          className="accent-[#141414]"
                        />
                        <span>顯示分隔線</span>
                      </label>
                    )}
                  </div>

                  {bar.enabled && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        className={inputCls}
                        placeholder="左側文字"
                        value={bar.left}
                        onChange={(e) => updateBar(slot, { left: e.target.value })}
                      />
                      <input
                        className={inputCls}
                        placeholder="中央文字"
                        value={bar.center}
                        onChange={(e) => updateBar(slot, { center: e.target.value })}
                      />
                      <input
                        className={inputCls}
                        placeholder="右側文字"
                        value={bar.right}
                        onChange={(e) => updateBar(slot, { right: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 積木清單區 */}
      <div className="space-y-2.5 rounded-md border border-[#DFD9CE] bg-white p-4">
        <div className="flex items-center justify-between">
          <span className={labelCls + ' mb-0'}>積木清單（{blocks.length} 個積木）</span>
          <span className="text-[10px] text-[#8A847A]">拖曳握把或按 ↑ / ↓ 調整順序</span>
        </div>

        {blocks.length === 0 ? (
          <div className="rounded border border-dashed border-[#D4CEC2] bg-[#FAF8F4] px-4 py-6 text-center text-xs text-[#6B665E]">
            畫布目前是空白的。請從下方「＋ 新增積木」開始組裝，或點選上方起始範本快速起手。
          </div>
        ) : (
          <div className="space-y-2">
            {blocks.map((blk, idx) => {
              const isExpanded = expandedBlockId === blk.id;
              const { badge, summary, Icon } = getBlockMeta(blk);
              const known = isKnownFreeformBlock(blk);

              return (
                <SortableItem key={blk.id} controller={blockSort} index={idx}>
                  {(dragHandle) => (
                    <div
                      className={`rounded border transition ${
                        isExpanded
                          ? 'border-[#141414] bg-white shadow-xs'
                          : 'border-[#E5DFD3] bg-[#FAF8F4] hover:border-[#BDB6A8]'
                      }`}
                    >
                      {/* 積木摘要列 */}
                      <div className="flex items-center gap-1.5 px-2 py-2">
                        {dragHandle}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBlockId(isExpanded ? null : blk.id)
                          }
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#6B665E]" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8A847A]" />
                          )}
                          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[#EFECE4] px-1.5 py-0.5 font-mono-tech text-[10px] font-medium text-[#141414]">
                            <Icon className="h-3 w-3" />
                            <span>{badge}</span>
                          </span>
                          <span className="min-w-0 flex-1 truncate text-xs text-[#423E38]">
                            {summary}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5">
                          {known && (
                            <button
                              type="button"
                              onClick={() => duplicateBlock(idx)}
                              className="cursor-pointer rounded p-1 text-[#8A847A] hover:bg-[#EFECE4] hover:text-[#141414]"
                              title="複製積木"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeBlock(blk.id)}
                            className="cursor-pointer rounded p-1 text-[#8A847A] hover:bg-[#FDECE8] hover:text-[#B53B24]"
                            title="刪除積木"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* 展開後的單一積木編輯表單 */}
                      {isExpanded && (
                        <div className="space-y-3 border-t border-[#EFECE4] bg-white p-3.5">
                          {blk.type === 'text' && (() => {
                            const tb = blk as FreeformTextBlock;
                            return (
                              <>
                                <div>
                                  <label className={labelCls}>文字內容（支援換行）</label>
                                  <textarea
                                    rows={3}
                                    className={inputCls + ' resize-y leading-relaxed'}
                                    placeholder="輸入標題、語錄或內文..."
                                    value={tb.content}
                                    onChange={(e) =>
                                      updateBlock(tb.id, () => ({
                                        ...tb,
                                        content: e.target.value,
                                      }))
                                    }
                                  />
                                </div>

                                <div className="grid gap-3 sm:grid-cols-2">
                                  <div>
                                    <label className={labelCls}>字體家族</label>
                                    <div className="grid grid-cols-4 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                      {TEXT_FONT_OPTIONS.map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          title={opt.title}
                                          onClick={() =>
                                            updateBlock(tb.id, () => ({
                                              ...tb,
                                              font: opt.id,
                                              italic: opt.id === 'latin-serif' ? Boolean(tb.italic) : false,
                                            }))
                                          }
                                          className={`cursor-pointer rounded py-1 text-center text-[11px] font-medium transition ${
                                            tb.font === opt.id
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
                                    <label className={labelCls}>字重／字樣</label>
                                    <div className="grid grid-cols-4 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                      {TEXT_STYLE_OPTIONS.map((opt) => {
                                        const isItalicOpt = opt.id === 'italic';
                                        const italicAvailable = tb.font === 'latin-serif';
                                        const disabled = isItalicOpt && !italicAvailable;
                                        const activeStyle =
                                          italicAvailable && tb.italic ? 'italic' : tb.weight;
                                        const isActive = activeStyle === opt.id;
                                        return (
                                          <button
                                            key={opt.id}
                                            type="button"
                                            disabled={disabled}
                                            title={
                                              isItalicOpt
                                                ? italicAvailable
                                                  ? 'EB Garamond Italic（英文副標斜體）'
                                                  : '斜體僅適用於「西文襯線（EB Garamond）」'
                                                : undefined
                                            }
                                            onClick={() =>
                                              updateBlock(tb.id, () =>
                                                isItalicOpt
                                                  ? { ...tb, weight: 'regular', italic: true }
                                                  : {
                                                      ...tb,
                                                      weight: opt.id as FreeformTextWeight,
                                                      italic: false,
                                                    },
                                              )
                                            }
                                            className={`rounded py-1 text-center text-[11px] font-medium transition ${
                                              isActive
                                                ? 'bg-[#141414] text-white'
                                                : disabled
                                                  ? 'cursor-not-allowed text-[#B5AFA4] opacity-50'
                                                  : 'cursor-pointer text-[#5E5952] hover:text-[#141414]'
                                            }`}
                                          >
                                            {opt.label}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>

                                <div>
                                  <label className={labelCls}>字級階層（下限 6.2pt）</label>
                                  <div className="grid grid-cols-6 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                    {TEXT_SIZE_OPTIONS.map((opt) => (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() =>
                                          updateBlock(tb.id, () => ({ ...tb, size: opt.id }))
                                        }
                                        className={`cursor-pointer rounded py-1 text-center font-mono-tech text-[11px] font-medium transition ${
                                          tb.size === opt.id
                                            ? 'bg-[#141414] text-white'
                                            : 'text-[#5E5952] hover:text-[#141414]'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                <div className="grid gap-3 sm:grid-cols-2">
                                  <div>
                                    <label className={labelCls}>墨色灰階（最淡 L120）</label>
                                    <div className="grid grid-cols-4 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                      {TEXT_TONE_OPTIONS.map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() =>
                                            updateBlock(tb.id, () => ({ ...tb, tone: opt.id }))
                                          }
                                          className={`cursor-pointer rounded py-1 text-center text-[11px] font-medium transition ${
                                            tb.tone === opt.id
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
                                    <label className={labelCls}>水平對齊</label>
                                    <AlignButtonGroup
                                      value={tb.align}
                                      onChange={(align) =>
                                        updateBlock(tb.id, () => ({ ...tb, align }))
                                      }
                                    />
                                  </div>
                                </div>
                              </>
                            );
                          })()}

                          {blk.type === 'divider' && (() => {
                            const db = blk as FreeformDividerBlock;
                            return (
                              <div className="space-y-3">
                                <div>
                                  <label className={labelCls}>分隔線樣式</label>
                                  <div className="grid grid-cols-4 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                    {DIVIDER_STYLE_OPTIONS.map((opt) => (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() =>
                                          updateBlock(db.id, () => ({ ...db, style: opt.id }))
                                        }
                                        className={`cursor-pointer rounded py-1 text-center text-[11px] font-medium transition ${
                                          db.style === opt.id
                                            ? 'bg-[#141414] text-white'
                                            : 'text-[#5E5952] hover:text-[#141414]'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                <div className="grid gap-3 sm:grid-cols-2">
                                  <div>
                                    <label className={labelCls}>線條寬度</label>
                                    <div className="grid grid-cols-3 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                      {DIVIDER_WIDTH_OPTIONS.map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() =>
                                            updateBlock(db.id, () => ({
                                              ...db,
                                              widthPct: opt.id,
                                            }))
                                          }
                                          className={`cursor-pointer rounded py-1 text-center font-mono-tech text-[11px] font-medium transition ${
                                            db.widthPct === opt.id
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
                                    <label className={labelCls}>水平對齊</label>
                                    <AlignButtonGroup
                                      value={db.align}
                                      onChange={(align) =>
                                        updateBlock(db.id, () => ({ ...db, align }))
                                      }
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          })()}

                          {blk.type === 'spacer' && (() => {
                            const sb = blk as FreeformSpacerBlock;
                            return (
                              <div className="space-y-3">
                                <div>
                                  <label className={labelCls}>留白模式</label>
                                  <div className="grid grid-cols-2 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                    {(
                                      [
                                        { id: 'fixed', label: '固定高度（pt）' },
                                        { id: 'flex', label: '彈性推開（1fr）' },
                                      ] as Array<{ id: FreeformSpacerMode; label: string }>
                                    ).map((opt) => (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() =>
                                          updateBlock(sb.id, () => ({ ...sb, mode: opt.id }))
                                        }
                                        className={`cursor-pointer rounded py-1 text-center text-[11px] font-medium transition ${
                                          sb.mode === opt.id
                                            ? 'bg-[#141414] text-white'
                                            : 'text-[#5E5952] hover:text-[#141414]'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                {sb.mode === 'fixed' ? (
                                  <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                      <label className={labelCls + ' mb-0'}>
                                        留白高度（{sb.heightPt} pt）
                                      </label>
                                      <div className="flex items-center gap-1">
                                        {[8, 16, 24, 40].map((presetPt) => (
                                          <button
                                            key={presetPt}
                                            type="button"
                                            onClick={() =>
                                              updateBlock(sb.id, () => ({
                                                ...sb,
                                                heightPt: presetPt,
                                              }))
                                            }
                                            className={`cursor-pointer rounded border px-1.5 py-0.5 font-mono-tech text-[10px] ${
                                              sb.heightPt === presetPt
                                                ? 'border-[#141414] bg-[#141414] text-white'
                                                : 'border-[#DFD9CE] bg-[#FAF8F4] text-[#5E5952] hover:border-[#141414]'
                                            }`}
                                          >
                                            {presetPt}pt
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                    <input
                                      type="range"
                                      min={4}
                                      max={120}
                                      step={2}
                                      value={sb.heightPt}
                                      onChange={(e) =>
                                        updateBlock(sb.id, () => ({
                                          ...sb,
                                          heightPt: Number(e.target.value),
                                        }))
                                      }
                                      className="w-full accent-[#141414]"
                                    />
                                  </div>
                                ) : (
                                  <p className="text-[11px] text-[#6B665E]">
                                    彈性留白會自動吸收剩餘垂直空間，適合將底部備忘或落款推至頁面下方。
                                  </p>
                                )}
                              </div>
                            );
                          })()}

                          {blk.type === 'list' && (() => {
                            const lb = blk as FreeformListBlock;
                            return (
                              <div className="space-y-3">
                                <div className="grid gap-3 sm:grid-cols-2">
                                  <div>
                                    <label className={labelCls}>清單樣式</label>
                                    <div className="grid grid-cols-3 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                      {LIST_STYLE_OPTIONS.map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() =>
                                            updateBlock(lb.id, () => ({ ...lb, style: opt.id }))
                                          }
                                          className={`cursor-pointer rounded py-1 text-center text-[11px] font-medium transition ${
                                            lb.style === opt.id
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
                                    <label className={labelCls}>字體家族</label>
                                    <div className="grid grid-cols-3 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                      {LIST_FONT_OPTIONS.map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() =>
                                            updateBlock(lb.id, () => ({ ...lb, font: opt.id }))
                                          }
                                          className={`cursor-pointer rounded py-1 text-center text-[11px] font-medium transition ${
                                            lb.font === opt.id
                                              ? 'bg-[#141414] text-white'
                                              : 'text-[#5E5952] hover:text-[#141414]'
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
                                    <label className={labelCls}>字級</label>
                                    <div className="grid grid-cols-3 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                      {LIST_SIZE_OPTIONS.map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() =>
                                            updateBlock(lb.id, () => ({ ...lb, size: opt.id }))
                                          }
                                          className={`cursor-pointer rounded py-1 text-center text-[11px] font-medium transition ${
                                            lb.size === opt.id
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
                                    <label className={labelCls}>水平對齊</label>
                                    <AlignButtonGroup
                                      value={lb.align}
                                      onChange={(align) =>
                                        updateBlock(lb.id, () => ({ ...lb, align }))
                                      }
                                    />
                                  </div>
                                </div>

                                <FreeformListItemsEditor
                                  block={lb}
                                  onChangeItems={(items) =>
                                    updateBlock(lb.id, () => ({ ...lb, items }))
                                  }
                                />
                              </div>
                            );
                          })()}

                          {blk.type === 'datetime' && (() => {
                            const dt = blk as FreeformDateTimeBlock;
                            const parsed = parseReceiptDateTime(dt.isoDate);
                            const isDateTimeMode = dt.display === 'datetime';
                            return (
                              <div className="space-y-3">
                                <DateFieldControl
                                  label="日期／時間"
                                  value={dt.isoDate}
                                  placeholder={isDateTimeMode ? '2026-12-24 09:30' : '2026-12-24'}
                                  mode={isDateTimeMode ? 'datetime' : 'date'}
                                  parsedDate={parsed.date}
                                  parsedTime={parsed.time}
                                  quickPresets={
                                    isDateTimeMode ? ['now', 'today'] : ['today', 'tomorrow']
                                  }
                                  allowClear
                                  onChangeText={(nextText) =>
                                    updateBlock(dt.id, () => ({ ...dt, isoDate: nextText }))
                                  }
                                  onPick={(date, time) => {
                                    const dateStr = `${date.year}-${pad2(date.month)}-${pad2(date.day)}`;
                                    const nextIso = time
                                      ? `${dateStr} ${pad2(time.hour)}:${pad2(time.minute)}`
                                      : dateStr;
                                    updateBlock(dt.id, () => ({ ...dt, isoDate: nextIso }));
                                  }}
                                  onClear={() =>
                                    updateBlock(dt.id, () => ({ ...dt, isoDate: '' }))
                                  }
                                />

                                <div className="grid gap-3 sm:grid-cols-2">
                                  <div>
                                    <label className={labelCls}>顯示樣式</label>
                                    <div className="grid grid-cols-2 gap-1 rounded border border-[#DFD9CE] bg-[#F7F5F0] p-0.5 text-xs">
                                      {DATETIME_DISPLAY_OPTIONS.map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() =>
                                            updateBlock(dt.id, () => ({
                                              ...dt,
                                              display: opt.id,
                                            }))
                                          }
                                          className={`cursor-pointer rounded py-1 text-center text-[11px] font-medium transition ${
                                            dt.display === opt.id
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
                                    <label className={labelCls}>水平對齊</label>
                                    <AlignButtonGroup
                                      value={dt.align}
                                      onChange={(align) =>
                                        updateBlock(dt.id, () => ({ ...dt, align }))
                                      }
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          })()}

                          {!known && (
                            <div className="rounded border border-dashed border-[#D4CEC2] bg-[#FAF8F4] p-3 text-xs leading-relaxed text-[#5E5952]">
                              此積木類型（<code className="font-mono-tech">{blk.type}</code>）可能來自較新版本的 eink-board。為保護資料不遺失，編輯器已保留其原始資料；你仍可調整其順序或移除。
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </SortableItem>
              );
            })}
          </div>
        )}

        {/* 底部「＋ 新增積木」選單 */}
        <div className="border-t border-[#EFECE4] pt-3">
          <div className={labelCls}>＋ 新增積木</div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            {ADD_BLOCK_MENU.map(({ type, label, Icon }) => (
              <button
                key={type}
                type="button"
                onClick={() => addBlock(type)}
                className="flex cursor-pointer items-center justify-center gap-1.5 rounded border border-[#DFD9CE] bg-[#FAF8F4] px-2.5 py-2 text-xs font-medium text-[#141414] transition hover:border-[#141414] hover:bg-white"
              >
                <Plus className="h-3 w-3 text-[#6B665E]" />
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

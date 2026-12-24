import { Plus, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  formatReceiptDateTime,
  parseReceiptDateTime,
  syncReceiptOrderNo,
} from '../../../../shared/date-format';
import { DateFieldControl } from '../DateTimePicker';
import { SortableItem, useSortableList } from '../SortableList';
import { inputBaseCls, inputCls, labelCls, type TemplateEditorProps } from './editor-styles';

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

export function MarketReceiptEditor({ data, setField, setFields }: TemplateEditorProps) {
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

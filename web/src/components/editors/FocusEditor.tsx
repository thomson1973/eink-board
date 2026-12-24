import { Plus, Trash2 } from 'lucide-react';
import { formatFocusCardDate, parseFocusCardDate } from '../../../../shared/date-format';
import { FocusDateQuickBar } from '../DateTimePicker';
import { SortableItem, useSortableList } from '../SortableList';
import { inputBaseCls, inputCls, labelCls, type TemplateEditorProps } from './editor-styles';

// ── 02 書桌專注工作卡表單 ────────────────────────────────────────────────────
export function FocusEditor({ data, setField, setFields }: TemplateEditorProps) {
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

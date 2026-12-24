import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  X,
} from 'lucide-react';
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  addDays,
  buildMonthGrid,
  type CalendarDate,
  type ClockTime,
  formatDotDate,
  formatReceiptDateTime,
  getNowDateTime,
  getTodayCalendarDate,
  isSameCalendarDate,
  MONTHS_EN,
  pad2,
  WEEKDAYS_ZH_SHORT,
} from '../../../shared/date-format';

const TIME_PRESETS: Array<{ label: string; time: ClockTime }> = [
  { label: '10:00', time: { hour: 10, minute: 0 } },
  { label: '12:00', time: { hour: 12, minute: 0 } },
  { label: '18:00', time: { hour: 18, minute: 0 } },
  { label: '20:00', time: { hour: 20, minute: 0 } },
];

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

interface DateTimePopoverProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  mode: 'date' | 'datetime';
  selectedDate: CalendarDate | null;
  selectedTime?: ClockTime | null;
  allowClear?: boolean;
  onSelect: (date: CalendarDate, time: ClockTime | null) => void;
  onClear?: () => void;
  onClose: () => void;
}

export function DateTimePopover({
  open,
  anchorRef,
  mode,
  selectedDate,
  selectedTime = null,
  allowClear = false,
  onSelect,
  onClear,
  onClose,
}: DateTimePopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const today = getTodayCalendarDate();
  const initialDate = selectedDate ?? today;

  const [viewYear, setViewYear] = useState(initialDate.year);
  const [viewMonth, setViewMonth] = useState(initialDate.month);
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  });

  // 每次開啟時對齊目前選取日期所在月份，關閉時重設定位狀態
  useEffect(() => {
    if (!open) {
      setPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const base = selectedDate ?? getTodayCalendarDate();
    setViewYear(base.year);
    setViewMonth(base.month);
  }, [open, selectedDate?.year, selectedDate?.month]);

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    const pop = popoverRef.current;
    if (!anchor || !pop) return;

    const rect = anchor.getBoundingClientRect();
    const popW = pop.offsetWidth || 276;
    const popH = pop.offsetHeight || (mode === 'datetime' ? 380 : 285);
    const margin = 8;

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const showAbove = spaceBelow < popH + margin && spaceAbove > spaceBelow;

    let top = showAbove ? rect.top - popH - 6 : rect.bottom + 6;
    top = Math.max(margin, Math.min(top, window.innerHeight - popH - margin));

    // 預設向右緣對齊（讓欄位右側按鈕展開時不易溢出）
    let left = rect.right - popW;
    if (left < margin) {
      left = rect.left;
    }
    left = Math.max(margin, Math.min(left, window.innerWidth - popW - margin));

    setPos({ top, left, ready: true });
  }, [anchorRef, mode]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onResizeOrScroll = () => updatePosition();
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, updatePosition, selectedTime !== null]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, anchorRef, onClose]);

  const cells = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  if (!open) return null;

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth - 1 + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth() + 1);
  };

  const shiftYear = (delta: number) => {
    setViewYear((y) => Math.max(1900, Math.min(2199, y + delta)));
  };

  const pickDate = (date: CalendarDate, closeIfDateMode = true) => {
    setViewYear(date.year);
    setViewMonth(date.month);
    onSelect(date, mode === 'datetime' ? selectedTime : null);
    if (mode === 'date' && closeIfDateMode) {
      onClose();
    }
  };

  const pickNow = () => {
    const now = getNowDateTime();
    setViewYear(now.date.year);
    setViewMonth(now.date.month);
    onSelect(now.date, mode === 'datetime' ? now.time : null);
    if (mode === 'date') {
      onClose();
    }
  };

  const handleToggleTime = (enabled: boolean) => {
    const baseDate = selectedDate ?? getTodayCalendarDate();
    if (enabled) {
      const now = getNowDateTime();
      onSelect(baseDate, selectedTime ?? now.time);
    } else {
      onSelect(baseDate, null);
    }
  };

  const handleTimeChange = (nextTime: ClockTime) => {
    const baseDate = selectedDate ?? getTodayCalendarDate();
    onSelect(baseDate, nextTime);
  };

  const previewText = selectedDate
    ? mode === 'datetime'
      ? formatReceiptDateTime(selectedDate, selectedTime)
      : formatDotDate(selectedDate)
    : '尚未選擇日期';

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={mode === 'datetime' ? '選擇日期與時間' : '選擇日期'}
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
      className="z-50 w-[276px] rounded-md border border-[#CFC8BB] bg-[#FAF8F4] p-3 text-[#141414] shadow-xl"
    >
      {/* 快捷列 */}
      <div className="mb-2.5 flex flex-wrap items-center gap-1 border-b border-[#E5DFD3] pb-2">
        {mode === 'datetime' ? (
          <>
            <button
              type="button"
              onClick={pickNow}
              className="cursor-pointer rounded border border-[#141414] bg-[#141414] px-2 py-0.5 text-[11px] font-medium text-white transition hover:bg-[#2E2D2A]"
            >
              現在
            </button>
            <button
              type="button"
              onClick={() => pickDate(getTodayCalendarDate(), false)}
              className={`cursor-pointer rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                isSameCalendarDate(selectedDate, today)
                  ? 'border-[#141414] bg-[#EFECE4] text-[#141414]'
                  : 'border-[#DFD9CE] bg-white text-[#5E5952] hover:border-[#141414] hover:text-[#141414]'
              }`}
            >
              今天
            </button>
            <button
              type="button"
              onClick={() => pickDate(addDays(getTodayCalendarDate(), 1), false)}
              className={`cursor-pointer rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                isSameCalendarDate(selectedDate, addDays(today, 1))
                  ? 'border-[#141414] bg-[#EFECE4] text-[#141414]'
                  : 'border-[#DFD9CE] bg-white text-[#5E5952] hover:border-[#141414] hover:text-[#141414]'
              }`}
            >
              明天
            </button>
          </>
        ) : (
          <>
            {[
              { label: '昨天', offset: -1 },
              { label: '今天', offset: 0 },
              { label: '明天', offset: 1 },
            ].map((item) => {
              const target = addDays(today, item.offset);
              const active = isSameCalendarDate(selectedDate, target);
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => pickDate(target)}
                  className={`cursor-pointer rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                    active
                      ? 'border-[#141414] bg-[#141414] text-white'
                      : 'border-[#DFD9CE] bg-white text-[#5E5952] hover:border-[#141414] hover:text-[#141414]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </>
        )}

        {allowClear && onClear && (
          <button
            type="button"
            onClick={() => {
              onClear();
              onClose();
            }}
            className="ml-auto flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-[#8A847A] transition hover:bg-[#FDECE8] hover:text-[#B53B24]"
          >
            <X className="h-3 w-3" />
            <span>清除</span>
          </button>
        )}
      </div>

      {/* 月份與年份導覽 */}
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => shiftYear(-1)}
            title="上一年"
            aria-label="上一年"
            className="cursor-pointer rounded p-1 text-[#6B665E] transition hover:bg-[#EFECE4] hover:text-[#141414]"
          >
            <ChevronsLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            title="上個月"
            aria-label="上個月"
            className="cursor-pointer rounded p-1 text-[#6B665E] transition hover:bg-[#EFECE4] hover:text-[#141414]"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="text-center leading-tight">
          <div className="font-editorial text-xs font-bold text-[#141414]">
            {viewYear} 年 {viewMonth} 月
          </div>
          <div className="font-mono-tech text-[9px] tracking-wider text-[#8A847A]">
            {MONTHS_EN[viewMonth - 1]} {viewYear}
          </div>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            title="下個月"
            aria-label="下個月"
            className="cursor-pointer rounded p-1 text-[#6B665E] transition hover:bg-[#EFECE4] hover:text-[#141414]"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => shiftYear(1)}
            title="下一年"
            aria-label="下一年"
            className="cursor-pointer rounded p-1 text-[#6B665E] transition hover:bg-[#EFECE4] hover:text-[#141414]"
          >
            <ChevronsRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 星期標頭 */}
      <div className="mb-1 grid grid-cols-7 text-center">
        {WEEKDAYS_ZH_SHORT.map((wd, i) => (
          <div
            key={wd}
            className={`py-0.5 text-[10px] font-medium ${
              i === 0 || i === 6 ? 'text-[#8A847A]' : 'text-[#6B665E]'
            }`}
          >
            {wd}
          </div>
        ))}
      </div>

      {/* 月曆格子（固定 6 週避免跳動） */}
      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((cell) => {
          const isSelected = isSameCalendarDate(cell.date, selectedDate);
          const isTodayCell = isSameCalendarDate(cell.date, today);
          return (
            <button
              key={`${cell.date.year}-${cell.date.month}-${cell.date.day}`}
              type="button"
              onClick={() => pickDate(cell.date)}
              className={`relative flex h-7 cursor-pointer items-center justify-center rounded font-mono-tech text-[11px] transition ${
                isSelected
                  ? 'bg-[#141414] font-semibold text-white'
                  : cell.inCurrentMonth
                    ? 'text-[#141414] hover:bg-[#EFECE4]'
                    : 'text-[#B5AE9F] hover:bg-[#EFECE4] hover:text-[#5E5952]'
              } ${isTodayCell && !isSelected ? 'ring-1 ring-inset ring-[#8A847A]' : ''}`}
            >
              {cell.date.day}
            </button>
          );
        })}
      </div>

      {/* 時間區塊（僅 datetime 模式顯示） */}
      {mode === 'datetime' && (
        <div className="mt-2.5 space-y-2 border-t border-[#E5DFD3] pt-2.5">
          <div className="flex items-center justify-between">
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#141414]">
              <input
                type="checkbox"
                checked={selectedTime !== null}
                onChange={(e) => handleToggleTime(e.target.checked)}
                className="accent-[#141414]"
              />
              <Clock className="h-3 w-3 text-[#6B665E]" />
              <span>包含時間</span>
            </label>
            <button
              type="button"
              onClick={() => {
                const now = getNowDateTime();
                onSelect(selectedDate ?? now.date, now.time);
              }}
              className="cursor-pointer rounded border border-[#DFD9CE] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#5E5952] transition hover:border-[#141414] hover:text-[#141414]"
            >
              此刻時間
            </button>
          </div>

          {selectedTime !== null ? (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="小時"
                  value={selectedTime.hour}
                  onChange={(e) =>
                    handleTimeChange({ hour: Number(e.target.value), minute: selectedTime.minute })
                  }
                  className="font-mono-tech flex-1 rounded border border-[#DFD9CE] bg-white px-2 py-1 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {pad2(h)} 時
                    </option>
                  ))}
                </select>
                <span className="font-mono-tech text-xs font-bold text-[#6B665E]">:</span>
                <select
                  aria-label="分鐘"
                  value={selectedTime.minute}
                  onChange={(e) =>
                    handleTimeChange({ hour: selectedTime.hour, minute: Number(e.target.value) })
                  }
                  className="font-mono-tech flex-1 rounded border border-[#DFD9CE] bg-white px-2 py-1 text-xs text-[#141414] focus:border-[#141414] focus:outline-none"
                >
                  {MINUTES.map((m) => (
                    <option key={m} value={m}>
                      {pad2(m)} 分
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-4 gap-1">
                {TIME_PRESETS.map((preset) => {
                  const active =
                    selectedTime.hour === preset.time.hour &&
                    selectedTime.minute === preset.time.minute;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handleTimeChange(preset.time)}
                      className={`font-mono-tech cursor-pointer rounded border py-0.5 text-[10px] transition ${
                        active
                          ? 'border-[#141414] bg-[#141414] font-semibold text-white'
                          : 'border-[#DFD9CE] bg-white text-[#5E5952] hover:border-[#141414] hover:text-[#141414]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-[#8A847A]">
              未勾選時將只顯示日期（例如 2026-12-24）
            </p>
          )}

          <div className="flex items-center justify-between border-t border-[#E5DFD3] pt-2">
            <span className="font-mono-tech truncate text-[10px] text-[#6B665E]">
              {previewText}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 cursor-pointer rounded bg-[#141414] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#2E2D2A]"
            >
              完成
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

// ── 書桌專注工作卡專用：日期一鍵快填列 ─────────────────────────────────────────
interface FocusDateQuickBarProps {
  selectedDate: CalendarDate | null;
  onPickDate: (date: CalendarDate) => void;
}

export function FocusDateQuickBar({ selectedDate, onPickDate }: FocusDateQuickBarProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const today = getTodayCalendarDate();

  const quickItems = [
    { label: '今天', date: today },
    { label: '明天', date: addDays(today, 1) },
    { label: '後天', date: addDays(today, 2) },
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-2 sm:col-span-3">
      <div className="flex items-center gap-1.5">
        <Calendar className="h-3.5 w-3.5 text-[#6B665E]" />
        <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[#5E5952]">
          日期快填
        </span>
        <span className="hidden text-[11px] text-[#8A847A] sm:inline">
          自動填入日期、中英星期與代碼
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        {quickItems.map((item) => {
          const active = isSameCalendarDate(selectedDate, item.date);
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => onPickDate(item.date)}
              className={`cursor-pointer rounded border px-2 py-1 text-[11px] font-medium transition ${
                active
                  ? 'border-[#141414] bg-[#141414] text-white'
                  : 'border-[#DFD9CE] bg-white text-[#5E5952] hover:border-[#141414] hover:text-[#141414]'
              }`}
            >
              {item.label}
            </button>
          );
        })}

        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition ${
            open
              ? 'border-[#141414] bg-[#EFECE4] text-[#141414]'
              : 'border-[#DFD9CE] bg-white text-[#5E5952] hover:border-[#141414] hover:text-[#141414]'
          }`}
        >
          <Calendar className="h-3 w-3" />
          <span>選日期</span>
        </button>
      </div>

      <DateTimePopover
        open={open}
        anchorRef={triggerRef}
        mode="date"
        selectedDate={selectedDate}
        onSelect={(date) => onPickDate(date)}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

// ── 通用單欄位日期／時間輸入控制（採買便條、攝影海報、季節金句、活版書摘共用） ───
export type QuickPresetKind = 'now' | 'today' | 'tomorrow';

interface DateFieldControlProps {
  label: string;
  value: string;
  placeholder?: string;
  mode: 'date' | 'datetime';
  parsedDate: CalendarDate | null;
  parsedTime?: ClockTime | null;
  quickPresets?: QuickPresetKind[];
  allowClear?: boolean;
  onChangeText: (nextText: string) => void;
  onPick: (date: CalendarDate, time: ClockTime | null) => void;
  onClear?: () => void;
}

export function DateFieldControl({
  label,
  value,
  placeholder,
  mode,
  parsedDate,
  parsedTime = null,
  quickPresets = ['today'],
  allowClear = false,
  onChangeText,
  onPick,
  onClear,
}: DateFieldControlProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const today = getTodayCalendarDate();
  const tomorrow = addDays(today, 1);

  const handleQuick = (preset: QuickPresetKind) => {
    if (preset === 'now') {
      const now = getNowDateTime();
      onPick(now.date, mode === 'datetime' ? now.time : null);
    } else if (preset === 'today') {
      onPick(getTodayCalendarDate(), mode === 'datetime' ? parsedTime : null);
    } else if (preset === 'tomorrow') {
      onPick(addDays(getTodayCalendarDate(), 1), mode === 'datetime' ? parsedTime : null);
    }
  };

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-1">
        <label className="font-mono-tech truncate text-[10px] font-medium uppercase tracking-wider text-[#6B665E]">
          {label}
        </label>
        <div className="flex shrink-0 items-center gap-1">
          {quickPresets.map((preset) => {
            const presetLabel =
              preset === 'now' ? '現在' : preset === 'today' ? '今天' : '明天';
            const active =
              (preset === 'today' && isSameCalendarDate(parsedDate, today)) ||
              (preset === 'tomorrow' && isSameCalendarDate(parsedDate, tomorrow));
            return (
              <button
                key={preset}
                type="button"
                onClick={() => handleQuick(preset)}
                className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none transition ${
                  active
                    ? 'border-[#141414] bg-[#141414] text-white'
                    : 'border-[#DFD9CE] bg-[#FAF8F4] text-[#5E5952] hover:border-[#141414] hover:bg-white hover:text-[#141414]'
                }`}
              >
                {presetLabel}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-stretch overflow-hidden rounded border border-[#DFD9CE] bg-white focus-within:border-[#141414]">
        <input
          className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-xs text-[#141414] placeholder:text-[#A39D92] focus:outline-none"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChangeText(e.target.value)}
        />
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={mode === 'datetime' ? '選擇日期與時間' : '選擇日期'}
          title={mode === 'datetime' ? '開啟日期與時間選擇器' : '開啟日期選擇器'}
          className={`flex shrink-0 cursor-pointer items-center justify-center border-l px-2 transition ${
            open
              ? 'border-[#141414] bg-[#141414] text-white'
              : 'border-[#DFD9CE] bg-[#FAF8F4] text-[#5E5952] hover:bg-[#EFECE4] hover:text-[#141414]'
          }`}
        >
          <Calendar className="h-3.5 w-3.5" />
        </button>
      </div>

      <DateTimePopover
        open={open}
        anchorRef={triggerRef}
        mode={mode}
        selectedDate={parsedDate}
        selectedTime={parsedTime}
        allowClear={allowClear}
        onSelect={onPick}
        onClear={onClear}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

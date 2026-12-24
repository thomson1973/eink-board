export interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

export interface ClockTime {
  hour: number; // 0-23
  minute: number; // 0-59
}

export interface FocusDateFields {
  day: string;
  monthYear: string;
  weekdayEn: string;
  weekdayZh: string;
  cardCode: string;
}

export interface DateParts {
  day: string;
  monthYear: string;
  weekdayEn: string;
  weekdayZh: string;
  dotDate: string;
  isoDate: string;
  isoDateTime: string;
  orderNo: string;
  cardCode: string;
}

export interface MonthGridCell {
  date: CalendarDate;
  inCurrentMonth: boolean;
}

export const MONTHS_EN = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;

export const WEEKDAYS_EN = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;

export const WEEKDAYS_ZH = [
  '星期日',
  '星期一',
  '星期二',
  '星期三',
  '星期四',
  '星期五',
  '星期六',
] as const;

export const WEEKDAYS_ZH_SHORT = ['日', '一', '二', '三', '四', '五', '六'] as const;

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2199 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

export function isValidClockTime(hour: number, minute: number): boolean {
  return (
    Number.isInteger(hour) &&
    Number.isInteger(minute) &&
    hour >= 0 &&
    hour <= 23 &&
    minute >= 0 &&
    minute <= 59
  );
}

export function fromDateObject(d: Date): { date: CalendarDate; time: ClockTime } {
  return {
    date: {
      year: d.getFullYear(),
      month: d.getMonth() + 1,
      day: d.getDate(),
    },
    time: {
      hour: d.getHours(),
      minute: d.getMinutes(),
    },
  };
}

export function toDateObject(date: CalendarDate, time?: ClockTime | null): Date {
  return new Date(date.year, date.month - 1, date.day, time?.hour ?? 0, time?.minute ?? 0, 0, 0);
}

export function getTodayCalendarDate(now: Date = new Date()): CalendarDate {
  return fromDateObject(now).date;
}

export function getNowDateTime(now: Date = new Date()): { date: CalendarDate; time: ClockTime } {
  return fromDateObject(now);
}

export function addDays(date: CalendarDate, offsetDays: number): CalendarDate {
  const next = new Date(date.year, date.month - 1, date.day + offsetDays);
  return {
    year: next.getFullYear(),
    month: next.getMonth() + 1,
    day: next.getDate(),
  };
}

export function isSameCalendarDate(
  a: CalendarDate | null | undefined,
  b: CalendarDate | null | undefined,
): boolean {
  if (!a || !b) return false;
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

export function formatFocusCardDate(date: CalendarDate): FocusDateFields {
  const d = toDateObject(date);
  const wd = d.getDay();
  return {
    day: pad2(date.day),
    monthYear: `${MONTHS_EN[date.month - 1]} ${date.year}`,
    weekdayEn: WEEKDAYS_EN[wd],
    weekdayZh: `${date.month}月${date.day}日・${WEEKDAYS_ZH[wd]}`,
    cardCode: `${date.year}-${pad2(date.month)}${pad2(date.day)}`,
  };
}

export function formatDotDate(date: CalendarDate): string {
  return `${date.year}.${pad2(date.month)}.${pad2(date.day)}`;
}

export function formatReceiptDateTime(date: CalendarDate, time: ClockTime | null): string {
  const dateStr = `${date.year}-${pad2(date.month)}-${pad2(date.day)}`;
  if (!time) return dateStr;
  return `${dateStr}  ${pad2(time.hour)}:${pad2(time.minute)}`;
}

export function syncReceiptOrderNo(currentOrderNo: string, date: CalendarDate): string {
  const mmdd = `${pad2(date.month)}${pad2(date.day)}`;
  const trimmed = currentOrderNo.trim();
  if (!trimmed) {
    return `${mmdd}-01`;
  }
  const match = trimmed.match(/^\d{4}(-[\w-]+)?$/);
  if (match) {
    return `${mmdd}${match[1] ?? ''}`;
  }
  return currentOrderNo;
}

export function getDateParts(now: Date = new Date()): DateParts {
  const { date, time } = fromDateObject(now);
  const focus = formatFocusCardDate(date);
  return {
    ...focus,
    dotDate: formatDotDate(date),
    isoDate: `${date.year}-${pad2(date.month)}-${pad2(date.day)}`,
    isoDateTime: formatReceiptDateTime(date, time),
    orderNo: `${pad2(date.month)}${pad2(date.day)}-01`,
  };
}

export function parseDotDate(value: string): CalendarDate | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return null;
  return { year, month, day };
}

export function parseReceiptDateTime(value: string): {
  date: CalendarDate | null;
  time: ClockTime | null;
} {
  const trimmed = value.trim();
  if (!trimmed) return { date: null, time: null };

  const match = trimmed.match(
    /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:(?:\s+|T)(\d{1,2}):(\d{2}))?$/,
  );
  if (!match) return { date: null, time: null };

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return { date: null, time: null };

  let time: ClockTime | null = null;
  if (match[4] !== undefined && match[5] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    if (isValidClockTime(hour, minute)) {
      time = { hour, minute };
    }
  }

  return { date: { year, month, day }, time };
}

export function parseFocusCardDate(fields: {
  day?: unknown;
  monthYear?: unknown;
  cardCode?: unknown;
}): CalendarDate | null {
  const monthYearStr = typeof fields.monthYear === 'string' ? fields.monthYear.trim() : '';
  const dayStr = typeof fields.day === 'string' ? fields.day.trim() : '';

  if (monthYearStr && dayStr) {
    const myMatch = monthYearStr.match(/^([A-Za-z]{3})\s+(\d{4})$/);
    const dayNum = Number(dayStr);
    if (myMatch && Number.isInteger(dayNum)) {
      const monthIdx = MONTHS_EN.indexOf(myMatch[1].toUpperCase() as (typeof MONTHS_EN)[number]);
      const year = Number(myMatch[2]);
      if (monthIdx >= 0 && isValidCalendarDate(year, monthIdx + 1, dayNum)) {
        return { year, month: monthIdx + 1, day: dayNum };
      }
    }
  }

  const cardCodeStr = typeof fields.cardCode === 'string' ? fields.cardCode.trim() : '';
  const codeMatch = cardCodeStr.match(/^(\d{4})-(\d{2})(\d{2})$/);
  if (codeMatch) {
    const year = Number(codeMatch[1]);
    const month = Number(codeMatch[2]);
    const day = Number(codeMatch[3]);
    if (isValidCalendarDate(year, month, day)) {
      return { year, month, day };
    }
  }

  return null;
}

export function buildMonthGrid(year: number, month: number): MonthGridCell[] {
  const firstDayOfWeek = new Date(year, month - 1, 1).getDay(); // 0=Sun..6=Sat
  const start = new Date(year, month - 1, 1 - firstDayOfWeek);
  const cells: MonthGridCell[] = [];
  for (let i = 0; i < 42; i++) {
    const current = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const cellDate: CalendarDate = {
      year: current.getFullYear(),
      month: current.getMonth() + 1,
      day: current.getDate(),
    };
    cells.push({
      date: cellDate,
      inCurrentMonth: cellDate.year === year && cellDate.month === month,
    });
  }
  return cells;
}

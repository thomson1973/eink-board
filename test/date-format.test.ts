import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDays,
  buildMonthGrid,
  formatDotDate,
  formatFocusCardDate,
  formatReceiptDateTime,
  getDateParts,
  isSameCalendarDate,
  parseDotDate,
  parseFocusCardDate,
  parseReceiptDateTime,
  syncReceiptOrderNo,
} from '../shared/date-format.js';

describe('shared/date-format', () => {
  it('formats focus card fields with Arabic numeral Chinese date and cardCode', () => {
    const formatted = formatFocusCardDate({ year: 2026, month: 12, day: 24 });
    assert.deepEqual(formatted, {
      day: '24',
      monthYear: 'DEC 2026',
      weekdayEn: 'THURSDAY',
      weekdayZh: '12月24日・星期四',
      cardCode: '2026-1224',
    });

    const singleDigit = formatFocusCardDate({ year: 2027, month: 1, day: 3 });
    assert.deepEqual(singleDigit, {
      day: '03',
      monthYear: 'JAN 2027',
      weekdayEn: 'SUNDAY',
      weekdayZh: '1月3日・星期日',
      cardCode: '2027-0103',
    });
  });

  it('parses focus card dates from monthYear + day and falls back to cardCode', () => {
    assert.deepEqual(parseFocusCardDate({ day: '24', monthYear: 'DEC 2026' }), {
      year: 2026,
      month: 12,
      day: 24,
    });
    assert.deepEqual(parseFocusCardDate({ day: '5', monthYear: 'feb 2028' }), {
      year: 2028,
      month: 2,
      day: 5,
    });
    assert.equal(parseFocusCardDate({ day: '30', monthYear: 'FEB 2026' }), null);
    assert.deepEqual(parseFocusCardDate({ day: '', monthYear: '', cardCode: '2026-1225' }), {
      year: 2026,
      month: 12,
      day: 25,
    });
  });

  it('formats and parses receipt date-time with and without time', () => {
    const withTime = formatReceiptDateTime(
      { year: 2026, month: 12, day: 24 },
      { hour: 18, minute: 30 },
    );
    assert.equal(withTime, '2026-12-24  18:30');
    assert.deepEqual(parseReceiptDateTime(withTime), {
      date: { year: 2026, month: 12, day: 24 },
      time: { hour: 18, minute: 30 },
    });

    const dateOnly = formatReceiptDateTime({ year: 2026, month: 12, day: 24 }, null);
    assert.equal(dateOnly, '2026-12-24');
    assert.deepEqual(parseReceiptDateTime(dateOnly), {
      date: { year: 2026, month: 12, day: 24 },
      time: null,
    });

    assert.deepEqual(parseReceiptDateTime('2026-12-24 9:05'), {
      date: { year: 2026, month: 12, day: 24 },
      time: { hour: 9, minute: 5 },
    });
    assert.deepEqual(parseReceiptDateTime('2026-02-30  10:00'), {
      date: null,
      time: null,
    });
  });

  it('syncs receipt orderNo MMDD prefix while preserving suffix or custom labels', () => {
    const d = { year: 2026, month: 12, day: 25 };
    assert.equal(syncReceiptOrderNo('', d), '1225-01');
    assert.equal(syncReceiptOrderNo('1223-01', d), '1225-01');
    assert.equal(syncReceiptOrderNo('1223-03', d), '1225-03');
    assert.equal(syncReceiptOrderNo('1223', d), '1225');
    assert.equal(syncReceiptOrderNo('COSTCO-A', d), 'COSTCO-A');
  });

  it('formats and parses dot dates for gallery, botanical, and excerpt cards', () => {
    assert.equal(formatDotDate({ year: 2026, month: 3, day: 9 }), '2026.03.09');
    assert.deepEqual(parseDotDate('2026.03.09'), { year: 2026, month: 3, day: 9 });
    assert.deepEqual(parseDotDate('2026-3-9'), { year: 2026, month: 3, day: 9 });
    assert.equal(parseDotDate('2026.02.29'), null);
    assert.deepEqual(parseDotDate('2024.02.29'), { year: 2024, month: 2, day: 29 });
  });

  it('handles addDays across month/year/leap-year boundaries and builds 42-cell month grids', () => {
    assert.deepEqual(addDays({ year: 2026, month: 12, day: 31 }, 1), {
      year: 2027,
      month: 1,
      day: 1,
    });
    assert.deepEqual(addDays({ year: 2024, month: 2, day: 28 }, 1), {
      year: 2024,
      month: 2,
      day: 29,
    });
    assert.equal(
      isSameCalendarDate({ year: 2026, month: 12, day: 24 }, { year: 2026, month: 12, day: 24 }),
      true,
    );
    assert.equal(
      isSameCalendarDate({ year: 2026, month: 12, day: 24 }, { year: 2026, month: 12, day: 25 }),
      false,
    );

    const grid = buildMonthGrid(2026, 12);
    assert.equal(grid.length, 42);
    // 2026-12-01 is Tuesday (index 2), so first cell is 2026-11-29 (Sunday)
    assert.deepEqual(grid[0], {
      date: { year: 2026, month: 11, day: 29 },
      inCurrentMonth: false,
    });
    assert.deepEqual(grid[2], {
      date: { year: 2026, month: 12, day: 1 },
      inCurrentMonth: true,
    });
    assert.equal(grid.filter((c) => c.inCurrentMonth).length, 31);
  });

  it('produces consistent DateParts from a Date object', () => {
    const parts = getDateParts(new Date(2026, 11, 24, 8, 5));
    assert.equal(parts.day, '24');
    assert.equal(parts.monthYear, 'DEC 2026');
    assert.equal(parts.weekdayEn, 'THURSDAY');
    assert.equal(parts.weekdayZh, '12月24日・星期四');
    assert.equal(parts.dotDate, '2026.12.24');
    assert.equal(parts.isoDateTime, '2026-12-24  08:05');
    assert.equal(parts.orderNo, '1224-01');
    assert.equal(parts.cardCode, '2026-1224');
  });
});

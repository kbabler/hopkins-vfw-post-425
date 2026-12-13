const FREQUENCIES = new Set(['weekly', 'biweekly', 'monthly', 'monthly-weekday', 'yearly']);
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ICS_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const ORDINALS = ['first', 'second', 'third', 'fourth'];

function parts(iso) {
  const [year, month, day] = String(iso).split('-').map(Number);
  return { year, month, day };
}

function ymd(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDays(isoDate, days) {
  const { year, month, day } = parts(isoDate);
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function weekdayIndex(iso) {
  const { year, month, day } = parts(iso);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function isLeap(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function addMonthsIso(iso, months) {
  const { year, month, day } = parts(iso);
  const shifted = new Date(Date.UTC(year, month - 1 + months, 1));
  const nextYear = shifted.getUTCFullYear();
  const nextMonth = shifted.getUTCMonth() + 1;
  return ymd(nextYear, nextMonth, Math.min(day, daysInMonth(nextYear, nextMonth)));
}

function addYears(iso, years) {
  const { year, month, day } = parts(iso);
  const shifted = new Date(Date.UTC(year + years, month - 1, 1));
  const nextYear = shifted.getUTCFullYear();
  const nextMonth = shifted.getUTCMonth() + 1;
  return ymd(nextYear, nextMonth, Math.min(day, daysInMonth(nextYear, nextMonth)));
}

function dayOrdinal(day) {
  const teen = day % 100;
  if (teen >= 11 && teen <= 13) return `${day}th`;
  if (day % 10 === 1) return `${day}st`;
  if (day % 10 === 2) return `${day}nd`;
  if (day % 10 === 3) return `${day}rd`;
  return `${day}th`;
}

/** 1–4, or -1 when the start date is a fifth weekday (stored as "last"). */
export function weekdayPosition(iso) {
  const nth = Math.floor((Number(iso.slice(8, 10)) - 1) / 7) + 1;
  return nth >= 5 ? -1 : nth;
}

function nthWeekdayDate(year, month, weekday, nth) {
  if (nth === -1) {
    const lastDay = daysInMonth(year, month);
    const lastDow = new Date(Date.UTC(year, month - 1, lastDay)).getUTCDay();
    const delta = (lastDow - weekday + 7) % 7;
    return ymd(year, month, lastDay - delta);
  }
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const delta = (weekday - firstDow + 7) % 7;
  const day = 1 + delta + (nth - 1) * 7;
  if (day > daysInMonth(year, month)) return '';
  return ymd(year, month, day);
}

function monthlyWeekdayParts(startDate, recurrence) {
  const weekday = Number(recurrence?.weekday);
  const nth = Number(recurrence?.nth);
  return {
    weekday: Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 ? weekday : weekdayIndex(startDate),
    nth: nth === -1 || (Number.isInteger(nth) && nth >= 1 && nth <= 4) ? nth : weekdayPosition(startDate),
  };
}

export function normalizeRecurrence(value, startDate) {
  if (value == null || value === false || value === '') return null;
  const frequency = String(value.frequency || '').trim();
  if (!frequency || frequency === 'none') return null;
  if (!FREQUENCIES.has(frequency)) {
    const err = new Error('Choose how often the event repeats.');
    err.status = 400;
    throw err;
  }
  const until = String(value.until || '').trim();
  if (until) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < startDate) {
      const err = new Error('Repeat until must be on or after the start date.');
      err.status = 400;
      throw err;
    }
    if (until > addYears(startDate, 5)) {
      const err = new Error('Repeat until can be at most 5 years after the start date.');
      err.status = 400;
      throw err;
    }
  }
  const result = { frequency, until };
  if (frequency === 'monthly-weekday') {
    const partsForRule = monthlyWeekdayParts(startDate, value);
    result.nth = partsForRule.nth;
    result.weekday = partsForRule.weekday;
  }
  return result;
}

/** First date on or after startDate that matches a monthly weekday rule. */
export function alignSeriesDate(startDate, recurrence) {
  if (recurrence?.frequency !== 'monthly-weekday' || !/^\d{4}-\d{2}-\d{2}$/.test(startDate || '')) {
    return startDate;
  }
  const { weekday, nth } = monthlyWeekdayParts(startDate, recurrence);
  let { year, month } = parts(startDate);
  for (let guard = 0; guard < 24; guard += 1) {
    const iso = nthWeekdayDate(year, month, weekday, nth);
    if (iso && iso >= startDate) return iso;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return startDate;
}

export function recurrenceLabel(startDate, recurrence) {
  if (!recurrence?.frequency || !/^\d{4}-\d{2}-\d{2}$/.test(startDate || '')) return '';
  const { month, day } = parts(startDate);
  const weekday = WEEKDAYS[weekdayIndex(startDate)];
  if (recurrence.frequency === 'weekly') return `Every ${weekday}`;
  if (recurrence.frequency === 'biweekly') return `Every other ${weekday}`;
  if (recurrence.frequency === 'monthly') return `Monthly on the ${dayOrdinal(day)}`;
  if (recurrence.frequency === 'yearly') return `Every year on ${MONTHS[month - 1]} ${day}`;
  const { weekday: weekdayNumber, nth } = monthlyWeekdayParts(startDate, recurrence);
  const word = nth === -1 ? 'last' : ORDINALS[nth - 1];
  return `Monthly on the ${word} ${WEEKDAYS[weekdayNumber]}`;
}

function earlierFence(to, until) {
  if (to && until) return to < until ? to : until;
  return to || until || '';
}

export function occurrenceDates(startDate, recurrence, { from = '', to = '', limit = 80 } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || '')) return [];
  if (!recurrence?.frequency) {
    if (from && startDate < from) return [];
    if (to && startDate > to) return [];
    return [startDate];
  }

  const until = String(recurrence.until || '');
  const fence = earlierFence(to, until);
  const dates = [];
  const cap = Math.max(1, Math.min(Number(limit) || 80, 120));

  if (recurrence.frequency === 'weekly' || recurrence.frequency === 'biweekly') {
    const step = recurrence.frequency === 'biweekly' ? 14 : 7;
    let cursor = startDate;
    if (from && cursor < from) {
      const startUtc = Date.UTC(parts(cursor).year, parts(cursor).month - 1, parts(cursor).day);
      const fromUtc = Date.UTC(parts(from).year, parts(from).month - 1, parts(from).day);
      const steps = Math.floor((fromUtc - startUtc) / 86400000 / step);
      if (steps > 0) cursor = addDays(cursor, steps * step);
    }
    for (let guard = 0; guard < 500 && dates.length < cap; guard += 1) {
      if (fence && cursor > fence) break;
      if (!from || cursor >= from) dates.push(cursor);
      cursor = addDays(cursor, step);
    }
    return dates;
  }

  if (recurrence.frequency === 'yearly') {
    const { month, day } = parts(startDate);
    let year = parts(startDate).year;
    if (from && Number(from.slice(0, 4)) > year) year = Number(from.slice(0, 4));
    const endYear = fence ? Number(fence.slice(0, 4)) : year + 11;
    for (; year <= endYear && dates.length < cap; year += 1) {
      if (month === 2 && day === 29 && !isLeap(year)) continue;
      if (day > daysInMonth(year, month)) continue;
      const iso = ymd(year, month, day);
      if (iso < startDate) continue;
      if (fence && iso > fence) break;
      if (!from || iso >= from) dates.push(iso);
    }
    return dates;
  }

  const { weekday, nth } = monthlyWeekdayParts(startDate, recurrence);
  const { day } = parts(startDate);
  let { year, month } = parts(startDate);
  if (from && from > startDate) {
    const fromParts = parts(from);
    if (fromParts.year > year || (fromParts.year === year && fromParts.month > month)) {
      year = fromParts.year;
      month = fromParts.month;
    }
  }
  for (let guard = 0; guard < 48 && dates.length < cap; guard += 1) {
    const monthStart = ymd(year, month, 1);
    if (fence && monthStart > fence) break;
    let iso = '';
    if (recurrence.frequency === 'monthly') {
      if (day <= daysInMonth(year, month)) iso = ymd(year, month, day);
    } else {
      iso = nthWeekdayDate(year, month, weekday, nth);
    }
    if (iso && iso >= startDate && (!fence || iso <= fence) && (!from || iso >= from)) dates.push(iso);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return dates;
}

export function icsRecurrenceRule(startDate, recurrence, { allDay = false } = {}) {
  if (!recurrence?.frequency || !/^\d{4}-\d{2}-\d{2}$/.test(startDate || '')) return '';
  const dayName = ICS_DAYS[weekdayIndex(startDate)];
  let rule = '';
  if (recurrence.frequency === 'weekly') rule = `FREQ=WEEKLY;BYDAY=${dayName}`;
  if (recurrence.frequency === 'biweekly') rule = `FREQ=WEEKLY;INTERVAL=2;BYDAY=${dayName}`;
  if (recurrence.frequency === 'monthly') {
    rule = `FREQ=MONTHLY;BYMONTHDAY=${Number(startDate.slice(8, 10))}`;
  }
  if (recurrence.frequency === 'monthly-weekday') {
    const { weekday, nth } = monthlyWeekdayParts(startDate, recurrence);
    const name = ICS_DAYS[weekday];
    rule = `FREQ=MONTHLY;BYDAY=${nth === -1 ? `-1${name}` : `${nth}${name}`}`;
  }
  if (recurrence.frequency === 'yearly') rule = 'FREQ=YEARLY';
  if (!rule) return '';
  if (recurrence.until) {
    if (allDay) rule += `;UNTIL=${recurrence.until.replace(/-/g, '')}`;
    else rule += `;UNTIL=${addDays(recurrence.until, 1).replace(/-/g, '')}T060000Z`;
  }
  return rule;
}

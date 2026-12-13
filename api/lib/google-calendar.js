import { createHash } from 'node:crypto';
import { loadSubscription, saveSubscription } from './calendar-subscription.js';
import { chicagoDate, replaceGoogleEvents } from './calendar-store.js';
import { addDays, addMonthsIso, occurrenceDates } from './recurrence.js';

const SYNC_MS = 15 * 60 * 1000;
const MAX_BYTES = 1_000_000;
const MAX_EVENTS = 400;
const DAY_INDEX = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function fail(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function assertGoogleIcalUrl(value) {
  let url;
  try {
    url = new URL(String(value || '').trim());
  } catch {
    throw fail('Paste the Google Calendar iCal address.', 400);
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw fail('Use the https iCal address from Google Calendar.', 400);
  }
  if (url.hostname !== 'calendar.google.com' || !url.pathname.startsWith('/calendar/ical/')) {
    throw fail('Use the secret or public iCal address from Google Calendar settings.', 400);
  }
  if (!url.pathname.endsWith('.ics')) {
    throw fail('That Google Calendar address should end in .ics.', 400);
  }
  return url.toString();
}

function googleEventId(externalId) {
  return `evt_g_${createHash('sha256').update(String(externalId)).digest('hex').slice(0, 16)}`;
}

function unfold(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

function props(block, name) {
  const re = new RegExp(`(?:^|\\n)${name}(?:;[^:\\n]*)?:([^\\n]*)`, 'gi');
  const values = [];
  let match = re.exec(block);
  while (match) {
    values.push(
      match[1].trim().replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\')
    );
    match = re.exec(block);
  }
  return values;
}

function firstProp(block, name) {
  return props(block, name)[0] || '';
}

function formatClock(total) {
  const within = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
  const hours24 = Math.floor(within / 60);
  const minutes = within % 60;
  const suffix = hours24 >= 12 ? 'PM' : 'AM';
  const hours = hours24 % 12 || 12;
  return `${hours}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

function chicagoFromZulu(year, month, day, hours, minutes) {
  const utc = new Date(Date.UTC(year, month - 1, day, hours, minutes));
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Chicago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(utc)
      .map((part) => [part.type, part.value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function parseWhen(value) {
  const raw = String(value || '').trim();
  const dateOnly = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly) return { date: `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`, minutes: null };
  const dateTime = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i);
  if (!dateTime) return null;
  const year = Number(dateTime[1]);
  const month = Number(dateTime[2]);
  const day = Number(dateTime[3]);
  const hours = Number(dateTime[4]);
  const minutes = Number(dateTime[5]);
  if (dateTime[7]) return chicagoFromZulu(year, month, day, hours, minutes);
  return { date: `${dateTime[1]}-${dateTime[2]}-${dateTime[3]}`, minutes: hours * 60 + minutes };
}

function timeLabel(start, end) {
  if (start.minutes == null) return 'All day';
  const startLabel = formatClock(start.minutes);
  if (end?.minutes != null && end.date === start.date) {
    return `${startLabel} – ${formatClock(end.minutes)}`;
  }
  if (end?.minutes === 0 && end.date > start.date) return `${startLabel} – 12:00 AM`;
  return startLabel;
}

function parseByday(value) {
  return String(value || '')
    .split(',')
    .map((token) => {
      const match = token.trim().toUpperCase().match(/^(-?[1-5])?([A-Z]{2})$/);
      if (!match || DAY_INDEX[match[2]] == null) return null;
      return { nth: match[1] ? Number(match[1]) : 0, day: match[2] };
    })
    .filter(Boolean);
}

function weekdayOf(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function rruleParts(value) {
  const out = {};
  for (const part of String(value || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq < 1) continue;
    out[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  return out;
}

function recurrenceFromRrule(startDate, rruleText) {
  const rule = rruleParts(rruleText);
  if (!rule.FREQ || rule.COUNT) return null;
  const interval = Number(rule.INTERVAL || 1);
  const until = /^(\d{4})(\d{2})(\d{2})/.test(rule.UNTIL || '')
    ? `${rule.UNTIL.slice(0, 4)}-${rule.UNTIL.slice(4, 6)}-${rule.UNTIL.slice(6, 8)}`
    : '';
  const byday = parseByday(rule.BYDAY);
  const startDay = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][weekdayOf(startDate)];
  if (rule.FREQ === 'WEEKLY' && byday.length === 1 && byday[0].nth === 0 && byday[0].day === startDay) {
    if (interval === 1) return { frequency: 'weekly', until };
    if (interval === 2) return { frequency: 'biweekly', until };
  }
  if (rule.FREQ === 'MONTHLY' && interval === 1 && Number(rule.BYMONTHDAY) === Number(startDate.slice(8, 10))) {
    return { frequency: 'monthly', until };
  }
  if (rule.FREQ === 'MONTHLY' && interval === 1 && byday.length === 1 && byday[0].nth) {
    return {
      frequency: 'monthly-weekday',
      until,
      nth: byday[0].nth,
      weekday: DAY_INDEX[byday[0].day],
    };
  }
  if (rule.FREQ === 'YEARLY' && interval === 1 && !rule.BYDAY && !rule.BYMONTH && !rule.BYMONTHDAY) {
    return { frequency: 'yearly', until };
  }
  return null;
}

function readEvents(text) {
  return unfold(text)
    .split(/BEGIN:VEVENT/i)
    .slice(1)
    .map((chunk) => {
      const block = chunk.split(/END:VEVENT/i)[0] || '';
      const start = parseWhen(firstProp(block, 'DTSTART'));
      const end = parseWhen(firstProp(block, 'DTEND'));
      const exdates = props(block, 'EXDATE').flatMap((value) =>
        value.split(',').map((part) => parseWhen(part)?.date).filter(Boolean)
      );
      return {
        uid: firstProp(block, 'UID'),
        title: firstProp(block, 'SUMMARY').replace(/\s+/g, ' ').trim().slice(0, 180),
        start,
        end,
        description: firstProp(block, 'DESCRIPTION').trim().slice(0, 1000),
        rrule: firstProp(block, 'RRULE'),
        recurrenceId: parseWhen(firstProp(block, 'RECURRENCE-ID'))?.date || '',
        exdates,
        status: firstProp(block, 'STATUS').toUpperCase(),
      };
    })
    .filter((event) => event.title && event.start?.date);
}

function expandUnmapped(master, from, to) {
  const rule = rruleParts(master.rrule);
  const inWindow = (date) => date >= from && date <= to;
  if (!rule.FREQ) return [master.start.date].filter(inWindow);
  const interval = Math.max(1, Number(rule.INTERVAL || 1));
  const step = rule.FREQ === 'DAILY' ? interval : rule.FREQ === 'WEEKLY' ? 7 * interval : 0;
  if (!step) return [master.start.date].filter(inWindow);
  const until = /^(\d{4})(\d{2})(\d{2})/.test(rule.UNTIL || '')
    ? `${rule.UNTIL.slice(0, 4)}-${rule.UNTIL.slice(4, 6)}-${rule.UNTIL.slice(6, 8)}`
    : '';
  const count = Number(rule.COUNT || 0);
  const dates = [];
  let cursor = master.start.date;
  for (let seen = 0; seen < 800 && dates.length < 80; seen += 1) {
    if (count && seen >= count) break;
    if (until && cursor > until) break;
    if (cursor > to) break;
    if (inWindow(cursor)) dates.push(cursor);
    cursor = addDays(cursor, step);
  }
  return dates;
}

function eventRecord(source, externalId) {
  return {
    id: googleEventId(externalId),
    title: source.title,
    date: source.start.date,
    time: timeLabel(source.start, source.end),
    description: source.description,
    externalId,
    source: 'google',
    recurrence: source.recurrence || null,
  };
}

export function eventsFromIcsFeed(text, now = new Date()) {
  const today = chicagoDate(now);
  const from = addDays(today, -45);
  const to = addMonthsIso(today, 18);
  const groups = new Map();
  for (const event of readEvents(text)) {
    const key = event.uid || `${event.title}|${event.start.date}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(event);
  }

  const output = [];
  for (const [uid, group] of groups) {
    const master = group.find((event) => event.rrule && !event.recurrenceId) || group.find((event) => !event.recurrenceId);
    if (!master || master.status === 'CANCELLED') continue;
    const exceptions = group.filter((event) => event.recurrenceId);
    const mapped = recurrenceFromRrule(master.start.date, master.rrule);
    if (mapped && !exceptions.length && !master.exdates.length) {
      output.push(eventRecord({ ...master, recurrence: mapped }, uid));
      continue;
    }
    let dates = mapped
      ? occurrenceDates(master.start.date, mapped, { from, to, limit: 80 })
      : expandUnmapped(master, from, to);
    const skipped = new Set(master.exdates);
    for (const exception of exceptions) {
      if (exception.status === 'CANCELLED') skipped.add(exception.recurrenceId);
    }
    dates = dates.filter((date) => !skipped.has(date));
    for (const date of dates) {
      output.push(eventRecord({ ...master, start: { ...master.start, date }, recurrence: null }, `${uid}@${date}`));
    }
    for (const exception of exceptions) {
      if (exception.status === 'CANCELLED') continue;
      if (exception.start.date < from || exception.start.date > to) continue;
      output.push(eventRecord(exception, `${uid}@${exception.start.date}`));
    }
    if (output.length >= MAX_EVENTS) break;
  }
  return output.slice(0, MAX_EVENTS);
}

async function readGoogleFeed(url) {
  const target = assertGoogleIcalUrl(url);
  let response;
  try {
    response = await fetch(target, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'text/calendar', 'User-Agent': 'HopkinsVFWPost425/1.0' },
    });
  } catch {
    throw fail('Could not reach that Google Calendar.', 502);
  }
  if (response.status >= 300 && response.status < 400) {
    throw fail('Google Calendar sent this site somewhere else. Paste the iCal address itself.', 502);
  }
  if (!response.ok) throw fail('Google Calendar did not return that calendar.', 502);
  const text = await response.text();
  if (text.length > MAX_BYTES) throw fail('That Google Calendar is too large to subscribe to.', 413);
  if (!/BEGIN:VCALENDAR/i.test(text)) throw fail('That address did not return a calendar.', 502);
  return text;
}

export async function refreshGoogleSubscription({ force = false } = {}) {
  const current = await loadSubscription();
  if (!current.url) return { subscribed: false, url: '', syncedAt: '', error: '', count: 0 };
  const age = current.syncedAt ? Date.now() - Date.parse(current.syncedAt) : SYNC_MS;
  if (!force && Number.isFinite(age) && age < SYNC_MS) {
    return { subscribed: true, skipped: true, ...current };
  }
  try {
    const text = await readGoogleFeed(current.url);
    const events = eventsFromIcsFeed(text);
    const savedEvents = await replaceGoogleEvents(events);
    const saved = await saveSubscription({
      url: current.url,
      syncedAt: new Date().toISOString(),
      error: '',
      count: savedEvents.added,
    });
    return { subscribed: true, ...saved };
  } catch (err) {
    const saved = await saveSubscription({
      ...current,
      syncedAt: new Date().toISOString(),
      error: err?.message || 'Could not read that Google Calendar.',
    });
    const wrapped = fail(saved.error, err?.status || 502);
    wrapped.subscription = saved;
    throw wrapped;
  }
}

export async function subscribeGoogleCalendar(url) {
  const clean = url ? assertGoogleIcalUrl(url) : '';
  if (!clean) {
    await saveSubscription({ url: '', syncedAt: '', error: '', count: 0 });
    await replaceGoogleEvents([]);
    return { subscribed: false, url: '', syncedAt: '', error: '', count: 0 };
  }
  await saveSubscription({ url: clean, syncedAt: '', error: '', count: 0 });
  return refreshGoogleSubscription({ force: true });
}

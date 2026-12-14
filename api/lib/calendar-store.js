import fs from 'node:fs';
import path from 'node:path';
import { kvConfigured, kvGetRaw, kvSetRaw } from './kv.js';
import { buildSeedEvents } from './starter-events.js';
import { normalizeCategory } from './calendar-parse.js';
import {
  addMonthsIso,
  alignSeriesDate,
  normalizeRecurrence,
  occurrenceDates,
  recurrenceLabel,
} from './recurrence.js';

export const CALENDAR_KEY = 'hopkins-vfw:calendar-events';
export const TIME_ZONE = 'America/Chicago';
const CATEGORY_OPTIONS = ['Raffle & Food', 'Live Music', 'Post Meeting', 'Community', 'Hall Reserved'];
const SOURCES = ['manual', 'ics', 'csv', 'seed', 'google'];

export function chicagoDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function addDays(isoDate, days) {
  const [year, month, day] = String(isoDate).split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

export function purgeCancelled(events, now = new Date()) {
  const cutoff = addDays(chicagoDate(now), -30);
  return events.filter((event) => {
    if (event?.status !== 'CANCELLED') return true;
    const stamp = String(event.cancelledAt || event.updatedAt || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(stamp)) return true;
    return stamp >= cutoff;
  });
}

function fileStorePath() {
  if (process.env.CALENDAR_STORE_PATH) return process.env.CALENDAR_STORE_PATH;
  return path.join(process.cwd(), '.data', 'calendar-events.json');
}

function readFileStore() {
  const filePath = fileStorePath();
  if (!fs.existsSync(filePath)) return { missing: true, events: null };
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return { missing: false, events: Array.isArray(parsed) ? parsed : [] };
  } catch {
    return { missing: false, events: [] };
  }
}

function writeFileStore(events) {
  const filePath = fileStorePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(events, null, 2), 'utf8');
}

function storeUnconfigured() {
  const err = new Error(
    'Calendar store not configured. Link Vercel KV (KV_REST_API_URL + KV_REST_API_TOKEN) or see docs/operations.md.'
  );
  err.code = 'STORE_UNCONFIGURED';
  err.status = 503;
  return err;
}

function newId() {
  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function parseClock(hoursRaw, minutesRaw, meridiem) {
  let hours = Number(hoursRaw);
  const minutes = Number(minutesRaw || 0);
  const marker = String(meridiem || '').toUpperCase();
  if (marker === 'PM' && hours < 12) hours += 12;
  if (marker === 'AM' && hours === 12) hours = 0;
  return hours * 60 + minutes;
}

export function parseTimeRange(time) {
  const raw = String(time || '').trim();
  if (!raw || /all day/i.test(raw) || /^tbd$/i.test(raw)) return { allDay: true };
  const range =
    /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*(?:[–—-]|to)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i;
  const match = raw.match(range);
  if (match) {
    const endMeridiem = match[6] || match[3];
    const startMeridiem = match[3] || match[6];
    const startMin = parseClock(match[1], match[2], startMeridiem);
    let endMin = parseClock(match[4], match[5], endMeridiem);
    if (endMin === 0 && startMin > 0) endMin = 24 * 60;
    return { allDay: false, startMin, endMin };
  }
  const one = raw.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (one) {
    const startMin = parseClock(one[1], one[2], one[3]);
    return { allDay: false, startMin, endMin: startMin + 60 };
  }
  return { allDay: true };
}

function minutesToLocal(date, total) {
  const dayOffset = Math.floor(total / (24 * 60));
  const within = total % (24 * 60);
  const hours = Math.floor(within / 60);
  const minutes = within % 60;
  const iso = dayOffset ? addDays(date, dayOffset) : date;
  return `${iso}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`;
}

function clockToMinutes(value) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function formatMinutes(total) {
  const within = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
  const hours24 = Math.floor(within / 60);
  const minutes = within % 60;
  const suffix = hours24 >= 12 ? 'PM' : 'AM';
  const hours = hours24 % 12 || 12;
  return `${hours}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

export function canonicalTimeRange(startTime, endTime) {
  const start = clockToMinutes(startTime);
  const endRaw = clockToMinutes(endTime);
  if (start == null || endRaw == null) {
    const err = new Error('Choose a start time and an end time.');
    err.status = 400;
    throw err;
  }
  const end = endRaw === 0 ? 24 * 60 : endRaw;
  if (end <= start) {
    const err = new Error('End time must be after the start time.');
    err.status = 400;
    throw err;
  }
  return `${formatMinutes(start)} – ${formatMinutes(end === 24 * 60 ? 0 : end)}`;
}

function sortEvents(events) {
  return [...events].sort((a, b) => {
    const byDate = String(a.date).localeCompare(String(b.date));
    if (byDate) return byDate;
    return String(a.title).localeCompare(String(b.title));
  });
}

function dupeKey(event) {
  return `${String(event.title || '').trim().toLowerCase()}|${event.date}`;
}

export function toPublicEvent(event) {
  const recurrence = event.recurrence || null;
  return {
    id: event.id,
    title: event.title,
    date: event.date,
    time: event.time,
    startAt: event.startAt || null,
    endAt: event.endAt || null,
    category: event.category,
    description: event.description || '',
    source: event.source || 'manual',
    sequence: Number(event.sequence || 0),
    status: event.status || 'CONFIRMED',
    timeZone: TIME_ZONE,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    seriesId: event.seriesId || event.id,
    recurrence,
    recurrenceLabel: event.recurrenceLabel || recurrenceLabel(event.date, recurrence),
    nextDate: event.nextDate || '',
  };
}

function recurrenceForSave(input, existing, date) {
  if (Object.prototype.hasOwnProperty.call(input || {}, 'recurrence')) {
    return normalizeRecurrence(input.recurrence, date);
  }
  if (!existing?.recurrence) return null;
  try {
    return normalizeRecurrence(existing.recurrence, date);
  } catch {
    return null;
  }
}

function sameRecurrence(left, right) {
  return JSON.stringify(left || null) === JSON.stringify(right || null);
}

function externalIdOf(value) {
  const text = String(value || '').trim();
  if (!text || text.length > 180) return '';
  return /^[A-Za-z0-9_.:@%+-]+$/.test(text) ? text : '';
}

export function normalizeEvent(input, { createdBy, existing, id } = {}) {
  const title = String(input?.title || '').trim();
  let date = String(input?.date || '').trim();
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const err = new Error('Event needs a title and YYYY-MM-DD date.');
    err.status = 400;
    throw err;
  }

  const now = new Date().toISOString();
  const category = CATEGORY_OPTIONS.includes(input.category)
    ? input.category
    : normalizeCategory(input.category, 'Community');
  const requestedSource = SOURCES.includes(input.source) ? input.source : null;
  let recurrence = recurrenceForSave(input, existing, date);
  if (recurrence?.frequency === 'monthly-weekday') {
    const aligned = alignSeriesDate(date, recurrence);
    if (recurrence.until && recurrence.until < aligned) {
      const err = new Error('Repeat until must be on or after the first matching weekday.');
      err.status = 400;
      throw err;
    }
    date = aligned;
  }
  const time = input.startTime || input.endTime
    ? canonicalTimeRange(input.startTime, input.endTime)
    : String(input.time || existing?.time || 'TBD').trim() || 'TBD';
  const parsed = parseTimeRange(time);
  const startAt = parsed.allDay ? null : minutesToLocal(date, parsed.startMin);
  const endAt = parsed.allDay ? null : minutesToLocal(date, parsed.endMin);

  if (!existing) {
    return {
      id: /^evt_g_[a-f0-9]{16}$/.test(id || '') ? id : newId(),
      title,
      date,
      time,
      startAt,
      endAt,
      category,
      description: String(input.description || '').trim(),
      source: requestedSource || 'manual',
      externalId: externalIdOf(input.externalId),
      recurrence,
      sequence: 0,
      status: 'CONFIRMED',
      timeZone: TIME_ZONE,
      createdAt: now,
      updatedAt: now,
      createdBy: createdBy || 'site-admin-token',
    };
  }

  const next = {
    ...existing,
    title,
    date,
    time,
    startAt,
    endAt,
    category,
    description: String(input.description ?? existing.description ?? '').trim(),
    source: existing.source || requestedSource || 'manual',
    externalId: externalIdOf(input.externalId || existing.externalId),
    recurrence,
    timeZone: TIME_ZONE,
    status: existing.status === 'CANCELLED' ? 'CANCELLED' : 'CONFIRMED',
  };
  const changed =
    existing.title !== next.title ||
    existing.date !== next.date ||
    existing.time !== next.time ||
    existing.category !== next.category ||
    (existing.description || '') !== next.description ||
    !sameRecurrence(existing.recurrence, next.recurrence);

  if (changed) {
    next.sequence = Number(existing.sequence || 0) + 1;
    next.updatedAt = now;
  }
  return next;
}

async function readStored() {
  if (kvConfigured()) {
    const raw = await kvGetRaw(CALENDAR_KEY);
    if (raw == null || raw === '') return { missing: true, events: null, backend: 'vercel-kv' };
    try {
      const parsed = JSON.parse(raw);
      return {
        missing: false,
        events: Array.isArray(parsed) ? parsed : [],
        backend: 'vercel-kv',
      };
    } catch {
      return { missing: false, events: [], backend: 'vercel-kv' };
    }
  }

  if (process.env.VERCEL) throw storeUnconfigured();
  const file = readFileStore();
  return { ...file, backend: 'local-file' };
}

async function writeStored(events, backend) {
  if (backend === 'vercel-kv' || kvConfigured()) {
    await kvSetRaw(CALENDAR_KEY, JSON.stringify(events));
    return 'vercel-kv';
  }
  if (process.env.VERCEL) throw storeUnconfigured();
  writeFileStore(events);
  return 'local-file';
}

export async function loadCalendar() {
  const stored = await readStored();
  let events = stored.events;
  let seeded = false;
  if (stored.missing || events == null) {
    events = buildSeedEvents();
    seeded = true;
  }
  const purged = purgeCancelled(events);
  const changed = seeded || purged.length !== events.length;
  if (changed) {
    await writeStored(purged, stored.backend);
  }
  return {
    events: sortEvents(purged),
    backend: stored.backend,
    seeded,
  };
}

async function persist(events, backend) {
  const sorted = sortEvents(events);
  const savedBackend = await writeStored(sorted, backend);
  return { events: sorted, backend: savedBackend };
}

export function selectPublicEvents(events, query = {}) {
  const all = String(query.all || '') === '1' || query.all === true;
  const today = chicagoDate();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from || '') ? query.from : all ? '' : today;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(query.to || '') ? query.to : '';
  const category = String(query.category || '').trim();

  return events.filter((event) => {
    if (event.status === 'CANCELLED') return false;
    if (from && String(event.date) < from) return false;
    if (to && String(event.date) > to) return false;
    if (category && event.category !== category) return false;
    return true;
  });
}

export function selectIcsEvents(events, now = new Date()) {
  const cutoff = addDays(chicagoDate(now), -30);
  return events.filter((event) => {
    if (event.status === 'CANCELLED') return true;
    if (event.recurrence?.frequency) {
      if (event.recurrence.until && event.recurrence.until < cutoff) return false;
      return true;
    }
    return String(event.date) >= cutoff;
  });
}

export function expansionWindow(now = new Date()) {
  const today = chicagoDate(now);
  return {
    from: addDays(today, -45),
    to: addMonthsIso(today, 18),
    limit: 80,
  };
}

export function expandEvent(event, range = {}) {
  const recurrence = event?.recurrence?.frequency ? event.recurrence : null;
  const label = recurrenceLabel(event.date, recurrence);
  if (!recurrence) {
    return [{ ...event, seriesId: event.id, recurrence: null, recurrenceLabel: '' }];
  }
  const dates = occurrenceDates(event.date, recurrence, range);
  return dates.map((date) => {
    const parsed = parseTimeRange(event.time);
    return {
      ...event,
      id: `${event.id}__${date}`,
      seriesId: event.id,
      date,
      startAt: parsed.allDay ? null : minutesToLocal(date, parsed.startMin),
      endAt: parsed.allDay ? null : minutesToLocal(date, parsed.endMin),
      recurrence,
      recurrenceLabel: label,
    };
  });
}

export function expandEvents(events, range = {}) {
  return sortEvents(
    events.flatMap((event) => (event?.status === 'CANCELLED' ? [] : expandEvent(event, range)))
  );
}

export function toSeriesPublic(event, now = new Date()) {
  const today = chicagoDate(now);
  const recurrence = event.recurrence?.frequency ? event.recurrence : null;
  const base = toPublicEvent({
    ...event,
    seriesId: event.id,
    recurrence,
    recurrenceLabel: recurrenceLabel(event.date, recurrence),
  });
  if (!recurrence) return base;
  const [nextDate] = occurrenceDates(event.date, recurrence, {
    from: today,
    to: addMonthsIso(today, 18),
    limit: 1,
  });
  return { ...base, nextDate: nextDate || '' };
}

export function eventsForCards(events, now = new Date()) {
  const today = chicagoDate(now);
  const range = { from: today, to: addMonthsIso(today, 18), limit: 80 };
  const cards = [];
  for (const event of events) {
    if (event?.status === 'CANCELLED') continue;
    const occurrences = expandEvent(event, range);
    if (!occurrences.length) {
      cards.push(toPublicEvent({ ...event, seriesId: event.id }));
      continue;
    }
    for (const occurrence of occurrences) cards.push(toPublicEvent(occurrence));
    const next = occurrences[0];
    if (next.id !== event.id) cards.push(toPublicEvent({ ...next, id: event.id }));
  }
  return cards;
}

const HALL_TITLE = 'Banquet hall reserved';
const HALL_DESCRIPTION =
  'The banquet hall is booked for a private event. Clubroom events that night are listed separately.';

/** Match a Central Time calendar date. Do not derive the day from startAt or UTC. */
export function eventsOnCalendarDate(events, isoDate) {
  const day = String(isoDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
  return expandEvents(events, { from: day, to: day, limit: 40 })
    .filter((event) => event.date === day)
    .map((event) => ({
      title: event.title,
      time: event.time || 'All day',
      category: event.category,
    }));
}

export async function conflictsOnDate(isoDate) {
  const { events } = await loadCalendar();
  return eventsOnCalendarDate(events, isoDate);
}

export async function reserveHallForInquiry(inquiryId, eventDate, createdBy) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(eventDate || ''))) {
    const err = new Error('A hall rental needs a YYYY-MM-DD date before it can reserve the hall.');
    err.status = 400;
    throw err;
  }
  const externalId = externalIdOf(inquiryId);
  if (!externalId) {
    const err = new Error('Inquiry id is not valid.');
    err.status = 400;
    throw err;
  }
  const { events, backend } = await loadCalendar();
  const input = {
    title: HALL_TITLE,
    date: eventDate,
    time: 'All day',
    category: 'Hall Reserved',
    description: HALL_DESCRIPTION,
    source: 'manual',
    externalId,
    recurrence: null,
  };
  const index = events.findIndex((event) => event.externalId === externalId);
  if (index < 0) {
    const event = normalizeEvent(input, { createdBy });
    const saved = await persist([...events, event], backend);
    return { event, backend: saved.backend };
  }
  const wasCancelled = events[index].status === 'CANCELLED';
  const next = normalizeEvent(input, {
    createdBy,
    existing: { ...events[index], status: 'CONFIRMED' },
  });
  next.status = 'CONFIRMED';
  delete next.cancelledAt;
  if (wasCancelled) {
    next.sequence = Number(events[index].sequence || 0) + 1;
    next.updatedAt = new Date().toISOString();
  }
  const copy = events.slice();
  copy[index] = next;
  const saved = await persist(copy, backend);
  return { event: next, backend: saved.backend };
}

export async function releaseHallForInquiry(inquiryId) {
  const externalId = externalIdOf(inquiryId);
  if (!externalId) return { event: null };
  const { events } = await loadCalendar();
  const existing = events.find((event) => event.externalId === externalId && event.status !== 'CANCELLED');
  if (!existing) return { event: null };
  return cancelEvent(existing.id);
}

export async function createEvent(input, createdBy) {
  const { events, backend } = await loadCalendar();
  const event = normalizeEvent(input, { createdBy });
  const saved = await persist([...events, event], backend);
  return { event, backend: saved.backend };
}

export async function updateEvent(id, input, createdBy) {
  const { events, backend } = await loadCalendar();
  const index = events.findIndex((event) => event.id === id && event.status !== 'CANCELLED');
  if (index < 0) {
    const err = new Error('Event not found.');
    err.status = 404;
    throw err;
  }
  const next = normalizeEvent(input, { createdBy, existing: events[index] });
  const copy = events.slice();
  copy[index] = next;
  const saved = await persist(copy, backend);
  return { event: next, backend: saved.backend };
}

export async function cancelEvent(id) {
  const { events, backend } = await loadCalendar();
  const index = events.findIndex((event) => event.id === id && event.status !== 'CANCELLED');
  if (index < 0) {
    const err = new Error('Event not found.');
    err.status = 404;
    throw err;
  }
  const now = new Date().toISOString();
  const next = {
    ...events[index],
    status: 'CANCELLED',
    sequence: Number(events[index].sequence || 0) + 1,
    updatedAt: now,
    cancelledAt: now,
  };
  const copy = events.slice();
  copy[index] = next;
  const saved = await persist(copy, backend);
  return { event: next, backend: saved.backend };
}

export async function importEvents(rawEvents, { skipDuplicates = true, createdBy } = {}) {
  const { events, backend } = await loadCalendar();
  const activeKeys = new Set(
    events.filter((event) => event.status !== 'CANCELLED').map((event) => dupeKey(event))
  );
  const next = events.slice();
  let added = 0;
  let skipped = 0;

  for (const raw of rawEvents) {
    let event;
    try {
      event = normalizeEvent(raw, { createdBy });
    } catch {
      skipped += 1;
      continue;
    }
    const key = dupeKey(event);
    if (skipDuplicates && activeKeys.has(key)) {
      skipped += 1;
      continue;
    }
    activeKeys.add(key);
    next.push(event);
    added += 1;
  }

  const saved = await persist(next, backend);
  return { added, skipped, backend: saved.backend, count: saved.events.length };
}

export async function replaceGoogleEvents(rawEvents, createdBy = 'google-calendar') {
  const { events, backend } = await loadCalendar();
  const kept = events.filter((event) => event.source !== 'google');
  const next = kept.slice();
  let added = 0;
  for (const raw of rawEvents) {
    try {
      next.push(normalizeEvent({ ...raw, source: 'google' }, { createdBy, id: raw?.id }));
      added += 1;
    } catch {
      /* skip a feed row that is not a usable event */
    }
  }
  const saved = await persist(next, backend);
  return { added, backend: saved.backend, count: saved.events.length };
}

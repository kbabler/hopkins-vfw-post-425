import { randomUUID } from 'node:crypto';
import { isValidEmail, normalizeEmail } from './email-address.js';
import { jsonListStore } from './json-list-store.js';

const store = jsonListStore({
  kvKey: 'hopkins-vfw:newsletter-subscribers',
  envPath: 'NEWSLETTER_STORE_PATH',
  fileName: 'newsletter-subscribers.json',
  label: 'Newsletter',
});

function cleanName(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function sameRecord(row, next) {
  return (
    row?.id === next.id &&
    normalizeEmail(row?.email) === next.email &&
    cleanName(row?.name) === next.name &&
    (row?.status === 'unsubscribed' ? 'unsubscribed' : 'active') === next.status &&
    row?.unsubscribeToken === next.unsubscribeToken &&
    (row?.subscribedAt || row?.createdAt || '') === next.subscribedAt &&
    (row?.unsubscribedAt || null) === next.unsubscribedAt &&
    (row?.createdAt || row?.subscribedAt || '') === next.createdAt &&
    String(row?.source || 'site-signup').slice(0, 80) === next.source
  );
}

export function normalizeSubscriber(row, now = new Date().toISOString()) {
  const email = normalizeEmail(row?.email);
  const status = row?.status === 'unsubscribed' ? 'unsubscribed' : 'active';
  const subscribedAt = row?.subscribedAt || row?.createdAt || now;
  return {
    id: row?.id || randomUUID(),
    email,
    name: cleanName(row?.name),
    status,
    unsubscribeToken: row?.unsubscribeToken || randomUUID(),
    subscribedAt,
    unsubscribedAt: status === 'unsubscribed' ? row?.unsubscribedAt || subscribedAt : null,
    createdAt: row?.createdAt || subscribedAt,
    source: String(row?.source || 'site-signup').trim().slice(0, 80) || 'site-signup',
  };
}

export function toManagerSubscriber(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name || '',
    status: row.status,
    subscribedAt: row.subscribedAt,
    unsubscribedAt: row.unsubscribedAt,
    createdAt: row.createdAt,
    source: row.source || '',
  };
}

async function loadNormalized() {
  const { list, backend } = await store.load();
  let changed = false;
  const subscribers = list.map((row) => {
    const next = normalizeSubscriber(row);
    if (!sameRecord(row, next)) changed = true;
    return next;
  });
  if (changed) await store.save(subscribers);
  return { subscribers, backend };
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export async function listSubscribers() {
  const { subscribers, backend } = await loadNormalized();
  const sorted = [...subscribers].sort((a, b) =>
    String(b.subscribedAt || '').localeCompare(String(a.subscribedAt || ''))
  );
  const activeCount = sorted.filter((row) => row.status === 'active').length;
  return {
    subscribers: sorted,
    backend,
    activeCount,
    unsubscribedCount: sorted.length - activeCount,
  };
}

function findByEmail(subscribers, email) {
  const key = normalizeEmail(email);
  return subscribers.find((row) => row.email === key);
}

export async function subscribeEmail({ email, name, source, reactivate = true }) {
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) {
    throw httpError(400, 'Please enter a valid email address.');
  }
  const { subscribers, backend } = await loadNormalized();
  const existing = findByEmail(subscribers, normalized);
  const now = new Date().toISOString();
  if (existing && existing.status === 'active') {
    if (name && !existing.name) {
      existing.name = cleanName(name);
      await store.save(subscribers);
    }
    return { subscriber: existing, alreadySubscribed: true, reactivated: false, backend };
  }
  if (existing && existing.status === 'unsubscribed') {
    if (!reactivate) {
      return { subscriber: existing, alreadySubscribed: true, reactivated: false, backend };
    }
    existing.status = 'active';
    existing.unsubscribedAt = null;
    existing.subscribedAt = now;
    if (cleanName(name)) existing.name = cleanName(name);
    if (source) existing.source = String(source).trim().slice(0, 80);
    await store.save(subscribers);
    return { subscriber: existing, alreadySubscribed: false, reactivated: true, backend };
  }
  const subscriber = normalizeSubscriber({
    email: normalized,
    name,
    source: source || 'site-signup',
    status: 'active',
    subscribedAt: now,
    createdAt: now,
  });
  subscribers.push(subscriber);
  await store.save(subscribers);
  return { subscriber, alreadySubscribed: false, reactivated: false, backend };
}

export async function unsubscribeEmail(email) {
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) throw httpError(400, 'Valid email required.');
  const { subscribers, backend } = await loadNormalized();
  const existing = findByEmail(subscribers, normalized);
  if (!existing) throw httpError(404, 'Subscriber not found.');
  if (existing.status !== 'unsubscribed') {
    existing.status = 'unsubscribed';
    existing.unsubscribedAt = new Date().toISOString();
    await store.save(subscribers);
  }
  return { subscriber: existing, backend };
}

export async function unsubscribeByToken(token) {
  const key = String(token || '').trim();
  if (!key || key === 'preview' || key === 'test-preview') return { found: false };
  const { subscribers } = await loadNormalized();
  const existing = subscribers.find((row) => row.unsubscribeToken === key);
  if (!existing) return { found: false };
  if (existing.status !== 'unsubscribed') {
    existing.status = 'unsubscribed';
    existing.unsubscribedAt = new Date().toISOString();
    await store.save(subscribers);
  }
  return { found: true };
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const src = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else inQuotes = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ',') {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      if (row.some((value) => String(value).trim())) rows.push(row);
      row = [];
      continue;
    }
    cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    if (row.some((value) => String(value).trim())) rows.push(row);
  }
  return rows;
}

export async function importSubscribers(csv) {
  const text = String(csv || '');
  if (text.length > 1024 * 1024) throw httpError(400, 'CSV is too large.');
  const table = parseCsv(text);
  if (!table.length) throw httpError(400, 'CSV has no rows.');
  if (table.length > 5000) throw httpError(400, 'CSV has too many rows.');

  let start = 0;
  let nameIndex = 1;
  const header = table[0].map((value) => String(value || '').trim().toLowerCase());
  if (header[0] === 'email' || header[0] === 'e-mail') {
    start = 1;
    const found = header.indexOf('name');
    nameIndex = found === -1 ? -1 : found;
  }

  const { subscribers, backend } = await loadNormalized();
  const seen = new Set(subscribers.map((row) => row.email));
  let added = 0;
  let reactivated = 0;
  let skipped = 0;
  let invalid = 0;
  const invalidSamples = [];
  const now = new Date().toISOString();

  for (const cols of table.slice(start)) {
    const rawEmail = String(cols[0] || '').trim();
    if (!rawEmail) continue;
    const email = normalizeEmail(rawEmail);
    const name = nameIndex >= 0 ? cleanName(cols[nameIndex]) : '';
    if (!isValidEmail(email)) {
      invalid += 1;
      if (invalidSamples.length < 10) invalidSamples.push(rawEmail.slice(0, 120));
      continue;
    }
    const existing = findByEmail(subscribers, email);
    if (existing) {
      if (existing.status === 'unsubscribed') {
        existing.status = 'active';
        existing.unsubscribedAt = null;
        existing.subscribedAt = now;
        if (name) existing.name = name;
        existing.source = 'csv-import';
        reactivated += 1;
      } else {
        if (name && !existing.name) existing.name = name;
        skipped += 1;
      }
      seen.add(email);
      continue;
    }
    if (seen.has(email)) {
      skipped += 1;
      continue;
    }
    subscribers.push(
      normalizeSubscriber({
        email,
        name,
        source: 'csv-import',
        status: 'active',
        subscribedAt: now,
        createdAt: now,
      })
    );
    seen.add(email);
    added += 1;
  }

  await store.save(subscribers);
  return { added, reactivated, skipped, invalid, invalidSamples, backend };
}

export function activeRecipients(subscribers, alreadySent) {
  const sent = new Set((alreadySent || []).map((email) => normalizeEmail(email)));
  const invalidSkipped = [];
  const pending = [];
  for (const row of subscribers) {
    if (row.status !== 'active') continue;
    if (sent.has(row.email)) continue;
    if (!isValidEmail(row.email)) {
      invalidSkipped.push(row.email);
      continue;
    }
    pending.push(row);
  }
  return { pending, invalidSkipped };
}

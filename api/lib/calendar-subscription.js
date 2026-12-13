import fs from 'node:fs';
import path from 'node:path';
import { kvConfigured, kvGetRaw, kvSetRaw } from './kv.js';

const SUBSCRIPTION_KEY = 'hopkins-vfw:calendar-subscription';

function emptySubscription() {
  return { url: '', syncedAt: '', error: '', count: 0 };
}

function filePath() {
  if (process.env.CALENDAR_SUBSCRIPTION_PATH) return process.env.CALENDAR_SUBSCRIPTION_PATH;
  return path.join(process.cwd(), '.data', 'calendar-subscription.json');
}

function asSubscription(value) {
  if (!value || typeof value !== 'object') return emptySubscription();
  return {
    url: String(value.url || ''),
    syncedAt: String(value.syncedAt || ''),
    error: String(value.error || ''),
    count: Number(value.count || 0),
  };
}

export async function loadSubscription() {
  if (kvConfigured()) {
    const raw = await kvGetRaw(SUBSCRIPTION_KEY);
    if (raw == null || raw === '') return emptySubscription();
    try {
      return asSubscription(JSON.parse(raw));
    } catch {
      return emptySubscription();
    }
  }
  if (process.env.VERCEL) {
    const err = new Error(
      'Calendar store not configured. Link Vercel KV (KV_REST_API_URL + KV_REST_API_TOKEN) or see docs/operations.md.'
    );
    err.code = 'STORE_UNCONFIGURED';
    err.status = 503;
    throw err;
  }
  const stored = filePath();
  if (!fs.existsSync(stored)) return emptySubscription();
  try {
    return asSubscription(JSON.parse(fs.readFileSync(stored, 'utf8')));
  } catch {
    return emptySubscription();
  }
}

export async function saveSubscription(subscription) {
  const next = asSubscription(subscription);
  const body = JSON.stringify(next);
  if (kvConfigured()) {
    await kvSetRaw(SUBSCRIPTION_KEY, body);
    return next;
  }
  if (process.env.VERCEL) {
    const err = new Error(
      'Calendar store not configured. Link Vercel KV (KV_REST_API_URL + KV_REST_API_TOKEN) or see docs/operations.md.'
    );
    err.code = 'STORE_UNCONFIGURED';
    err.status = 503;
    throw err;
  }
  const stored = filePath();
  fs.mkdirSync(path.dirname(stored), { recursive: true });
  fs.writeFileSync(stored, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

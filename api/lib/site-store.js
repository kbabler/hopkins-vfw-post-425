import fs from 'node:fs';
import path from 'node:path';
import { kvConfigured, kvGetRaw, kvSetRaw } from './kv.js';

const SITE_KEY = 'hopkins-vfw:site-settings';
export const DEFAULT_FACEBOOK_URL = 'https://www.facebook.com/HopkinsVFWPost';

export const DEFAULT_SITE = {
  announcement: 'Welcome to Hopkins VFW Post 425! Open to Veterans, Families, and Community Guests.',
  mission:
    'Your local gathering place in Hopkins, MN — weekly meat raffles, taco nights, live music, hall rentals, and support for those who served.',
  address: '100 Shady Oak Rd, Hopkins, MN 55343',
  phone: '(952) 938-9916',
  hours: 'Mon - Thu: 12:00 PM – 10:00 PM\nFri - Sat: 11:00 AM – 12:00 AM\nSunday: 12:00 PM – 8:00 PM',
  facebookUrl: DEFAULT_FACEBOOK_URL,
  mapLat: 44.9224,
  mapLng: -93.4273,
};

function filePath() {
  if (process.env.SITE_STORE_PATH) return process.env.SITE_STORE_PATH;
  return path.join(process.cwd(), '.data', 'site-settings.json');
}

function clip(value, fallback, max) {
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  return text.slice(0, max);
}

function facebookUrl(value) {
  const text = String(value ?? '').trim();
  if (!text) return DEFAULT_FACEBOOK_URL;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return DEFAULT_FACEBOOK_URL;
    return url.toString().slice(0, 200);
  } catch {
    return DEFAULT_FACEBOOK_URL;
  }
}

export function normalizeSite(value) {
  const src = value && typeof value === 'object' ? value : {};
  const lat = Number(src.mapLat);
  const lng = Number(src.mapLng);
  return {
    announcement: clip(src.announcement, DEFAULT_SITE.announcement, 280),
    mission: clip(src.mission, DEFAULT_SITE.mission, 500),
    address: clip(src.address, DEFAULT_SITE.address, 160),
    phone: clip(src.phone, DEFAULT_SITE.phone, 40),
    hours: clip(src.hours, DEFAULT_SITE.hours, 500),
    facebookUrl: facebookUrl(src.facebookUrl),
    mapLat: Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : DEFAULT_SITE.mapLat,
    mapLng: Number.isFinite(lng) && lng >= -180 && lng <= 180 ? lng : DEFAULT_SITE.mapLng,
  };
}

function unconfigured() {
  const err = new Error(
    'Site store not configured. Link Vercel KV (KV_REST_API_URL + KV_REST_API_TOKEN) or see docs/operations.md.'
  );
  err.code = 'STORE_UNCONFIGURED';
  err.status = 503;
  return err;
}

async function readStored() {
  if (kvConfigured()) {
    const raw = await kvGetRaw(SITE_KEY);
    if (raw == null || raw === '') return { missing: true, site: null };
    try {
      return { missing: false, site: normalizeSite(JSON.parse(raw)) };
    } catch {
      return { missing: false, site: { ...DEFAULT_SITE } };
    }
  }
  if (process.env.VERCEL) throw unconfigured();
  const stored = filePath();
  if (!fs.existsSync(stored)) return { missing: true, site: null };
  try {
    return { missing: false, site: normalizeSite(JSON.parse(fs.readFileSync(stored, 'utf8'))) };
  } catch {
    return { missing: false, site: { ...DEFAULT_SITE } };
  }
}

async function writeStored(site) {
  const body = JSON.stringify(site);
  if (kvConfigured()) {
    await kvSetRaw(SITE_KEY, body);
    return;
  }
  if (process.env.VERCEL) throw unconfigured();
  const stored = filePath();
  fs.mkdirSync(path.dirname(stored), { recursive: true });
  fs.writeFileSync(stored, JSON.stringify(site, null, 2), 'utf8');
}

export async function loadSite() {
  const stored = await readStored();
  if (!stored.missing && stored.site) return stored.site;
  const site = { ...DEFAULT_SITE };
  await writeStored(site);
  return site;
}

export async function saveSite(input) {
  const site = normalizeSite(input);
  await writeStored(site);
  return site;
}

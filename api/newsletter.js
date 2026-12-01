// Vercel Serverless Function: /api/newsletter
// POST — public subscribe
// GET  — list subscribers (requires NEWSLETTER_ADMIN_TOKEN)
// DELETE — remove one email (requires NEWSLETTER_ADMIN_TOKEN)
//
// Durable store (prefer Vercel KV / Upstash REST):
//   KV_REST_API_URL, KV_REST_API_TOKEN
// Admin list/export auth (transferable; set in Vercel, never commit):
//   NEWSLETTER_ADMIN_TOKEN
// Local/dev fallback when KV unset:
//   JSON file at NEWSLETTER_STORE_PATH (default .data/newsletter-subscribers.json)

import fs from 'node:fs';
import path from 'node:path';

const STORE_KEY = 'hopkins-vfw:newsletter-subscribers';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeEmail(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function resolveAdminToken() {
  if (Object.prototype.hasOwnProperty.call(process.env, 'NEWSLETTER_ADMIN_TOKEN')) {
    return String(process.env.NEWSLETTER_ADMIN_TOKEN || '').trim();
  }
  // Local-only default so managers can list/export without Vercel KV during smoke tests.
  if (!process.env.VERCEL) return 'local-dev-token';
  return '';
}

function requireAdmin(req) {
  const expected = resolveAdminToken();
  if (!expected) {
    return {
      ok: false,
      status: 503,
      error:
        'Subscriber list API is not configured. Set NEWSLETTER_ADMIN_TOKEN in Vercel env.',
    };
  }
  const header = String(req.headers?.authorization || req.headers?.Authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  const provided = match ? match[1].trim() : '';
  if (!provided || provided !== expected) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }
  return { ok: true };
}

function fileStorePath() {
  const configured = process.env.NEWSLETTER_STORE_PATH;
  if (configured) return configured;
  return path.join(process.cwd(), '.data', 'newsletter-subscribers.json');
}

function readFileStore() {
  const filePath = fileStorePath();
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFileStore(list) {
  const filePath = fileStorePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(list, null, 2), 'utf8');
}

function kvConfigured() {
  return Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
}

async function kvCommand(command) {
  const base = process.env.KV_REST_API_URL.replace(/\/$/, '');
  const res = await fetch(base, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`KV command failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return res.json();
}

async function loadSubscribers() {
  if (kvConfigured()) {
    const data = await kvCommand(['GET', STORE_KEY]);
    if (!data?.result) return [];
    try {
      const parsed = JSON.parse(data.result);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  if (process.env.VERCEL) {
    const err = new Error(
      'Newsletter store not configured. Link Vercel KV (KV_REST_API_URL + KV_REST_API_TOKEN) or see docs/operations.md.'
    );
    err.code = 'STORE_UNCONFIGURED';
    throw err;
  }

  return readFileStore();
}

async function saveSubscribers(list) {
  if (kvConfigured()) {
    await kvCommand(['SET', STORE_KEY, JSON.stringify(list)]);
    return { backend: 'vercel-kv' };
  }

  if (process.env.VERCEL) {
    const err = new Error(
      'Newsletter store not configured. Link Vercel KV (KV_REST_API_URL + KV_REST_API_TOKEN).'
    );
    err.code = 'STORE_UNCONFIGURED';
    throw err;
  }

  writeFileStore(list);
  return { backend: 'local-file' };
}

function sortSubscribers(list) {
  return [...list].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export default async function handler(req, res) {
  try {
    if (req.method === 'POST') {
      const email = normalizeEmail(req.body?.email);
      const source = String(req.body?.source || 'site-signup').trim().slice(0, 80);

      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }

      const list = await loadSubscribers();
      const existing = list.find((row) => normalizeEmail(row.email) === email);
      if (existing) {
        return res.status(200).json({
          ok: true,
          alreadySubscribed: true,
          message: 'You are already on the Post 425 newsletter list.',
        });
      }

      list.push({
        email,
        createdAt: new Date().toISOString(),
        source: source || 'site-signup',
      });
      const saved = await saveSubscribers(list);

      return res.status(201).json({
        ok: true,
        alreadySubscribed: false,
        message: 'Thanks — you are signed up for the Hopkins VFW Post 425 newsletter.',
        backend: saved.backend,
      });
    }

    if (req.method === 'GET') {
      const auth = requireAdmin(req);
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

      const list = sortSubscribers(await loadSubscribers());
      return res.status(200).json({
        ok: true,
        count: list.length,
        subscribers: list,
        backend: kvConfigured() ? 'vercel-kv' : process.env.VERCEL ? 'unconfigured' : 'local-file',
      });
    }

    if (req.method === 'DELETE') {
      const auth = requireAdmin(req);
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

      const email = normalizeEmail(req.body?.email || req.query?.email);
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Valid email required.' });
      }

      const list = await loadSubscribers();
      const next = list.filter((row) => normalizeEmail(row.email) !== email);
      if (next.length === list.length) {
        return res.status(404).json({ error: 'Subscriber not found.' });
      }
      const saved = await saveSubscribers(next);
      return res.status(200).json({
        ok: true,
        removed: email,
        count: next.length,
        backend: saved.backend,
      });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('newsletter API error:', err);
    if (err?.code === 'STORE_UNCONFIGURED') {
      return res.status(503).json({ error: err.message });
    }
    return res.status(500).json({
      error: 'Could not process newsletter request.',
      detail: escapeHtml(err?.message || 'unknown'),
    });
  }
}

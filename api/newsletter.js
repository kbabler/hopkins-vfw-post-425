// Vercel Serverless Function: /api/newsletter
// POST — public subscribe
// GET  — list subscribers (requires site admin bearer token)
// DELETE — remove one email (requires site admin bearer token)
//
// Durable store (prefer Vercel KV / Upstash REST):
//   KV_REST_API_URL, KV_REST_API_TOKEN
// Admin list/export auth (transferable; set in Vercel, never commit):
//   SITE_ADMIN_TOKEN, falling back to NEWSLETTER_ADMIN_TOKEN
// Local/dev fallback when KV unset:
//   JSON file at NEWSLETTER_STORE_PATH (default .data/newsletter-subscribers.json)
// Optional signup alert (no email when unset):
//   POST_ALERT_NEWSLETTER

import fs from 'node:fs';
import path from 'node:path';
import { requireAdmin } from './lib/admin.js';
import { kvConfigured, kvGetRaw, kvSetRaw } from './lib/kv.js';
import { resolveAlertRecipients, sendResend } from './lib/mail.js';
import { isHoneypot, rateLimit } from './lib/rate-limit.js';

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

async function loadSubscribers() {
  if (kvConfigured()) {
    const raw = await kvGetRaw(STORE_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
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
    await kvSetRaw(STORE_KEY, JSON.stringify(list));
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

async function maybeSendSignupAlert(email) {
  const recipients = resolveAlertRecipients('Newsletter');
  if (!recipients.length) return 'off';
  try {
    const result = await sendResend({
      to: recipients,
      subject: '[Post 425] Newsletter signup',
      html: `<p>A new newsletter signup on the Hopkins VFW Post 425 website:</p><p><strong>${escapeHtml(email)}</strong></p>`,
    });
    return result.skipped ? 'skipped' : 'sent';
  } catch (err) {
    console.error('Newsletter signup alert failed:', err);
    return 'failed';
  }
}

export default async function handler(req, res) {
  try {
    if (req.method === 'POST') {
      const limited = rateLimit(req, 'newsletter');
      if (!limited.ok) return res.status(limited.status).json({ error: limited.error });

      if (isHoneypot(req.body)) {
        return res.status(200).json({
          ok: true,
          alreadySubscribed: false,
          message: 'Thanks — you are signed up for the Hopkins VFW Post 425 newsletter.',
        });
      }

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
      const alert = await maybeSendSignupAlert(email);

      return res.status(201).json({
        ok: true,
        alreadySubscribed: false,
        message: 'Thanks — you are signed up for the Hopkins VFW Post 425 newsletter.',
        backend: saved.backend,
        alert,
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

// Resend inbound webhook: /api/inbound-email
// Receiving stores the message for 30 days. This route only forwards it.
// A daily quota error returns 503 so Resend retries the webhook through midnight UTC.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { escapeHtml } from './lib/email-render.js';
import { resolveAlertRecipients, sendResend } from './lib/mail.js';

function webhookSecret() {
  return String(process.env.RESEND_WEBHOOK_SECRET || '').trim();
}

function header(req, name) {
  const headers = req.headers || {};
  return String(headers[name] || headers[name.toLowerCase()] || '').trim();
}

function verifyWebhook(rawBody, req) {
  const secret = webhookSecret();
  if (!secret) return { ok: !process.env.VERCEL, reason: process.env.VERCEL ? 'missing-secret' : 'dev' };
  if (!rawBody) return { ok: false, reason: 'missing-body' };
  const id = header(req, 'svix-id');
  const timestamp = header(req, 'svix-timestamp');
  const signature = header(req, 'svix-signature');
  if (!id || !timestamp || !signature) return { ok: false, reason: 'missing-signature' };
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 5 * 60) return { ok: false, reason: 'stale' };
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const signed = `${id}.${timestamp}.${Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody)}`;
  const expected = createHmac('sha256', key).update(signed).digest('base64');
  const match = signature.split(' ').some((part) => {
    const value = part.startsWith('v1,') ? part.slice(3) : '';
    if (!value) return false;
    const left = Buffer.from(value);
    const right = Buffer.from(expected);
    return left.length === right.length && timingSafeEqual(left, right);
  });
  return { ok: match, reason: match ? 'ok' : 'bad-signature' };
}

function emailIdFrom(body) {
  const data = body?.data || {};
  return String(data.email_id || data.email?.id || body?.email_id || '').trim();
}

async function loadReceivedEmail(emailId) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    const err = new Error('RESEND_API_KEY is not set.');
    err.status = process.env.VERCEL ? 503 : 200;
    err.code = process.env.VERCEL ? 'RESEND_UNCONFIGURED' : 'SKIPPED';
    throw err;
  }
  const response = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!response.ok) {
    const text = await response.text();
    console.error('Resend receiving error:', text.slice(0, 300));
    const err = new Error('Could not load the received email.');
    err.status = response.status === 429 ? 503 : 502;
    if (response.status === 429) err.code = 'RESEND_QUOTA';
    throw err;
  }
  return response.json();
}

function senderAddress(value) {
  const text = String(value || '');
  const match = text.match(/<([^>]+)>/);
  return (match ? match[1] : text).trim();
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const check = verifyWebhook(req.rawBody, req);
  if (!check.ok) {
    const status = check.reason === 'missing-secret' ? 503 : 401;
    return res.status(status).json({ error: 'Inbound webhook was not accepted.' });
  }

  const body = req.body || {};
  if (body.type && body.type !== 'email.received') {
    return res.status(200).json({ ok: true, ignored: body.type });
  }

  const emailId = emailIdFrom(body);
  if (!emailId) return res.status(400).json({ error: 'Received email id is missing.' });

  try {
    const message = await loadReceivedEmail(emailId);
    const recipients = resolveAlertRecipients('Inbound');
    if (!recipients.length) {
      return res.status(503).json({ error: 'No officer inbox is configured for inbound mail.' });
    }
    const from = senderAddress(message.from);
    const subject = String(message.subject || 'Post 425 message').slice(0, 200);
    const html = message.html
      ? `<p style="font-family:Georgia,serif;">Forwarded from ${escapeHtml(from || 'unknown sender')}</p><hr>${message.html}`
      : `<p style="font-family:Georgia,serif;">Forwarded from ${escapeHtml(from || 'unknown sender')}</p><pre>${escapeHtml(message.text || '')}</pre>`;
    const result = await sendResend({
      to: recipients,
      replyTo: from.includes('@') ? from : undefined,
      subject: `Fwd: ${subject}`,
      html,
      text: `Forwarded from ${from}\n\n${message.text || ''}`,
    });
    if (result.skipped) {
      return res.status(process.env.VERCEL ? 503 : 200).json({ ok: true, skipped: true });
    }
    return res.status(200).json({ ok: true, id: result.id });
  } catch (err) {
    console.error('inbound forward error:', err);
    if (err?.code === 'SKIPPED') return res.status(200).json({ ok: true, skipped: true });
    if (err?.code === 'RESEND_QUOTA') {
      return res.status(503).json({
        error: 'Resend daily quota is used up. Retry after midnight UTC.',
      });
    }
    const status = err?.status === 503 ? 503 : err?.status && err.status >= 400 && err.status < 600 ? err.status : 502;
    return res.status(status).json({
      error: status === 503 ? 'Inbound forward is temporarily unavailable.' : 'Could not forward that email.',
    });
  }
}

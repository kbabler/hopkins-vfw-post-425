// Resend inbound webhook: /api/inbound-email
// Receiving stores the message for 30 days. This route forwards it by roster alias.
// A daily quota error returns 503 so Resend retries the webhook through midnight UTC.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { escapeHtml } from './lib/email-render.js';
import { appendRoutingLog, resolveInboundLocals } from './lib/mail-routing.js';
import { fetchReceivedEmail, sendResend } from './lib/mail.js';
import {
  addressFromHeader,
  inboundDomain,
  isLoopSender,
  postLocalParts,
  routerFromAddress,
} from './lib/post-alias.js';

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

function forwardMessage({ aliases, from, html, text }) {
  const domain = inboundDomain();
  const label = aliases.map((alias) => `${alias}@${domain}`).join(', ');
  const banner = `Forwarded from ${label} • Original sender: ${from || 'unknown sender'}`;
  const safeBanner = escapeHtml(banner);
  const bodyHtml = html
    ? String(html)
    : `<pre>${escapeHtml(text || '')}</pre>`;
  return {
    html: `<p style="font-family:Georgia,serif;">${safeBanner}</p><hr>${bodyHtml}`,
    text: `${banner}\n\n${text || ''}`,
  };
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
    return res.status(200).json({ ok: true, ignored: true });
  }

  const emailId = emailIdFrom(body);
  if (!emailId) return res.status(400).json({ error: 'Received email id is missing.' });

  const hintedFrom = addressFromHeader(body.data?.from || body.from);
  const hintedSubject = String(body.data?.subject || body.subject || '').slice(0, 200);
  if (hintedFrom && isLoopSender(hintedFrom)) {
    const hintedLocals = postLocalParts([body.data?.to, body.data?.cc, body.data?.bcc, body.to, body.cc]);
    try {
      await appendRoutingLog({
        alias: hintedLocals.join(', '),
        from: hintedFrom,
        subject: hintedSubject,
        forwardedTo: [],
        status: 'skipped-loop',
      });
    } catch (logErr) {
      console.error('inbound log error:', logErr);
    }
    return res.status(200).json({ ok: true, skipped: 'skipped-loop' });
  }

  try {
    const message = await fetchReceivedEmail(emailId);
    const from = addressFromHeader(message.from);
    const subject = String(message.subject || hintedSubject || 'Post 425 message').slice(0, 200);
    const locals = postLocalParts([message.to, message.cc, message.bcc, body.data?.to, body.data?.cc, body.data?.bcc]);
    const aliasLabel = locals.join(', ');

    if (isLoopSender(from)) {
      await appendRoutingLog({
        alias: aliasLabel,
        from,
        subject,
        forwardedTo: [],
        status: 'skipped-loop',
      });
      return res.status(200).json({ ok: true, skipped: 'skipped-loop' });
    }

    const route = await resolveInboundLocals(locals);
    if (route.empty || !route.recipients.length) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const rendered = forwardMessage({
      aliases: route.aliases,
      from,
      html: message.html,
      text: message.text,
    });
    const result = await sendResend({
      from: routerFromAddress(),
      to: route.recipients,
      replyTo: from.includes('@') ? from : undefined,
      subject: `[${route.aliases.join(', ')}] ${subject}`,
      html: rendered.html,
      text: rendered.text,
    });
    if (result.skipped) {
      return res.status(process.env.VERCEL ? 503 : 200).json({ ok: true, skipped: true });
    }
    try {
      await appendRoutingLog({
        alias: route.aliases.join(', '),
        from,
        subject,
        forwardedTo: route.recipients,
        status: route.catchAll ? 'catchall' : 'forwarded',
      });
    } catch (logErr) {
      console.error('inbound log error:', logErr);
    }
    return res.status(200).json({ ok: true, id: result.id, forwardedTo: route.recipients });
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

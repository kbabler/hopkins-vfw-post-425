// Vercel Serverless Function: /api/newsletter
// POST — public subscribe, or Bearer add/import when action is set
// GET  — list subscribers (newsletter capability)
// DELETE — mark one email unsubscribed (newsletter capability)

import { requireNewsletter } from './lib/access.js';
import { escapeHtml } from './lib/email-render.js';
import { resolveAlertRecipients, sendResend } from './lib/mail.js';
import { isHoneypot, rateLimit } from './lib/rate-limit.js';
import {
  importSubscribers,
  listSubscribers,
  subscribeEmail,
  toManagerSubscriber,
  unsubscribeEmail,
} from './lib/subscribers.js';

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

function storeError(res, err) {
  console.error('newsletter API error:', err);
  if (err?.code === 'STORE_UNCONFIGURED') return res.status(503).json({ error: err.message });
  const status = err?.status || 500;
  if (status >= 500) return res.status(500).json({ error: 'Could not process newsletter request.' });
  return res.status(status).json({ error: err.message || 'Could not process newsletter request.' });
}

export default async function handler(req, res) {
  try {
    if (req.method === 'POST') {
      const action = String(req.body?.action || '').trim();
      if (action === 'add' || action === 'import') {
        const auth = await requireNewsletter(req);
        if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
        if (action === 'import') {
          const result = await importSubscribers(req.body?.csv);
          return res.status(200).json({ ok: true, ...result });
        }
        const result = await subscribeEmail({
          email: req.body?.email,
          name: req.body?.name,
          source: 'manager',
        });
        return res.status(result.alreadySubscribed ? 200 : 201).json({
          ok: true,
          alreadySubscribed: result.alreadySubscribed,
          reactivated: result.reactivated,
          subscriber: toManagerSubscriber(result.subscriber),
          backend: result.backend,
        });
      }

      const limited = rateLimit(req, 'newsletter');
      if (!limited.ok) return res.status(limited.status).json({ error: limited.error });

      if (isHoneypot(req.body)) {
        return res.status(200).json({
          ok: true,
          alreadySubscribed: false,
          message: 'Thanks — you are signed up for the Hopkins VFW Post 425 newsletter.',
        });
      }

      const result = await subscribeEmail({
        email: req.body?.email,
        source: req.body?.source || 'site-signup',
      });
      if (result.alreadySubscribed) {
        return res.status(200).json({
          ok: true,
          alreadySubscribed: true,
          message: 'You are already on the Post 425 newsletter list.',
        });
      }
      const alert = await maybeSendSignupAlert(result.subscriber.email);
      return res.status(201).json({
        ok: true,
        alreadySubscribed: false,
        message: 'Thanks — you are signed up for the Hopkins VFW Post 425 newsletter.',
        backend: result.backend,
        alert,
      });
    }

    if (req.method === 'GET') {
      const auth = await requireNewsletter(req);
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
      const { subscribers, backend, activeCount, unsubscribedCount } = await listSubscribers();
      return res.status(200).json({
        ok: true,
        count: subscribers.length,
        activeCount,
        unsubscribedCount,
        subscribers: subscribers.map(toManagerSubscriber),
        backend,
      });
    }

    if (req.method === 'DELETE') {
      const auth = await requireNewsletter(req);
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
      const result = await unsubscribeEmail(req.body?.email || req.query?.email);
      return res.status(200).json({
        ok: true,
        unsubscribed: result.subscriber.email,
        backend: result.backend,
      });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return storeError(res, err);
  }
}

import { createHash } from 'node:crypto';
import { requireNewsletter } from './lib/access.js';
import { loadCalendar, toPublicEvent } from './lib/calendar-store.js';
import { isValidEmail, normalizeEmail } from './lib/email-address.js';
import { renderNewsletterEmail, requestOrigin } from './lib/email-render.js';
import { readBody, sendError } from './lib/http.js';
import {
  acquireSendLock,
  bumpSendAttempt,
  getIssue,
  recordSend,
  releaseSendLock,
} from './lib/issues-store.js';
import { fromIsOnboarding, parseEmailList, sendResend, sendResendBatch } from './lib/mail.js';
import { activeRecipients, listSubscribers } from './lib/subscribers.js';

/** Leave 20 of Resend's 100/day free quota for hall alerts and inbound forwards. */
const BATCH_LIMIT = 80;

function unsubHeaders(url) {
  return {
    'List-Unsubscribe': `<${url}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

async function calendarEvents() {
  try {
    const { events } = await loadCalendar();
    return events.filter((event) => event.status !== 'CANCELLED').map(toPublicEvent);
  } catch (err) {
    console.error('newsletter send calendar:', err);
    return [];
  }
}

function testRecipient(auth) {
  if (isValidEmail(auth.email)) return normalizeEmail(auth.email);
  const allow = parseEmailList(process.env.MANAGER_EMAIL_ALLOWLIST || '');
  return allow.map((email) => normalizeEmail(email)).find((email) => isValidEmail(email)) || '';
}

function invalidPayload(invalidSkipped) {
  return {
    invalidSkipped: invalidSkipped.slice(0, 20),
    invalidSkippedCount: invalidSkipped.length,
  };
}

export default async function handler(req, res) {
  let lockedId = '';
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await requireNewsletter(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    const body = readBody(req);
    const mode = body.mode === 'test' ? 'test' : body.mode === 'send' ? 'send' : '';
    if (!mode) return res.status(400).json({ error: 'mode must be test or send.' });

    const issue = await getIssue(String(body.id || '').trim());
    if (!issue) return res.status(404).json({ error: 'Issue not found.' });
    if (!String(issue.subject || '').trim()) {
      return res.status(400).json({ error: 'Add a subject before sending.' });
    }

    const origin = requestOrigin(req);
    const events = await calendarEvents();
    const address = String(body.address || '').trim();

    if (mode === 'test') {
      const to = testRecipient(auth);
      if (!to) return res.status(400).json({ error: 'Sign in with your email to send a test.' });
      const unsubscribeUrl = `${origin}/api/unsubscribe?token=test-preview`;
      const rendered = renderNewsletterEmail({
        subject: issue.subject,
        preheader: issue.preheader,
        bodyMarkdown: issue.bodyMarkdown,
        events,
        address,
        unsubscribeUrl,
        origin,
      });
      const result = await sendResend({
        to: [to],
        subject: `[Test] ${rendered.subject}`,
        html: rendered.html,
        text: rendered.plain,
        headers: unsubHeaders(unsubscribeUrl),
      });
      return res.status(200).json({
        ok: true,
        mode: 'test',
        skipped: Boolean(result.skipped),
        to,
        warning: fromIsOnboarding()
          ? 'The From address is still onboarding@resend.dev, so this test only arrives at the Resend account email.'
          : '',
      });
    }

    if (fromIsOnboarding()) {
      return res.status(409).json({
        error:
          'Verify vfwpost425.org in Resend and set RESEND_FROM_EMAIL before sending to members. Use Send test until then.',
      });
    }

    const locked = await acquireSendLock(issue.id);
    if (!locked) {
      return res.status(409).json({
        error: 'A send is already running for this issue. Wait a moment and try again.',
      });
    }
    lockedId = issue.id;

    const fresh = await getIssue(issue.id);
    if (!fresh) return res.status(404).json({ error: 'Issue not found.' });
    if (fresh.status === 'sent') {
      return res.status(409).json({ error: 'This issue was already sent. Duplicate it to send again.' });
    }

    const { subscribers } = await listSubscribers();
    const { pending, invalidSkipped } = activeRecipients(subscribers, fresh.sentEmails);
    if (!pending.length) {
      let status = fresh.status;
      if ((fresh.sentEmails || []).length) {
        const updated = await recordSend(fresh.id, {
          emails: [],
          remaining: 0,
          attempt: fresh.sendAttempt || 0,
          receipt: fresh.lastSendReceipt || null,
        });
        status = updated.status;
      }
      return res.status(200).json({
        ok: true,
        mode: 'send',
        skipped: false,
        sentCount: 0,
        failedCount: 0,
        remaining: 0,
        status,
        ...invalidPayload(invalidSkipped),
      });
    }

    const batch = pending.slice(0, BATCH_LIMIT);
    const remaining = pending.length - batch.length;
    const attempt = Number(fresh.sendAttempt || 0);
    const idempotencyKey = createHash('sha256')
      .update(`${fresh.id}:${attempt}:${batch.map((row) => row.email).join(',')}`)
      .digest('hex');

    const messages = batch.map((row) => {
      const unsubscribeUrl = `${origin}/api/unsubscribe?token=${encodeURIComponent(row.unsubscribeToken)}`;
      const rendered = renderNewsletterEmail({
        subject: fresh.subject,
        preheader: fresh.preheader,
        bodyMarkdown: fresh.bodyMarkdown,
        events,
        address,
        unsubscribeUrl,
        origin,
      });
      return {
        to: row.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.plain,
        headers: unsubHeaders(unsubscribeUrl),
      };
    });

    let result;
    try {
      result = await sendResendBatch(messages, { idempotencyKey });
    } catch (err) {
      await bumpSendAttempt(fresh.id);
      throw err;
    }

    if (result.skipped) {
      return res.status(200).json({
        ok: true,
        mode: 'send',
        skipped: true,
        sentCount: 0,
        failedCount: 0,
        remaining: pending.length,
        status: fresh.status,
        ...invalidPayload(invalidSkipped),
        error: 'Resend is not configured, so nothing was sent.',
      });
    }

    const updated = await recordSend(fresh.id, {
      emails: batch.map((row) => row.email),
      remaining,
      attempt,
      receipt: { idempotencyKey, sentCount: batch.length, at: new Date().toISOString() },
    });

    return res.status(200).json({
      ok: true,
      mode: 'send',
      skipped: false,
      sentCount: batch.length,
      failedCount: 0,
      remaining,
      status: updated.status,
      recipientCount: updated.recipientCount,
      ...invalidPayload(invalidSkipped),
    });
  } catch (err) {
    if (err?.code === 'RESEND_QUOTA') {
      return res.status(503).json({
        error: 'Resend’s daily email limit is used up. Send the rest after midnight UTC.',
      });
    }
    return sendError(res, err, 'Could not send the newsletter.');
  } finally {
    if (lockedId) await releaseSendLock(lockedId);
  }
}

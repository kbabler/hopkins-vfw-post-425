// Vercel Serverless Function: /api/notify
// Sends an email alert via Resend for Hall Rental or Membership inquiries.
// Env (Vercel dashboard — transferable, no code change):
//   RESEND_API_KEY, RESEND_FROM_EMAIL
//   POST_ALERT_EMAIL, POST_ALERT_ADDITIONAL_EMAILS
//   POST_ALERT_HALL_RENTAL, POST_ALERT_MEMBERSHIP, POST_ALERT_ALWAYS
//   NOTIFY_RATE_LIMIT_PER_IP

import { conflictsOnDate } from './lib/calendar-store.js';
import { addInquiry } from './lib/inquiry-store.js';
import { alwaysAlertRecipients, parseEmailList, resolveAlertRecipients, sendResend } from './lib/mail.js';
import { inquiryAlertEmails, loadRosterDocument } from './lib/roster-store.js';
import { isHoneypot, rateLimit } from './lib/rate-limit.js';

async function alertRecipients(type) {
  if (type !== 'Hall Rental' && type !== 'Membership') return resolveAlertRecipients(type);
  let fromRoster = [];
  try {
    fromRoster = inquiryAlertEmails(await loadRosterDocument(), type);
  } catch (err) {
    if (err?.code !== 'STORE_UNCONFIGURED') console.error(err);
  }
  if (!fromRoster.length) return resolveAlertRecipients(type);
  return parseEmailList([...fromRoster, ...alwaysAlertRecipients()].join(','));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const limited = rateLimit(req, 'notify');
  if (!limited.ok) return res.status(limited.status).json({ error: limited.error });

  const body = req.body || {};
  if (isHoneypot(body)) {
    return res.status(200).json({ ok: true, skipped: true });
  }

  const {
    type,
    name,
    email,
    phone,
    eventDate,
    guests,
    eventType,
    membershipType,
    serviceDetails,
    notes,
  } = body;

  if (!name || !email || !type) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (type !== 'Hall Rental' && type !== 'Membership') {
    return res.status(400).json({ error: 'Inquiry type must be Hall Rental or Membership.' });
  }

  let savedInquiry = null;
  try {
    const created = await addInquiry(body);
    savedInquiry = created.inquiry;
  } catch (err) {
    if (err?.code !== 'STORE_UNCONFIGURED') console.error(err);
  }

  let conflicts = [];
  if (type === 'Hall Rental' && /^\d{4}-\d{2}-\d{2}$/.test(String(eventDate || ''))) {
    try {
      conflicts = await conflictsOnDate(String(eventDate));
    } catch (err) {
      if (err?.code !== 'STORE_UNCONFIGURED') console.error(err);
    }
  }

  const TO_EMAILS = await alertRecipients(type);

  const safe = {
    type: escapeHtml(type),
    name: escapeHtml(name),
    email: escapeHtml(email),
    phone: escapeHtml(phone),
    eventDate: escapeHtml(eventDate),
    guests: escapeHtml(guests),
    eventType: escapeHtml(eventType),
    membershipType: escapeHtml(membershipType),
    serviceDetails: escapeHtml(serviceDetails),
    notes: escapeHtml(notes).replace(/\n/g, '<br/>'),
    conflicts: conflicts
      .map((item) => `${escapeHtml(item.title)} (${escapeHtml(item.time || 'All day')})`)
      .join('; '),
  };

  const detailsBlock =
    type === 'Hall Rental'
      ? `
            <p><strong>Preferred Event Date:</strong> ${safe.eventDate || 'TBD'}</p>
            <p><strong>Estimated Guests:</strong> ${safe.guests || 'N/A'}</p>
            <p><strong>Event Type:</strong> ${safe.eventType || 'General Event'}</p>
          `
      : `
            <p><strong>Membership Category:</strong> ${safe.membershipType || 'Veteran'}</p>
            <p><strong>Branch / Eligibility:</strong> ${safe.serviceDetails || 'Not specified'}</p>
          `;

  const htmlBody = `
        <div style="font-family: 'PT Serif', Georgia, 'Times New Roman', serif; max-width: 600px; margin: 0 auto; border: 1px solid #C6C8CA; overflow: hidden;">
            <div style="background-color: #231F20; color: #ffffff; padding: 16px 24px; border-bottom: 4px solid #A79055;">
                <h2 style="margin: 0; font-size: 18px; font-family: Roboto, Arial, Helvetica, sans-serif;">New ${safe.type} Inquiry — Hopkins VFW Post 425</h2>
            </div>
            <div style="padding: 20px 24px; color: #231F20; line-height: 1.5; font-family: Roboto, Arial, Helvetica, sans-serif;">
                <p><strong>Name:</strong> ${safe.name}</p>
                <p><strong>Email:</strong> <a href="mailto:${safe.email}">${safe.email}</a></p>
                <p><strong>Phone:</strong> <a href="tel:${safe.phone}">${safe.phone || 'N/A'}</a></p>
                <hr style="border: none; border-top: 1px solid #C6C8CA; margin: 16px 0;" />
                ${detailsBlock}
                ${safe.conflicts ? `<p><strong>Already on the calendar that day:</strong> ${safe.conflicts}</p>` : ''}
                ${notes ? `<p><strong>Notes:</strong><br/>${safe.notes}</p>` : ''}
                <p style="margin-top: 20px; font-size: 12px; letter-spacing: 0.08em; color: #A79055; font-weight: 700;">NO ONE DOES MORE FOR VETERANS</p>
            </div>
        </div>
    `;

  try {
    const result = await sendResend({
      to: TO_EMAILS,
      replyTo: email,
      subject: `[Post 425] New ${type} Inquiry from ${name}`,
      html: htmlBody,
    });
    const payload = {
      ok: true,
      saved: Boolean(savedInquiry),
      inquiryId: savedInquiry?.id || '',
      conflicts,
    };
    if (result.skipped) {
      console.warn('RESEND_API_KEY not configured; skipping email alert.');
      return res.status(200).json({ ...payload, skipped: true });
    }
    return res.status(200).json({ ...payload, id: result.id });
  } catch (err) {
    console.error('Notify handler error:', err);
    if (savedInquiry) {
      return res.status(200).json({
        ok: true,
        saved: true,
        inquiryId: savedInquiry.id,
        conflicts,
        email: 'failed',
      });
    }
    if (err?.code === 'RESEND_QUOTA') {
      return res.status(503).json({
        error: 'The Post email limit is used up for today. Please call the clubroom or try again after midnight UTC.',
      });
    }
    if (err?.status === 502) {
      return res.status(502).json({ error: 'Failed to send notification email' });
    }
    return res.status(500).json({ error: 'Internal server error' });
  }
}

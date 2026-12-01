// Vercel Serverless Function: /api/notify
// Sends an email alert via Resend for Hall Rental or Membership inquiries.
// Env (Vercel dashboard — transferable, no code change):
//   RESEND_API_KEY, POST_ALERT_EMAIL, POST_ALERT_ADDITIONAL_EMAILS, RESEND_FROM_EMAIL

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Parse comma/semicolon-separated emails; de-dupe case-insensitively. */
function parseEmailList(value) {
  if (!value) return [];
  const seen = new Set();
  const out = [];
  for (const part of String(value).split(/[,;]+/)) {
    const email = part.trim();
    if (!email || !email.includes('@')) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(email);
  }
  return out;
}

/**
 * Alert recipients — all env-driven.
 * POST_ALERT_EMAIL: primary (may itself be comma-separated). Default kb@krisbabler.com
 * POST_ALERT_ADDITIONAL_EMAILS: extras. Default hopkinsvfw@gmail.com
 */
function resolveAlertRecipients() {
  const primaryConfigured = Object.prototype.hasOwnProperty.call(
    process.env,
    'POST_ALERT_EMAIL'
  );
  const additionalConfigured = Object.prototype.hasOwnProperty.call(
    process.env,
    'POST_ALERT_ADDITIONAL_EMAILS'
  );

  const primary = parseEmailList(
    primaryConfigured ? process.env.POST_ALERT_EMAIL : 'kb@krisbabler.com'
  );
  const additional = parseEmailList(
    additionalConfigured
      ? process.env.POST_ALERT_ADDITIONAL_EMAILS
      : 'hopkinsvfw@gmail.com'
  );

  const seen = new Set();
  const recipients = [];
  for (const email of [...primary, ...additional]) {
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    recipients.push(email);
  }
  return recipients.length ? recipients : ['kb@krisbabler.com', 'hopkinsvfw@gmail.com'];
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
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
  } = req.body || {};

  if (!name || !email || !type) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const RESEND_API_KEY = process.env.RESEND_API_KEY;
  const TO_EMAILS = resolveAlertRecipients();
  const FROM_EMAIL =
    process.env.RESEND_FROM_EMAIL || 'Post 425 Website <onboarding@resend.dev>';

  if (!RESEND_API_KEY) {
    console.warn('RESEND_API_KEY not configured; skipping email alert.');
    return res.status(200).json({ ok: true, skipped: true, recipients: TO_EMAILS });
  }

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
                ${notes ? `<p><strong>Notes:</strong><br/>${safe.notes}</p>` : ''}
                <p style="margin-top: 20px; font-size: 12px; letter-spacing: 0.08em; color: #A79055; font-weight: 700;">NO ONE DOES MORE FOR VETERANS</p>
            </div>
        </div>
    `;

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: TO_EMAILS,
        reply_to: email,
        subject: `[Post 425] New ${type} Inquiry from ${name}`,
        html: htmlBody,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('Resend API error:', errText);
      return res.status(502).json({ error: 'Failed to send notification email' });
    }

    const data = await response.json();
    return res.status(200).json({ ok: true, id: data.id, recipients: TO_EMAILS });
  } catch (err) {
    console.error('Notify handler error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

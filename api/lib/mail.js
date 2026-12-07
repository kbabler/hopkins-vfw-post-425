const DOCUMENTED_ADMINS = ['kb@krisbabler.com', 'hopkinsvfw@gmail.com'];

/** Parse comma/semicolon-separated emails; de-dupe case-insensitively. */
export function parseEmailList(value) {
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

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const email of list) {
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(email);
  }
  return out;
}

/** null when the env var is unset; otherwise the parsed list (maybe empty). */
function configuredList(name) {
  if (!Object.prototype.hasOwnProperty.call(process.env, name)) return null;
  return parseEmailList(process.env[name]);
}

function globalList() {
  const primaryConfigured = Object.prototype.hasOwnProperty.call(process.env, 'POST_ALERT_EMAIL');
  const additionalConfigured = Object.prototype.hasOwnProperty.call(
    process.env,
    'POST_ALERT_ADDITIONAL_EMAILS'
  );
  const primary = parseEmailList(
    primaryConfigured ? process.env.POST_ALERT_EMAIL : DOCUMENTED_ADMINS[0]
  );
  const additional = parseEmailList(
    additionalConfigured ? process.env.POST_ALERT_ADDITIONAL_EMAILS : DOCUMENTED_ADMINS[1]
  );
  return dedupe([...primary, ...additional]);
}

/**
 * Hall Rental / Membership: type list, else POST_ALERT_EMAIL + POST_ALERT_ADDITIONAL_EMAILS,
 * plus optional POST_ALERT_ALWAYS. Empty result falls back to the documented admins.
 * Newsletter: only POST_ALERT_NEWSLETTER (plus ALWAYS). Empty or unset means no email.
 */
export function resolveAlertRecipients(type) {
  const always = configuredList('POST_ALERT_ALWAYS') || [];

  if (type === 'Newsletter') {
    const specific = configuredList('POST_ALERT_NEWSLETTER');
    if (!specific || !specific.length) return [];
    return dedupe([...specific, ...always]);
  }

  const typeVar =
    type === 'Hall Rental'
      ? 'POST_ALERT_HALL_RENTAL'
      : type === 'Membership'
        ? 'POST_ALERT_MEMBERSHIP'
        : null;
  const specific = typeVar ? configuredList(typeVar) : null;
  const base = specific && specific.length ? specific : globalList();
  const recipients = dedupe([...base, ...always]);
  return recipients.length ? recipients : [...DOCUMENTED_ADMINS];
}

export async function sendResend({ to, subject, html, replyTo }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL || 'Post 425 Website <onboarding@resend.dev>';
  if (!key) return { skipped: true, id: null, recipients: to };

  const payload = { from, to, subject, html };
  if (replyTo) payload.reply_to = replyTo;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errText = await response.text();
    console.error('Resend API error:', errText);
    const err = new Error('Failed to send notification email');
    err.status = 502;
    throw err;
  }

  const data = await response.json();
  return { skipped: false, id: data.id, recipients: to };
}

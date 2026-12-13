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

/** Extra addresses merged into hall and membership alerts when set. */
export function alwaysAlertRecipients() {
  return configuredList('POST_ALERT_ALWAYS') || [];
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

export function resendFromAddress() {
  return process.env.RESEND_FROM_EMAIL || 'Post 425 Website <onboarding@resend.dev>';
}

export function fromIsOnboarding() {
  return resendFromAddress().toLowerCase().includes('onboarding@resend.dev');
}

function resendHeaders(extra) {
  return {
    Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function readResendError(response) {
  const errText = await response.text();
  console.error('Resend API error:', errText.slice(0, 500));
  const quota =
    response.status === 429 ||
    /daily_quota_exceeded|daily email quota/i.test(errText);
  const err = new Error(
    quota
      ? 'Resend daily email quota is used up. Try again after midnight UTC.'
      : 'Resend could not send that message.'
  );
  err.status = quota ? 503 : 502;
  if (quota) err.code = 'RESEND_QUOTA';
  return err;
}

export async function sendResend({ to, subject, html, text, replyTo, headers, from }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { skipped: true, id: null, recipients: to };

  const payload = { from: from || resendFromAddress(), to, subject, html };
  if (text) payload.text = text;
  if (replyTo) payload.reply_to = replyTo;
  if (headers && Object.keys(headers).length) payload.headers = headers;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: resendHeaders(),
    body: JSON.stringify(payload),
  });

  if (!response.ok) throw await readResendError(response);

  const data = await response.json();
  return { skipped: false, id: data.id, recipients: to };
}

/** One Resend batch call. Callers should stay at or under the daily headroom (80). */
export async function sendResendBatch(messages, { idempotencyKey } = {}) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { skipped: true, ids: [] };
  if (!messages.length) return { skipped: false, ids: [] };
  if (messages.length > 100) {
    const err = new Error('Resend batch is limited to 100 emails.');
    err.status = 400;
    throw err;
  }

  const from = resendFromAddress();
  const payload = messages.map((message) => {
    const row = {
      from,
      to: [message.to],
      subject: message.subject,
      html: message.html,
    };
    if (message.text) row.text = message.text;
    if (message.headers) row.headers = message.headers;
    return row;
  });

  const response = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: resendHeaders(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    body: JSON.stringify(payload),
  });

  if (!response.ok) throw await readResendError(response);
  const data = await response.json();
  const ids = Array.isArray(data?.data) ? data.data.map((row) => row?.id).filter(Boolean) : [];
  return { skipped: false, ids };
}

export async function fetchReceivedEmail(emailId) {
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
  if (!response.ok) throw await readResendError(response);
  return response.json();
}

import { isValidEmail, normalizeEmail } from './email-address.js';

const DEFAULT_DOMAIN = 'vfwpost425.org';

export function inboundDomain() {
  const raw = String(process.env.INBOUND_EMAIL_DOMAIN || '')
    .trim()
    .toLowerCase()
    .replace(/^@/, '');
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(raw) && !raw.includes('..')) return raw;
  return DEFAULT_DOMAIN;
}

export function addressFromHeader(value) {
  const text = String(value || '').trim();
  const wrapped = text.match(/<([^>]+)>/);
  return normalizeEmail(wrapped ? wrapped[1] : text);
}

/** Local-part only. Blank stays blank. A full Post address is stripped to the local-part. */
export function normalizePostAlias(value) {
  let text = String(value || '').trim().toLowerCase();
  if (!text) return '';
  const at = `@${inboundDomain()}`;
  if (text.endsWith(at)) text = text.slice(0, -at.length).trim();
  if (text.includes('@')) {
    const err = new Error(`Use only the part before @${inboundDomain()}.`);
    err.status = 400;
    throw err;
  }
  const ok =
    text.length <= 64 &&
    /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(text) &&
    !text.includes('..') &&
    !text.includes('-.') &&
    !text.includes('.-');
  if (!ok) {
    const err = new Error('Alias can use letters, numbers, dots, and hyphens.');
    err.status = 400;
    throw err;
  }
  return text;
}

export function storedRouting(email, source) {
  let postAlias = '';
  try {
    postAlias = normalizePostAlias(source?.postAlias);
  } catch {
    postAlias = '';
  }
  if (!postAlias || !isValidEmail(email)) return { postAlias, routingEnabled: false };
  const enabled = source?.routingEnabled == null ? true : Boolean(source.routingEnabled);
  return { postAlias, routingEnabled: enabled };
}

export function acceptRouting(email, postAlias, routingEnabled) {
  const alias = normalizePostAlias(postAlias);
  if (!alias) return { postAlias: '', routingEnabled: false };
  const enabled = routingEnabled == null ? true : Boolean(routingEnabled);
  return { postAlias: alias, routingEnabled: enabled && isValidEmail(email) };
}

function collectAddresses(value, out) {
  if (value == null || value === '') return;
  if (Array.isArray(value)) {
    value.forEach((item) => collectAddresses(item, out));
    return;
  }
  if (typeof value === 'object') {
    collectAddresses(value.email || value.address || '', out);
    return;
  }
  for (const part of String(value).split(/,(?![^<]*>)/)) {
    const email = addressFromHeader(part);
    if (email.includes('@')) out.push(email);
  }
}

/** Local-parts at the Post domain only. Other CC addresses are dropped. */
export function postLocalParts(value) {
  const found = [];
  collectAddresses(value, found);
  const suffix = `@${inboundDomain()}`;
  const out = [];
  const seen = new Set();
  for (const email of found) {
    if (!email.endsWith(suffix)) continue;
    const local = email.slice(0, -suffix.length);
    if (!local || local.includes('@') || seen.has(local)) continue;
    seen.add(local);
    out.push(local);
  }
  return out;
}

export function routerMailbox() {
  const email = addressFromHeader(process.env.RESEND_FROM_EMAIL || '');
  return email.includes('@') ? email : 'onboarding@resend.dev';
}

export function routerFromAddress() {
  return `Post 425 Mail Router <${routerMailbox()}>`;
}

export function isLoopSender(value) {
  const email = addressFromHeader(value);
  if (!email) return false;
  return (
    email === routerMailbox() ||
    email === `router@${inboundDomain()}` ||
    email === 'onboarding@resend.dev'
  );
}

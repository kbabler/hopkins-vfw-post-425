const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function normalizeEmail(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\u0000-\u001f\u007f]/g, '');
}

/** Trimmed, single-address check. Resend rejects an entire batch if one address is malformed. */
export function isValidEmail(value) {
  const email = normalizeEmail(value);
  if (!email || email.length > 254) return false;
  if (email.includes('..') || email.includes(' ')) return false;
  const [local, domain, extra] = email.split('@');
  if (!local || !domain || extra !== undefined) return false;
  if (local.length > 64 || domain.length > 253) return false;
  return EMAIL_RE.test(email);
}

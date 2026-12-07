// Shared manager gate for newsletter admin routes and calendar writes.
// SITE_ADMIN_TOKEN wins. If it is unset or blank, NEWSLETTER_ADMIN_TOKEN is accepted
// so an existing Vercel env keeps working. Off Vercel, local-dev-token is the default.

const DEFAULT_ALLOWLIST = ['kb@krisbabler.com', 'hopkinsvfw@gmail.com'];

export function resolveAdminToken() {
  const site = String(process.env.SITE_ADMIN_TOKEN || '').trim();
  if (site) return site;
  if (Object.prototype.hasOwnProperty.call(process.env, 'NEWSLETTER_ADMIN_TOKEN')) {
    return String(process.env.NEWSLETTER_ADMIN_TOKEN || '').trim();
  }
  if (!process.env.VERCEL) return 'local-dev-token';
  return '';
}

export function requireAdmin(req) {
  const expected = resolveAdminToken();
  if (!expected) {
    return {
      ok: false,
      status: 503,
      error:
        'Admin API is not configured. Set SITE_ADMIN_TOKEN (or NEWSLETTER_ADMIN_TOKEN) in Vercel env.',
    };
  }
  const header = String(req.headers?.authorization || req.headers?.Authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  const provided = match ? match[1].trim() : '';
  if (!provided || provided !== expected) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }
  return { ok: true };
}

export function managerAllowlist() {
  const raw = process.env.MANAGER_EMAIL_ALLOWLIST;
  if (raw == null || !String(raw).trim()) return [...DEFAULT_ALLOWLIST];
  const list = String(raw)
    .split(/[,;]+/)
    .map((part) => part.trim().toLowerCase())
    .filter((email) => email.includes('@'));
  return list.length ? list : [...DEFAULT_ALLOWLIST];
}

/** Allowlisted manager email, otherwise a token id (never a free-typed address). */
export function resolveCreatedBy(req, body) {
  const allow = new Set(managerAllowlist());
  const candidates = [
    req.headers?.['x-manager-email'],
    req.headers?.['X-Manager-Email'],
    body?.createdBy,
  ];
  for (const value of candidates) {
    const email = String(value || '').trim().toLowerCase();
    if (allow.has(email)) return email;
  }
  return 'site-admin-token';
}

import { resolveAdminToken } from './admin.js';
import { loadRosterDocument, roleForEmail } from './roster-store.js';
import {
  canUseBackside,
  godCapabilities,
  isGodEmail,
  normalizeEmail,
  readSession,
  resolveCapabilities,
} from './roles.js';

function bearer(req) {
  const header = String(req.headers?.authorization || req.headers?.Authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

async function identityFromRequest(req) {
  const token = bearer(req);
  if (!token) return null;

  const adminToken = resolveAdminToken();
  if (adminToken && token === adminToken) {
    return { email: '', role: 'god', via: 'site-token', capabilities: godCapabilities() };
  }

  const session = readSession(token);
  if (!session) return null;

  const email = normalizeEmail(session.email);
  if (isGodEmail(email)) {
    return { email, role: 'god', via: 'session', capabilities: godCapabilities() };
  }

  const doc = await loadRosterDocument();
  const role = roleForEmail(doc.entries, email);
  if (!canUseBackside(role)) return null;
  const entry = doc.entries.find((row) => normalizeEmail(row.email) === email);
  return { email, role, via: 'session', capabilities: resolveCapabilities(entry, role) };
}

export async function requireBackside(req) {
  const identity = await identityFromRequest(req);
  if (!identity || !canUseBackside(identity.role)) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }
  return { ok: true, ...identity };
}

const CAPABILITY_DENIED = {
  calendar: 'Your account cannot change the calendar.',
  newsletter: 'Your account cannot open the newsletter.',
  roster: 'Your account cannot change the roster.',
  inquiries: 'Your account cannot open inquiries.',
  siteInfo: 'Your account cannot edit site info.',
};

export async function requireCapability(req, key) {
  const auth = await requireBackside(req);
  if (!auth.ok) return auth;
  if (auth.role === 'god' || auth.capabilities?.[key]) return auth;
  return {
    ok: false,
    status: 403,
    error: CAPABILITY_DENIED[key] || 'Your account cannot do that.',
  };
}

export async function requireNewsletter(req) {
  return requireCapability(req, 'newsletter');
}

export async function requireRosterEditor(req) {
  return requireCapability(req, 'roster');
}

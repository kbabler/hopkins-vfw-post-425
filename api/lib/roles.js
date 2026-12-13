import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const GOD_EMAIL = 'kbabler@gmail.com';

export const ROLE_LABELS = {
  god: 'God mode',
  commander: 'Commander',
  adjutant: 'Adjutant',
  bar_manager: 'Bar manager',
};

const BACKSIDE_ROLES = new Set(['god', 'commander', 'adjutant', 'bar_manager']);
const ROSTER_EDITORS = new Set(['god', 'commander', 'adjutant']);
const NEWSLETTER_ROLES = new Set(['god', 'commander', 'adjutant']);
const ASSIGNABLE_ROLES = new Set(['commander', 'adjutant', 'bar_manager']);
const RESERVED_ROLE_IDS = new Set(['god', 'commander', 'adjutant', 'bar_manager']);

// Password check for kbabler@gmail.com and every roster email.
// MANAGER_LOGIN_PASSWORD overrides this when set. The password itself is not stored here.
const BUILTIN_PASSWORD_SALT = '_o2wNP6bPXEjEQD9XocJGQ';
const BUILTIN_PASSWORD_HASH = 'esQYP7QaciLHgGSKBxaKm72VM-6RuDcUORC2dR3N5Ok';
const SESSION_SIGNING_SECRET = 'Hwg4C8DQ2Ncf3Ma2qgMDuPMS3nqFdsB6PY5ERKWud78';

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function isGodEmail(email) {
  return normalizeEmail(email) === GOD_EMAIL;
}

export function canUseBackside(role) {
  return BACKSIDE_ROLES.has(role) || isCustomRoleId(role);
}

export function canManageRoster(role) {
  return ROSTER_EDITORS.has(role);
}

export function canUseNewsletter(role) {
  return NEWSLETTER_ROLES.has(role);
}

export const CAPABILITY_KEYS = ['calendar', 'inquiries', 'siteInfo', 'newsletter', 'roster'];

export function defaultCapabilities(role) {
  const admin = role === 'god' || role === 'commander' || role === 'adjutant';
  return {
    calendar: true,
    inquiries: true,
    siteInfo: true,
    newsletter: admin,
    roster: admin,
  };
}

export function godCapabilities() {
  return defaultCapabilities('god');
}

export function resolveCapabilities(entry, role) {
  if (role === 'god') return godCapabilities();
  const defaults = defaultCapabilities(role);
  const source = entry?.capabilities;
  if (!source || typeof source !== 'object') return defaults;
  const out = {};
  for (const key of CAPABILITY_KEYS) {
    out[key] = Object.prototype.hasOwnProperty.call(source, key) ? Boolean(source[key]) : defaults[key];
  }
  return out;
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('base64url');
  const hash = scryptSync(String(password), salt, 32).toString('base64url');
  return { salt, hash };
}

export function storedPasswordMatches(provided, record) {
  if (!provided || !record?.salt || !record?.hash) return false;
  const actual = scryptSync(String(provided), record.salt, 32);
  const expected = Buffer.from(record.hash, 'base64url');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function roleIdFromLabel(label) {
  return String(label || '')
    .trim()
    .toLowerCase()
    .replace(/['.]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

export function isCustomRoleId(role) {
  return /^[a-z][a-z0-9_]{0,31}$/.test(String(role || '')) && !RESERVED_ROLE_IDS.has(role);
}

export function parseRoleLabel(label) {
  const cleaned = String(label || '').trim().replace(/\s+/g, ' ');
  if (cleaned.length < 2 || cleaned.length > 40 || !/^[A-Za-z0-9][A-Za-z0-9 '&.,-]*$/.test(cleaned)) {
    const err = new Error('Use 2–40 letters for the role name.');
    err.status = 400;
    throw err;
  }
  const id = roleIdFromLabel(cleaned);
  if (!isCustomRoleId(id)) {
    const err = new Error('That name is reserved. Commander, Adjutant, and Bar manager are already on the list.');
    err.status = 400;
    throw err;
  }
  return { id, label: cleaned };
}

export function sanitizeRoleCatalog(roles) {
  if (!Array.isArray(roles)) return [];
  const out = [];
  const seen = new Set();
  for (const role of roles) {
    const id = String(role?.id || '');
    const label = String(role?.label || '').trim().replace(/\s+/g, ' ');
    if (!isCustomRoleId(id) || seen.has(id) || label.length < 2 || label.length > 40) continue;
    seen.add(id);
    out.push({
      id,
      label,
      capabilities: resolveCapabilities({ capabilities: role.capabilities }, id),
    });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

export function assignableRoles(customRoles) {
  const builtin = ['commander', 'adjutant', 'bar_manager'].map((id) => ({
    id,
    label: ROLE_LABELS[id],
    builtin: true,
    capabilities: defaultCapabilities(id),
  }));
  const custom = sanitizeRoleCatalog(customRoles).map((role) => ({ ...role, builtin: false }));
  return [...builtin, ...custom];
}

export function isAssignableRole(role, customRoles = []) {
  if (ASSIGNABLE_ROLES.has(role)) return true;
  return sanitizeRoleCatalog(customRoles).some((item) => item.id === role);
}

export function roleLabel(role, customRoles = []) {
  if (ROLE_LABELS[role]) return ROLE_LABELS[role];
  const match = sanitizeRoleCatalog(customRoles).find((item) => item.id === role);
  return match?.label || role;
}

export function loginPassword() {
  return String(process.env.MANAGER_LOGIN_PASSWORD || '').trim();
}

function signingKey() {
  const site = String(process.env.SITE_ADMIN_TOKEN || '').trim();
  if (site) return site;
  const legacy = String(process.env.NEWSLETTER_ADMIN_TOKEN || '').trim();
  if (legacy) return legacy;
  const password = loginPassword();
  if (password) return `login:${password}`;
  return SESSION_SIGNING_SECRET;
}

function safeEqual(left, right) {
  const a = createHash('sha256').update(String(left)).digest();
  const b = createHash('sha256').update(String(right)).digest();
  return timingSafeEqual(a, b);
}

function builtinPasswordMatches(provided) {
  const actual = scryptSync(String(provided), BUILTIN_PASSWORD_SALT, 32);
  const expected = Buffer.from(BUILTIN_PASSWORD_HASH, 'base64url');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function passwordMatches(provided) {
  if (!provided) return false;
  const override = loginPassword();
  if (override) return safeEqual(provided, override);
  return builtinPasswordMatches(provided);
}

const SESSION_MS = 12 * 60 * 60 * 1000;

export function issueSession(email, role) {
  const key = signingKey();
  if (!key) {
    const err = new Error('Login is not configured.');
    err.status = 503;
    throw err;
  }
  const payload = {
    email: normalizeEmail(email),
    role,
    exp: Date.now() + SESSION_MS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', key).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function readSession(token) {
  const key = signingKey();
  if (!key || !token || !token.includes('.')) return null;
  const [body, sig] = String(token).split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', key).update(body).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload?.email || !payload?.exp || Date.now() > Number(payload.exp)) return null;
    return payload;
  } catch {
    return null;
  }
}

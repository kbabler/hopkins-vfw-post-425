import fs from 'node:fs';
import path from 'node:path';
import { kvConfigured, kvGetRaw, kvSetRaw } from './kv.js';
import { parseEmailList } from './mail.js';
import { acceptRouting, storedRouting } from './post-alias.js';
import {
  GOD_EMAIL,
  hashPassword,
  isAssignableRole,
  isCustomRoleId,
  isGodEmail,
  normalizeEmail,
  parseRoleLabel,
  resolveCapabilities,
  sanitizeRoleCatalog,
} from './roles.js';

const ROSTER_KEY = 'hopkins-vfw:roster';
const MIN_PASSWORD = 8;

function fileStorePath() {
  if (process.env.ROSTER_STORE_PATH) return process.env.ROSTER_STORE_PATH;
  return path.join(process.cwd(), '.data', 'roster.json');
}

function emptyDocument() {
  return {
    entries: [],
    godPassword: null,
    roles: [],
    godRouting: storedRouting(GOD_EMAIL, null),
    godAlerts: storedAlerts(null),
  };
}

export function storedAlerts(source) {
  return {
    alertHall: Boolean(source?.alertHall),
    alertMembership: Boolean(source?.alertMembership),
  };
}

function alertsFromOptions(existing, options) {
  if (options?.alertHall === undefined && options?.alertMembership === undefined) {
    return storedAlerts(existing);
  }
  return storedAlerts({
    alertHall: options.alertHall !== undefined ? options.alertHall : existing?.alertHall,
    alertMembership: options.alertMembership !== undefined ? options.alertMembership : existing?.alertMembership,
  });
}

function withRouting(entry) {
  const routing = storedRouting(entry?.email, entry);
  return { ...entry, ...routing, ...storedAlerts(entry) };
}

function asDocument(parsed) {
  if (Array.isArray(parsed)) {
    return {
      entries: parsed.map(withRouting),
      godPassword: null,
      roles: [],
      godRouting: storedRouting(GOD_EMAIL, null),
      godAlerts: storedAlerts(null),
    };
  }
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.entries)) {
    return {
      entries: parsed.entries.map(withRouting),
      godPassword: parsed.godPassword?.salt && parsed.godPassword?.hash ? parsed.godPassword : null,
      roles: sanitizeRoleCatalog(parsed.roles),
      godRouting: storedRouting(GOD_EMAIL, parsed.godRouting),
      godAlerts: storedAlerts(parsed.godAlerts),
    };
  }
  return emptyDocument();
}

/** Personal emails checked for this inquiry type. Empty means the env alert list still applies. */
export function inquiryAlertEmails(doc, type) {
  const flag = type === 'Hall Rental' ? 'alertHall' : type === 'Membership' ? 'alertMembership' : '';
  if (!flag) return [];
  const raw = [];
  if (doc?.godAlerts?.[flag]) raw.push(GOD_EMAIL);
  for (const entry of doc?.entries || []) {
    if (entry?.[flag]) raw.push(entry.email);
  }
  return parseEmailList(raw.join(','));
}

function readFileStore() {
  const filePath = fileStorePath();
  if (!fs.existsSync(filePath)) return emptyDocument();
  try {
    return asDocument(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  } catch {
    return emptyDocument();
  }
}

function writeFileStore(doc) {
  const filePath = fileStorePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(doc, null, 2), 'utf8');
}

function storeUnconfigured() {
  const err = new Error(
    'Roster store not configured. Link Vercel KV (KV_REST_API_URL + KV_REST_API_TOKEN).'
  );
  err.code = 'STORE_UNCONFIGURED';
  err.status = 503;
  return err;
}

function sortEntries(entries) {
  return [...entries].sort((a, b) => String(a.email).localeCompare(String(b.email)));
}

export async function loadRosterDocument() {
  if (kvConfigured()) {
    const raw = await kvGetRaw(ROSTER_KEY);
    if (raw == null || raw === '') return emptyDocument();
    try {
      return asDocument(JSON.parse(raw));
    } catch {
      return emptyDocument();
    }
  }
  if (process.env.VERCEL) throw storeUnconfigured();
  return readFileStore();
}

async function saveRosterDocument(doc) {
  const next = {
    entries: sortEntries((doc.entries || []).map(withRouting)),
    godPassword: doc.godPassword || null,
    roles: sanitizeRoleCatalog(doc.roles),
    godRouting: storedRouting(GOD_EMAIL, doc.godRouting),
    godAlerts: storedAlerts(doc.godAlerts),
  };
  if (kvConfigured()) {
    await kvSetRaw(ROSTER_KEY, JSON.stringify(next));
    return next;
  }
  if (process.env.VERCEL) throw storeUnconfigured();
  writeFileStore(next);
  return next;
}

export async function loadRoster() {
  const doc = await loadRosterDocument();
  return doc.entries;
}

export function roleForEmail(roster, email) {
  if (isGodEmail(email)) return 'god';
  const row = roster.find((entry) => normalizeEmail(entry.email) === normalizeEmail(email));
  return row?.role || '';
}

export function passwordRecordFor(doc, email) {
  if (isGodEmail(email)) return doc?.godPassword || null;
  const row = (doc?.entries || []).find((entry) => normalizeEmail(entry.email) === normalizeEmail(email));
  return row?.password?.salt && row?.password?.hash ? row.password : null;
}

function assertPassword(password) {
  if (String(password || '').length < MIN_PASSWORD) {
    const err = new Error('Password must be at least 8 characters.');
    err.status = 400;
    throw err;
  }
}

function cleanCapabilities(role, capabilities) {
  return resolveCapabilities({ capabilities }, role);
}

export async function upsertRoster(email, role, updatedBy, options = {}) {
  const normalized = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    const err = new Error('Enter a valid email address.');
    err.status = 400;
    throw err;
  }
  if (isGodEmail(normalized)) {
    const err = new Error('God mode stays with kbabler@gmail.com and cannot be reassigned.');
    err.status = 403;
    throw err;
  }
  const passwordText = String(options.password || '');
  if (passwordText) assertPassword(passwordText);

  const doc = await loadRosterDocument();
  if (!isAssignableRole(role, doc.roles)) {
    const err = new Error('Choose a role from the list, or add that role first.');
    err.status = 400;
    throw err;
  }
  const existing = doc.entries.find((entry) => normalizeEmail(entry.email) === normalized);
  const routing =
    options.postAlias === undefined && options.routingEnabled === undefined
      ? storedRouting(normalized, existing)
      : acceptRouting(
          normalized,
          options.postAlias !== undefined ? options.postAlias : existing?.postAlias,
          options.routingEnabled
        );
  const next = doc.entries.filter((entry) => normalizeEmail(entry.email) !== normalized);
  next.push({
    email: normalized,
    role,
    capabilities: cleanCapabilities(role, options.capabilities),
    password: passwordText ? hashPassword(passwordText) : existing?.password || null,
    postAlias: routing.postAlias,
    routingEnabled: routing.routingEnabled,
    ...alertsFromOptions(existing, options),
    updatedAt: new Date().toISOString(),
    updatedBy: normalizeEmail(updatedBy) || 'roster',
  });
  const saved = await saveRosterDocument({
    entries: next,
    godPassword: doc.godPassword,
    roles: doc.roles,
    godRouting: doc.godRouting,
    godAlerts: doc.godAlerts,
  });
  return saved.entries;
}

export async function addRosterRole(label, capabilities) {
  const parsed = parseRoleLabel(label);
  const doc = await loadRosterDocument();
  if (doc.roles.length >= 24) {
    const err = new Error('The roster already has the maximum number of extra roles.');
    err.status = 400;
    throw err;
  }
  const duplicate = doc.roles.some(
    (role) => role.id === parsed.id || role.label.toLowerCase() === parsed.label.toLowerCase()
  );
  if (duplicate) {
    const err = new Error('That role is already on the list.');
    err.status = 400;
    throw err;
  }
  const saved = await saveRosterDocument({
    entries: doc.entries,
    godPassword: doc.godPassword,
    godRouting: doc.godRouting,
    godAlerts: doc.godAlerts,
    roles: [
      ...doc.roles,
      {
        id: parsed.id,
        label: parsed.label,
        capabilities: cleanCapabilities(parsed.id, capabilities),
      },
    ],
  });
  return saved;
}

export async function removeRosterRole(roleId) {
  const id = String(roleId || '');
  if (!isCustomRoleId(id)) {
    const err = new Error('Commander, Adjutant, and Bar manager stay on the roster.');
    err.status = 400;
    throw err;
  }
  const doc = await loadRosterDocument();
  if (!doc.roles.some((role) => role.id === id)) {
    const err = new Error('That role is not on the list.');
    err.status = 404;
    throw err;
  }
  if (doc.entries.some((entry) => entry.role === id)) {
    const err = new Error('Remove that role from every email before deleting it.');
    err.status = 409;
    throw err;
  }
  return saveRosterDocument({
    entries: doc.entries,
    godPassword: doc.godPassword,
    godRouting: doc.godRouting,
    godAlerts: doc.godAlerts,
    roles: doc.roles.filter((role) => role.id !== id),
  });
}

export async function updateRosterRouting(email, postAlias, routingEnabled, alerts) {
  const normalized = normalizeEmail(email);
  const doc = await loadRosterDocument();
  if (isGodEmail(normalized)) {
    return saveRosterDocument({
      entries: doc.entries,
      godPassword: doc.godPassword,
      roles: doc.roles,
      godRouting: acceptRouting(GOD_EMAIL, postAlias, routingEnabled),
      godAlerts: alertsFromOptions(doc.godAlerts, alerts),
    });
  }
  const existing = doc.entries.find((entry) => normalizeEmail(entry.email) === normalized);
  if (!existing) {
    const err = new Error('Add that email before setting an alias.');
    err.status = 404;
    throw err;
  }
  const routing = acceptRouting(normalized, postAlias, routingEnabled);
  const next = doc.entries.map((entry) =>
    normalizeEmail(entry.email) === normalized
      ? { ...entry, ...routing, ...alertsFromOptions(entry, alerts), updatedAt: new Date().toISOString() }
      : entry
  );
  return saveRosterDocument({
    entries: next,
    godPassword: doc.godPassword,
    roles: doc.roles,
    godRouting: doc.godRouting,
    godAlerts: doc.godAlerts,
  });
}

export async function setRosterPassword(email, password, actorRole) {
  const normalized = normalizeEmail(email);
  assertPassword(password);
  const doc = await loadRosterDocument();

  if (isGodEmail(normalized)) {
    if (actorRole !== 'god') {
      const err = new Error('Only god mode can change that password.');
      err.status = 403;
      throw err;
    }
    const saved = await saveRosterDocument({
      entries: doc.entries,
      godPassword: hashPassword(password),
      roles: doc.roles,
      godRouting: doc.godRouting,
      godAlerts: doc.godAlerts,
    });
    return saved.entries;
  }

  const existing = doc.entries.find((entry) => normalizeEmail(entry.email) === normalized);
  if (!existing) {
    const err = new Error('Add that email before setting a password.');
    err.status = 404;
    throw err;
  }
  const next = doc.entries.map((entry) =>
    normalizeEmail(entry.email) === normalized
      ? { ...entry, password: hashPassword(password), updatedAt: new Date().toISOString() }
      : entry
  );
  const saved = await saveRosterDocument({
    entries: next,
    godPassword: doc.godPassword,
    roles: doc.roles,
    godRouting: doc.godRouting,
    godAlerts: doc.godAlerts,
  });
  return saved.entries;
}

export async function removeRoster(email) {
  const normalized = normalizeEmail(email);
  if (isGodEmail(normalized)) {
    const err = new Error('God mode cannot be removed.');
    err.status = 403;
    throw err;
  }
  const doc = await loadRosterDocument();
  const next = doc.entries.filter((entry) => normalizeEmail(entry.email) !== normalized);
  if (next.length === doc.entries.length) {
    const err = new Error('That email is not on the roster.');
    err.status = 404;
    throw err;
  }
  const saved = await saveRosterDocument({
    entries: next,
    godPassword: doc.godPassword,
    roles: doc.roles,
    godRouting: doc.godRouting,
    godAlerts: doc.godAlerts,
  });
  return saved.entries;
}

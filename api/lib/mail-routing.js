import fs from 'node:fs';
import path from 'node:path';
import { isValidEmail, normalizeEmail } from './email-address.js';
import { kvConfigured, kvGetRaw, kvSetRaw } from './kv.js';
import { inboundDomain, storedRouting } from './post-alias.js';
import { loadRosterDocument } from './roster-store.js';
import { GOD_EMAIL } from './roles.js';

const ROUTING_KEY = 'hopkins-vfw:mail-routing';
const LOG_LIMIT = 50;
const DEFAULT_CATCHALL = 'hopkinsvfw@gmail.com';

function fileStorePath() {
  if (process.env.MAIL_ROUTING_PATH) return process.env.MAIL_ROUTING_PATH;
  return path.join(process.cwd(), '.data', 'mail-routing.json');
}

function emptyDocument() {
  return { catchAllEmail: '', recentLogs: [] };
}

function asDocument(parsed) {
  if (!parsed || typeof parsed !== 'object') return emptyDocument();
  const logs = Array.isArray(parsed.recentLogs) ? parsed.recentLogs.slice(0, LOG_LIMIT) : [];
  return {
    catchAllEmail: isValidEmail(parsed.catchAllEmail) ? normalizeEmail(parsed.catchAllEmail) : '',
    recentLogs: logs.map(publicLog).filter(Boolean),
  };
}

function publicLog(entry) {
  if (!entry || typeof entry !== 'object') return null;
  return {
    at: String(entry.at || ''),
    alias: String(entry.alias || '').slice(0, 200),
    from: String(entry.from || '').slice(0, 254),
    subject: String(entry.subject || '').slice(0, 200),
    forwardedTo: Array.isArray(entry.forwardedTo)
      ? entry.forwardedTo.map((email) => String(email)).slice(0, 20)
      : [],
    status: String(entry.status || '').slice(0, 40),
  };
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
    'Mail routing store not configured. Link Vercel KV (KV_REST_API_URL + KV_REST_API_TOKEN).'
  );
  err.code = 'STORE_UNCONFIGURED';
  err.status = 503;
  throw err;
}

export async function loadRoutingDocument() {
  if (kvConfigured()) {
    const raw = await kvGetRaw(ROUTING_KEY);
    if (raw == null || raw === '') return emptyDocument();
    try {
      return asDocument(JSON.parse(raw));
    } catch {
      return emptyDocument();
    }
  }
  if (process.env.VERCEL) storeUnconfigured();
  return readFileStore();
}

async function saveRoutingDocument(doc) {
  const next = asDocument(doc);
  if (kvConfigured()) {
    await kvSetRaw(ROUTING_KEY, JSON.stringify(next));
    return next;
  }
  if (process.env.VERCEL) storeUnconfigured();
  writeFileStore(next);
  return next;
}

export function effectiveCatchAll(doc) {
  if (isValidEmail(doc?.catchAllEmail)) return normalizeEmail(doc.catchAllEmail);
  const env = String(process.env.MAIL_ROUTING_CATCHALL || '').trim();
  if (isValidEmail(env)) return normalizeEmail(env);
  return DEFAULT_CATCHALL;
}

export async function setCatchAllEmail(email) {
  if (!isValidEmail(email)) {
    const err = new Error('Enter a valid catch-all email address.');
    err.status = 400;
    throw err;
  }
  const doc = await loadRoutingDocument();
  return saveRoutingDocument({ ...doc, catchAllEmail: normalizeEmail(email) });
}

export function routingTargets(doc) {
  const rows = [];
  const god = storedRouting(GOD_EMAIL, doc?.godRouting);
  if (god.routingEnabled) rows.push({ alias: god.postAlias, email: GOD_EMAIL });
  for (const entry of doc?.entries || []) {
    const routing = storedRouting(entry.email, entry);
    if (routing.routingEnabled) rows.push({ alias: routing.postAlias, email: entry.email });
  }
  const grouped = new Map();
  for (const row of rows) {
    const list = grouped.get(row.alias) || [];
    if (!list.some((email) => email.toLowerCase() === row.email.toLowerCase())) list.push(row.email);
    grouped.set(row.alias, list);
  }
  return [...grouped.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([alias, emails]) => ({
      alias,
      emails,
      address: `${alias}@${inboundDomain()}`,
    }));
}

export async function resolveInboundLocals(localParts) {
  const order = [];
  const seen = new Set();
  for (const part of localParts || []) {
    const alias = String(part || '').trim().toLowerCase();
    if (!alias || seen.has(alias)) continue;
    seen.add(alias);
    order.push(alias);
  }
  const roster = await loadRosterDocument();
  const targets = routingTargets(roster);
  const aliases = [];
  const recipients = [];
  const seenEmail = new Set();
  for (const alias of order) {
    const row = targets.find((item) => item.alias === alias);
    if (!row) continue;
    aliases.push(alias);
    for (const email of row.emails) {
      const key = email.toLowerCase();
      if (seenEmail.has(key)) continue;
      seenEmail.add(key);
      recipients.push(email);
    }
  }
  if (aliases.length) return { aliases, recipients, catchAll: false };
  if (!order.length) return { aliases: [], recipients: [], catchAll: false, empty: true };
  const routing = await loadRoutingDocument();
  const catchAll = effectiveCatchAll(routing);
  return {
    aliases: order,
    recipients: catchAll ? [catchAll] : [],
    catchAll: true,
  };
}

export async function aliasSummary() {
  const [roster, routing] = await Promise.all([loadRosterDocument(), loadRoutingDocument()]);
  return {
    domain: inboundDomain(),
    catchAllEmail: effectiveCatchAll(routing),
    aliases: routingTargets(roster),
    logs: routing.recentLogs.slice(0, 20),
  };
}

export async function appendRoutingLog(entry) {
  const doc = await loadRoutingDocument();
  const row = publicLog({
    at: new Date().toISOString(),
    alias: entry.alias,
    from: entry.from,
    subject: entry.subject,
    forwardedTo: entry.forwardedTo,
    status: entry.status,
  });
  if (!row) return doc;
  return saveRoutingDocument({
    catchAllEmail: doc.catchAllEmail,
    recentLogs: [row, ...doc.recentLogs].slice(0, LOG_LIMIT),
  });
}

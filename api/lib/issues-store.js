import { randomUUID } from 'node:crypto';
import { kvConfigured, kvDel, kvGetRaw, kvSetNx } from './kv.js';
import { jsonListStore } from './json-list-store.js';

const store = jsonListStore({
  kvKey: 'hopkins-vfw:newsletter-issues',
  envPath: 'NEWSLETTER_ISSUES_PATH',
  fileName: 'newsletter-issues.json',
  label: 'Newsletter issue',
});

const localLocks = new Set();

function lockKey(id) {
  return `hopkins-vfw:newsletter-send-lock:${id}`;
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function cleanText(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

export function toManagerIssue(issue) {
  return {
    id: issue.id,
    subject: issue.subject,
    preheader: issue.preheader,
    bodyMarkdown: issue.bodyMarkdown,
    status: issue.status,
    updatedAt: issue.updatedAt,
    sentAt: issue.sentAt,
    recipientCount: Number(issue.recipientCount || 0),
    sentCount: Array.isArray(issue.sentEmails) ? issue.sentEmails.length : 0,
    createdAt: issue.createdAt,
  };
}

function blankIssue(input = {}) {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    subject: cleanText(input.subject || 'Hopkins VFW Post 425 — Upcoming at the Post', 200),
    preheader: cleanText(input.preheader || 'What is coming up at the Post', 200),
    bodyMarkdown: String(input.bodyMarkdown ?? 'Comrades and friends — here is what is coming up at George R. Wolff VFW Post 425.\n').slice(0, 100000),
    status: 'draft',
    updatedAt: now,
    createdAt: now,
    sentAt: null,
    recipientCount: 0,
    sentEmails: [],
    sendAttempt: 0,
  };
}

async function readAll() {
  const loaded = await store.load();
  return loaded;
}

export async function listIssues() {
  const { list, backend } = await readAll();
  const issues = [...list].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return { issues, backend };
}

export async function getIssue(id) {
  const { issues } = await listIssues();
  return issues.find((issue) => issue.id === id) || null;
}

export async function createIssue(input = {}) {
  const issue = blankIssue(input);
  const { list } = await readAll();
  list.push(issue);
  const saved = await store.save(list);
  return { issue, backend: saved.backend };
}

export async function updateIssueContent(id, input) {
  if (await sendLockHeld(id)) {
    throw httpError(409, 'A send is in progress. Wait a moment, then save again.');
  }
  const { list } = await readAll();
  const issue = list.find((row) => row.id === id);
  if (!issue) throw httpError(404, 'Issue not found.');
  if (issue.status === 'sent') throw httpError(409, 'Sent issues stay as sent. Duplicate it to edit a new draft.');
  if (Object.prototype.hasOwnProperty.call(input, 'subject')) issue.subject = cleanText(input.subject, 200);
  if (Object.prototype.hasOwnProperty.call(input, 'preheader')) issue.preheader = cleanText(input.preheader, 200);
  if (Object.prototype.hasOwnProperty.call(input, 'bodyMarkdown')) {
    issue.bodyMarkdown = String(input.bodyMarkdown ?? '').slice(0, 100000);
  }
  issue.updatedAt = new Date().toISOString();
  const saved = await store.save(list);
  return { issue, backend: saved.backend };
}

export async function duplicateIssue(id) {
  const { list } = await readAll();
  const source = list.find((row) => row.id === id);
  if (!source) throw httpError(404, 'Issue not found.');
  const copy = blankIssue({
    subject: cleanText(`Copy of ${source.subject || 'Newsletter'}`, 200),
    preheader: source.preheader,
    bodyMarkdown: source.bodyMarkdown,
  });
  list.push(copy);
  const saved = await store.save(list);
  return { issue: copy, backend: saved.backend };
}

export async function deleteIssue(id) {
  if (await sendLockHeld(id)) throw httpError(409, 'A send is in progress.');
  const { list } = await readAll();
  const issue = list.find((row) => row.id === id);
  if (!issue) throw httpError(404, 'Issue not found.');
  if (issue.status !== 'draft') throw httpError(409, 'Only drafts can be deleted.');
  const next = list.filter((row) => row.id !== id);
  const saved = await store.save(next);
  return { backend: saved.backend };
}

export async function recordSend(id, { emails, remaining, attempt, receipt }) {
  const { list } = await readAll();
  const issue = list.find((row) => row.id === id);
  if (!issue) throw httpError(404, 'Issue not found.');
  const sent = new Set((issue.sentEmails || []).map((email) => String(email).toLowerCase()));
  for (const email of emails) sent.add(String(email).toLowerCase());
  issue.sentEmails = [...sent];
  issue.recipientCount = issue.sentEmails.length;
  issue.status = remaining > 0 ? 'sending' : 'sent';
  const now = new Date().toISOString();
  if (!issue.sentAt) issue.sentAt = now;
  issue.updatedAt = now;
  issue.sendAttempt = attempt;
  issue.lastSendReceipt = receipt;
  await store.save(list);
  return issue;
}

export async function bumpSendAttempt(id) {
  const { list } = await readAll();
  const issue = list.find((row) => row.id === id);
  if (!issue) return;
  issue.sendAttempt = Number(issue.sendAttempt || 0) + 1;
  issue.updatedAt = new Date().toISOString();
  await store.save(list);
}

export async function acquireSendLock(id) {
  if (kvConfigured()) return kvSetNx(lockKey(id), new Date().toISOString(), 120);
  if (localLocks.has(id)) return false;
  localLocks.add(id);
  return true;
}

export async function releaseSendLock(id) {
  localLocks.delete(id);
  if (!kvConfigured()) return;
  try {
    await kvDel(lockKey(id));
  } catch (err) {
    console.error('newsletter send lock release failed:', err);
  }
}

export async function sendLockHeld(id) {
  if (kvConfigured()) {
    const raw = await kvGetRaw(lockKey(id));
    return raw != null && raw !== '';
  }
  return localLocks.has(id);
}

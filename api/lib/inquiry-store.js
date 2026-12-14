import { jsonListStore } from './json-list-store.js';

const MAX_INQUIRIES = 200;
const STATUSES = new Set(['New', 'Contacted', 'Completed']);
const TYPES = new Set(['Hall Rental', 'Membership']);

const store = jsonListStore({
  kvKey: 'hopkins-vfw:inquiries',
  envPath: 'INQUIRY_STORE_PATH',
  fileName: 'inquiries.json',
  label: 'Inquiry',
});

function clip(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function newId() {
  return `inq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeInquiry(input, existing) {
  const type = TYPES.has(input?.type) ? input.type : existing?.type;
  if (!type) {
    const err = new Error('Inquiry type must be Hall Rental or Membership.');
    err.status = 400;
    throw err;
  }
  const name = clip(input?.name ?? existing?.name, 120);
  const email = clip(input?.email ?? existing?.email, 160);
  if (!name || !email) {
    const err = new Error('Inquiry needs a name and email.');
    err.status = 400;
    throw err;
  }
  const requested = String(input?.status || existing?.status || 'New');
  const status = STATUSES.has(requested) ? requested : 'New';
  const eventDate = clip(input?.eventDate ?? existing?.eventDate, 10);
  return {
    id: existing?.id || newId(),
    type,
    status,
    createdAt: existing?.createdAt || Date.now(),
    name,
    email,
    phone: clip(input?.phone ?? existing?.phone, 40),
    notes: clip(input?.notes ?? existing?.notes, 2000),
    eventDate: /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? eventDate : '',
    guests: clip(input?.guests ?? existing?.guests, 40),
    eventType: clip(input?.eventType ?? existing?.eventType, 80),
    membershipType: clip(input?.membershipType ?? existing?.membershipType, 80),
    serviceDetails: clip(input?.serviceDetails ?? existing?.serviceDetails, 500),
    calendarEventId: clip(input?.calendarEventId ?? existing?.calendarEventId, 80),
  };
}

function newest(list) {
  return [...list].sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)).slice(0, MAX_INQUIRIES);
}

export async function loadInquiries() {
  const { list, backend } = await store.load();
  const inquiries = [];
  for (const row of list) {
    try {
      inquiries.push(normalizeInquiry(row, row));
    } catch {
      /* skip a row that can no longer be read */
    }
  }
  return { inquiries: newest(inquiries), backend };
}

export async function addInquiry(input) {
  const { list, backend } = await store.load();
  const inquiry = normalizeInquiry({ ...input, status: 'New', calendarEventId: '' });
  const saved = await store.save(newest([inquiry, ...list]));
  return { inquiry, backend: saved.backend };
}

export async function updateInquiryStatus(id, status, calendarEventId) {
  const { list, backend } = await store.load();
  const index = list.findIndex((row) => row.id === id);
  if (index < 0) {
    const err = new Error('Inquiry not found.');
    err.status = 404;
    throw err;
  }
  const next = normalizeInquiry(
    { status, calendarEventId: calendarEventId ?? list[index].calendarEventId },
    list[index]
  );
  const copy = list.slice();
  copy[index] = next;
  const saved = await store.save(newest(copy));
  return { inquiry: next, backend: saved.backend };
}

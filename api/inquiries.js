// Vercel Serverless Function: /api/inquiries
// GET and PATCH require the inquiries capability.
// A Hall Reserved calendar block is created only for a Hall Rental marked Completed.

import { requireCapability } from './lib/access.js';
import { conflictsOnDate, eventsOnCalendarDate, loadCalendar, releaseHallForInquiry, reserveHallForInquiry } from './lib/calendar-store.js';
import { readBody, sendError } from './lib/http.js';
import { loadInquiries, updateInquiryStatus } from './lib/inquiry-store.js';

const STATUSES = new Set(['New', 'Contacted', 'Completed']);

function officerInquiry(inquiry, conflicts) {
  return {
    id: inquiry.id,
    type: inquiry.type,
    status: inquiry.status,
    createdAt: inquiry.createdAt,
    name: inquiry.name,
    email: inquiry.email,
    phone: inquiry.phone,
    notes: inquiry.notes,
    eventDate: inquiry.eventDate,
    guests: inquiry.guests,
    eventType: inquiry.eventType,
    membershipType: inquiry.membershipType,
    serviceDetails: inquiry.serviceDetails,
    conflicts: inquiry.type === 'Hall Rental' ? conflicts : [],
  };
}

async function withConflicts(inquiries) {
  let events = [];
  try {
    events = (await loadCalendar()).events;
  } catch (err) {
    if (err?.code !== 'STORE_UNCONFIGURED') console.error(err);
  }
  return inquiries.map((inquiry) =>
    officerInquiry(inquiry, eventsOnCalendarDate(events, inquiry.eventDate))
  );
}

export default async function handler(req, res) {
  try {
    const auth = await requireCapability(req, 'inquiries');
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (req.method === 'GET') {
      const { inquiries } = await loadInquiries();
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ ok: true, inquiries: await withConflicts(inquiries) });
    }

    if (req.method === 'PATCH') {
      const body = readBody(req);
      const id = String(body.id || '').trim();
      const status = String(body.status || '').trim();
      if (!id || !STATUSES.has(status)) {
        return res.status(400).json({ error: 'Inquiry id and a status of New, Contacted, or Completed are required.' });
      }
      const { inquiries } = await loadInquiries();
      const current = inquiries.find((inquiry) => inquiry.id === id);
      if (!current) return res.status(404).json({ error: 'Inquiry not found.' });

      let calendarEventId = current.calendarEventId || '';
      if (current.type === 'Hall Rental' && status === 'Completed') {
        const { event } = await reserveHallForInquiry(current.id, current.eventDate, auth.email || 'inquiries');
        calendarEventId = event.id;
      } else if (current.type === 'Hall Rental' && current.status === 'Completed' && status !== 'Completed') {
        await releaseHallForInquiry(current.id);
        calendarEventId = '';
      }

      const { inquiry } = await updateInquiryStatus(id, status, calendarEventId);
      const conflicts =
        inquiry.type === 'Hall Rental' && inquiry.eventDate ? await conflictsOnDate(inquiry.eventDate) : [];
      return res.status(200).json({ ok: true, inquiry: officerInquiry(inquiry, conflicts) });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return sendError(res, err, 'Could not update inquiries.');
  }
}

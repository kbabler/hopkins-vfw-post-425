// Vercel Serverless Function: /api/events
// GET is public. POST, PUT, and DELETE require the site admin bearer token.
// Store: KV key hopkins-vfw:calendar-events, or CALENDAR_STORE_PATH off Vercel.

import { resolveCreatedBy } from './lib/admin.js';
import { requireCapability } from './lib/access.js';
import {
  cancelEvent,
  createEvent,
  expandEvents,
  expansionWindow,
  loadCalendar,
  selectPublicEvents,
  toPublicEvent,
  toSeriesPublic,
  updateEvent,
} from './lib/calendar-store.js';
import { refreshGoogleSubscription } from './lib/google-calendar.js';
import { readBody, readQuery, sendError } from './lib/http.js';

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      try {
        await refreshGoogleSubscription();
      } catch (err) {
        if (err?.code !== 'STORE_UNCONFIGURED') console.error('Google Calendar subscription:', err?.message || err);
      }
      const { events, backend } = await loadCalendar();
      const query = readQuery(req);
      const visible = selectPublicEvents(expandEvents(events, expansionWindow()), query).map(toPublicEvent);
      const series = events
        .filter((event) => event.status !== 'CANCELLED')
        .map((event) => toSeriesPublic(event));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({
        ok: true,
        timeZone: 'America/Chicago',
        count: visible.length,
        events: visible,
        series,
        backend,
      });
    }

    const auth = await requireCapability(req, 'calendar');
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    const body = readBody(req);
    const createdBy = auth.email || resolveCreatedBy(req, body);

    if (req.method === 'POST') {
      const { event, backend } = await createEvent(body, createdBy);
      return res.status(201).json({ ok: true, event: toPublicEvent(event), backend });
    }

    if (req.method === 'PUT') {
      const id = String(body.id || readQuery(req).id || '').trim();
      if (!id) return res.status(400).json({ error: 'Event id is required.' });
      const { event, backend } = await updateEvent(id, body, createdBy);
      return res.status(200).json({ ok: true, event: toPublicEvent(event), backend });
    }

    if (req.method === 'DELETE') {
      const id = String(body.id || readQuery(req).id || '').trim();
      if (!id) return res.status(400).json({ error: 'Event id is required.' });
      const { event, backend } = await cancelEvent(id);
      return res.status(200).json({
        ok: true,
        cancelled: true,
        event: toPublicEvent(event),
        backend,
      });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return sendError(res, err, 'Could not process calendar request.');
  }
}

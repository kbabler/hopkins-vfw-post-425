// Vercel Serverless Function: /api/events-ics
// Public URL is /api/events.ics via vercel.json rewrite.
// Includes about 30 days of past events and soft-deleted STATUS:CANCELLED rows.

import { loadCalendar, selectIcsEvents } from './lib/calendar-store.js';
import { buildIcs } from './lib/ics.js';
import { sendError } from './lib/http.js';

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET') {
      return res.status(405).json({ error: 'Method not allowed' });
    }
    const { events } = await loadCalendar();
    const body = buildIcs(selectIcsEvents(events));
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="hopkins-vfw-post-425.ics"');
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.status(200).send(body);
  } catch (err) {
    return sendError(res, err, 'Could not build the calendar feed.');
  }
}

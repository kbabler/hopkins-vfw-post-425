// Vercel Serverless Function: /api/events/import (rewritten to /api/events-import)
// POST preview parses ICS/CSV without writing. POST without preview merges into the store.
// Bearer site admin token required. Title + date duplicates are skipped when requested.

import { resolveCreatedBy } from './lib/admin.js';
import { requireCapability } from './lib/access.js';
import { parseCalendarText } from './lib/calendar-parse.js';
import { importEvents } from './lib/calendar-store.js';
import { readBody, sendError } from './lib/http.js';

const MAX_TEXT = 1_000_000;
const MAX_EVENTS = 500;

function asBool(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'boolean') return value;
  const text = String(value).trim().toLowerCase();
  if (text === 'false' || text === '0' || text === 'no') return false;
  if (text === 'true' || text === '1' || text === 'yes') return true;
  return fallback;
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const auth = await requireCapability(req, 'calendar');
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    const body = readBody(req);
    const createdBy = auth.email || resolveCreatedBy(req, body);
    const defaultCategory = String(body.defaultCategory || 'Community');
    const preview = asBool(body.preview, false);
    let parsed = Array.isArray(body.events) ? body.events : null;

    if (typeof body.text === 'string') {
      if (body.text.length > MAX_TEXT) {
        return res.status(413).json({ error: 'Calendar file is too large.' });
      }
      parsed = parseCalendarText(body.text, {
        filename: body.filename || '',
        defaultCategory,
      });
    }

    if (!Array.isArray(parsed)) {
      return res.status(400).json({ error: 'Provide a calendar file or an events array.' });
    }
    if (parsed.length > MAX_EVENTS) {
      return res.status(413).json({ error: `Import is limited to ${MAX_EVENTS} events.` });
    }

    const events = parsed.map((event) => ({
      title: event?.title,
      date: event?.date,
      time: event?.time,
      category: event?.category || defaultCategory,
      description: event?.description || '',
      source: event?.source === 'ics' || event?.source === 'csv' ? event.source : 'manual',
    }));

    if (preview) {
      return res.status(200).json({ ok: true, preview: true, count: events.length, events });
    }

    const result = await importEvents(events, {
      skipDuplicates: asBool(body.skipDuplicates, true),
      createdBy,
    });
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    return sendError(res, err, 'Could not import calendar events.');
  }
}

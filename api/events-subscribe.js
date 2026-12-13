// Vercel Serverless Function: /api/events/subscribe
// Officers paste a Google Calendar iCal address. The public calendar refreshes it.

import { requireCapability } from './lib/access.js';
import { subscribeGoogleCalendar, refreshGoogleSubscription } from './lib/google-calendar.js';
import { loadSubscription } from './lib/calendar-subscription.js';
import { readBody, sendError } from './lib/http.js';

export default async function handler(req, res) {
  try {
    const auth = await requireCapability(req, 'calendar');
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (req.method === 'GET') {
      const subscription = await loadSubscription();
      return res.status(200).json({ ok: true, subscribed: Boolean(subscription.url), ...subscription });
    }

    if (req.method === 'PUT') {
      const body = readBody(req);
      const subscription = await subscribeGoogleCalendar(String(body.url || '').trim());
      return res.status(200).json({ ok: true, ...subscription });
    }

    if (req.method === 'POST') {
      const subscription = await refreshGoogleSubscription({ force: true });
      return res.status(200).json({ ok: true, ...subscription });
    }

    if (req.method === 'DELETE') {
      const subscription = await subscribeGoogleCalendar('');
      return res.status(200).json({ ok: true, ...subscription });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return sendError(res, err, 'Could not update the Google Calendar subscription.');
  }
}

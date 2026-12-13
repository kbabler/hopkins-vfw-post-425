import { requireNewsletter } from './lib/access.js';
import { loadCalendar, toPublicEvent } from './lib/calendar-store.js';
import { DEFAULT_ADDRESS, renderNewsletterEmail, requestOrigin } from './lib/email-render.js';
import { readBody, sendError } from './lib/http.js';
import {
  createIssue,
  deleteIssue,
  duplicateIssue,
  listIssues,
  toManagerIssue,
  updateIssueContent,
} from './lib/issues-store.js';

async function calendarEvents() {
  try {
    const { events } = await loadCalendar();
    return events.filter((event) => event.status !== 'CANCELLED').map(toPublicEvent);
  } catch (err) {
    console.error('newsletter preview calendar:', err);
    return [];
  }
}

export default async function handler(req, res) {
  try {
    const auth = await requireNewsletter(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (req.method === 'GET') {
      const { issues, backend } = await listIssues();
      return res.status(200).json({
        ok: true,
        issues: issues.map(toManagerIssue),
        backend,
      });
    }

    if (req.method === 'POST') {
      const body = readBody(req);
      const action = String(body.action || '').trim();
      if (action === 'preview') {
        const origin = requestOrigin(req);
        const rendered = renderNewsletterEmail({
          subject: body.subject,
          preheader: body.preheader,
          bodyMarkdown: body.bodyMarkdown,
          events: await calendarEvents(),
          address: body.address || DEFAULT_ADDRESS,
          unsubscribeUrl: `${origin}/api/unsubscribe?token=preview`,
          origin,
        });
        return res.status(200).json({
          ok: true,
          subject: rendered.subject,
          html: rendered.html,
          plain: rendered.plain,
        });
      }
      if (action === 'duplicate') {
        const { issue, backend } = await duplicateIssue(String(body.id || '').trim());
        return res.status(201).json({ ok: true, issue: toManagerIssue(issue), backend });
      }
      const { issue, backend } = await createIssue(body);
      return res.status(201).json({ ok: true, issue: toManagerIssue(issue), backend });
    }

    if (req.method === 'PUT') {
      const body = readBody(req);
      const { issue, backend } = await updateIssueContent(String(body.id || '').trim(), body);
      return res.status(200).json({ ok: true, issue: toManagerIssue(issue), backend });
    }

    if (req.method === 'DELETE') {
      const body = readBody(req);
      const saved = await deleteIssue(String(body.id || req.query?.id || '').trim());
      return res.status(200).json({ ok: true, backend: saved.backend });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return sendError(res, err, 'Could not process newsletter issue.');
  }
}

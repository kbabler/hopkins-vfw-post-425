import { requireRosterEditor } from './lib/access.js';
import { readBody, sendError } from './lib/http.js';
import { aliasSummary, appendRoutingLog, resolveInboundLocals, setCatchAllEmail } from './lib/mail-routing.js';
import { sendResend } from './lib/mail.js';
import { inboundDomain, normalizePostAlias, routerFromAddress } from './lib/post-alias.js';

export default async function handler(req, res) {
  try {
    const auth = await requireRosterEditor(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (req.method === 'GET') {
      return res.status(200).json({ ok: true, ...(await aliasSummary()) });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const body = readBody(req);
    if (body.catchAllEmail != null && body.alias == null) {
      await setCatchAllEmail(body.catchAllEmail);
      return res.status(200).json({ ok: true, ...(await aliasSummary()) });
    }

    const alias = normalizePostAlias(body.alias);
    if (!alias) {
      return res.status(400).json({ error: 'Enter an alias to test.' });
    }
    const route = await resolveInboundLocals([alias]);
    const domain = inboundDomain();
    const result = await sendResend({
      from: routerFromAddress(),
      to: route.recipients,
      subject: `[${alias}] Post 425 routing test`,
      html: `<p style="font-family:Georgia,serif;">This is a routing test for ${alias}@${domain}. It was sent from Roster &amp; Roles.</p>`,
      text: `This is a routing test for ${alias}@${domain}. It was sent from Roster & Roles.`,
    });
    if (result.skipped) {
      return res.status(200).json({
        ok: true,
        skipped: true,
        recipients: route.recipients,
        catchAll: route.catchAll,
      });
    }
    try {
      await appendRoutingLog({
        alias,
        from: auth.email || 'roster',
        subject: 'Post 425 routing test',
        forwardedTo: route.recipients,
        status: 'test',
      });
    } catch (logErr) {
      console.error('routing test log error:', logErr);
    }
    return res.status(200).json({
      ok: true,
      id: result.id,
      recipients: route.recipients,
      catchAll: route.catchAll,
    });
  } catch (err) {
    return sendError(res, err, 'Could not send that routing test.');
  }
}

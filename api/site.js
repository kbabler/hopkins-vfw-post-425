// Vercel Serverless Function: /api/site
// GET is public. PUT requires the siteInfo capability.

import { requireCapability } from './lib/access.js';
import { readBody, sendError } from './lib/http.js';
import { loadSite, saveSite } from './lib/site-store.js';

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const settings = await loadSite();
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ ok: true, settings });
    }

    if (req.method === 'PUT') {
      const auth = await requireCapability(req, 'siteInfo');
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
      const settings = await saveSite(readBody(req));
      return res.status(200).json({ ok: true, settings });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return sendError(res, err, 'Could not update site info.');
  }
}

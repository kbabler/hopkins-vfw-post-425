import { requireRosterEditor } from './lib/access.js';
import {
  loadRosterDocument,
  removeRoster,
  setRosterPassword,
  upsertRoster,
} from './lib/roster-store.js';
import { GOD_EMAIL, godCapabilities, resolveCapabilities, roleLabel } from './lib/roles.js';
import { readBody, sendError } from './lib/http.js';

function hasPersonalPassword(record) {
  return Boolean(record?.salt && record?.hash);
}

function publicRoster(doc) {
  return [
    {
      email: GOD_EMAIL,
      role: 'god',
      roleLabel: roleLabel('god'),
      locked: true,
      hasPersonalPassword: hasPersonalPassword(doc.godPassword),
      capabilities: godCapabilities(),
    },
    ...doc.entries.map((entry) => ({
      email: entry.email,
      role: entry.role,
      roleLabel: roleLabel(entry.role),
      locked: false,
      hasPersonalPassword: hasPersonalPassword(entry.password),
      capabilities: resolveCapabilities(entry, entry.role),
      updatedAt: entry.updatedAt || '',
    })),
  ];
}

export default async function handler(req, res) {
  try {
    const auth = await requireRosterEditor(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (req.method === 'GET') {
      const doc = await loadRosterDocument();
      return res.status(200).json({ ok: true, roster: publicRoster(doc) });
    }

    const body = readBody(req);
    if (req.method === 'PUT' || req.method === 'POST') {
      const passwordOnly = body.password && body.role == null && body.capabilities == null;
      if (passwordOnly) {
        await setRosterPassword(body.email, body.password, auth.role);
      } else {
        await upsertRoster(body.email, body.role, auth.email || 'god', {
          password: body.password,
          capabilities: body.capabilities,
        });
      }
      const doc = await loadRosterDocument();
      return res.status(200).json({ ok: true, roster: publicRoster(doc) });
    }

    if (req.method === 'DELETE') {
      await removeRoster(body.email);
      const doc = await loadRosterDocument();
      return res.status(200).json({ ok: true, roster: publicRoster(doc) });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return sendError(res, err, 'Could not update the roster.');
  }
}

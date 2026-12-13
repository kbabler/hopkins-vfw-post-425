import { rateLimit } from './lib/rate-limit.js';
import { loadRosterDocument, passwordRecordFor, roleForEmail } from './lib/roster-store.js';
import {
  canUseBackside,
  isGodEmail,
  issueSession,
  normalizeEmail,
  passwordMatches,
  resolveCapabilities,
  roleLabel,
  storedPasswordMatches,
} from './lib/roles.js';
import { requireBackside } from './lib/access.js';
import { readBody, sendError } from './lib/http.js';

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const auth = await requireBackside(req);
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
      const doc = await loadRosterDocument();
      return res.status(200).json({
        ok: true,
        email: auth.email,
        role: auth.role,
        roleLabel: roleLabel(auth.role, doc.roles),
        capabilities: auth.capabilities,
        canManageRoster: Boolean(auth.capabilities?.roster),
        canUseNewsletter: Boolean(auth.capabilities?.newsletter),
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const limited = rateLimit(req, 'login');
    if (!limited.ok) return res.status(limited.status).json({ error: limited.error });

    const body = readBody(req);
    const email = normalizeEmail(body.email);
    const password = String(body.password || '');
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const doc = await loadRosterDocument();
    const personal = passwordRecordFor(doc, email);
    const accepted = personal ? storedPasswordMatches(password, personal) : passwordMatches(password);
    if (!accepted) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }

    let role = '';
    let entry = null;
    if (isGodEmail(email)) {
      role = 'god';
    } else {
      entry = doc.entries.find((row) => row.email === email);
      role = roleForEmail(doc.entries, email);
    }
    if (!canUseBackside(role)) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }

    const capabilities = resolveCapabilities(entry, role);
    const token = issueSession(email, role);
    return res.status(200).json({
      ok: true,
      token,
      email,
      role,
      roleLabel: roleLabel(role, doc.roles),
      capabilities,
      canManageRoster: Boolean(capabilities.roster),
      canUseNewsletter: Boolean(capabilities.newsletter),
    });
  } catch (err) {
    return sendError(res, err, 'Could not sign in.');
  }
}

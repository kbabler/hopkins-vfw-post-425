import { requireRosterEditor } from './lib/access.js';
import {
  addRosterRole,
  loadRosterDocument,
  removeRoster,
  removeRosterRole,
  setRosterPassword,
  updateRosterPerson,
  updateRosterRouting,
  upsertRoster,
} from './lib/roster-store.js';
import { assignableRoles, GOD_EMAIL, godCapabilities, resolveCapabilities, roleLabel } from './lib/roles.js';
import { readBody, sendError } from './lib/http.js';

function hasPersonalPassword(record) {
  return Boolean(record?.salt && record?.hash);
}

function publicRoster(doc) {
  return [
    {
      email: GOD_EMAIL,
      role: 'god',
      roleLabel: roleLabel('god', doc.roles),
      locked: true,
      hasPersonalPassword: hasPersonalPassword(doc.godPassword),
      capabilities: godCapabilities(),
      name: doc.godContact?.name || '',
      phone: doc.godContact?.phone || '',
      postAlias: doc.godRouting?.postAlias || '',
      routingEnabled: Boolean(doc.godRouting?.routingEnabled),
      alertHall: Boolean(doc.godAlerts?.alertHall),
      alertMembership: Boolean(doc.godAlerts?.alertMembership),
    },
    ...doc.entries.map((entry) => ({
      email: entry.email,
      role: entry.role,
      roleLabel: roleLabel(entry.role, doc.roles),
      locked: false,
      hasPersonalPassword: hasPersonalPassword(entry.password),
      capabilities: resolveCapabilities(entry, entry.role),
      name: entry.name || '',
      phone: entry.phone || '',
      postAlias: entry.postAlias || '',
      routingEnabled: Boolean(entry.routingEnabled),
      alertHall: Boolean(entry.alertHall),
      alertMembership: Boolean(entry.alertMembership),
      updatedAt: entry.updatedAt || '',
    })),
  ];
}

function rosterResponse(doc) {
  return { ok: true, roster: publicRoster(doc), roles: assignableRoles(doc.roles) };
}

export default async function handler(req, res) {
  try {
    const auth = await requireRosterEditor(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (req.method === 'GET') {
      const doc = await loadRosterDocument();
      return res.status(200).json(rosterResponse(doc));
    }

    const body = readBody(req);
    if (req.method === 'PUT' || req.method === 'POST') {
      const routingOnly =
        (body.postAlias !== undefined || body.routingEnabled !== undefined) &&
        body.role == null &&
        body.capabilities == null &&
        !body.password &&
        !body.action;
      if (body.action === 'update-person') {
        const result = await updateRosterPerson(body.email, {
          name: body.name,
          phone: body.phone,
          role: body.role,
        });
        const doc = await loadRosterDocument();
        return res.status(200).json({ ...rosterResponse(doc), swap: result.swap });
      } else if (body.action === 'add-role') {
        await addRosterRole(body.label, body.capabilities);
      } else if (body.action === 'remove-role') {
        await removeRosterRole(body.roleId || body.role);
      } else if (routingOnly) {
        await updateRosterRouting(body.email, body.postAlias, body.routingEnabled, {
          alertHall: body.alertHall,
          alertMembership: body.alertMembership,
        });
      } else {
        const passwordOnly = body.password && body.role == null && body.capabilities == null;
        if (passwordOnly) {
          await setRosterPassword(body.email, body.password, auth.role);
        } else {
          await upsertRoster(body.email, body.role, auth.email || 'god', {
            password: body.password,
            capabilities: body.capabilities,
            postAlias: body.postAlias,
            routingEnabled: body.routingEnabled,
            alertHall: body.alertHall,
            alertMembership: body.alertMembership,
            name: body.name,
            phone: body.phone,
          });
        }
      }
      const doc = await loadRosterDocument();
      return res.status(200).json(rosterResponse(doc));
    }

    if (req.method === 'DELETE') {
      if (body.roleId || body.action === 'remove-role') {
        await removeRosterRole(body.roleId || body.role);
      } else {
        await removeRoster(body.email);
      }
      const doc = await loadRosterDocument();
      return res.status(200).json(rosterResponse(doc));
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return sendError(res, err, 'Could not update the roster.');
  }
}

#!/usr/bin/env node
/**
 * Local static + /api/* smoke server (no Vercel CLI required).
 * Loads .env.local / .env if present.
 * Newsletter store falls back to .data/newsletter-subscribers.json when KV unset.
 * Calendar store falls back to .data/calendar-events.json when KV unset.
 * Routes match vercel.json: /api/events, /api/events/import, /api/events.ics.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const publicDir = path.join(root, 'public');
const port = Number(process.env.PORT || 4173);

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnvFile(path.join(root, '.env.local'));
loadEnvFile(path.join(root, '.env'));

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

async function readRaw(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function makeFakeRes(res) {
  const bag = { statusCode: 200, headers: {} };
  return {
    setHeader(name, value) {
      bag.headers[name] = value;
      return this;
    },
    getHeader(name) {
      return bag.headers[name];
    },
    status(code) {
      bag.statusCode = code;
      return this;
    },
    json(payload) {
      send(res, bag.statusCode, JSON.stringify(payload), {
        'Content-Type': 'application/json; charset=utf-8',
        ...bag.headers,
      });
      return this;
    },
    send(body) {
      send(res, bag.statusCode, body, bag.headers);
      return this;
    },
  };
}

const notifyModule = await import(pathToFileURL(path.join(root, 'api', 'notify.js')).href);
const notifyHandler = notifyModule.default;
const newsletterModule = await import(pathToFileURL(path.join(root, 'api', 'newsletter.js')).href);
const newsletterHandler = newsletterModule.default;
const eventsModule = await import(pathToFileURL(path.join(root, 'api', 'events.js')).href);
const eventsHandler = eventsModule.default;
const eventsImportModule = await import(pathToFileURL(path.join(root, 'api', 'events-import.js')).href);
const eventsImportHandler = eventsImportModule.default;
const eventsSubscribeModule = await import(pathToFileURL(path.join(root, 'api', 'events-subscribe.js')).href);
const eventsSubscribeHandler = eventsSubscribeModule.default;
const eventsIcsModule = await import(pathToFileURL(path.join(root, 'api', 'events-ics.js')).href);
const eventsIcsHandler = eventsIcsModule.default;
const loginModule = await import(pathToFileURL(path.join(root, 'api', 'login.js')).href);
const loginHandler = loginModule.default;
const rosterModule = await import(pathToFileURL(path.join(root, 'api', 'roster.js')).href);
const rosterHandler = rosterModule.default;
const unsubscribeModule = await import(pathToFileURL(path.join(root, 'api', 'unsubscribe.js')).href);
const unsubscribeHandler = unsubscribeModule.default;
const issuesModule = await import(pathToFileURL(path.join(root, 'api', 'newsletter-issues.js')).href);
const issuesHandler = issuesModule.default;
const uploadModule = await import(pathToFileURL(path.join(root, 'api', 'newsletter-upload.js')).href);
const uploadHandler = uploadModule.default;
const sendModule = await import(pathToFileURL(path.join(root, 'api', 'newsletter-send.js')).href);
const sendHandler = sendModule.default;
const inboundModule = await import(pathToFileURL(path.join(root, 'api', 'inbound-email.js')).href);
const inboundHandler = inboundModule.default;
const inboundTestModule = await import(pathToFileURL(path.join(root, 'api', 'inbound-email-test.js')).href);
const inboundTestHandler = inboundTestModule.default;
const siteModule = await import(pathToFileURL(path.join(root, 'api', 'site.js')).href);
const siteHandler = siteModule.default;
const inquiriesModule = await import(pathToFileURL(path.join(root, 'api', 'inquiries.js')).href);
const inquiriesHandler = inquiriesModule.default;

// Same public paths as vercel.json rewrites, plus the ICS function destination.
const apiRoutes = new Map([
  ['/api/notify', notifyHandler],
  ['/api/newsletter', newsletterHandler],
  ['/api/events', eventsHandler],
  ['/api/events/import', eventsImportHandler],
  ['/api/events/subscribe', eventsSubscribeHandler],
  ['/api/events.ics', eventsIcsHandler],
  ['/api/events-ics', eventsIcsHandler],
  ['/api/login', loginHandler],
  ['/api/roster', rosterHandler],
  ['/api/unsubscribe', unsubscribeHandler],
  ['/api/newsletter-issues', issuesHandler],
  ['/api/newsletter-upload', uploadHandler],
  ['/api/newsletter-send', sendHandler],
  ['/api/inbound-email', inboundHandler],
  ['/api/inbound-email-test', inboundTestHandler],
  ['/api/site', siteHandler],
  ['/api/inquiries', inquiriesHandler],
]);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const apiHandler = apiRoutes.get(url.pathname);

  if (apiHandler) {
    const needsBody = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
    const contentType = String(req.headers['content-type'] || '');
    let body = {};
    let rawBody = null;
    if (needsBody && contentType.includes('multipart/form-data')) {
      rawBody = await readRaw(req);
    } else if (needsBody && (contentType.includes('application/json') || contentType === '')) {
      rawBody = await readRaw(req);
      if (!rawBody.length) body = {};
      else {
        try {
          body = JSON.parse(rawBody.toString('utf8'));
        } catch {
          return send(res, 400, JSON.stringify({ error: 'Invalid JSON' }), {
            'Content-Type': 'application/json',
          });
        }
      }
    } else if (needsBody) {
      await readRaw(req);
    }
    try {
      await apiHandler(
        {
          method: req.method,
          body,
          rawBody,
          headers: req.headers,
          query: Object.fromEntries(url.searchParams.entries()),
          socket: req.socket,
        },
        makeFakeRes(res)
      );
    } catch (err) {
      console.error(err);
      send(res, 500, JSON.stringify({ error: 'Internal server error' }), {
        'Content-Type': 'application/json',
      });
    }
    return;
  }

  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const filePath = path.normalize(path.join(publicDir, rel));
  if (!filePath.startsWith(publicDir)) {
    return send(res, 403, 'Forbidden');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      return send(res, 404, 'Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    send(res, 200, data, { 'Content-Type': mime[ext] || 'application/octet-stream' });
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Hopkins VFW Post 425 local preview: http://127.0.0.1:${port}`);
  console.log(
    process.env.RESEND_API_KEY
      ? 'Resend: configured'
      : 'Resend: unset (notify will skip gracefully)'
  );
  console.log(
    process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN
      ? 'KV store: Vercel KV (newsletter + calendar)'
      : 'KV unset: newsletter .data/newsletter-subscribers.json, issues .data/newsletter-issues.json, calendar .data/calendar-events.json'
  );
  console.log('API routes: /api/notify /api/newsletter /api/newsletter-issues /api/newsletter-upload /api/newsletter-send /api/unsubscribe /api/inbound-email /api/inbound-email-test /api/events /api/events/import /api/events/subscribe /api/events.ics /api/login /api/roster /api/site /api/inquiries');
});

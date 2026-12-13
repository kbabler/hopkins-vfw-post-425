import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { requireNewsletter } from './lib/access.js';
import { requestOrigin } from './lib/email-render.js';
import { sendError } from './lib/http.js';
import { assertImageUpload, extractMultipartFile } from './lib/multipart.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

async function readRawBody(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body);
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function storeImage(req, data, sniffed) {
  const filename = `${randomUUID()}.${sniffed.ext}`;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { put } = await import('@vercel/blob');
    const blob = await put(`newsletter/${filename}`, data, {
      access: 'public',
      contentType: sniffed.contentType,
    });
    return blob.url;
  }
  if (process.env.VERCEL) {
    const err = new Error('Image storage is not linked. Add a Vercel Blob store so BLOB_READ_WRITE_TOKEN is set.');
    err.status = 503;
    throw err;
  }
  const dir = path.join(process.cwd(), 'public', 'uploads', 'newsletter');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), data);
  return `${requestOrigin(req)}/uploads/newsletter/${filename}`;
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await requireNewsletter(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    const contentType = req.headers?.['content-type'] || req.headers?.['Content-Type'] || '';
    const raw = await readRawBody(req);
    const file = extractMultipartFile(raw, contentType);
    const sniffed = assertImageUpload(file);
    const url = await storeImage(req, file, sniffed);
    return res.status(201).json({ ok: true, url });
  } catch (err) {
    return sendError(res, err, 'Could not upload that image.');
  }
}

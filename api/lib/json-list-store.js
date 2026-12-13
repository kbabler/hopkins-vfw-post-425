import fs from 'node:fs';
import path from 'node:path';
import { kvConfigured, kvGetRaw, kvSetRaw } from './kv.js';

/**
 * JSON array in Vercel KV, or a local file when KV is unset and this is not Vercel.
 */
export function jsonListStore({ kvKey, envPath, fileName, label }) {
  function fileStorePath() {
    if (process.env[envPath]) return process.env[envPath];
    return path.join(process.cwd(), '.data', fileName);
  }

  function readFileStore() {
    const filePath = fileStorePath();
    try {
      if (!fs.existsSync(filePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeFileStore(list) {
    const filePath = fileStorePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(list, null, 2), 'utf8');
  }

  function unconfigured() {
    const err = new Error(
      `${label} store not configured. Link Vercel KV (KV_REST_API_URL + KV_REST_API_TOKEN) or see docs/operations.md.`
    );
    err.code = 'STORE_UNCONFIGURED';
    err.status = 503;
    throw err;
  }

  async function load() {
    if (kvConfigured()) {
      const raw = await kvGetRaw(kvKey);
      if (!raw) return { list: [], backend: 'vercel-kv' };
      try {
        const parsed = JSON.parse(raw);
        return { list: Array.isArray(parsed) ? parsed : [], backend: 'vercel-kv' };
      } catch {
        return { list: [], backend: 'vercel-kv' };
      }
    }
    if (process.env.VERCEL) unconfigured();
    return { list: readFileStore(), backend: 'local-file' };
  }

  async function save(list) {
    if (kvConfigured()) {
      await kvSetRaw(kvKey, JSON.stringify(list));
      return { backend: 'vercel-kv' };
    }
    if (process.env.VERCEL) unconfigured();
    writeFileStore(list);
    return { backend: 'local-file' };
  }

  return { load, save };
}

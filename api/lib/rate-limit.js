// In-memory per-IP counter. Each serverless instance has its own map.
// NOTIFY_RATE_LIMIT_PER_IP = max POSTs per hour per IP per endpoint (default 30).
// 0 or a negative value disables the throttle.

const WINDOW_MS = 60 * 60 * 1000;
const buckets = new Map();

export function clientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'] || req.headers?.['X-Forwarded-For'];
  if (forwarded) {
    const ip = String(forwarded).split(',')[0].trim();
    if (ip) return ip;
  }
  return req.socket?.remoteAddress || 'local';
}

export function rateLimit(req, bucketName) {
  const raw = process.env.NOTIFY_RATE_LIMIT_PER_IP;
  const limit = raw == null || String(raw).trim() === '' ? 30 : Number(raw);
  if (!Number.isFinite(limit) || limit <= 0) return { ok: true };

  const key = `${bucketName}:${clientIp(req)}`;
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter((stamp) => now - stamp < WINDOW_MS);
  if (hits.length >= limit) {
    return {
      ok: false,
      status: 429,
      error: 'Too many requests. Please try again later.',
    };
  }
  hits.push(now);
  buckets.set(key, hits);
  return { ok: true };
}

export function isHoneypot(body) {
  return Boolean(String(body?.hp_field ?? '').trim());
}

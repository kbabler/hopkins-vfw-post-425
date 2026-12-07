export function readBody(req) {
  if (req.body == null || req.body === '') return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(req.body)) {
    try {
      return JSON.parse(req.body.toString('utf8') || '{}');
    } catch {
      return {};
    }
  }
  return req.body;
}

export function readQuery(req) {
  return req.query || {};
}

export function sendError(res, err, fallback = 'Request failed.') {
  const status = err?.status || err?.statusCode || (err?.code === 'STORE_UNCONFIGURED' ? 503 : 500);
  if (status >= 500 && err?.code !== 'STORE_UNCONFIGURED') {
    console.error(err);
    return res.status(status).json({ error: fallback });
  }
  return res.status(status).json({ error: err?.message || fallback });
}

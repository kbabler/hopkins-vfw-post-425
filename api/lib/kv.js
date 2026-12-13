export function kvConfigured() {
  return Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
}

export async function kvCommand(command) {
  const base = process.env.KV_REST_API_URL.replace(/\/$/, '');
  const res = await fetch(base, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`KV command failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return res.json();
}

export async function kvGetRaw(key) {
  const data = await kvCommand(['GET', key]);
  return data?.result ?? null;
}

export async function kvSetRaw(key, value) {
  await kvCommand(['SET', key, value]);
}

/** True when the key was created. False when it already existed. */
export async function kvSetNx(key, value, ttlSeconds) {
  const command = ['SET', key, value, 'NX'];
  if (ttlSeconds) command.push('EX', String(ttlSeconds));
  const data = await kvCommand(command);
  return data?.result === 'OK';
}

export async function kvDel(key) {
  await kvCommand(['DEL', key]);
}

import { escapeHtml } from './lib/email-render.js';
import { unsubscribeByToken } from './lib/subscribers.js';

function page(title, message) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;background:#F5F5F6;color:#231F20;font-family:Georgia,'Times New Roman',serif;">
  <main style="max-width:32rem;margin:3rem auto;padding:1.5rem;background:#fff;border:1px solid #C6C8CA;">
    <p style="margin:0 0 0.5rem;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#991A1E;">Hopkins VFW Post 425</p>
    <h1 style="margin:0 0 0.75rem;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:1.6rem;">${escapeHtml(title)}</h1>
    <p style="margin:0 0 1.25rem;line-height:1.5;">${escapeHtml(message)}</p>
    <p style="margin:0;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:0.95rem;"><a href="/" style="color:#164C83;">Back to the Post</a></p>
  </main>
</body>
</html>`;
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const token = String(req.query?.token || '').trim();
    let found = false;
    try {
      const result = await unsubscribeByToken(token);
      found = result.found;
    } catch (err) {
      console.error('unsubscribe error:', err);
      if (req.method === 'POST') {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.status(200).send('OK');
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res
        .status(503)
        .send(page('Newsletter', 'The list is temporarily unavailable. Please try this link again in a few minutes.'));
    }

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');

    if (req.method === 'POST') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send('OK');
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (!found) {
      return res.status(200).send(page('This link is not valid', 'This unsubscribe link is not valid.'));
    }
    return res
      .status(200)
      .send(
        page(
          'You are unsubscribed',
          'You will no longer receive the Hopkins VFW Post 425 newsletter. You can join again anytime from the website.'
        )
      );
  } catch (err) {
    console.error('unsubscribe error:', err);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(500).send(page('Newsletter', 'Something went wrong. Please try again.'));
  }
}

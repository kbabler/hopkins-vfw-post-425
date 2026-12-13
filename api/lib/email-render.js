const DEFAULT_ADDRESS = '100 Shady Oak Rd, Hopkins, MN 55343';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function unescapeHtml(value) {
  return String(value ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function safeUrl(escapedUrl, { mailto = false } = {}) {
  const raw = unescapeHtml(escapedUrl).trim();
  if (!raw || /[\s<>"']/.test(raw)) return '';
  try {
    const url = new URL(raw);
    const protocol = url.protocol.toLowerCase();
    if (protocol === 'http:' || protocol === 'https:') return escapeHtml(url.toString());
    if (mailto && protocol === 'mailto:' && url.pathname.includes('@')) return escapeHtml(url.toString());
    return '';
  } catch {
    return '';
  }
}

function renderInline(escaped) {
  let html = escaped;
  html = html.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (all, alt, url) => {
    const href = safeUrl(url);
    if (!href) return alt;
    return `<img src="${href}" alt="${alt}" width="560" style="max-width:100%;width:100%;height:auto;display:block;border:0;margin:8px 0;">`;
  });
  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, text, url) => {
    const href = safeUrl(url, { mailto: true });
    if (!href) return text;
    return `<a href="${href}" style="color:#164C83;text-decoration:underline;">${text}</a>`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
  return html;
}

function formatEventDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!match) return escapeHtml(iso || '');
  const stamp = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return escapeHtml(
    new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(stamp)
  );
}

function eventCard(event) {
  if (!event) {
    return `<p style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.5;color:#626366;">This event is no longer on the calendar.</p>`;
  }
  const description = escapeHtml(event.description || 'Join us at Hopkins VFW Post 425.').replace(
    /\n/g,
    '<br>'
  );
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;border:1px solid #C6C8CA;border-left:4px solid #991A1E;">
    <tr>
      <td style="padding:12px 14px;font-family:Georgia,'Times New Roman',serif;color:#231F20;">
        <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#991A1E;margin-bottom:4px;">${escapeHtml(event.category || 'Event')}</div>
        <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:18px;font-weight:700;line-height:1.3;margin-bottom:4px;">${escapeHtml(event.title || 'Post event')}</div>
        <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:13px;color:#626366;margin-bottom:8px;">${formatEventDate(event.date)} · ${escapeHtml(event.time || '')}</div>
        <div style="font-size:15px;line-height:1.55;">${description}</div>
      </td>
    </tr>
  </table>`;
}

function eventPlain(event) {
  if (!event) return '- Event no longer on the calendar';
  return `- ${event.title || 'Post event'} | ${event.date || ''} | ${event.time || ''} | ${event.category || ''}\n  ${event.description || ''}`;
}

export function renderBody(markdown, events) {
  const byId = new Map((events || []).map((event) => [String(event.id), event]));
  const lines = String(markdown || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const htmlBlocks = [];
  const plainBlocks = [];
  let para = [];
  let list = null;

  function flushPara() {
    if (!para.length) return;
    const inner = para.map((line) => renderInline(escapeHtml(line))).join('<br>');
    htmlBlocks.push(
      `<p style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.6;color:#231F20;">${inner}</p>`
    );
    plainBlocks.push(para.join('\n'));
    para = [];
  }

  function flushList() {
    if (!list) return;
    const tag = list.type === 'ol' ? 'ol' : 'ul';
    const items = list.items
      .map(
        (item) =>
          `<li style="margin:0 0 6px;">${renderInline(escapeHtml(item))}</li>`
      )
      .join('');
    htmlBlocks.push(
      `<${tag} style="margin:0 0 16px;padding-left:22px;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.55;color:#231F20;">${items}</${tag}>`
    );
    plainBlocks.push(
      list.items
        .map((item, index) => `${list.type === 'ol' ? `${index + 1}.` : '-'} ${item}`)
        .join('\n')
    );
    list = null;
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }
    const eventMatch = trimmed.match(/^\[\[event:([A-Za-z0-9_-]+)\]\]$/);
    if (eventMatch) {
      flushPara();
      flushList();
      const event = byId.get(eventMatch[1]);
      htmlBlocks.push(eventCard(event));
      plainBlocks.push(eventPlain(event));
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      flushPara();
      flushList();
      htmlBlocks.push('<hr style="border:0;border-top:1px solid #C6C8CA;margin:18px 0;">');
      plainBlocks.push('---');
      continue;
    }
    const heading = trimmed.match(/^(#{2,3})\s+(.+)$/);
    if (heading) {
      flushPara();
      flushList();
      const tag = heading[1] === '##' ? 'h2' : 'h3';
      const size = tag === 'h2' ? '22px' : '18px';
      htmlBlocks.push(
        `<${tag} style="margin:18px 0 8px;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:${size};line-height:1.3;font-weight:700;color:#231F20;">${renderInline(escapeHtml(heading[2]))}</${tag}>`
      );
      plainBlocks.push(heading[2]);
      continue;
    }
    const bullet = trimmed.match(/^[-*]\s+(.+)$/);
    if (bullet) {
      flushPara();
      if (!list || list.type !== 'ul') {
        flushList();
        list = { type: 'ul', items: [] };
      }
      list.items.push(bullet[1]);
      continue;
    }
    const numbered = trimmed.match(/^\d+\.\s+(.+)$/);
    if (numbered) {
      flushPara();
      if (!list || list.type !== 'ol') {
        flushList();
        list = { type: 'ol', items: [] };
      }
      list.items.push(numbered[1]);
      continue;
    }
    flushList();
    para.push(trimmed);
  }
  flushPara();
  flushList();
  return { html: htmlBlocks.join('\n'), plain: plainBlocks.filter(Boolean).join('\n\n') };
}

export function requestOrigin(req) {
  const configured = String(process.env.SITE_PUBLIC_URL || '')
    .trim()
    .replace(/\/$/, '');
  if (configured) return configured;
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim();
  if (!host) return 'https://vfwpost425.org';
  const forwarded = String(req?.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim();
  const proto =
    forwarded || (host.startsWith('127.') || host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export function renderNewsletterEmail({
  subject,
  preheader,
  bodyMarkdown,
  events,
  address,
  unsubscribeUrl,
  origin,
}) {
  const safeSubject = String(subject || 'Hopkins VFW Post 425 Update').trim().slice(0, 200);
  const safePreheader = String(preheader || '').trim().slice(0, 200);
  const safeAddress = String(address || DEFAULT_ADDRESS).trim().slice(0, 200) || DEFAULT_ADDRESS;
  const body = renderBody(bodyMarkdown, events);
  const logo = origin
    ? `<img src="${escapeHtml(`${origin}/assets/logos/post-logo-white.png`)}" width="168" alt="Veterans of Foreign Wars" style="display:block;border:0;height:auto;max-width:168px;margin-bottom:12px;">`
    : '';
  const unsub = unsubscribeUrl
    ? `<br><a href="${escapeHtml(unsubscribeUrl)}" style="color:#C6C8CA;text-decoration:underline;">Unsubscribe</a>`
    : '';
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(safeSubject)}</title>
</head>
<body style="margin:0;padding:0;background:#F5F5F6;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(safePreheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F5F6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border:1px solid #C6C8CA;">
          <tr>
            <td style="background:#231F20;padding:22px 20px;border-bottom:4px solid #A79055;">
              ${logo}
              <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#A79055;margin-bottom:8px;">Veterans of Foreign Wars</div>
              <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:24px;font-weight:700;color:#FFFFFF;line-height:1.25;">Hopkins VFW Post 425</div>
              <div style="font-family:Roboto,Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#C6C8CA;margin-top:8px;">NO ONE DOES MORE FOR VETERANS</div>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 16px 8px;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:22px;font-weight:700;line-height:1.3;color:#231F20;">${escapeHtml(safeSubject)}</td>
          </tr>
          <tr>
            <td style="padding:8px 16px 16px;">
              ${body.html || '<p style="margin:0;font-family:Georgia,serif;font-size:16px;color:#626366;">This issue has no body yet.</p>'}
            </td>
          </tr>
          <tr>
            <td style="padding:14px 16px;background:#231F20;color:#C6C8CA;font-family:Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.55;text-align:center;">
              George R. Wolff VFW Post 425<br>
              ${escapeHtml(safeAddress)}${unsub}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  const plain = [
    safeSubject,
    safePreheader,
    body.plain,
    `George R. Wolff VFW Post 425`,
    safeAddress,
    unsubscribeUrl ? `Unsubscribe: ${unsubscribeUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  return { subject: safeSubject, html, plain };
}

export { DEFAULT_ADDRESS };

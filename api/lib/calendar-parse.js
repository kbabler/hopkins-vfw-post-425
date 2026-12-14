const CATEGORY_OPTIONS = ['Raffle & Food', 'Live Music', 'Post Meeting', 'Community', 'Hall Reserved'];

export function normalizeCategory(raw, fallback = 'Community') {
  const value = String(raw || '').trim();
  if (!value) return fallback;
  const lower = value.toLowerCase();
  if (lower.includes('raffle') || lower.includes('food') || lower.includes('taco')) {
    return 'Raffle & Food';
  }
  if (lower.includes('music') || lower.includes('band') || lower.includes('live')) {
    return 'Live Music';
  }
  if (lower.includes('meeting') || lower.includes('post')) {
    return 'Post Meeting';
  }
  if (CATEGORY_OPTIONS.includes(value)) return value;
  return CATEGORY_OPTIONS.includes(fallback) ? fallback : 'Community';
}

function unfoldIcs(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

function parseIcsDateTime(value) {
  if (!value) return null;
  const raw = String(value).trim();
  const dateOnly = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly) {
    return { date: `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`, minutes: null };
  }
  const dateTime = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?Z?$/i);
  if (dateTime) {
    const hours = Number(dateTime[4]);
    const mins = Number(dateTime[5]);
    return {
      date: `${dateTime[1]}-${dateTime[2]}-${dateTime[3]}`,
      minutes: hours * 60 + mins,
    };
  }
  return null;
}

function formatMinutes(total) {
  if (total == null || Number.isNaN(total)) return '';
  let h = Math.floor(total / 60) % 24;
  const m = total % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  h %= 12;
  if (h === 0) h = 12;
  return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
}

function icsProp(block, name) {
  const re = new RegExp(`^${name}(?:;[^:]*)?:(.*)$`, 'im');
  const match = block.match(re);
  return match
    ? match[1].trim().replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\\\/g, '\\')
    : '';
}

export function parseIcsEvents(text, defaultCategory) {
  const unfolded = unfoldIcs(text);
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  const events = [];

  blocks.forEach((chunk) => {
    const block = chunk.split(/END:VEVENT/i)[0] || '';
    const summary = icsProp(block, 'SUMMARY');
    if (!summary) return;

    const startParsed = parseIcsDateTime(icsProp(block, 'DTSTART'));
    const endParsed = parseIcsDateTime(icsProp(block, 'DTEND'));
    if (!startParsed?.date) return;

    let time = 'All day';
    if (startParsed.minutes != null) {
      const startLabel = formatMinutes(startParsed.minutes);
      const endLabel =
        endParsed?.minutes != null && endParsed.date === startParsed.date
          ? formatMinutes(endParsed.minutes)
          : '';
      time = endLabel ? `${startLabel} – ${endLabel}` : startLabel;
    }

    const description = icsProp(block, 'DESCRIPTION');
    const categories = icsProp(block, 'CATEGORIES');
    events.push({
      title: summary,
      date: startParsed.date,
      time,
      category: normalizeCategory(categories.split(',')[0], defaultCategory),
      description: description || '',
      source: 'ics',
    });
  });

  return events;
}

function parseCsvLine(line) {
  const cells = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

function normalizeCsvDate(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const us = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) {
    return `${us[3]}-${String(us[1]).padStart(2, '0')}-${String(us[2]).padStart(2, '0')}`;
  }
  const compact = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  return '';
}

export function parseCsvEvents(text, defaultCategory) {
  const lines = String(text || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]).map((header) => header.toLowerCase().replace(/\s+/g, ''));
  const idx = (aliases) => headers.findIndex((header) => aliases.includes(header));

  const titleIdx = idx(['title', 'summary', 'event', 'name', 'eventtitle']);
  const dateIdx = idx(['date', 'startdate', 'eventdate', 'day']);
  const timeIdx = idx(['time', 'when', 'hours', 'starttime']);
  const catIdx = idx(['category', 'categories', 'type', 'tag']);
  const descIdx = idx(['description', 'details', 'notes', 'desc']);

  if (titleIdx < 0 || dateIdx < 0) {
    const err = new Error('CSV needs at least title and date columns.');
    err.status = 400;
    throw err;
  }

  const events = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const title = cols[titleIdx] || '';
    const date = normalizeCsvDate(cols[dateIdx]);
    if (!title || !date) continue;
    events.push({
      title,
      date,
      time: (cols[timeIdx] || '').trim() || 'TBD',
      category: normalizeCategory(cols[catIdx], defaultCategory),
      description: (cols[descIdx] || '').trim(),
      source: 'csv',
    });
  }
  return events;
}

export function parseCalendarText(text, { filename = '', defaultCategory = 'Community' } = {}) {
  const name = String(filename || '').toLowerCase();
  const body = String(text || '');
  if (!body.trim()) return [];
  if (name.endsWith('.ics') || /BEGIN:VCALENDAR/i.test(body)) {
    return parseIcsEvents(body, defaultCategory);
  }
  if (name.endsWith('.csv') || /,/.test(body.split(/\r?\n/)[0] || '')) {
    return parseCsvEvents(body, defaultCategory);
  }
  const err = new Error('Unsupported file. Use .ics or .csv.');
  err.status = 400;
  throw err;
}

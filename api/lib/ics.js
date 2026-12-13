import { TIME_ZONE, addDays, parseTimeRange } from './calendar-store.js';
import { icsRecurrenceRule } from './recurrence.js';

function icsEscape(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\n|\r/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function fold(line) {
  if (line.length <= 75) return line;
  let output = '';
  let index = 0;
  while (index < line.length) {
    const take = index === 0 ? 75 : 74;
    if (index) output += '\r\n ';
    output += line.slice(index, index + take);
    index += take;
  }
  return output;
}

function icsUtc(iso) {
  const date = new Date(iso || Date.now());
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  return safe.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function compactDate(isoDate) {
  return String(isoDate).replace(/-/g, '');
}

function hhmmss(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}${String(minutes).padStart(2, '0')}00`;
}

function eventBounds(event) {
  const parsed = parseTimeRange(event.time);
    if (!parsed.allDay && parsed.startMin != null) {
    const endDate = parsed.endMin >= 24 * 60
      ? addDays(event.date, Math.floor(parsed.endMin / (24 * 60)))
      : event.date;
    return {
      allDay: false,
      start: `${compactDate(event.date)}T${hhmmss(parsed.startMin)}`,
      end: `${compactDate(endDate)}T${hhmmss(parsed.endMin)}`,
    };
  }
  return {
    allDay: true,
    start: compactDate(event.date),
    end: compactDate(addDays(event.date, 1)),
  };
}

export function buildIcs(events) {
  const prodId = String(process.env.CALENDAR_ICS_PRODUCT_ID || '').trim()
    || '-//Hopkins VFW Post 425//Calendar//EN';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${icsEscape(prodId)}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Hopkins VFW Post 425',
    `X-WR-TIMEZONE:${TIME_ZONE}`,
    'BEGIN:VTIMEZONE',
    `TZID:${TIME_ZONE}`,
    `X-LIC-LOCATION:${TIME_ZONE}`,
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:-0600',
    'TZOFFSETTO:-0500',
    'TZNAME:CDT',
    'DTSTART:19700308T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:-0500',
    'TZOFFSETTO:-0600',
    'TZNAME:CST',
    'DTSTART:19701101T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  for (const event of events) {
    const bounds = eventBounds(event);
    const uid = `${event.id}@vfwpost425.org`;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${icsEscape(uid)}`);
    lines.push(`SEQUENCE:${Number(event.sequence || 0)}`);
    lines.push(`DTSTAMP:${icsUtc(event.updatedAt)}`);
    lines.push(`LAST-MODIFIED:${icsUtc(event.updatedAt)}`);
    if (bounds.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${bounds.start}`);
      lines.push(`DTEND;VALUE=DATE:${bounds.end}`);
    } else {
      lines.push(`DTSTART;TZID=${TIME_ZONE}:${bounds.start}`);
      lines.push(`DTEND;TZID=${TIME_ZONE}:${bounds.end}`);
    }
    const rule = icsRecurrenceRule(event.date, event.recurrence, { allDay: bounds.allDay });
    if (rule) lines.push(`RRULE:${rule}`);
    lines.push(`SUMMARY:${icsEscape(event.title)}`);
    if (event.description) lines.push(`DESCRIPTION:${icsEscape(event.description)}`);
    if (event.category) lines.push(`CATEGORIES:${icsEscape(event.category)}`);
    lines.push(`STATUS:${event.status === 'CANCELLED' ? 'CANCELLED' : 'CONFIRMED'}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

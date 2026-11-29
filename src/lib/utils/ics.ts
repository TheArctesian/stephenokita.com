/**
 * Pure iCalendar (ICS) parsing for the "Where I'll be" feed.
 * No network and no env, so the date rules can be tested on their own.
 */

export interface CalendarEvent {
  uid: string;
  summary: string;
  location: string | null;
  description: string | null;
  start: number;
  end: number | null;
  allDay: boolean;
  tentative: boolean;
}

function unfoldLines(raw: string): string[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

function unescapeText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function parseIcsDate(value: string, isDateOnly: boolean): number | null {
  if (isDateOnly) {
    const m = value.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  const m = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  const [_, y, mo, d, h, mi, s, z] = m;
  if (z === 'Z') {
    return Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  }
  return new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)).getTime();
}

/** "Unknown?" / "Unknown (?)" — a trailing question mark marks the trip tentative. */
function splitTentativeSummary(summary: string): { summary: string; tentative: boolean } {
  const trimmed = summary.trim();
  const stripped = trimmed.replace(/(?:\s*[（(]?\s*[?？]+\s*[)）]?)+$/u, '').trim();
  if (stripped && stripped !== trimmed) return { summary: stripped, tentative: true };
  return { summary: trimmed, tentative: false };
}

/** RFC 5545 duration (`P3D`, `P1W`, `PT2H`). Null when the value isn't a duration. */
function parseDurationMs(value: string): number | null {
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(
    value
  );
  if (!match) return null;
  const [, sign, weeks, days, hours, minutes, seconds] = match;
  if (!weeks && !days && !hours && !minutes && !seconds) return null;
  const n = (part?: string) => Number(part || 0);
  const ms =
    (((n(weeks) * 7 + n(days)) * 24 + n(hours)) * 60 + n(minutes)) * 60 * 1000 + n(seconds) * 1000;
  return sign === '-' ? -ms : ms;
}

export function parseEvents(ics: string): CalendarEvent[] {
  const lines = unfoldLines(ics);
  const events: CalendarEvent[] = [];
  let current:
    | (Partial<CalendarEvent> & {
        _startIsDate?: boolean;
        _statusTentative?: boolean;
        _durationMs?: number;
      })
    | null = null;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      current = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current && current.start != null && current.summary) {
        const { summary, tentative: titleTentative } = splitTentativeSummary(current.summary);
        let end = current.end ?? null;
        // DURATION stands in for a missing DTEND. DTEND wins when both appear.
        if (end == null && current._durationMs != null) {
          end = current.start + current._durationMs;
        }
        events.push({
          uid: current.uid ?? '',
          summary,
          location: current.location ?? null,
          description: current.description ?? null,
          start: current.start,
          end,
          allDay: current._startIsDate ?? false,
          tentative: titleTentative || current._statusTentative === true,
        });
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const rawKey = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const [name, ...paramParts] = rawKey.split(';');
    const params = Object.fromEntries(
      paramParts.map((p) => {
        const [k, v] = p.split('=');
        return [k.toUpperCase(), v ?? ''];
      })
    );

    switch (name.toUpperCase()) {
      case 'UID':
        current.uid = value;
        break;
      case 'SUMMARY':
        current.summary = unescapeText(value);
        break;
      case 'LOCATION':
        current.location = unescapeText(value) || null;
        break;
      case 'DESCRIPTION':
        current.description = unescapeText(value) || null;
        break;
      case 'DTSTART': {
        const isDate = params.VALUE === 'DATE';
        const ts = parseIcsDate(value, isDate);
        if (ts != null) {
          current.start = ts;
          current._startIsDate = isDate;
        }
        break;
      }
      case 'DTEND': {
        const isDate = params.VALUE === 'DATE';
        const ts = parseIcsDate(value, isDate);
        if (ts != null) current.end = ts;
        break;
      }
      case 'DURATION': {
        const ms = parseDurationMs(value);
        if (ms != null) current._durationMs = ms;
        break;
      }
      case 'STATUS':
        if (value.trim().toUpperCase() === 'TENTATIVE') current._statusTentative = true;
        break;
    }
  }

  return events;
}

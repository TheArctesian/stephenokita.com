/**
 * Date-range and ICS cases for the "Where I'll be" list.
 * Run: bun src/lib/utils/where.test.ts
 */
import { formatEventRange, isCurrent } from './dates';
import { parseEvents } from './ics';

const DAY = 24 * 60 * 60 * 1000;
const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);

let failed = 0;
function check(label: string, actual: unknown, expected: unknown) {
  if (actual !== expected) {
    failed += 1;
    console.error(`FAIL ${label}\n  expected: ${expected}\n  actual:   ${actual}`);
  }
}

const allDay = (
  summary: string,
  start: number,
  end: number | null,
  tentative = false
) => ({ summary, start, end: end ?? undefined, allDay: true, tentative });

// Exclusive DTEND (RFC): one day is start … start+1, labeled as a single date.
check(
  'exclusive single day',
  formatEventRange(allDay('Zurich, Switzerland', utc(2027, 1, 2), utc(2027, 1, 3))),
  'Jan 2'
);

// The screenshot bug: DTEND stored on the start day, then minus one day.
check(
  'inclusive single day does not run backwards',
  formatEventRange(allDay('Zurich, Switzerland', utc(2027, 1, 2), utc(2027, 1, 2))),
  'Jan 2'
);
check(
  'end before start collapses to the start day',
  formatEventRange(allDay('Zurich, Switzerland', utc(2027, 1, 2), utc(2027, 1, 1))),
  'Jan 2'
);
check(
  'missing end is one day',
  formatEventRange(allDay('Zurich, Switzerland', utc(2027, 1, 2), null)),
  'Jan 2'
);

// Inclusive timestamp on the last day (23:59Z), not a second exclusive shift.
check(
  'inclusive datetime end keeps its own day',
  formatEventRange(allDay('Flims, Switzerland', utc(2027, 1, 3), utc(2027, 1, 6) + 23 * 60 * 60 * 1000)),
  'Jan 3 – Jan 6'
);

// Live feed as of Nov 2026, after the Zurich DTEND correction.
// Each exclusive end is the next event's start, so labels share no day.
const live = [
  ['Nov 28 – Dec 18', utc(2026, 11, 28), utc(2026, 12, 19)],
  ['Dec 19 – Dec 21', utc(2026, 12, 19), utc(2026, 12, 22)],
  ['Dec 22 – Jan 1', utc(2026, 12, 22), utc(2027, 1, 2)],
  ['Jan 2', utc(2027, 1, 2), utc(2027, 1, 3)],
  ['Jan 3 – Jan 6', utc(2027, 1, 3), utc(2027, 1, 7)],
  ['Jan 7 – Jan 11', utc(2027, 1, 7), utc(2027, 1, 12)],
  ['Jan 12 – May 8', utc(2027, 1, 12), utc(2027, 5, 9)],
] as const;

let previousLast = -1;
for (const [label, start, end] of live) {
  check(label, formatEventRange(allDay(label, start, end)), label);
  const lastIncluded = end - DAY;
  if (previousLast >= 0 && lastIncluded <= previousLast) {
    failed += 1;
    console.error(`FAIL adjacent overlap at ${label}`);
  }
  // The next trip starts on the day after this one ends.
  previousLast = lastIncluded;
}

const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:zurich-inclusive
SUMMARY:Zurich\\, Switzerland
DTSTART;VALUE=DATE:20270102
DTEND;VALUE=DATE:20270102
END:VEVENT
BEGIN:VEVENT
UID:unknown
SUMMARY:Unknown?
DTSTART;VALUE=DATE:20270107
DTEND;VALUE=DATE:20270112
END:VEVENT
BEGIN:VEVENT
UID:status-only
SUMMARY:Maybe London
STATUS:TENTATIVE
DTSTART;VALUE=DATE:20270103
DURATION:P4D
END:VEVENT
BEGIN:VEVENT
UID:folded
SUMMARY:Hong Kong
 , HK
DTSTART;VALUE=DATE:20261222
DTEND;VALUE=DATE:20270102
END:VEVENT
END:VCALENDAR`;

const parsed = parseEvents(ics);
const byUid = Object.fromEntries(parsed.map((event) => [event.uid, event]));

check('inclusive ics label', formatEventRange(byUid['zurich-inclusive']), 'Jan 2');
check('inclusive ics still all-day', byUid['zurich-inclusive'].allDay, true);
check('trailing ? stripped', byUid['unknown'].summary, 'Unknown');
check('trailing ? is tentative', byUid['unknown'].tentative, true);
check('unknown range', formatEventRange(byUid['unknown']), 'Jan 7 – Jan 11');
check('status tentative keeps title', byUid['status-only'].summary, 'Maybe London');
check('status tentative flag', byUid['status-only'].tentative, true);
check('duration stands in for dtend', formatEventRange(byUid['status-only']), 'Jan 3 – Jan 6');
check('folded summary', byUid['folded'].summary, 'Hong Kong, HK');
check('exclusive multi-day across the year', formatEventRange(byUid['folded']), 'Dec 22 – Jan 1');
check('comma unescape', byUid['zurich-inclusive'].summary, 'Zurich, Switzerland');

const startOfToday = Math.floor(Date.now() / DAY) * DAY;
check(
  'inclusive single day is current through that UTC day',
  isCurrent(allDay('today', startOfToday, startOfToday)),
  true
);
check(
  'exclusive single day is current through that UTC day',
  isCurrent(allDay('today', startOfToday, startOfToday + DAY)),
  true
);
check(
  'yesterday is not current',
  isCurrent(allDay('yesterday', startOfToday - DAY, startOfToday)),
  false
);

const talkStart = Date.UTC(2026, 5, 6, 15, 0, 0);
check(
  'timed same-day range is unchanged',
  formatEventRange({
    summary: 'Talk',
    start: talkStart,
    end: talkStart + 60 * 60 * 1000,
    allDay: false,
  }),
  'Jun 6, 3:00 PM – 4:00 PM'
);

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log('where tests passed');

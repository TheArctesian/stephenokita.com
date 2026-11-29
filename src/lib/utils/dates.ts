/**
 * Date / time formatting helpers for the home page activity feed and
 * the upcoming-events ("Where I'll be") list. Pure, typed functions
 * extracted from the page so the markup stays presentational.
 *
 * Locale-aware: English locales keep the existing en-US format (unchanged),
 * while zh-* locales render native Chinese dates and relative/countdown words.
 */
import type { LocaleCode } from "$lib/stores/locale";

export interface CalendarEvent {
  uid?: string;
  summary: string;
  location?: string | null;
  start: number;
  end?: number | null;
  allDay?: boolean;
  tentative?: boolean;
}

const isZh = (locale: LocaleCode) => locale.startsWith("zh");

// English keeps the established en-US date format; Chinese uses its own locale
// so months/years/times render natively (e.g. 2026年6月6日).
const intlLocale = (locale: LocaleCode): string => (isZh(locale) ? locale : "en-US");

/** "Jun 6, 2026" (en) / "2026年6月6日" (zh) from an ISO string / timestamp. */
export function formatDate(
  dateStr: string | number | null | undefined,
  locale: LocaleCode = "en-GB",
): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return d.toLocaleDateString(intlLocale(locale), {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Coarse "x mins/hours/days ago" (en) / "N 分鐘前" (zh) relative to now. */
export function formatRelative(
  timestamp: number | null | undefined,
  locale: LocaleCode = "en-GB",
): string {
  if (!timestamp) return "";
  const zh = isZh(locale);
  const hant = locale === "zh-Hant";
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return zh ? (hant ? "剛剛" : "刚刚") : "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60)
    return zh
      ? `${mins} ${hant ? "分鐘前" : "分钟前"}`
      : `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24)
    return zh
      ? `${hours} ${hant ? "小時前" : "小时前"}`
      : `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return zh ? `${days} 天前` : `${days} day${days === 1 ? "" : "s"} ago`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC calendar-day index. All-day instants are stored as UTC midnight. */
function utcDayIndex(timestamp: number): number {
  return Math.floor(timestamp / DAY_MS);
}

/**
 * UTC midnight of the last day an all-day event includes.
 *
 * RFC 5545: a VALUE=DATE DTEND is exclusive, so the displayed end is DTEND
 * minus one day. A one-day event is stored as DTEND = DTSTART + 1 day and
 * must render as a single date ("Jan 2"), not a range.
 *
 * Some feeds (and the Zurich entry before its DTEND was corrected) store the
 * end inclusively, on the start day itself. Subtracting a day from that bound
 * produces a range that ends before it starts ("Jan 2 – Jan 1"). An end on or
 * before the start is not a usable exclusive bound, so the event lasts exactly
 * the start day. A non-midnight end is an inclusive timestamp on its own UTC
 * day and is not shifted back a second time.
 */
export function allDayLastDay(start: number, end?: number | null): number {
  if (end == null || end <= start) return utcDayIndex(start) * DAY_MS;
  const exclusiveMidnight = end % DAY_MS === 0 && start % DAY_MS === 0;
  if (!exclusiveMidnight) return utcDayIndex(end) * DAY_MS;
  const last = end - DAY_MS;
  return last < start ? utcDayIndex(start) * DAY_MS : last;
}

/**
 * First instant the event is no longer happening. All-day events cover the
 * whole UTC day of {@link allDayLastDay}. Timed events with no usable end
 * last one hour, matching the previous fallback.
 */
export function eventExclusiveEnd(event: {
  start: number;
  end?: number | null;
  allDay?: boolean;
}): number {
  if (!event.allDay) {
    if (event.end != null && event.end > event.start) return event.end;
    return event.start + 60 * 60 * 1000;
  }
  return allDayLastDay(event.start, event.end) + DAY_MS;
}

/** "Jun 6" or "Jun 6, 3:00 PM" (en) / native (zh) depending on `allDay`. */
export function formatEventDate(
  start: number | null | undefined,
  allDay?: boolean,
  locale: LocaleCode = "en-GB",
): string {
  if (!start) return "";
  const d = new Date(start);
  return d.toLocaleDateString(intlLocale(locale), {
    month: "short",
    day: "numeric",
    // All-day dates are parsed as UTC midnight, so render them in UTC too —
    // otherwise a west-of-UTC viewer sees the previous calendar day.
    ...(allDay ? { timeZone: "UTC" } : { hour: "numeric", minute: "2-digit" }),
  });
}

/** Renders an event's start (– end) range, collapsing same-day ranges. */
export function formatEventRange(
  event: CalendarEvent | null | undefined,
  locale: LocaleCode = "en-GB",
): string {
  if (!event?.start) return "";
  const startStr = formatEventDate(event.start, event.allDay, locale);

  if (event.allDay) {
    const last = allDayLastDay(event.start, event.end);
    // A single included day, or an end that collapsed onto the start.
    if (utcDayIndex(last) <= utcDayIndex(event.start)) return startStr;
    return `${startStr} – ${formatEventDate(last, true, locale)}`;
  }

  if (event.end == null || event.end <= event.start) return startStr;
  const start = new Date(event.start);
  const end = new Date(event.end);
  const sameDay =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate();
  if (sameDay) {
    return `${startStr} – ${end.toLocaleTimeString(intlLocale(locale), {
      hour: "numeric",
      minute: "2-digit",
    })}`;
  }
  return `${startStr} – ${formatEventDate(event.end, false, locale)}`;
}

/** True while an event is currently happening (between start and end). */
export function isCurrent(event: CalendarEvent | null | undefined): boolean {
  if (!event?.start) return false;
  const now = Date.now();
  if (event.start > now) return false;
  return eventExclusiveEnd(event) > now;
}

/** Human countdown: "now"/"today"/"in N days" (en) or "現在"/"今天"/"N 天後" (zh). */
export function eventCountdown(
  start: number | null | undefined,
  locale: LocaleCode = "en-GB",
): string {
  if (!start) return "";
  const zh = isZh(locale);
  const hant = locale === "zh-Hant";
  const diffMs = start - Date.now();
  if (diffMs <= 0) return zh ? (hant ? "現在" : "现在") : "now";
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (days === 0) return zh ? "今天" : "today";
  if (days === 1) return zh ? "明天" : "tomorrow";
  if (days < 7) return zh ? `${days} ${hant ? "天後" : "天后"}` : `in ${days} days`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return zh
      ? `${weeks} ${hant ? "週後" : "周后"}`
      : `in ${weeks} week${weeks === 1 ? "" : "s"}`;
  }
  const months = Math.round(days / 30);
  return zh
    ? `${months} ${hant ? "個月後" : "个月后"}`
    : `in ${months} month${months === 1 ? "" : "s"}`;
}

/** Human elapsed time for past events: "today"/"yesterday"/"N days ago" (en) or the zh equivalents. */
export function eventElapsed(
  start: number | null | undefined,
  locale: LocaleCode = "en-GB",
): string {
  if (!start) return "";
  const zh = isZh(locale);
  const hant = locale === "zh-Hant";
  const diffMs = Date.now() - start;
  if (diffMs <= 0) return eventCountdown(start, locale);
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (days === 0) return zh ? "今天" : "today";
  if (days === 1) return zh ? (hant ? "昨天" : "昨天") : "yesterday";
  if (days < 7) return zh ? `${days} ${hant ? "天前" : "天前"}` : `${days} days ago`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return zh
      ? `${weeks} ${hant ? "週前" : "周前"}`
      : `${weeks} week${weeks === 1 ? "" : "s"} ago`;
  }
  const months = Math.round(days / 30);
  return zh
    ? `${months} ${hant ? "個月前" : "个月前"}`
    : `${months} month${months === 1 ? "" : "s"} ago`;
}

import { PROTON_CALENDAR_URL } from '$env/static/private';
import { eventExclusiveEnd } from '$lib/utils/dates';
import { parseEvents, type CalendarEvent } from '$lib/utils/ics';

export type { CalendarEvent };

interface CacheEntry {
  events: CalendarEvent[];
  fetchedAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const UPCOMING_WINDOW_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_EVENTS = 50;

let cache: CacheEntry | null = null;

export class CalendarService {
  static async getUpcomingEvents(): Promise<CalendarEvent[]> {
    return CalendarService.filterUpcoming(await CalendarService.loadEvents());
  }

  static async getPastEvents(): Promise<CalendarEvent[]> {
    return CalendarService.filterPast(await CalendarService.loadEvents());
  }

  /** Fetch (or reuse cached) parsed calendar events; never throws. */
  private static async loadEvents(): Promise<CalendarEvent[]> {
    if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
      return cache.events;
    }

    if (!PROTON_CALENDAR_URL) return cache?.events ?? [];

    try {
      const response = await fetch(PROTON_CALENDAR_URL);
      if (!response.ok) {
        throw new Error(`Proton calendar responded ${response.status}`);
      }
      const ics = await response.text();
      const events = parseEvents(ics);
      cache = { events, fetchedAt: Date.now() };
      return events;
    } catch (error) {
      console.error('CalendarService error:', error);
      return cache?.events ?? [];
    }
  }

  private static effectiveEnd(event: CalendarEvent): number {
    return eventExclusiveEnd(event);
  }

  private static filterUpcoming(events: CalendarEvent[]): CalendarEvent[] {
    const now = Date.now();
    const horizon = now + UPCOMING_WINDOW_MS;
    return events
      .filter((event) => CalendarService.effectiveEnd(event) >= now && event.start <= horizon)
      .sort((a, b) => a.start - b.start)
      .slice(0, MAX_EVENTS);
  }

  /** Events already finished, most recent first, bounded to the same window. */
  private static filterPast(events: CalendarEvent[]): CalendarEvent[] {
    const now = Date.now();
    const horizon = now - UPCOMING_WINDOW_MS;
    return events
      .filter((event) => CalendarService.effectiveEnd(event) < now && event.start >= horizon)
      .sort((a, b) => b.start - a.start)
      .slice(0, MAX_EVENTS);
  }
}

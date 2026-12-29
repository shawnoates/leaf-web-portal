import { cache } from "react";
import Parse from "@/lib/parse";
import { audienceCalendar, type CalendarPicksData } from "@/lib/audience-calendars";

/**
 * Server only (the Parse client here is the Node one). The week's picks, read once per request however many callers ask.
 * Null for an ordinary calendar, and when the read fails (an older server
 * without picks included), so the page falls back to a plain calendar.
 */
export const fetchCalendarPicks = cache(async (shareId: string): Promise<CalendarPicksData | null> => {
  if (!audienceCalendar(shareId)) return null;
  try {
    const res = (await Parse.Cloud.run("getCalendarPicks", { shareId })) as CalendarPicksData | null;
    return res && Array.isArray(res.picks) ? res : null;
  } catch (err) {
    console.error("[/org] getCalendarPicks failed:", err instanceof Error ? err.message : err);
    return null;
  }
});

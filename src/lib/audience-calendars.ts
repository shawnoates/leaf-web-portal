// Audience calendars (AFFINITY_CALENDARS_SPEC.md): public calendars for a kind
// of person, led by a week of picks from other organizers. The addresses are
// listed here so only these pages wait on a server read of their picks; every
// other calendar loads exactly as before. The server's copy is AUDIENCES in
// leaflets-server cloud/calendar-picks.js.
export type AudienceCalendar = {
  /** For search results: what a parent types, not the calendar's name. */
  searchTitle: string;
  heading: string;
};

export const AUDIENCE_CALENDARS: Record<string, AudienceCalendar> = {
  "moms-with-toddlers-brooklyn": {
    searchTitle: "Things to do with a toddler in Brooklyn this week",
    heading: "Things to do with a toddler this week",
  },
};

export type CalendarPick = {
  id: string;
  key: string;
  /** `open` is a place to drop in on any of its days. */
  kind: "event" | "open";
  title: string;
  place: string;
  address: string;
  neighborhood: string | null;
  /** New York days still to come, "YYYY-MM-DD", soonest first. */
  days: string[];
  /** "HH:MM", New York. */
  startTime: string | null;
  endTime: string | null;
  timeNote: string | null;
  ageLabel: string;
  priceLabel: string;
  blurb: string | null;
  goodToKnow: string | null;
  link: string;
  cancelled: boolean;
};

export type CalendarPicksData = {
  calendarId: string;
  name: string;
  description: string;
  checkedAt: string | null;
  picks: CalendarPick[];
};

export function audienceCalendar(shareId: string): AudienceCalendar | null {
  return Object.hasOwn(AUDIENCE_CALENDARS, shareId) ? AUDIENCE_CALENDARS[shareId] : null;
}

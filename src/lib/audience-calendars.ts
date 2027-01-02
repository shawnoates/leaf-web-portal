// Audience calendars (AFFINITY_CALENDARS_SPEC.md): public calendars for a kind
// of person, led by a week of picks from other organizers. The addresses are
// listed here so only these pages wait on a server read of their picks; every
// other calendar loads exactly as before. The server's copy is AUDIENCES in
// leaflets-server cloud/calendar-picks.js.
export type AudienceCalendar = {
  /** For search results: what a parent types, not the calendar's name. */
  searchTitle: string;
  heading: string;
  /** The share button and the line beside it, for someone already following. */
  shareLabel: string;
  shareAsk: string;
};

export const AUDIENCE_CALENDARS: Record<string, AudienceCalendar> = {
  "moms-with-toddlers-brooklyn": {
    searchTitle: "Things to do with a toddler in Brooklyn this week",
    heading: "Things to do with a toddler this week",
    shareLabel: "Send to a parent",
    shareAsk: "Know another parent?",
  },
  "digital-marketers-nyc": {
    searchTitle: "Digital marketing events in NYC this week",
    heading: "Digital marketing events this week",
    shareLabel: "Send to a marketer",
    shareAsk: "Know another marketer?",
  },
  "new-to-new-york": {
    searchTitle: "Meet people in NYC this week: events for newcomers",
    heading: "Meet people in New York this week",
    shareLabel: "Send to a friend",
    shareAsk: "Know someone who just moved here?",
  },
};

export type CalendarPick = {
  id: string;
  key: string;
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
  /** The venue, and who took the photo. Absent from a server without photos. */
  imageURL?: string | null;
  imageCredit?: string | null;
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

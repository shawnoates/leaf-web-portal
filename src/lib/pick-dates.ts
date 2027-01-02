// Dates for calendar picks. Days arrive as plain New York dates and are only
// ever formatted, never converted, so a visitor's time zone can't move an event
// and the server and browser always print the same words.

const at = (ymd: string) => new Date(`${ymd}T12:00:00Z`);
const fmt = (ymd: string, options: Intl.DateTimeFormatOptions) =>
  at(ymd).toLocaleDateString("en-US", { timeZone: "UTC", ...options });

/** "Saturday, January 9" */
export const longDay = (ymd: string) => fmt(ymd, { weekday: "long", month: "long", day: "numeric" });
/** "Sat, Jan 9" */
export const shortDay = (ymd: string) => fmt(ymd, { weekday: "short", month: "short", day: "numeric" });

/** "10 AM", "2:30 PM" */
export function clock(hm: string): string {
  const [h, m] = hm.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

/** "10 to 11 AM", "11 AM to 5:50 PM", "2:30 PM" */
export function timeRange(start: string | null, end: string | null): string | null {
  if (!start) return null;
  if (!end) return clock(start);
  const [a, b] = [clock(start), clock(end)];
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
}

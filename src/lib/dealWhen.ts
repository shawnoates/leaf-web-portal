/**
 * When a place's deal runs, read from its own words ("Available Monday through
 * Friday from 4:00 PM to 7:00 PM", "Tuesdays after 9pm", "Daily 4-7pm"), so
 * Plan it can fill in Add a plan: days the deal runs and a time inside its
 * hours. Anything it can't read stays null (the person picks).
 */

export type DealWhen = {
  /** Weekdays it runs, 0 = Sunday … 6 = Saturday; null when the words don't say. */
  days: number[] | null;
  /** 'HH:mm', 24-hour. */
  start: string | null;
  end: string | null;
};

const DAY_WORDS: [RegExp, number][] = [
  [/^sun/i, 0], [/^mon/i, 1], [/^tue/i, 2], [/^wed/i, 3], [/^thu/i, 4], [/^fri/i, 5], [/^sat/i, 6],
];
const DAY = "(sun(?:day)?s?|mon(?:day)?s?|tue(?:s|sday)?s?|wed(?:nesday)?s?|thu(?:r|rs|rsday)?s?|fri(?:day)?s?|sat(?:urday)?s?)";

function dayNum(word: string): number | null {
  const hit = DAY_WORDS.find(([re]) => re.test(word));
  return hit ? hit[1] : null;
}

/** From one weekday to another, wrapping past Saturday (Fri–Sun is 5, 6, 0). */
function span(a: number, b: number): number[] {
  const out: number[] = [];
  for (let d = a; ; d = (d + 1) % 7) {
    out.push(d);
    if (d === b || out.length > 7) break;
  }
  return out;
}

function readDays(text: string): number[] | null {
  const t = text.toLowerCase();
  if (/\b(daily|every ?day|7 days|seven days|all week)\b/.test(t)) return [0, 1, 2, 3, 4, 5, 6];
  const found = new Set<number>();
  // Ranges: "Monday through Friday", "Mon-Fri", "Sun – Thu", "Monday to Thursday".
  const range = new RegExp(`\\b${DAY}\\s*(?:-|–|—|to|through|thru|until)\\s*${DAY}\\b`, "gi");
  let m: RegExpExecArray | null;
  let rest = t;
  while ((m = range.exec(t))) {
    const a = dayNum(m[1]);
    const b = dayNum(m[2]);
    if (a !== null && b !== null) span(a, b).forEach((d) => found.add(d));
    rest = rest.replace(m[0], " ");
  }
  if (/\bweekdays?\b/.test(rest)) [1, 2, 3, 4, 5].forEach((d) => found.add(d));
  if (/\bweekends?\b/.test(rest)) [0, 6].forEach((d) => found.add(d));
  // Single days left over: "Tuesdays", "Mon, Wed & Fri".
  for (const w of rest.match(new RegExp(`\\b${DAY}\\b`, "gi")) || []) {
    const d = dayNum(w);
    if (d !== null) found.add(d);
  }
  return found.size ? [...found].sort((a, b) => a - b) : null;
}

/** "4", "4:30", "noon" + am/pm (or the other end's) → 'HH:mm'. */
function hhmm(h: string, m: string | undefined, ampm: string | undefined): string | null {
  let hour = Number(h);
  const min = Number(m || 0);
  if (!Number.isFinite(hour) || hour > 24 || min > 59) return null;
  const p = (ampm || "").toLowerCase();
  if (p.startsWith("p") && hour < 12) hour += 12;
  if (p.startsWith("a") && hour === 12) hour = 0;
  // No am/pm at all: a bar's "4-7" is the afternoon.
  if (!p && hour >= 1 && hour <= 11) hour += 12;
  return `${String(hour % 24).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

const TIME = "(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?|am|pm)?";

function readTimes(text: string): { start: string | null; end: string | null } {
  const t = text.toLowerCase().replace(/\bnoon\b/g, "12pm").replace(/\bmidnight\b/g, "12am");
  // "4:00 PM to 7:00 PM", "4-7pm", "from 4 to 7 PM", "4pm–close".
  const range = new RegExp(`${TIME}\\s*(?:-|–|—|to|until|till|til)\\s*(?:${TIME}|(close))`, "i").exec(t);
  if (range) {
    const [, h1, m1, p1, h2, m2, p2, close] = range;
    // "4-7pm": the first end takes the second's am/pm.
    const start = hhmm(h1, m1, p1 || (p2 && Number(h1) <= Number(h2 || 0) ? p2 : undefined));
    return { start, end: close ? null : hhmm(h2, m2, p2) };
  }
  // "after 9pm", "from 5", "starting at 6pm".
  const after = new RegExp(`\\b(?:after|from|starting(?: at)?|starts(?: at)?|at)\\s+${TIME}`, "i").exec(t);
  if (after) return { start: hhmm(after[1], after[2], after[3]), end: null };
  // "until 7pm": its start isn't known.
  return { start: null, end: null };
}

export function readDealWhen(...texts: (string | null | undefined)[]): DealWhen {
  const text = texts.filter(Boolean).join(". ");
  return { days: readDays(text), ...readTimes(text) };
}

/** A time inside the deal: an hour in when it runs 2 hours or more, else its start; null when unknown. */
export function dealTime(w: DealWhen): string | null {
  if (!w.start) return null;
  const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  const start = toMin(w.start);
  const end = w.end ? toMin(w.end) : null;
  const at = end !== null && (end - start + 1440) % 1440 >= 120 ? start + 60 : start;
  return `${String(Math.floor(at / 60) % 24).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
}

/** The next `count` dates the deal runs, from `fromYmd` on (its days, or any day when unknown). */
export function dealDates(w: DealWhen, fromYmd: string, count = 3): string[] {
  const out: string[] = [];
  const d = new Date(`${fromYmd}T12:00:00`);
  for (let i = 0; i < 21 && out.length < count; i += 1) {
    if (!w.days || w.days.includes(d.getDay())) out.push(d.toLocaleDateString("en-CA"));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mon–Fri", "Tue", "Fri–Sun", "Mon, Wed, Fri", "Every day". */
export function daysLabel(days: number[] | null): string | null {
  if (!days?.length) return null;
  if (days.length === 7) return "Every day";
  // A run of days in a row (wrapping past Saturday) reads as a range.
  for (let s = 0; s < 7; s += 1) {
    const run = span(s, (s + days.length - 1) % 7);
    if (run.length === days.length && run.every((d) => days.includes(d)) && days.length >= 2) return `${SHORT[run[0]]}–${SHORT[run[run.length - 1]]}`;
  }
  return days.map((d) => SHORT[d]).join(", ");
}

const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const placeKey = (s: string) => s.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
/** The same place, however the deal and the night write its name ("Roey's" / "Roey's Bar"). */
export function samePlace(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = placeKey(a || "");
  const y = placeKey(b || "");
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)));
}

/**
 * A place's deal on a set night: one that runs that day and covers its start
 * (`deal`), else one that runs that day but not at that hour (`missed`: "Ends
 * at 7pm. Your night starts at 8pm."). Deals whose words don't say when count
 * as any day, any time.
 */
export function dealForNight<D extends { place: string; text: string; detail: string | null; expiresAt: string | null }>(
  deals: D[], place: string | null | undefined, date: string | null | undefined, time: string | null | undefined,
): { deal: D; missed: string | null } | null {
  if (!place || !date) return null;
  const weekday = new Date(`${date}T12:00:00`).getDay();
  const at = time && /^\d{2}:\d{2}$/.test(time) ? toMin(time) : null;
  const label = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h >= 12 ? "pm" : "am"}`;
  };
  let missed: { deal: D; missed: string } | null = null;
  for (const d of deals) {
    if (!samePlace(d.place, place)) continue;
    const ends = d.expiresAt ? (/^\d{4}-\d{2}-\d{2}$/.test(d.expiresAt) ? d.expiresAt : new Date(d.expiresAt).toLocaleDateString("en-CA")) : null;
    if (ends && ends < date) continue;
    const w = readDealWhen(d.text, d.detail);
    if (w.days && !w.days.includes(weekday)) continue;
    if (at === null || !w.start) return { deal: d, missed: null };
    const start = toMin(w.start);
    // No end ("5pm–close"): till 4am. An end past midnight wraps.
    let end = w.end ? toMin(w.end) : 28 * 60;
    if (end <= start) end += 1440;
    const t = at < start - 6 * 60 ? at + 1440 : at;
    if (t >= start && t < end) return { deal: d, missed: null };
    const night = `Your night starts at ${label(time!)}.`;
    missed ||= { deal: d, missed: t < start ? `Starts at ${label(w.start)}. ${night}` : `Ends at ${label(w.end || "04:00")}. ${night}` };
  }
  return missed;
}

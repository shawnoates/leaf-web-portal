/**
 * Birthday parties (/birthday): the calls the flow makes and the shapes they
 * return. Server side: leaflets-server cloud/friend-mode/crew-party.js and
 * the birthday functions in friend-mode-functions.js.
 *
 * The first two need no sign-in (the flow shows them before it asks).
 */

import Parse from "@/lib/parse-client";

export type PartyKind = { key: string; label: string };

export type PartyPlace = {
  placeId: string;
  name: string;
  address: string | null;
  shortAddress: string | null;
  category: string | null;
  rating: number | null;
  reviews: number;
  lat: number | null;
  lng: number | null;
  photo: string | null;
  price: string | null;
  reservable: boolean;
  goodForGroups: boolean;
  kind: string | null;
  kindLabel: string | null;
  /** From the party's area (straight line). */
  distanceKm?: number | null;
  /** false: farther out in the same metro, picked because it's worth the trip. */
  nearby?: boolean;
  /** Why a farther pick made the list: "Saved by 12 on Leaf", "4.7 from 3,800 reviews". */
  why?: string | null;
};

/** "0.4 mi" / "6 mi" from km. */
export function miles(km: number | null | undefined): string | null {
  if (typeof km !== "number" || !Number.isFinite(km)) return null;
  const mi = km * 0.621371;
  return mi < 1 ? `${mi.toFixed(1)} mi` : `${Math.round(mi)} mi`;
}

export type PartyDate = { date: string; time: string; weekday: string; birthday: boolean };

/** A Fri–Sun weekend to offer; `birthday`: the birthday falls in it. */
export type PartyWeekend = { start: string; end: string; birthday: boolean };

/** One plan of a birthday weekend, as the flow builds it. */
export type WeekendPlan = { id: string; kind: string; label: string; date: string; time: string; placeIds: string[] };

/** When each kind of plan usually happens: the weekend's day (0 = Fri) and time. Same as the server's WEEKEND_SLOTS. */
export const WEEKEND_SLOTS: Record<string, { day: number; time: string }> = {
  dinner: { day: 0, time: "20:00" },
  comedy: { day: 0, time: "19:30" },
  drinks: { day: 0, time: "21:30" },
  bowling: { day: 1, time: "14:00" },
  games: { day: 1, time: "15:00" },
  surprise: { day: 1, time: "19:00" },
  karaoke: { day: 1, time: "22:00" },
  dancing: { day: 1, time: "23:00" },
  brunch: { day: 2, time: "12:00" },
};
export const MIN_WEEKEND_PLANS = 2;
export const MAX_WEEKEND_PLANS = 4;

/** 'YYYY-MM-DD' plus n days. */
export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * The day (0 = Fri) for a new plan of this kind: its usual day, or, when the
 * weekend already has a plan that day, a free day that suits its time (an
 * evening plan Fri or Sat, a daytime one Sat or Sun). With none free, its usual day.
 */
export function weekendDay(kind: string, takenDays: Set<number>): number {
  const slot = WEEKEND_SLOTS[kind];
  if (!takenDays.has(slot.day)) return slot.day;
  const fits = slot.time >= "17:00" ? [0, 1] : [1, 2];
  return fits.find((d) => !takenDays.has(d)) ?? slot.day;
}

/** The weekend day (0 = Fri) a plan's date falls on. */
export function weekendDayIndex(start: string, date: string): number {
  return Math.round((new Date(`${date}T12:00:00Z`).getTime() - new Date(`${start}T12:00:00Z`).getTime()) / 86_400_000);
}

/**
 * A first draft of the weekend from the vibes picked: each at its usual time,
 * on its usual day unless that day already has a plan and another suits it
 * (dinner Friday, drinks Saturday, not both Friday), no two at once, by time;
 * dinner and brunch fill in below two.
 */
export function draftWeekendPlans(kinds: string[], start: string): Omit<WeekendPlan, "id" | "placeIds">[] {
  const all = [...new Set(kinds.filter((k) => WEEKEND_SLOTS[k]))];
  for (const k of ["dinner", "brunch", "karaoke"]) {
    if (all.length >= MIN_WEEKEND_PLANS) break;
    if (!all.includes(k)) all.push(k);
  }
  const wanted = all.slice(0, MAX_WEEKEND_PLANS);
  // Plans whose usual day is free keep it; the rest then take what's left.
  const days = new Map<string, number>();
  const takenDays = new Set<number>();
  for (const kind of wanted) {
    const day = WEEKEND_SLOTS[kind].day;
    if (takenDays.has(day)) continue;
    days.set(kind, day);
    takenDays.add(day);
  }
  for (const kind of wanted) {
    if (days.has(kind)) continue;
    const day = weekendDay(kind, takenDays);
    days.set(kind, day);
    takenDays.add(day);
  }
  const taken = new Set<string>();
  const plans: Omit<WeekendPlan, "id" | "placeIds">[] = [];
  for (const kind of wanted) {
    const slot = WEEKEND_SLOTS[kind];
    const date = addDays(start, days.get(kind) ?? slot.day);
    if (taken.has(`${date} ${slot.time}`)) continue;
    taken.add(`${date} ${slot.time}`);
    plans.push({ kind, label: PARTY_KINDS.find((k) => k.key === kind)?.label || kind, date, time: slot.time });
  }
  return plans.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

/** "Fri dinner, Sat karaoke, Sun brunch". */
export function weekendLine(plans: { label: string; date: string }[]): string {
  return plans.map((p) => `${shortDay(p.date).split(",")[0]} ${p.label.toLowerCase()}`).join(", ");
}

export type PartyCreated = {
  crewId: string;
  token: string;
  link: string;
  partyLink: string;
  inviteLink: string;
  invited: number;
  textYourself: string[];
  crewName: string;
  // The perk for getting friends in (the server sets it on new parties).
  perk?: PartyPerk | null;
};

/** The perk for getting friends in: unlocked when `goal` friends join and add their birthday. Mirrors the server's PARTY_PERK. */
export type PartyPerk = { goal: number; amount: number; count: number };
export const PARTY_PERK = { goal: 5, amount: 20 };

/** The vibe tiles, in the order the flow shows them. */
export const PARTY_KINDS: PartyKind[] = [
  { key: "dinner", label: "Dinner" },
  { key: "karaoke", label: "Karaoke" },
  { key: "drinks", label: "Drinks" },
  { key: "bowling", label: "Bowling" },
  { key: "dancing", label: "Dancing" },
  { key: "brunch", label: "Brunch" },
  { key: "games", label: "Games" },
  { key: "comedy", label: "Comedy" },
  { key: "surprise", label: "Surprise me" },
];

export async function birthdaySuggestions(params: {
  kinds: string[];
  text?: string;
  partySize: number;
  lat?: number | null;
  lng?: number | null;
  area?: string | null;
}): Promise<{ center: { lat: number; lng: number; label: string | null } | null; places: PartyPlace[] }> {
  return Parse.Cloud.run("birthdaySuggestions", params);
}

/** /birthday's counters: birthdays Leaf has planned, and every plan on Leaf. Null when unread. */
export async function birthdayCount(): Promise<{ birthdays: number | null; plans: number | null }> {
  try {
    const r = (await Parse.Cloud.run("birthdayCount", {})) as { count?: number; plans?: number | null };
    return { birthdays: typeof r?.count === "number" ? r.count : null, plans: typeof r?.plans === "number" ? r.plans : null };
  } catch {
    return { birthdays: null, plans: null };
  }
}

export async function birthdayDateIdeas(birthday: string): Promise<{ birthday: string; daysAway: number; options: PartyDate[]; weekends?: PartyWeekend[] }> {
  return Parse.Cloud.run("birthdayDateIdeas", { birthday, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

export async function createBirthdayParty(params: {
  name: string;
  birthday: string;
  places: { placeId: string; name: string; address: string | null; lat: number | null; lng: number | null }[];
  /** "Not sure yet": no places now; the planner adds them from the party page (setPartyPlaces). */
  placesLater?: boolean;
  /** "Not sure yet" with Leaf's picks on screen: `places` are Leaf's, for the vote; the planner can swap them. */
  spotsByLeaf?: boolean;
  options: { date: string; time: string }[];
  decider: "host" | "vote";
  partySize: number;
  phones: string[];
  /** "Text me before my birthday": its own consent, for next year's (setMyBirthday's box too). */
  marketingOptIn?: boolean;
  /** A birthday weekend instead of one night: 2–4 plans, each with its own places (then `places` and `options` are unused). */
  weekend?: {
    start: string;
    end: string;
    plans: { kind: string; label: string; date: string; time: string; places: { placeId: string; name: string; address: string | null; lat: number | null; lng: number | null }[] }[];
  } | null;
  area?: { lat: number; lng: number; label: string | null } | null;
  /** Planning it for someone else: their first name (then `name` is theirs too), phone, and whether it's a surprise. */
  honoree?: { name: string; phone: string; surprise: boolean } | null;
}): Promise<PartyCreated> {
  return Parse.Cloud.run("createBirthdayParty", { ...params, attribution: adAttribution(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content"] as const;
const AD_KEY = "leaf:birthday-ad";

/**
 * Which ad brought them: the utm_* tags on the link, kept for this tab so a
 * reload or a step that drops the query string doesn't lose them. Saved on
 * the party (friendMode.party.attribution).
 */
export function adAttribution(): Record<string, string> | null {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search);
  const fromUrl = Object.fromEntries(UTM_KEYS.map((k) => [k.slice(4), (q.get(k) || "").slice(0, 80)]).filter(([, v]) => v));
  try {
    if (Object.keys(fromUrl).length) {
      sessionStorage.setItem(AD_KEY, JSON.stringify(fromUrl));
      return fromUrl;
    }
    const kept = sessionStorage.getItem(AD_KEY);
    return kept ? (JSON.parse(kept) as Record<string, string>) : null;
  } catch {
    return Object.keys(fromUrl).length ? fromUrl : null;
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** 'MM-DD' for a month (1–12) and day. */
export function mmdd(month: number, day: number): string {
  return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function daysInMonth(month: number): number {
  return [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] || 31;
}

/** "Sat, Jan 16" for 'YYYY-MM-DD'. */
export function shortDay(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00`);
  return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** "8pm" / "7:30pm" for 'HH:mm'. */
export function clock(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const hr = h % 12 || 12;
  return `${hr}${m ? `:${String(m).padStart(2, "0")}` : ""}${h >= 12 ? "pm" : "am"}`;
}

/** "Maya's" / "James'". */
export function possessive(name: string): string {
  const n = name.trim().split(/\s+/)[0] || "Your";
  return /s$/i.test(n) ? `${n}'` : `${n}'s`;
}

/** The next time 'MM-DD' comes round, as a local date at midnight. */
export function nextBirthdayDate(md: string, now = new Date()): Date {
  const [m, d] = md.split("-").map(Number);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let at = new Date(now.getFullYear(), m - 1, d);
  if (at < today) at = new Date(now.getFullYear() + 1, m - 1, d);
  return at;
}

/** Whole days until then (0 on the day). */
export function daysUntil(at: Date, now = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((at.getTime() - today.getTime()) / 86_400_000);
}

/** 10 digits, or null. */
export function cleanPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length === 10 ? ten : null;
}

export function prettyPhone(ten: string): string {
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
}

import Parse from "@/lib/parse";

/** What a crew's invite link shows before anyone signs in (getCrewInvite). */
export type CrewInvitePreview = {
  name: string;
  ownerName: string;
  rhythmDays: number;
  oneTime?: boolean;
  /** When the crew usually meets, if its name says ("09:00" for a morning crew). */
  usualTime?: string | null;
  joined: number;
  full: boolean;
  /** A birthday party that isn't a crew yet (its invite reads as the party). */
  party?: {
    birthday: string | null;
    rounds: { places: string[]; nights: { date: string; time: string | null }[]; set: boolean; startsAt: string | { iso: string } | null }[];
  } | null;
};

// Server-side read for the page's metadata and its opengraph-image, so a
// shared invite link unfurls as the crew, not the generic site card.
export async function fetchCrewInvite(code: string): Promise<CrewInvitePreview | null> {
  try {
    const r = (await Parse.Cloud.run("getCrewInvite", { code })) as CrewInvitePreview;
    return r || null;
  } catch (err) {
    console.error("[/crew/join/:code] getCrewInvite failed:", err);
    return null;
  }
}

/** First name only: the preview travels further than the page. */
export function firstName(full: string): string {
  return (full || "").trim().split(/\s+/)[0] || "A friend";
}

/** A morning or daytime crew isn't "nights" (5pm–4am is; unknown: night, as on the crew page). */
export function inviteIsEvening(i: Pick<CrewInvitePreview, "usualTime"> | null): boolean {
  const t = i?.usualTime;
  if (!t) return true;
  const h = Number(t.split(":")[0]);
  return !Number.isFinite(h) || h >= 17 || h < 4;
}

export function paceLabel(i: Pick<CrewInvitePreview, "rhythmDays" | "oneTime" | "usualTime">): string {
  if (i.oneTime) return inviteIsEvening(i) ? "One night out" : "One get-together";
  const labels: Record<number, string> = {
    7: "Every week", 14: "Every 2 weeks", 21: "Every 3 weeks", 28: "Every month", 42: "Every 6 weeks", 56: "Every 2 months",
  };
  return labels[i.rhythmDays] || `Every ${Math.round(i.rhythmDays / 7)} weeks`;
}

/**
 * Just the code: some share sheets glue the message onto the link
 * ("…/crew/join/c15a…%20Shawn's birthday…"), and the server would read the
 * hex letters in those words as more code.
 */
export function cleanInviteCode(raw: string): string {
  let s = raw;
  try { s = decodeURIComponent(raw); } catch { /* keep raw */ }
  return s.match(/^[a-f0-9]+/i)?.[0] ?? s;
}


/**
 * A party's night once it's settled: set by the vote, or only one night and
 * at most one spot on offer. Null while guests are still picking (or when the
 * party has more than one round, a birthday weekend).
 */
export function partyNight(i: Pick<CrewInvitePreview, "party"> | null): { date: Date; place: string | null } | null {
  const rounds = i?.party?.rounds || [];
  if (rounds.length !== 1) return null;
  const r = rounds[0];
  const at = r.set ? (typeof r.startsAt === "string" ? r.startsAt : r.startsAt?.iso) : null;
  if (at) return { date: new Date(at), place: r.places[0] || null };
  if (r.nights.length === 1 && r.places.length <= 1) return { date: new Date(`${r.nights[0].date}T12:00:00`), place: r.places[0] || null };
  return null;
}

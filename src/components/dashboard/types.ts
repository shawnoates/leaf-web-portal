// Shared types for the redesigned org dashboard (Home / Calendars / Community /
// Grow / Inbox). `OrgDashboard` is the `getOrgDashboard` cloud-function payload
// and used to live inline in `app/dashboard/[calendarId]/page.tsx`; it moved
// here so the place components (HomeTab, CommunityTab, …) can type their props
// without importing the 3k-line page module.

import type { RequestedP2p } from "@/components/p2p/CollectAskFields";

export interface CalActivePlan {
  objectId: string;
  calendarId?: string;
  title: string;
  description: string;
  image: string | null;
  date: string;
  timezone: string | null;
  time: string | null;
  hostName: string;
  /** A second person named on the byline (display only), and the joined
   *  names ("Lamar and Shawn") the server sends with them. */
  secondHost?: { id: string; name: string } | null;
  hostByline?: string | null;
  /** The Leaf roster host cancelled and nobody has taken the seat — `hostName`
   *  is then "Needs a host", not a person. Optional until the server deploy. */
  awaitingHost?: boolean;
  isVirtualHost?: boolean;
  virtualHostAvatarUrl?: string | null;
  leafHostState?: "leaf_hosted" | "leaf_arranging" | null;
  leafHostPersona?: { name: string; avatarUrl: string | null } | null;
  rsvpCount: number;
  /** Guests queued for a spot on a full plan. Optional until the
   *  getOrgDashboard deploy that sends it is live. */
  waitlistCount?: number;
  location: { name: string; address: string; placeId?: string | null } | null;
  isPoll?: boolean;
  pollPostId?: string | null;
  pollOptionCount?: number;
  pollVoteCount?: number;
  pollClosesAt?: string | null;
  hideVenueUntilRsvp?: boolean;
  requireApproval?: boolean;
  /** Max attendees (EventGroup.capacity); null = no limit. */
  capacity?: number | null;
  /** Host's note to attendees (EventGroup.hostNote). */
  hostNote?: string | null;
  planSeriesId?: string | null;
  /** A host who can't edit from the app asked for a change (requestPlanChange).
   *  Cleared when the owner edits the plan or dismisses it. */
  changeRequest?: PlanChangeRequest | null;
  /** Cross-promotion: this plan is hosted on ANOTHER calendar and was
   *  accepted onto this one. Read-only here — not this owner's plan. */
  promotedFrom?: PromotedFromTag | null;
  /** Made from a ticketed event (getOrgDashboard): the plan view's Tickets section. */
  external?: import("@/lib/externalEvents").PlanExternal | null;
}

/** Provenance tag on a cross-promoted plan (see cross-promo-helpers.js). */
export interface PromotedFromTag {
  promotionId: string;
  calendarId: string | null;
  name: string | null;
  shareId: string | null;
  /** The source calendar's public avatar (same image its own page shows). */
  photoUrl?: string | null;
  viaCalendarId: string | null;
  viaCalendarName: string | null;
}

export interface PlanChangeRequest {
  note: string;
  requestedBy: string;
  requestedByName: string;
  requestedAt: string;
}

export interface OrgDashboardCalendar {
  objectId: string;
  name: string;
  description: string;
  shareId: string;
  city: string;
  isPrimary: boolean;
  isActive: boolean;
  role: "Owner" | "Host";
  calendarImage: string | null;
  /** Friend Mode on this calendar (getOrgDashboard, per calendar). */
  friendMode?: { enabled: boolean; memberCount: number };
  hideVenueUntilRsvp: boolean;
  requireApprovalDefault: boolean;
  isPrivate: boolean;
  hidePlanIdeas: boolean;
  hideCustomPlans: boolean;
  hideDeals: boolean;
  merchantEventsOptOut: boolean;
  merchantEventsRequireApproval: boolean;
  pendingFollowerCount: number;
  isConciergeServiced?: boolean;
  /** Present on the wire but untyped upstream — upcoming plans per calendar. */
  activePlans?: CalActivePlan[];
  /** Home NEEDS YOU card: the most urgent idea still needing a host plus the
   *  follower most likely to say yes. Only sent for calendars that SHOW plan
   *  ideas — `hidePlanIdeas` is the owner opting out of the suggestion
   *  surface, and the card names a specific suggestion. */
  host_candidate?: {
    idea: { objectId: string; title: string; date: string | null };
    candidate_user: {
      name: string;
      phone: string | null;
      membership_id: string;
    };
    reason: string;
  } | null;
  /** Home NEEDS YOU card: the soonest upcoming plan plus a follower to invite
   *  — someone who has never RSVP'd, or the best-matched follower who hasn't
   *  RSVP'd to that plan yet (`never_rsvpd` says which). */
  reengagement?: {
    plan: {
      objectId: string;
      title: string;
      date: string | null;
      /** Venue IANA zone — the day label must be formatted in it. */
      timezone: string | null;
    };
    target_user: {
      name: string;
      phone: string | null;
      membership_id: string;
    };
    never_rsvpd: boolean;
  } | null;
  /** Home NEEDS YOU card (cross-promotion): the soonest under-attended plan
   *  worth sharing with other communities, plus how many there are to share
   *  with. Optional — only a server that has the feature sends it. */
  promotion_candidate?: {
    plan: PromotionPlanSummary;
    nearby_count: number;
    partner_count: number;
    sibling_count: number;
  } | null;
  /** Owner opted this calendar out of receiving share requests. */
  crossPromoOptOut?: boolean;
}

/** Card-sized plan summary the cross-promotion payloads carry. */
export interface PromotionPlanSummary {
  objectId: string;
  title: string;
  date: string | null;
  timezone: string | null;
  venue_name?: string | null;
  image?: string | null;
  rsvp_count: number;
  require_approval?: boolean;
  /** Set when the plan collects money peer to peer (the host's Venmo etc.):
   *  one sentence for the owner deciding whether to add it. */
  money_line?: string | null;
}

export interface PromotionCalendarSummary {
  objectId: string;
  name: string;
  share_id: string | null;
  photo_url: string | null;
  follower_count: number;
}

/** One PlanPromotion row as the server serializes it (snake_case). */
export interface PlanPromotionRow {
  promotion_id: string;
  status: "pending" | "accepted" | "declined" | "withdrawn";
  auto_accepted: boolean;
  requested_at: string | null;
  decided_at: string | null;
  withdraw_reason: string | null;
  /** The sender's "why this fits your community" — requests only. */
  note?: string | null;
  plan: PromotionPlanSummary;
  source_calendar: PromotionCalendarSummary | null;
  target_calendar: PromotionCalendarSummary | null;
  /** Only on outgoing rows: Accepted RSVPs that came through the target. */
  attributed_rsvps?: number;
}

export interface OrgDashboard {
  objectId: string;
  name: string;
  description: string;
  shareId: string;
  orgType: string | null;
  tier: string;
  /** The single calendar the concierge host runs (null unless on concierge). */
  conciergeServicedCalendarId: string | null;
  subscriptionStatus: string | null;
  subscriptionCancelAt: number | null;
  billingInterval: string | null; // "month" or "year"
  isOwner: boolean;
  isOrgCoHost: boolean;
  /** Friend Mode (cloud/friend-mode/): on/off and the member count the
   *  15-person limit is checked against. Optional until the getOrgDashboard
   *  deploy that sends it is live. */
  friendMode?: { enabled: boolean; memberCount: number };
  /** Whether the viewer has linked the iOS app (functions.js: getOrgDashboard
   *  returns this off the requesting _User). Only ever used to flip the local
   *  flag on, never off — the auth effect seeds it from Parse.User.current(). */
  leafAppConnected?: boolean;
  conciergePersona?: { name: string; avatarUrl: string | null } | null;
  viewerCalendarRole: "Owner" | "Host" | null;
  calendarRoles: Record<string, "Owner" | "Host">;
  profilePhoto: string | null;
  bannerUrl: string | null;
  brandColor: string;
  daysOfWeek: number[];
  preferredTimes: string[];
  blacklistCategories: string[];
  excludeKeywords: string[];
  locationTypes: string[];
  cities: string[];
  planIdeasPerWeek: number;
  website: string;
  imageStyle: string;
  hidePlanIdeas: boolean;
  hideCustomPlans: boolean;
  hideDeals: boolean;
  /** Follower plan texts: the owner's switch, and whether it's live (needs
   *  Pro). Optional until the server deploy. */
  followerPlanTextsSetting?: boolean;
  followerPlanTexts?: boolean;
  memberCount: number;
  totalRsvpCount: number;
  rsvpLimit: number | null;
  rsvpsThisMonth: number;
  /** Calendar-month stat-tile counts with last-month counterparts for the
   *  month-over-month deltas. Optional until the getOrgDashboard deploy that
   *  adds them is live — HomeTab falls back to client-side counts. */
  rsvpsLastMonth?: number;
  plansThisMonth?: number;
  plansLastMonth?: number;
  newFollowersThisMonth?: number;
  newFollowersLastMonth?: number;
  planIdeaCount: number;
  upcomingPlanCount: number;
  followerCount: number;
  members: {
    membershipId: string | null;
    objectId: string | null;
    name: string;
    email: string | null;
    status: string;
    leafAppConnected?: boolean;
    joinedAt: string;
    pending?: boolean;
    scope?: {
      allCalendars: boolean;
      calendars: { id: string; name: string }[];
      membershipIds: string[];
    };
  }[];
  followers: {
    membershipId: string;
    objectId: string | null;
    name: string;
    phone: string | null;
    calendarId: string | null;
    calendarName: string | null;
    joinedAt: string;
    /** ISO time a quiet-hours nudge to this follower will go out (9 AM ET);
     *  null when none is waiting. Optional until the server deploy. */
    nudgeScheduledFor?: string | null;
    /** Latest host nudge actually sent to this person (any of their linked
     *  accounts). Nudge stays off for 7 days after it. */
    lastNudgedAt?: string | null;
    /** Why a nudge can't reach them right now (no push reach, and a text is
     *  out): "weekly-limit" | "opted-out" | "no-phone"; null when one can.
     *  Undefined from an older server — fall back to the phone check. */
    nudgeBlockedReason?: "weekly-limit" | "opted-out" | "no-phone" | null;
  }[];
  rsvps: {
    objectId: string;
    eventGroupId: string | null;
    /** The calendar the plan sits on. Optional until the getOrgDashboard
     *  deploy that adds it is live — without it, counts fall back to org-wide. */
    calendarId?: string | null;
    name: string;
    phone: string | null;
    planTitle: string;
    /** When the RSVP was created — mostly mirrors when links were sent. */
    date: string;
    /** The plan's event date — the anchor for any "best day" claim.
     *  Optional until the getOrgDashboard deploy that adds it is live. */
    planDate?: string | null;
    source: string;
  }[];
  /** How far back `rsvps` reaches, in days — every per-person tally on the
   *  dashboard is bounded by it. Optional until the getOrgDashboard deploy
   *  that sends it is live; see RSVP_WINDOW_FALLBACK_DAYS. */
  rsvpWindowDays?: number;
  pendingFollowerCount: number;
  pendingFollowers: {
    membershipId: string;
    objectId: string | null;
    name: string;
    phone: string | null;
    calendarId: string | null;
    calendarName: string | null;
    requestedAt: string;
  }[];
  calendars: OrgDashboardCalendar[];
  calendarLimit: number | null;
  hostRequests: {
    planId: string;
    title: string;
    description: string;
    image: string | null;
    calendarName: string | null;
    calendarId: string | null;
    requesterName: string;
    requesterPhone: string | null;
    requestedDate: string | null;
    requestedNote: string | null;
    requestedVenue: { name: string; address: string; placeId?: string | null } | null;
    // True when the requester picked their own venue; false when they kept the
    // suggestion's (in which case requestedVenue is that one, not null).
    requesterChoseVenue?: boolean;
    requestedCapacity: number | null;
    requestedRequireApproval: boolean;
    requestedAt: string | null;
    /** Proposed from a ticketed event (Ticketmaster, SeatGeek, Eventbrite, Luma, Partiful). */
    external?: import("@/lib/externalEvents").PlanExternal | null;
    /** What the requester asked to collect from guests (paid to them), if anything. */
    requestedP2p?: RequestedP2p | null;
    /** A ticketed event, each buying their own (and where to buy near). */
    requestedTicketSeating?: { mode: "own"; section: string | null } | null;
  }[];
  pendingRsvpRequests: {
    notificationId: string;
    eventGroupId: string | null;
    name: string;
    phone: string | null;
    planTitle: string;
    planImage: string | null;
    rsvpNote: string | null;
    requestedAt: string;
  }[];
  recentPhotos: {
    objectId: string;
    url: string | null;
    uploadedAt: string;
    uploaderName: string;
    eventGroupId: string | null;
    eventTitle: string;
  }[];
  /** Cross-promotion: share requests from other communities waiting on this
   *  owner (Home NEEDS YOU: Add / Skip). Optional until the server ships. */
  incoming_promotions?: PlanPromotionRow[];
  /** Cross-promotion feature flag as the server sees it. */
  cross_promo_enabled?: boolean;
}

export type DashboardTab =
  | "home"
  | "calendars"
  | "community"
  | "grow"
  | "inbox"
  | "settings"
  | "crew";

export type GrowSection = "invite" | "performance" | "marketplace" | "collabs" | "concierge";


/** How a follower-facing text should identify the sender: the specific
 *  calendar the person follows — which is also what the link in the text
 *  opens — falling back to the org name when the calendar is the org itself,
 *  can't be resolved, or a bulk send spans several calendars.
 *
 *  Signing with the org name regardless is wrong whenever an org's own name is
 *  an artifact ("Shawn's NYC Summer Happy Hour") while the child calendar is
 *  the identity people actually recognize ("11 Hoyt Hangouts") — the recipient
 *  would be greeted by one name and land on another. */
export function senderNameFor(
  dashboard: Pick<OrgDashboard, "name" | "calendars">,
  calendarId: string | null,
): string {
  const cal = calendarId
    ? dashboard.calendars.find((c) => c.objectId === calendarId)
    : null;
  if (cal && !cal.isPrimary && cal.name) return cal.name;
  return dashboard.name;
}

/** Day label for a plan inside a text message: always weekday AND date
 *  ("Saturday, Aug 30"). A bare weekday reads as "this coming Saturday" no
 *  matter how far out the plan actually is, which is exactly the ambiguity a
 *  recipient can't resolve. Formatted in the venue's timezone when known —
 *  the venue's wall clock is the source of truth for when a plan happens. */
export function formatPlanDay(
  dateISO: string | null | undefined,
  timezone?: string | null,
): string {
  if (!dateISO) return "";
  try {
    const opts: Intl.DateTimeFormatOptions = {
      weekday: "long",
      month: "short",
      day: "numeric",
    };
    if (timezone) opts.timeZone = timezone;
    return new Intl.DateTimeFormat("en-US", opts).format(new Date(dateISO));
  } catch {
    return "";
  }
}

/** Shortest safe form of a plan/idea title for interpolation into a sentence.
 *  Titles carry stray whitespace often enough that "X  on Saturday" shows up
 *  in real drafts. */
export function tidyTitle(title: string | null | undefined): string {
  return String(title || "").replace(/\s+/g, " ").trim();
}

/** Mirrors PLAN_WINDOW_MS in getOrgDashboard. Only used until the deploy that
 *  sends `rsvpWindowDays` is live — read the payload value, not this. */
export const RSVP_WINDOW_FALLBACK_DAYS = 90;

export function rsvpWindowDays(dashboard: {
  rsvpWindowDays?: number;
}): number {
  return dashboard.rsvpWindowDays || RSVP_WINDOW_FALLBACK_DAYS;
}

/** "the last 90 days" — the qualifier every RSVP tally on the dashboard needs.
 *  The window is anchored on plan date and has no upper bound, so it also
 *  sweeps in upcoming plans; "last N days" is the honest short form because
 *  what it rules out is older history, which is what a reader would otherwise
 *  assume is included. */
export function rsvpWindowLabel(dashboard: { rsvpWindowDays?: number }): string {
  return `the last ${rsvpWindowDays(dashboard)} days`;
}

/** Per-person RSVP tallies, keyed by phone number (preferred) or lowercased
 *  name. Powers the "Never RSVP'd" segments on Home, Community and Grow.
 *
 *  Tallied two ways because the dashboard is org-scoped: `byCalendar` answers
 *  "how many times has this person RSVP'd to THIS calendar" — what a follower
 *  row needs, since a follower belongs to one calendar — while `all` answers
 *  it org-wide, which is the right frame for members, who have access across
 *  calendars. Sets, not counters: one person can only attend a plan once, so
 *  the twin Accepted rows the joinOpenInvite race leaves behind must not
 *  double-count. */
export interface RsvpCountIndex {
  all: Map<string, Set<string>>;
  byCalendar: Map<string, Set<string>>;
  /** False until the getOrgDashboard deploy that stamps `calendarId` on RSVP
   *  rows is live. Calendar-scoped lookups fall back to the org-wide tally
   *  while it is false — otherwise every follower would score 0 and the whole
   *  community would land in "Never RSVP'd". */
  hasCalendarIds: boolean;
}

const CAL_KEY_SEP = " ";

export function buildRsvpCountIndex(
  rsvps: OrgDashboard["rsvps"],
): RsvpCountIndex {
  const all = new Map<string, Set<string>>();
  const byCalendar = new Map<string, Set<string>>();
  let hasCalendarIds = false;
  const add = (map: Map<string, Set<string>>, key: string, plan: string) => {
    const set = map.get(key);
    if (set) set.add(plan);
    else map.set(key, new Set([plan]));
  };
  for (const r of rsvps) {
    const key = r.phone || r.name.trim().toLowerCase();
    if (!key) continue;
    // Fall back to the row id so an RSVP with no plan pointer still counts
    // once rather than collapsing every such row into a single tally.
    const plan = r.eventGroupId || r.objectId;
    add(all, key, plan);
    if (r.calendarId) {
      hasCalendarIds = true;
      add(byCalendar, `${r.calendarId}${CAL_KEY_SEP}${key}`, plan);
    }
  }
  return { all, byCalendar, hasCalendarIds };
}

/** Pass `calendarId` to scope the tally to one calendar (follower rows);
 *  omit it for an org-wide tally (members, who span calendars). */
export function rsvpCountForPerson(
  index: RsvpCountIndex,
  person: { phone?: string | null; name: string },
  calendarId?: string | null,
): number {
  const scoped = Boolean(calendarId) && index.hasCalendarIds;
  const map = scoped ? index.byCalendar : index.all;
  const prefix = scoped ? `${calendarId}${CAL_KEY_SEP}` : "";
  // Phone is the trustworthy key; fall through to name when this person has
  // no phone on file, or none of their rows carried one.
  if (person.phone) {
    const byPhone = map.get(`${prefix}${person.phone}`);
    if (byPhone) return byPhone.size;
  }
  return map.get(`${prefix}${person.name.trim().toLowerCase()}`)?.size || 0;
}

/** A Friend Mode crew in the dashboard sidebar (getFriendModeHome's `crews`). */
export interface DashboardCrew {
  crewId: string;
  name: string;
  image?: string | null;
  /** The crew's claymation icon (from its name), when it has no photo. */
  iconUrl?: string | null;
  status: "active" | "paused" | "invited" | "off";
  statusLine?: string | null;
  /** When the crew last had activity (ISO): the menu lists the latest first. */
  activeAt?: string | null;
  isOwner?: boolean;
}

/** Someone who says they paid the viewer back (server: getPaymentsToConfirm in cloud/plan-bill.js). */
export type PaymentToConfirm = {
  planId: string;
  title: string;
  name: string;
  amountCents: number;
  method: string | null;
  notificationId: string;
} & (
  /** A bill split after the plan: `notificationId` and `token` are the viewer's own seat. */
  | { kind: "bill"; userId: string; token: string; url: string }
  /** Money collected on the plan: `notificationId` is the guest's seat. */
  | { kind: "plan" }
);

export const paymentKey = (p: PaymentToConfirm) =>
  `${p.kind}-${p.notificationId}-${p.kind === "bill" ? p.userId : ""}`;

"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, Heart, Repeat } from "lucide-react";
import { outingAbout } from "@/components/ClubNeighborPrice";
import Parse from "@/lib/parse-client";
import { inviteCodeFor } from "@/lib/plan-invite";
import P2pPayCard from "@/components/P2pPayCard";
import { collectsMoney, type P2pSplitSummary } from "@/lib/p2p";
import { HostIntroPlayer } from "@/components/HostIntroTile";
import CommunityQualifierCard, {
  type QualifierCalendar,
  type QualifierCreatedPlan,
  type QualifierResume,
  type FirstPlanRequest,
} from "./CommunityQualifierCard";
import RecapPopup from "@/components/recap/RecapPopup";
import CalendarPromoBanner from "@/components/CalendarPromoBanner";
import { MyDrops } from "@/components/DropCard";
import NamePrompt from "@/components/NamePrompt";
import { setVerifiedUserCookie } from "@/lib/verified-user";
import { useEmailCodeSignIn } from "@/lib/email-code";
import { AUDIENCE_COHORT_LABELS } from "@/lib/audience-cohorts";
import NewPlanModal, {
  LINK_ONLY,
  ME_PLAN_DRAFT_KEY,
  type CreatedPlan,
  type NewPlanDraftSnapshot,
  type PostToOption,
} from "./NewPlanModal";
import { PlanMiniMap, PlansRailMap, type MapPin } from "./PlanMaps";
import {
  GoAgainPopup, NeedsYou,
  type CrewAction, type CrewRow, type GoAgain, type NeedsRow } from "./CrewCards";
import DealsOfferPopup, { ClubNeighborMemberLine, ClubNeighborReturn, dealsOfferDue, stampDealsOffer, type DealsOffer } from "@/components/DealsOfferPopup";
import FriendModeIntro, { friendModeIntroDue, stampFriendModeIntro, type FriendModeSource } from "@/components/crew/FriendModeIntro";
import FriendModeSetup from "@/components/dashboard/FriendModeSetup";
import StartCrewModal from "@/components/crew/StartCrewModal";
import type { CrewPerson } from "@/components/crew/StartCrewForm";
import FriendModeCalendarPicker from "@/components/crew/FriendModeCalendarPicker";
import { useInApp } from "@/components/crew/CrewShell";
import PointsChip from "@/components/PointsChip";
import CheckInPill from "@/components/CheckInPill";
import { InterestPills, InterestPillsPrompt, type InterestPillDef } from "@/components/InterestPills";
import { track } from "@/lib/track";
import { awardDetail, type PointsSummary } from "@/lib/points";
import LeafWrapped, { WrappedBanner } from "@/components/wrapped/LeafWrapped";
import type { WrappedData } from "@/components/wrapped/wrappedData";

// ============================================================================
// Attendee dashboard (/me). The signed-in home: the next plan, everything
// upcoming across followed calendars, plans on those calendars still needing a
// host, places worth marking interest in, and — new — a way to make a plan of
// your own without leaving the page.
//
// Built to the /me handoff spec: desktop is the 1180px split view (1a, plans
// left / rail right); mobile is the single scroll with a sticky "+ New plan"
// (4a). Newsreader for headings and titles, IBM Plex Sans for UI, IBM Plex
// Mono for the small caps labels.
// ============================================================================

// ---- Types (mirror the getMeDashboard payload) -----------------------------
type HostState = "waiting_on_host" | "human_host" | "leaf_arranging" | "leaf_hosted";
type RsvpState = "going" | "not_going" | "no_response" | "pending" | "waitlisted";
/** `mine`: the viewer's ticket after the change, when leaving cancelled one. */
type OnRsvp = (id: string, s: RsvpState, mine?: MyTicket) => void;

interface Weather { temp: string; icon: string; text: string }
/** The viewer's own ticket to a plan. `refundCents` is what cancelling gives
 *  back now (paid) or gave back (cancelled); the server works it out. */
interface MyTicket {
  status: "paid" | "cancelled";
  priceCents: number;
  feeCents: number;
  refundCents: number;
  /** Leaf covered it (Club Neighbor): nothing was charged. */
  covered: boolean;
}

interface PlanMessage {
  id: string | null;
  authorName: string;
  authorRole: string;
  body: string;
  sentAt: string | null;
  unread: boolean;
}
interface Plan {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  date: string | null;
  time: string | null;
  venueName: string | null;
  venueAddress: string | null;
  /** Set when the plan is a Friend Mode crew night (its calendar is the crew). */
  crew?: { id: string; name: string } | null;
  venueLat: number | null;
  venueLng: number | null;
  calendarId: string | null;
  calendarName: string;
  calendarShareId: string | null;
  /** Cross-promotion: `calendarName` above is the HOST calendar; this names
   *  the followed calendar it was shared with, and the id to credit RSVPs to. */
  promotedFrom?: {
    promotionId: string;
    calendarId: string | null;
    name: string | null;
    shareId: string | null;
    viaCalendarId: string | null;
    viaCalendarName: string | null;
    /** Further followed calendars it was also shared with — the "+ N more". */
    alsoVia?: { calendarId: string | null; name: string | null; shareId: string | null }[];
  } | null;
  image: string | null;
  hostState: HostState;
  viewerIsHost: boolean;
  /** Owns or co-hosts the calendar — may watch the chat without attending. */
  viewerIsOwner?: boolean;
  /** On the viewer's own plans: the seat id that opens their host checklist
   *  (/t/<id>), where the 30-second hello is recorded. */
  hostNotificationId?: string | null;
  /** On the viewer's own plans: their hello, once it is up. */
  hostIntroVideo?: { url: string; posterUrl: string | null } | null;
  /** The paid Leaf roster host running this plan, when one has accepted.
   *  `bio` and `introVideo` arrive once the server side ships; the hero
   *  shows a plain "Hosted by" line without them. */
  rosterHost?: {
    name: string;
    photoUrl: string | null;
    bio?: string | null;
    introVideo?: { url: string; posterUrl: string | null; aspectRatio?: string | null; durationSec?: number | null } | null;
  } | null;
  rsvpState: RsvpState;
  /** Leaf points a check-in at this plan is worth to the viewer; null when the
   *  venue is hidden or unknown. Absent on older servers. */
  checkInPoints?: number | null;
  /** The viewer already checked in (recent plans only). */
  checkedIn?: boolean;
  /** Accepted RSVPs only — the server emits EventGroup.rsvpCount here, which
   *  excludes the host. Unlike /org's attendeeCount there is NO +1 host pad,
   *  so comparing it against `capacity` matches the server's waitlist gate. */
  attendeeCount: number;
  requireApproval?: boolean;
  capacity?: number | null;
  /** A ticketed night: going means buying a ticket on /p/<id>, and leaving
   *  one refunds by the server's rule. Null or absent on a free plan. */
  ticket?: {
    onSale: boolean;
    priceCents: number;
    feeCents: number;
    /** Set for a Club Neighbor member whose ticket here is free: the booking
     *  fee is all they pay. Null or absent for everyone else. */
    memberFeeCents?: number | null;
    mine: MyTicket | null;
  } | null;
  /** A paid Club Neighbor outing a non-member buys elsewhere: the seller's page, shown once they're going. */
  outingBuyUrl?: string | null;
  /** The host collects this much per spot, peer to peer (Venmo, Cash App,
   *  PayPal, Zelle). The seat's own payment state comes from getP2pPayment. */
  p2pAmountCents?: number | null;
  /** The host splits a total between however many come (until it locks). */
  p2pSplit?: P2pSplitSummary | null;
  /** A seat opened and the server offered it to this viewer (rsvpState is
   *  "waitlisted"). First to claim wins — see claimWaitlistSpot. */
  waitlistOffered?: boolean;
  /** Inside 24h of the start and the viewer (going) hasn't said "I'm still
   *  coming" yet — the server only sets it on plans that reconfirm (not
   *  ticketed or p2p-paid). Absent on older servers. */
  reconfirmNeeded?: boolean;
  /** Cohort the originating idea was aimed at ("moms", …). Null when the plan
   *  has no idea behind it; "any" and unknown slugs render no chip. */
  audienceTag?: string | null;
  weather: Weather | null;
  messages: PlanMessage[];
}
interface HostPlan {
  ideaId: string;
  title: string;
  category: string | null;
  image: string | null;
  date: string | null;
  time: string | null;
  venueName: string | null;
  venueAddress: string | null;
  // Null when the idea's lookupLocations join is empty or corrupt.
  venueId?: string | null;
  calendarId: string | null;
  calendarName: string;
  calendarShareId: string | null;
  addMode: "owner" | "propose";
  hostDeadline: string;
  daysToDeadline: number;
  decayLevel: "soon" | "warn";
  interestedCount: number;
  // "idea" = CalendarGeneratedPlan (ideaId is its objectId). "aiEvent" = a
  // starter card on Groups.aiSourceEvents — no row of its own, so ideaId is
  // the server's `ai:<calendarId>:<uid>` key and interest/host calls go
  // through the AI-event functions, keyed by calendar shareId + index.
  kind?: "idea" | "aiEvent";
  aiEventUid?: string;
  aiEventIndex?: number;
  audienceTag?: string | null;
}
interface HostCalRow {
  calendarId: string;
  calendarName: string;
  calendarShareId: string | null;
  calendarPhoto: string | null;
  count: number;
  interestedCount?: number;
  soonestDeadline: string;
  soonestIsUrgent: boolean;
}
interface NeedsHost {
  tier1: HostPlan[];
  tier2: HostCalRow[];
  // The server still picks one idea to auto-open a modal for; this page no
  // longer shows it.
  popup?: HostPlan | null;
}
// Spot interest probe (To Plan v2 §C4). Venue-framed by design: the payload
// carries no owner identity and the card must never imply "someone you know".
interface SpotProbe {
  probeId: string;
  venueSnapshot: {
    name: string;
    category: string | null;
    neighborhood: string | null;
    imageURL: string | null;
  } | null;
  window: { startIso: string; endIso: string; label: string } | null;
  status: string; // pending | interested | passed | expired
  // Calendar-framed probes (v2): the followed calendar collecting interest on
  // this venue. Null on legacy bookmark-sourced probes, which stay anonymous.
  calendarId?: string | null;
  calendarName?: string | null;
  // Stamped after the one-tap popup has shown this probe — the popup never
  // re-fires for a seen probe, answered or not.
  seenAt?: string | null;
}
// A plan this person attended and hasn't rated yet. The server's gate is "no
// EventAttendeeSurvey row", not "hasn't opened /m" — visits aren't tracked, and
// a visit that produced no rating is still an unanswered ask.
// A plan this person went to that has photos. The gallery is on the recap page
// (/m/<notificationId>); this is the way back to it once the recap text is
// buried, and it doesn't depend on whether they rated the plan.
interface PlanPhotos {
  notificationId: string;
  planId: string;
  planTitle: string;
  calendarName: string | null;
  endedAt: string | null;
  photoCount: number;
  /** The newest few, for thumbnails. */
  photos: string[];
}

interface PendingRecap {
  notificationId: string;
  planId: string;
  planTitle: string;
  calendarName: string | null;
  image: string | null;
  endedAt: string | null;
  // Photo uploads close 7 days after the event while ratings stay open for 90.
  // Doubles as the popup cutoff: fresh plans interrupt, older ones wait in the
  // rail.
  uploadsOpen: boolean;
  // Stamped when the popup has shown this one — it never re-fires, answered or
  // not.
  promptSeenAt: string | null;
}
// A pending invitation to host a recurring series (PlanSeries.hostStatus
// "invited"). The server sends the wall time and the start DATE LABEL already
// formatted in the series' own timezone — re-deriving either from an instant in
// the reader's browser renders the host's 7 PM as somebody else's 4 PM.
interface SeriesInvite {
  seriesId: string;
  title: string;
  /** "1st Thursday monthly" — null on a series whose rule isn't set yet. */
  cadence: string | null;
  /** "19:00" in the series' timezone; fmtTime turns it into "7:00 PM". */
  wallTime: string | null;
  calendarId: string | null;
  calendarName: string;
  calendarShareId: string | null;
  inviterName: string;
  inviterPhoto: string | null;
  /** True when the series already ran under someone else — "take over" copy. */
  takeover: boolean;
  /** "Nov 6". Null for hostPicks / not-yet-scheduled series. */
  startDateLabel: string | null;
  /** The same first date as "YYYY-MM-DDTHH:mm" in the series zone — seeds the
   *  "different day or time?" picker. min/max are the window the server will
   *  accept (24h–60d out), so the picker never offers a date accept refuses. */
  startWallClock: string | null;
  minWallClock: string | null;
  maxWallClock: string | null;
  /** Accepting still leaves the series needing its details (Path B setup). */
  needsDetails: boolean;
  inviteNote: string | null;
  invitedAt: string | null;
}
// An owner's ask to host one specific plan idea (dashboard Needs You card).
// Labels arrive pre-formatted in the VENUE's zone for the same reason the
// series invite's do — a "Nov 6" re-derived in the reader's browser can land on
// the 5th. The server retires these ~3h before the suggested start.
interface HostInvite {
  ideaId: string;
  title: string;
  calendarId: string | null;
  calendarName: string;
  calendarShareId: string | null;
  inviterName: string;
  inviterPhoto: string | null;
  /** "Nov 6" in the venue's zone. */
  dateLabel: string | null;
  /** "7:00 PM" in the venue's zone. */
  timeLabel: string | null;
  /** "YYYY-MM-DDTHH:mm" in the venue's zone — sent back on accept so the plan
   *  is created at the time the card showed, not one re-derived in the browser. */
  startWallClock: string | null;
  timezone: string | null;
  invitedAt: string | null;
}
interface Dashboard {
  person: {
    firstName: string;
    ownsCalendars: boolean;
    pendingReviewCount: number;
    /** How the weekly digest reaches them; absent on older servers. */
    digestChannel?: "sms" | "email" | "none";
    /** A verified email on any linked account; absent on older servers. */
    hasEmail?: boolean;
    hasPhone?: boolean;
    /** Texted STOP. */
    textsOff?: boolean;
    prefersEmail?: boolean;
    /** Followed calendars that text each new plan (a Pro setting), and
     *  whether this person opted in. Optional until the server deploy. */
    planTexts?: { calendarId: string; name: string; on: boolean }[];
    /** Neighborhood calendars they follow and the kinds of plans they want
     *  to hear about there (interest pills). Null when they follow none. */
    interestPills?: {
      pills: InterestPillDef[];
      /** prompted: picks saved, or the picker already shown for this follow. */
      calendars: { calendarId: string; name: string; pills: string[]; prompted?: boolean }[];
    } | null;
  };
  greeting?: { weather: Weather | null };
  /** Leaf points; absent on older servers or if the lookup failed. */
  points?: PointsSummary | null;
  needsHost?: NeedsHost;
  pendingRecaps?: PendingRecap[]; // may be absent while the server side ships
  /** The Club Neighbor popup: set only for a follower of a calendar an
   *  admin turned deals on for, who hasn't already asked to join. */
  dealsOffer?: DealsOffer | null;
  /** Set only for a Club Neighbor member: `paid` means there's a Stripe
   *  subscription they can manage or cancel. */
  clubNeighbor?: { member: boolean; paid: boolean; cancelAtPeriodEnd: boolean; renewsAt: string | null } | null;
  planPhotos?: PlanPhotos[]; // may be absent while the server side ships
  spotProbes?: SpotProbe[]; // may be absent while the server side ships
  nextPlan: Plan | null;
  plans: Plan[];
  unreadMessageCount: number;
  ask: { kind: "pattern" | "generic"; copy: string; promptPrefill: string | null } | null;
  seriesInvites?: SeriesInvite[]; // may be absent while the server side ships
  // Friend Mode (all optional while the server side ships)
  crews?: CrewRow[];
  crewActions?: CrewAction[];
  /** No crew yet: people they keep going to plans with (twice in 90 days). */
  goOutWith?: CrewPerson[];
  /** "Do this again with the people you went with": plans you went to lately. */
  goAgain?: GoAgain[];
  hostInvites?: HostInvite[]; // may be absent while the server side ships
  // One prompt card at a time, chosen and flag-gated server-side. Only
  // community_qualifier renders here; other keys are ignored.
  prompt?: { key: string; preview?: boolean; resume?: QualifierResume | null } | null;
}

type AuthState = "resolving" | "authed" | "needs-otp" | "switch-prompt" | "error";

/** Same flag the admin portal authorizes on: `is_admin` is `true` or "yes". */
function isAdminFlag(u: { get: (k: string) => unknown } | null | undefined): boolean {
  const v = u?.get("is_admin");
  return v === true || v === "yes";
}

/** Rows shown in "Your plans" before the expander. */
const PLAN_PAGE = 5;

// ---- Date / string helpers -------------------------------------------------
function parse(iso: string | null) { return iso ? new Date(iso) : null; }
function weekday(iso: string | null) {
  const d = parse(iso); if (!d) return "";
  return d.toLocaleDateString("en-US", { weekday: "long" });
}
// Normalize any stored time ("19:00", "7:00 PM", "7 PM") to "H:MM AM/PM".
function fmtTime(raw: string | null, dateIso: string | null) {
  if (raw) {
    const m24 = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (m24) {
      let h = +m24[1]; const min = m24[2]; const ap = h >= 12 ? "PM" : "AM";
      h = h % 12 || 12; return `${h}:${min} ${ap}`;
    }
    const m12 = raw.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
    if (m12) return `${+m12[1]}:${m12[2] || "00"} ${m12[3].toUpperCase()}`;
    return raw;
  }
  const d = parse(dateIso); if (!d) return "";
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}
function timeLabel(plan: Plan) {
  return fmtTime(plan.time, plan.date);
}
function relPhrase(iso: string | null) {
  const d = parse(iso); if (!d) return "";
  const s = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((s(d).getTime() - s(new Date()).getTime()) / 86400000);
  if (diff <= 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff < 7) return `in ${diff} days`;
  if (diff < 14) return "next week";
  return `in ${Math.round(diff / 7)} weeks`;
}
/** Hero eyebrow — "Next up · tomorrow 7:00 PM". */
function heroWhen(plan: Plan) {
  return ["Next up", [relPhrase(plan.date), timeLabel(plan)].filter(Boolean).join(" ")]
    .filter(Boolean).join(" · ");
}
/** Long form for the plan modal — "Thursday, tomorrow, 7:00 PM". */
function fullWhen(plan: Plan) {
  return [weekday(plan.date), relPhrase(plan.date), timeLabel(plan)].filter(Boolean).join(" · ");
}
function dayNum(iso: string | null) { const d = parse(iso); return d ? String(d.getDate()) : ""; }
function monthAbbr(iso: string | null) {
  const d = parse(iso); return d ? d.toLocaleDateString("en-US", { month: "short" }) : "";
}
function ago(iso: string | null) {
  const d = parse(iso); if (!d) return "";
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
function initial(name: string) { return (name || "?").trim().charAt(0).toUpperCase() || "?"; }
function cohortLabel(tag: string | null | undefined) {
  return AUDIENCE_COHORT_LABELS[tag ?? ""] ?? null;
}
/** Eyebrow suffix naming who a plan is for — "· Moms". */
function CohortMark({ tag }: { tag: string | null | undefined }) {
  const label = cohortLabel(tag);
  return label ? <>{" · "}<span className="cohort">{label}</span></> : null;
}
function greetingWord() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
/** Maps deep link for the hero's "Getting there". Null when there's no place. */
function directionsUrl(plan: Plan): string | null {
  const q = [plan.venueName, plan.venueAddress].filter(Boolean).join(", ");
  if (!q) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}`;
}

/** Admin design preview: /me?preview=qualifier forces the community qualifier
 *  card. The server verifies is_admin and writes nothing in this mode. */
function previewPrompt(): string | null {
  if (typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get("preview");
  if (v === "qualifier") return "community_qualifier";
  return null;
}

/**
 * The signed link's user, token and digest send. Texted and emailed links
 * carry them in the query (/me?u=&t=&s=). The app's web view gets them in the
 * fragment (/me#u=&t=&s=): a fragment never reaches the server, so every open
 * asks for the same URL and the CDN answers with the cached page.
 */
function linkParams(): { uid: string | null; token: string | null; sendId: string | null } {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const from = hash.get("t") && hash.get("u") ? hash : query;
  return { uid: from.get("u"), token: from.get("t"), sendId: from.get("s") };
}

function getCachedDashboard(): Dashboard | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = localStorage.getItem("leaf_dashboard_cache");
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

function cacheDashboard(data: Dashboard) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem("leaf_dashboard_cache", JSON.stringify(data));
  } catch { /* quota / storage disabled */ }
}

// Tile — Leaf's signature artifact: a colored square with a serif word. Stands
// in for the spec's hatch placeholder, and carries more meaning than one.
function tileFor(plan: Plan, i: number): { tone: "sage" | "cream"; word: string } {
  const tone: "sage" | "cream" = i % 2 === 0 ? "sage" : "cream";
  const s = `${plan.category || ""} ${plan.title} ${plan.venueName || ""}`.toLowerCase();
  let word = "plans";
  if (/happy hour|beer|brew|pub|tavern|ale/.test(s)) word = "beer";
  else if (/cocktail|lounge|speakeasy|wine|oyster|bar/.test(s)) word = "cocktails";
  else if (/dinner|supper|kitchen|bistro|table|trattoria|osteria/.test(s)) word = "supper";
  else if (/coffee|cafe|brunch|breakfast|espresso/.test(s)) word = "coffee";
  else if (/sauna|steam|soak|spa|bath|pool/.test(s)) word = "soak";
  else if (/show|music|concert|gig|dj|dance/.test(s)) word = "music";
  else if (/park|walk|hike|garden|outdoor|picnic/.test(s)) word = "outside";
  return { tone, word };
}
// Plan visual: real photo when the plan has one, else the sage/cream tile.
function PlanTile({
  plan, index, variant, onOpen,
}: {
  plan: Plan;
  index: number;
  variant: "hero" | "row" | "card";
  onOpen?: () => void;
}) {
  const tileEl = plan.image ? (
    <div className={`tile photo t-${variant}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={plan.image} alt="" />
    </div>
  ) : (() => {
    const t = tileFor(plan, index);
    return <div className={`tile ${t.tone} t-${variant}`}>{t.word}</div>;
  })();
  const content = <div className={`tile-wrap t-${variant}`}>{tileEl}</div>;
  if (onOpen) {
    return (
      <button type="button" onClick={onOpen} className={`tile-link t-${variant}`} aria-label={`Open ${plan.title}`}>
        {content}
      </button>
    );
  }
  return content;
}

// Speech bubble — the one inline icon the spec keeps.
function ChatIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden style={{ flex: "none" }}>
      <path
        d="M3 5.6c0-1 .8-1.8 1.8-1.8h10.4c1 0 1.8.8 1.8 1.8v6.1c0 1-.8 1.8-1.8 1.8H8.3L4.6 16.6a.5.5 0 0 1-.8-.4v-2.7H4.8c-1 0-1.8-.8-1.8-1.8z"
        stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"
      />
    </svg>
  );
}

function statusFor(plan: Plan): { cls: string; text: string } | null {
  // Was "Hosted by Leaf · Sara". The server stopped sending a persona on
  // 2026-09-02, so this is the whole label now.
  if (plan.hostState === "leaf_hosted") return { cls: "host", text: "Hosted by Leaf" };
  // The viewer's own queued state outranks host-context pills — it's the
  // state they act on ("did my request go through?").
  if (plan.rsvpState === "pending") return { cls: "wait", text: "Requested · waiting on host" };
  if (plan.rsvpState === "waitlisted") {
    return plan.waitlistOffered
      ? { cls: "wait", text: "A spot opened up — claim it" }
      : { cls: "wait", text: "On the waitlist" };
  }
  if (plan.viewerIsHost) {
    return { cls: "host", text: plan.attendeeCount > 0 ? `You're hosting · ${plan.attendeeCount} going` : "You're hosting" };
  }
  // A roster host has the plan; the calendar owner sees who, not "hosting".
  if (plan.rosterHost?.name) {
    const going = plan.rsvpState === "going" ? Math.max(0, plan.attendeeCount - 1) : plan.attendeeCount;
    return { cls: "", text: `${plan.rosterHost.name} is hosting${going > 0 ? ` · ${going} going` : ""}` };
  }
  if (plan.hostState === "waiting_on_host") return { cls: "wait", text: "Waiting on host" };
  if (plan.rsvpState === "going") {
    const others = Math.max(0, plan.attendeeCount - 1);
    return { cls: "", text: others > 0 ? `You're going · ${others} others` : "You're going" };
  }
  return { cls: "", text: `${plan.attendeeCount} going` };
}

// Capacity reached — no new RSVPs or requests (server enforces this too).
function planIsFull(plan: Plan) {
  return plan.capacity != null && plan.attendeeCount >= plan.capacity;
}
function ticketMoney(cents: number) {
  const d = cents / 100;
  return `$${Number.isInteger(d) ? d : d.toFixed(2)}`;
}
/** A night that sells tickets, and the viewer isn't in: the way in is the
 *  ticket page, since the server turns down a plain RSVP. A full night keeps
 *  its waitlist button. */
function needsTicket(plan: Plan) {
  return plan.ticket?.onSale === true && !planIsFull(plan)
    && (plan.rsvpState === "not_going" || plan.rsvpState === "no_response");
}
/** Not a member, going, and the outing's tickets are sold elsewhere: they
 *  joined the plan first, and buying the ticket from the seller comes next. */
function buysElsewhere(plan: Plan) {
  return !!plan.outingBuyUrl && plan.rsvpState === "going";
}
function BuyTicketsLink({ plan, className }: { plan: Plan; className: string }) {
  return (
    <a className={className} href={plan.outingBuyUrl!} target="_blank" rel="noopener noreferrer">
      Buy tickets <ArrowUpRight size={15} aria-hidden style={{ display: "inline", verticalAlign: "-2px" }} />
    </a>
  );
}
/** Asked before "Can't make it" gives up a ticket: what comes back. */
function ticketCancelAsk(plan: Plan): string | null {
  const t = plan.ticket?.mine;
  if (plan.rsvpState !== "going" || !t || t.status !== "paid") return null;
  if (t.covered) return t.feeCents > 0 ? `Give up your ticket? The ${ticketMoney(t.feeCents)} booking fee isn't refunded.` : "Give up your ticket?";
  if (t.refundCents <= 0) return "Cancel your ticket? It's too late for a refund.";
  const kept = t.priceCents + t.feeCents - t.refundCents;
  return `Cancel your ticket? ${ticketMoney(t.refundCents)} goes back to your card${kept > 0 ? `, and the ${ticketMoney(kept)} booking fee isn't refunded` : ""}.`;
}
/** Shown once they've left a ticketed night: that it worked, and the money. */
function ticketCancelledLine(plan: Plan): string | null {
  const t = plan.ticket?.mine;
  if (plan.rsvpState !== "not_going" || !t || t.status !== "cancelled") return null;
  if (t.covered) return "Your ticket is cancelled.";
  if (t.refundCents <= 0) return "Your ticket is cancelled. It was too late for a refund.";
  return `Your ticket is cancelled. ${ticketMoney(t.refundCents)} is on its way back to your card, usually within 5 to 10 business days.`;
}
/** What setMyRsvp says a cancelled ticket gave back, as the ticket to show. */
function cancelledTicket(res: unknown): MyTicket | undefined {
  const r = (res as { ticketRefund?: Omit<MyTicket, "status"> } | null)?.ticketRefund;
  return r ? { ...r, status: "cancelled" } : undefined;
}
/** Hosting marker belongs to the actual host — who is now always a person. */
function viewerHosts(plan: Plan) {
  return plan.viewerIsHost;
}
/** Starting to collect is the price-setter's call: on a community calendar
 *  that's whoever runs it, so a guest host can't add a price once it's live. */
function canStartCollecting(plan: Plan) {
  return viewerHosts(plan) && (!plan.calendarShareId || plan.viewerIsOwner === true || plan.crew != null);
}
/** Chat is for people in the room: attendees and real hosts — plus the
 *  calendar owner, who may watch a plan someone else is running. */
function canChat(plan: Plan) {
  return plan.rsvpState === "going" || viewerHosts(plan) || plan.viewerIsOwner === true;
}
/** "Watch" when the viewer is in as the owner rather than as a participant. */
function chatVerb(plan: Plan) {
  return plan.rsvpState !== "going" && !viewerHosts(plan) && plan.viewerIsOwner ? "Watch chat" : "Chat";
}
function unreadCount(plan: Plan) {
  return plan.messages.filter((m) => m.unread).length;
}

// ============================================================================
export default function MeClient() {
  const [authState, setAuthState] = useState<AuthState>("resolving");
  const [data, setData] = useState<Dashboard | null>(null);
  const [loadError, setLoadError] = useState("");
  const trackedRef = useRef(false);

  const fetchDashboard = useCallback(async () => {
    try {
      const pp = previewPrompt();
      const res = (await Parse.Cloud.run("getMeDashboard", pp ? { previewPrompt: pp } : {})) as Dashboard;
      setData(res);
      cacheDashboard(res);
    } catch (e: unknown) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load your plans.");
    }
  }, []);

  // An admin who opens a member's magic link in their own browser gets asked
  // before the link signs them in as that member. Digest recipients never see
  // this: it needs an admin session already in the browser AND a link for
  // someone else. The same person's bridged rows (phone row vs app row) aren't
  // admins, so a bridged self-link still just works.
  const [switchPrompt, setSwitchPrompt] = useState<{ uid: string; token: string; name: string } | null>(null);

  /** Strip the magic-link credentials but keep any other params (the
   *  Google-Calendar return flag rides on this same URL). */
  const stripLinkParams = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete("t");
    url.searchParams.delete("u");
    url.searchParams.delete("s");
    // The fragment goes only when it was the link's own (see linkParams).
    const hash = new URLSearchParams(url.hash.slice(1)).has("t") ? "" : url.hash;
    window.history.replaceState(null, "", url.pathname + url.search + hash);
  }, []);

  /** Become the link's user. The dashboard cache belongs to whoever was signed
   *  in before, so a change of user drops it rather than painting their plans
   *  under the new name for a beat. */
  const enterViaLink = useCallback(async (uid: string, token: string) => {
    const before = Parse.User.current()?.id || null;
    // Already signed in as the link's user: every redeem mints a year-long
    // session, and the app opens this link from every digest push.
    if (before === uid) { stripLinkParams(); return; }
    try {
      const r = (await Parse.Cloud.run("getDashboardSession", { userId: uid, token })) as {
        sessionToken?: string;
      };
      if (r?.sessionToken?.startsWith("r:")) await Parse.User.become(r.sessionToken);
    } catch { /* fall through */ }
    if ((Parse.User.current()?.id || null) !== before) {
      try { localStorage.removeItem("leaf_dashboard_cache"); } catch { /* ignore */ }
    }
    stripLinkParams();
  }, [stripLinkParams]);

  /** Load for whoever is signed in now, or fall to the OTP screen. */
  const loadOwn = useCallback(async (isCancelled: () => boolean = () => false) => {
    const current = Parse.User.current();
    if (isCancelled()) return;
    if (current) {
      // Stale-while-revalidate: paint the last payload instantly, then
      // always replace it with the live one so plans removed elsewhere
      // (admin delete, app cancel) never linger.
      const cached = previewPrompt() ? null : getCachedDashboard();
      if (cached && !isCancelled()) { setData(cached); setAuthState("authed"); }
      await fetchDashboard();
      if (!isCancelled()) setAuthState("authed");
    } else {
      setAuthState("needs-otp");
    }
  }, [fetchDashboard]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // `sendId` is the weekly digest's DigestSend id — text or push. The
        // server stamps the send clicked on its first view only.
        const { token, uid, sendId } = linkParams();
        // Analytics: count the view. `fromLink` = arrived via a signed link
        // (has both u+t). Fire-and-forget.
        if (!trackedRef.current) {
          trackedRef.current = true;
          Parse.Cloud.run("recordMeDashboardView", {
            userId: uid || undefined,
            fromLink: !!(token && uid),
            sendId: sendId || undefined,
          }).catch(() => {});
        }
        if (token && uid) {
          const current = Parse.User.current();
          if (current && current.id !== uid && isAdminFlag(current)) {
            setSwitchPrompt({
              uid, token,
              name: String(current.get("full_name") || current.get("first_name") || current.get("name") || "your account"),
            });
            setAuthState("switch-prompt");
            return;
          }
          await enterViaLink(uid, token);
        }
        await loadOwn(() => cancelled);
      } catch {
        if (!cancelled) setAuthState("error");
      }
    })();
    return () => { cancelled = true; };
  }, [enterViaLink, loadOwn]);

  const patchPlan = useCallback((planId: string, patch: (p: Plan) => Plan) => {
    setData((prev) => {
      if (!prev) return prev;
      const apply = (p: Plan) => (p.id === planId ? patch(p) : p);
      return { ...prev, nextPlan: prev.nextPlan ? apply(prev.nextPlan) : null, plans: prev.plans.map(apply) };
    });
  }, []);

  const onRsvp = useCallback<OnRsvp>((planId, next, mine) => {
    // "going" on a plan already going is the "I'm still coming" confirm.
    patchPlan(planId, (p) => ({
      ...p,
      rsvpState: next,
      reconfirmNeeded: next === "going" && p.rsvpState === "going" ? false : p.reconfirmNeeded,
      // Leaving a ticketed night: the ticket as the server left it.
      ticket: mine && p.ticket ? { ...p.ticket, mine } : p.ticket,
    }));
  }, [patchPlan]);

  let body: React.ReactNode = null;
  if (authState === "resolving" || (!data && !loadError && authState === "authed")) {
    body = <div className="lm-center"><Spinner /></div>;
  } else if (authState === "error") {
    body = <div className="lm-center"><p className="lm-muted">Something went wrong. Tap your link again.</p></div>;
  } else if (authState === "needs-otp") {
    body = <OtpModal onVerified={async () => { await fetchDashboard(); setAuthState("authed"); }} />;
  } else if (authState === "switch-prompt" && switchPrompt) {
    const go = async (asLink: boolean) => {
      setSwitchPrompt(null);
      setAuthState("resolving");
      try {
        if (asLink) await enterViaLink(switchPrompt.uid, switchPrompt.token);
        else stripLinkParams();
        await loadOwn();
      } catch {
        setAuthState("error");
      }
    };
    body = (
      <div className="modal-overlay">
        <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="switch-h">
          <div className="modal-body">
            <h2 className="modal-title" id="switch-h">You&rsquo;re signed in as {switchPrompt.name}</h2>
            <p className="modal-blurb">
              This link opens another member&rsquo;s plans. Viewing it here signs you out of
              your own account in this browser — every Leaf page in this tab, including the
              dashboard, would run as them until you sign back in.
            </p>
            <div className="hero-actions flat">
              <button className="btn primary" onClick={() => go(false)}>Stay as {switchPrompt.name.split(/\s+/)[0]}</button>
              <button className="btn ghost" onClick={() => go(true)}>View as them</button>
            </div>
            <p className="modal-blurb" style={{ marginTop: 12, fontSize: 12 }}>
              To look at a member&rsquo;s page without switching, open the link in a private window.
            </p>
          </div>
        </div>
      </div>
    );
  } else if (data) {
    body = <DashboardView data={data} onRsvp={onRsvp} onRefresh={fetchDashboard} />;
  } else if (loadError) {
    body = <div className="lm-center"><p className="lm-muted">{loadError}</p></div>;
  }

  // firstName is the server's full_name/name/first_name chain, so empty means
  // the account has no name at all — a phone-only user minted by verifyOTP.
  const needsName = authState === "authed" && !!data && !(data.person.firstName || "").trim();

  return (
    <div className="leafme">
      <style>{CSS}</style>
      {body}
      {needsName && (
        <NamePrompt
          onSave={async (name) => {
            await Parse.Cloud.run("backfillWebVisitorName", { name });
            // Keep the in-memory user current so bridgeIdentityToOrgPage
            // stamps the new name into the /org cookie without a reload.
            await Parse.User.current()?.fetch().catch(() => undefined);
            setData((prev) => {
              if (!prev) return prev;
              const next = { ...prev, person: { ...prev.person, firstName: name } };
              cacheDashboard(next);
              return next;
            });
          }}
        />
      )}
    </div>
  );
}

/**
 * Inside the app's "Your week" screen (its user agent carries "LeafMe/"),
 * plan, chat and crew taps open the app's own screens. This page's links are
 * client-side, so the web view never sees them navigate — they're handed over
 * as leaf:// links instead. Other app web views that can land on /me don't
 * understand those, so the marker is required, not just "LeafApp/".
 */
function nativeLinkFor(href: string): string | null {
  let path: string;
  try {
    const u = new URL(href, window.location.href);
    if (u.origin !== window.location.origin) return null;
    path = u.pathname;
  } catch {
    return null;
  }
  const m = path.match(/^\/(p|chat|crew)\/([A-Za-z0-9_-]+)\/?$/);
  if (!m) return null;
  const kind = m[1] === "p" ? "plan" : m[1] === "chat" ? "plan-chat" : "crew";
  return `leaf://${kind}/${m[2]}`;
}
function useNativeLinksInApp() {
  useEffect(() => {
    if (!/LeafMe\//.test(navigator.userAgent)) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      const native = nativeLinkFor(a.getAttribute("href") || "");
      if (!native) return;
      e.preventDefault();
      e.stopPropagation();
      window.location.href = native;
    };
    // Capture phase, ahead of next/link's own handler.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
}

/** True when this load is the hop back from the Google Calendar consent screen. */
function isGoogleCalendarReturn(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("openNewPlan") === "1";
}
/** The composer draft parked before that redirect, if it survived. */
function readParkedDraft(): NewPlanDraftSnapshot | null {
  try {
    const raw = sessionStorage.getItem(ME_PLAN_DRAFT_KEY);
    return raw ? (JSON.parse(raw) as NewPlanDraftSnapshot) : null;
  } catch {
    return null;
  }
}

/** The one unrated plan worth interrupting for: never shown before, and recent
 *  enough that photos are still open. Everything older waits in the rail —
 *  a modal about a plan from twelve days ago is a tax, not a prompt. */
function firstUnseenRecap(recaps: PendingRecap[] | undefined): PendingRecap | null {
  return (recaps || []).find((r) => r && r.notificationId && r.uploadsOpen && !r.promptSeenAt) || null;
}

// ---- Dashboard view --------------------------------------------------------
function DashboardView({
  data, onRsvp, onRefresh,
}: {
  data: Dashboard;
  onRsvp: OnRsvp;
  onRefresh: () => Promise<void>;
}) {
  const hero = data.nextPlan;
  const spine = data.plans.slice(1); // hero is plans[0]
  // Crew nights sit in the spine but a crew isn't a calendar you "follow".
  const calCount = new Set(data.plans.filter((p) => !p.crew).map((p) => p.calendarId).filter(Boolean)).size;
  // A reminder text links `/me?plan=<id>`: land on that plan, not the dashboard.
  const [openPlanId, setOpenPlanId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("plan");
  });
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("plan")) return;
    url.searchParams.delete("plan");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);
  const [showAll, setShowAll] = useState(false);

  // ---- New plan ----------------------------------------------------------
  // Returning from the Google Calendar OAuth redirect reopens the composer with
  // everything that was typed before the hop — resolved at mount rather than in
  // an effect so the sheet doesn't flash closed first.
  const [createOpen, setCreateOpen] = useState(() => isGoogleCalendarReturn());
  const [restore, setRestore] = useState<NewPlanDraftSnapshot | null>(() =>
    isGoogleCalendarReturn() ? readParkedDraft() : null,
  );
  const [justCreated, setJustCreated] = useState<CreatedPlan | null>(null);
  // Calendars this person owns — chips in the composer's POST TO row, and the
  // only ones that can carry a repeating series.
  const [ownedCalendars, setOwnedCalendars] = useState<PostToOption[]>([]);
  useEffect(() => {
    if (!data.person.ownsCalendars) return;
    let cancelled = false;
    Parse.Cloud.run("getMyOrganizations")
      .then((r: { organizations?: { objectId: string; name: string }[] }) => {
        if (cancelled) return;
        setOwnedCalendars(
          (r?.organizations || []).map((o) => ({ id: o.objectId, name: o.name, owned: true })),
        );
      })
      .catch(() => { /* chips just fall back to followed calendars */ });
    return () => { cancelled = true; };
  }, [data.person.ownsCalendars]);

  // Clear the OAuth-return breadcrumbs so a refresh doesn't reopen the sheet.
  useEffect(() => {
    if (!isGoogleCalendarReturn()) return;
    try { sessionStorage.removeItem(ME_PLAN_DRAFT_KEY); } catch { /* ignore */ }
    const url = new URL(window.location.href);
    url.searchParams.delete("openNewPlan");
    url.searchParams.delete("google_calendar");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);

  const postToOptions = useMemo<PostToOption[]>(() => {
    const byId = new Map<string, PostToOption>();
    for (const o of ownedCalendars) byId.set(o.id, o);
    const addFollowed = (id: string | null, name: string) => {
      if (!id || byId.has(id)) return;
      byId.set(id, { id, name, owned: false });
    };
    for (const p of data.plans) addFollowed(p.calendarId, p.calendarName);
    for (const c of data.needsHost?.tier2 || []) addFollowed(c.calendarId, c.calendarName);
    return [...byId.values()].slice(0, 8);
  }, [ownedCalendars, data.plans, data.needsHost]);

  function openCreate() { setRestore(null); setCreateOpen(true); }

  // ---- Community qualifier -----------------------------------------------
  // Latched at mount: once the card is on the page it stays through the data
  // refresh that follows plan creation, which would otherwise drop `prompt`
  // (the person now owns a calendar) and erase the closing state mid-read.
  const [qualifierActive] = useState(() => data.prompt?.key === "community_qualifier");
  const [qualifierResume] = useState<QualifierResume | null>(() =>
    data.prompt?.key === "community_qualifier" ? data.prompt.resume ?? null : null);
  const addOwnedCalendar = useCallback((cal: QualifierCalendar) => {
    setOwnedCalendars((prev) =>
      prev.some((o) => o.id === cal.id) ? prev : [{ id: cal.id, name: cal.name, owned: true }, ...prev],
    );
  }, []);
  // The qualifier hands over a sentence and a proposed calendar name. No
  // calendar exists yet unless they already owned one, so LINK_ONLY lets the
  // composer create it on save — carrying the name they picked.
  function openCreateForQualifier(req: FirstPlanRequest) {
    if (req.calendar) addOwnedCalendar(req.calendar);
    setRestore({
      postTo: req.calendar ? req.calendar.id : LINK_ONLY,
      prompt: req.prompt,
      autoDraft: true,
      calendarNameHint: req.calendarName,
    });
    setCreateOpen(true);
  }
  // The plan's calendar only becomes knowable after the refresh that follows
  // creation — that's where the share link for the popup comes from.
  const qualifierCreated = useMemo<QualifierCreatedPlan | null>(() => {
    if (!justCreated?.eventGroupId) return null;
    const row = data.plans.find((p) => p.id === justCreated.eventGroupId);
    return {
      eventGroupId: justCreated.eventGroupId,
      title: justCreated.title,
      inviteUrl: justCreated.inviteUrl,
      calendarShareId: row?.calendarShareId ?? null,
    };
  }, [justCreated, data.plans]);
  const nearby = useMemo(
    () => data.plans.map((p) => ({
      id: p.id,
      title: p.title,
      calendarName: p.calendarName,
      when: [weekday(p.date), timeLabel(p)].filter(Boolean).join(" "),
    })),
    [data.plans],
  );

  // ---- Recap: rate a plan you actually went to ---------------------------
  // One-shot: seen is stamped the moment it shows. Only ONE modal may
  // auto-open per load.
  // The recap text links `/me?recap=<notificationId>`: that plan's recap opens
  // first (even if its popup was shown before), then — unless they said they
  // didn't attend — "Want to see this group again?", then the dashboard.
  const [recapLink] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("recap");
  });
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("recap")) return;
    url.searchParams.delete("recap");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);
  const linkedRecap = recapLink
    ? (data.pendingRecaps || []).find((r) => r && r.notificationId === recapLink) || null
    : null;
  const [popupRecap, setPopupRecap] = useState<PendingRecap | null>(
    () => linkedRecap || firstUnseenRecap(data.pendingRecaps),
  );
  const [answeredRecapIds, setAnsweredRecapIds] = useState<string[]>([]);
  // Step 2 of the link flow: the plan whose go-again card opens after the recap.
  const [goAgainPlanId, setGoAgainPlanId] = useState<string | null>(null);
  const recapOutcome = useRef<"rated" | "declined" | null>(null);
  const closeRecap = () => {
    const closing = popupRecap;
    setPopupRecap(null);
    if (linkedRecap && closing && closing.notificationId === linkedRecap.notificationId && recapOutcome.current !== "declined") {
      setGoAgainPlanId(closing.planId);
    }
  };
  const goAgainPopup = goAgainPlanId ? (data.goAgain || []).find((g) => g.planId === goAgainPlanId) || null : null;

  // Interest pills: a neighborhood calendar they follow with no picks pops the
  // picker (one calendar per visit), after any other popup here has closed.
  // Showing it marks the follow, so it stays away for 30 days; it keeps
  // coming back until they pick something.
  const [pillsPopup, setPillsPopup] = useState<{ calendarId: string; name: string } | null>(null);
  const pillsPopupShown = useRef(false);
  useEffect(() => {
    if (!popupRecap) return;
    Parse.Cloud.run("markRecapPromptSeen", {
      notificationIds: [popupRecap.notificationId],
    }).catch(() => {});
    // Stamped once, on the recap this mount chose to show — reopening it from
    // the rail later must not re-stamp, so this deliberately doesn't track
    // popupRecap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const recaps = (data.pendingRecaps || []).filter(
    (r) => r && r.notificationId && !answeredRecapIds.includes(r.notificationId),
  );

  // Neither a needs-a-host idea nor a spot probe auto-opens here: ideas live
  // in the needs-a-host rail and on their calendar, probes in PlacesRail.
  //
  // The Friend Mode intro pops once a month for anyone not in a crew yet.
  // Calendar owners pick which calendar it goes on (or make another);
  // everyone else sets up a new private calendar right here.
  //
  // `?fm=start` (the app's "Set up Friend Mode", `&src=ios`) skips the intro
  // and opens the flow itself. This subtree only renders once the dashboard
  // has loaded on the client, so reading the URL here is safe.
  const [fmStart] = useState<{ src: FriendModeSource } | null>(() => {
    const q = new URLSearchParams(window.location.search);
    return q.get("fm") === "start" ? { src: q.get("src") === "ios" ? "ios" : "me" } : null;
  });
  const fmSource: FriendModeSource = fmStart?.src ?? "me";
  const newCrewName = () => {
    const first = (data.person.firstName || "").trim().split(/\s+/)[0];
    return first ? `${first}'s crew` : "My crew";
  };
  const [fmIntro, setFmIntro] = useState(() => !fmStart && !recapLink && (data.crews || []).length === 0 && friendModeIntroDue());
  const [fmPick, setFmPick] = useState(() => Boolean(fmStart && data.person.ownsCalendars));
  const [fmSetup, setFmSetup] = useState<{ calendarId: string | null; name: string } | null>(
    () => (fmStart && !data.person.ownsCalendars ? { calendarId: null, name: newCrewName() } : null),
  );
  useEffect(() => { if (fmIntro) stampFriendModeIntro(); }, [fmIntro]);

  // ---- Leaf Wrapped -------------------------------------------------------
  // The year as a story, Dec 8 through Jan 15 (the server says when, and who
  // has enough of a year: getLeafWrapped). It opens by itself once, then lives
  // on as the banner under the greeting. `?wrapped=1` is the app's push: play
  // it even if it has been watched. A visit that came for something specific
  // (a plan, a recap, Friend Mode setup, the plan composer) is left alone.
  const [wrappedLink] = useState(() => new URLSearchParams(window.location.search).get("wrapped") === "1");
  const [wrappedQuiet] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    return ["plan", "recap", "fm", "openNewPlan", "google_calendar"].some((k) => q.has(k));
  });
  const [wrapped, setWrapped] = useState<WrappedData | null>(null);
  const [wrappedOpen, setWrappedOpen] = useState<"auto" | "push" | "banner" | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (wrappedLink) {
      const url = new URL(window.location.href);
      url.searchParams.delete("wrapped");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
    Parse.Cloud.run("getLeafWrapped")
      .then((res: WrappedData | { available: false }) => {
        if (cancelled || !res || !res.available) return;
        setWrapped(res);
        if (wrappedLink) setWrappedOpen("push");
        else if (!res.seen && !wrappedQuiet) setWrappedOpen("auto");
      })
      .catch(() => { /* no story is fine: an older server doesn't have it */ });
    return () => { cancelled = true; };
  }, [wrappedLink, wrappedQuiet]);
  // Opening it counts as watched, even if they close on the first card: the
  // banner is still there.
  useEffect(() => {
    if (!wrappedOpen) return;
    Parse.Cloud.run("markLeafWrappedSeen").catch(() => {});
  }, [wrappedOpen]);
  const closeWrapped = useCallback(() => {
    setWrappedOpen(null);
    setWrapped((w) => (w ? { ...w, seen: true } : w));
  }, []);
  useEffect(() => {
    if (!fmStart) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("fm");
    url.searchParams.delete("src");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, [fmStart]);
  const [popupAnsweredId, setPopupAnsweredId] = useState<string | null>(null);

  // Club Neighbor popup: at most once a month, and only when nothing else is
  // auto-opening on this load (a recap or the Friend Mode intro goes first;
  // deals wait for the next visit).
  const [dealsPopup, setDealsPopup] = useState(
    () => !!data.dealsOffer && !fmStart && !fmIntro && !recapLink && !firstUnseenRecap(data.pendingRecaps) && dealsOfferDue(),
  );
  useEffect(() => { if (dealsPopup) stampDealsOffer(); }, [dealsPopup]);

  const otherPopupOpen = dealsPopup || !!popupRecap || !!goAgainPopup || createOpen || fmPick || !!fmSetup;
  useEffect(() => {
    if (pillsPopupShown.current || otherPopupOpen) return;
    const next = data.person.interestPills?.calendars.find((c) => c.prompted === false);
    if (!next) return;
    const t = setTimeout(() => {
      pillsPopupShown.current = true;
      setPillsPopup({ calendarId: next.calendarId, name: next.name });
      Parse.Cloud.run("markInterestPillsPrompted", { calendarId: next.calendarId }).catch(() => {});
    }, 1200);
    return () => clearTimeout(t);
  }, [otherPopupOpen, data.person.interestPills]);
  const places = (data.spotProbes || []).filter(
    (p) => p && p.probeId && p.probeId !== popupAnsweredId && p.status === "pending",
  );

  // Read the live plan object so RSVP changes reflect inside the modal.
  const openPlan =
    (data.nextPlan && data.nextPlan.id === openPlanId ? data.nextPlan : null) ||
    data.plans.find((p) => p.id === openPlanId) ||
    null;

  const seriesInvites = data.seriesInvites || [];
  const crewActions = data.crewActions || [];
  const crews = data.crews || [];
  // A crew's set night is a plan too: it sits in Your plans by date, under the
  // crew's name, as well as in Your crews. The server keeps crew nights out of
  // `plans` (a calendar's followers must not see them), so they come from the
  // crew rows, which only ever hold the viewer's own crews.
  const spineItems: SpineItem[] = spine.map((plan) => ({ plan }));
  for (const crew of crews.filter((c) => crewNightAt(c) != null).sort((a, b) => crewNightAt(a)! - crewNightAt(b)!)) {
    const at = crewNightAt(crew)!;
    const i = spineItems.findIndex((it) => {
      const t = it.plan ? parse(it.plan.date)?.getTime() : crewNightAt(it.crew);
      return t != null && t > at;
    });
    spineItems.splice(i === -1 ? spineItems.length : i, 0, { crew });
  }
  const crewNightCount = spineItems.length - spine.length;
  const shown = showAll ? spineItems : spineItems.slice(0, PLAN_PAGE);
  const moreCount = spineItems.length - shown.length;
  // Start a crew (header, Your crews): null = closed.
  const [startCrew, setStartCrew] = useState<{ people: CrewPerson[]; name: string } | null>(null);
  const hostInvites = data.hostInvites || [];
  const hostingAsks = useHostingAsks(seriesInvites, hostInvites, onRefresh);
  const firstName = (data.person.firstName || "").trim().split(/\s+/)[0] || "";
  const rail = data.needsHost;
  // A reminder links `/me?plan=<id>` but the dashboard only carries upcoming
  // plans: once the plan has started it's gone from the list, so land on the
  // plan page itself rather than a dashboard that doesn't mention it.
  useEffect(() => {
    if (openPlanId && !openPlan) window.location.replace(`/p/${encodeURIComponent(openPlanId)}`);
  }, [openPlanId, openPlan]);

  // Pins for the rail map — the hero plus everything upcoming with a visible
  // venue. Plans with a gated venue carry no coordinates by design (server
  // redacts them alongside the name/address until the viewer RSVPs).
  const mapPins = useMemo<MapPin[]>(() => {
    const seen = new Set<string>();
    const pins: MapPin[] = [];
    // "Your week": only plans in the next seven days. A pin for something a
    // month out reads as this week's plan on a map with no dates on it.
    const weekEnd = Date.now() + 7 * 86400000;
    for (const p of [data.nextPlan, ...data.plans]) {
      if (!p || seen.has(p.id)) continue;
      seen.add(p.id);
      const at = p.date ? new Date(p.date).getTime() : NaN;
      if (!Number.isFinite(at) || at > weekEnd) continue;
      if (typeof p.venueLat === "number" && typeof p.venueLng === "number") {
        pins.push({ id: p.id, lat: p.venueLat, lng: p.venueLng, title: p.title });
      }
    }
    return pins;
  }, [data.nextPlan, data.plans]);

  const inApp = useInApp();
  useNativeLinksInApp();

  // Four or more calendars need a host: show them as cards in the wide column.
  // Fewer stay a compact list in the rail, where a carousel would only hide them.
  const calsWide = rail && rail.tier2.length >= CAL_CAROUSEL_MIN ? rail.tier2 : null;

  // The points card stays hidden until they have earned something.
  const points = data.points && (data.points.balance > 0 || data.points.businesses.length > 0)
    ? data.points : null;

  const planPhotos = (data.planPhotos || []).filter((p) => p && p.notificationId && p.photos?.length > 0);

  const hasRail =
    (rail && (rail.tier1.length > 0 || (rail.tier2.length > 0 && !calsWide))) ||
    places.length > 0 ||
    recaps.length > 0 ||
    points !== null ||
    mapPins.length > 0 ||
    crews.length > 0;

  return (
    <>
      {/* Inside the iOS app the nav bar already carries the brand and the
          account, so only the one action stays. */}
      <header className={`topbar ${inApp ? "inapp" : ""}`}>
        <div className="page topbar-in">
          {!inApp && (
            <div className="brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="brand-logo" src="/leaf-logo-black.png" alt="Leaf" />
            </div>
          )}
          <div className="topbar-r">
            <div className="topbar-acts">
              <NewMenu onPlan={openCreate} onCrew={() => setStartCrew({ people: [], name: "" })} />
            </div>
            <PointsChip />
            {!inApp && (
              <div className="who">
                <span>{data.person.firstName || "You"}</span>
                <div className="ava">{initial(data.person.firstName || "Y")}</div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="page cols">
        <div className={`colL ${hasRail ? "" : "solo"}`}>
          <div className="greet">
            {data.greeting?.weather && (data.greeting.weather.temp || data.greeting.weather.text) && (
              <div className="greet-wx">
                {data.greeting.weather.temp}° {data.greeting.weather.text}
              </div>
            )}
            <h1 className="greet-h">
              {greetingWord()}{firstName ? `, ${firstName}` : ""}
            </h1>
          </div>

          {wrapped && (
            <WrappedBanner year={wrapped.year} seen={wrapped.seen} onOpen={() => setWrappedOpen("banner")} />
          )}

          {justCreated && !qualifierActive && (
            <div className="created" role="status">
              <div>
                {justCreated.pending
                  ? <><b>{justCreated.title}</b> is with the organizer. It goes live once they approve it.</>
                  : <><b>{justCreated.title}</b> is live on your calendar.</>}
              </div>
              {justCreated.eventGroupId && (
                <Link className="created-link" href={`/p/${justCreated.eventGroupId}`}>
                  Open it ↗
                </Link>
              )}
            </div>
          )}

          {/* A Drop shows here only as a popup, at most once a week. */}
          <MyDrops />

          {hero ? (
            <Hero plan={hero} onRsvp={onRsvp} onOpen={() => setOpenPlanId(hero.id)} />
          ) : (
            <EmptyHero onCreate={openCreate} />
          )}

          {/* Directly under the hero: everything waiting on this person's
              answer, crews and plans, in one list (Needs you). Hosting asks
              are rows too; "Other time" opens the full series card. */}
          <NeedsYou
            actions={crewActions}
            goAgain={data.goAgain || []}
            extra={hostingAsks.rows}
            below={hostingAsks.below}
            onRefresh={onRefresh}
          />

          {/* Below the hero on purpose: a partner thank-you shouldn't outrank
              this person's own next plan. Renders nothing unless the server
              finds one they're eligible for. */}
          <CalendarPromoBanner className="pb-5" stacked />

          {spineItems.length > 0 && (
            <section className="sect">
              <div className="sect-head">
                <div className="eyebrow">Your plans</div>
                <div className="sect-meta">
                  {data.plans.length + crewNightCount} upcoming · {calCount} calendar{calCount === 1 ? "" : "s"}
                  {data.unreadMessageCount > 0 && (
                    <> · <span className="new">{data.unreadMessageCount} new</span></>
                  )}
                </div>
              </div>
              <div className="rows">
                {shown.map((it, i) => it.plan ? (
                  <PlanRow
                    key={it.plan.id}
                    plan={it.plan}
                    index={i + 1}
                    last={i === shown.length - 1}
                    onRsvp={onRsvp}
                    onOpen={() => setOpenPlanId(it.plan.id)}
                  />
                ) : (
                  <CrewNightRow key={`crew-${it.crew.crewId}`} crew={it.crew} last={i === shown.length - 1} />
                ))}
              </div>
              {moreCount > 0 && (
                <button className="showmore" onClick={() => setShowAll(true)}>
                  Show {moreCount} more plan{moreCount === 1 ? "" : "s"}
                </button>
              )}
            </section>
          )}

          <YourCrews
            crews={crews}
            actions={crewActions}
            people={data.goOutWith || []}
            onStart={(people, name) => setStartCrew({ people, name })}
          />

          {calsWide && <CalendarsCarousel rows={calsWide} />}

          {qualifierActive && (
            <CommunityQualifierCard
              nearby={nearby}
              createdPlan={qualifierCreated}
              preview={data.prompt?.preview === true}
              resume={qualifierResume}
              onCreatePlan={openCreateForQualifier}
            />
          )}


          {!qualifierActive && !data.person.ownsCalendars && (
            <div className="prompt-box">
              <div className="prompt-body">
                <div className="prompt-h">Hosting an event soon?</div>
                <p className="prompt-p">
                  Make an invitation and collect RSVPs for free. It can live on your own
                  calendar — four fields and a link you can text. No new account needed for
                  you or the guests you invite.
                </p>
              </div>
              <button className="btn primary" onClick={openCreate}>Create an event</button>
            </div>
          )}

          {data.person.ownsCalendars && !qualifierActive && (
            <div className="prompt-box tight">
              <div className="prompt-body">
                <div className="prompt-h sm">Manage your calendars</div>
                <p className="prompt-p sm">
                  Edit plans, invite hosts, and see who&rsquo;s coming across everything you organize.
                </p>
              </div>
              <Link className="btn ghost" href="/dashboard">Manage</Link>
            </div>
          )}

          {!hasRail && <TextsCard inCrew={crews.length > 0} person={data.person} onChanged={onRefresh} />}
          {!hasRail && data.clubNeighbor?.member && (
            <div className="mt-4 px-1">
              <ClubNeighborMemberLine paid={data.clubNeighbor.paid} cancelAtPeriodEnd={data.clubNeighbor.cancelAtPeriodEnd} />
            </div>
          )}

          {planPhotos.length > 0 && <PhotosCarousel rows={planPhotos} />}
        </div>

        {hasRail && (
          <aside className="colR">
            {recaps.length > 0 && (
              <RecapRail rows={recaps} onOpen={(r) => setPopupRecap(r)} />
            )}
            {points && <PointsRail points={points} />}
            {mapPins.length > 0 && (
              <section className="rail railmap">
                <div className="eyebrow">Your week, mapped</div>
                <PlansRailMap pins={mapPins} onOpen={(id) => setOpenPlanId(id)} />
              </section>
            )}
            <InterestGroupsRail />
            {rail && rail.tier1.length > 0 && (
              <NeedsHostRail plans={rail.tier1} />
            )}
            {places.length > 0 && (
              <PlacesRail probes={places} onAnswered={(id) => setPopupAnsweredId(id)} />
            )}
            {rail && rail.tier2.length > 0 && !calsWide && <CalendarsRail rows={rail.tier2} />}
            <TextsCard inCrew={crews.length > 0} person={data.person} onChanged={onRefresh} />
            {data.clubNeighbor?.member && (
              <div className="mt-4 px-1">
                <ClubNeighborMemberLine paid={data.clubNeighbor.paid} cancelAtPeriodEnd={data.clubNeighbor.cancelAtPeriodEnd} />
              </div>
            )}
          </aside>
        )}
      </main>

      {openPlan && (
        <PlanModal plan={openPlan} onClose={() => setOpenPlanId(null)} onRsvp={onRsvp} />
      )}


      {startCrew && (
        <StartCrewModal
          people={startCrew.people}
          suggestedName={startCrew.name}
          source="me"
          onClose={() => { setStartCrew(null); void onRefresh(); }}
          onOpenCrew={(id) => { window.location.href = `/crew/${id}`; }}
        />
      )}

      {fmIntro && (
        <FriendModeIntro
          source="me"
          onClose={() => setFmIntro(false)}
          startLabel="Set up Friend Mode"
          onStart={() => {
            setFmIntro(false);
            if (data.person.ownsCalendars) setFmPick(true);
            else setFmSetup({ calendarId: null, name: newCrewName() });
          }}
        />
      )}
      {fmPick && (
        <FriendModeCalendarPicker
          onClose={() => setFmPick(false)}
          onPick={(c) => { setFmPick(false); setFmSetup({ calendarId: c.id, name: c.name }); }}
        />
      )}
      {fmSetup && (
        <FriendModeSetup
          calendarId={fmSetup.calendarId}
          calendarName={fmSetup.name}
          source={fmSource}
          onDone={(finished) => { if (finished) { setFmSetup(null); void onRefresh(); } }}
          onCancel={() => setFmSetup(null)}
        />
      )}

      {wrapped && wrappedOpen && (
        <LeafWrapped data={wrapped} source={wrappedOpen} onClose={closeWrapped} onPlan={openCreate} />
      )}

      {popupRecap && (
        <RecapPopup
          notificationId={popupRecap.notificationId}
          planTitle={popupRecap.planTitle}
          calendarName={popupRecap.calendarName}
          image={popupRecap.image}
          endedAt={popupRecap.endedAt}
          onClose={closeRecap}
          onAnswered={(id, outcome) => {
            recapOutcome.current = outcome || null;
            setAnsweredRecapIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
          }}
        />
      )}

      {pillsPopup && data.person.interestPills && (
        <InterestPillsPrompt
          calendarName={pillsPopup.name}
          pills={data.person.interestPills.pills}
          initial={[]}
          onDone={async (keys) => {
            await Parse.Cloud.run("setFollowInterestPills", { calendarId: pillsPopup.calendarId, pills: keys });
            track("interest_pills_saved", { source: "me_popup", count: keys.length, pills: keys }, pillsPopup.calendarId);
            setPillsPopup(null);
            onRefresh().catch(() => {});
          }}
          onSkip={() => setPillsPopup(null)}
        />
      )}

      <ClubNeighborReturn />

      {dealsPopup && data.dealsOffer && (
        <DealsOfferPopup offer={data.dealsOffer} source="me" onClose={() => setDealsPopup(false)} />
      )}

      {goAgainPopup && !popupRecap && (
        <GoAgainPopup card={goAgainPopup} onClose={() => setGoAgainPlanId(null)} onChanged={onRefresh} />
      )}

      {createOpen && (
        <NewPlanModal
          options={postToOptions}
          firstName={firstName}
          restore={restore}
          onClose={() => { setCreateOpen(false); setRestore(null); }}
          onCreated={(plan) => {
            setJustCreated(plan);
            // The qualifier owns the success surface on its path — leaving the
            // composer's own confirmation up would stack two of them.
            if (qualifierActive) { setCreateOpen(false); setRestore(null); }
            // The new plan belongs in the spine — pull the live payload again.
            onRefresh().catch(() => {});
          }}
        />
      )}
    </>
  );
}

// ---- Hero (next up) --------------------------------------------------------
function Hero({
  plan, onRsvp, onOpen,
}: {
  plan: Plan;
  onRsvp: OnRsvp;
  onOpen: () => void;
}) {
  const context = [plan.calendarName, plan.venueName].filter(Boolean).join(" · ");
  const spotsLeft = plan.capacity != null ? Math.max(0, plan.capacity - plan.attendeeCount) : null;
  const wx = plan.weather;
  const statusLine = [
    plan.attendeeCount > 0 ? `${plan.attendeeCount} going` : null,
    plan.capacity != null
      ? planIsFull(plan) ? "Full — waitlist open" : `${spotsLeft} spot${spotsLeft === 1 ? "" : "s"} left`
      : null,
    // Forecast for the day of the plan — the one thing that changes whether
    // you actually go, so it sits with the rest of the decision.
    wx && (wx.temp || wx.text) ? [wx.temp && `${wx.temp}°`, wx.text].filter(Boolean).join(" ") : null,
  ].filter(Boolean).join(" · ");

  // The person at the door. A roster host is a stranger to most attendees,
  // so the hero names them, and plays their hello when they recorded one.
  // The 92px tile is too small to lay a player over, so the hello opens as
  // its own band between the text and the actions. Not for the host
  // themself: their pill already says "You're hosting".
  const host = !plan.viewerIsHost && plan.rosterHost?.name ? plan.rosterHost : null;
  const intro = host?.introVideo?.url
    ? { url: host.introVideo.url, poster: host.introVideo.posterUrl, durationSec: host.introVideo.durationSec ?? null, aspectRatio: host.introVideo.aspectRatio ?? null }
    : null;
  const [introOpen, setIntroOpen] = useState(false);
  const closeIntro = useCallback(() => setIntroOpen(false), []);

  return (
    <section className="hero">
      <div className="hero-top">
        <PlanTile plan={plan} index={0} variant="hero" onOpen={onOpen} />
        <div className="hero-text">
          <div className="eyebrow">{heroWhen(plan)}</div>
          <h2 className="hero-title">
            <button className="plan-link" onClick={onOpen}>{plan.title}</button>
          </h2>
          {context && <div className="hero-ctx">{context}</div>}
          {statusLine && <div className="hero-status">{statusLine}</div>}
          <div className="pts-line">
            <CheckInPill
              planId={plan.id}
              date={plan.date}
              points={plan.checkInPoints}
              checkedIn={plan.checkedIn}
              going={plan.rsvpState === "going"}
              hosting={viewerHosts(plan)}
            />
          </div>
          {/* The host's own hello: one line to the checklist, where the
              recorder lives, until it is up. */}
          {plan.viewerIsHost && plan.hostNotificationId && (
            <div className="hero-host">
              {plan.hostIntroVideo ? (
                <span>Your 30-second hello is up.</span>
              ) : (
                <a className="meet" href={`/t/${plan.hostNotificationId}`}>
                  <span className="meet-play" aria-hidden />
                  Record a 30-second hello
                </a>
              )}
            </div>
          )}
          {host && (
            <div className="hero-host">
              {(intro?.poster || host.photoUrl) && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={intro?.poster || host.photoUrl || ""} alt="" />
              )}
              <span>Hosted by {host.name}</span>
              {intro && !introOpen && (
                <button type="button" className="meet" onClick={() => setIntroOpen(true)}>
                  <span className="meet-play" aria-hidden />
                  Meet {host.name}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {intro && introOpen && (
        <div className="hero-intro" onClick={closeIntro}>
          <HostIntroPlayer
            video={intro}
            hostName={host!.name}
            hostBio={host!.bio ?? null}
            hostAvatar={host!.photoUrl}
            onClose={closeIntro}
            closeHint="Sound is on."
            planId={plan.id}
            by="roster"
            surface="me"
            calendarId={plan.calendarId}
          />
        </div>
      )}
      <HeroActions plan={plan} onRsvp={onRsvp} />
      {plan.rsvpState === "going" && collectsMoney(plan.p2pAmountCents, plan.p2pSplit) && (
        <div className="hero-pay"><P2pPayCard planId={plan.id} /></div>
      )}
    </section>
  );
}

function EmptyHero({ onCreate }: { onCreate: () => void }) {
  return (
    <section className="hero">
      <div className="hero-top">
        <div className="tile sage t-hero">plans</div>
        <div className="hero-text">
          <div className="eyebrow">Nothing coming up</div>
          <h2 className="hero-title">No plans yet</h2>
          <div className="hero-ctx">
            Nothing on your calendars in the next while. We&rsquo;ll text you the moment there is —
            or start one of your own.
          </div>
        </div>
      </div>
      <div className="hero-actions">
        <button className="btn primary" onClick={onCreate}>Make a plan</button>
      </div>
    </section>
  );
}

// ---- Series host invitation ------------------------------------------------
// One card for every pending invite, paged rather than stacked: each one is the
// same yes/no and N of them down the hero would bury the rest of the page.
// Oldest first, because that's the one closest to going stale.
//
// Answered invites are tracked locally as well as dropped server-side — the
// refresh that follows an answer is a round trip, and the card must not still
// be offering a decision that's already been made while it's in flight.
/**
 * Hosting asks (a series to take on, or one plan) as Needs you rows. Yes
 * goes where the old cards went (setup or the host checklist); No asks once.
 * A series can be moved to another day or time: "Other time" opens its full
 * card under the list.
 */
function useHostingAsks(series: SeriesInvite[], hosts: HostInvite[], onRefresh: () => Promise<void>): { rows: NeedsRow[]; below: ReactNode } {
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [openSeries, setOpenSeries] = useState<string | null>(null);
  const answer = async (key: string, fn: () => Promise<boolean | void>) => {
    setBusy(key);
    try {
      const left = await fn();
      if (left) return;
      setDone((d) => new Set(d).add(key));
      await onRefresh();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setBusy(null); }
  };
  const no = (what: string) => window.confirm(`Say no to hosting ${what}? The organizer will ask someone else.`);
  const rows: NeedsRow[] = [
    ...series.filter((v) => !done.has(`s-${v.seriesId}`)).map((v) => {
      const key = `s-${v.seriesId}`;
      return {
        key, tag: "Host",
        title: `${v.takeover ? "Take over" : "Host"} ${v.title}?`,
        meta: [v.cadence, v.startDateLabel ? `starts ${v.startDateLabel}` : null, v.wallTime ? fmtTime(v.wallTime, null) : null, v.calendarName, `from ${v.inviterName.split(" ")[0]}`].filter(Boolean).join(" · "),
        act: <>
          <button className="row-btn primary" disabled={!!busy} onClick={() => answer(key, async () => {
            const res = (await Parse.Cloud.run("respondToSeriesInvite", { seriesId: v.seriesId, accept: true })) as { needsDetails?: boolean };
            if (res?.needsDetails) { window.location.assign(`/series/${v.seriesId}`); return true; }
          })}>Yes</button>
          <button className="row-btn ghost" disabled={!!busy} onClick={() => setOpenSeries(openSeries === v.seriesId ? null : v.seriesId)}>Other time</button>
          <button className="row-btn ghost" disabled={!!busy} onClick={() => { if (no(v.title)) void answer(key, async () => { await Parse.Cloud.run("respondToSeriesInvite", { seriesId: v.seriesId, accept: false }); }); }}>No</button>
        </>,
      };
    }),
    ...hosts.filter((h) => !done.has(`h-${h.ideaId}`)).map((h) => {
      const key = `h-${h.ideaId}`;
      return {
        key, tag: "Host",
        title: `Host ${h.title}?`,
        meta: [[h.dateLabel, h.timeLabel].filter(Boolean).join(" "), h.calendarName, `from ${h.inviterName.split(" ")[0]}`].filter(Boolean).join(" · "),
        act: <>
          <button className="row-btn primary" disabled={!!busy} onClick={() => answer(key, async () => {
            const res = (await Parse.Cloud.run("respondToIdeaHostInvite", { ideaId: h.ideaId, accept: true, wallClock: h.startWallClock || undefined })) as { eventGroupId?: string | null; hostNotificationId?: string | null };
            if (res?.hostNotificationId) { window.location.assign(`/t/${res.hostNotificationId}?hello=1`); return true; }
            if (res?.eventGroupId) { window.location.assign(`/p/${res.eventGroupId}`); return true; }
          })}>Yes</button>
          <button className="row-btn ghost" disabled={!!busy} onClick={() => { if (no(h.title)) void answer(key, async () => { await Parse.Cloud.run("respondToIdeaHostInvite", { ideaId: h.ideaId, accept: false }); }); }}>No</button>
        </>,
      };
    }),
  ];
  const open = openSeries ? series.find((v) => v.seriesId === openSeries) : null;
  const below = open ? <div style={{ marginTop: 12 }}><SeriesInviteCard invites={[open]} onAnswered={async () => { setOpenSeries(null); await onRefresh(); }} /></div> : null;
  return { rows, below };
}

function SeriesInviteCard({
  invites, onAnswered,
}: {
  invites: SeriesInvite[];
  onAnswered: () => Promise<void>;
}) {
  const [answered, setAnswered] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirmDecline, setConfirmDecline] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  // "Different day or time?" — changes only the FIRST occurrence. The rule is
  // the owner's ask to their community; the host can change it on the series
  // page after saying yes, where the owner is in the loop.
  const [picking, setPicking] = useState(false);
  const [pickDate, setPickDate] = useState("");
  const [pickTime, setPickTime] = useState("");
  const toastTimer = useRef<number | null>(null);
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);

  const queue = invites.filter((i) => i && i.seriesId && !answered.has(i.seriesId));
  const invite = queue[0] || null;
  // Counted off the local tally, not the payload: answering one shrinks the
  // server's list too, and "1 OF 2" must not become "1 OF 1" under the reader.
  const position = answered.size + 1;
  const total = answered.size + queue.length;

  // Only a fresh series with a proposed date has a first date to move. A
  // takeover inherits a live occurrence (that's a Move on the series page) and
  // a needsDetails series has no date yet.
  const canPick = !!invite && !invite.takeover && !invite.needsDetails && !!invite.startWallClock;
  const pickedWallClock = pickDate && pickTime ? `${pickDate}T${pickTime}` : "";
  const pickChanged = picking && !!pickedWallClock
    && pickedWallClock !== (invite?.startWallClock || "").slice(0, 16);
  function openPicker() {
    const wc = invite?.startWallClock || "";
    setPickDate(wc.slice(0, 10));
    setPickTime(wc.slice(11, 16));
    setPicking(true);
  }
  // Label only — the wall clock is in the series zone, and parsing it as
  // local and printing local keeps the digits the host typed.
  function pickedLabel() {
    const d = new Date(pickedWallClock);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  async function respond(accept: boolean) {
    if (busy || !invite) return;
    if (accept && picking && !pickedWallClock) { setError("Pick a date and a time."); return; }
    setBusy(true);
    setError("");
    try {
      const res = (await Parse.Cloud.run("respondToSeriesInvite", {
        seriesId: invite.seriesId, accept,
        wallClock: accept && pickChanged ? pickedWallClock : undefined,
      })) as { needsDetails?: boolean };
      setAnswered((prev) => new Set(prev).add(invite.seriesId));
      setConfirmDecline(false);
      setPicking(false);
      // Saying yes to a series that was invited without its details schedules
      // nothing — hand them straight to setup rather than leaving an accepted,
      // empty series behind on someone else's calendar.
      if (accept && res?.needsDetails) {
        window.location.assign(`/series/${invite.seriesId}`);
        return;
      }
      if (accept) {
        setToast(`You're hosting ${invite.title}`);
        if (toastTimer.current) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(""), 5000);
      }
      // The accepted series arrives in "Your plans" with the hosting badge on
      // the next payload; a decline just takes the card away.
      onAnswered().catch(() => {});
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!invite) {
    return toast ? <div className="sinv-toast" role="status">{toast}</div> : null;
  }

  const meta = [invite.cadence, fmtTime(invite.wallTime, null), invite.calendarName]
    .filter(Boolean).join(" · ");
  const inviterLine = invite.takeover
    ? `${invite.inviterName} asked you to take over hosting${invite.startDateLabel ? ` from ${invite.startDateLabel}` : ""}`
    : `${invite.inviterName} asked you to host${invite.startDateLabel ? `, starting ${invite.startDateLabel}` : " this series"}`;

  return (
    <>
      <section className="sinv" role="region" aria-label="Series host invitation">
        <div className="sinv-head">
          <div className="eyebrow sinv-eyebrow">
            <Repeat className="sinv-icon" aria-hidden />
            You&rsquo;re invited to host a series
          </div>
          {total > 1 && <div className="eyebrow sinv-count">{position} of {total}</div>}
        </div>
        <div className="sinv-body">
          <div className="sinv-text">
            <h2 className="sinv-title">
              <Link href={`/series/${invite.seriesId}`}>{invite.title}</Link>
            </h2>
            {meta && <div className="sinv-meta">{meta}</div>}
            <div className="sinv-from">
              {invite.inviterPhoto ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="sinv-ava" src={invite.inviterPhoto} alt="" />
              ) : (
                <span className="sinv-ava ph">{initial(invite.inviterName)}</span>
              )}
              <span>{inviterLine}</span>
            </div>
            {canPick && !picking && (
              <button type="button" className="linkbtn sinv-alt" onClick={openPicker}>
                Different day or time?
              </button>
            )}
            {picking && (
              <div className="sinv-pick">
                <div className="sinv-pick-row">
                  <input
                    type="date"
                    className="sinv-input"
                    aria-label="First date"
                    value={pickDate}
                    min={(invite.minWallClock || "").slice(0, 10) || undefined}
                    max={(invite.maxWallClock || "").slice(0, 10) || undefined}
                    onChange={(e) => setPickDate(e.target.value)}
                  />
                  <input
                    type="time"
                    className="sinv-input"
                    aria-label="Time"
                    value={pickTime}
                    onChange={(e) => setPickTime(e.target.value)}
                  />
                  <button type="button" className="linkbtn" onClick={() => setPicking(false)}>
                    Never mind
                  </button>
                </div>
                <div className="sinv-hint">
                  Just the first one — the repeat schedule can be changed after you accept.
                </div>
              </div>
            )}
            {error && <div className="sinv-err">{error}</div>}
          </div>
          {/* Declining confirms in place: the Decline button becomes the
              question and a Yes appears beside it. Tapping "Decline?" again
              backs out, so there's no way to be trapped in the confirm. */}
          <div className="sinv-act">
            {confirmDecline ? (
              <>
                <button
                  type="button"
                  className="sinv-btn ghost asking"
                  disabled={busy}
                  aria-label={`Keep the invitation to host ${invite.title}`}
                  onClick={() => setConfirmDecline(false)}
                >
                  Decline?
                </button>
                <button
                  type="button"
                  className="sinv-btn primary"
                  disabled={busy}
                  aria-label={`Yes, decline hosting ${invite.title}`}
                  onClick={() => respond(false)}
                >
                  Yes
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="sinv-btn primary"
                  disabled={busy}
                  aria-label={pickChanged
                    ? `Accept hosting ${invite.title}, first one ${pickedLabel()}`
                    : `Accept hosting ${invite.title}`}
                  onClick={() => respond(true)}
                >
                  {pickChanged ? `Accept for ${pickedLabel()}` : "Accept"}
                </button>
                <button
                  type="button"
                  className="sinv-btn ghost"
                  disabled={busy}
                  aria-label={`Decline hosting ${invite.title}`}
                  onClick={() => setConfirmDecline(true)}
                >
                  Decline
                </button>
              </>
            )}
          </div>
        </div>
      </section>
      {toast && <div className="sinv-toast" role="status">{toast}</div>}
    </>
  );
}

// ---- Hero action bar -------------------------------------------------------
function HeroActions({ plan, onRsvp }: { plan: Plan; onRsvp: OnRsvp }) {
  const [busy, setBusy] = useState(false);
  const going = plan.rsvpState === "going";
  const pending = plan.rsvpState === "pending";
  const waitlisted = plan.rsvpState === "waitlisted";
  const hosting = viewerHosts(plan);
  const full = planIsFull(plan) && !going && !pending && !waitlisted;
  const dir = directionsUrl(plan);
  const unread = unreadCount(plan);

  async function set(next: RsvpState) {
    if (busy || plan.rsvpState === next) return;
    const prev = plan.rsvpState;
    setBusy(true);
    // Full plans land on "waitlisted" and requireApproval plans on "pending",
    // not "going" — reconcile with whatever the server actually returns.
    const target: RsvpState = next !== "going" ? next
      : full ? "waitlisted"
      : plan.requireApproval ? "pending"
      : "going";
    onRsvp(plan.id, target);
    try {
      const res = await Parse.Cloud.run("setMyRsvp", { eventGroupId: plan.id, rsvpState: next, viaCalendarId: plan.promotedFrom?.viaCalendarId || undefined, inviteCode: inviteCodeFor(plan.id) });
      const mine = cancelledTicket(res);
      if (mine || (res?.rsvpState && res.rsvpState !== target)) onRsvp(plan.id, (res?.rsvpState as RsvpState) || target, mine);
    } catch {
      onRsvp(plan.id, prev);
    } finally {
      setBusy(false);
    }
  }

  // Open waitlist offer: the seat is claimed, not granted. A late tap gets
  // "taken" and stays on the list rather than an error.
  const [claimNote, setClaimNote] = useState<string | null>(null);
  const canClaim = waitlisted && plan.waitlistOffered === true && !planIsFull(plan);
  async function claim() {
    if (busy) return;
    setBusy(true);
    setClaimNote(null);
    try {
      const res = (await Parse.Cloud.run("claimWaitlistSpot", { eventGroupId: plan.id })) as
        { claimed?: boolean; rsvpState?: RsvpState; reason?: string } | null;
      if (res?.claimed && res.rsvpState) onRsvp(plan.id, res.rsvpState);
      else setClaimNote(res?.reason === "taken"
        ? "That spot was just taken — you're still on the waitlist."
        : "No open spot right now — you're still on the waitlist.");
    } catch (e) {
      setClaimNote(e instanceof Error ? e.message : "Couldn't claim the spot. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // "Are you still coming?" — the reminder texts link here. Only the tap counts.
  async function reconfirm() {
    if (busy) return;
    setBusy(true);
    try {
      await Parse.Cloud.run("confirmMyRsvp", { eventGroupId: plan.id });
      onRsvp(plan.id, "going");
    } catch {
      // Leave the button up; the next tap retries.
    } finally {
      setBusy(false);
    }
  }

  const primaryLabel = hosting ? "You're hosting"
    : going ? "Going ✓"
    : pending ? "Requested ✓"
    : waitlisted ? "On the waitlist ✓"
    : full ? "Join waitlist"
    : plan.requireApproval ? "Request to attend"
    : "Count me in";

  return (
    <div className="hero-actions">
      {needsTicket(plan) ? (
        <TicketLink plan={plan} className="btn primary" />
      ) : (
        <button
          className="btn primary"
          disabled={busy || hosting || pending || waitlisted}
          aria-pressed={going || pending || waitlisted}
          onClick={() => set("going")}
        >
          {primaryLabel}
        </button>
      )}
      {buysElsewhere(plan) && <BuyTicketsLink plan={plan} className="btn primary" />}
      {going && !hosting && plan.reconfirmNeeded === true && (
        <button className="btn primary" disabled={busy} onClick={reconfirm}>
          I&apos;m still coming
        </button>
      )}
      {dir && (
        <a className="btn ghost" href={dir} target="_blank" rel="noopener noreferrer">Getting there</a>
      )}
      {canChat(plan) && (
        <Link className="btn ghost chat" href={`/chat/${plan.id}?from=me`} aria-label="Plan chat">
          <ChatIcon />
          <span className="chat-label">{chatVerb(plan)}{unread > 0 ? ` · ${unread}` : ""}</span>
        </Link>
      )}
      {canClaim && (
        <button className="btn primary" disabled={busy} onClick={claim}>
          Claim my spot
        </button>
      )}
      {claimNote && <span className="claim-note" role="status">{claimNote}</span>}
      {!hosting && plan.rsvpState !== "not_going" && (
        <LeaveButton plan={plan} className="btn text" busy={busy} onLeave={() => set("not_going")}>
          {pending ? "Withdraw request" : waitlisted ? "Leave waitlist" : "Can't make it"}
        </LeaveButton>
      )}
      <TicketCancelledNote plan={plan} />
    </div>
  );
}

/** "Get a ticket · $20": the going button on a night that sells tickets. A
 *  Club Neighbor member whose ticket is free sees only the booking fee. */
function TicketLink({ plan, className }: { plan: Plan; className: string }) {
  const memberFee = plan.ticket?.memberFeeCents;
  return (
    <Link className={className} href={`/p/${plan.id}`}>
      {memberFee != null
        ? (memberFee > 0 ? `Get my spot · ${ticketMoney(memberFee)} booking fee` : "Get my spot · Free")
        : <>Get a ticket{plan.ticket?.priceCents ? ` · ${ticketMoney(plan.ticket.priceCents)}` : ""}</>}
    </Link>
  );
}

/**
 * "Can't make it". Giving up a ticket asks first, in place, and says what
 * comes back; anything else leaves on the first tap.
 */
function LeaveButton({
  plan, className, busy, pressed, onLeave, children,
}: {
  plan: Plan;
  className: string;
  busy: boolean;
  pressed?: boolean;
  onLeave: () => void;
  children: React.ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const ask = ticketCancelAsk(plan);
  // The question adds a line and a row of buttons: in the plan sheet, which
  // scrolls, that can push its own answers under the fold.
  const answersRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (asking) answersRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [asking]);
  if (asking && ask) {
    return (
      <>
        <span className="claim-note" role="alert">{ask}</span>
        <button className="btn ghost" disabled={busy} onClick={() => setAsking(false)}>
          Keep my ticket
        </button>
        <button ref={answersRef} className="btn primary" disabled={busy} onClick={() => { setAsking(false); onLeave(); }}>
          Cancel ticket
        </button>
      </>
    );
  }
  return (
    <button className={className} aria-pressed={pressed} disabled={busy} onClick={() => (ask ? setAsking(true) : onLeave())}>
      {children}
    </button>
  );
}

/** After leaving a ticketed night: that it went through, and the refund. */
function TicketCancelledNote({ plan }: { plan: Plan }) {
  const line = ticketCancelledLine(plan);
  return line ? <span className="claim-note ticket-note" role="status">{line}</span> : null;
}

// ---- "Your plans" row ------------------------------------------------------
/** One line of Your plans: a plan, or a crew's set night. */
type SpineItem = { plan: Plan; crew?: undefined } | { crew: CrewRow; plan?: undefined };

/** When a live crew's next night starts (ms), if one is set and still ahead. */
function crewNightAt(c: CrewRow): number | null {
  if (c.status === "off" || c.status === "invited") return null;
  if (c.next?.phase !== "set" || !c.next.at) return null;
  const ms = new Date(c.next.at).getTime();
  return Number.isNaN(ms) || ms <= Date.now() ? null : ms;
}

/**
 * A crew's set night in Your plans. The answer (in or out) and the booking
 * belong to the crew, so the row opens the crew instead of taking an RSVP.
 */
function CrewNightRow({ crew: c, last }: { crew: CrewRow; last: boolean }) {
  const n = c.next;
  if (n?.phase !== "set" || !n.at) return null;
  const href = `/${c.party ? "birthday" : "crew"}/${c.crewId}`;
  const photo = n.photo || c.image || c.iconUrl || null;
  const meta = [weekday(n.at), fmtTime(null, n.at), n.going > 0 ? `${n.going} going` : null].filter(Boolean).join(" · ");
  return (
    <article className={`row plan-row ${last ? "last" : ""}`}>
      <div className="row-date">
        <div className="d">{dayNum(n.at)}</div>
        <div className="m">{monthAbbr(n.at)}</div>
      </div>
      <Link href={href} className="tile-link t-row" aria-label={`Open ${c.name}`}>
        {photo ? (
          <div className="tile photo t-row">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="" />
          </div>
        ) : (
          <div className="tile t-row">{initial(c.name)}</div>
        )}
      </Link>
      <div className="row-text">
        <div className="row-cal">
          {c.name}
          <span className="hostmark"><span className="hostdot" />{c.party ? "Party" : "Crew plan"}</span>
        </div>
        <h3 className="row-title">
          <Link className="plan-link" href={href}>{n.venue || c.name}</Link>
        </h3>
        <div className="row-meta">{meta}</div>
      </div>
      <div className="row-act">
        <Link className="row-btn ghost" href={href}>{n.myRsvp ? "Open" : "Answer"}</Link>
      </div>
    </article>
  );
}

/** "Maya & Dev", or "Maya, Dev & Ana": a crew named after its people. */
function crewNameFor(people: CrewPerson[]): string {
  const firsts = people.map((p) => p.name.trim().split(/\s+/)[0]).filter(Boolean);
  if (firsts.length < 2) return "";
  return `${firsts.slice(0, -1).join(", ")} & ${firsts[firsts.length - 1]}`;
}

/**
 * Your crews, in the same rows as Your plans: each crew's status, Vote when
 * a poll waits on you, else Open. With no crew it stays as a way in: the
 * people you keep going to plans with, or a plain Start a crew row.
 */
function YourCrews({ crews, actions, people, onStart }: {
  crews: CrewRow[];
  actions: CrewAction[];
  people: CrewPerson[];
  onStart: (people: CrewPerson[], name: string) => void;
}) {
  const [all, setAll] = useState(false);
  const votes = new Set(actions.filter((a) => a.kind === "poll").map((a) => a.crewId));
  // Soonest night first, then a vote waiting on you, then the rest as they
  // came: only three show before the expander, and a crew meeting tomorrow
  // must not be one of the hidden ones.
  const setAt = (c: CrewRow) => {
    const ms = c.next?.phase === "set" && c.next.at ? new Date(c.next.at).getTime() : NaN;
    return Number.isNaN(ms) ? null : ms;
  };
  const rank = (c: CrewRow) => (setAt(c) != null ? 0 : votes.has(c.crewId) ? 1 : 2);
  const live = crews
    .filter((c) => c.status !== "off" && c.status !== "invited")
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c) - rank(b.c) || (setAt(a.c) ?? 0) - (setAt(b.c) ?? 0) || a.i - b.i)
    .map(({ c }) => c);
  const offCount = crews.filter((c) => c.status === "off").length;
  // An invite waiting is answered in the crew card above, not here.
  if (crews.length > 0 && live.length === 0 && offCount === 0) return null;
  const shown = all ? live : live.slice(0, 3);
  const firsts = people.map((p) => p.name.trim().split(/\s+/)[0]);
  const peopleLine = people.length === 1
    ? `You've been to a few plans with ${firsts[0]}`
    : `You keep ending up at plans with ${firsts.slice(0, -1).join(", ")} and ${firsts[firsts.length - 1]}`;

  return (
    <section className="sect">
      <div className="sect-head">
        <div className="eyebrow">Your crews</div>
        {live.length > 0 && (
          <div className="sect-meta">{live.length} crew{live.length === 1 ? "" : "s"}{offCount > 0 ? ` · ${offCount} off` : ""}</div>
        )}
      </div>
      <div className="rows">
        {live.length === 0 ? (
          <article className="row crew-row last">
            <div className="crew-ico" aria-hidden>
              {people.length > 0 ? (
                people.slice(0, 2).map((p) => <span key={p.userId} className="crew-face">{initial(p.name)}</span>)
              ) : (
                <span className="crew-face">+</span>
              )}
            </div>
            <div className="row-text">
              <h3 className="row-title">{people.length > 0 ? `${peopleLine}. Make it a crew?` : "Start a crew"}</h3>
              <div className="row-meta">
                {people.length > 0
                  ? "Leaf finds a time that works for all of you and plans it."
                  : "Pick a few friends and how often. Leaf finds a time that works and plans it."}
              </div>
            </div>
            <div className="row-act">
              <button className="row-btn primary" onClick={() => onStart(people, crewNameFor(people))}>
                {people.length > 0 ? "Start a crew" : "Start one"}
              </button>
            </div>
          </article>
        ) : null}
      </div>
      {live.length > 0 && (
        <div className="rows">
          {shown.map((c, i) => <CrewHomeRow key={c.crewId} crew={c} voteDue={votes.has(c.crewId)} last={i === shown.length - 1} />)}
        </div>
      )}
      {live.length > 0 && (
        <div className="crew-more">
          {live.length > 3 && (
            <button className="showmore" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${live.length - 3} more crew${live.length - 3 === 1 ? "" : "s"}`}</button>
          )}
          <button className="showmore crew-start" onClick={() => onStart([], "")}>+ Start a crew</button>
        </div>
      )}
    </section>
  );
}

const shortDay = (iso: string | null) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : null;
};
const clock = (iso: string | null) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(" ", "").toLowerCase() : null;
};
/** Days until a "MM-DD" birthday (0 = today). */
function daysToBirthday(mmdd: string | null): number | null {
  if (!mmdd) return null;
  const [m, d] = mmdd.split("-").map(Number);
  if (!m || !d) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let at = new Date(now.getFullYear(), m - 1, d);
  if (at < today) at = new Date(now.getFullYear() + 1, m - 1, d);
  return Math.round((at.getTime() - today.getTime()) / 86400000);
}

/**
 * One crew on Home, one line: its icon (the cake for a party), name, and
 * what's next (the date and place, the vote, or the birthday countdown).
 * The answers it needs live in Needs you, so the row just opens it.
 */
function CrewHomeRow({ crew: c, voteDue, last }: { crew: CrewRow; voteDue: boolean; last: boolean }) {
  const href = `/${c.party ? "birthday" : "crew"}/${c.crewId}`;
  const n = c.next || { phase: "idle" as const };
  const icon = c.party ? "/birthday-cake.jpg" : c.image || c.iconUrl || null;
  const bdayIn = c.party ? daysToBirthday(c.party.birthday) : null;
  let line = c.statusLine || "Nothing planned yet";
  let tone = c.status === "paused" ? "" : "crew-on";
  if (n.phase === "set") line = [shortDay(n.at), clock(n.at), n.venue, n.going ? `${n.going} going` : null].filter(Boolean).join(" · ");
  else if (n.phase === "voting") { line = `Voting · ${n.answered} of ${n.total} answered`; if (voteDue) tone = "crew-due"; }
  else if (n.phase === "over") line = `Last: ${[n.venue, shortDay(n.at)].filter(Boolean).join(" · ")}`;
  else if (n.phase === "picking") line = n.waiting ? "Waiting on people to join" : "Leaf is picking a place";
  const bday = bdayIn == null ? null : bdayIn === 0 ? "Birthday today" : `Birthday in ${bdayIn} day${bdayIn === 1 ? "" : "s"}`;
  const faces = c.memberFaces || [];
  return (
    <Link href={href} className={`row crew-row crew-link ${last ? "last" : ""}`}>
      <div className={`crew-ico ${c.party ? "crew-ico-party" : ""}`} aria-hidden>
        {icon
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={icon} alt="" />
          : <span className="crew-face">{initial(c.name)}</span>}
      </div>
      <div className="row-text">
        <h3 className="row-title">{c.name}</h3>
        <div className={`row-meta ${tone}`}>{bday ? <><span className="crew-bday">{bday}</span> · </> : null}{line}</div>
      </div>
      <div className="row-act crew-faces" aria-hidden>
        {faces.slice(0, 3).map((f, i) => f.avatar
          // eslint-disable-next-line @next/next/no-img-element
          ? <img key={i} src={f.avatar} alt="" />
          : <span key={i}>{f.initials || "·"}</span>)}
        {(c.memberCount ?? 0) > 4 && <span className="crew-faces-more">+{(c.memberCount ?? 0) - 4}</span>}
      </div>
    </Link>
  );
}

function PlanRow({
  plan, index, last, onRsvp, onOpen,
}: {
  plan: Plan;
  index: number;
  last: boolean;
  onRsvp: OnRsvp;
  onOpen: () => void;
}) {
  const hosting = viewerHosts(plan);
  const meta = [
    weekday(plan.date),
    timeLabel(plan),
    plan.venueName || plan.venueAddress,
    // Its own segment, never a fallback behind the venue — a plan almost always
    // has a venue, so an `||` chain here silently hid every attendee count.
    plan.attendeeCount > 0 ? `${plan.attendeeCount} going` : null,
  ].filter(Boolean).join(" · ");
  // A virtual host fronts the hosting, so the real owner counts as "not
  // hosting" here too and still gets the RSVP CTA.
  // A plan waiting on a host takes RSVPs like any other (a night that went
  // ahead from an interest group is booked by Leaf or a member, not hosted
  // by whoever opens /me).
  const canAttend = !hosting
    && plan.rsvpState !== "going" && plan.rsvpState !== "pending" && plan.rsvpState !== "waitlisted"
    && plan.hostState !== "leaf_hosted";
  const unread = unreadCount(plan);

  return (
    <article className={`row plan-row ${last ? "last" : ""}`}>
      <div className="row-date">
        <div className="d">{dayNum(plan.date)}</div>
        <div className="m">{monthAbbr(plan.date)}</div>
      </div>
      <PlanTile plan={plan} index={index} variant="row" onOpen={onOpen} />
      <div className="row-text">
        {/* Attribution lives in the eyebrow (cross-promo spec 2A): the plan's
            home calendar, "+" the calendar that shared it into this feed, then
            "+ N more" naming the rest on hover, then the hosting badge. */}
        <div className="row-cal">
          {plan.calendarName}
          {plan.promotedFrom?.viaCalendarName ? ` + ${plan.promotedFrom.viaCalendarName}` : ""}
          {(plan.promotedFrom?.alsoVia?.length ?? 0) > 0 && (
            <>
              {" + "}
              <span
                className="row-more"
                title={(plan.promotedFrom?.alsoVia || []).map((v) => v.name).filter(Boolean).join(", ")}
              >
                {plan.promotedFrom!.alsoVia!.length} more
              </span>
            </>
          )}
          {/* A discovery cue, so only while the plan is still a question: once
              the viewer has answered (or is hosting) it would read as a
              verdict on whether they belong. */}
          {plan.rsvpState === "no_response" && !hosting && <CohortMark tag={plan.audienceTag} />}
          {hosting && (
            <span className="hostmark"><span className="hostdot" />You&rsquo;re hosting</span>
          )}
        </div>
        <h3 className="row-title">
          <button className="plan-link" onClick={onOpen}>{plan.title}</button>
        </h3>
        <div className="row-meta">{meta}</div>
        <div className="pts-line">
          <CheckInPill
            planId={plan.id}
            date={plan.date}
            points={plan.checkInPoints}
            checkedIn={plan.checkedIn}
            going={plan.rsvpState === "going"}
            hosting={viewerHosts(plan)}
          />
        </div>
      </div>
      <div className="row-act">
        {canAttend ? (
          <AttendCta plan={plan} onRsvp={onRsvp} />
        ) : canChat(plan) ? (
          <Link className="row-btn ghost" href={`/chat/${plan.id}?from=me`}>
            <ChatIcon />
            <span>{chatVerb(plan)}{unread > 0 ? ` · ${unread}` : ""}</span>
          </Link>
        ) : (
          (() => {
            const s = statusFor(plan);
            return s ? <span className={`status ${s.cls}`}>{s.text}</span> : null;
          })()
        )}
      </div>
    </article>
  );
}

// One tap RSVPs going (optimistic); requireApproval plans queue a request
// ("pending") and full plans join the waitlist ("waitlisted"). Full controls
// live in the plan modal.
function AttendCta({ plan, onRsvp }: { plan: Plan; onRsvp: OnRsvp }) {
  const [busy, setBusy] = useState(false);
  const full = planIsFull(plan);
  async function go() {
    if (busy) return;
    setBusy(true);
    const prev = plan.rsvpState;
    // Optimistically land on the state the server will return; reconcile if
    // it disagrees (e.g. a stale card missing the approval flag).
    const target: RsvpState = full ? "waitlisted" : plan.requireApproval ? "pending" : "going";
    onRsvp(plan.id, target);
    try {
      const res = await Parse.Cloud.run("setMyRsvp", { eventGroupId: plan.id, rsvpState: "going", viaCalendarId: plan.promotedFrom?.viaCalendarId || undefined, inviteCode: inviteCodeFor(plan.id) });
      if (res?.rsvpState && res.rsvpState !== target) onRsvp(plan.id, res.rsvpState as RsvpState);
    } catch {
      onRsvp(plan.id, prev);
    } finally {
      setBusy(false);
    }
  }
  if (needsTicket(plan)) return <TicketLink plan={plan} className="row-btn primary" />;
  return (
    <button className="row-btn primary" disabled={busy} onClick={go}>
      {busy ? "…" : full ? "Join waitlist" : plan.requireApproval ? "Request to Join" : "Count me in"}
    </button>
  );
}

// ---- Rail: plans that need a host -----------------------------------------
function monthDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
function decayText(p: HostPlan): string {
  const wd = weekday(p.hostDeadline);
  if (p.decayLevel === "soon") {
    if (p.daysToDeadline <= 0) return "Loses its slot today";
    return `Loses its slot ${wd}`;
  }
  return `Needs a host by ${wd}`;
}

// Same cookie/localStorage pattern org/[shareId] uses for expressInterestOnPlanIdea
// (same cookie key, so a browser's interest is deduped server-side across both
// surfaces) — kept as a light local copy rather than a shared import to avoid
// touching that page's code for this one card.
const INTEREST_COOKIE_KEY = "leaf_interest_cookie";
const PLAN_IDEA_INTEREST_LOCAL_KEY = "leaf_plan_idea_interests";

function getOrCreateInterestCookie(): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(new RegExp(`${INTEREST_COOKIE_KEY}=([^;]+)`));
  if (match) return match[1];
  const random = Array.from(crypto.getRandomValues(new Uint8Array(8)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  document.cookie = `${INTEREST_COOKIE_KEY}=${random}; path=/; max-age=${365 * 24 * 3600}; samesite=lax`;
  return random;
}
function isPlanIdeaLocallyInterested(ideaId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem(PLAN_IDEA_INTEREST_LOCAL_KEY);
    if (!raw) return false;
    const set: Record<string, boolean> = JSON.parse(raw);
    return !!set[ideaId];
  } catch {
    return false;
  }
}
function setPlanIdeaLocalInterest(ideaId: string, on: boolean) {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(PLAN_IDEA_INTEREST_LOCAL_KEY);
    const set: Record<string, boolean> = raw ? JSON.parse(raw) : {};
    if (on) set[ideaId] = true;
    else delete set[ideaId];
    localStorage.setItem(PLAN_IDEA_INTEREST_LOCAL_KEY, JSON.stringify(set));
  } catch {
    /* quota / storage disabled */
  }
}

// Interest groups (leaflets-server cloud/interest-group.js): an interest tap
// from a signed-in viewer joins the suggestion's next night as a viewer of its
// group chat. The express* calls are idempotent, so this is also how a card
// already marked interested finds its chat. Returns a line to show when the
// group isn't open, or null after sending them to the chat.
async function joinInterestGroup(p: HostPlan): Promise<string | null> {
  const cookie = getOrCreateInterestCookie();
  const result = (await Parse.Cloud.run(
    p.kind === "aiEvent" ? "expressInterestOnAIEvent" : "expressInterestOnPlanIdea",
    p.kind === "aiEvent"
      ? { groupShareId: p.calendarShareId, eventIndex: p.aiEventIndex, cookie }
      : { ideaId: p.ideaId, cookie },
  )) as { occurrence?: { state: string; eventGroupId?: string } | null };
  setPlanIdeaLocalInterest(p.ideaId, true);
  const occ = result?.occurrence;
  if (occ?.state === "gathering" && occ.eventGroupId) {
    window.location.assign(`/chat/${occ.eventGroupId}?from=me`);
    return null;
  }
  if (occ?.state === "later") return "Joining closes a day before the night.";
  if (occ?.state === "closed") return "Saved. That night is off.";
  return "Saved. The group for this one isn’t open right now.";
}

type MyInterestGroup = {
  eventGroupId: string;
  title: string;
  calendarName: string;
  image: string | null;
  viewer: boolean;
  nightLabel: string | null;
  deadlineLabel: string | null;
  state: "gathering" | "on";
  confirmed: number;
  minConfirmed: number;
};

// The nights this person is in a group for, viewer or going, until they start.
// A gathering one isn't a plan yet; it reaches the calendar once enough are in.
function InterestGroupsRail() {
  const [groups, setGroups] = useState<MyInterestGroup[]>([]);
  useEffect(() => {
    Parse.Cloud.run("getMyInterestGroups", {})
      .then((r: { groups?: MyInterestGroup[] }) => setGroups(r?.groups || []))
      .catch(() => undefined);
  }, []);
  if (groups.length === 0) return null;
  return (
    <section className="rail">
      <div className="eyebrow">Your groups</div>
      <div className="hostcards">
        {groups.map((g) => (
          <div className="hostcard" key={g.eventGroupId}>
            {g.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="hostthumb" src={g.image} alt="" />
            ) : (
              <div className="hostthumb ph" />
            )}
            <div className="hostbody">
              <div className="row-cal">{g.calendarName}</div>
              <h3 className="hostcard-title">{g.title}</h3>
              <div className="hostcard-when">{g.nightLabel}</div>
              <div className="hostcard-meta">
                <span className={`interest ${g.viewer ? "" : "on"}`}>
                  {g.viewer ? "Say if you’re going" : "You’re going"} · {g.confirmed} of {g.minConfirmed}
                </span>
                {g.state === "on"
                  ? <span className="urgent">It&rsquo;s on</span>
                  : g.deadlineLabel && <span className="urgent">RSVP by {g.deadlineLabel}</span>}
              </div>
            </div>
            <div className="hostact">
              <Link className="hostbtn" href={`/chat/${g.eventGroupId}?from=me`}>Chat</Link>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function NeedsHostRail({ plans }: { plans: HostPlan[] }) {
  // Local copy so a hosted card can leave the rail immediately on success.
  const [list, setList] = useState<HostPlan[]>(plans);
  useEffect(() => { setList(plans); }, [plans]);
  const [interested, setInterested] = useState<Set<string>>(new Set());
  const [pendingInterest, setPendingInterest] = useState<Set<string>>(new Set());
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [joining, setJoining] = useState<string | null>(null);
  const [railNote, setRailNote] = useState<string | null>(null);

  async function join(p: HostPlan) {
    if (joining) return;
    setJoining(p.ideaId);
    setRailNote(null);
    try {
      const note = await joinInterestGroup(p);
      setInterested((s) => new Set(s).add(p.ideaId));
      if (note) setRailNote(note);
    } catch {
      setRailNote("Couldn’t join the group — try again.");
    } finally {
      setJoining(null);
    }
  }

  // Hydrate "already interested" from localStorage (same key expressInterestOnPlanIdea's
  // org/[shareId] caller uses), so the heart renders filled across reloads.
  useEffect(() => {
    const seen = new Set<string>();
    for (const p of plans) if (isPlanIdeaLocallyInterested(p.ideaId)) seen.add(p.ideaId);
    if (seen.size > 0) setInterested(seen);
  }, [plans]);

  async function toggleInterest(p: HostPlan) {
    if (pendingInterest.has(p.ideaId)) return;
    const wasOn = interested.has(p.ideaId);
    const prior = counts[p.ideaId] ?? p.interestedCount;
    setPendingInterest((s) => new Set(s).add(p.ideaId));
    setInterested((s) => {
      const n = new Set(s);
      if (wasOn) n.delete(p.ideaId); else n.add(p.ideaId);
      return n;
    });
    setCounts((c) => ({ ...c, [p.ideaId]: Math.max(0, prior + (wasOn ? -1 : 1)) }));
    setPlanIdeaLocalInterest(p.ideaId, !wasOn);
    try {
      const cookie = getOrCreateInterestCookie();
      const result = (await Parse.Cloud.run(
        p.kind === "aiEvent"
          ? (wasOn ? "removeInterestOnAIEvent" : "expressInterestOnAIEvent")
          : (wasOn ? "removeInterestOnPlanIdea" : "expressInterestOnPlanIdea"),
        p.kind === "aiEvent"
          ? { groupShareId: p.calendarShareId, eventIndex: p.aiEventIndex, cookie }
          : { ideaId: p.ideaId, cookie },
      )) as { count?: number };
      if (typeof result?.count === "number") setCounts((c) => ({ ...c, [p.ideaId]: result.count! }));
    } catch {
      setInterested((s) => {
        const n = new Set(s);
        if (wasOn) n.add(p.ideaId); else n.delete(p.ideaId);
        return n;
      });
      setCounts((c) => ({ ...c, [p.ideaId]: prior }));
      setPlanIdeaLocalInterest(p.ideaId, wasOn);
    } finally {
      setPendingInterest((s) => { const n = new Set(s); n.delete(p.ideaId); return n; });
    }
  }

  if (list.length === 0) return null;

  return (
    <section className="rail">
      <div className="eyebrow">Plans people want to do</div>
      {railNote && <p className="hostcard-when" role="status">{railNote}</p>}
      <div className="hostcards">
        {list.map((p) => {
          const count = counts[p.ideaId] ?? p.interestedCount;
          const on = interested.has(p.ideaId);
          return (
            <div className="hostcard" key={p.ideaId}>
              {p.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="hostthumb" src={p.image} alt="" />
              ) : (
                <div className="hostthumb ph" />
              )}
              <div className="hostbody">
                <div className="row-cal">{p.calendarName}<CohortMark tag={p.audienceTag} /></div>
                <h3 className="hostcard-title">{p.title}</h3>
                <div className="hostcard-when">
                  {[weekday(p.date)?.slice(0, 3), fmtTime(p.time, p.date), p.venueName || p.venueAddress]
                    .filter(Boolean).join(" · ")}
                </div>
                <div className="hostcard-meta">
                  {p.decayLevel === "soon" && <span className="urgent">{decayText(p)}</span>}
                  {count > 0 && (
                    <span className={`interest ${on ? "on" : ""}`}>{count} interested</span>
                  )}
                </div>
              </div>
              <div className="hostact">
                {/* Join the night's group instead of hosting it. */}
                <button className="hostbtn" onClick={() => join(p)} disabled={joining === p.ideaId}>
                  {joining === p.ideaId ? "…" : on ? "Group chat" : "I’m in"}
                </button>
                <button
                  type="button"
                  className={`heart-toggle ${on ? "on" : ""}`}
                  aria-label={on ? "You're interested — tap to undo" : "Mark interest"}
                  aria-pressed={on}
                  disabled={pendingInterest.has(p.ideaId)}
                  onClick={() => toggleInterest(p)}
                >
                  <Heart className="w-3.5 h-3.5" fill={on ? "currentColor" : "none"} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

    </section>
  );
}

// ---- Rail: plans you went to but haven't rated -----------------------------
// The non-interrupting half of the recap ask. Everything pending lives here —
// including the one the popup already showed, so dismissing the modal doesn't
// bury the plan forever. Rating happens in the same popup, so there's exactly
// one place the survey is written from on this page.
function RecapRail({
  rows, onOpen,
}: {
  rows: PendingRecap[];
  onOpen: (recap: PendingRecap) => void;
}) {
  return (
    <section className="rail">
      <div className="rail-head">
        <div className="eyebrow">Plans you went to</div>
      </div>
      <p className="rail-sub">
        A rating tells the host what landed. Photos stay open for a week.
      </p>
      <div className="places">
        {rows.map((r) => (
          <div className="place" key={r.notificationId}>
            <div className="place-text">
              <div className="place-n">{r.planTitle}</div>
              <div className="place-s">
                {[r.calendarName, ago(r.endedAt)].filter(Boolean).join(" · ")}
              </div>
            </div>
            <button className="row-btn ghost" onClick={() => onOpen(r)}>
              Rate it
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---- Photos from plans you went to ------------------------------------------
// One strip at the bottom of the main column, every plan's photos side by side.
// It was a rail of rows, one per plan, and a few photographed plans pushed
// everything else in the rail off the screen; a strip is one row tall however
// many plans there are.
//
// Each photo opens its plan's recap page (/m/<seat id>), where the whole
// gallery is and where your own photos can be added or deleted. The plan's
// name shows on hover; a touch screen has no hover, so there it sits on the
// first photo of each plan. The last photo of a plan carries "+N more" when the
// gallery holds more than the strip shows.
function PhotosCarousel({ rows }: { rows: PlanPhotos[] }) {
  const strip = useRef<HTMLDivElement>(null);
  const page = (dir: 1 | -1) => {
    const el = strip.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };
  return (
    <section className="pcar">
      <div className="pcar-head">
        <div className="eyebrow">Photos from your plans</div>
        <div className="pcar-nav">
          <button type="button" aria-label="Earlier photos" onClick={() => page(-1)}>‹</button>
          <button type="button" aria-label="More photos" onClick={() => page(1)}>›</button>
        </div>
      </div>
      <div className="pcar-strip" ref={strip}>
        {rows.flatMap((r) => {
          const more = r.photoCount - r.photos.length;
          return r.photos.map((url, i) => (
            <Link
              className={`pcar-tile${i === 0 ? " first" : ""}`}
              key={`${r.notificationId}:${url}`}
              href={`/m/${r.notificationId}`}
              aria-label={`${r.planTitle}: open the gallery, ${r.photoCount} ${r.photoCount === 1 ? "photo" : "photos"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" loading="lazy" />
              {more > 0 && i === r.photos.length - 1 && <span className="pcar-more">+{more} more</span>}
              <span className="pcar-cap">
                <span className="pcar-name">{r.planTitle}</span>
                <span className="pcar-sub">{[ago(r.endedAt), "See all"].filter(Boolean).join(" · ")}</span>
              </span>
            </Link>
          ));
        })}
      </div>
    </section>
  );
}

// ---- Rail: places · mark interest -----------------------------------------
// GUARDRAIL (To Plan v2 §7): venue-framed only. The row never names who queued
// the spot, never says "someone you know", never hints at provenance — the
// venue is the subject and the reader reacts to the place itself. One tap
// either way, no guilt copy, and an answered row is never re-shown.
function PlacesRail({
  probes, onAnswered,
}: {
  probes: SpotProbe[];
  onAnswered: (probeId: string) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, "interested" | "passed">>({});

  function respond(p: SpotProbe, response: "interested" | "passed") {
    if (answers[p.probeId] === response) return;
    setAnswers((a) => ({ ...a, [p.probeId]: response }));
    onAnswered(p.probeId);
    // Fire-and-forget: the answer is a soft signal, not an RSVP — never
    // re-surface the row to retry.
    Parse.Cloud.run("respondToSpotProbe", { probeId: p.probeId, response }).catch(() => {});
  }

  return (
    <section className="rail">
      <div className="rail-head">
        <div className="eyebrow">Places · mark interest</div>
      </div>
      <p className="rail-sub">
        We&rsquo;ll text you when a plan lands somewhere you&rsquo;re interested in.
      </p>
      <div className="places">
        {probes.map((p) => {
          const v = p.venueSnapshot;
          const on = answers[p.probeId] === "interested";
          const sub = [v?.neighborhood, v?.category].filter(Boolean).join(" · ");
          return (
            <div className={`place ${on ? "on" : ""}`} key={p.probeId}>
              <div className="place-text">
                <div className="place-n">{v?.name || "A spot nearby"}</div>
                <div className="place-s">{sub || p.window?.label || "Worth a look"}</div>
              </div>
              <button
                className={`heart-toggle ${on ? "on" : ""}`}
                aria-label={on ? "Interested" : "Mark interest"}
                aria-pressed={on}
                onClick={() => respond(p, on ? "passed" : "interested")}
              >
                <Heart className="w-4 h-4" fill={on ? "currentColor" : "none"} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---- Texts / notification card --------------------------------------------
/** `?prefer=email` — from the "Rather get this by email?" text and the STOP
 *  confirmation. Read once; the card opens straight into the email step. */
function wantsEmailFromLink(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("prefer") === "email";
}

/**
 * "Weekly note by: Text · Email" — the footer card. Shows how the weekly
 * note reaches them and lets them switch. Email with no confirmed address
 * runs the email-code step first (it adds the address to this account, or
 * links the account that already has it). Text needs a phone with texts on.
 */
function TextsCard({
  inCrew = false, person, onChanged,
}: {
  inCrew?: boolean;
  person: Dashboard["person"];
  onChanged?: () => Promise<void>;
}) {
  const current: "text" | "email" | "none" =
    person.digestChannel === "email" ? "email" : person.digestChannel === "sms" ? "text" : "none";
  const [fromLink] = useState(wantsEmailFromLink);
  const [addingEmail, setAddingEmail] = useState(() => fromLink && current !== "email" && person.hasEmail !== true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const cardRef = useRef<HTMLDivElement>(null);

  const choose = async (channel: "text" | "email") => {
    setErr("");
    if (channel === "email" && person.hasEmail !== true) { setAddingEmail(true); return; }
    setBusy(true);
    try {
      await Parse.Cloud.run("setDigestPreference", { channel });
      await onChanged?.();
      setAddingEmail(false);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Couldn't change that. Try again.");
    } finally { setBusy(false); }
  };

  // Arriving from the email offer: bring the card into view, and if they
  // already have a confirmed address, just switch.
  useEffect(() => {
    if (!fromLink) return;
    cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    const url = new URL(window.location.href);
    url.searchParams.delete("prefer");
    window.history.replaceState(null, "", url.pathname + url.search);
    if (current !== "email" && person.hasEmail === true) void choose("email");
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flow = useEmailCodeSignIn(async () => {
    try {
      await Parse.Cloud.run("setDigestPreference", { channel: "email" });
    } catch { /* the address is added either way; the toggle shows the result */ }
    setAddingEmail(false);
    await onChanged?.();
  });

  const textOk = person.hasPhone === true && person.textsOff !== true;
  const blurb =
    addingEmail
      ? "Confirm your email and the weekly note switches to email."
      : current === "email"
      ? "At most one email a week, when there's something new on your calendars."
      : current === "text"
        ? inCrew
          ? "At most one text a week from Leaf, plus texts from your crews when there's a night to plan."
          : "At most one text a week, when there's something new. Plus a heads-up when something lands late."
        : person.textsOff
          ? "Texts are off. Get the weekly note by email instead."
          : "Get a weekly note when there's something new on your calendars.";

  return (
    <div className="texts wrap" ref={cardRef}>
      <div className="texts-row">
        <span className="texts-label">Weekly note by</span>
        <div className="texts-seg" role="tablist">
          <button
            role="tab"
            aria-selected={current === "text"}
            className={current === "text" && !addingEmail ? "on" : ""}
            disabled={busy || !textOk || current === "text"}
            title={textOk ? undefined : person.textsOff ? "Texts are off. Reply START to the Leaf number to turn them back on." : "No phone on this account"}
            onClick={() => choose("text")}
          >Text</button>
          <button
            role="tab"
            aria-selected={current === "email"}
            className={current === "email" || addingEmail ? "on" : ""}
            disabled={busy || current === "email"}
            onClick={() => choose("email")}
          >Email</button>
        </div>
      </div>
      <p>{blurb}</p>
      {addingEmail && (
        <div className="texts-email">
          {flow.step === "email" ? (
            <div className="texts-email-row">
              <input
                className="otp-in"
                type="email"
                autoFocus
                placeholder="you@example.com"
                value={flow.email}
                onChange={(e) => flow.setEmail(e.target.value)}
              />
              <button className="btn ghost sm" disabled={flow.busy} onClick={flow.sendCode}>
                {flow.busy ? "Sending…" : "Send code"}
              </button>
            </div>
          ) : (
            <>
              <p className="texts-sub">We emailed a code to {flow.email}.</p>
              <div className="texts-email-row">
                <input
                  className="otp-in"
                  inputMode="numeric"
                  autoFocus
                  placeholder="Code"
                  value={flow.code}
                  onChange={(e) => flow.setCode(e.target.value)}
                />
                <button className="btn ghost sm" disabled={flow.busy} onClick={flow.verify}>
                  {flow.busy ? "Checking…" : "Switch to email"}
                </button>
              </div>
              <button className="linkbtn texts-sub" onClick={flow.restart}>Use a different email</button>
            </>
          )}
          {flow.error && <p className="otp-err">{flow.error}</p>}
          <button className="linkbtn texts-sub" onClick={() => setAddingEmail(false)}>Cancel</button>
        </div>
      )}
      {err && <p className="otp-err">{err}</p>}
      {(person.planTexts?.length ?? 0) > 0 && (
        <PlanTextsRows rows={person.planTexts!} textOk={textOk} onChanged={onChanged} />
      )}
      {person.interestPills && person.interestPills.calendars.length > 0 && (
        <InterestPillsRows
          key={person.interestPills.calendars.map((c) => `${c.calendarId}:${c.pills.join(",")}`).join("|")}
          data={person.interestPills}
        />
      )}
    </div>
  );
}

/**
 * Neighborhood calendars: which kinds of plans to hear about the moment one
 * is hosted (leaflets-server interest-pills.js). Each tap saves.
 */
function InterestPillsRows({
  data,
}: {
  data: { pills: InterestPillDef[]; calendars: { calendarId: string; name: string; pills: string[] }[] };
}) {
  const [byId, setById] = useState<Record<string, Set<string>>>(() =>
    Object.fromEntries(data.calendars.map((c) => [c.calendarId, new Set(c.pills)])),
  );
  const [err, setErr] = useState("");

  const toggle = async (calendarId: string, key: string) => {
    setErr("");
    const prev = byId[calendarId] ?? new Set<string>();
    const next = new Set(prev);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setById((m) => ({ ...m, [calendarId]: next }));
    try {
      await Parse.Cloud.run("setFollowInterestPills", {
        calendarId,
        pills: data.pills.map((p) => p.key).filter((k) => next.has(k)),
      });
    } catch (e: unknown) {
      setById((m) => ({ ...m, [calendarId]: prev }));
      setErr(e instanceof Error ? e.message : "Couldn't change that. Try again.");
    }
  };

  return (
    <div className="texts-plans">
      {data.calendars.map((c) => (
        <div key={c.calendarId} style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
          <span className="texts-cal">{c.name}: let me know about</span>
          <InterestPills
            size="sm"
            pills={data.pills}
            selected={byId[c.calendarId] ?? new Set()}
            onToggle={(key) => toggle(c.calendarId, key)}
          />
        </div>
      ))}
      <p>A text, push or email for each new plan that matches. Reply STOP to opt out of texts.</p>
      {err && <p className="otp-err">{err}</p>}
    </div>
  );
}

/**
 * Calendars that text each new plan (follower-plan-texts.js on the server).
 * Someone who followed before the owner turned it on only agreed to weekly
 * texts, so they stay on Weekly until they pick Each plan here, which records
 * the same consent the follow screen asks for.
 */
function PlanTextsRows({
  rows, textOk, onChanged,
}: {
  rows: { calendarId: string; name: string; on: boolean }[];
  textOk: boolean;
  onChanged?: () => Promise<void>;
}) {
  // Local overrides while a change saves; the server's value otherwise.
  const [onById, setOnById] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const set = async (calendarId: string, on: boolean) => {
    setErr("");
    setBusyId(calendarId);
    const prev = !on;
    setOnById((m) => ({ ...m, [calendarId]: on }));
    try {
      await Parse.Cloud.run("setPlanTextsOptIn", { calendarId, on });
      await onChanged?.();
    } catch (e: unknown) {
      setOnById((m) => ({ ...m, [calendarId]: prev }));
      setErr(e instanceof Error ? e.message : "Couldn't change that. Try again.");
    } finally { setBusyId(null); }
  };

  return (
    <div className="texts-plans">
      {rows.map((r) => {
        const on = onById[r.calendarId] ?? r.on;
        return (
          <div className="texts-row" key={r.calendarId}>
            <span className="texts-cal">{r.name}</span>
            <div className="texts-seg" role="tablist" aria-label={`Texts from ${r.name}`}>
              <button
                role="tab"
                aria-selected={!on}
                className={!on ? "on" : ""}
                disabled={busyId === r.calendarId || !on}
                onClick={() => set(r.calendarId, false)}
              >Weekly</button>
              <button
                role="tab"
                aria-selected={on}
                className={on ? "on" : ""}
                disabled={busyId === r.calendarId || on || !textOk}
                title={textOk ? undefined : "Needs a phone with texts on"}
                onClick={() => set(r.calendarId, true)}
              >Each plan</button>
            </div>
          </div>
        );
      })}
      <p>
        {`${rows.length === 1 ? "This calendar can" : "These calendars can"} text you each new plan. Picking Each plan means you agree to a text from Leaf for each new plan there. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out.`}
      </p>
      {err && <p className="otp-err">{err}</p>}
    </div>
  );
}

// ---- Rail: your Leaf points -------------------------------------------------
function PointsRail({ points }: { points: PointsSummary }) {
  return (
    <section className="rail" id="points">
      <div className="eyebrow">Your Leaf points</div>
      <div className="places">
        <div className="place pts-bal">
          <div className="place-text">
            <div><span className="pts-big">{points.balance}</span> <span className="place-s">points</span></div>
            <div className="place-s">Ticket discounts are coming soon.</div>
          </div>
          {points.monthEarned > 0 && <span className="pts">+{points.monthEarned} this month</span>}
        </div>
        {points.businesses.slice(0, 3).map((b) => (
          <div className="place" key={b.id}>
            <div className="place-text">
              <div className="place-n">{b.name}</div>
              <div className="place-s">Visit {b.visits} · next visit worth {b.nextWorth}</div>
              <div className="pts-bar"><span style={{ width: `${Math.min(100, (b.visits / 5) * 100)}%` }} /></div>
            </div>
            {b.regular && <span className="pts">Regular</span>}
          </div>
        ))}
        {points.recent.slice(0, 3).map((r) => (
          <div className="place" key={r.id}>
            <div className="place-text">
              <div className="place-n">{r.planTitle || "Plan"}</div>
              <div className="place-s">{awardDetail(r)}{r.createdAt ? ` · ${ago(r.createdAt)}` : ""}</div>
            </div>
            <span className="pts">{r.delta > 0 ? "+" : ""}{r.delta}</span>
          </div>
        ))}
        <div className="place pts-how">
          <a href="/points" target="_blank" rel="noopener noreferrer">How points work</a>
        </div>
      </div>
    </section>
  );
}

// ---- Wide column: calendars you follow, as cards ---------------------------
const CAL_CAROUSEL_MIN = 4;

function CalendarsCarousel({ rows }: { rows: HostCalRow[] }) {
  const strip = useRef<HTMLDivElement>(null);
  const scroll = (dir: -1 | 1) =>
    strip.current?.scrollBy({ left: dir * 190, behavior: "smooth" });
  return (
    <section className="sect">
      <div className="sect-head">
        <div className="eyebrow">Calendars you follow</div>
        <div className="cal-nav">
          <button type="button" className="cal-arr" aria-label="Previous calendars" onClick={() => scroll(-1)}>‹</button>
          <button type="button" className="cal-arr" aria-label="Next calendars" onClick={() => scroll(1)}>›</button>
        </div>
      </div>
      <div className="cal-strip" ref={strip}>
        {rows.map((c, i) => (
          <Link
            key={c.calendarId}
            className="cal-card"
            href={c.calendarShareId ? `/org/${c.calendarShareId}` : "#"}
            onClick={bridgeIdentityToOrgPage}
          >
            {c.calendarPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="cal-photo" src={c.calendarPhoto} alt="" />
            ) : (
              <span className={`cal-photo ph ${i % 2 ? "cream" : "sage"}`}>{initial(c.calendarName)}</span>
            )}
            <div className="cal-card-b">
              <div className="cal-card-n">{c.calendarName}</div>
              <div className={`cal-s ${c.soonestIsUrgent ? "urgent" : ""}`}>
                {c.count} plan{c.count === 1 ? "" : "s"} need{c.count === 1 ? "s" : ""} a host
                {c.soonestIsUrgent ? " · soon" : ""}
              </div>
              <span className="row-btn ghost cal-card-go">View</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

// ---- Rail: calendars you follow -------------------------------------------
function CalendarsRail({ rows }: { rows: HostCalRow[] }) {
  return (
    <section className="rail">
      <div className="eyebrow">Calendars you follow</div>
      <div className="cals">
        {rows.map((c) => (
          <Link
            key={c.calendarId}
            className="cal-row"
            href={c.calendarShareId ? `/org/${c.calendarShareId}` : "#"}
            onClick={bridgeIdentityToOrgPage}
          >
            {c.calendarPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="cal-ava" src={c.calendarPhoto} alt="" />
            ) : (
              <span className="cal-ava ph">{initial(c.calendarName)}</span>
            )}
            <div className="cal-body">
              <div className="cal-n">{c.calendarName}</div>
              <div className={`cal-s ${c.soonestIsUrgent ? "urgent" : ""}`}>
                {c.count} plan{c.count === 1 ? "" : "s"} need{c.count === 1 ? "s" : ""} a host
                {c.soonestIsUrgent ? "" : ` · ${monthDay(c.soonestDeadline)}`}
                {(c.interestedCount ?? 0) > 0 ? ` · ${c.interestedCount} interested` : ""}
              </div>
            </div>
            <span className="cal-cta">View</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

// ---- Thread (messages, colocated with their plan in the modal) -------------
function Thread({ plan }: { plan: Plan }) {
  const [expanded, setExpanded] = useState(false);
  // Message previews are only for people who can actually open the chat —
  // not going / not hosting shouldn't see chat content.
  if (!canChat(plan) || plan.messages.length === 0) return null;

  // Lead with what needs attention: show all UNREAD messages; if everything's
  // read, fall back to just the latest one for context.
  const unread = plan.messages.filter((m) => m.unread);
  const base = unread.length > 0 ? unread : plan.messages.slice(-1);
  const shown = expanded ? plan.messages : base;
  const hidden = expanded ? 0 : plan.messages.length - base.length;

  return (
    <div className="thread">
      {!expanded && hidden > 0 && (
        <button className="linkbtn" onClick={() => setExpanded(true)}>
          Show {hidden} earlier message{hidden === 1 ? "" : "s"}
        </button>
      )}
      {shown.map((m, i) => (
        <div className="msg" key={m.id || i}>
          <div className={`mava ${m.unread ? "unread" : ""}`}>{initial(m.authorName)}</div>
          <div className="msg-b">
            <div className="t">
              <span>{m.authorName}</span>
              {m.authorRole === "leaf" ? (
                " · Leaf concierge"
              ) : plan.calendarName ? (
                ` · ${plan.calendarName}`
              ) : (
                ""
              )}
            </div>
            <p className="p">{m.body}</p>
            {m.sentAt && <div className="ago">{ago(m.sentAt)}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- Attend buttons (plan modal) -------------------------------------------
function AttendButtons({
  plan, onRsvp,
}: {
  plan: Plan;
  onRsvp: OnRsvp;
}) {
  const [busy, setBusy] = useState(false);
  const going = plan.rsvpState === "going";
  const pending = plan.rsvpState === "pending";
  const waitlisted = plan.rsvpState === "waitlisted";
  const full = planIsFull(plan) && !going && !pending && !waitlisted;

  async function set(next: RsvpState) {
    if (busy || plan.rsvpState === next) return;
    const prev = plan.rsvpState;
    setBusy(true);
    const target: RsvpState = next !== "going" ? next
      : full ? "waitlisted"
      : plan.requireApproval ? "pending"
      : "going";
    onRsvp(plan.id, target);
    try {
      const res = await Parse.Cloud.run("setMyRsvp", { eventGroupId: plan.id, rsvpState: next, viaCalendarId: plan.promotedFrom?.viaCalendarId || undefined, inviteCode: inviteCodeFor(plan.id) });
      const mine = cancelledTicket(res);
      if (mine || (res?.rsvpState && res.rsvpState !== target)) onRsvp(plan.id, (res?.rsvpState as RsvpState) || target, mine);
    } catch {
      onRsvp(plan.id, prev);
    } finally {
      setBusy(false);
    }
  }

  // Open waitlist offer: the seat is claimed, not granted. A late tap gets
  // "taken" and stays on the list rather than an error.
  const [claimNote, setClaimNote] = useState<string | null>(null);
  const canClaim = waitlisted && plan.waitlistOffered === true && !planIsFull(plan);
  async function claim() {
    if (busy) return;
    setBusy(true);
    setClaimNote(null);
    try {
      const res = (await Parse.Cloud.run("claimWaitlistSpot", { eventGroupId: plan.id })) as
        { claimed?: boolean; rsvpState?: RsvpState; reason?: string } | null;
      if (res?.claimed && res.rsvpState) onRsvp(plan.id, res.rsvpState);
      else setClaimNote(res?.reason === "taken"
        ? "That spot was just taken — you're still on the waitlist."
        : "No open spot right now — you're still on the waitlist.");
    } catch (e) {
      setClaimNote(e instanceof Error ? e.message : "Couldn't claim the spot. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // Hosts don't RSVP to their own plan — they host it. A virtual host fronts
  // the plan instead, so the real owner is just another potential attendee.
  if (viewerHosts(plan)) {
    return <button className="btn primary" disabled>✓ Hosting</button>;
  }

  return (
    <>
      {needsTicket(plan) ? (
        <TicketLink plan={plan} className="btn primary" />
      ) : (
        <button
          className="btn primary"
          aria-pressed={going || pending || waitlisted}
          disabled={busy || pending || waitlisted}
          onClick={() => set("going")}
        >
          {going ? "Going ✓"
            : pending ? "Requested ✓"
            : waitlisted ? "On waitlist ✓"
            : full ? "Join waitlist"
            : plan.requireApproval ? "Request to attend"
            : "Count me in"}
        </button>
      )}
      {buysElsewhere(plan) && <BuyTicketsLink plan={plan} className="btn primary" />}
      {canClaim && (
        <button className="btn primary" disabled={busy} onClick={claim}>
          Claim my spot
        </button>
      )}
      {claimNote && <span className="claim-note" role="status">{claimNote}</span>}
      {/* A cancelled ticket says so in its own line, beside the ticket link. */}
      {!ticketCancelledLine(plan) && (
        <LeaveButton plan={plan} className="btn ghost" busy={busy} pressed={plan.rsvpState === "not_going"} onLeave={() => set("not_going")}>
          {pending ? "Withdraw request" : waitlisted ? "Leave waitlist" : <>Can&rsquo;t make it</>}
        </LeaveButton>
      )}
      <TicketCancelledNote plan={plan} />
    </>
  );
}

// The reminder push and text ask "Still coming?" and link to /me?plan=, which
// opens PlanModal — so the answer goes first in the sheet, not under the fold.
function StillComingCard({
  plan, onRsvp,
}: {
  plan: Plan;
  onRsvp: OnRsvp;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (plan.rsvpState !== "going" || plan.reconfirmNeeded !== true || viewerHosts(plan)) return null;

  async function answer(next: "going" | "not_going") {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      if (next === "going") await Parse.Cloud.run("confirmMyRsvp", { eventGroupId: plan.id });
      else await Parse.Cloud.run("setMyRsvp", { eventGroupId: plan.id, rsvpState: "not_going" });
      onRsvp(plan.id, next);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="still-coming" role="group" aria-label="Still coming?">
      <div className="still-coming-q">Still coming?</div>
      <p className="still-coming-sub">
        Confirm to keep your spot, or let it go so someone on the waitlist can come.
      </p>
      <div className="still-coming-actions">
        <button className="btn primary" disabled={busy} onClick={() => answer("going")}>
          I&apos;m still coming
        </button>
        <button className="btn ghost" disabled={busy} onClick={() => answer("not_going")}>
          Can&rsquo;t make it
        </button>
      </div>
      {failed && <p className="still-coming-err" role="alert">That didn&rsquo;t go through. Try again.</p>}
    </div>
  );
}

// ---- Plan detail modal (opens over /me, no navigation) ---------------------
// The /org calendar page identifies visitors by phone (leaf_follower_phone /
// leaf_verified_user), not by Parse session — without this stamp a logged-in
// /me user lands there as a stranger: RSVP state missing, gated venues
// redacted, and re-RSVP'ing mints a duplicate identity. On a PRIVATE
// calendar it is worse: the follow gate never saw them, so a follower was
// asked to re-verify. Every /org link on this page goes through this (the
// /org page also bridges its own session on arrival, as a second net).
function bridgeIdentityToOrgPage() {
  const u = Parse.User.current();
  const digits = ((u?.get("phone") as string) || "").replace(/\D/g, "");
  if (!digits) return;
  const name = (u?.get("full_name") as string) || (u?.get("first_name") as string) || "";
  try {
    setVerifiedUserCookie(name, digits);
    localStorage.setItem("leaf_follower_phone", digits);
  } catch { /* storage unavailable — org page falls back to its OTP flow */ }
}

function PlanModal({
  plan, onClose, onRsvp,
}: {
  plan: Plan;
  onClose: () => void;
  onRsvp: OnRsvp;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const status = statusFor(plan);
  const addr = [plan.venueName, plan.venueAddress].filter(Boolean).join(" · ");
  const dir = directionsUrl(plan);
  const unread = unreadCount(plan);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label="Close">×</button>
        <StillComingCard plan={plan} onRsvp={onRsvp} />
        {plan.image && (
          <div className="modal-img">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={plan.image} alt="" />
          </div>
        )}
        <div className="modal-body">
          <div className="row-cal">{plan.calendarName}</div>
          <h2 className="modal-title">{plan.title}</h2>
          <div className="hero-ctx">{fullWhen(plan)}</div>
          {addr && <p className="modal-addr">{addr}</p>}
          {plan.venueLat != null && plan.venueLng != null && (
            <PlanMiniMap
              lat={plan.venueLat}
              lng={plan.venueLng}
              title={plan.venueName || plan.title}
              href={dir}
            />
          )}
          {plan.description && <p className="modal-blurb">{outingAbout(plan.description)}</p>}
          {status && (
            <div style={{ marginTop: 8 }}><span className={`status ${status.cls}`}>{status.text}</span></div>
          )}
          <div className="hero-actions flat">
            <AttendButtons plan={plan} onRsvp={onRsvp} />
            {dir && (
              <a className="btn ghost" href={dir} target="_blank" rel="noopener noreferrer">Getting there</a>
            )}
          </div>
          {plan.rsvpState === "going" && collectsMoney(plan.p2pAmountCents, plan.p2pSplit) && (
            <div style={{ marginTop: 14 }}><P2pPayCard planId={plan.id} /></div>
          )}
          <Thread plan={plan} />
          <div className="modal-links">
            {canChat(plan) && (
              <Link href={`/chat/${plan.id}?from=me`} className="btn ghost chat">
                <ChatIcon />
                <span>{chatVerb(plan) === "Watch chat" ? "Watch plan chat" : "Join plan chat"}{unread > 0 ? ` · ${unread}` : ""}</span>
              </Link>
            )}
            {plan.calendarShareId && (
              <Link
                href={`/org/${plan.calendarShareId}?plan=${plan.id}`}
                className="btn ghost"
                onClick={bridgeIdentityToOrgPage}
              >
                View on calendar ↗
              </Link>
            )}
            {/* Host side of peer-to-peer payments: the roster, or setting it up.
                A calendar owner who isn't hosting manages this from the dashboard. */}
            {viewerHosts(plan) && collectsMoney(plan.p2pAmountCents, plan.p2pSplit) && (
              <Link href={`/pay/${plan.id}`} className="btn ghost">Payments</Link>
            )}
            {canStartCollecting(plan) && !collectsMoney(plan.p2pAmountCents, plan.p2pSplit) && (
              <Link href={`/pay/${plan.id}`} className="btn ghost">Collect money</Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---- Chrome ----------------------------------------------------------------
function Spinner() {
  return <span className="lm-spin" aria-label="Loading" />;
}

// ---- OTP fallback ----------------------------------------------------------
function OtpModal({ onVerified }: { onVerified: () => void | Promise<void> }) {
  // Followers who signed up with email (Google or a code) have no phone here.
  const [useEmail, setUseEmail] = useState(false);
  const emailSignIn = useEmailCodeSignIn(async () => { await onVerified(); });
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  function fmt(v: string) {
    const d = v.replace(/\D/g, "").slice(0, 10);
    if (d.length <= 3) return d;
    if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  }
  async function sendCode() {
    const d = phone.replace(/\D/g, "");
    if (d.length < 10) { setErr("Enter a valid 10-digit phone number."); return; }
    setBusy(true); setErr("");
    try { await Parse.Cloud.run("requestOTP", { phone: `+1${d}` }); setStep("code"); }
    catch (e: unknown) { setErr(e instanceof Error ? e.message : "Couldn't send code."); }
    finally { setBusy(false); }
  }
  async function submit() {
    const d = phone.replace(/\D/g, "");
    if (code.length < 4) { setErr("Enter the full code."); return; }
    setBusy(true); setErr("");
    try {
      const r = (await Parse.Cloud.run("verifyOTP", { phone: `+1${d}`, code })) as { sessionToken?: string } | string;
      const st = typeof r === "string" ? r : r?.sessionToken;
      if (!st || !st.startsWith("r:")) throw new Error("Verification failed. Try again.");
      await Parse.User.become(st);
      await onVerified();
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : "Verification failed."); }
    finally { setBusy(false); }
  }
  return (
    <div className="otp">
      <div className="otp-card">
        <div className="eyebrow" style={{ marginBottom: 10 }}>Your plans · Leaf</div>
        <h1 className="greet-h" style={{ fontSize: 26, marginBottom: 6 }}>See your week</h1>
        {useEmail ? (
          <>
            <p className="otp-sub">
              {emailSignIn.step === "email" ? "Enter the email on your Leaf account." : `Code sent to ${emailSignIn.email}`}
            </p>
            {emailSignIn.step === "email" ? (
              <>
                <input className="otp-in" type="email" value={emailSignIn.email} autoFocus placeholder="you@example.com" onChange={(e) => emailSignIn.setEmail(e.target.value)} />
                {emailSignIn.error && <p className="otp-err">{emailSignIn.error}</p>}
                <button className="btn primary wide" disabled={emailSignIn.busy} onClick={emailSignIn.sendCode}>{emailSignIn.busy ? "Sending…" : "Email me a code"}</button>
              </>
            ) : (
              <>
                <input className="otp-in" inputMode="numeric" value={emailSignIn.code} autoFocus placeholder="Code" onChange={(e) => emailSignIn.setCode(e.target.value)} />
                {emailSignIn.error && <p className="otp-err">{emailSignIn.error}</p>}
                <button className="btn primary wide" disabled={emailSignIn.busy} onClick={emailSignIn.verify}>{emailSignIn.busy ? "Verifying…" : "See my plans"}</button>
                <button className="linkbtn" style={{ marginTop: 12 }} onClick={emailSignIn.restart}>Use a different email</button>
              </>
            )}
            <button className="linkbtn" style={{ marginTop: 12 }} onClick={() => setUseEmail(false)}>Use my phone instead</button>
          </>
        ) : (
        <>
        <p className="otp-sub">
          {step === "phone" ? "Enter the phone on your Leaf account." : `Code sent to +1 ${phone}`}
        </p>
        {step === "phone" ? (
          <>
            <input className="otp-in" type="tel" value={phone} autoFocus placeholder="(555) 123-4567" onChange={(e) => setPhone(fmt(e.target.value))} />
            {err && <p className="otp-err">{err}</p>}
            <button className="btn primary wide" disabled={busy} onClick={sendCode}>{busy ? "Sending…" : "Send code"}</button>
          </>
        ) : (
          <>
            <input className="otp-in" inputMode="numeric" value={code} autoFocus placeholder="Code" onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
            {err && <p className="otp-err">{err}</p>}
            <button className="btn primary wide" disabled={busy} onClick={submit}>{busy ? "Verifying…" : "See my plans"}</button>
            <button className="linkbtn" style={{ marginTop: 12 }} onClick={() => setStep("phone")}>Use a different number</button>
          </>
        )}
        <button className="linkbtn" style={{ marginTop: 12 }} onClick={() => setUseEmail(true)}>Use email instead</button>
        </>
        )}
      </div>
    </div>
  );
}

// ---- Scoped CSS (design tokens from the /me handoff spec) ------------------
/** One "+ New" button in the header: a plan (one night) or a crew (the same people, again and again). */
function NewMenu({ onPlan, onCrew }: { onPlan: () => void; onCrew: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const pick = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <div className="newmenu" ref={ref}>
      <button className="pill" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>+ New</button>
      {open && (
        <div className="newmenu-pop" role="menu">
          <button role="menuitem" onClick={pick(onPlan)}><b>Plan</b><span>One night, on your calendar</span></button>
          <button role="menuitem" onClick={pick(onCrew)}><b>Crew</b><span>The same people, again and again</span></button>
        </div>
      )}
    </div>
  );
}

const CSS = `
.leafme{
  --ink:#17150f; --body:#6f6a5f; --muted:#8b8578; --faint:#c9c4b8;
  /* Brand green (#253A33): the same green as the Friend Mode card, so Host
     this, the hearts and the crew card read as one family. */
  --green:#253a33; --green-tint:#f3f7f5; --orange:#c2410c;
  --paper:#fff; --recessed:#faf9f7;
  --fill:#e3e0d8; --hatch:repeating-linear-gradient(135deg,#e8e4dc 0 6px,#f2efe9 6px 12px);
  --line:rgba(0,0,0,.07); --rule:rgba(0,0,0,.08); --card:rgba(0,0,0,.09);
  --edge:rgba(0,0,0,.15); --edge-2:rgba(0,0,0,.18); --dash:rgba(0,0,0,.22);
  --sans:var(--font-geist-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
  --serif:var(--font-geist-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
  --mono:var(--font-geist-mono, ui-monospace, SFMono-Regular, monospace);
  background:var(--paper);color:var(--ink);font-family:var(--sans);line-height:1.5;
  -webkit-font-smoothing:antialiased;min-height:100vh;overflow-x:hidden;
}
.leafme *{box-sizing:border-box}
.leafme h1,.leafme h2,.leafme h3,.leafme p{margin:0;overflow-wrap:anywhere}
.leafme button{font-family:var(--sans)}
.leafme a{color:inherit;text-decoration:none}
.leafme .page{max-width:1180px;margin:0 auto;width:100%}
.leafme .eyebrow{font-family:var(--mono);font-size:9.5px;font-weight:500;letter-spacing:.1em;
  text-transform:uppercase;color:var(--muted)}

/* ---- Top bar ---- */
.leafme .topbar{background:var(--paper);border-bottom:1px solid var(--rule)}
.leafme .topbar-in{display:flex;align-items:center;justify-content:space-between;padding:14px 22px}
.leafme .brand{display:flex;align-items:center}
.leafme .brand-logo{height:22px;width:auto;display:block}
.leafme .topbar-r{display:flex;align-items:center;gap:14px}
.leafme .topbar-acts{display:flex;align-items:center;gap:10px}
.leafme .newmenu{position:relative}
.leafme .newmenu-pop{position:absolute;right:0;top:calc(100% + 8px);z-index:40;min-width:240px;background:#fff;border:1px solid var(--edge);border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.12);padding:6px}
.leafme .newmenu-pop button{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;border:0;background:none;text-align:left;padding:10px 12px;border-radius:8px;cursor:pointer;font:inherit;color:var(--ink)}
.leafme .newmenu-pop button:hover{background:var(--fill)}
.leafme .newmenu-pop b{font-size:13.5px;font-weight:500}
.leafme .newmenu-pop span{font-size:12px;color:var(--body)}
.leafme .topbar.inapp{background:transparent;border-bottom:0}
.leafme .topbar.inapp .topbar-in{justify-content:flex-end}
.leafme .pill{border:0;background:var(--ink);color:#fff;font-size:12px;font-weight:500;
  padding:9px 16px;border-radius:999px;cursor:pointer;transition:opacity 120ms ease}
.leafme .pill:hover{opacity:.92}
.leafme .who{display:flex;align-items:center;gap:8px}
.leafme .who span{font-size:12.5px;color:var(--body)}
.leafme .ava{width:26px;height:26px;border-radius:999px;background:var(--fill);
  display:grid;place-items:center;font-size:11px;font-weight:500;color:var(--body)}

/* ---- Two columns ---- */
.leafme .cols{display:flex;align-items:stretch;background:var(--paper)}
.leafme .colL{flex:1 1 0;min-width:0;padding:26px 30px 34px;border-right:1px solid var(--rule)}
.leafme .colL.solo{border-right:0}
.leafme .colR{width:440px;flex:none;padding:26px 26px 34px;background:var(--recessed)}

/* ---- Greeting ---- */
.leafme .greet-wx{font-size:11px;color:var(--muted);margin-bottom:6px}
.leafme .greet-h{font-family:var(--serif);font-size:30px;line-height:1.15;font-weight:400;color:var(--ink)}
.leafme .greet{margin-bottom:22px}

/* Post-create confirmation strip */
.leafme .created{display:flex;align-items:center;justify-content:space-between;gap:14px;
  border:1px solid rgba(37,58,51,.35);background:var(--green-tint);border-radius:10px;
  padding:12px 14px;margin-bottom:18px;font-size:12.5px;color:var(--ink)}
.leafme .created-link{font-size:12px;color:var(--green);text-decoration:underline;white-space:nowrap}

/* ---- Buttons ---- */
.leafme .btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;
  font-size:11.5px;font-weight:500;padding:9px 14px;border-radius:8px;cursor:pointer;
  border:1px solid transparent;transition:background 120ms ease,border-color 120ms ease,opacity 120ms ease}
.leafme .btn.primary{background:var(--ink);color:#fff;border-color:var(--ink)}
.leafme .btn.primary:hover{opacity:.92}
.leafme .btn.ghost{background:var(--paper);color:var(--ink);border-color:var(--edge)}
.leafme .btn.ghost:hover{border-color:rgba(0,0,0,.28);background:var(--recessed)}
.leafme .btn.text{background:none;border-color:transparent;color:var(--muted);
  font-weight:400;padding:9px 6px}
.leafme .btn.text:hover{color:var(--ink)}
.leafme .btn.sm{font-size:11px;padding:8px 12px;border-radius:7px}
.leafme .btn.wide{width:100%}
.leafme .btn:disabled{opacity:.55;cursor:default}
.leafme .btn:focus-visible,.leafme .pill:focus-visible,.leafme .row-btn:focus-visible,
.leafme .heart-toggle:focus-visible{outline:2px solid var(--green);outline-offset:2px}
.leafme .linkbtn{border:0;background:none;padding:0;cursor:pointer;font-size:12px;
  color:var(--body);text-decoration:underline}
.leafme .linkbtn:hover{color:var(--ink)}
.leafme .plan-link{display:inline;border:0;background:none;padding:0;margin:0;font:inherit;
  color:inherit;letter-spacing:inherit;text-align:left;cursor:pointer}
.leafme .plan-link:hover{color:var(--body)}

/* ---- Hero ---- */
.leafme .hero{border:1px solid rgba(0,0,0,.1);border-radius:14px;overflow:hidden;margin-bottom:22px}
.leafme .hero-top{display:flex;gap:14px;padding:14px;align-items:center}
.leafme .hero-text{min-width:0}
.leafme .hero-text .eyebrow{margin-bottom:5px;display:block}
.leafme .hero-title{font-family:var(--serif);font-size:21px;line-height:1.2;font-weight:400;
  color:var(--ink);margin-bottom:4px}
.leafme .hero-ctx{font-size:12.5px;color:var(--body)}
.leafme .hero-status{font-size:12px;color:var(--muted);margin-top:3px}
.leafme .hero-host{display:flex;align-items:center;gap:7px;margin-top:7px;font-size:12.5px;color:var(--body)}
.leafme .hero-host img{width:22px;height:22px;border-radius:50%;object-fit:cover;flex:none}
.leafme .hero-host .meet{background:none;border:0;padding:0;margin-left:2px;font:inherit;font-weight:600;
  color:var(--ink);cursor:pointer;display:inline-flex;align-items:center;gap:5px;
  text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:3px}
.leafme .hero-host .meet:hover{text-decoration-color:var(--ink)}
.leafme .hero-host .meet-play{width:0;height:0;border-style:solid;border-width:4px 0 4px 6px;
  border-color:transparent transparent transparent var(--ink)}
/* The hello: a dark band the player fills, the same chrome as the calendar
   card's overlay. Fixed height so the hero doesn't reflow while it loads. */
.leafme .hero-intro{background:#101a16;padding:14px;height:250px;box-sizing:border-box;
  border-top:1px solid var(--rule)}
.leafme .hero-actions{display:flex;gap:8px;flex-wrap:wrap;padding:12px 14px;
  border-top:1px solid var(--rule);background:var(--recessed)}
.leafme .hero-actions.flat{padding:0;border-top:0;background:none;margin-top:18px}
.leafme .hero-pay{padding:0 14px 14px}
.leafme .chat-label{white-space:nowrap}

/* ---- Series host invitation ---- */
.leafme .sinv{display:flex;flex-direction:column;gap:14px;background:#fff;
  border:1px solid #e5e7eb;border-radius:12px;padding:20px 24px;margin:-10px 0 18px}
.leafme .sinv-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.leafme .sinv-eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:10px;color:#7a7a78}
.leafme .sinv-icon{width:12px;height:12px;flex:none;stroke:#7a7a78}
.leafme .sinv-count{font-size:10px;color:#7a7a78;white-space:nowrap}
.leafme .sinv-body{display:grid;grid-template-columns:1fr auto;gap:20px;align-items:center}
.leafme .sinv-text{min-width:0;display:flex;flex-direction:column;gap:6px}
.leafme .sinv-title{font-family:var(--sans);font-size:22px;line-height:1.2;font-weight:400;
  letter-spacing:-.01em;color:#111;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.leafme .sinv-title a:hover{text-decoration:underline}
.leafme .sinv-meta{font-size:15px;color:#7a7a78}
.leafme .sinv-from{display:inline-flex;align-items:center;gap:8px;font-size:14px;color:#7a7a78}
.leafme .sinv-ava{width:20px;height:20px;flex:none;border-radius:999px;object-fit:cover;
  background:var(--fill)}
.leafme .sinv-ava.ph{display:grid;place-items:center;font-size:10px;color:var(--body)}
.leafme .sinv-err{font-size:13px;color:var(--orange)}
.leafme .sinv-alt{align-self:flex-start;font-size:13px;color:#7a7a78;margin-top:2px}
.leafme .sinv-pick{display:flex;flex-direction:column;gap:6px;margin-top:4px}
.leafme .sinv-pick-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.leafme .sinv-input{font-family:var(--sans);font-size:14px;color:#111;background:#fff;
  border:1px solid #d9d9d6;border-radius:8px;padding:8px 10px;min-height:38px}
.leafme .sinv-input:focus-visible{outline:2px solid var(--green);outline-offset:1px}
.leafme .sinv-hint{font-size:12.5px;color:#7a7a78}
.leafme .sinv-act{flex:none;display:flex;gap:8px}
.leafme .sinv-btn{font-size:14px;font-weight:500;border-radius:8px;cursor:pointer;
  white-space:nowrap;transition:opacity 120ms ease,border-color 120ms ease}
.leafme .sinv-btn.primary{background:#111;color:#fff;border:1px solid #111;padding:10px 18px}
.leafme .sinv-btn.primary:hover{opacity:.92}
.leafme .sinv-btn.ghost{background:#fff;color:#111;border:1px solid #d9d9d6;padding:9px 16px}
.leafme .sinv-btn.ghost:hover{border-color:#b6b6b2}
.leafme .sinv-btn.ghost.asking{color:#7a7a78}
.leafme .sinv-btn:disabled{opacity:.55;cursor:default}
.leafme .sinv-btn:focus-visible{outline:2px solid var(--green);outline-offset:2px}
.leafme .sinv-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:60;
  max-width:min(92vw,420px);background:#111;color:#fff;font-size:13px;line-height:1.4;
  padding:12px 16px;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.24)}

/* ---- Tiles ---- */
.leafme .tile{border-radius:10px;display:grid;place-items:center;font-family:var(--serif);
  background:var(--hatch);color:#9a9488}
.leafme .tile.sage{background:#dce5dc;color:#2f5d43}
.leafme .tile.cream{background:#f5e6c8;color:#8a6a2f}
.leafme .tile.t-hero{width:92px;height:92px;flex:none;font-size:19px}
.leafme .tile.t-row{width:56px;height:42px;border-radius:6px;font-size:12px}
.leafme .tile.photo{overflow:hidden;background:#f2f2f0}
.leafme .tile.photo img{width:100%;height:100%;object-fit:cover;display:block}
.leafme .tile-wrap{position:relative;display:block}
.leafme .tile-wrap.t-hero,.leafme .tile-link.t-hero{flex:none}
.leafme .tile-wrap.t-row,.leafme .tile-link.t-row{flex:none}
.leafme .tile-link{display:block;padding:0;margin:0;border:0;background:none;cursor:pointer}

/* ---- Your plans ---- */
.leafme .sect{margin-bottom:22px}
.leafme .sect-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;
  margin-bottom:12px}
.leafme .sect-meta{font-size:11px;color:var(--muted)}
.leafme .sect-meta .new{color:var(--green)}
.leafme .rows{display:flex;flex-direction:column;gap:2px}
.leafme .pill.alt{background:var(--paper);color:var(--green);box-shadow:inset 0 0 0 1px var(--green)}
.leafme .crew-ico{width:44px;height:44px;flex:none;align-self:center;border-radius:50%;overflow:hidden;
  background:var(--green);display:flex;align-items:center;justify-content:center}
.leafme .crew-ico img{width:100%;height:100%;object-fit:cover}
.leafme .crew-face{width:30px;height:30px;border-radius:50%;background:#c8f25a;color:#101a16;font-size:12px;font-weight:700;
  display:inline-flex;align-items:center;justify-content:center;border:2px solid var(--green)}
.leafme .crew-face+.crew-face{margin-left:-12px}
.leafme .row-meta.crew-on{color:#4d7a1f}
.leafme .row-meta.crew-due{color:var(--orange)}
.leafme .crew-more{display:flex;gap:16px;align-items:center}
.leafme .crew-start{color:var(--green);font-weight:600}
/* ---- Your crews: one line each ---- */
.leafme .crew-link{cursor:pointer}
.leafme .crew-link:hover .row-title{text-decoration:underline;text-underline-offset:3px}
.leafme .crew-ico-party{border-radius:12px;background:#1b2b26}
.leafme .crew-bday{color:#b7791f;font-weight:600}
.leafme .crew-faces{display:flex;align-items:center}
.leafme .crew-faces>*{width:28px;height:28px;flex:none;border-radius:50%;border:2px solid var(--paper);object-fit:cover;
  background:var(--green-tint);color:var(--green);font-size:10px;font-weight:700;letter-spacing:-.02em;display:inline-flex;align-items:center;justify-content:center}
.leafme .crew-faces>*+*{margin-left:-8px}
.leafme .crew-faces-more{background:var(--recessed)!important;color:var(--muted)!important}
/* ---- Needs you ---- */
.leafme .ny-tag{display:inline-block;margin-bottom:4px;font-family:var(--mono);font-size:8.5px;font-weight:600;
  letter-spacing:.09em;text-transform:uppercase;padding:2px 6px;border-radius:4px;background:var(--green-tint);color:var(--green)}
.leafme .ny-row{align-items:center}
.leafme .ny-vote,.leafme .ny-rsvp{background:#fff4e5;color:var(--orange)}
.leafme .ny-book{background:#eef3ff;color:#3754a8}
.leafme .ny-row .row-act{display:flex;gap:6px}
.leafme .ny-busy{opacity:.55;pointer-events:none}
.leafme .ny-row .row-act{align-items:center}
.leafme .ny-link{font-family:var(--sans);font-size:12px;font-weight:400;color:var(--ink);text-decoration:underline;text-underline-offset:3px;margin-left:4px}
.leafme .ny-icon{width:34px;height:34px;border-radius:50%;border:1px solid var(--edge);background:var(--paper);color:var(--ink);
  font-size:14px;line-height:1;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
.leafme .ny-icon.yes{background:var(--ink);border-color:var(--ink);color:#fff}
.leafme .ny-icon:disabled{opacity:.5}
.leafme .ny-err{margin-top:8px;font-size:12.5px;color:#b42318}
.leafme .row{display:flex;gap:14px;padding:12px 4px;border-top:1px solid var(--line)}
.leafme .row.last{border-bottom:1px solid var(--line)}
.leafme .row-date{width:38px;flex:none;text-align:center}
.leafme .row-date .d{font-family:var(--serif);font-size:18px;line-height:1;color:var(--ink)}
.leafme .row-date .m{font-family:var(--mono);font-size:8.5px;font-weight:500;letter-spacing:.09em;
  text-transform:uppercase;color:var(--muted);margin-top:3px}
.leafme .row-text{flex:1 1 auto;min-width:0}
.leafme .row-more{text-decoration:underline;text-underline-offset:2px;cursor:help}
.leafme .row-cal{font-family:var(--mono);font-size:9px;font-weight:500;letter-spacing:.1em;
  text-transform:uppercase;color:var(--muted)}
/* One line: a long calendar name ends in "…" rather than wrapping. */
.leafme .plan-row .row-cal{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* Plans are optional: outlined buttons. Solid black is for what needs you. */
.leafme .plan-row .row-btn.primary{background:var(--paper);color:var(--ink);border-color:var(--ink)}
.leafme .plan-row .row-btn.primary:hover{background:var(--recessed);opacity:1}
.leafme .hostmark{display:inline-flex;align-items:center;gap:5px;margin-left:8px;color:var(--green)}
.leafme .cohort{color:var(--ink)}
.leafme .hostdot{width:5px;height:5px;border-radius:999px;background:var(--green)}
.leafme .row-title{font-family:var(--serif);font-size:15px;line-height:1.3;font-weight:400;color:var(--ink)}
.leafme .row-meta{font-size:11.5px;color:var(--muted)}
.leafme .row-act{align-self:center;flex:none}
.leafme .row-btn{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:500;
  padding:8px 13px;border-radius:7px;cursor:pointer;border:1px solid transparent;white-space:nowrap;
  transition:background 120ms ease,border-color 120ms ease,opacity 120ms ease}
.leafme .row-btn.primary{background:var(--ink);color:#fff;border-color:var(--ink)}
.leafme .row-btn.primary:hover{opacity:.92}
.leafme .row-btn.ghost{background:var(--paper);color:var(--ink);border-color:var(--edge)}
.leafme .row-btn.ghost:hover{border-color:rgba(0,0,0,.28);background:var(--recessed)}
.leafme .row-btn.host{background:var(--green);color:#fff;border-color:var(--green)}
.leafme .row-btn.host:hover{background:#1b2b25}
.leafme .row-btn:disabled{opacity:.55;cursor:default}
.leafme .status{display:inline-flex;align-items:center;gap:6px;font-family:var(--mono);font-size:9px;
  letter-spacing:.08em;text-transform:uppercase;color:var(--muted);white-space:nowrap}
.leafme .status::before{content:"";width:5px;height:5px;border-radius:999px;background:var(--muted)}
.leafme .status.host::before{background:var(--green)}
.leafme .status.wait::before{background:#d9a441}
.leafme .showmore{border:0;background:none;padding:0;margin-top:14px;cursor:pointer;
  font-size:12px;color:var(--body);text-decoration:underline}
.leafme .showmore:hover{color:var(--ink)}

/* ---- Prompt boxes ---- */
.leafme .prompt-box{display:flex;align-items:center;gap:18px;border:1px dashed var(--dash);
  background:var(--recessed);border-radius:12px;padding:18px 20px;margin-top:22px}
.leafme .prompt-box.tight{margin-top:12px}
.leafme .prompt-body{flex:1 1 auto;min-width:0}
.leafme .prompt-h{font-family:var(--serif);font-size:19px;line-height:1.25;color:var(--ink)}
.leafme .prompt-h.sm{font-size:17px}
.leafme .prompt-p{font-size:12px;line-height:1.5;color:var(--body);margin-top:4px}
.leafme .prompt-box .btn{flex:none;font-size:12px;padding:11px 17px}
.leafme .cq{border:1px dashed var(--dash);border-radius:12px;padding:20px 22px;margin-top:22px;background:var(--paper)}
.leafme .cq-top{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.leafme .cq-back{border:0;background:none;padding:0 4px;cursor:pointer;font-size:16px;color:var(--muted);line-height:1}
.leafme .cq-back:hover{color:var(--ink)}
.leafme .cq-h{font-family:var(--serif);font-size:19px;line-height:1.25;color:var(--ink)}
.leafme .cq-sub{font-size:12px;color:var(--muted);margin-top:4px;line-height:1.5}
.leafme .cq-p,.leafme .cq-lead{font-size:12.5px;line-height:1.55;color:var(--body);margin-top:8px}
.leafme .cq-opts{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.leafme .cq-opt{font:inherit;font-size:12.5px;padding:10px 15px;border:1px solid var(--edge);border-radius:999px;background:var(--paper);color:var(--ink);cursor:pointer}
.leafme .cq-opt:hover{border-color:var(--ink)}
.leafme .cq-opt:disabled{opacity:.5;cursor:default}
.leafme .cq-cta{margin-top:14px;display:inline-flex}
.leafme .cq-rows{margin-top:12px;display:flex;flex-direction:column}
.leafme .cq-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--edge)}
.leafme .cq-row-t{font-size:13.5px;color:var(--ink)}
.leafme .cq-row-s{font-size:11.5px;color:var(--muted);margin-top:2px}
.leafme .cq-rename{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.leafme .cq-input{font:inherit;font-family:var(--serif);font-size:18px;padding:6px 10px;border:1px solid var(--edge);border-radius:8px;min-width:220px;flex:1}
.leafme .cq-bar{display:flex;gap:8px;margin-top:14px}
.leafme .cq-prompt{font:inherit;font-size:13px;padding:12px 14px;border:1px solid var(--edge);border-radius:10px;flex:1;min-width:0;background:var(--paper);color:var(--ink)}
.leafme .cq-prompt:focus{outline:none;border-color:var(--ink)}
.leafme .cq-bar .btn{flex:none;font-size:12px;padding:11px 17px}
.leafme .cq-hint{font-size:11px;color:var(--muted);margin-top:12px;letter-spacing:.02em}
.leafme .cq-pills{display:flex;flex-wrap:wrap;gap:7px;margin-top:8px}
.leafme .cq-pill{font:inherit;font-size:12px;padding:8px 13px;border:1px solid var(--edge);border-radius:999px;background:var(--paper);color:var(--body);cursor:pointer;white-space:nowrap}
.leafme .cq-pill:hover{border-color:var(--ink);color:var(--ink)}
.leafme .cq-pill.on{border-color:var(--ink);color:var(--ink);background:var(--recessed)}
.leafme .cq-pill.skel{width:104px;height:33px;border-style:dashed;opacity:.5;cursor:default}
.leafme .cq-done-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.leafme .cq-url{font-family:var(--mono);font-size:11.5px;color:var(--muted);margin-top:10px;
  padding:9px 11px;border:1px solid var(--edge);border-radius:8px;background:var(--recessed);
  overflow-wrap:anywhere}
.leafme .cq-planlink{margin-top:12px;display:inline-block}
@media (max-width:760px){
  .leafme .cq-bar{display:block}
  .leafme .cq-bar .btn{width:100%;margin-top:8px;padding:13px 0}
  .leafme .cq-prompt{width:100%}
  .leafme .cq-done-acts .btn{width:100%}
}

/* ---- Right rail ---- */
.leafme .rail{margin-bottom:24px}
.leafme .rail .eyebrow{display:block;margin-bottom:10px}
.leafme .rail-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.leafme .rail-head .eyebrow{margin-bottom:3px}
.leafme .rail-sub{font-size:10.5px;color:var(--muted);margin-bottom:9px}

/* Maps (restored from the original handoff design) */
.leafme .lm-map{position:relative;border:1px solid var(--rule);border-radius:11px;
  overflow:hidden;background:var(--paper)}
.leafme .lm-map-canvas{position:absolute;inset:0}
.leafme .lm-map.rail{height:232px}
.leafme .lm-map.mini{height:150px;margin-top:12px;cursor:pointer}
.leafme .lm-map.mini:focus-visible{outline:2px solid var(--green);outline-offset:2px}
.leafme .hostcards{display:flex;flex-direction:column;gap:8px}
.leafme .hostcard{display:flex;gap:11px;align-items:center;background:var(--paper);
  border:1px solid var(--card);border-radius:10px;padding:10px}
.leafme .hostthumb{width:44px;height:44px;flex:none;border-radius:7px;object-fit:cover;display:block}
.leafme .hostthumb.ph{background:var(--hatch)}
.leafme .hostbody{flex:1 1 auto;min-width:0}
.leafme .hostcard-title{font-family:var(--serif);font-size:13.5px;line-height:1.25;font-weight:400;
  color:var(--ink);margin-top:2px}
.leafme .hostcard-when{font-size:11px;color:var(--muted)}
.leafme .hostcard-meta{display:flex;align-items:center;gap:8px;margin-top:3px;flex-wrap:wrap}
.leafme .urgent{font-size:10px;font-weight:500;color:var(--orange)}
.leafme .interest{font-size:10.5px;color:var(--body)}
.leafme .interest.on{color:var(--green)}
.leafme .hostact{flex:none;display:flex;align-items:center;gap:7px}
.leafme .hostbtn{flex:none;border:0;background:var(--green);color:#fff;font-size:11px;font-weight:500;
  padding:8px 10px;border-radius:7px;cursor:pointer}
.leafme .hostbtn:hover{background:#1b2b25}

.leafme .places{background:var(--paper);border:1px solid var(--card);border-radius:10px;overflow:hidden}
.leafme .place{display:flex;align-items:center;gap:10px;padding:9px 11px}
.leafme .place + .place{border-top:1px solid var(--line)}
.leafme .place.on{background:var(--green-tint)}
.leafme .place-text{flex:1 1 auto;min-width:0}
.leafme .place-n{font-size:12.5px;color:var(--ink)}
.leafme .place-s{font-size:10.5px;color:var(--muted)}
.leafme .pts{font-size:10.5px;font-weight:500;color:var(--green);background:var(--green-tint);border-radius:999px;padding:3px 9px;white-space:nowrap}
.leafme .pts-chip{font-size:11px;font-weight:500;color:var(--green);background:var(--green-tint);border:1px solid var(--card);border-radius:999px;padding:5px 11px;white-space:nowrap}
.leafme .pts-big{font-size:24px;font-weight:500;line-height:1.1}
.leafme .pts-bal{padding:12px 11px}
.leafme .pts-bar{height:3px;border-radius:2px;background:var(--line);margin-top:5px;overflow:hidden}
.leafme .pts-bar span{display:block;height:100%;background:var(--green)}
.leafme .pts-how{display:block}
.leafme .pts-how a{font-size:11px;color:var(--green);text-decoration:underline;text-underline-offset:2px}
.leafme .pts-host{display:block;margin-top:5px;text-align:right}
.leafme .pts-popup{margin-top:10px}
.leafme .pts-line{margin-top:6px}
.leafme .pts-line:empty{display:none}
/* Recap rows reuse the .place shell but carry a button, not a heart — the
   mobile rules below give .row-btn a top margin meant for the plan spine. */
.leafme .place .row-btn{flex:none;margin-top:0}
.leafme .place.on .place-s{color:var(--body)}
/* Photos carousel: one horizontally scrolling strip of square tiles. */
.leafme .pcar{margin-top:28px}
.leafme .pcar-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
.leafme .pcar-nav{display:flex;gap:6px}
.leafme .pcar-nav button{width:26px;height:26px;border-radius:999px;border:1px solid var(--edge-2);
  background:var(--paper);color:var(--ink);font-size:15px;line-height:1;cursor:pointer;padding:0}
.leafme .pcar-strip{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x proximity;
  scrollbar-width:none;-webkit-overflow-scrolling:touch}
.leafme .pcar-strip::-webkit-scrollbar{display:none}
.leafme .pcar-tile{position:relative;flex:none;width:148px;aspect-ratio:1;border-radius:10px;
  overflow:hidden;background:#f2f2f0;scroll-snap-align:start;display:block;color:#fff;text-decoration:none}
.leafme .pcar-tile img{width:100%;height:100%;object-fit:cover;display:block}
.leafme .pcar-more{position:absolute;top:7px;right:7px;padding:2px 7px;border-radius:999px;
  background:rgba(15,31,26,.7);font-size:11px;font-weight:600}
.leafme .pcar-cap{position:absolute;left:0;right:0;bottom:0;padding:22px 9px 8px;display:flex;
  flex-direction:column;gap:1px;background:linear-gradient(to top,rgba(15,31,26,.88),rgba(15,31,26,0));
  opacity:0;transition:opacity 120ms ease}
.leafme .pcar-tile:hover .pcar-cap,.leafme .pcar-tile:focus-visible .pcar-cap{opacity:1}
.leafme .pcar-name{font-size:12px;font-weight:600;line-height:1.25;display:-webkit-box;
  -webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.leafme .pcar-sub{font-size:10.5px;opacity:.85}
/* No hover on a touch screen: the name sits on each plan's first photo, and
   the arrows go — a finger scrolls the strip. */
@media (hover:none){
  .leafme .pcar-tile.first .pcar-cap{opacity:1}
  .leafme .pcar-nav{display:none}
  .leafme .pcar-tile{width:124px}
}
.leafme .heart-toggle{flex:none;width:28px;height:28px;display:flex;align-items:center;
  justify-content:center;border:1px solid var(--edge-2);background:var(--paper);color:var(--ink);
  border-radius:999px;cursor:pointer;padding:0;transition:background 120ms ease}
.leafme .heart-toggle.on{background:var(--green);border-color:var(--green);color:#fff}
.leafme .heart-toggle:disabled{cursor:default}

.leafme .cal-nav{display:flex;gap:6px}
.leafme .cal-arr{width:26px;height:26px;border-radius:50%;border:1px solid var(--edge);background:var(--paper);
  color:var(--ink);font-size:14px;line-height:1;cursor:pointer;padding:0;display:flex;align-items:center;justify-content:center}
.leafme .cal-arr:hover{background:var(--recessed)}
.leafme .cal-strip{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:6px;scrollbar-width:none}
.leafme .cal-strip::-webkit-scrollbar{display:none}
.leafme .cal-card{flex:none;width:176px;scroll-snap-align:start;background:var(--paper);border:1px solid var(--card);
  border-radius:10px;overflow:hidden;display:block}
.leafme .cal-card:hover{border-color:var(--edge)}
.leafme .cal-photo{display:block;width:100%;height:96px;object-fit:cover}
.leafme .cal-photo.ph{display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:500;color:var(--green)}
.leafme .cal-photo.sage{background:#dfe8e2}
.leafme .cal-photo.cream{background:#efe9dc}
.leafme .cal-card-b{padding:9px 10px 10px}
.leafme .cal-card-n{font-size:12.5px;line-height:1.3;height:32px;overflow:hidden;color:var(--ink)}
.leafme .cal-card-go{display:flex;justify-content:center;margin-top:9px}
.leafme .cals{display:flex;flex-direction:column;gap:1px}
.leafme .cal-row{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--line)}
.leafme .cal-row:last-child{border-bottom:1px solid var(--line)}
.leafme .cal-row:hover{background:rgba(0,0,0,.02)}
.leafme .cal-ava{width:24px;height:24px;flex:none;border-radius:5px;background:transparent;
  object-fit:contain;display:grid;place-items:center;font-size:11px;font-weight:600;color:var(--body)}
.leafme .cal-ava.ph{background:var(--fill)}
.leafme .cal-body{flex:1 1 auto;min-width:0}
.leafme .cal-n{font-size:12.5px;color:var(--ink)}
.leafme .cal-s{font-size:10.5px;color:var(--muted)}
.leafme .cal-s.urgent{color:var(--orange);font-size:10.5px;font-weight:400}
.leafme .cal-cta{font-size:11px;color:var(--body);white-space:nowrap}

.leafme .texts{margin-top:22px;padding:13px 14px;background:var(--paper);border:1px solid var(--card);
  border-radius:10px;display:flex;align-items:center;gap:12px}
.leafme .texts p{flex:1 1 auto;font-size:11.5px;line-height:1.45;color:var(--body)}
.leafme .texts.wrap{flex-direction:column;align-items:stretch}
.leafme .texts-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
.leafme .texts-plans{margin-top:12px;padding-top:12px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:8px}
.leafme .texts-cal{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:600;color:var(--ink)}
.leafme .texts-label{font-family:var(--mono);font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.leafme .texts-seg{display:inline-flex;padding:3px;border-radius:9px;background:var(--recessed);border:1px solid var(--line)}
.leafme .texts-seg button{border:0;background:none;font:inherit;font-size:12px;font-weight:600;color:var(--body);padding:5px 12px;border-radius:7px;cursor:pointer}
.leafme .texts-seg button.on{background:var(--paper);color:var(--ink);box-shadow:0 1px 2px rgba(0,0,0,.08)}
.leafme .texts-seg button:disabled{cursor:default}
.leafme .texts-seg button:disabled:not(.on){opacity:.45}
.leafme .texts-sub{font-size:11.5px;color:var(--body);text-align:left}
.leafme button.texts-sub{text-decoration:underline}
.leafme .texts-email{display:flex;flex-direction:column;gap:6px}
.leafme .texts-email-row{display:flex;gap:8px;align-items:center}
.leafme .texts-email-row .otp-in{margin-bottom:0;padding:8px 10px;font-size:14px}
.leafme .texts-email-row .btn{white-space:nowrap;flex:none}

/* ---- Modals ---- */
.leafme .modal-overlay{position:fixed;inset:0;z-index:60;background:rgba(23,21,15,.6);
  display:flex;align-items:center;justify-content:center;padding:16px}
.leafme .modal-card{position:relative;width:100%;max-width:520px;max-height:90vh;overflow-y:auto;
  background:var(--paper);border-radius:14px;animation:lmmodal .2s ease}
@keyframes lmmodal{from{transform:translateY(16px);opacity:.5}to{transform:none;opacity:1}}
/* Sticky so it stays reachable while the card scrolls; the negative bottom
   margin cancels its height so content still starts at the card's top. */
.leafme .modal-x{position:sticky;top:12px;display:block;margin:12px 12px -44px auto;z-index:2;width:32px;height:32px;border:0;
  border-radius:999px;background:rgba(255,255,255,.92);box-shadow:0 1px 4px rgba(0,0,0,.14);
  font-size:20px;line-height:1;cursor:pointer;color:var(--ink)}
.leafme .modal-img{width:100%;aspect-ratio:16/9;overflow:hidden;background:#f2f2f0;border-radius:14px 14px 0 0}
.leafme .modal-img img{width:100%;height:100%;object-fit:cover;display:block}
.leafme .modal-body{padding:22px 22px 28px}
.leafme .still-coming{background:var(--green-tint);border-bottom:1px solid var(--line);
  padding:18px 22px 16px;border-radius:14px 14px 0 0}
.leafme .still-coming-q{font-family:var(--serif);font-size:22px;line-height:1.15;color:var(--green);padding-right:40px}
.leafme .still-coming-sub{font-size:12.5px;line-height:1.45;color:var(--body);margin-top:4px;padding-right:40px}
.leafme .still-coming-actions{display:flex;gap:8px;margin-top:12px}
.leafme .still-coming-actions .btn{flex:1 1 0;padding:12px 0;font-size:12.5px}
.leafme .still-coming-actions .btn.primary{background:var(--green);border-color:var(--green)}
.leafme .still-coming-err{font-size:12px;color:var(--orange);margin-top:8px}
.leafme .still-coming + .modal-img{border-radius:0}
.leafme .modal-title{font-family:var(--serif);font-size:26px;line-height:1.15;font-weight:400;
  color:var(--ink);margin:4px 0 6px}
.leafme .modal-addr{font-size:12.5px;color:var(--body);margin-top:6px}
.leafme .modal-blurb{font-size:13px;line-height:1.55;color:var(--body);margin-top:8px}
.leafme .modal-links{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}
.leafme .probe-pop{max-width:420px}
.leafme .probe-thanks{font-family:var(--serif);font-style:italic;font-size:18px;color:var(--green);
  padding:24px 0;text-align:center}
.leafme .probe-undo{display:block;margin:10px auto 0;font-family:var(--sans);font-style:normal}
.leafme .popup-actions-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:stretch;margin-top:16px}
.leafme .popup-heart{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;padding:12px 13px;border:1.5px solid var(--green);background:var(--green);border-radius:8px;color:#fff;font-size:13px;font-weight:500;cursor:pointer;transition:background 120ms ease}
.leafme .popup-heart:hover{background:#1b2b25;border-color:#1b2b25}
.leafme .popup-heart:disabled{cursor:default}
.leafme .popup-host{background:#fff;color:var(--green);border:1.5px solid var(--green);flex:1 1 auto;font-weight:500}

/* ---- Thread ---- */
.leafme .thread{margin-top:18px;padding-top:14px;border-top:1px solid var(--line)}
.leafme .msg{display:flex;gap:11px;padding:9px 0}
.leafme .claim-note{flex-basis:100%;font-size:12px;color:var(--muted);line-height:1.35}
/* In the plan sheet the cancelled-ticket line sits beside "Get a ticket"
   rather than under it, so it adds no height and the chat and calendar
   buttons below stay above the fold. */
.leafme .hero-actions.flat .ticket-note{flex:1 1 0;min-width:0;align-self:center}
.leafme .msg:first-child{padding-top:0}
.leafme .mava{width:26px;height:26px;border-radius:999px;flex-shrink:0;background:#dce5dc;
  display:grid;place-items:center;font-family:var(--serif);font-size:12px;color:#2f5d43;position:relative}
.leafme .mava.unread::after{content:"";position:absolute;top:-1px;right:-1px;width:7px;height:7px;
  border-radius:999px;background:var(--green);border:1.5px solid var(--paper)}
.leafme .msg-b .t{font-size:11px;font-weight:500;color:var(--body);margin-bottom:3px}
.leafme .msg-b .p{font-size:13px;line-height:1.45;color:var(--ink)}
.leafme .msg-b .ago{font-size:11px;color:var(--muted);margin-top:3px}

/* ---- Loading / OTP ---- */
.leafme .lm-center{min-height:100vh;display:grid;place-items:center;padding:0 28px}
.leafme .lm-muted{font-size:13px;color:var(--muted)}
.leafme .lm-spin{width:22px;height:22px;border-radius:999px;border:2px solid var(--rule);
  border-top-color:var(--muted);animation:lmspin .8s linear infinite;display:inline-block}
@keyframes lmspin{to{transform:rotate(360deg)}}
.leafme .otp{min-height:100vh;display:grid;place-items:center;padding:0 24px}
.leafme .otp-card{width:100%;max-width:360px}
.leafme .otp-sub{font-size:13px;color:var(--body);margin-bottom:18px}
.leafme .otp-in{width:100%;border:1px solid var(--edge-2);border-radius:8px;padding:12px;
  font-family:var(--sans);font-size:16px;margin-bottom:12px}
.leafme .otp-in:focus{outline:2px solid var(--green);outline-offset:1px}
.leafme .otp-err{font-size:12px;color:var(--orange);margin-bottom:10px}

/* ==========================================================================
   Mobile (4a) — one scroll, no map, actions under the text, sticky CTA.
   ========================================================================== */
@media(max-width:1023px){
  .leafme .cols{flex-direction:column}
  /* Spec 4a: the mobile scroll carries no map — the modal's mini map stays. */
  .leafme .railmap{display:none}
  .leafme .colL{border-right:0;padding:18px 22px 0}
  .leafme .colR{width:100%;padding:8px 22px 120px;background:var(--paper)}
  .leafme .colL.solo{padding-bottom:32px}
}
@media(max-width:760px){
  .leafme .topbar-in{padding:8px 22px 12px;flex-wrap:wrap;gap:10px}
  .leafme .brand{margin-right:auto}
  .leafme .brand-logo{height:20px}
  /* Brand, points and avatar on top; the two actions get their own row. */
  .leafme .topbar-r{display:contents}
  .leafme .topbar-acts{order:3;width:100%}
  .leafme .topbar-acts .newmenu{flex:1 1 0}
  .leafme .topbar-acts .pill{width:100%;padding:11px 0;font-size:12.5px;text-align:center}
  .leafme .newmenu-pop{left:0;right:0;min-width:0}
  .leafme .pill{padding:9px 14px;font-size:11.5px}
  .leafme .who span{display:none}
  .leafme .ava{width:30px;height:30px;font-size:11.5px}
  .leafme .greet-wx{font-size:10.5px}
  .leafme .greet-h{font-size:24px}
  .leafme .greet{margin-bottom:18px}

  /* Hero: full-bleed photo on top, thumb-sized actions in one row */
  .leafme .hero-top{display:block;padding:0}
  .leafme .hero-top > .tile-link,.leafme .hero-top > .tile-wrap{display:block;width:100%}
  .leafme .tile.t-hero{width:100%;height:120px;border-radius:0;font-size:22px}
  .leafme .hero-text{padding:14px 14px 0}
  .leafme .hero-title{font-size:22px;line-height:1.15;margin:5px 0 4px}
  .leafme .hero-ctx{font-size:12px}
  .leafme .hero-status{font-size:11.5px}
  .leafme .hero-host{font-size:12px}
  .leafme .hero-intro{height:230px;padding:12px;margin-top:12px}
  .leafme .hero-actions{padding:13px 14px 14px;border-top:0;background:none;gap:8px;flex-wrap:wrap}
  .leafme .hero-actions .btn{flex:1 1 0;padding:14px 0;border-radius:9px;font-size:12.5px}
  .leafme .hero-actions .btn.chat{flex:none;width:46px;padding:14px 0}
  .leafme .hero-actions .chat-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .leafme .hero-actions .btn.text{flex-basis:100%;padding:10px 0 0;text-align:left;justify-content:flex-start}
  .leafme .hero-actions.flat{flex-wrap:wrap}
  .leafme .hero-actions.flat .ticket-note{flex:none;flex-basis:100%}
  .leafme .hero-actions.flat .btn{flex:1 1 40%}

  /* Rows: no thumbnail at this width; the action sits under the text */
  .leafme .row{gap:12px;padding:13px 0;flex-wrap:wrap}
  .leafme .row .tile-link,.leafme .row .tile-wrap{display:none}
  .leafme .row-date{width:34px}
  .leafme .row-date .d{font-size:17px}
  .leafme .row-date .m{font-size:8px}
  .leafme .row-cal{font-size:8.5px}
  .leafme .row-title{font-size:14.5px}
  .leafme .row-meta{font-size:11px}
  .leafme .row-act{align-self:stretch;flex-basis:calc(100% - 46px);order:3;margin-left:46px;margin-top:-2px}
  .leafme .row-btn{margin-top:9px;font-size:11.5px;padding:12px 16px;border-radius:8px}
  .leafme .row-text{flex-basis:calc(100% - 46px)}
  /* Crew rows stay on one line: icon, name and status, a small button. */
  /* Your plans: the button stays beside the plan, like Needs you's ✓ / ✕;
     a long label (a booking fee) wraps inside the button instead. */
  .leafme .row.plan-row{flex-wrap:nowrap;align-items:center}
  .leafme .plan-row .row-text{flex:1 1 auto;flex-basis:auto}
  .leafme .plan-row .row-act{flex:none;flex-basis:auto;order:0;margin:0;max-width:118px;align-self:center}
  .leafme .plan-row .row-btn{margin-top:0;padding:9px 12px;white-space:normal;text-align:center;line-height:1.25;justify-content:center}
  /* Needs you: no date column, so the buttons line up under the text. */
  .leafme .ny-row .row-text{flex-basis:100%}
  .leafme .ny-row .row-act{flex-basis:100%;margin-left:0}
  /* One button (Vote) or booking's ✓ / ✕: small enough to stay beside the text. */
  .leafme .ny-row.ny-inline{flex-wrap:nowrap}
  .leafme .ny-inline .row-text{flex:1 1 auto;flex-basis:auto}
  .leafme .ny-inline .row-act{flex:none;flex-basis:auto;align-self:center}
  .leafme .ny-inline .row-btn{margin-top:0;padding:9px 14px}
  .leafme .row.crew-row{flex-wrap:nowrap;align-items:center}
  .leafme .row.crew-row .crew-ico{width:40px;height:40px}
  .leafme .row.crew-row .row-text{flex:1 1 auto;flex-basis:auto;min-width:0}
  .leafme .row.crew-row .row-meta{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .leafme .row.crew-row .crew-faces>*:nth-child(n+3):not(.crew-faces-more){display:none}
  .leafme .row.crew-row .row-act{order:0;flex-basis:auto;margin:0;align-self:center}
  .leafme .row.crew-row .row-btn{margin-top:0;padding:9px 14px}

  /* Prompt boxes stack, buttons go full width */
  .leafme .prompt-box{display:block;padding:16px 16px 18px;margin-top:20px}
  .leafme .prompt-box.tight{display:flex;align-items:center;gap:12px;padding:15px 16px;margin-top:10px}
  .leafme .prompt-h{font-size:18px}
  .leafme .prompt-h.sm{font-size:16px}
  .leafme .prompt-p{font-size:11.5px}
  .leafme .prompt-p.sm{font-size:11px;line-height:1.45}
  .leafme .prompt-box > .btn{width:100%;margin-top:13px;padding:14px 0;border-radius:9px;font-size:12.5px}
  .leafme .prompt-box.tight > .btn{width:auto;margin-top:0;padding:12px 15px;border-radius:8px}

  /* Rail: full-width rows, 44px hit targets */
  .leafme .rail{margin-bottom:24px}
  .leafme .hostcard{border-radius:11px;padding:11px;gap:11px}
  .leafme .hostthumb{width:48px;height:48px;border-radius:8px}
  .leafme .hostcard-title{font-size:14px}
  .leafme .hostbtn{padding:12px;font-size:11.5px;border-radius:8px}
  .leafme .hostact{gap:8px}
  .leafme .places{border-radius:11px}
  .leafme .place{padding:11px 12px}
  .leafme .place-n{font-size:13.5px}
  .leafme .place-s{font-size:11px}
  .leafme .heart-toggle{width:44px;height:44px}
  .leafme .hostact .heart-toggle{width:40px;height:40px}
  .leafme .cal-row{padding:11px 0;gap:11px}
  .leafme .cal-ava{width:28px;height:28px;border-radius:6px}
  .leafme .cal-n{font-size:13px}
  .leafme .cal-cta{padding:12px 0 12px 12px}
  .leafme .texts{background:var(--recessed);margin-top:20px}
  .leafme .texts p{font-size:11px}
  .leafme .texts .btn{padding:12px 14px}

  /* Modals become bottom sheets */
  .leafme .modal-overlay{align-items:flex-end;padding:0}
  .leafme .modal-card{max-width:none;border-radius:16px 16px 0 0;max-height:88vh;max-height:88dvh}
  .leafme .modal-img{border-radius:16px 16px 0 0}
  .leafme .still-coming{border-radius:16px 16px 0 0}
  .leafme .modal-body{padding:18px 20px calc(24px + env(safe-area-inset-bottom))}
  .leafme .probe-pop{border-radius:20px 20px 0 0}
  .leafme .probe-pop .modal-img{aspect-ratio:5/2;max-height:160px;border-radius:20px 20px 0 0}
  .leafme .modal-links .btn{flex:1 1 40%;padding:13px 12px}
  .leafme .popup-actions-grid{gap:12px}
  .leafme .popup-heart{padding:13px 12px;border-radius:9px;font-size:12.5px}
  .leafme .popup-host{padding:13px 0;border-radius:9px;font-size:12.5px}
}
/* Series invite: below ~600px the answer moves under the text and the two
   buttons split the width, so neither is a corner tap. */
@media(max-width:600px){
  .leafme .sinv{padding:16px;gap:12px;margin:-14px 0 16px}
  .leafme .sinv-body{grid-template-columns:1fr;gap:14px}
  .leafme .sinv-title{font-size:20px}
  .leafme .sinv-meta{font-size:13.5px}
  .leafme .sinv-from{font-size:13px}
  .leafme .sinv-act{display:flex;gap:8px}
  .leafme .sinv-btn{flex:1 1 0;padding:13px 0;text-align:center}
  .leafme .sinv-btn.ghost{padding:12px 0}
  .leafme .sinv-toast{bottom:calc(16px + env(safe-area-inset-bottom))}
}
@media(prefers-reduced-motion:reduce){.leafme *{transition:none!important;animation:none!important}}
`;



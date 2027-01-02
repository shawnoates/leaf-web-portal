"use client";

import { priceLine } from "@/lib/externalEvents";
import { p2pMoney } from "@/lib/p2p";
import { collectAskLine } from "@/components/p2p/CollectAskFields";
import { useMemo, useState } from "react";
import { Calendar, Lock, Plus, Send } from "lucide-react";
import type { OrgAnalytics } from "@/components/analytics/types";
import { formatWallClockTime12h } from "@/lib/date-utils";
import {
  calculateHealthScore,
  getBandLabel,
  weakestPillars,
} from "@/lib/health-score";
import type {
  CalActivePlan,
  OrgDashboard,
  OrgDashboardCalendar,
  PaymentToConfirm,
  PlanPromotionRow,
  PromotionPlanSummary,
} from "./types";
import {
  buildRsvpCountIndex,
  paymentKey,
  rsvpCountForPerson,
  rsvpWindowLabel,
} from "./types";
import GaugeStat from "./GaugeStat";

const PAY_METHODS: Record<string, string> = { venmo: "Venmo", cashapp: "Cash App", paypal: "PayPal", zelle: "Zelle", applecash: "Apple Cash" };

// Home — the landing place of the redesigned dashboard. Leads with pending
// work (NEEDS YOU) above the schedule's 14-day timeline spine, with a right
// rail for recent photos. The goal: an admin landing here knows what to do in
// under five seconds.

const PLANS_MONTHLY_GOAL = 5;

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_FULL = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

interface DayBucket {
  date: Date;
  plans: CalActivePlan[];
}

function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function toDateInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Best day of week for this org, from analytics when loaded (paid tiers) or
 *  a client-side pass over the recent-RSVP list otherwise. Null when there is
 *  not enough signal to make a claim. Anchored to the day the plan HAPPENS
 *  (matching getPlanTimingHints in the composer) — never to the day the RSVP
 *  came in, which mostly mirrors when the org sends its links. */
function computeBestDay(
  analytics: OrgAnalytics | null,
  rsvps: OrgDashboard["rsvps"],
): { dayIndex: number; sharePct: number } | null {
  let counts: number[] | null = null;
  if (analytics?.whatsWorking?.weekdayDistribution?.length) {
    counts = new Array(7).fill(0);
    for (const d of analytics.whatsWorking.weekdayDistribution) {
      const idx = DAY_SHORT.findIndex((s) =>
        d.day.toLowerCase().startsWith(s.toLowerCase()),
      );
      if (idx >= 0) counts[idx] += d.value;
    }
  } else if (rsvps.length > 0) {
    counts = new Array(7).fill(0);
    for (const r of rsvps) {
      // planDate (event day) is the real anchor; r.date (RSVP creation) is
      // only a stand-in until the server deploy that ships planDate is live.
      const d = new Date(r.planDate ?? r.date);
      if (!isNaN(d.getTime())) counts[d.getDay()] += 1;
    }
  }
  if (!counts) return null;
  const total = counts.reduce((a, b) => a + b, 0);
  if (total < 5) return null;
  let best = 0;
  for (let i = 1; i < 7; i++) if (counts[i] > counts[best]) best = i;
  const sharePct = Math.round((counts[best] / total) * 100);
  if (sharePct < 25) return null;
  return { dayIndex: best, sharePct };
}

/** "Sat, Sep 20" in the plan's own zone; null when the date is missing. */
function promoDay(date: string | null, timezone: string | null): string | null {
  if (!date) return null;
  const d = new Date(date);
  if (isNaN(d.getTime())) return null;
  try {
    return d.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      ...(timezone ? { timeZone: timezone } : {}),
    });
  } catch {
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  }
}

function hostLine(plan: CalActivePlan): string {
  if (plan.leafHostState === "leaf_hosted")
    return `Leaf hosting${plan.leafHostPersona?.name ? ` · ${plan.leafHostPersona.name}` : ""}`;
  if (plan.leafHostState === "leaf_arranging") return "Leaf is arranging this";
  if (plan.awaitingHost) return "Needs a host · host cancelled";
  return `${plan.hostByline || plan.hostName} hosting`;
}

/** Month-over-month percentage change, or null when there is no last-month
 *  baseline to compare against (0 or the server field not deployed yet). */
function momDeltaPct(current: number, previous: number | undefined): number | null {
  if (previous == null || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}


function PlanCover({
  plan,
  className,
}: {
  plan: CalActivePlan;
  className: string;
}) {
  // Fall back to the placeholder when the URL 404s (hotlinked images go
  // stale), not just when it's missing. Keyed on the src so a new image retries.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return plan.image && failedSrc !== plan.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={plan.image}
      alt=""
      referrerPolicy="no-referrer"
      className={`${className} object-cover`}
      onError={() => setFailedSrc(plan.image)}
    />
  ) : (
    <div className={`${className} bg-zinc-100 flex items-center justify-center`}>
      <Calendar className="w-4 h-4 text-zinc-300" />
    </div>
  );
}

export default function HomeTab({
  dashboard,
  analytics,
  publishBanner,
  topSlot,
  railSlot,
  onNewPlan,
  onOpenPlan,
  onGoCommunity,
  onApproveHostRequest,
  onDeclineHostRequest,
  onEditHostRequest,
  onApproveRsvp,
  onDeclineRsvp,
  onApproveFollower,
  onRejectFollower,
  onNudgeToHost,
  onReengagementEdit,
  onDecidePromotion,
  onSharePlan,
  nudgedIds,
  isPaidTier,
  eventApprovalsCount,
  eventApprovalsHref,
  paymentsToConfirm = [],
  confirmingPayment = null,
  onConfirmPayment,
}: {
  dashboard: OrgDashboard;
  analytics: OrgAnalytics | null;
  publishBanner: string | null;
  /** Banners and cards the page owns (concierge entry, app-connect nudge,
   *  RSVP-limit warning) — rendered between the header and the counters. */
  topSlot?: React.ReactNode;
  /** Optional first card in the right rail. */
  railSlot?: React.ReactNode;
  onNewPlan: (prefillDate?: string) => void;
  onOpenPlan: (plan: CalActivePlan) => void;
  onGoCommunity: (segment?: "never") => void;
  onApproveHostRequest: (req: OrgDashboard["hostRequests"][number]) => void;
  onDeclineHostRequest: (req: OrgDashboard["hostRequests"][number]) => void;
  onEditHostRequest: (req: OrgDashboard["hostRequests"][number]) => void;
  onApproveRsvp: (req: OrgDashboard["pendingRsvpRequests"][number]) => void;
  onDeclineRsvp: (req: OrgDashboard["pendingRsvpRequests"][number]) => void;
  onApproveFollower: (pf: OrgDashboard["pendingFollowers"][number]) => void;
  onRejectFollower: (pf: OrgDashboard["pendingFollowers"][number]) => void;
  onNudgeToHost?: (
    hostCandidate: NonNullable<OrgDashboardCalendar["host_candidate"]>,
    calendarId: string,
  ) => void;
  onReengagementEdit?: (
    reengagement: NonNullable<OrgDashboardCalendar["reengagement"]>,
    calendarId: string,
  ) => void;
  /** Cross-promotion: another community wants to share a plan with one of
   *  ours — Add / Skip. */
  onDecidePromotion?: (promo: PlanPromotionRow, accept: boolean) => void;
  /** Cross-promotion: open the share sheet for an under-attended plan. */
  onSharePlan?: (plan: PromotionPlanSummary, calendarId: string) => void;
  /** Membership ids already nudged this session — their prompt card drops out. */
  nudgedIds?: Set<string>;
  /** Both nudge cards send an SMS, which is paid-only. The handlers already
   *  open the upgrade modal; this just puts a lock on the button so free
   *  owners can see the gate before they click it. */
  isPaidTier?: boolean;
  eventApprovalsCount: number;
  eventApprovalsHref: string;
  /** People who say they paid the viewer back, waiting on a yes. */
  paymentsToConfirm?: PaymentToConfirm[];
  /** paymentKey of the one being saved. */
  confirmingPayment?: string | null;
  onConfirmPayment?: (payment: PaymentToConfirm) => void;
}) {
  const allPlans = useMemo(() => {
    // A plan cross-promoted to a sibling calendar appears under both; the
    // timeline shows it once, preferring the row that isn't the promoted copy.
    const byId = new Map<string, CalActivePlan>();
    for (const p of dashboard.calendars.flatMap((c) => c.activePlans || [])) {
      const prev = byId.get(p.objectId);
      if (!prev || (prev.promotedFrom && !p.promotedFrom)) byId.set(p.objectId, p);
    }
    return [...byId.values()].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [dashboard.calendars]);

  const days: DayBucket[] = useMemo(() => {
    const byDay = new Map<string, CalActivePlan[]>();
    for (const p of allPlans) {
      const d = new Date(p.date);
      if (isNaN(d.getTime())) continue;
      const key = localDayKey(d);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key)!.push(p);
    }
    const out: DayBucket[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = 0; i < 14; i++) {
      const date = new Date(today);
      date.setDate(today.getDate() + i);
      out.push({ date, plans: byDay.get(localDayKey(date)) || [] });
    }
    return out;
  }, [allPlans]);

  const bestDay = useMemo(
    () => computeBestDay(analytics, dashboard.rsvps),
    [analytics, dashboard.rsvps],
  );

  const rsvpIndex = useMemo(
    () => buildRsvpCountIndex(dashboard.rsvps),
    [dashboard.rsvps],
  );
  const neverRsvpd = useMemo(
    () =>
      dashboard.followers.filter(
        (f) => rsvpCountForPerson(rsvpIndex, f, f.calendarId) === 0,
      ).length,
    [dashboard.followers, rsvpIndex],
  );

  // Stat tiles: this-calendar-month counts, each with a month-over-month
  // delta from the server's last-month counterparts. Plans and new followers
  // fall back to client-side counts (upcoming plans only / the follower list)
  // until the getOrgDashboard deploy that computes them is live.
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const nextMonthStart = new Date(monthStart);
  nextMonthStart.setMonth(nextMonthStart.getMonth() + 1);
  const inThisMonth = (raw: string) => {
    const d = new Date(raw);
    return !isNaN(d.getTime()) && d >= monthStart && d < nextMonthStart;
  };
  const plansThisMonth =
    dashboard.plansThisMonth ?? allPlans.filter((p) => inThisMonth(p.date)).length;
  const newFollowersThisMonth =
    dashboard.newFollowersThisMonth ??
    dashboard.followers.filter((f) => inThisMonth(f.joinedAt)).length;
  const plansDelta = momDeltaPct(plansThisMonth, dashboard.plansLastMonth);
  const rsvpsDelta = momDeltaPct(dashboard.rsvpsThisMonth, dashboard.rsvpsLastMonth);

  // Gauge references. Plans fills against a fixed monthly goal; followers and
  // RSVPs have no goal, so they fill against last month's number (with a floor)
  // — which makes the arc read as "ahead of / behind where you were".
  const followerScale = Math.max(
    5,
    Math.round((dashboard.newFollowersLastMonth ?? 0) * 1.5),
  );
  const rsvpScale = Math.max(10, Math.round(dashboard.rsvpsLastMonth ?? 0));

  const today = new Date();
  const title = today.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  const emptyDayPrompt = (date: Date) =>
    bestDay && date.getDay() === bestDay.dayIndex;

  const promptSentence = bestDay
    ? `${DAY_FULL[bestDay.dayIndex]}s drive ${bestDay.sharePct}% of your RSVPs`
    : "";

  const healthScoreResult = useMemo(
    () => calculateHealthScore(dashboard),
    [dashboard],
  );

  /** The health score's action layer. The owner never sees the six pillars —
   *  they see the score, and one card naming the fact behind whichever pillar
   *  is costing them the most points. Acting on it moves the number.
   *
   *  Returns null when there's nothing honest to say: while warming up, when
   *  the weakest pillar has no fix we can offer, or when an existing row
   *  already puts the same action in front of them. */
  const pillarPrompt = useMemo((): {
    title: string;
    detail: string;
    cta: string;
    onClick: () => void;
  } | null => {
    const [weakest] = weakestPillars(healthScoreResult);
    if (!weakest) return null;
    const f = healthScoreResult.facts;

    switch (weakest) {
      case "breadth": {
        if (f.topDecileCount < 1 || f.topDecileShare < 0.3) return null;
        return {
          title: `${f.topDecileCount} ${f.topDecileCount === 1 ? "person accounts" : "people account"} for ${Math.round(f.topDecileShare * 100)}% of your RSVPs`,
          detail: "Your regulars are carrying it — widen who shows up",
          cta: "See who's quiet",
          onClick: () => onGoCommunity("never"),
        };
      }
      case "participation": {
        // The never-RSVP'd row already sends them to the same place.
        if (neverRsvpd > 0) return null;
        return {
          title: `${f.engagedCount} of ${f.reach} followers RSVP'd in the last 90 days`,
          detail: "Reach out to the ones who haven't",
          cta: "See them",
          onClick: () => onGoCommunity(),
        };
      }
      case "retention": {
        if (f.engagedCount < 5) return null;
        return {
          title: `Only ${Math.round(f.repeatRate * 100)}% of your RSVPers came back for a second plan`,
          detail: "First-timers aren't turning into regulars",
          cta: "See them",
          onClick: () => onGoCommunity(),
        };
      }
      case "activity": {
        return {
          title:
            f.plansThisMonth === 0
              ? "Nothing on the calendar this month"
              : `${f.plansThisMonth} plan${f.plansThisMonth === 1 ? "" : "s"} this month, below your goal of ${PLANS_MONTHLY_GOAL}`,
          detail: "A quiet calendar is the fastest way to lose a community",
          cta: "New plan",
          onClick: () => onNewPlan(),
        };
      }
      case "memberLed": {
        if (f.communityHostedPlans == null) return null;
        // A host-ask card for this calendar already covers it, with a named
        // person attached — strictly better than this generic nudge. Match the
        // row loop's `hidePlanIdeas` filter, or a suppressed host_candidate
        // silently swallows this nudge and NEEDS YOU shows neither.
        if (dashboard.calendars.some((c) => c.host_candidate && !c.hidePlanIdeas))
          return null;
        return {
          title:
            f.distinctHosts === 0
              ? `You're hosting all ${f.communityHostedPlans} upcoming plan${f.communityHostedPlans === 1 ? "" : "s"}`
              : `${f.distinctHosts} member${f.distinctHosts === 1 ? "" : "s"} host${f.distinctHosts === 1 ? "s" : ""} alongside you`,
          detail: "Communities that last have more than one host",
          cta: "Find a host",
          onClick: () => onGoCommunity(),
        };
      }
      // Attendance has no owner-facing fix while we can't collect it.
      case "followThrough":
        return null;
      default:
        return null;
    }
  }, [healthScoreResult, neverRsvpd, dashboard.calendars, onGoCommunity, onNewPlan]);

  // ── NEEDS YOU rows ────────────────────────────────────────────────────
  const needsYouRows: React.ReactNode[] = [];

  // Host-ask prompts — one per calendar, and only for calendars that show
  // plan ideas (the server enforces the same rule; the client check keeps a
  // calendar whose owner just switched suggestions off from being asked to
  // recruit a host for an idea its Suggested Plans tab no longer lists). Host
  // asks come first: a plan with no host is a harder problem than a plan with
  // no guest.
  for (const calendar of dashboard.calendars) {
    const hc = calendar.host_candidate;
    if (!hc || calendar.hidePlanIdeas) continue;
    if (nudgedIds?.has(hc.candidate_user.membership_id)) continue;
    needsYouRows.push(
      <div
        key={`host-candidate-${calendar.objectId}`}
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            {hc.candidate_user.name} could host {hc.idea.title}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {hc.reason}
            {dashboard.calendars.length > 1 ? ` · ${calendar.name}` : ""}
          </p>
        </div>
        <button
          onClick={() => onNudgeToHost?.(hc, calendar.objectId)}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors shrink-0"
        >
          {!isPaidTier && <Lock className="w-3.5 h-3.5" />}
          Ask {hc.candidate_user.name.trim().split(/\s+/)[0]}
        </button>
      </div>,
    );
  }

  // Re-engagement prompts — one per calendar: invite someone who hasn't been
  // to anything to the soonest upcoming plan.
  for (const calendar of dashboard.calendars) {
    const re = calendar.reengagement;
    if (!re || nudgedIds?.has(re.target_user.membership_id)) continue;
    const planDay = re.plan.date
      ? new Date(re.plan.date).toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
        })
      : null;
    needsYouRows.push(
      <div
        key={`reengagement-${calendar.objectId}`}
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            Invite {re.target_user.name} to {re.plan.title}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {/* Server-computed off its own PAST_WINDOW_MS (365d) — a different,
                wider window than the RSVP tallies elsewhere on the dashboard,
                so this one says "past year", not "last 90 days". */}
            {re.never_rsvpd
              ? "No RSVPs in the past year"
              : "Hasn't RSVP'd to this one"}
            {planDay ? ` · ${planDay}` : ""}
            {dashboard.calendars.length > 1 ? ` · ${calendar.name}` : ""}
          </p>
        </div>
        <button
          onClick={() => onReengagementEdit?.(re, calendar.objectId)}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors shrink-0"
        >
          {!isPaidTier && <Lock className="w-3.5 h-3.5" />}
          Draft invite
        </button>
      </div>,
    );
  }

  // Cross-promotion — incoming: another community wants to share a plan with
  // one of ours. One tap adds it to our page and digest; their host runs it.
  for (const promo of dashboard.incoming_promotions ?? []) {
    const day = promoDay(promo.plan.date, promo.plan.timezone);
    const src = promo.source_calendar;
    needsYouRows.push(
      <div
        key={`promo-in-${promo.promotion_id}`}
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            {src?.name || "A nearby community"} wants to cross-promote {promo.plan.title}
            {dashboard.calendars.length > 1 && promo.target_calendar?.name ? ` to ${promo.target_calendar.name}` : ""}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {[
              day,
              promo.plan.venue_name,
              src ? `${src.follower_count} follower${src.follower_count === 1 ? "" : "s"} on ${src.name}` : null,
            ].filter(Boolean).join(" · ")}
          </p>
          {promo.plan.money_line && (
            <p className="text-[12px] text-amber-900 bg-amber-50 rounded-lg px-2.5 py-1.5 mt-1.5 leading-relaxed">
              <b>Collects money.</b> {promo.plan.money_line}
            </p>
          )}
          {promo.note && (
            <p className="text-[12px] text-zinc-600 leading-relaxed mt-1.5 line-clamp-2">“{promo.note}”</p>
          )}
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => onDecidePromotion?.(promo, true)}
            className="px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors"
          >
            Add
          </button>
          <button
            onClick={() => onDecidePromotion?.(promo, false)}
            className="px-3.5 py-1.5 min-h-[30px] text-zinc-500 rounded-full text-xs font-medium hover:text-red-700 transition-colors"
          >
            Skip
          </button>
        </div>
      </div>,
    );
  }

  // Cross-promotion — outgoing candidate: an under-attended plan with room to
  // grow and communities to grow into.
  for (const calendar of dashboard.calendars) {
    const pc = calendar.promotion_candidate;
    if (!pc || !onSharePlan) continue;
    const reach = pc.nearby_count + pc.partner_count + pc.sibling_count;
    if (reach <= 0) continue;
    needsYouRows.push(
      <div
        key={`promo-out-${pc.plan.objectId}`}
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            {pc.plan.title} has {pc.plan.rsvp_count} RSVP{pc.plan.rsvp_count === 1 ? "" : "s"}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Cross-promote it to {reach} {reach === 1 ? "community" : "communities"} nearby
            {promoDay(pc.plan.date, pc.plan.timezone) ? ` · ${promoDay(pc.plan.date, pc.plan.timezone)}` : ""}
            {dashboard.calendars.length > 1 ? ` · ${calendar.name}` : ""}
          </p>
        </div>
        <button
          onClick={() => onSharePlan(pc.plan, calendar.objectId)}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          Cross-promote
        </button>
      </div>,
    );
  }

  for (const req of dashboard.hostRequests) {
    needsYouRows.push(
      <div
        key={`host-${req.planId}`}
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            {req.title} — <span className="text-amber-700">{req.external ? "event plan request" : "host request"}</span>
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {req.requesterName}
            {req.requestedDate &&
              ` · ${new Date(req.requestedDate).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}`}
            {req.calendarName && ` · ${req.calendarName}`}
          </p>
          {/* Collecting is approved with the plan, so the price is on the card. */}
          {collectAskLine(req.requestedP2p) && (
            <p className="text-[11px] text-emerald-800 mt-0.5">
              {collectAskLine(req.requestedP2p)}, paid to {req.requesterName}
            </p>
          )}
          {req.requestedTicketSeating?.mode === "own" && (
            <p className="text-[11px] text-zinc-600 mt-0.5">
              Each buys their own{req.requestedTicketSeating.section ? `, near Section ${req.requestedTicketSeating.section}` : ""}
            </p>
          )}
          {/* A swapped venue is the part of a request most worth a second look,
              and it used to be invisible until the owner opened Edit. Keeping
              the suggested venue is the quiet case, so it stays unemphasized. */}
          {/* Proposed from a ticketed event: where it's sold and the event
              page, so the organizer can check it before approving. Date and
              venue follow the event once it's a plan. */}
          {req.external && (
            <p className="text-[11px] text-zinc-700 mt-0.5 flex items-center gap-1 flex-wrap">
              <span className="font-medium">🎟 Tickets on {req.external.sourceLabel}</span>
              {priceLine(req.external) && <span className="text-zinc-500">· {priceLine(req.external)}</span>}
              {req.external.ticketUrl && (
                <a href={req.external.ticketUrl} target="_blank" rel="noopener noreferrer" className="text-zinc-900 underline underline-offset-2">
                  · See the event ↗
                </a>
              )}
            </p>
          )}
          {req.requestedVenue?.name && (
            <p className="text-[11px] text-zinc-500 mt-0.5">
              {req.requestedVenue.name}
              {/* The origin flag only exists on a server new enough to send it.
                  The portal auto-deploys while the server needs a manual
                  release, so this WILL render against an older server for a
                  while — and defaulting the flag to false would label every
                  request "your suggested venue", including the swaps this is
                  meant to surface. Undefined means "don't know", so say
                  nothing rather than something wrong. */}
              {req.external ? (
                <span className="text-zinc-400"> · from {req.external.sourceLabel}</span>
              ) : req.requesterChoseVenue === true && (
                <span className="text-amber-700"> · their venue</span>
              )}
              {req.requesterChoseVenue === false && (
                <span className="text-zinc-400"> · your suggested venue</span>
              )}
            </p>
          )}
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => onApproveHostRequest(req)}
            className="px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors"
          >
            Approve
          </button>
          <button
            onClick={() => onEditHostRequest(req)}
            className="px-3.5 py-1.5 min-h-[30px] border border-zinc-300 text-zinc-900 rounded-full text-xs font-medium hover:bg-zinc-50 transition-colors"
          >
            Edit
          </button>
          <button
            onClick={() => onDeclineHostRequest(req)}
            className="px-3.5 py-1.5 min-h-[30px] text-zinc-500 rounded-full text-xs font-medium hover:text-red-700 transition-colors"
          >
            Decline
          </button>
        </div>
      </div>,
    );
  }
  // Change requests from hosts who can't edit from the app. Opening the plan
  // shows the note above the title with Edit / Dismiss.
  for (const calendar of dashboard.calendars) {
    for (const plan of calendar.activePlans ?? []) {
      const cr = plan.changeRequest;
      if (!cr) continue;
      needsYouRows.push(
        <div
          key={`change-request-${plan.objectId}`}
          className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
        >
          <div className="flex-1 min-w-[180px]">
            <p className="text-[13px] font-medium text-zinc-900">
              {plan.title} — <span className="text-amber-700">change requested</span>
            </p>
            <p className="text-[11px] text-zinc-500 mt-0.5 line-clamp-2">
              {cr.requestedByName}: &ldquo;{cr.note}&rdquo;
              {dashboard.calendars.length > 1 ? ` · ${calendar.name}` : ""}
            </p>
          </div>
          <button
            onClick={() => onOpenPlan(plan)}
            className="px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors shrink-0"
          >
            Open plan
          </button>
        </div>,
      );
    }
  }
  for (const req of dashboard.pendingRsvpRequests) {
    needsYouRows.push(
      <div
        key={`rsvp-${req.notificationId}`}
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            {req.name} wants to attend {req.planTitle}
          </p>
          {req.rsvpNote && (
            <p className="text-[11px] text-zinc-500 mt-0.5 italic truncate">
              &ldquo;{req.rsvpNote}&rdquo;
            </p>
          )}
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => onApproveRsvp(req)}
            className="px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors"
          >
            Approve
          </button>
          <button
            onClick={() => onDeclineRsvp(req)}
            className="px-3.5 py-1.5 min-h-[30px] border border-zinc-300 text-zinc-900 rounded-full text-xs font-medium hover:bg-zinc-50 transition-colors"
          >
            Decline
          </button>
        </div>
      </div>,
    );
  }
  for (const pay of paymentsToConfirm) {
    const key = paymentKey(pay);
    const method = pay.method ? PAY_METHODS[pay.method] : null;
    // Where "it never arrived" gets sorted out: the bill, or the plan's Payments page.
    const bill = pay.kind === "bill" ? new URL(pay.url) : null;
    const href = bill ? `${bill.pathname}${bill.search}#paid` : `/pay/${pay.planId}`;
    needsYouRows.push(
      <div
        key={`payment-${key}`}
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            {pay.name} says they paid you {p2pMoney(pay.amountCents)}
            {method ? ` on ${method}` : ""}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">{pay.title}</p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => onConfirmPayment?.(pay)}
            disabled={confirmingPayment !== null}
            className="px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors disabled:opacity-50"
          >
            {confirmingPayment === key ? "Saving…" : "Got it"}
          </button>
          <a
            href={href}
            className="px-3.5 py-1.5 min-h-[30px] border border-zinc-300 text-zinc-900 rounded-full text-xs font-medium hover:bg-zinc-50 transition-colors inline-flex items-center"
          >
            {bill ? "See the bill" : "Payments"}
          </a>
        </div>
      </div>,
    );
  }
  for (const pf of dashboard.pendingFollowers) {
    needsYouRows.push(
      <div
        key={`pf-${pf.membershipId}`}
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            {pf.name} asked to follow
            {pf.calendarName ? ` ${pf.calendarName}` : ""}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Requested {new Date(pf.requestedAt).toLocaleDateString()}
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => onApproveFollower(pf)}
            className="px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors"
          >
            Approve
          </button>
          <button
            onClick={() => onRejectFollower(pf)}
            className="px-3.5 py-1.5 min-h-[30px] border border-zinc-300 text-zinc-900 rounded-full text-xs font-medium hover:bg-zinc-50 transition-colors"
          >
            Reject
          </button>
        </div>
      </div>,
    );
  }
  if (eventApprovalsCount > 0) {
    needsYouRows.push(
      <div
        key="event-approvals"
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            {eventApprovalsCount} business event{" "}
            {eventApprovalsCount === 1 ? "request" : "requests"} awaiting review
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            From nearby businesses that want on your calendar
          </p>
        </div>
        <a
          href={eventApprovalsHref}
          className="px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors shrink-0 inline-flex items-center"
        >
          Review
        </a>
      </div>,
    );
  }
  if (neverRsvpd > 0) {
    needsYouRows.push(
      <div
        key="never-rsvpd"
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            {neverRsvpd} follower{neverRsvpd === 1 ? " hasn't " : "s haven't "}
            RSVP&apos;d in {rsvpWindowLabel(dashboard)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            See who they are and reach out
          </p>
        </div>
        <button
          onClick={() => onGoCommunity("never")}
          className="px-3.5 py-1.5 min-h-[30px] border border-zinc-300 text-zinc-900 rounded-full text-xs font-medium hover:bg-zinc-50 transition-colors shrink-0"
        >
          See them
        </button>
      </div>,
    );
  }

  // The health score's action layer, last because it's the only row that
  // isn't time-sensitive — everything above it is someone waiting on a reply.
  if (pillarPrompt) {
    needsYouRows.push(
      <div
        key="pillar-prompt"
        className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-[18px] border-b border-zinc-100 last:border-b-0"
      >
        <div className="flex-1 min-w-[180px]">
          <p className="text-[13px] font-medium text-zinc-900">
            {pillarPrompt.title}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {pillarPrompt.detail}
          </p>
        </div>
        <button
          onClick={pillarPrompt.onClick}
          className="px-3.5 py-1.5 min-h-[30px] border border-zinc-300 text-zinc-900 rounded-full text-xs font-medium hover:bg-zinc-50 transition-colors shrink-0"
        >
          {pillarPrompt.cta}
        </button>
      </div>,
    );
  }

  // ── Spine entries (14 days, quiet stretches collapsed) ────────────────
  const spineEntries: React.ReactNode[] = [];
  {
    let i = 0;
    while (i < days.length) {
      const day = days[i];
      const isLast = i === days.length - 1;
      const dateLabel = day.date.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
      if (day.plans.length > 0) {
        spineEntries.push(
          <div
            key={localDayKey(day.date)}
            className={`relative border-l-2 border-zinc-900 pl-4 sm:pl-5 ${isLast ? "" : "pb-5"}`}
          >
            <span className="absolute -left-[7px] top-[3px] w-3 h-3 rounded-full bg-zinc-900" />
            <div className="sm:flex sm:gap-[18px]">
              <div className="sm:w-[92px] shrink-0">
                <p className="text-sm font-semibold text-zinc-900">
                  {dateLabel}
                </p>
                {i === 1 && (
                  <p className="text-[11px] text-zinc-400">Tomorrow</p>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2 mt-2 sm:mt-0">
                {day.plans.map((plan) => (
                  <button
                    key={plan.objectId}
                    onClick={() => onOpenPlan(plan)}
                    className="w-full text-left border border-zinc-200 rounded-xl p-3 flex gap-3 items-center hover:bg-zinc-50 transition-colors"
                  >
                    <PlanCover
                      plan={plan}
                      className="w-14 h-[42px] rounded-[7px] shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-zinc-900 truncate">
                        {plan.title}
                      </p>
                      <p className="text-xs text-zinc-500 mt-0.5 truncate">
                        {plan.time
                          ? `${formatWallClockTime12h(plan.time)} · `
                          : ""}
                        {hostLine(plan)} ·{" "}
                        {plan.isPoll
                          ? `${plan.pollVoteCount ?? 0} votes`
                          : `${plan.rsvpCount} going`}
                        {!plan.isPoll && (plan.waitlistCount ?? 0) > 0 && (
                          <span className="text-zinc-700"> · {plan.waitlistCount} waiting</span>
                        )}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>,
        );
        i++;
      } else if (emptyDayPrompt(day.date)) {
        spineEntries.push(
          <div
            key={localDayKey(day.date)}
            className={`relative border-l-2 border-leaf-300 pl-4 sm:pl-5 ${isLast ? "" : "pb-5"}`}
          >
            <span className="absolute -left-[7px] top-[3px] w-3 h-3 rounded-full bg-white border-2 border-leaf-600" />
            <div className="sm:flex sm:gap-[18px]">
              <div className="sm:w-[92px] shrink-0">
                <p className="text-sm font-semibold text-leaf-800">
                  {dateLabel}
                </p>
                <p className="text-[11px] text-leaf-700">Empty</p>
              </div>
              <div className="flex-1 min-w-0 mt-2 sm:mt-0">
                <div className="border border-dashed border-leaf-300 bg-leaf-50 rounded-xl p-3.5 flex flex-wrap gap-3 items-center">
                  <div className="flex-1 min-w-[160px]">
                    <p className="text-sm font-medium text-leaf-800">
                      Your best day of the week is unbooked
                    </p>
                    <p className="text-xs text-leaf-700 mt-0.5">
                      {promptSentence}
                    </p>
                  </div>
                  <button
                    onClick={() => onNewPlan(toDateInputValue(day.date))}
                    className="px-4 py-1.5 min-h-[30px] bg-leaf-700 text-white rounded-full text-xs font-medium hover:bg-leaf-800 transition-colors"
                  >
                    Fill it
                  </button>
                </div>
              </div>
            </div>
          </div>,
        );
        i++;
      } else {
        // Collapse a run of consecutive quiet days into one row.
        let j = i;
        while (
          j < days.length &&
          days[j].plans.length === 0 &&
          !emptyDayPrompt(days[j].date)
        )
          j++;
        const from = days[i].date;
        const to = days[j - 1].date;
        const label =
          i === j - 1
            ? from.toLocaleDateString("en-US", { weekday: "short", day: "numeric" })
            : `${from.toLocaleDateString("en-US", { weekday: "short", day: "numeric" })} – ${to.toLocaleDateString("en-US", { weekday: "short", day: "numeric" })}`;
        const lastRun = j >= days.length;
        spineEntries.push(
          <div
            key={`quiet-${localDayKey(from)}`}
            className={`relative border-l-2 border-zinc-100 pl-4 sm:pl-5 ${lastRun ? "" : "pb-5"}`}
          >
            <span className="absolute -left-[6px] top-[5px] w-2.5 h-2.5 rounded-full bg-zinc-200" />
            <div className="sm:flex sm:gap-[18px]">
              <div className="sm:w-[92px] shrink-0">
                <p className="text-[13px] font-medium text-zinc-400">{label}</p>
              </div>
              <p className="flex-1 text-xs text-zinc-400 pt-0.5">
                Quiet stretch · nothing scheduled
              </p>
            </div>
          </div>,
        );
        i = j;
      }
    }
  }

  // Counted from the rendered rows so the counter, header subtitle, and the
  // NEEDS YOU section can never disagree (the never-RSVP'd nudge is a row too).
  const needsYouCount = needsYouRows.length;

  return (
    <div>
      {/* Header row */}
      <div className="px-4 sm:px-6 lg:px-8 py-4 lg:py-5 border-b border-zinc-100 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[200px]">
          <h1 className="text-lg lg:text-xl font-semibold tracking-[-0.01em] text-zinc-900">
            {title}
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            {dashboard.calendars.length} calendar
            {dashboard.calendars.length === 1 ? "" : "s"} ·{" "}
            {dashboard.upcomingPlanCount} plan
            {dashboard.upcomingPlanCount === 1 ? "" : "s"} upcoming
            {needsYouCount > 0 &&
              ` · ${needsYouCount} thing${needsYouCount === 1 ? "" : "s"} need${needsYouCount === 1 ? "s" : ""} you`}
          </p>
        </div>
        <button
          onClick={() => onNewPlan()}
          className="hidden sm:inline-flex h-[38px] items-center px-[18px] bg-zinc-900 text-white rounded-full text-[13px] font-medium hover:bg-zinc-800 transition-colors"
        >
          + New plan
        </button>
      </div>

      <div className="px-4 sm:px-6 lg:px-8 py-5 lg:py-6">
        {topSlot}
        {/* Publish confirmation */}
        {publishBanner && (
          <div className="bg-leaf-50 border border-leaf-300 rounded-xl px-4 py-3 mb-4 flex items-center gap-3">
            <p className="flex-1 text-[13px] font-medium text-leaf-800">
              {publishBanner}
            </p>
          </div>
        )}

        {/* Gauge stats — one design language for all four. 2×2 at narrow
            widths, 4-across from lg up; health leads in both. */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
          <GaugeStat
            label="Community health"
            value={healthScoreResult.score}
            reference={100}
            fillColor="green"
            subLabel="/ 100"
            trend={{
              text: getBandLabel(healthScoreResult.band),
              deltaPoints: healthScoreResult.trend,
            }}
            bandPill={true}
            band={`band-${healthScoreResult.band}`}
            state={healthScoreResult.band === "warming-up" ? "warming-up" : "normal"}
          />
          <GaugeStat
            label="Plans this month"
            value={plansThisMonth}
            reference={PLANS_MONTHLY_GOAL}
            fillColor="blue"
            subLabel={`of ${PLANS_MONTHLY_GOAL} goal`}
            trend={{
              text:
                plansDelta != null
                  ? `${plansDelta > 0 ? "▲" : "▼"} ${Math.abs(plansDelta)}% vs last mo`
                  : "no baseline yet",
              tone:
                plansDelta == null
                  ? "neutral"
                  : plansDelta > 0
                    ? "positive"
                    : "negative",
            }}
          />
          <GaugeStat
            label="New followers"
            value={newFollowersThisMonth}
            reference={followerScale}
            fillColor="violet"
            subLabel="this month"
            trend={{
              text: `${dashboard.followerCount} total`,
              tone: "neutral",
            }}
            state={newFollowersThisMonth === 0 ? "empty" : "normal"}
          />
          <GaugeStat
            label="RSVPs this month"
            value={dashboard.rsvpsThisMonth}
            reference={rsvpScale}
            fillColor="neutral"
            subLabel="this month"
            trend={{
              text:
                dashboard.rsvpsThisMonth === 0
                  ? "none yet"
                  : rsvpsDelta != null
                    ? `${rsvpsDelta > 0 ? "▲" : "▼"} ${Math.abs(rsvpsDelta)}% vs last mo`
                    : `${dashboard.totalRsvpCount} total`,
              tone:
                dashboard.rsvpsThisMonth === 0 || rsvpsDelta == null
                  ? "neutral"
                  : rsvpsDelta > 0
                    ? "positive"
                    : "negative",
            }}
            state={dashboard.rsvpsThisMonth === 0 ? "empty" : "normal"}
          />
        </div>

        <div
          className={`mt-6 ${
            dashboard.recentPhotos.length > 0
              ? "lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6"
              : ""
          }`}
        >
          {/* Main column. NEEDS YOU leads — pending work is the reason an
              owner opens this page; the schedule is reference below it. */}
          <div className="min-w-0">
            {/* NEEDS YOU */}
            <p className="text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase mb-2.5">
              Needs you
            </p>
            {needsYouRows.length > 0 ? (
              <div className="border border-zinc-200 rounded-xl overflow-hidden">
                {needsYouRows}
              </div>
            ) : (
              <div className="border border-zinc-200 rounded-xl p-6 flex flex-wrap items-center gap-3">
                <p className="flex-1 text-sm font-medium text-zinc-900 min-w-[180px]">
                  Nothing needs you right now
                </p>
                <button
                  onClick={() => onNewPlan()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" /> New plan
                </button>
              </div>
            )}

            <p className="text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase mt-6 mb-3.5">
              Next 14 days
            </p>
            <div>{spineEntries}</div>
          </div>

          {/* Right rail */}
          <div className="mt-6 lg:mt-0 space-y-3.5">
            {railSlot}
            {dashboard.recentPhotos.length > 0 && (
              <div className="border border-zinc-200 rounded-xl p-4">
                <p className="text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase mb-2.5">
                  Recent photos
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {dashboard.recentPhotos.slice(0, 6).map((photo) =>
                    photo.url ? (
                      <a
                        key={photo.objectId}
                        href={photo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`${photo.eventTitle} · ${photo.uploaderName}`}
                        className="block aspect-square rounded-md overflow-hidden bg-zinc-100"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photo.url}
                          alt={`Photo from ${photo.eventTitle}`}
                          className="w-full h-full object-cover hover:opacity-90 transition-opacity"
                        />
                      </a>
                    ) : null,
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

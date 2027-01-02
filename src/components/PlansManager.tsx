"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Parse from "@/lib/parse-client";
import SubscriptionModal from "@/components/SubscriptionModal";
import CreatePlanModal, { type CreatePlanPrefill, type ReconfirmMode } from "@/components/CreatePlanModal";
import PlanDetailModal, { type PlanDetailData } from "@/components/PlanDetailModal";
import HostIdeaModal from "@/components/HostIdeaModal";
import CopyHostLinkButton from "@/components/CopyHostLinkButton";
import PlanChatDrawer from "@/components/PlanChatDrawer";
import NudgeModal from "@/components/dashboard/NudgeModal";
import SharePlanSheet from "@/components/dashboard/SharePlanSheet";
import CrewsNotice from "@/components/dashboard/CrewsNotice";
import PastPlanPayments from "@/components/dashboard/PastPlanPayments";
import { CrossPromoPhotoBadge } from "@/components/CrossPromoBadge";
import { formatDateInputInTimezone } from "@/lib/date-utils";
import { computeSpreadIdeaDates } from "@/lib/spread-idea-dates";
import { featuredWallClockDate } from "@/lib/wall-clock";
import { hostCandidateLabel, isSeriesLimitError, seriesStatusChip, type SeriesHostCandidate, type SeriesSummary } from "@/lib/series";
// Shared with /org/[shareId], deliberately: this file used to carry its own
// copy of the resolver, and the copy had drifted into showing weekly starter
// cards at the wrong hour (and, near midnight, the wrong week).
import { resolveAIEventDate, FLOATING_EVENT_TZ } from "@/lib/ai-event-date";
import { processImageFile, IMAGE_ACCEPT } from "@/lib/image-utils";
import VenueSearch from "@/components/VenueSearch";
import PersonSearchInput, { matchesPersonSearch } from "@/components/PersonSearchInput";
import { Calendar, Camera, Check, Cloud, CloudRain, ImagePlus, Link2, Lock, MapPin, MessageCircle, MessageSquareText, Pencil, Plus, RefreshCw, Repeat, Sparkles, Sun, UserCheck, Users, X } from "lucide-react";

// Renders a plan cover image with a Calendar-icon placeholder fallback when
// the src is missing OR 404s (attendee-uploaded / expired signed URLs go
// stale). Sized via `className` on the outer wrapper so callers keep full
// control of the layout.
function PlanImage({
  src,
  alt,
  className,
  iconSize = "w-6 h-6",
}: {
  src?: string | null;
  alt: string;
  className: string;
  iconSize?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className={`${className} bg-zinc-100 flex items-center justify-center`}>
        <Calendar className={`${iconSize} text-zinc-300`} />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className={`${className} object-cover`}
      onError={() => setFailed(true)}
    />
  );
}

// Ranked "who should host this suggestion" row from getSuggestionHostCandidates:
// followers who attend (but don't host), scored by similar-event history and
// whether they tapped interested on this exact idea.
interface HostCandidate {
  userId: string;
  membershipId: string;
  name: string;
  hasPhone: boolean;
  attendedCount: number;
  similarCount: number;
  similarTitles: string[];
  isInterested: boolean;
}

interface PlanIdea {
  objectId: string;
  title: string;
  description: string;
  // Nullable: a date-only featured suggestion has no UTC instant to send, and
  // an AI idea can arrive before the generator stamps a fallback date.
  date: string | null;
  // A dashboard idea (generated, sourceKind "dashboard") has no `date`: the
  // owner or co-host picks the day when hosting it or assigning a host. Only
  // a real show or game carries the day it happens, here.
  eventDate?: string | null;
  // The night suggested for it (the one the owners' email names): a starting
  // point for the host form and the assign picker, never shown as its date.
  suggestedDate?: string | null;
  image: string | null;
  // Venue chosen when the suggestion was created — carries place id/photo so
  // the host modal can pre-select it as a real card.
  location: { name: string; address: string; placeId?: string | null; photoUrl?: string | null; rating?: number | null } | null;
  ideaSeriesId: string | null;
  interestCount: number;
  // Venue-search inputs for the host modal (same fields the public /org page
  // uses): AI category + city centroid drive the Google Places search, and
  // suggestedCapacity seeds the published plan's capacity.
  category?: string | null;
  centroid?: string | null;
  suggestedCapacity?: number | null;
  // Owner-authored (manual/recurring) — its date is intentional, so the spread
  // preserves it instead of fanning it across the cadence.
  isManual?: boolean;
  // Owner explicitly set the date in the editor — also excluded from the spread.
  datePinned?: boolean;
  // Optional owner-chosen start time ("HH:mm").
  preferredTime?: string | null;
  // --- Admin-curated "Featured" suggestion (FEATURED_SUGGESTION_SPEC) ------
  // A FeaturedSuggestion row the server merges into this calendar's idea list,
  // NOT a CalendarGeneratedPlan. Its date is a real-world fact in the venue's
  // zone (already formatted into `whenLabel`), so it never goes through the
  // suggestion spread; and since there's no CalendarGeneratedPlan behind it,
  // edit/assign/delete/end-series don't apply — see the detail modal below.
  isFeatured?: boolean;
  sourceKind?: string | null;
  whenLabel?: string | null;
  timeMode?: "fixed_instant" | "local_wall_clock";
  venueTimeZone?: string | null;
  localWallClock?: string | null;
  venueName?: string | null;
  // Member-shared suggestion (sourceKind "memberShare"): who shared the link.
  suggestedByName?: string | null;
}

// Raw `planIdeas` entry as getOrgCalendarPage ships it. Two shapes arrive on
// this one array: a CalendarGeneratedPlan (keyed `objectId`) and an
// admin-curated FeaturedSuggestion merged in by mergeFeaturedIntoIdeas (keyed
// `id`, carrying the venue-zone time fields).
interface RawPlanIdea {
  objectId?: string;
  id?: string;
  title: string;
  description: string;
  date: string | null;
  eventDate?: string | null;
  // The night suggested for it (the one the owners' email names): a starting
  // point for the host form and the assign picker, never shown as its date.
  suggestedDate?: string | null;
  image: string | null;
  location: { name: string; address: string; placeId?: string | null; photoUrl?: string | null; rating?: number | null } | null;
  ideaSeriesId?: string | null;
  interestCount?: number;
  category?: string | null;
  centroid?: string | null;
  suggestedCapacity?: number | null;
  isManual?: boolean;
  datePinned?: boolean;
  preferredTime?: string | null;
  isFeatured?: boolean;
  sourceKind?: string | null;
  whenLabel?: string | null;
  timeMode?: "fixed_instant" | "local_wall_clock";
  venueTimeZone?: string | null;
  localWallClock?: string | null;
  venueName?: string | null;
  suggestedByName?: string | null;
}

/** "YYYY-MM-DD" + "HH:mm" in the browser's zone, with its offset: the shape
 *  HostIdeaModal sends, so the server anchors the wall clock where the owner is. */
function localDateTimeWithOffset(dateVal: string, timeVal: string): string {
  const offset = new Date().getTimezoneOffset();
  const sign = offset <= 0 ? "+" : "-";
  const absH = String(Math.floor(Math.abs(offset) / 60)).padStart(2, "0");
  const absM = String(Math.abs(offset) % 60).padStart(2, "0");
  return `${dateVal}T${timeVal}${sign}${absH}:${absM}`;
}

/**
 * One mapper for both readers of that array — the initial fetch and the
 * post-Regenerate poll. They used to carry separate copies of this, and the
 * copy in the poll silently dropped the featured fields, so a Regenerate
 * reverted a correctly-rendered featured card to the broken one.
 */
function mapPlanIdea(idea: RawPlanIdea): PlanIdea {
  return {
    // Featured suggestions ship `id` where a CalendarGeneratedPlan ships
    // `objectId`. Without the fallback every one of them lands here as
    // `undefined`, which then keys the React list, the spread map, the dedupe,
    // and every cloud call the detail modal makes.
    objectId: (idea.objectId ?? idea.id) as string,
    title: idea.title,
    description: idea.description,
    date: idea.date,
    eventDate: idea.eventDate ?? null,
    suggestedDate: idea.suggestedDate ?? null,
    image: idea.image || null,
    location: idea.location,
    ideaSeriesId: idea.ideaSeriesId || null,
    interestCount: typeof idea.interestCount === "number" ? idea.interestCount : 0,
    category: idea.category ?? null,
    centroid: idea.centroid ?? null,
    suggestedCapacity: idea.suggestedCapacity ?? null,
    isManual: idea.isManual === true,
    datePinned: idea.datePinned === true,
    preferredTime: idea.preferredTime ?? null,
    isFeatured: idea.isFeatured === true,
    sourceKind: idea.sourceKind ?? null,
    whenLabel: idea.whenLabel ?? null,
    timeMode: idea.timeMode,
    venueTimeZone: idea.venueTimeZone ?? null,
    localWallClock: idea.localWallClock ?? null,
    venueName: idea.venueName ?? null,
    suggestedByName: idea.suggestedByName ?? null,
  };
}

interface PastPlan {
  objectId: string;
  title: string;
  description: string;
  image: string | null;
  expiryDate: string;
  timezone: string | null;
  rsvpCount: number;
  attendanceCount: number;
  photoCount: number;
  host: { name: string; isRoster?: boolean } | null;
  location: { name: string; address: string; placeId?: string | null } | null;
  // ── Repeat inputs ────────────────────────────────────────────────────
  // Everything needed to re-host this plan on a new date. `category` is also
  // what scopes the create modal's date insights to this event type.
  locations?: {
    objectId?: string | null;
    name: string | null;
    address: string | null;
    placeId?: string | null;
    time?: string | null;
  }[];
  category?: string | null;
  time?: string | null;
  capacity?: number | null;
  requireApproval?: boolean;
  reconfirmMode?: ReconfirmMode;
  guestListVisibility?: "calendar" | "show" | "hide";
  hideVenueUntilRsvp?: boolean;
}

/** One plan's forecast from getCalendarPlanWeather (same payload the public
 *  calendar's chip reads). The server only answers for outdoor plans in the
 *  next 14 days, so most cards have none. */
interface PlanWeather {
  temp: string;
  text: string;
  chanceOfRain: number | null;
  kind: "nice" | "mild" | "wet";
}

/** The plan's day as a tile on the cover's upper left: WED / 30 / DEC, the
 *  Crews tab's date tile in the app. The card's only date, so it carries a
 *  spoken label. */
function CoverDateTile({ iso, timezone, past }: { iso: string; timezone: string | null; past?: boolean }) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const part = (opts: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString("en-US", { ...opts, ...(timezone ? { timeZone: timezone } : {}) });
  // A past plan from another year says which year, in the weekday's place:
  // "Dec 30" alone could be any of them.
  const year = part({ year: "numeric" });
  const otherYear = past && year !== String(new Date().getFullYear());
  return (
    <div
      role="img"
      aria-label={part({ weekday: "long", month: "long", day: "numeric", ...(otherYear ? { year: "numeric" } : {}) })}
      className="absolute left-2 top-2 z-[1] flex h-[46px] w-[38px] flex-col items-center justify-center rounded-[9px] bg-leaf-700 text-white shadow-sm leading-none"
    >
      <span className="text-[8px] font-bold uppercase tracking-[0.06em]">{otherYear ? year : part({ weekday: "short" })}</span>
      <span className="my-px text-[16px] font-extrabold tabular-nums">{part({ day: "numeric" })}</span>
      <span className="text-[8px] font-semibold uppercase">{part({ month: "short" })}</span>
    </div>
  );
}

/** The forecast on the cover's upper right: glyph and temperature. */
function CoverWeather({ weather }: { weather: PlanWeather }) {
  const Icon = weather.kind === "wet" ? CloudRain : weather.kind === "nice" ? Sun : Cloud;
  const label = weather.chanceOfRain != null && weather.kind === "wet"
    ? `${weather.text}, ${weather.chanceOfRain}% chance of rain`
    : weather.text;
  return (
    <span
      title={label}
      className="absolute right-2 top-2 z-[1] inline-flex items-center gap-1 rounded-[7px] bg-[rgba(17,17,17,0.78)] px-1.5 py-1 text-[11px] font-semibold leading-none text-white backdrop-blur-[8px]"
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{weather.temp}&deg;</span>
      <span className="sr-only">, {label}</span>
    </span>
  );
}

interface EventPhoto {
  objectId: string;
  url: string | null;
  caption: string | null;
  uploadedAt: string;
  uploaderName: string;
}

interface PastPlanRsvp {
  notificationId: string;
  name: string;
  status: string;
  attendedAt: string | null;
  attendedSource: string | null;
  checkedInViaMobile: boolean;
  checkedInAt: string | null;
}

interface UpcomingPlan {
  objectId: string;
  title: string;
  description: string;
  image: string | null;
  expiryDate: string;
  timezone: string | null;
  time: string | null;
  rsvpCount: number;
  host: { name: string; isRoster?: boolean } | null;
  /** A second person named on the byline (display only), and the joined
   *  names ("Lamar and Shawn") the server sends with them. */
  secondHost?: { id: string; name: string } | null;
  hostByline?: string | null;
  /** Roster host cancelled; `host.name` is "Needs a host". */
  awaitingHost?: boolean;
  /** True when `host.name` is a virtual-host persona rather than a real person.
   *  Owner/co-host only (getOrgDashboard is management-scoped) — drives the
   *  small ring next to the byline so the manager can tell the two apart. */
  location: { name: string; address: string } | null;
  /** Full itinerary (server `getOrgDashboard` calendar.activePlans[i].locations).
   *  Threaded into `PlanDetailData.locations` for the edit modal to hydrate its
   *  multi-stop compose UI. */
  locations?: {
    objectId?: string | null;
    name: string | null;
    address: string | null;
    placeId?: string | null;
    time?: string | null;
  }[];
  isPoll?: boolean;
  pollOptionCount?: number;
  pollVoteCount?: number;
  pollClosesAt?: string | null;
  hideVenueUntilRsvp?: boolean;
  requireApproval?: boolean;
  reconfirmMode?: ReconfirmMode;
  guestListVisibility?: "calendar" | "show" | "hide";
  capacity?: number | null;
  hostNote?: string | null;
  planSeriesId?: string | null;
  /** Follows a Ticketmaster/SeatGeek/Eventbrite/Luma event. */
  external?: import("@/lib/externalEvents").PlanExternal | null;
  /** Cross-promoted onto this calendar from another one — read-only here. */
  promotedFrom?: {
    promotionId: string;
    calendarId: string | null;
    name: string | null;
    shareId: string | null;
    photoUrl?: string | null;
    description?: string | null;
    followerCount?: number | null;
  } | null;
  // AI starter plans surfaced alongside real EventGroups. These come from
  // the parent AICalendar's aiSourceEvents; they never gain a host until a
  // manager promotes them via "Plan This" (which creates a real EventGroup
  // and drops the AI event index). Rendered with a "Waiting on host" byline
  // so the manager sees what still needs claiming.
  isAIStarter?: boolean;
  aiEventIndex?: number;
  // Share-link key; falls back to aiEventIndex on rows minted before uids.
  aiEventUid?: string | null;
  aiVenueLine?: string;
  // Cover treatment inputs so the manager card matches the /org public
  // page — the tag rendered LARGE in serif on a green/amber gradient
  // instead of the plain calendar-icon placeholder.
  aiTag?: string;
  aiTagVariant?: "default" | "amber";
}

// Placeholder for an idea still being generated. Deliberately the same
// width (w-48) and image height (h-28) as IdeaCard/AIStarterCard so the rail
// doesn't reflow when the real card replaces it.
function SuggestedPlanSkeleton() {
  return (
    <div
      className="border border-zinc-100 rounded-lg overflow-hidden shrink-0 w-48"
      aria-hidden="true"
    >
      <div className="w-full h-28 bg-zinc-100 animate-pulse" />
      <div className="p-2.5 space-y-2">
        <div className="h-3.5 bg-zinc-100 rounded animate-pulse" />
        <div className="h-3.5 w-2/3 bg-zinc-100 rounded animate-pulse" />
        <div className="h-3 w-1/2 bg-zinc-100 rounded animate-pulse" />
      </div>
    </div>
  );
}

// Suggested Plans card for a real, persisted PlanIdea — image-top cover,
// "Needs a host" badge, recurring badge, interest count. Tapping opens the
// detail + self-host modal (host/edit/assign all live there); delete is also
// offered inline via the × so it matches AIStarterCard and doesn't require
// digging to the bottom of the host form to find it.
//
// Root is a div rather than a button: the × is itself a button, and a button
// inside a button is invalid HTML that React warns on and browsers handle
// inconsistently. role/tabIndex/onKeyDown restore what the native button gave.
function IdeaCard({
  idea,
  date,
  onClick,
  onDelete,
  onCopyLink,
  linkCopied,
}: {
  idea: PlanIdea;
  date: Date | null;
  onClick: () => void;
  // Omitted for featured "Around the city" rows — those are admin-curated
  // FeaturedSuggestions with no CalendarGeneratedPlan behind them, so
  // removePlanIdea has nothing to delete. Same reasoning as the modal's
  // isFeatured gate on onEditSuggestion/onAssignHost/onDelete.
  onDelete?: () => void;
  // Same featured gate: the ?idea= link needs a per-calendar row to land on.
  onCopyLink?: () => void;
  linkCopied?: boolean;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      className="group relative border border-zinc-100 rounded-lg overflow-hidden shrink-0 w-48 text-left cursor-pointer hover:border-zinc-300 hover:shadow-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
    >
      <div className="relative">
        <PlanImage src={idea.image} alt={idea.title} className="w-full h-28" />
        {/* Same badge treatment as the public /org card, so the owner and the
            visitor are looking at the same thing. */}
        {idea.isFeatured || idea.sourceKind === "featured" ? (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider rounded-full px-2 py-0.5 bg-[#1B4332]/[0.92] text-white backdrop-blur-sm">
            Around the city
          </span>
        ) : (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider rounded-full px-2 py-0.5 bg-white/85 text-[#1B4332] backdrop-blur-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1B4332]" />
            Needs a host
          </span>
        )}
        {/* Bottom-right, not top-right: the × claims the top-right corner, and
            on a w-48 card the "Needs a host" badge already owns enough of the
            top row that shifting Recurring left would collide with it. */}
        {idea.ideaSeriesId && (
          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium uppercase tracking-wider text-zinc-700 bg-white/85 backdrop-blur-sm">
            <Repeat className="w-3 h-3" /> Recurring
          </span>
        )}
        {/* Delete. Hover-revealed on desktop so the rail stays calm — the card's
            own click target is "host this", and a persistent × competes with it.
            But an opacity-0 button is still TAPPABLE, and touch has no hover:
            left hover-only, this would sit invisible over the top-right of every
            card and swallow taps meant to open it. So it is always visible below
            md, and hover-revealed only where a real cursor exists.
            stopPropagation keeps it from also opening the host modal. */}
        {onDelete && (
          <button
            type="button"
            aria-label={`Delete suggestion ${idea.title}`}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="absolute top-2 right-2 p-1 rounded-full bg-white/85 text-zinc-500 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100 hover:bg-white hover:text-red-600 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            style={{ backdropFilter: "blur(4px)" }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div className="p-3">
        <h4 className="font-medium text-sm mb-1 truncate">{idea.title}</h4>
        <p className="text-xs text-zinc-400 mb-1 truncate">
          {/* Featured: the server already formatted this in the VENUE's zone
              ("Starting Sun, Aug 30"). Reformatting a UTC instant here would
              re-anchor it to the browser — and for a date-only suggestion there
              is no instant to format at all. */}
          {idea.isFeatured && idea.whenLabel
            ? idea.whenLabel
            : date
              ? date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
              : idea.sourceKind === "dashboard"
                ? "No date yet"
                : "Waiting on host"}
        </p>
        {idea.sourceKind === "memberShare" && idea.suggestedByName && (
          <p className="text-[11px] text-zinc-500 mb-1 truncate">
            Suggested by {idea.suggestedByName}
          </p>
        )}
        <div className="flex items-center justify-between text-xs">
          {idea.interestCount > 0 ? (
            <span className="text-emerald-600 font-medium truncate">
              {/* A featured suggestion's counter lives on the admin's row and is
                  shared by every calendar it surfaces on — these are people in
                  the area, not this calendar's followers. Say so, or the owner
                  reads it as their own membership. */}
              {idea.interestCount} interested{idea.isFeatured ? " nearby" : ""}
            </span>
          ) : (
            <span className="text-zinc-400 truncate">Waiting on host</span>
          )}
          {onCopyLink && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCopyLink();
              }}
              title="Copy direct link to this suggestion"
              aria-label="Copy direct link to this suggestion"
              className="p-1 -m-1 ml-2 shrink-0 rounded text-zinc-300 hover:text-zinc-700 transition-colors"
            >
              {linkCopied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// Suggested Plans card for an AI-starter event (adopted AICalendar snapshot,
// no persisted PlanIdea object). Cover matches /org/<shareId>: gradient
// ground + the tag rendered LARGE in serif, so the manager and the public
// visitor see the same card. Tapping prefills the plain Create Plan modal
// (no host/assign/virtual-host actions — those apply only to real PlanIdeas).
function AIStarterCard({
  plan,
  onClick,
  onEdit,
  onDelete,
  onCopyLink,
  linkCopied,
}: {
  plan: UpcomingPlan;
  onClick: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCopyLink?: () => void;
  linkCopied?: boolean;
}) {
  const isAmber = plan.aiTagVariant === "amber";
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      className="group relative border border-zinc-100 rounded-lg overflow-hidden shrink-0 w-48 text-left cursor-pointer hover:border-zinc-300 hover:shadow-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
    >
      <div
        className="relative w-full h-28 flex items-center justify-center"
        style={{
          background: isAmber
            ? "linear-gradient(135deg, #f5e6d0 0%, #e8d1a5 100%)"
            : "linear-gradient(135deg, #e8efe9 0%, #cddcd0 100%)",
        }}
      >
        {/* The generator's Unsplash photo when it resolved one; the
            tag-on-gradient treatment is the fallback (and what every
            suggestion generated before per-event images shows). */}
        {plan.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={plan.image}
            alt=""
            loading="lazy"
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <>
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 25% 30%, rgba(0,0,0,0.15) 1px, transparent 2px)",
            backgroundSize: "18px 18px",
          }}
        />
        <span
          className="relative text-2xl font-light tracking-tight text-center px-4 truncate max-w-full"
          style={{
            fontFamily: 'ui-serif, Georgia, "Times New Roman", serif',
            color: isAmber ? "#8A5F1E" : "#1B4332",
            letterSpacing: "-0.01em",
          }}
        >
          {(plan.aiTag || "Event").toLowerCase()}
        </span>
          </>
        )}
        {/* Byte-identical to IdeaCard's badge, deliberately. Both cards are an
            unclaimed suggestion the manager can turn into a plan; which model
            backs it (aiSourceEvents vs a persisted PlanIdea) is an
            implementation detail they can't act on, and differentiating the
            chrome by backing class just leaked the schema into the UI. The old
            "Suggestion" pill + emerald tint also read as LOWER commitment than
            "Needs a host" — backwards, since on a fresh AI calendar the
            starters are the only inventory there is. Note the two cards still
            do different things on click (this one prefills Create Plan, an
            IdeaCard opens detail + self-host); that divergence is fine, "turn
            this into a plan" is the same intent either way. */}
        <span className="absolute top-2 left-2 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider rounded-full px-2 py-0.5 bg-white/85 text-[#1B4332] backdrop-blur-sm">
          <span className="w-1.5 h-1.5 rounded-full bg-[#1B4332]" />
          Needs a host
        </span>
        {/* Delete. Hover-revealed on desktop so the rail stays calm — the
            card's own click target is "host this", and a persistent × competes
            with it. But an opacity-0 button is still TAPPABLE, and touch has no
            hover: left hover-only, this would sit invisible over the top-right
            of every card and swallow taps meant to open it. So it is always
            visible below md, and hover-revealed only where a real cursor
            exists. stopPropagation keeps it from also opening Create Plan. */}
        <button
          type="button"
          aria-label={`Delete suggestion ${plan.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="absolute top-2 right-2 p-1 rounded-full bg-white/85 text-zinc-500 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100 hover:bg-white hover:text-red-600 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
          style={{ backdropFilter: "blur(4px)" }}
        >
          <X className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label={`Edit suggestion ${plan.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
          className="absolute top-2 right-9 p-1 rounded-full bg-white/85 text-zinc-500 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100 hover:bg-white hover:text-zinc-900 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
          style={{ backdropFilter: "blur(4px)" }}
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="p-3">
        <h4 className="font-medium text-sm mb-1 truncate">{plan.title}</h4>
        {/* Formatted in FLOATING_EVENT_TZ, not viewer-local: `expiryDate` for
            a starter is a floating wall clock stamped UTC, so localizing it
            shifts the day by the viewer's offset — a 1 AM card read a day
            early out west, an 8 PM one a day late out east. */}
        <p className="text-xs text-zinc-400 mb-1 truncate">
          {new Date(plan.expiryDate).toLocaleDateString("en-US", {
            weekday: "short",
            month: "short",
            day: "numeric",
            timeZone: FLOATING_EVENT_TZ,
          })}
        </p>
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span className="truncate">Waiting on host</span>
          {onCopyLink && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCopyLink();
              }}
              title="Copy direct link to this suggestion"
              aria-label="Copy direct link to this suggestion"
              className="p-1 -m-1 ml-2 shrink-0 rounded text-zinc-300 hover:text-zinc-700 transition-colors"
            >
              {linkCopied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Full plan-management surface for a single calendar: upcoming/past plans
 * (with attendance + photos), AI plan ideas (regenerate/remove/end-series),
 * and plan creation/editing. Extracted from the former standalone
 * /dashboard/[calendarId]/plans page so it can render inline inside the
 * dashboard Calendars tab (as a slide-over) with no separate route.
 *
 * `calendarId` is the calendar being managed; `orgId` is its parent org (used
 * for getOrgDashboard). `initialPrefill`/`returnTo` support the /m "Host
 * Another" deep-link, which opens the create modal pre-filled and bounces back
 * to `returnTo` on cancel.
 */
export default function PlansManager({
  calendarId,
  orgId,
  initialPrefill = null,
  returnTo = null,
  canTextFriends = false,
  newPlanNonce = 0,
  mobileActions = null,
}: {
  calendarId: string;
  orgId: string;
  initialPrefill?: CreatePlanPrefill | null;
  returnTo?: string | null;
  /** Show a plan's "Text friends" row (it opens a drawer over the plan). */
  canTextFriends?: boolean;
  /** Bumped by the phone header's + to open New plan for this calendar. */
  newPlanNonce?: number;
  /** Phones: the calendar's ⋯ menu, at the end of the plan tabs. */
  mobileActions?: ReactNode;
}) {
  const router = useRouter();

  const [tier, setTier] = useState("starter");
  // Only trust the tier once getOrgDashboard has actually resolved. Defaulting
  // to "starter" made a failed/slow load look identical to a free plan and
  // FALSE-locked paid features (e.g. Regenerate on a concierge org).
  const [tierLoaded, setTierLoaded] = useState(false);

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<UpcomingPlan | null>(null);
  // Cross-promotion: "Share with communities" sheet for one plan.
  const [sharePlan, setSharePlan] = useState<{ eventGroupId: string; title: string } | null>(null);
  // An app build with the Text your friends queue (LeafText/1): each plan
  // card gets a Text friends icon that opens it for that plan.
  const [nativeText] = useState(() => typeof navigator !== "undefined" && /LeafText\//.test(navigator.userAgent));
  // Per-plan chat drawer state. Non-null = eventGroupId of the plan
  // whose chat should render as a slide-over. Set from the plan-card
  // hover overlay's "Chat" button so the owner never leaves the
  // dashboard to see the plan chat.
  const [chatPlanId, setChatPlanId] = useState<string | null>(null);
  // Tracks which plan's direct link was just copied, so the card can flash a
  // "Copied" confirmation. Cleared after a short delay.
  const [copiedPlanId, setCopiedPlanId] = useState<string | null>(null);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [createPlanPrefill, setCreatePlanPrefill] = useState<CreatePlanPrefill | null>(null);
  const planCreatedRef = useRef(false);

  // Upcoming plans (hosted)
  const [upcomingPlans, setUpcomingPlans] = useState<UpcomingPlan[]>([]);
  // Recurring series on this calendar (getCalendarPlanSeries). Host-managed
  // ones get a row with a status chip and owner actions; a month waiting on
  // the host shows as a ghost card in the upcoming rail.
  const [calendarSeries, setCalendarSeries] = useState<SeriesSummary[]>([]);
  const [seriesBusy, setSeriesBusy] = useState<string | null>(null);
  const [seriesError, setSeriesError] = useState<string | null>(null);
  const [changingSeriesHostFor, setChangingSeriesHostFor] = useState<string | null>(null);
  // What's typed into the open host picker's search box (a series' "Hand it
  // to" row or the Assign-a-Host sheet); cleared when either opens.
  const [hostSearch, setHostSearch] = useState("");
  // Followers + past RSVPers, loaded when a Change host row opens.
  const [seriesHostCandidates, setSeriesHostCandidates] = useState<SeriesHostCandidate[] | null>(null);
  function openChangeSeriesHost(seriesId: string) {
    if (changingSeriesHostFor === seriesId) {
      setChangingSeriesHostFor(null);
      return;
    }
    setHostSearch("");
    setChangingSeriesHostFor(seriesId);
    if (seriesHostCandidates === null) {
      Parse.Cloud.run("getSeriesHostCandidates", { calendarId })
        .then((r: { candidates?: SeriesHostCandidate[] }) => setSeriesHostCandidates(r.candidates || []))
        .catch((err: unknown) => {
          console.warn("[PlansManager] getSeriesHostCandidates failed:", err);
          setSeriesHostCandidates([]);
        });
    }
  }
  // ?series=<id> from the owner emails — highlight that row.
  const [highlightSeriesId, setHighlightSeriesId] = useState<string | null>(null);
  useEffect(() => {
    try {
      setHighlightSeriesId(new URLSearchParams(window.location.search).get("series"));
    } catch {
      /* SSR */
    }
  }, []);
  // AI-starter events from the adopted AICalendar's snapshot — rendered
  // in the Suggested Plans section, not merged into upcomingPlans.
  const [aiStarterPlans, setAiStarterPlans] = useState<UpcomingPlan[]>([]);

  // Past plans (with photo counts) — lazy-loaded when the user opens the Past tab
  const [planTense, setPlanTense] = useState<"upcoming" | "past">("upcoming");
  // Phones show Suggested as a third tab rather than a long section below the
  // plans; desktop keeps both on one page.
  const [mobileSuggested, setMobileSuggested] = useState(false);
  const [pastPlans, setPastPlans] = useState<PastPlan[] | null>(null);
  const [loadingPast, setLoadingPast] = useState(false);

  // Photos modal
  const [photosModalPlan, setPhotosModalPlan] = useState<PastPlan | null>(null);
  const [modalPhotos, setModalPhotos] = useState<EventPhoto[] | null>(null);
  const [modalRsvps, setModalRsvps] = useState<PastPlanRsvp[] | null>(null);
  const [markingAttendeeId, setMarkingAttendeeId] = useState<string | null>(null);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);

  // Plan ideas
  const [planIdeas, setPlanIdeas] = useState<PlanIdea[]>([]);
  // This calendar's public shareId (child calendar's own when managing one).
  // Only the featured-suggestion host path needs it.
  const [calendarShareId, setCalendarShareId] = useState<string | null>(null);
  // Forecasts for the upcoming cards, by plan id. A second, non-blocking call:
  // a card without one just has no chip.
  const [planWeather, setPlanWeather] = useState<Record<string, PlanWeather>>({});
  const weatherPlanIds = useMemo(() => {
    const horizon = Date.now() + 14 * 24 * 60 * 60 * 1000;
    return upcomingPlans
      .filter((p) => {
        if (p.isPoll) return false;
        const t = new Date(p.expiryDate).getTime();
        return Number.isFinite(t) && t >= Date.now() && t <= horizon;
      })
      .map((p) => p.objectId)
      .join(",");
  }, [upcomingPlans]);
  useEffect(() => {
    if (!calendarShareId || !weatherPlanIds) return;
    let stale = false;
    Parse.Cloud.run("getCalendarPlanWeather", { shareId: calendarShareId, planIds: weatherPlanIds.split(",") })
      .then((w: unknown) => {
        if (!stale) setPlanWeather((w || {}) as Record<string, PlanWeather>);
      })
      .catch((err: unknown) => console.warn("[PlansManager] getCalendarPlanWeather failed:", err));
    return () => {
      stale = true;
    };
  }, [calendarShareId, weatherPlanIds]);
  const [loadingIdeas, setLoadingIdeas] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  // How many ideas we're still waiting on, so the rail can hold a placeholder
  // for each instead of appearing complete and then growing under the cursor.
  const [pendingIdeaCount, setPendingIdeaCount] = useState(0);
  const [isOwner, setIsOwner] = useState(false);

  // Assign-a-host: members eligible to be assigned as a suggestion's host,
  // plus the idea currently being assigned (null = picker closed) and the
  // user id mid-assignment (for the row spinner).
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [assigningIdea, setAssigningIdea] = useState<PlanIdea | null>(null);
  // The day chosen in the assign picker, for an idea that has none ("YYYY-MM-DD").
  const [assignDate, setAssignDate] = useState("");
  const [assignBusyUserId, setAssignBusyUserId] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);
  // Ranked suggested hosts for the idea currently in the assign picker.
  const [hostCandidates, setHostCandidates] = useState<HostCandidate[] | null>(null);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  // Ask-to-host composer (reuses the Community tab's NudgeModal with a
  // host-ask draft instead of the re-engagement one).
  const [nudgeAsk, setNudgeAsk] = useState<{ candidate: HostCandidate; idea: PlanIdea } | null>(null);
  // Org name for the host-ask draft signature; set by fetchPlanIdeas.
  const [orgName, setOrgName] = useState("");

  // Virtual host — the idea currently being handed to a paid AI-assisted host

  // Host-a-suggestion modal (tap a suggestion card) — the same modal the public
  // /org page uses, with Google Places venue selection. Owner/co-host publishes
  // it live via hostPlanIdea's owner branch.
  const [detailIdea, setDetailIdea] = useState<PlanIdea | null>(null);
  // Org context threaded into the host modal so its venue search / approval
  // defaults match the public page. Populated by fetchPlanIdeas.
  const [orgCity, setOrgCity] = useState<string | null>(null);
  const [orgAddress, setOrgAddress] = useState<string | null>(null);
  // Real (current, gender-matched) persona avatar for the "Add virtual host"
  // button, from the server — seed URLs go stale so we don't hardcode.
  const [orgBlacklist, setOrgBlacklist] = useState<string[]>([]);
  const [orgExcludeKeywords, setOrgExcludeKeywords] = useState<string[]>([]);
  const [orgBrandColor, setOrgBrandColor] = useState<string | null>(null);
  const [requireApprovalDefault, setRequireApprovalDefault] = useState(false);

  // Edit-the-suggestion modal (server: updatePlanIdea). Distinct from hosting —
  // this refines the suggestion in place; it never creates a live plan.
  const [editingIdea, setEditingIdea] = useState<PlanIdea | null>(null);
  // Same editor, different backing row: a starter card (Groups.aiSourceEvents
  // entry, server: updateAiSourceEvent). Only one of the two is ever set.
  const [editingStarter, setEditingStarter] = useState<UpcomingPlan | null>(null);
  const [ideaEditForm, setIdeaEditForm] = useState<{ title: string; description: string; date: string; time: string; image: string | null }>({
    title: "",
    description: "",
    date: "",
    time: "",
    image: null,
  });
  // Suggested venue (ideas only). `ideaVenue` is the picked Google place, or the
  // idea's current venue; typing without picking clears it until one is chosen.
  const [ideaVenueQuery, setIdeaVenueQuery] = useState("");
  const [ideaVenue, setIdeaVenue] = useState<{ name: string; address: string; placeId: string | null } | null>(null);
  const [ideaEditBusy, setIdeaEditBusy] = useState(false);
  const [ideaEditError, setIdeaEditError] = useState<string | null>(null);
  // Cover photo for the suggestion editor. `ideaImageBase64` is an upload (wins
  // server-side), `ideaEditForm.image` is the URL currently in play — either the
  // existing cover or a picked Unsplash shot.
  const [ideaImagePreview, setIdeaImagePreview] = useState<string | null>(null);
  const [ideaImageBase64, setIdeaImageBase64] = useState<string | null>(null);
  const [ideaUnsplashPhotos, setIdeaUnsplashPhotos] = useState<{ id: string; url: string; thumbUrl: string; alt: string; photographerName: string; photographerUrl: string }[]>([]);
  const [ideaUnsplashLoading, setIdeaUnsplashLoading] = useState(false);

  // Spread the suggestions' "Preferred" dates across the calendar's real
  // cadence (same helper the public /org page uses) so a server-clustered
  // batch fans out instead of all showing one day. Display-only + drives the
  // Edit/Assign prefill so the shown date and the published date agree.
  // Cadence is inferred from real plans only (AI starters excluded). Bucketed
  // hourly so the 2-week floor rolls forward without thrashing each render.
  const nowBucket = Math.floor(Date.now() / (60 * 60 * 1000));
  const spreadIdeaDates = useMemo(
    () =>
      computeSpreadIdeaDates(
        upcomingPlans.map((p) => p.expiryDate),
        // A featured suggestion's date is a real-world fact (a tournament's
        // opening day), so it enters the spread already pinned: it keeps its own
        // day and doesn't eat a cadence slot. Fanning it out is what put the US
        // Open six weeks after the tournament started.
        // A dashboard idea is dateless on purpose. The spread hands any
        // undated idea the next free cadence slot, which would print a made-up
        // day on its card, so those stay out of it.
        planIdeas.filter((i) => i.isFeatured || i.date).map((i) =>
          i.isFeatured
            ? { id: i.objectId, date: featuredWallClockDate(i)?.toISOString() ?? null, datePinned: true }
            : { id: i.objectId, date: i.date, isManual: i.isManual, datePinned: i.datePinned }
        ),
        nowBucket * 60 * 60 * 1000
      ),
    [upcomingPlans, planIdeas, nowBucket]
  );
  const spreadDateOf = (idea: PlanIdea): Date | null =>
    idea.isFeatured
      ? featuredWallClockDate(idea)
      : spreadIdeaDates.get(idea.objectId)
        ?? (idea.date ? new Date(idea.date) : null)
        // Dateless, unless it is a real show or game.
        ?? (idea.eventDate ? new Date(idea.eventDate) : null);

  // The day a form starts on: the idea's own, else the night suggested for it
  // (if that is still ahead).
  const startDateOf = (idea: PlanIdea): Date | null => {
    const own = spreadDateOf(idea);
    if (own) return own;
    const suggested = idea.suggestedDate ? new Date(idea.suggestedDate) : null;
    return suggested && suggested.getTime() > Date.now() ? suggested : null;
  };
  const ymdLocal = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  // Upgrade gate
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);

  // Deep-link prefill (opens the create modal on mount).
  useEffect(() => {
    if (initialPrefill) {
      setCreatePlanPrefill(initialPrefill);
      setShowCreateModal(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetchOrgInfo();
    fetchPlanIdeas();
    // Reset per-calendar caches when the parent switches calendars so
    // fetchPastPlans() actually re-runs against the newly-selected id.
    // Without this the null-short-circuit at the top of fetchPastPlans()
    // keeps rendering the previously-loaded calendar's plans.
    setPastPlans(null);
    setLoadingPast(false);
    if (planTense === "past") {
      fetchPastPlans();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendarId]);

  async function toggleAttendance(eventGroupId: string, attendee: PastPlanRsvp) {
    if (attendee.checkedInViaMobile) return; // mobile check-ins are read-only
    const nextAttended = !attendee.attendedAt;
    setMarkingAttendeeId(attendee.notificationId);
    setAttendanceError(null);
    try {
      await Parse.Cloud.run("markAttendance", {
        eventGroupId,
        attendeeNotificationId: attendee.notificationId,
        attended: nextAttended,
      });
      setModalRsvps((prev) =>
        prev
          ? prev.map((r) =>
              r.notificationId === attendee.notificationId
                ? {
                    ...r,
                    attendedAt: nextAttended ? new Date().toISOString() : null,
                    attendedSource: nextAttended ? "host" : null,
                  }
                : r
            )
          : prev
      );
      setPastPlans((prev) =>
        prev
          ? prev.map((p) =>
              p.objectId === eventGroupId
                ? {
                    ...p,
                    attendanceCount: Math.max(0, p.attendanceCount + (nextAttended ? 1 : -1)),
                  }
                : p
            )
          : prev
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[dashboard] markAttendance failed:", err);
      setAttendanceError(msg);
    } finally {
      setMarkingAttendeeId(null);
    }
  }

  async function fetchOrgInfo() {
    setIsOwner(false);
    try {
      const result = await Parse.Cloud.run("getOrgDashboard", { calendarId: orgId });
      setIsOwner(!!result.isOwner);
      setTier(result.tier);
      setTierLoaded(true);
    } catch (err) {
      // Leave tierLoaded false so we don't false-lock paid features on a failed
      // load; the server still tier-gates the actual regenerate.
      console.warn("[PlansManager] getOrgDashboard failed:", err);
    }
  }

  async function fetchPlanIdeas() {
    setLoadingIdeas(true);
    try {
      const dash = await Parse.Cloud.run("getOrgDashboard", { calendarId: orgId });
      let shareId = dash.shareId;
      const cal = dash.calendars?.find(
        (c: { objectId: string; name?: string; isPrimary?: boolean; shareId?: string }) =>
          c.objectId === calendarId,
      );
      if (cal?.shareId) shareId = cal.shareId;
      // Held in state for the host modal — a featured suggestion publishes
      // through requestCustomPlanViaWeb, which is keyed by shareId.
      setCalendarShareId(shareId ?? null);
      // Sign texts with the calendar the link opens, not the umbrella org —
      // an org's own name is often an artifact while the child calendar is the
      // identity followers recognize. Mirrors senderNameFor in dashboard/types.
      setOrgName(
        (cal && !cal.isPrimary && cal.name) ? cal.name : (dash.name || ""),
      );
      // People eligible to be assigned as a suggestion's host: the calendar's
      // members AND followers. Both need a bound user (objectId) — unbound
      // invites / phone-only followers can't host yet, so drop them. Deduped
      // by user id (someone can be both a member and a follower).
      const candidateMap = new Map<string, string>();
      for (const m of (dash.members || []) as { objectId: string | null; name: string }[]) {
        if (m.objectId && !candidateMap.has(m.objectId)) candidateMap.set(m.objectId, m.name || "Member");
      }
      for (const f of (dash.followers || []) as { objectId: string | null; name: string }[]) {
        if (f.objectId && !candidateMap.has(f.objectId)) candidateMap.set(f.objectId, f.name || "Follower");
      }
      setMembers([...candidateMap.entries()].map(([id, name]) => ({ id, name })));
      const activePlans = (cal?.activePlans || []) as {
        objectId: string;
        title: string;
        description: string;
        image: string | null;
        date: string;
        timezone: string | null;
        time: string | null;
        hostName: string;
        secondHost?: { id: string; name: string } | null;
        hostByline?: string | null;
        hostIsRoster?: boolean;
        awaitingHost?: boolean;
        rsvpCount: number;
        location: { name: string; address: string; placeId?: string | null } | null;
        locations?: {
          objectId?: string | null;
          name: string | null;
          address: string | null;
          placeId?: string | null;
          time?: string | null;
        }[];
        isPoll?: boolean;
        pollOptionCount?: number;
        pollVoteCount?: number;
        pollClosesAt?: string | null;
        hideVenueUntilRsvp?: boolean;
        requireApproval?: boolean;
        reconfirmMode?: ReconfirmMode;
        guestListVisibility?: "calendar" | "show" | "hide";
        capacity?: number | null;
        hostNote?: string | null;
        planSeriesId?: string | null;
        promotedFrom?: UpcomingPlan["promotedFrom"];
        external?: UpcomingPlan["external"];
      }[];
      const realPlans: UpcomingPlan[] = activePlans.map((p) => ({
        objectId: p.objectId,
        title: p.title,
        description: p.description || "",
        image: p.image,
        expiryDate: p.date,
        timezone: p.timezone ?? null,
        time: p.time,
        rsvpCount: p.rsvpCount,
        host: p.hostName ? { name: p.hostName, isRoster: p.hostIsRoster === true } : null,
        secondHost: p.secondHost ?? null,
        hostByline: p.hostByline ?? null,
        awaitingHost: p.awaitingHost === true,
        location: p.location ? { name: p.location.name, address: p.location.address } : null,
        locations: p.locations,
        isPoll: p.isPoll,
        pollOptionCount: p.pollOptionCount,
        pollVoteCount: p.pollVoteCount,
        pollClosesAt: p.pollClosesAt,
        hideVenueUntilRsvp: p.hideVenueUntilRsvp,
        requireApproval: p.requireApproval,
        reconfirmMode: p.reconfirmMode,
        guestListVisibility: p.guestListVisibility,
        capacity: p.capacity ?? null,
        hostNote: p.hostNote ?? null,
        planSeriesId: p.planSeriesId,
        promotedFrom: p.promotedFrom ?? null,
        external: p.external ?? null,
      }));
      setUpcomingPlans(realPlans);
      Parse.Cloud.run("getCalendarPlanSeries", { calendarId })
        .then((r: { series?: SeriesSummary[] }) => setCalendarSeries(r.series || []))
        .catch((err: unknown) => console.warn("[PlansManager] getCalendarPlanSeries failed:", err));
      const page = await Parse.Cloud.run("getOrgCalendarPage", { shareId });
      // AI starter events (from the adopted AICalendar's snapshot) — shown
      // in Suggested Plans, not merged here. Never a host until the manager
      // "Plan This" and a real EventGroup gets created. Skip past dates so
      // the section doesn't accrue stale entries — Shape B events with a
      // locked dateISO in the past drop out here.
      const aiEvents = (page.aiSourceEvents || []) as Array<{
        // Activity headline (no venue/geography); null on pre-title rows.
        title?: string | null;
        name: string;
        time: string;
        venueLine: string;
        // The vibe-setting blurb. Present on every generated starter event and
        // rendered on the public page — it was missing from this type, so the
        // manager surfaces showed a blank description for a card that clearly
        // had one on /org.
        description?: string | null;
        tag: string;
        tagVariant?: "default" | "amber";
        isoDatetime?: string | null;
        dateISO?: string | null;
        imageUrl?: string | null;
        audienceTag?: string | null;
        uid?: string | null;
      }>;
      // Suggestions the owner/co-host deleted via dismissAiSourceEvent. The
      // server ships positions rather than filtering the array, because the
      // index is the key for interest counts and the hosting attach — so the
      // surviving entries have to keep their original positions. Filtering
      // here (after the index is captured, not before) preserves that.
      const dismissedAi = new Set<number>(
        Array.isArray(page.dismissedAiEventIndexes) ? page.dismissedAiEventIndexes : [],
      );
      // Starters already materialized into a live plan — the server resolves
      // these from the EventGroup's aiSourceEventUid stamp. The public /org
      // page has always skipped them; this rail did not, so a suggestion
      // someone hosted kept sitting in Suggested Plans as "Needs a host",
      // directly above the plan it had turned into.
      const hostedAi = new Set<number>(
        Array.isArray(page.hostedAiEventIndexes) ? page.hostedAiEventIndexes : [],
      );
      // `.date` is the FLOATING wall clock — the display value, read back in
      // FLOATING_EVENT_TZ. The resolver's `.instant` is what it compared to
      // Date.now() internally to retire past cards; nothing here needs it.
      const aiStarters: UpcomingPlan[] = aiEvents
        .map((ev, index) => ({
          ev,
          index,
          resolved: resolveAIEventDate(ev, page.orgTimezone ?? null).date,
        }))
        .filter((r) => r.resolved !== null && !dismissedAi.has(r.index) && !hostedAi.has(r.index))
        .map(({ ev, index, resolved }) => ({
          objectId: `ai-${index}`,
          title: ev.title || ev.name,
          description: ev.description || "",
          image: ev.imageUrl || null,
          expiryDate: (resolved as Date).toISOString(),
          timezone: null,
          time: ev.time,
          rsvpCount: 0,
          host: null,
          location: ev.venueLine ? { name: ev.name, address: ev.venueLine } : null,
          isAIStarter: true,
          aiEventIndex: index,
          aiEventUid: typeof ev.uid === "string" && ev.uid ? ev.uid : null,
          aiVenueLine: ev.venueLine,
          aiTag: ev.tag || "Event",
          aiTagVariant: ev.tagVariant === "amber" ? "amber" : "default",
        }));
      setAiStarterPlans(aiStarters);
      // Capture org context for the host modal's venue search + approval default.
      setOrgCity(page.orgCity ?? null);
      setOrgAddress(page.orgAddress ?? null);
      setOrgBlacklist(Array.isArray(page.orgBlacklistCategories) ? page.orgBlacklistCategories : []);
      setOrgExcludeKeywords(Array.isArray(page.orgExcludeKeywords) ? page.orgExcludeKeywords : []);
      setOrgBrandColor(page.orgBrandColor ?? null);
      setRequireApprovalDefault(page.requireApprovalDefault === true);
      // Generated and follower-shared ideas no longer ride in the public
      // `planIdeas`; the server sends them to the owner and co-hosts as
      // `dashboardIdeas`. (A server from before that split has no such field
      // and still sends everything in `planIdeas`.)
      const allIdeas = [...(page.planIdeas || []), ...(page.dashboardIdeas || [])].map(mapPlanIdea);
      // Dedupe by objectId (not title) — two distinct suggestions can share a
      // title (e.g. an owner manually adds one matching an AI suggestion), and
      // keying on title silently hid the newer row from this rail while the
      // public /org page (which doesn't dedupe) still showed it.
      const seen = new Set<string>();
      setPlanIdeas(allIdeas.filter((idea: PlanIdea) => {
        if (seen.has(idea.objectId)) return false;
        seen.add(idea.objectId);
        return true;
      }));
    } catch {
      // Failed
    } finally {
      setLoadingIdeas(false);
    }
  }

  // The owners' weekly email links here with ?idea=<id> ("Host this": the host
  // modal, filled in from the idea) or ?idea=<id>&ideaAction=assign ("Assign
  // host": the picker). Fires once, when the ideas have loaded, then drops the
  // params so a refresh doesn't reopen it.
  const ideaLinkHandled = useRef(false);
  useEffect(() => {
    if (ideaLinkHandled.current || loadingIdeas) return;
    const qs = new URLSearchParams(window.location.search);
    const ideaId = qs.get("idea");
    if (!ideaId) return;
    const linkedCal = qs.get("cal");
    if (linkedCal && linkedCal !== calendarId) return;
    ideaLinkHandled.current = true;
    const action = qs.get("ideaAction");
    qs.delete("idea");
    qs.delete("ideaAction");
    const rest = qs.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    const idea = planIdeas.find((p) => p.objectId === ideaId);
    if (!idea) {
      alert("That idea is no longer waiting for a host. It may already be on the calendar.");
      return;
    }
    if (action === "assign" && !idea.isFeatured) openAssignPicker(idea);
    else openIdeaDetail(idea);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingIdeas, planIdeas, calendarId]);

  // The phone header's + (it lives outside this component). Only a bump
  // after mount opens it, so coming back to the tab doesn't reopen New plan.
  const seenNewPlanNonce = useRef(newPlanNonce);
  useEffect(() => {
    if (newPlanNonce === seenNewPlanNonce.current) return;
    seenNewPlanNonce.current = newPlanNonce;
    resetForm();
    setShowCreateModal(true);
  }, [newPlanNonce]);

  function resetForm() {
    setCreatePlanPrefill(null);
    setEditingPlanId(null);
  }

  async function fetchPastPlans() {
    if (pastPlans !== null) return;
    setLoadingPast(true);
    try {
      const result = await Parse.Cloud.run("getCalendarPastPlans", { calendarId });
      setPastPlans(result.plans || []);
    } catch {
      setPastPlans([]);
    } finally {
      setLoadingPast(false);
    }
  }

  // Copy the plan's public direct link (/p/<eventGroupId>) to the clipboard so
  // the owner can share a single event without routing people through the whole
  // calendar page. Same canonical URL the SMS/share flows use.
  async function copyPlanLink(objectId: string, viaCalendarId?: string | null) {
    try {
      // A cross-promoted plan's link keeps recipients on THIS calendar
      // (?via=), not the host calendar's page with its follow prompts.
      const url = `${window.location.origin}/p/${objectId}${viaCalendarId ? `?via=${viaCalendarId}` : ""}`;
      await navigator.clipboard.writeText(url);
      setCopiedPlanId(objectId);
      setTimeout(() => setCopiedPlanId((cur) => (cur === objectId ? null : cur)), 2000);
    } catch {
      // Clipboard blocked (permissions / insecure context) — silently no-op;
      // the owner can still open the plan and share from there.
    }
  }

  // Suggestions have no /p/ page yet, so the link lands on the public
  // calendar with ?idea= (plan-idea rows) or ?aiEvent= (starter cards) — the
  // recipient can host it or mark interest there.
  async function copySuggestionLink(copyKey: string, param: "idea" | "aiEvent", value: string) {
    if (!calendarShareId) return;
    try {
      const url = `${window.location.origin}/org/${calendarShareId}?${param}=${encodeURIComponent(value)}`;
      await navigator.clipboard.writeText(url);
      setCopiedPlanId(copyKey);
      setTimeout(() => setCopiedPlanId((cur) => (cur === copyKey ? null : cur)), 2000);
    } catch {
      // Clipboard blocked — silently no-op, same as copyPlanLink.
    }
  }

  async function openPhotosModal(plan: PastPlan) {
    setPhotosModalPlan(plan);
    setModalPhotos(null);
    setModalRsvps(null);
    Parse.Cloud.run("getEventPhotos", { eventGroupId: plan.objectId })
      .then((result: { photos: EventPhoto[] }) => setModalPhotos(result.photos || []))
      .catch(() => setModalPhotos([]));
    Parse.Cloud.run("getPlanRsvps", { eventGroupId: plan.objectId })
      .then((result: PastPlanRsvp[]) =>
        setModalRsvps((result || []).filter((r) => r.status === "Accepted"))
      )
      .catch(() => setModalRsvps([]));
  }

  async function handleRegenerate() {
    if (tierLoaded && tier === "starter") {
      setShowUpgradeModal(true);
      return;
    }
    const REQUESTED = 3;
    setRegenerating(true);
    setPendingIdeaCount(REQUESTED);
    const startCount = planIdeas.length;
    try {
      await Parse.Cloud.run("generateCalendarPlansForOne", { calendarId, count: REQUESTED });
      const maxAttempts = 20;
      for (let i = 0; i < maxAttempts; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        try {
          const dash = await Parse.Cloud.run("getOrgDashboard", { calendarId });
          const page = await Parse.Cloud.run("getOrgCalendarPage", { shareId: dash.shareId });
          const rawIdeas = [...(page.planIdeas || []), ...(page.dashboardIdeas || [])].map(mapPlanIdea);
          const seenIds = new Set<string>();
          const ideas = rawIdeas.filter((idea: PlanIdea) => {
            if (seenIds.has(idea.objectId)) return false;
            seenIds.add(idea.objectId);
            return true;
          });
          // Show each idea the moment it lands and retire one placeholder,
          // rather than holding the whole batch back until the last one is
          // written. The poll used to break on the first idea it saw, so
          // ideas 2 and 3 appeared later with no indication they were coming.
          const arrived = ideas.length - startCount;
          if (arrived > 0) {
            setPlanIdeas(ideas);
            setPendingIdeaCount(Math.max(0, REQUESTED - arrived));
            if (arrived >= REQUESTED) break;
          }
        } catch {
          // Keep polling
        }
      }
    } catch (err) {
      console.error("Regenerate failed:", err);
    } finally {
      setRegenerating(false);
      setPendingIdeaCount(0);
    }
  }

  async function handleSubscriptionChange(newTier: string, billingPeriod: "monthly" | "yearly" = "monthly") {
    setSubscriptionLoading(true);
    try {
      if (newTier === "starter") {
        if (!confirm("Switching to Starter will cancel your subscription at the end of the current billing period. Continue?")) {
          setSubscriptionLoading(false);
          return;
        }
        await Parse.Cloud.run("cancelOrgSubscription", { calendarId });
        setTier("starter");
        setShowUpgradeModal(false);
      } else {
        const result = await Parse.Cloud.run("createOrgSubscriptionCheckout", {
          calendarId,
          tier: newTier,
          billingPeriod,
          returnUrl: `${window.location.origin}/dashboard/${orgId}?tab=calendars`,
        });
        if (result?.url) {
          window.location.href = result.url;
        } else {
          throw new Error("Checkout session could not be created.");
        }
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to update subscription";
      alert(message);
    } finally {
      setSubscriptionLoading(false);
    }
  }

  // Delete a starter suggestion (Groups.aiSourceEvents). These are plain JSON
  // with no objectId, so removePlanIdea does not apply — dismissAiSourceEvent
  // records the entry's uid on the calendar instead. Unlike handleRemoveIdea
  // below, a failure is surfaced: the server rejects non-owners, and a silently
  // swallowed 403 would look exactly like a successful delete until reload.
  async function handleDismissAiStarter(plan: UpcomingPlan) {
    const index = plan.aiEventIndex;
    if (typeof index !== "number") return;
    if (!confirm(`Delete the suggestion "${plan.title}"?`)) return;
    const previous = aiStarterPlans;
    setAiStarterPlans((prev) => prev.filter((p) => p.aiEventIndex !== index));
    try {
      await Parse.Cloud.run("dismissAiSourceEvent", { calendarId, eventIndex: index });
    } catch (err) {
      setAiStarterPlans(previous);
      const msg = err instanceof Error ? err.message : "Please try again.";
      alert(`Could not delete that suggestion. ${msg}`);
    }
  }

  async function handleRemoveIdea(ideaId: string) {
    // Warn the owner/co-host when followers have already marked interest —
    // deleting drops a suggestion people are waiting on, so make it deliberate.
    const idea = planIdeas.find((p) => p.objectId === ideaId);
    const interested = idea?.interestCount ?? 0;
    const message =
      interested > 0
        ? `${interested} follower${interested === 1 ? "" : "s"} ${interested === 1 ? "is" : "are"} interested in this suggested plan. Delete it anyway?`
        : "Remove this suggested plan?";
    if (!confirm(message)) return;
    try {
      await Parse.Cloud.run("removePlanIdea", { ideaId, calendarId });
      setPlanIdeas((prev) => prev.filter((p) => p.objectId !== ideaId));
      // Close the detail modal if it's open on the idea we just removed.
      setDetailIdea((cur) => (cur && cur.objectId === ideaId ? null : cur));
    } catch (err) {
      // Surfaced, not just logged: the server rejects non-owners, and a
      // console-only failure is indistinguishable from a successful delete
      // that simply left the card on screen. Matches handleDismissAiStarter.
      console.error("Failed to remove idea:", err);
      const msg = err instanceof Error ? err.message : "Please try again.";
      alert(`Could not delete that suggestion. ${msg}`);
    }
  }

  // Tap a suggestion card → open the full host modal (venue search + date/time),
  // identical to the public /org page. Owner tools branch off from inside it.
  function openIdeaDetail(idea: PlanIdea) {
    setDetailIdea(idea);
  }

  // Edit the SUGGESTION itself (server: updatePlanIdea). Unlike hosting, this
  // keeps it a "Needs a host" idea — no live plan is created.
  function primeIdeaEditor(form: { title: string; description: string; date: string; time: string; image: string | null }) {
    setIdeaEditForm(form);
    setIdeaImagePreview(null);
    setIdeaImageBase64(null);
    setIdeaEditError(null);
    // Alternative covers for this suggestion, keyed off its title — same
    // Unsplash source the create-plan modal uses.
    setIdeaUnsplashPhotos([]);
    const query = form.title.trim();
    if (query.length >= 3) {
      setIdeaUnsplashLoading(true);
      Parse.Cloud.run("searchUnsplashPhotos", { query })
        .then((results: { id: string; url: string; thumbUrl: string; alt: string; photographerName: string; photographerUrl: string }[]) => setIdeaUnsplashPhotos(results || []))
        .catch(() => setIdeaUnsplashPhotos([]))
        .finally(() => setIdeaUnsplashLoading(false));
    }
  }

  function closeIdeaEditor() {
    setEditingIdea(null);
    setEditingStarter(null);
  }

  function openIdeaEditor(idea: PlanIdea) {
    const spread = spreadDateOf(idea);
    primeIdeaEditor({
      title: idea.title,
      description: idea.description,
      date: spread ? spread.toISOString().split("T")[0] : "",
      time: idea.preferredTime ?? "",
      image: idea.image,
    });
    const loc = idea.location?.name ? idea.location : null;
    setIdeaVenueQuery(loc?.name || "");
    setIdeaVenue(loc ? { name: loc.name, address: loc.address || "", placeId: loc.placeId ?? null } : null);
    setEditingStarter(null);
    setEditingIdea(idea);
  }

  // `expiryDate` on a starter is the FLOATING wall clock stamped Z, so its
  // UTC date/time substrings are exactly the wall-clock the editor should show.
  function openStarterEditor(plan: UpcomingPlan) {
    primeIdeaEditor({
      title: plan.title,
      description: plan.description || "",
      date: plan.expiryDate.slice(0, 10),
      time: plan.expiryDate.slice(11, 16),
      image: plan.image,
    });
    setEditingIdea(null);
    setEditingStarter(plan);
  }

  async function handleSaveStarterEdit() {
    if (!editingStarter || typeof editingStarter.aiEventIndex !== "number") return;
    if (!ideaEditForm.title.trim()) {
      setIdeaEditError("Title is required.");
      return;
    }
    setIdeaEditBusy(true);
    setIdeaEditError(null);
    try {
      const res = await Parse.Cloud.run("updateAiSourceEvent", {
        calendarId,
        eventIndex: editingStarter.aiEventIndex,
        eventUid: editingStarter.aiEventUid || undefined,
        title: ideaEditForm.title.trim(),
        description: ideaEditForm.description.trim(),
        date: ideaEditForm.date || undefined,
        time: ideaEditForm.time || undefined,
        imageBase64: ideaImageBase64 || undefined,
        imageUrl: !ideaImageBase64 && ideaEditForm.image !== editingStarter.image
          ? ideaEditForm.image || undefined
          : undefined,
      });
      const ev = res?.event as { title?: string | null; name: string; description?: string | null; imageUrl?: string | null; isoDatetime?: string | null; time: string } | undefined;
      if (ev) {
        const index = editingStarter.aiEventIndex;
        setAiStarterPlans((prev) =>
          prev.map((p) =>
            p.aiEventIndex === index
              ? {
                  ...p,
                  title: ev.title || ev.name,
                  description: ev.description || "",
                  image: ev.imageUrl || null,
                  expiryDate: ev.isoDatetime || p.expiryDate,
                  time: ev.time,
                }
              : p,
          ),
        );
      }
      setEditingStarter(null);
    } catch (err) {
      console.error("Failed to update starter suggestion:", err);
      setIdeaEditError(err instanceof Error ? err.message : "Failed to save changes.");
    } finally {
      setIdeaEditBusy(false);
    }
  }

  // Cover upload inside the suggestion editor (HEIC-safe, 5MB cap) — mirrors
  // CreatePlanModal's handler.
  async function handleIdeaImageSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setIdeaEditError("Image must be under 5MB.");
      return;
    }
    try {
      const { preview, base64 } = await processImageFile(file);
      setIdeaImagePreview(preview);
      setIdeaImageBase64(base64);
      setIdeaEditError(null);
    } catch {
      setIdeaEditError("Could not process this image. Try a different file.");
    }
  }

  // Save edits to the suggestion in place (server: updatePlanIdea).
  async function handleSaveIdeaEdit() {
    if (!editingIdea) return;
    if (!ideaEditForm.title.trim()) {
      setIdeaEditError("Title is required.");
      return;
    }
    // Venue: absent = untouched, null = cleared, object = set (server contract).
    const original = editingIdea.location?.name ? editingIdea.location : null;
    let venue: { name: string; address: string; placeId: string | null } | null | undefined;
    if (!ideaVenueQuery.trim()) {
      venue = original ? null : undefined;
    } else if (!ideaVenue) {
      setIdeaEditError("Pick the venue from the suggestions list.");
      return;
    } else if (!original || ideaVenue.name !== original.name || (ideaVenue.placeId ?? null) !== (original.placeId ?? null)) {
      venue = ideaVenue;
    }
    setIdeaEditBusy(true);
    setIdeaEditError(null);
    try {
      const res = await Parse.Cloud.run("updatePlanIdea", {
        venue,
        calendarPlanId: editingIdea.objectId,
        title: ideaEditForm.title.trim(),
        description: ideaEditForm.description.trim(),
        // Anchor the preferred date at local noon so it never day-shifts.
        date: ideaEditForm.date ? new Date(`${ideaEditForm.date}T12:00:00`).toISOString() : undefined,
        // Optional start time; empty string clears any prior value server-side.
        time: ideaEditForm.time,
        // Cover photo — an upload beats a picked URL (server applies the same
        // precedence); both omitted leaves the existing cover untouched.
        imageBase64: ideaImageBase64 || undefined,
        imageUrl: !ideaImageBase64 && ideaEditForm.image !== editingIdea.image
          ? ideaEditForm.image || undefined
          : undefined,
      });
      const updated = res?.idea as { title: string; description: string; image: string | null; date: string | null; datePinned?: boolean; preferredTime?: string | null; location?: PlanIdea["location"] } | undefined;
      if (updated) {
        // Merge server truth (incl. datePinned) so the card immediately shows
        // the edited date instead of the auto-spread one.
        const patch = {
          title: updated.title,
          description: updated.description,
          image: updated.image,
          date: updated.date ?? null,
          datePinned: updated.datePinned === true,
          preferredTime: updated.preferredTime ?? null,
          location: updated.location ?? null,
        };
        setPlanIdeas((prev) =>
          prev.map((p) =>
            p.objectId === editingIdea.objectId ? { ...p, ...patch, date: patch.date ?? p.date } : p,
          ),
        );
        // Keep the detail modal in sync if it's open on the same idea.
        setDetailIdea((cur) =>
          cur && cur.objectId === editingIdea.objectId
            ? { ...cur, ...patch, date: patch.date ?? cur.date }
            : cur,
        );
      }
      setEditingIdea(null);
    } catch (err) {
      console.error("Failed to update suggestion:", err);
      setIdeaEditError(err instanceof Error ? err.message : "Failed to save changes.");
    } finally {
      setIdeaEditBusy(false);
    }
  }

  // Assign a member as the host of a suggestion — publishes it live hosted by
  // them (server: assignPlanIdeaHost). Owner/co-host only; the Calendars tab
  // is already gated to those roles.
  // Open the assign picker AND kick off the ranked suggested-hosts fetch for
  // this idea (fetched on open, not in an effect, so the picker opens
  // instantly and candidates stream in).
  function openAssignPicker(idea: PlanIdea) {
    setAssignError(null);
    const start = spreadDateOf(idea) ? null : startDateOf(idea);
    setAssignDate(start ? ymdLocal(start) : "");
    setHostSearch("");
    setAssigningIdea(idea);
    setHostCandidates(null);
    if (!idea.objectId || idea.isFeatured) return;
    setLoadingCandidates(true);
    Parse.Cloud.run("getSuggestionHostCandidates", { ideaId: idea.objectId })
      .then((r: { candidates?: HostCandidate[] }) => setHostCandidates(r.candidates || []))
      .catch((err: unknown) => {
        console.warn("[PlansManager] getSuggestionHostCandidates failed:", err);
        setHostCandidates([]);
      })
      .finally(() => setLoadingCandidates(false));
  }

  // Host-ask draft for the nudge composer. Same voice rules as the
  // re-engagement draft: signed with the calendar the link opens (see the
  // setOrgName call above), human-readable link, no em dash.
  // The ?idea= param deep-links to THIS suggestion on the public page (the
  // /org page auto-opens its hosting flow), so the tap lands on the plan
  // itself rather than the whole calendar.
  function hostAskDraft(ask: { candidate: HostCandidate; idea: PlanIdea }): string {
    const hostFirst = String(Parse.User.current()?.get("full_name") || "")
      .trim()
      .split(/\s+/)[0];
    const first = ask.candidate.name.trim().split(/\s+/)[0] || "there";
    const from = hostFirst ? `it's ${hostFirst} from ${orgName}` : `it's ${orgName}`;
    const link = calendarShareId
      ? ` Claim it here: https://www.os.joinleaf.com/org/${calendarShareId}?idea=${ask.idea.objectId}`
      : "";
    const title = String(ask.idea.title || "").replace(/\s+/g, " ").trim();
    return `Hey ${first}, ${from}. Would you host "${title}"? It's really easy, for most plans you just show up and keep the group chat going.${link}`;
  }

  async function handleAssignHost(idea: PlanIdea, hostUserId: string) {
    setAssignBusyUserId(hostUserId);
    setAssignError(null);
    try {
      const spread = spreadDateOf(idea);
      // The idea's date is anchored at local NOON (see updatePlanIdea), so
      // sending it raw published the plan at 12pm and dropped the owner's
      // preferred start time entirely. Fold in `preferredTime` (default 6pm)
      // and stamp an explicit tz offset — the exact shape HostIdeaModal sends —
      // so the server anchors the wall-clock in the caller's zone.
      let date: string | undefined;
      if (spread) {
        const dateVal = `${spread.getFullYear()}-${String(spread.getMonth() + 1).padStart(2, "0")}-${String(spread.getDate()).padStart(2, "0")}`;
        date = localDateTimeWithOffset(dateVal, idea.preferredTime || "18:00");
      } else if (assignDate) {
        // A dashboard idea has no day of its own; the picker asked for one.
        date = localDateTimeWithOffset(assignDate, idea.preferredTime || "18:00");
      } else {
        date = idea.date || undefined;
      }
      if (!date) {
        setAssignError("Pick a date for this plan first.");
        return;
      }
      await Parse.Cloud.run("assignPlanIdeaHost", {
        calendarPlanId: idea.objectId,
        hostUserId,
        date,
      });
      // Drop the idea from the rail immediately, then refetch so the new live
      // plan folds into Upcoming without a hard refresh (matches onHosted).
      setPlanIdeas((prev) => prev.filter((p) => p.objectId !== idea.objectId));
      setAssigningIdea(null);
      await fetchPlanIdeas();
    } catch (err) {
      console.error("Failed to assign host:", err);
      setAssignError(err instanceof Error ? err.message : "Failed to assign host");
    } finally {
      setAssignBusyUserId(null);
    }
  }

  // Owner controls on a host-managed series. Every call returns the fresh
  // series row, so the chip and actions update without a full refetch.
  async function runSeriesAction(seriesId: string, fn: string, params: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setSeriesBusy(seriesId);
    setSeriesError(null);
    try {
      const r = (await Parse.Cloud.run(fn, params)) as { series?: SeriesSummary };
      if (r?.series) {
        setCalendarSeries((prev) => prev.map((s) => (s.id === seriesId ? r.series! : s)));
      } else {
        setCalendarSeries((prev) => prev.filter((s) => s.id !== seriesId));
        fetchPlanIdeas();
      }
      setChangingSeriesHostFor(null);
    } catch (err) {
      setSeriesError(isSeriesLimitError(err) ? err.message : err instanceof Error ? err.message : "That didn't go through.");
    } finally {
      setSeriesBusy(null);
    }
  }

  async function handleEndSeries(ideaSeriesId: string) {
    if (!confirm("End this recurring idea? Future instances will stop being created. The current idea stays.")) return;
    try {
      await Parse.Cloud.run("endIdeaSeries", { ideaSeriesId });
      setPlanIdeas((prev) => prev.map((p) => p.ideaSeriesId === ideaSeriesId ? { ...p, ideaSeriesId: null } : p));
      // Keep the detail modal's copy in sync so the "End series" button drops.
      setDetailIdea((cur) => (cur && cur.ideaSeriesId === ideaSeriesId ? { ...cur, ideaSeriesId: null } : cur));
    } catch (err) {
      console.error("Failed to end series:", err);
      alert(err instanceof Error ? err.message : "Failed to end series");
    }
  }

  function handleDuplicatePlan(plan: PlanDetailData, pollOptions?: { date: string; time: string }[]) {
    setCreatePlanPrefill({
      title: plan.title,
      description: plan.description,
      venue: plan.location,
      imageUrl: plan.image,
      capacity: plan.capacity != null ? String(plan.capacity) : undefined,
      hostNote: plan.hostNote || undefined,
      // The plan being copied IS the subject — no "describe it" prompt bar.
      hidePromptBar: true,
      ...(plan.isPoll ? { mode: "poll" as const, pollOptions } : {}),
    });
    setEditingPlanId(null);
    setSelectedPlan(null);
    setShowCreateModal(true);
  }

  function handleEditPlan(plan: PlanDetailData, pollOptions?: { date: string; time: string }[], pollClosesAt?: string) {
    if (plan.isPoll) {
      setCreatePlanPrefill({
        title: plan.title,
        description: plan.description,
        venue: plan.location,
        imageUrl: plan.image,
        mode: "poll",
        pollOptions,
        pollClosesAt,
        hideVenueUntilRsvp: plan.hideVenueUntilRsvp,
        requireApproval: plan.requireApproval,
      });
      setEditingPlanId(plan.objectId);
      setSelectedPlan(null);
      setShowCreateModal(true);
      return;
    }
    const planDate = plan.date ? formatDateInputInTimezone(plan.date, plan.timezone) : "";
    // For multi-stop plans the primary Venue field stays at stop 0; stops
    // 1..N flow into `additionalStops`. Poll edits keep single-venue since
    // the poll surface itself is single-card.
    const extraStops = (plan.locations || []).slice(1).map((loc) => ({
      objectId: loc.objectId ?? null,
      name: loc.name || "",
      address: loc.address || "",
      placeId: null,
      time: loc.time || null,
    }));
    setCreatePlanPrefill({
      title: plan.title,
      description: plan.description,
      venue: plan.location,
      date: planDate,
      time: plan.time || "",
      imageUrl: plan.image,
      // Both must round-trip: updatePlanDetails clears whatever the form
      // doesn't send back.
      capacity: plan.capacity != null ? String(plan.capacity) : undefined,
      hostNote: plan.hostNote || undefined,
      hideVenueUntilRsvp: plan.hideVenueUntilRsvp,
      requireApproval: plan.requireApproval,
      reconfirmMode: plan.reconfirmMode,
      guestListVisibility: plan.guestListVisibility,
      additionalStops: extraStops.length > 0 ? extraStops : undefined,
    });
    setEditingPlanId(plan.objectId);
    setSelectedPlan(null);
    setShowCreateModal(true);
  }

  /**
   * Repeat a past plan — reopens the plan modal carrying everything the
   * original had EXCEPT its date, which is deliberately left blank: the one
   * decision a repeat actually requires is "when". The modal fills that gap
   * with date insights scoped to this plan's event type (`insightCategory` →
   * getPlanTimingHints), so the empty field comes with an answer rather than
   * just a cursor.
   *
   * Creates a NEW plan (no `editingPlanId`) — the past plan, its RSVPs and
   * its photos are history and stay untouched.
   */
  function handleRepeatPlan(plan: PastPlan) {
    // Stop 0 is the primary Venue field; 1..N are the extra stops. Fall back
    // to the singular `location` shortcut for plans saved before the past-plan
    // payload carried the full itinerary.
    const stops = plan.locations && plan.locations.length > 0
      ? plan.locations
      : plan.location
        ? [{ objectId: null, name: plan.location.name, address: plan.location.address, placeId: plan.location.placeId ?? null, time: null }]
        : [];
    const primary = stops[0];
    const extraStops = stops.slice(1).map((loc) => ({
      // No objectId: a repeat writes new stops rather than re-pointing at the
      // past plan's DBLocation rows, so editing the copy can't rewrite history.
      objectId: null,
      name: loc.name || "",
      address: loc.address || "",
      placeId: loc.placeId ?? null,
      time: loc.time || null,
    }));

    setCreatePlanPrefill({
      title: plan.title,
      description: plan.description,
      venue: primary
        ? { name: primary.name || "", address: primary.address || "", placeId: primary.placeId ?? null }
        : null,
      // Intentionally omitted: `date`. Everything else carries over.
      time: plan.time || "",
      capacity: plan.capacity != null ? String(plan.capacity) : undefined,
      imageUrl: plan.image,
      hideVenueUntilRsvp: plan.hideVenueUntilRsvp,
      requireApproval: plan.requireApproval,
      reconfirmMode: plan.reconfirmMode,
      guestListVisibility: plan.guestListVisibility,
      additionalStops: extraStops.length > 0 ? extraStops : undefined,
      coverSeed: plan.title,
      // Repeat carries the whole subject over; only the date is open, so the
      // "describe it" prompt bar has nothing left to draft.
      hidePromptBar: true,
      insightCategory: plan.category || null,
      justification: `Repeating "${plan.title}" from ${new Date(plan.expiryDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...(plan.timezone ? { timeZone: plan.timezone } : {}) })}. Pick a new date below.`,
    });
    setEditingPlanId(null);
    // Close the recap if the repeat was launched from inside it.
    setPhotosModalPlan(null);
    setModalPhotos(null);
    setModalRsvps(null);
    setShowCreateModal(true);
  }

  // The calendar's stored "suggested plans off" setting is not read here: it
  // was about what members see, its switch is gone, and this rail is the
  // manager's own. The public calendar still honours it.
  const suggestedCount = planIdeas.length + aiStarterPlans.length;
  const mobileTab = mobileSuggested ? "suggested" : planTense;
  const mobileTabs: { id: "upcoming" | "past" | "suggested"; label: string; pick: () => void }[] = [
    { id: "upcoming", label: "Upcoming", pick: () => { setMobileSuggested(false); setPlanTense("upcoming"); } },
    { id: "past", label: "Past", pick: () => { setMobileSuggested(false); setPlanTense("past"); fetchPastPlans(); } },
    { id: "suggested", label: "Suggested", pick: () => setMobileSuggested(true) },
  ];

  return (
    <div className="space-y-10">
        {/* Phones: Upcoming / Past / Suggested tabs right under the header,
            with the calendar's ⋯ menu at the end. New plan is the header's +. */}
        <div className="lg:hidden -mx-4 sm:-mx-6 -mt-5 px-4 sm:px-6 flex items-center justify-between gap-2 border-b border-zinc-100">
          <div role="tablist" className="flex gap-5 min-w-0 overflow-x-auto no-scrollbar">
            {mobileTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={mobileTab === t.id}
                onClick={t.pick}
                className={`py-3 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors ${
                  mobileTab === t.id ? "border-zinc-900 text-zinc-900 font-semibold" : "border-transparent text-zinc-500"
                }`}
              >
                {t.label}
                {t.id === "suggested" && suggestedCount > 0 && (
                  <span className="ml-1 text-xs font-normal text-zinc-400">{suggestedCount}</span>
                )}
              </button>
            ))}
          </div>
          {mobileActions}
        </div>

        {/* Once per owner: crew suggestions are on, and where to change them.
            Desktop only; on phones the ⋯ menu's Edit calendar holds the switch. */}
        {isOwner && <CrewsNotice key={calendarId} orgId={orgId} calendarId={calendarId} />}

        {/* Plans (Upcoming / Past) */}
        <section className={mobileSuggested ? "max-lg:hidden" : undefined}>
          {/* The Upcoming / Past switch is the section's title; New sits
              opposite it. Phones use the tabs above instead. */}
          <div className="hidden lg:flex items-center justify-between gap-3 mb-4">
            <h2 className="sr-only">{planTense === "upcoming" ? "Upcoming" : "Past"} plans</h2>
            <div className="flex gap-1 border border-zinc-200 rounded-lg p-0.5">
              <button
                onClick={() => setPlanTense("upcoming")}
                className={`px-3 py-1.5 text-xs uppercase tracking-widest font-bold rounded-md transition-colors ${
                  planTense === "upcoming" ? "bg-zinc-900 text-white" : "text-zinc-500 hover:text-zinc-900"
                }`}
              >
                Upcoming
              </button>
              <button
                onClick={() => { setPlanTense("past"); fetchPastPlans(); }}
                className={`px-3 py-1.5 text-xs uppercase tracking-widest font-bold rounded-md transition-colors ${
                  planTense === "past" ? "bg-zinc-900 text-white" : "text-zinc-500 hover:text-zinc-900"
                }`}
              >
                Past
              </button>
            </div>
            <button
              onClick={() => { resetForm(); setShowCreateModal(true); }}
              className="inline-flex items-center gap-1 h-8 border border-zinc-200 rounded-full px-3 text-xs font-medium text-zinc-600 hover:border-zinc-400 hover:text-zinc-900 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> New plan
            </button>
          </div>

          {/* Host-managed series: who runs it, where it stands, owner controls. */}
          {planTense === "upcoming" && calendarSeries.some((s) => s.hostManaged) && (
            <div className="mb-4 space-y-2">
              {calendarSeries
                .filter((s) => s.hostManaged)
                .map((s) => {
                  const chip = seriesStatusChip(s);
                  const chipClass =
                    chip.tone === "green"
                      ? "bg-emerald-100 text-emerald-700"
                      : chip.tone === "amber"
                        ? "bg-amber-100 text-amber-700"
                        : chip.tone === "red"
                          ? "bg-red-100 text-red-700"
                          : "bg-zinc-100 text-zinc-600";
                  const busy = seriesBusy === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`border rounded-lg px-3 py-2.5 transition-colors ${highlightSeriesId === s.id ? "border-zinc-900" : "border-zinc-100"}`}
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <Repeat className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        <span className="text-sm font-medium truncate">{s.title}</span>
                        <span className="text-xs text-zinc-400 truncate">
                          Hosted by {s.host?.name || "—"}
                          {s.rule.label ? ` · ${s.rule.label}` : ""}
                        </span>
                        <span className={`inline-block px-2 py-[3px] rounded-[5px] text-[9px] font-semibold tracking-[0.08em] uppercase ${chipClass}`}>
                          {chip.label}
                        </span>
                        <div className="ml-auto flex items-center gap-3 text-[11px] font-medium">
                          <button
                            disabled={busy}
                            onClick={() => openChangeSeriesHost(s.id)}
                            className="text-zinc-500 hover:text-zinc-900 transition-colors disabled:opacity-50"
                          >
                            Change host
                          </button>
                          {s.hostStatus === "invited" && !s.pausedReason && (
                            <button
                              disabled={busy}
                              onClick={() => runSeriesAction(s.id, "resendSeriesInvite", { seriesId: s.id })}
                              className="text-zinc-500 hover:text-zinc-900 transition-colors disabled:opacity-50"
                            >
                              Resend invite
                            </button>
                          )}
                          {s.pausedReason && s.hostStatus !== "declined" && (
                            <button
                              disabled={busy}
                              onClick={() => runSeriesAction(s.id, "resumePlanSeries", { seriesId: s.id })}
                              className="text-zinc-500 hover:text-zinc-900 transition-colors disabled:opacity-50"
                            >
                              Resume
                            </button>
                          )}
                          <button
                            disabled={busy}
                            onClick={() =>
                              runSeriesAction(
                                s.id,
                                "cancelPlanSeries",
                                { planSeriesId: s.id },
                                `End ${s.title}? Already-scheduled plans stay; nothing new is scheduled and ${s.host?.firstName || "the host"} stops getting reminders.`,
                              )
                            }
                            className="text-red-500 hover:text-red-700 transition-colors disabled:opacity-50"
                          >
                            End series
                          </button>
                        </div>
                      </div>
                      {s.skippedCycles.length > 0 && (
                        <p className="text-[11px] text-zinc-400 mt-1">
                          Skipped: {s.skippedCycles.map((c) => c.monthLabel).filter(Boolean).join(", ")}
                        </p>
                      )}
                      {changingSeriesHostFor === s.id && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-zinc-400 mr-1">Hand it to:</span>
                          {seriesHostCandidates === null && (
                            <RefreshCw className="w-3 h-3 animate-spin text-zinc-400" />
                          )}
                          {seriesHostCandidates && seriesHostCandidates.length > 0 && (
                            <PersonSearchInput value={hostSearch} onChange={setHostSearch} className="w-44" />
                          )}
                          {(seriesHostCandidates || [])
                            .filter((m) => m.id !== s.host?.id && matchesPersonSearch(m.name, hostSearch))
                            .map((m) => (
                              <button
                                key={m.id}
                                disabled={busy || !m.hasPhone}
                                title={m.hasPhone ? undefined : "No phone on file — can't be texted"}
                                onClick={() => runSeriesAction(s.id, "changeSeriesHost", { seriesId: s.id, hostUserId: m.id })}
                                className="px-2.5 py-1 rounded-full border border-zinc-200 text-[11px] text-zinc-700 hover:border-zinc-400 transition-colors disabled:opacity-50"
                              >
                                {hostCandidateLabel(m)}
                              </button>
                            ))}
                          {seriesHostCandidates && seriesHostCandidates.length === 0 && (
                            <span className="text-[11px] text-zinc-400">Nobody has followed or RSVP&apos;d yet.</span>
                          )}
                          {seriesHostCandidates && seriesHostCandidates.length > 0 && hostSearch.trim() &&
                            !seriesHostCandidates.some((m) => m.id !== s.host?.id && matchesPersonSearch(m.name, hostSearch)) && (
                            <span className="text-[11px] text-zinc-400">No one matches &ldquo;{hostSearch.trim()}&rdquo;.</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              {seriesError && <p className="text-xs text-red-500">{seriesError}</p>}
            </div>
          )}

          {planTense === "upcoming" ? (
            upcomingPlans.length > 0 ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
                {/* A month waiting on its series host is not a plan yet — a
                    ghost card so the owner sees what's pending. Not clickable. */}
                {calendarSeries
                  .filter((s) => s.hostManaged && s.isActive && !s.pausedReason && s.proposal?.proposedAt)
                  .map((s) => (
                    <div
                      key={`ghost-${s.id}`}
                      className="border border-dashed border-zinc-300 rounded-lg min-w-0 bg-zinc-50/60"
                      aria-label={`${s.title}: waiting on ${s.host?.firstName || "the host"} to confirm ${s.proposal!.whenLabel}`}
                    >
                      <div className="w-full h-28 flex items-center justify-center">
                        <Repeat className="w-6 h-6 text-zinc-300" />
                      </div>
                      <div className="p-3">
                        <h4 className="font-medium text-sm mb-1 truncate text-zinc-500">{s.title}</h4>
                        <p className="text-xs text-zinc-400">
                          Waiting on {s.host?.firstName || "the host"} to confirm {s.proposal!.whenLabel}
                        </p>
                      </div>
                    </div>
                  ))}
                {upcomingPlans.map((plan) => (
                  <div
                    key={plan.objectId}
                    onClick={() => setSelectedPlan(plan)}
                    className="group relative border rounded-lg overflow-hidden hover:border-zinc-200 transition-colors min-w-0 cursor-pointer border-zinc-100"
                  >
                    <div className="relative">
                      <PlanImage src={plan.image} alt={plan.title} className="w-full h-28" />
                      <CoverDateTile iso={plan.expiryDate} timezone={plan.timezone} />
                      {planWeather[plan.objectId] && <CoverWeather weather={planWeather[plan.objectId]} />}
                      {plan.promotedFrom && <CrossPromoPhotoBadge source={plan.promotedFrom} />}
                    </div>
                    <div className="p-3">
                      <h4 className="font-medium text-sm mb-1 truncate">{plan.title}</h4>
                      <div className="flex items-center justify-between text-xs text-zinc-400">
                        {/* Byline. A virtual host reads as a person here by
                            design (the persona fronts the plan publicly), so
                            the only manager-side tell is a small filled dot
                            in a fixed spot ahead of the name — same position
                            on every card, survives name truncation, and costs
                            no width against the RSVP count. */}
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className={`truncate ${plan.awaitingHost ? "text-rose-600" : ""}`}>{plan.hostByline || plan.host?.name || "You"}</span>
                        </span>
                        <div className="flex items-center gap-2 shrink-0 ml-2">
                          <span>{plan.rsvpCount} RSVPs</span>
                          {/* Text friends about this plan, one Messages
                              composer at a time (the app's queue). Only for
                              plans this calendar hosts. */}
                          {nativeText && !plan.promotedFrom && (
                            <a
                              href={`leaf://text-friends/${calendarId}?plan=${plan.objectId}`}
                              onClick={(e) => e.stopPropagation()}
                              title="Text friends about this plan"
                              aria-label="Text friends about this plan"
                              className="p-1 -m-1 rounded text-zinc-300 hover:text-zinc-700 transition-colors"
                            >
                              <MessageSquareText className="w-3.5 h-3.5" />
                            </a>
                          )}
                          {/* Quiet copy-link icon — grabs the shareable /p/<id>
                              URL without opening the plan or the public
                              calendar. Kept out of the hover overlay so the
                              cover stays a clean Details/Chat affordance. */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyPlanLink(plan.objectId, plan.promotedFrom ? calendarId : null);
                            }}
                            title="Copy direct link to this plan"
                            aria-label="Copy direct link to this plan"
                            className="p-1 -m-1 rounded text-zinc-300 hover:text-zinc-700 transition-colors"
                          >
                            {copiedPlanId === plan.objectId ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Link2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                    {/* Hover overlay — Chat over the cover image. No Details
                        button: clicking anywhere on the card opens the plan,
                        and one centered button stays clear of the date tile
                        and the forecast in the cover's corners. */}
                    <div className="absolute inset-x-0 top-0 h-28 bg-zinc-900/70 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none group-hover:pointer-events-auto">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setChatPlanId(plan.objectId);
                        }}
                        className="inline-flex items-center gap-1.5 bg-white text-zinc-900 text-[11px] font-bold uppercase tracking-widest px-2.5 py-1.5 rounded-full hover:bg-zinc-50 transition-colors"
                      >
                        <MessageCircle className="w-3 h-3" />
                        Chat
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-zinc-400">No upcoming plans yet.</p>
            )
          ) : loadingPast ? (
            <div className="flex items-center justify-center py-10">
              <RefreshCw className="w-4 h-4 animate-spin text-zinc-400" />
            </div>
          ) : pastPlans && pastPlans.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {pastPlans.map((plan) => (
                // Div rather than a button: the card opens the recap, but it
                // also holds its own Repeat action, and a button can't nest.
                <div
                  key={plan.objectId}
                  role="button"
                  tabIndex={0}
                  onClick={() => openPhotosModal(plan)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openPhotosModal(plan);
                    }
                  }}
                  className="group text-left border border-zinc-100 rounded-lg overflow-hidden hover:border-zinc-200 transition-colors flex cursor-pointer focus:outline-none focus-visible:border-zinc-400"
                >
                  <div className="relative w-24 h-24 flex-shrink-0">
                    <PlanImage
                      src={plan.image}
                      alt={plan.title}
                      className="w-24 h-24"
                    />
                    <CoverDateTile iso={plan.expiryDate} timezone={plan.timezone} past />
                    {/* Repeat — re-host this plan on a new date. Icon-only on
                        the cover so it never competes for width with the
                        stats row (which is nowrap and clips on a narrow card).
                        Always rendered, not hover-only, so it's reachable on
                        touch. */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRepeatPlan(plan);
                      }}
                      title={`Repeat "${plan.title}" on a new date`}
                      aria-label={`Repeat "${plan.title}" on a new date`}
                      className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-white/85 text-zinc-600 backdrop-blur-sm hover:bg-white hover:text-zinc-900 transition-colors"
                    >
                      <Repeat className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="p-3 flex-1 min-w-0">
                    <h4 className="font-medium text-sm mb-2 truncate">{plan.title}</h4>
                    <div className="flex items-center gap-3 text-[11px] text-zinc-500">
                      {plan.rsvpCount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 whitespace-nowrap">
                          <UserCheck className="w-3 h-3" />
                          {plan.attendanceCount}/{plan.rsvpCount} attended
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <Users className="w-3 h-3" />
                          0 RSVPs
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <Camera className="w-3 h-3" />
                        {plan.photoCount} {plan.photoCount === 1 ? "photo" : "photos"}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-zinc-400">No past plans yet.</p>
          )}
        </section>

        {/* Existing Plan Ideas */}
        <section className={mobileSuggested ? undefined : "max-lg:hidden"}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold uppercase tracking-widest text-zinc-400">
              Suggested Plans ({suggestedCount})
            </h2>
            <button
              onClick={handleRegenerate}
              disabled={regenerating}
              className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-900 transition-colors disabled:opacity-50"
            >
              {tierLoaded && tier === "starter" ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? "animate-spin" : ""}`} />
              )}
              {regenerating ? "Generating..." : "Regenerate"}
            </button>
          </div>

          {loadingIdeas ? (
            <div className="flex items-center justify-center py-10">
              <div className="w-5 h-5 border-2 border-zinc-300 border-t-zinc-900 rounded-full animate-spin" />
            </div>
          ) : planIdeas.length === 0 && aiStarterPlans.length === 0 ? (
            <p className="text-sm text-zinc-400 py-4">No suggested plans yet.</p>
          ) : (
            // Same card language as the Upcoming row (image-top, compact),
            // just a touch narrower. Owner/co-host actions reveal on hover
            // (always visible on touch, where there's no hover). Interleaves
            // real PlanIdeas with AI-starter events (from an adopted
            // AICalendar) in one date-sorted row — each keeps its own card
            // and click behavior since they're backed by different models.
            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
              {[
                ...planIdeas.map((idea) => ({
                  kind: "idea" as const,
                  idea,
                  sortTime: spreadDateOf(idea)?.getTime() ?? Number.POSITIVE_INFINITY,
                })),
                ...aiStarterPlans.map((plan) => ({
                  kind: "aiStarter" as const,
                  plan,
                  sortTime: new Date(plan.expiryDate).getTime(),
                })),
              ]
                .sort((a, b) => a.sortTime - b.sortTime)
                .map((item) =>
                  item.kind === "idea" ? (
                    // Tapping the card opens the detail + self-host modal
                    // (openIdeaDetail); the owner/co-host actions — host, edit
                    // the suggestion, assign — live in that modal. Delete is
                    // ALSO surfaced inline, because in the modal it sits below
                    // the whole hosting form and was effectively undiscoverable.
                    <IdeaCard
                      key={`idea-${item.idea.objectId}`}
                      idea={item.idea}
                      date={spreadDateOf(item.idea)}
                      onClick={() => openIdeaDetail(item.idea)}
                      onDelete={
                        item.idea.isFeatured || item.idea.sourceKind === "featured"
                          ? undefined
                          : () => handleRemoveIdea(item.idea.objectId)
                      }
                      onCopyLink={
                        item.idea.isFeatured || item.idea.sourceKind === "featured" || !calendarShareId
                          ? undefined
                          : () => copySuggestionLink(item.idea.objectId, "idea", item.idea.objectId)
                      }
                      linkCopied={copiedPlanId === item.idea.objectId}
                    />
                  ) : (
                    // AI starter → open the New Plan drawer prefilled so the
                    // manager can convert it into a real plan.
                    <AIStarterCard
                      key={`ai-${item.plan.objectId}`}
                      plan={item.plan}
                      onEdit={() => openStarterEditor(item.plan)}
                      onDelete={() => handleDismissAiStarter(item.plan)}
                      onCopyLink={
                        calendarShareId && item.plan.aiEventIndex !== undefined
                          ? () =>
                              copySuggestionLink(
                                item.plan.objectId,
                                "aiEvent",
                                item.plan.aiEventUid ?? String(item.plan.aiEventIndex),
                              )
                          : undefined
                      }
                      linkCopied={copiedPlanId === item.plan.objectId}
                      onClick={() => {
                        setCreatePlanPrefill({
                          // Identity of the card, not just its contents: the
                          // drawer used to pass title/venue/date only, so the
                          // plan it created had no link back and this card
                          // stayed up as "Needs a host" beside it.
                          aiSourceEventUid: item.plan.aiEventUid,
                          aiSourceEventIndex: item.plan.aiEventIndex,
                          title: item.plan.title,
                          description: item.plan.description || "",
                          venue: item.plan.location
                            ? { name: item.plan.location.name, address: item.plan.aiVenueLine || item.plan.location.address, placeId: null }
                            : null,
                          date: item.plan.expiryDate.slice(0, 10),
                          time: item.plan.time || undefined,
                        });
                        setShowCreateModal(true);
                      }}
                    />
                  )
                )}

              {/* Ideas arrive one at a time: the AI-starter cards ship with
                  the first payload while each PlanIdea is a separate
                  generation the poll below picks up seconds apart. Without
                  these the rail renders two cards and looks finished, then
                  silently grows. One placeholder per idea still expected. */}
              {regenerating &&
                Array.from({ length: pendingIdeaCount }).map((_, i) => (
                  <SuggestedPlanSkeleton key={`idea-pending-${i}`} />
                ))}
            </div>
          )}
        </section>

      {/* Per-plan chat drawer — right-side slide-over. Opens from the
          hover overlay's Chat button so the owner stays inside the
          dashboard rather than navigating to /chat/[eventGroupId]. */}
      {chatPlanId && (
        <PlanChatDrawer
          eventGroupId={chatPlanId}
          onClose={() => setChatPlanId(null)}
        />
      )}

      {/* Host-a-suggestion modal — the same modal the public /org page uses
          (Google Places venue search + date/time/note), opened when a suggestion
          card is tapped. Owner tools (edit the suggestion, assign, virtual host,
          delete) branch off from inside it. */}
      {detailIdea && (
        <HostIdeaModal
          idea={detailIdea}
          prefillDate={startDateOf(detailIdea)}
          // Featured hosts through requestCustomPlanViaWeb, which is keyed by
          // shareId — hostPlanIdea has no row to look up.
          shareId={calendarShareId}
          orgCity={orgCity}
          orgAddress={orgAddress}
          tier={tier}
          brandColor={orgBrandColor}
          requireApprovalDefault={requireApprovalDefault}
          blacklistCategories={orgBlacklist}
          excludeKeywords={orgExcludeKeywords}
          onClose={() => setDetailIdea(null)}
          onHosted={() => {
            // Idea is now a live plan — drop it from the rail and refresh so it
            // appears under Upcoming.
            setPlanIdeas((prev) => prev.filter((p) => p.objectId !== detailIdea.objectId));
            fetchPlanIdeas();
          }}
          // Owner tools all operate on a CalendarGeneratedPlan row: edit
          // (updatePlanIdea), assign (assignPlanIdeaHost), delete
          // (removePlanIdea), end series. A featured suggestion has no such row
          // — every one of these would call its cloud function against a
          // FeaturedSuggestion id and fail. Omitting the callbacks is what hides
          // the buttons (HostIdeaModal treats them as optional), so the card
          // stays hostable and nothing else is offered. Removing a featured
          // suggestion is an admin action in the admin portal, not an owner one.
          onEditSuggestion={detailIdea.isFeatured ? undefined : () => { const idea = detailIdea; setDetailIdea(null); openIdeaEditor(idea); }}
          onAssignHost={detailIdea.isFeatured ? undefined : () => { const idea = detailIdea; setDetailIdea(null); openAssignPicker(idea); }}
          onEndSeries={detailIdea.isFeatured ? undefined : () => handleEndSeries(detailIdea.ideaSeriesId!)}
          onDelete={detailIdea.isFeatured ? undefined : () => handleRemoveIdea(detailIdea.objectId)}
        />
      )}

      {/* Edit-the-suggestion modal — refines the CalendarGeneratedPlan idea in
          place (server: updatePlanIdea). Never publishes a live plan. */}
      {(editingIdea || editingStarter) && (
        <div
          className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4"
          onClick={() => { if (!ideaEditBusy) closeIdeaEditor(); }}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Edit suggestion</h3>
                <button
                  onClick={() => { if (!ideaEditBusy) closeIdeaEditor(); }}
                  className="p-1 text-zinc-400 hover:text-zinc-700 transition-colors"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-zinc-400 -mt-2">
                Refines the suggestion. It stays a &ldquo;Needs a host&rdquo; idea — no plan is published. A venue you already picked carries over to whoever hosts it.
              </p>

              {/* Cover photo — upload one or pick from the suggestions below.
                  Whatever's showing here is what the suggestion card and the
                  host modal display. */}
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Photo</label>
                {ideaImagePreview || ideaEditForm.image ? (
                  <div className="relative w-full h-36 rounded-lg overflow-hidden group">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ideaImagePreview || ideaEditForm.image || ""} alt="Suggestion cover" className="w-full h-full object-cover" />
                    <label className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center cursor-pointer">
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1.5 bg-white/95 text-zinc-900 rounded-full px-3 py-1.5 text-xs font-medium">
                        <ImagePlus className="w-3.5 h-3.5" /> Change photo
                      </span>
                      <input type="file" accept={IMAGE_ACCEPT} onChange={handleIdeaImageSelect} className="hidden" />
                    </label>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center w-full h-28 rounded-lg cursor-pointer border border-dashed border-zinc-300 hover:border-zinc-400 transition-colors">
                    <ImagePlus className="w-6 h-6 text-zinc-400 mb-1.5" />
                    <span className="text-xs text-zinc-500">Click to upload a photo</span>
                    <input type="file" accept={IMAGE_ACCEPT} onChange={handleIdeaImageSelect} className="hidden" />
                  </label>
                )}

                {(ideaUnsplashLoading || ideaUnsplashPhotos.length > 0) && (
                  <div className="mt-3 space-y-2">
                    <p className="text-[11px] font-medium text-zinc-500">Photo suggestions</p>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {ideaUnsplashLoading && [0, 1, 2, 3].map((i) => (
                        <div key={`idea-photo-skel-${i}`} className="min-w-[104px] h-[70px] bg-zinc-100 rounded-lg animate-pulse shrink-0" />
                      ))}
                      {!ideaUnsplashLoading && ideaUnsplashPhotos.map((photo) => {
                        const picked = !ideaImageBase64 && ideaEditForm.image === photo.url;
                        return (
                          <button
                            key={photo.id}
                            type="button"
                            onClick={() => {
                              setIdeaImagePreview(null);
                              setIdeaImageBase64(null);
                              setIdeaEditForm((f) => ({ ...f, image: photo.url }));
                            }}
                            className={`min-w-[104px] max-w-[104px] h-[70px] shrink-0 rounded-lg overflow-hidden border-2 transition-all relative ${
                              picked ? "border-zinc-900 shadow-lg" : "border-zinc-200 hover:border-zinc-300"
                            }`}
                          >
                            {picked && (
                              <div className="absolute top-1 right-1 bg-zinc-900 text-white rounded-full p-0.5 z-10">
                                <Check className="w-2.5 h-2.5" />
                              </div>
                            )}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={photo.thumbUrl} className="w-full h-full object-cover" alt={photo.alt} />
                          </button>
                        );
                      })}
                    </div>
                    {(() => {
                      const selected = ideaUnsplashPhotos.find((p) => !ideaImageBase64 && p.url === ideaEditForm.image);
                      if (!selected) return null;
                      return (
                        <p className="text-[11px] text-zinc-400">
                          Photo by{" "}
                          <a href={`${selected.photographerUrl}?utm_source=leaf&utm_medium=referral`} target="_blank" rel="noopener noreferrer" className="underline hover:text-zinc-600">
                            {selected.photographerName}
                          </a>
                          {" / "}
                          <a href="https://unsplash.com/?utm_source=leaf&utm_medium=referral" target="_blank" rel="noopener noreferrer" className="underline hover:text-zinc-600">
                            Unsplash
                          </a>
                        </p>
                      );
                    })()}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Title</label>
                <input
                  type="text"
                  value={ideaEditForm.title}
                  onChange={(e) => setIdeaEditForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full border border-zinc-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-zinc-900 transition-colors"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Description</label>
                <textarea
                  value={ideaEditForm.description}
                  onChange={(e) => setIdeaEditForm((f) => ({ ...f, description: e.target.value }))}
                  rows={4}
                  className="w-full border border-zinc-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-zinc-900 transition-colors resize-none"
                />
              </div>
              {editingIdea && (
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">Suggested location <span className="text-zinc-300">(optional)</span></label>
                  <VenueSearch
                    key={`idea-venue-${editingIdea.objectId}`}
                    value={ideaVenueQuery}
                    onChange={(v) => {
                      setIdeaVenueQuery(v);
                      if (ideaVenue && v !== ideaVenue.name) setIdeaVenue(null);
                    }}
                    onSelect={(v) => { setIdeaVenue({ name: v.name, address: v.address, placeId: v.placeId }); setIdeaVenueQuery(v.name); }}
                    placeholder="Search a venue or address"
                    className="w-full border border-zinc-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-zinc-900 transition-colors"
                  />
                  {ideaVenue?.address ? (
                    <p className="text-xs text-zinc-400 mt-1 flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> {ideaVenue.address}
                    </p>
                  ) : ideaVenueQuery.trim() && !ideaVenue ? (
                    <p className="text-xs text-amber-600 mt-1">Pick the venue from the list to save it.</p>
                  ) : null}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">Preferred date</label>
                  <input
                    type="date"
                    value={ideaEditForm.date}
                    min={new Date().toISOString().split("T")[0]}
                    onChange={(e) => setIdeaEditForm((f) => ({ ...f, date: e.target.value }))}
                    className="w-full border border-zinc-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-zinc-900 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">Start time <span className="text-zinc-300">(optional)</span></label>
                  <input
                    type="time"
                    value={ideaEditForm.time}
                    onChange={(e) => setIdeaEditForm((f) => ({ ...f, time: e.target.value }))}
                    className="w-full border border-zinc-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-zinc-900 transition-colors"
                  />
                </div>
              </div>
              {ideaEditError && <p className="text-xs text-red-500">{ideaEditError}</p>}
              <div className="flex gap-2 pt-1">
                <button
                  onClick={closeIdeaEditor}
                  disabled={ideaEditBusy}
                  className="flex-1 border border-zinc-200 rounded-lg py-2 text-sm font-medium text-zinc-600 hover:border-zinc-400 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={editingStarter ? handleSaveStarterEdit : handleSaveIdeaEdit}
                  disabled={ideaEditBusy}
                  className="flex-1 bg-zinc-900 text-white rounded-lg py-2 text-sm font-medium hover:bg-zinc-800 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {ideaEditBusy && <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                  {ideaEditBusy ? "Saving…" : "Save suggestion"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Plan Detail Modal */}
      {selectedPlan && (
        <PlanDetailModal
          plan={{
            objectId: selectedPlan.objectId,
            title: selectedPlan.title,
            description: selectedPlan.description,
            image: selectedPlan.image,
            date: selectedPlan.expiryDate,
            timezone: selectedPlan.timezone,
            time: selectedPlan.time,
            hostName: selectedPlan.host?.name || "You",
            secondHost: selectedPlan.secondHost ?? null,
            hostByline: selectedPlan.hostByline ?? null,
            hostIsRoster: selectedPlan.host?.isRoster === true,
            awaitingHost: selectedPlan.awaitingHost === true,
            rsvpCount: selectedPlan.rsvpCount,
            location: selectedPlan.location,
            locations: selectedPlan.locations,
            isPoll: selectedPlan.isPoll,
            pollOptionCount: selectedPlan.pollOptionCount,
            pollVoteCount: selectedPlan.pollVoteCount,
            pollClosesAt: selectedPlan.pollClosesAt,
            hideVenueUntilRsvp: selectedPlan.hideVenueUntilRsvp,
            requireApproval: selectedPlan.requireApproval,
            reconfirmMode: selectedPlan.reconfirmMode,
            guestListVisibility: selectedPlan.guestListVisibility,
            capacity: selectedPlan.capacity ?? null,
            hostNote: selectedPlan.hostNote ?? null,
            planSeriesId: selectedPlan.planSeriesId,
            promotedFrom: selectedPlan.promotedFrom ?? null,
            external: selectedPlan.external ?? null,
          }}
          calendarId={calendarId}
          onClose={() => setSelectedPlan(null)}
          onChanged={() => { fetchPlanIdeas(); }}
          onDuplicate={handleDuplicatePlan}
          onEdit={handleEditPlan}
          onShare={(p) => setSharePlan({ eventGroupId: p.objectId, title: p.title })}
          canTextFriends={canTextFriends}
        />
      )}

      {sharePlan && (
        <SharePlanSheet
          eventGroupId={sharePlan.eventGroupId}
          planTitle={sharePlan.title}
          calendarId={calendarId}
          onClose={() => setSharePlan(null)}
        />
      )}

      {/* Create/Edit Plan Modal */}
      {showCreateModal && (
        <CreatePlanModal
          calendarId={calendarId}
          hostCandidates={members}
          tier={tier}
          prefill={createPlanPrefill}
          editMode={!!editingPlanId}
          eventGroupId={editingPlanId || undefined}
          onClose={() => {
            setShowCreateModal(false);
            // Cancelled (no create) + returnTo set => bounce back to where the
            // user came from (e.g. /m/{notificationId}).
            if (!planCreatedRef.current && returnTo && returnTo.startsWith("/")) {
              router.replace(returnTo);
            }
            planCreatedRef.current = false;
            resetForm();
          }}
          onCreated={() => {
            planCreatedRef.current = true;
            fetchPlanIdeas();
          }}
        />
      )}

      {/* Upgrade Modal */}
      {showUpgradeModal && (
        <SubscriptionModal
          currentTier={tier}
          onSelect={handleSubscriptionChange}
          onClose={() => setShowUpgradeModal(false)}
          loading={subscriptionLoading}
        />
      )}

      {/* Assign-a-Host picker — publishes the suggestion live, hosted by the
          chosen member (server assigns them, no self-host approval needed). */}
      {assigningIdea && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4"
          onClick={() => { if (!assignBusyUserId) setAssigningIdea(null); }}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full max-h-[85vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between p-5 border-b border-zinc-100">
              <div className="min-w-0">
                <h3 className="text-lg font-medium text-zinc-900 truncate">Assign a host</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Publishes <span className="font-medium text-zinc-600">{assigningIdea.title}</span> live, hosted by the member or follower you pick.
                </p>
              </div>
              <button
                onClick={() => { if (!assignBusyUserId) setAssigningIdea(null); }}
                className="p-1.5 rounded-full hover:bg-zinc-100 transition-colors shrink-0"
              >
                <X className="w-5 h-5 text-zinc-500" />
              </button>
            </div>
            {assignError && (
              <p className="text-xs text-red-500 px-5 pt-3">{assignError}</p>
            )}
            {/* A dashboard idea has no day yet, and assigning publishes it
                live, so the day is chosen here. The host link below is left
                out for these: it publishes on the idea's own date, and there
                isn't one. "Ask" still works, since that person picks the day
                in the host form. */}
            {!spreadDateOf(assigningIdea) ? (
              <div className="px-5 py-3 border-b border-zinc-100">
                <label htmlFor="assign-date" className="block text-xs text-zinc-500 mb-1.5">
                  This idea has no date yet. Pick the day, then choose a host.
                </label>
                <input
                  id="assign-date"
                  type="date"
                  value={assignDate}
                  min={new Date().toISOString().split("T")[0]}
                  onChange={(e) => { setAssignDate(e.target.value); setAssignError(null); }}
                  className="w-full border border-zinc-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-zinc-500"
                />
              </div>
            ) : (
            /* For someone who isn't on the list yet (they asked you to post
                their event): send them a link and they take it themselves. */
            <div className="px-5 py-3 border-b border-zinc-100">
              <p className="text-xs text-zinc-500 mb-1.5">Not on the list? Send them a link to host it.</p>
              <CopyHostLinkButton
                ideaId={assigningIdea.objectId}
                className="px-3 py-1.5 rounded-full border border-zinc-200 text-xs font-medium text-zinc-700 hover:border-zinc-400 transition-colors"
              />
            </div>
            )}
            {members.length > 0 && (
              <PersonSearchInput value={hostSearch} onChange={setHostSearch} className="mx-5 mt-3" />
            )}
            <div className="overflow-y-auto p-2">
              {/* An "AI-assisted host" option led this list until 2026-09-02.
                  A plan is handed to a person now, so the list is only people. */}
              {/* Ranked suggested hosts — followers who attend (but don't
                  host), similar-event history first. Row click assigns like
                  any member row; "Ask" texts them a host invite instead. */}
              {loadingCandidates && (
                <p className="text-xs text-zinc-400 px-3 py-2.5">Finding suggested hosts…</p>
              )}
              {hostCandidates && hostCandidates.some((c) => matchesPersonSearch(c.name, hostSearch)) && (
                <>
                  <p className="px-3 pt-2 pb-1 text-[9px] font-semibold tracking-[0.12em] uppercase text-zinc-400">
                    Suggested hosts
                  </p>
                  {hostCandidates.filter((c) => matchesPersonSearch(c.name, hostSearch)).map((c) => (
                    <div
                      key={c.userId}
                      className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg hover:bg-zinc-50 transition-colors"
                    >
                      <button
                        onClick={() => handleAssignHost(assigningIdea, c.userId)}
                        disabled={!!assignBusyUserId}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left disabled:opacity-50"
                      >
                        <span className="w-8 h-8 rounded-full bg-amber-50 flex items-center justify-center shrink-0">
                          <UserCheck className="w-4 h-4 text-amber-500" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-zinc-900 truncate">{c.name}</span>
                          <span className="block text-xs text-zinc-400 truncate">
                            {[
                              c.isInterested ? "tapped interested" : null,
                              c.similarCount > 0
                                ? `${c.similarCount} similar event${c.similarCount === 1 ? "" : "s"}`
                                : null,
                              c.attendedCount > 0 ? `attended ${c.attendedCount}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                      </button>
                      {assignBusyUserId === c.userId ? (
                        <span className="w-4 h-4 border-2 border-zinc-300 border-t-zinc-900 rounded-full animate-spin shrink-0" />
                      ) : (
                        c.hasPhone && (
                          <button
                            onClick={() => {
                              if (tierLoaded && tier === "starter") {
                                setAssigningIdea(null);
                                setShowUpgradeModal(true);
                                return;
                              }
                              const idea = assigningIdea;
                              setAssigningIdea(null);
                              setNudgeAsk({ candidate: c, idea });
                            }}
                            disabled={!!assignBusyUserId}
                            className="px-2.5 py-1.5 rounded-full border border-zinc-200 text-[11px] font-medium text-zinc-600 hover:border-zinc-400 transition-colors inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                            title="Text them a host invite"
                          >
                            <MessageCircle className="w-3 h-3" />
                            Ask
                          </button>
                        )
                      )}
                    </div>
                  ))}
                  <p className="px-3 pt-3 pb-1 text-[9px] font-semibold tracking-[0.12em] uppercase text-zinc-400">
                    Everyone
                  </p>
                </>
              )}
              {members.length === 0 ? (
                <p className="text-sm text-zinc-400 text-center py-8 px-4">
                  No members or followers yet. Once people join your calendar you can assign them as hosts.
                </p>
              ) : !members.some((m) => matchesPersonSearch(m.name, hostSearch)) ? (
                <p className="text-sm text-zinc-400 text-center py-8 px-4">No one matches &ldquo;{hostSearch.trim()}&rdquo;.</p>
              ) : (
                members.filter((m) => matchesPersonSearch(m.name, hostSearch)).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => handleAssignHost(assigningIdea, m.id)}
                    disabled={!!assignBusyUserId}
                    className="w-full flex items-center justify-between gap-3 px-3 py-3 rounded-lg hover:bg-zinc-50 transition-colors text-left disabled:opacity-50"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-full bg-zinc-100 flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4 text-zinc-400" />
                      </span>
                      <span className="text-sm font-medium text-zinc-900 truncate">{m.name}</span>
                    </span>
                    {assignBusyUserId === m.id ? (
                      <span className="w-4 h-4 border-2 border-zinc-300 border-t-zinc-900 rounded-full animate-spin shrink-0" />
                    ) : (
                      <UserCheck className="w-4 h-4 text-zinc-300 shrink-0" />
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Ask-to-host composer — same NudgeModal as the Community tab, with a
          host-ask draft. Sends via nudgeFollower (membership-addressed), so
          opt-out, quiet hours, Pro gate and the weekly SMS budget all apply. */}
      {nudgeAsk && (
        <NudgeModal
          followers={[
            {
              membershipId: nudgeAsk.candidate.membershipId,
              objectId: nudgeAsk.candidate.userId,
              name: nudgeAsk.candidate.name,
              phone: "on-file",
              calendarId,
              calendarName: null,
              joinedAt: "",
            },
          ]}
          hostFirstName=""
          draft={hostAskDraft(nudgeAsk)}
          onClose={() => setNudgeAsk(null)}
          onSent={() => {}}
        />
      )}

      {/* Past Plan Photos Modal */}
      {photosModalPlan && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4"
          onClick={() => { setPhotosModalPlan(null); setModalPhotos(null); setModalRsvps(null); }}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full max-h-[85vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between p-5 border-b border-zinc-100">
              <div className="min-w-0">
                <h3 className="text-lg font-medium text-zinc-900 truncate">{photosModalPlan.title}</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {new Date(photosModalPlan.expiryDate).toLocaleDateString("en-US", {
                    month: "short", day: "numeric", year: "numeric",
                    ...(photosModalPlan.timezone ? { timeZone: photosModalPlan.timezone } : {}),
                  })}
                  {" · "}
                  {photosModalPlan.photoCount} {photosModalPlan.photoCount === 1 ? "photo" : "photos"}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0 ml-3">
                {/* Same Repeat action as the card — reviewing how a plan went
                    is exactly when an owner decides to run it again. */}
                <button
                  type="button"
                  onClick={() => handleRepeatPlan(photosModalPlan)}
                  className="inline-flex items-center gap-1.5 border border-zinc-300 rounded-md px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-widest text-zinc-700 hover:border-zinc-900 hover:text-zinc-900 transition-colors whitespace-nowrap"
                >
                  <Repeat className="w-3 h-3" /> Repeat
                </button>
                <button
                  onClick={() => { setPhotosModalPlan(null); setModalPhotos(null); setModalRsvps(null); }}
                  className="text-zinc-400 hover:text-zinc-900 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto p-5 space-y-6">
              <PastPlanPayments key={photosModalPlan.objectId} planId={photosModalPlan.objectId} />
              <section>
                <div className="flex items-baseline justify-between mb-3">
                  <h4 className="text-xs font-bold uppercase tracking-widest text-zinc-400">
                    Attendance
                    {modalRsvps !== null ? ` (${modalRsvps.length})` : ""}
                  </h4>
                  {modalRsvps !== null && modalRsvps.length > 0 && (() => {
                    const attended = modalRsvps.filter((r) => r.attendedAt || r.checkedInViaMobile).length;
                    const pct = Math.round((attended / modalRsvps.length) * 100);
                    return (
                      <span className="text-[11px] text-zinc-500">
                        {attended}/{modalRsvps.length} attended ({pct}%)
                      </span>
                    );
                  })()}
                </div>
                {modalRsvps === null ? (
                  <div className="flex items-center py-4">
                    <RefreshCw className="w-4 h-4 animate-spin text-zinc-400" />
                  </div>
                ) : modalRsvps.length === 0 ? (
                  <p className="text-sm text-zinc-400">No RSVPs.</p>
                ) : (
                  <>
                  {attendanceError && (
                    <p className="text-xs text-red-600 mb-2 break-words">{attendanceError}</p>
                  )}
                  <ul className="divide-y divide-zinc-100 border border-zinc-100 rounded-lg">
                    {modalRsvps.map((r) => {
                      const attended = !!r.attendedAt || r.checkedInViaMobile;
                      const badge = r.checkedInViaMobile
                        ? { label: "Checked in", cls: "text-emerald-700 bg-emerald-50" }
                        : r.attendedAt
                        ? { label: "Attended", cls: "text-emerald-700 bg-emerald-50" }
                        : { label: "No-show", cls: "text-zinc-500 bg-zinc-100" };
                      const editable = !r.checkedInViaMobile && !!photosModalPlan;
                      const isBusy = markingAttendeeId === r.notificationId;
                      return (
                        <li key={r.notificationId} className="flex items-center justify-between px-3 py-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {attended ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                            ) : (
                              <X className="w-3.5 h-3.5 text-zinc-300 flex-shrink-0" />
                            )}
                            <span className="text-sm text-zinc-800 truncate">{r.name}</span>
                          </div>
                          {editable ? (
                            <button
                              type="button"
                              onClick={() => toggleAttendance(photosModalPlan!.objectId, r)}
                              disabled={isBusy}
                              title={r.attendedAt ? "Click to mark as no-show" : "Click to mark as attended"}
                              className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded transition-colors disabled:opacity-50 hover:opacity-80 cursor-pointer ${badge.cls}`}
                            >
                              {isBusy ? "..." : badge.label}
                            </button>
                          ) : (
                            <span
                              className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${badge.cls}`}
                              title="Checked in via the Leaf app — can't be edited"
                            >
                              {badge.label}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  </>
                )}
              </section>

              <section>
                <h4 className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-3">
                  Photos
                  {modalPhotos !== null ? ` (${modalPhotos.length})` : ""}
                </h4>
                {modalPhotos === null ? (
                  <div className="flex items-center py-4">
                    <RefreshCw className="w-4 h-4 animate-spin text-zinc-400" />
                  </div>
                ) : modalPhotos.length === 0 ? (
                  <p className="text-sm text-zinc-400">No photos uploaded yet.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {modalPhotos.map((photo) =>
                      photo.url ? (
                        <a
                          key={photo.objectId}
                          href={photo.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block aspect-square rounded-lg overflow-hidden bg-zinc-100"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={photo.url}
                            alt={`Photo by ${photo.uploaderName}`}
                            className="w-full h-full object-cover hover:opacity-90 transition-opacity"
                          />
                        </a>
                      ) : null
                    )}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import Parse from "@/lib/parse-client";
import { confirmDialog } from "@/lib/confirm-dialog";
import PlanIntroSection from "@/components/PlanIntroSection";
import FriendInviteCard from "@/components/FriendInviteCard";
import { everyOtherMonth, hostCandidateNote, monthlyRuleOptionsForDate, NTH_LABELS, WEEKDAY_NAMES, type RuleOption, type SeriesHostCandidate } from "@/lib/series";
import { processImageFile, IMAGE_ACCEPT } from "@/lib/image-utils";
import { getDefaultCoverForSeed } from "@/lib/default-covers";
import VenueSearch from "@/components/VenueSearch";
import ExternalEventPicker from "@/components/ExternalEventPicker";
import { isEventLink, priceLine, whenLine, type ExternalEvent } from "@/lib/externalEvents";
import PayHandlesForm, { describeHandles, type PayHandles } from "@/components/p2p/PayHandlesForm";
import CollectAskFields, { collectAskFrom, collectAskPayload, type CollectAsk, type RequestedP2p } from "@/components/p2p/CollectAskFields";
import { detectCity, primeGeoCity } from "@/lib/detectCity";
import {
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  Image as ImageIcon,
  ImagePlus,
  Lock,
  MapPin,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Ticket,
  TrendingUp,
  X,
} from "lucide-react";

type PlanDraftField = "title" | "description" | "date" | "time" | "venue" | "mode" | "cover";

// Key under which the drawer snapshots its draft before the Google Cal
// OAuth full-page redirect. Dashboard restores from it on return so the
// manager doesn't lose everything they typed.
export const NEW_PLAN_DRAFT_SESSION_KEY = "leaf.newPlanDraftBeforeGoogleAuth";

type PlanMode = "plan" | "idea" | "poll";

/** What a successful save produced. `edited` covers every update path
 *  (plan edit, poll edit, host-request approval, poll → plan conversion). */
export type CreatePlanResult = {
  kind: "hosted" | "hosted-series" | "idea" | "idea-series" | "poll" | "edited" | "pending";
  eventGroupId?: string;
};

// One suggested add-on framework, as getAddonFrameworkSuggestions returns it.
// `priceMinCents`/`priceMaxCents` are a BAND, not a price: the real number is
// picked from the source venue's cost when the plan gets a host, so the composer
// can only ever show a range.
type AddonSuggestion = {
  slug: string;
  title: string;
  description: string;
  priceMinCents: number;
  priceMaxCents: number;
  imageUrl: string | null;
  score: number;
  domainAxis: string;
};

type PollOptionDraft = { date: string; time: string };

type SeriesFreq = "weekly" | "biweekly" | "monthly" | "bimonthly";
// Hosted-plan Repeats is rule-based (weekly · other week · monthly or every
// other month on the 13th / 2nd Tuesday / last Tuesday · host picks). Ideas
// and poll conversions keep the older flat `SeriesFreq`.
type HostedRuleKey = RuleOption["key"];
type SeriesEndType = "occurrences" | "until";

const MIN_POLL_OPTIONS = 2;
const MAX_POLL_OPTIONS = 6;
const SERIES_MAX_OCCURRENCES = 26;
const SERIES_DEFAULT_OCCURRENCES = 12;

function emptyPollOption(): PollOptionDraft {
  return { date: "", time: "" };
}

interface Venue {
  name: string;
  address: string;
  placeId: string;
}

/** One of the calendar's waiting ideas, as getCalendarHostIdeas returns it. */
interface HostIdea {
  objectId: string;
  title: string;
  description: string;
  image: string | null;
  /** "HH:mm" */
  time: string | null;
  /** Set only for a real show or game (or a follower's share with a day). */
  eventDate: string | null;
  suggestedByName: string | null;
  external: { source: string; id: string } | null;
  venue: { name: string; address: string; placeId: string | null } | null;
}

/// Draft state for one stop past the primary — the primary uses the existing
/// `selectedVenue` / `venueQuery` state so all the ordinary create paths stay
/// single-venue. `time` is a 24h "HH:MM" that matches how iOS stores per-stop
/// time on eventDetail.locations[i].time. `objectId` preserves the pointer for
/// an existing DBLocation loaded from prefill so the server doesn't have to
/// re-resolve it via Google Places on save.
interface AdditionalStop {
  query: string;
  venue: Venue | null;
  time: string;
  objectId?: string | null;
}

export interface CreatePlanPrefill {
  title?: string;
  description?: string;
  venue?: { name: string; address: string; placeId?: string | null } | null;
  date?: string;
  time?: string;
  capacity?: string;
  /** Plan's current host note (used when editing an existing plan). */
  hostNote?: string;
  imageUrl?: string | null;
  /** Why this plan is being suggested (shown as a banner at top of the modal). */
  justification?: string;
  /** Open the modal directly in a specific mode (used when editing/duplicating polls). */
  mode?: PlanMode;
  /** Prefilled poll options (used when editing/duplicating a poll). */
  pollOptions?: PollOptionDraft[];
  /** Prefilled poll close date as YYYY-MM-DD (used when editing a poll). */
  pollClosesAt?: string;
  /** Seed for the placeholder cover gradient — match the source card's color. */
  coverSeed?: string;
  /** Suppress the "describe it, I'll draft the plan" prompt bar (and its
   *  recommendation chips). Set by flows that arrive with the subject already
   *  chosen — the marketplace "add this event" path — where drafting from a
   *  sentence would only overwrite what the manager just picked. */
  hidePromptBar?: boolean;
  /** Event type (EventDetail.category) to scope the Date/Time insights to.
   *  Set by the Repeat flow on the dashboard's Past tab so the panel under
   *  the empty Date field reports how THIS kind of plan performs, plus how
   *  often it runs — not the calendar's blended average. */
  insightCategory?: string | null;
  /** Plan's current hideVenueUntilRsvp value (used when editing an existing plan). */
  hideVenueUntilRsvp?: boolean;
  /** Plan's current requireApproval value (used when editing an existing plan). */
  requireApproval?: boolean;
  /** Plan's "still coming?" setting (editing only). Absent = ask. */
  reconfirmMode?: ReconfirmMode;
  /** Plan's own guest-list setting (editing only): follow the calendar, or override it. */
  guestListVisibility?: "calendar" | "show" | "hide";
  /** Extra stops beyond the primary venue (multi-stop itineraries added on
   *  iOS). Rendered as a stops list under the primary Venue field; passed
   *  through as part of `locations` on save so the dashboard can edit them
   *  instead of silently collapsing to one stop. */
  additionalStops?: {
    objectId?: string | null;
    name: string;
    address: string;
    placeId?: string | null;
    time?: string | null;
  }[];
  /** The starter card (Groups.aiSourceEvents) this drawer was opened from, when
   *  it was. Carried through to `createManualPlan`, which stamps the link onto
   *  the new plan (and texts whoever tapped Interested) — without it the card
   *  keeps rendering as "Needs a host" next to the plan it became. `uid` is the
   *  real key; `index` is the fallback for calendars minted before uids. */
  aiSourceEventUid?: string | null;
  aiSourceEventIndex?: number;
  /** Open with "Collect money" already on, in this mode — the dashboard's
   *  peer-to-peer intro opens the drawer this way. */
  collectMode?: "fixed" | "split";
  /** Reviewing a host request that asked to collect money (paid to them). */
  requestedP2p?: RequestedP2p | null;
  requesterName?: string;
  /** Open on a ticketed event (Ticketmaster/SeatGeek/Eventbrite/Luma), e.g.
   *  from the marketplace's Events tab. Same as picking it in Find an event. */
  external?: ExternalEvent | null;
}

interface CreatePlanModalProps {
  calendarId: string;
  calendars?: { objectId: string; name: string }[];
  /** Followers/members who can be picked as a recurring plan's host
   *  (series host). Omit to hide the Host row. */
  hostCandidates?: { id: string; name: string }[];
  tier: string;
  prefill?: CreatePlanPrefill | null;
  hideVenueDefault?: boolean;
  requireApprovalDefault?: boolean;
  editMode?: boolean;
  eventGroupId?: string;
  /** Edit-and-approve mode for a pending follower-proposed plan. Submits via
   *  approveHostRequest with overrides instead of creating/updating a plan. */
  hostRequestMode?: boolean;
  hostRequestId?: string;
  /** Poll-to-plan conversion mode. Modal is pre-filled with the poll's data
   *  + the winning date; submit calls convertPollToPlan, which mutates the
   *  existing EventGroup in place (preserving /p/<id> links) and optionally
   *  attaches a PlanSeries when Repeats is toggled on. */
  pollConvertMode?: boolean;
  pollEventGroupId?: string;
  pollWinningDate?: string; // YYYY-MM-DD
  pollWinningTime?: string | null; // HH:MM
  onClose: () => void;
  /**
   * Fires after any successful save. `kind` says what the server actually
   * wrote so the parent can word its confirmation honestly — a suggestion
   * (CalendarGeneratedPlan idea) notifies nobody, while a hosted plan only
   * reaches followers via push / the weekly digest.
   */
  onCreated: (result: CreatePlanResult) => void;
  /** Optional — called when a starter-tier user clicks the locked Date Poll button. */
  onUpgrade?: () => void;
  /** When the drawer opens as a return from the Google Cal OAuth flow,
   *  the caller passes true so we auto-fire the Sync-to-Calendar fetch
   *  as soon as googleConnected resolves. Saves the manager one click
   *  after all that redirect ceremony. */
  autoSyncOnMount?: boolean;
}

// ── Timing hints (getPlanTimingHints) ─────────────────────────────────
// "When should I schedule this?" guidance rendered under the Date/Time
// fields. Calendar-specific when the calendar has enough history +
// following; otherwise platform-wide ("global") stats.

interface TimingHints {
  /** "category" = scoped to the event type we asked about (Repeat flow). */
  source: "category" | "calendar" | "global";
  /** The event type these stats describe — only set when source is "category". */
  category?: string | null;
  sampleSize: number;
  bestDay: { day: string; dayIndex: number; sharePct: number } | null;
  bestTime: { bucket: string; sharePct: number; suggestedTime: string | null } | null;
  leadTime: { bucket: string; label: string; avgRsvps: number; restAvgRsvps: number } | null;
  /** How often this event type actually runs + when the next one is due.
   *  Only computed when a category was requested. */
  cadence?: {
    count: number;
    medianGapDays: number;
    lastDateISO: string;
    suggestedDateISO: string;
  } | null;
}

// Per-calendar cache for the SPA session — reopening the drawer (or tabbing
// between modes) shouldn't refetch. `null` caches a "nothing to show" result.
// Keyed by calendar AND requested category, since the same calendar answers
// "when should I host this?" differently per event type.
const timingHintsCache = new Map<string, TimingHints | null>();

// Fallback start time per time-of-day bucket when the server couldn't pick a
// concrete winning hour.
const BUCKET_DEFAULT_TIME: Record<string, string> = {
  morning: "10:00",
  afternoon: "14:00",
  evening: "18:30",
  night: "21:00",
};

// "18:00" → "6 PM", "18:30" → "6:30 PM" — for the apply-chip label.
function displayHintTime(t: string): string {
  const [hStr, mStr] = t.split(":");
  let h = parseInt(hStr, 10);
  const ampm = h >= 12 ? "PM" : "AM";
  if (h === 0) h = 12;
  if (h > 12) h -= 12;
  return mStr === "00" ? `${h} ${ampm}` : `${h}:${mStr} ${ampm}`;
}

// Convert display time ("6:30 PM") to 24h format ("18:30") for <input type="time">
function toTimeInputValue(t?: string | null): string {
  if (!t) return "";
  // Already in HH:MM format
  if (/^\d{2}:\d{2}$/.test(t)) return t;
  const match = t.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return t;
  let h = parseInt(match[1], 10);
  const m = match[2];
  const ampm = match[3].toUpperCase();
  if (ampm === "PM" && h < 12) h += 12;
  if (ampm === "AM" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${m}`;
}

// Short title for a recommendation chip. The server sends a `label`; this is
// the client-side derivation for pills that predate it (cached responses, the
// deterministic fallback set) so a chip is never rendered as a full sentence.
// Strategy: drop the schedule tail ("next Thursday at 7pm") and then the venue
// tail, which is what makes these run 60+ characters — the full sentence is
// still one tap away, so losing detail here costs nothing.
const PILL_LABEL_MAX = 28;
function pillLabel(pill: { text: string; label?: string | null }): string {
  const explicit = (pill.label || "").trim();
  if (explicit) return explicit;
  let core = pill.text.trim()
    // qualified schedule tail — "... next Thursday at 7pm", "... this weekend"
    .replace(/\s+\b(this|next|on|every)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday|weekend|tonight|tomorrow|morning|afternoon|evening|night)\b.*$/i, "")
    // bare weekday tail — "... Sunday at 10am". Deliberately NOT bare
    // morning/night: "Taco night" and "Game night" ARE the activity.
    .replace(/\s+\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|tonight|tomorrow)\b.*$/i, "")
    // "... at 7pm" when no weekday was named
    .replace(/\s+at\s+\d.*$/i, "")
    // named-venue tail — "at Melody Lanes", "in Bay Ridge", "on Third Avenue"
    .replace(/\s+\b(at|in|on)\s+(the\s+|a\s+|an\s+)?[A-Z0-9].*$/, "")
    // generic-venue tail — "at a neighborhood taqueria", "in the park"
    .replace(/\s+\b(at|in)\s+(a|an|the)\s+\S.*$/i, "")
    .replace(/[\s,–—-]+$/, "")
    .replace(/\s+\b(at|in|on|with|for|and|then)$/i, "")
    .trim();
  if (!core) core = pill.text.trim();
  if (core.length <= PILL_LABEL_MAX) return core;
  const cut = core.slice(0, PILL_LABEL_MAX);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 12 ? cut.slice(0, lastSpace) : cut).replace(/[\s,]+$/, "")}…`;
}

/** "Still coming?" on the 24h/4h reminders: off, ask only, or ask and release
 *  guests who never answer (leaflets-server cloud/reconfirm.js). */
export type ReconfirmMode = "off" | "ask" | "ask_and_release";

export default function CreatePlanModal({ calendarId, calendars, hostCandidates, tier, prefill, hideVenueDefault, requireApprovalDefault, editMode, eventGroupId, hostRequestMode, hostRequestId, pollConvertMode, pollEventGroupId, pollWinningDate, pollWinningTime, onClose, onCreated, onUpgrade, autoSyncOnMount }: CreatePlanModalProps) {
  const [selectedCalendarId, setSelectedCalendarId] = useState(calendarId);
  const [hideVenue, setHideVenue] = useState(prefill?.hideVenueUntilRsvp ?? hideVenueDefault ?? true);
  const [title, setTitle] = useState(prefill?.title || "");
  const [description, setDescription] = useState(prefill?.description || "");
  const [venueQuery, setVenueQuery] = useState(prefill?.venue?.name || "");
  const [additionalStops, setAdditionalStops] = useState<AdditionalStop[]>(
    (prefill?.additionalStops || []).map((s) => ({
      query: s.name || "",
      venue: s.placeId
        ? { name: s.name, address: s.address, placeId: s.placeId }
        : null,
      time: s.time || "",
      objectId: s.objectId ?? null,
    })),
  );
  const [selectedVenue, setSelectedVenue] = useState<Venue | null>(
    prefill?.venue?.placeId
      ? { name: prefill.venue.name, address: prefill.venue.address, placeId: prefill.venue.placeId }
      : null
  );
  const [date, setDate] = useState(prefill?.date || "");
  const [time, setTime] = useState(toTimeInputValue(prefill?.time));
  const [capacity, setCapacity] = useState(prefill?.capacity || "");
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(prefill?.imageUrl || null);
  const [hostNote, setHostNote] = useState(prefill?.hostNote || "");
  // Plan add-ons. Who may attach one is a server-side join across Groups,
  // GroupMembership, RosterHost and EventNotification — the client never guesses.
  // In particular we do NOT read `is_admin` off the current user: protectedFields
  // can strip it from the client's own payload, so a local check would hide the
  // section from people who are in fact allowed. A 403 from the suggestions call
  // is the signal instead.
  const [addonSuggestions, setAddonSuggestions] = useState<AddonSuggestion[]>([]);
  const [addonsAllowed, setAddonsAllowed] = useState(false);
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  // Add-ons start folded: one row until the host opens it.
  const [addonsOpen, setAddonsOpen] = useState(false);
  const [mode, setMode] = useState<PlanMode>(prefill?.mode || "plan");
  const isHosted = mode === "plan";
  const isPoll = mode === "poll";
  const pollAllowed = tier !== "starter";
  const [pollOptions, setPollOptions] = useState<PollOptionDraft[]>(
    prefill?.pollOptions && prefill.pollOptions.length >= MIN_POLL_OPTIONS
      ? prefill.pollOptions.map((o) => ({ date: o.date, time: o.time }))
      : [emptyPollOption(), emptyPollOption()]
  );
  const [pollClosesAt, setPollClosesAt] = useState(prefill?.pollClosesAt || "");
  const [requireApproval, setRequireApproval] = useState(prefill?.requireApproval ?? requireApprovalDefault ?? false);
  const [reconfirmMode, setReconfirmMode] = useState<ReconfirmMode>(prefill?.reconfirmMode ?? "ask");
  const [guestListVisibility, setGuestListVisibility] = useState<"calendar" | "show" | "hide">(prefill?.guestListVisibility ?? "calendar");
  // Recurring plan series — only valid in create-mode for hosted plans.
  // Editing an existing plan or approving a host request doesn't currently
  // support converting to a series; that's a future flow.
  const [recurring, setRecurring] = useState(false);
  const [seriesFreq, setSeriesFreq] = useState<SeriesFreq>("weekly");
  const [seriesEndType, setSeriesEndType] = useState<SeriesEndType>("occurrences");
  const [seriesOccurrences, setSeriesOccurrences] = useState<string>(String(SERIES_DEFAULT_OCCURRENCES));
  const [seriesEndsAt, setSeriesEndsAt] = useState<string>("");
  // Series host: "me" or a follower's user id. With another host the first
  // date is optional, weekly rules are hidden and the button sends an invite.
  const [seriesHostId, setSeriesHostId] = useState("me");
  const [hostSearch, setHostSearch] = useState("");
  // The owner is usually also a follower/member; "Me" already covers them,
  // and picking their own row would silently mean self-hosted (no invite).
  const currentUserId: string | undefined = Parse.User.current()?.id;
  // Followers AND past RSVPers of the calendar, from the server — the person
  // who wants to run a monthly club is often a regular who never tapped
  // Follow. The `hostCandidates` prop stands in until this resolves.
  const [fetchedHostCandidates, setFetchedHostCandidates] = useState<SeriesHostCandidate[] | null>(null);
  useEffect(() => {
    if (!recurring || !isHosted || editMode || hostRequestMode || pollConvertMode) return;
    let cancelled = false;
    Parse.Cloud.run("getSeriesHostCandidates", { calendarId: selectedCalendarId })
      .then((r: { candidates?: SeriesHostCandidate[] }) => { if (!cancelled) setFetchedHostCandidates(r.candidates || []); })
      .catch((err: unknown) => console.warn("[CreatePlanModal] getSeriesHostCandidates failed:", err));
    return () => { cancelled = true; };
  }, [recurring, isHosted, editMode, hostRequestMode, pollConvertMode, selectedCalendarId]);
  const hostPool: SeriesHostCandidate[] =
    fetchedHostCandidates ??
    (hostCandidates || []).map((c) => ({ id: c.id, name: c.name, hasPhone: true, follower: true, attendee: false, rsvps: 0, attended: false }));
  const visibleHostCandidates = hostPool
    .filter((c) => c.id !== currentUserId)
    .filter((c) => !hostSearch.trim() || c.name.toLowerCase().includes(hostSearch.trim().toLowerCase()));
  const [seriesRuleKey, setSeriesRuleKey] = useState<HostedRuleKey>("weekly");
  const [genericNth, setGenericNth] = useState(2);
  const [genericWeekday, setGenericWeekday] = useState(2);
  const hostIsOther = isHosted && recurring && seriesHostId !== "me";

  // The outside event this plan follows (Ticketmaster, SeatGeek, Eventbrite…).
  const [externalEvent, setExternalEvent] = useState<ExternalEvent | null>(prefill?.external ?? null);

  // ---- Collect money (peer to peer: guests pay the host back directly) ----
  // Only for a new single hosted plan: edits, polls, series and host-request
  // approvals turn it on from the plan's /pay page instead. While on, spots
  // replace capacity (capacity = spots minus the host's own).
  const canCollect = isHosted && !recurring && !editMode && !hostRequestMode && !pollConvertMode;
  const [collect, setCollect] = useState(Boolean(prefill?.collectMode));
  const [collectPrice, setCollectPrice] = useState("");
  const [collectSpots, setCollectSpots] = useState("");
  const [spotIsMine, setSpotIsMine] = useState(true);
  const [payHandles, setPayHandles] = useState<PayHandles | null | undefined>(undefined);
  const [editingHandles, setEditingHandles] = useState(false);
  // ---- Donation item (cloud/plan-donation.js): anyone who sees the plan can
  // chip in, RSVP or not, paid straight to the host. Same limits as Collect
  // money, and it sits beside it — a plan can have both. Saved right after
  // the plan exists (setPlanDonation); changed later from /give/<planId>.
  const [donate, setDonate] = useState(false);
  const [donateTitle, setDonateTitle] = useState("");
  const [donateNote, setDonateNote] = useState("");
  const [donateAmounts, setDonateAmounts] = useState<string[]>(["5", "10", "25", ""]);
  // ---- Seats for a Ticketmaster (or other ticketed) event ----
  // In place of the generic Collect money: Sit together (set the section,
  // price per seat and seats now, or later from the plan) or Each buys their
  // own. Set up right after the plan is created (setupTicketSeats).
  const [seatMode, setSeatMode] = useState<"together" | "own">("together");
  const [seatSection, setSeatSection] = useState("");
  const [seatPrice, setSeatPrice] = useState("");
  const [seatCount, setSeatCount] = useState("");
  const [seatMine, setSeatMine] = useState(true);
  const seatCents = Math.round(parseFloat(seatPrice || "0") * 100);
  const seatN = parseInt(seatCount || "0", 10);
  const seatGuestN = seatN - (seatMine ? 1 : 0);
  const collecting = canCollect && collect && !externalEvent;
  const donating = canCollect && donate;
  const donateFilled = donateAmounts.map((a) => a.trim().replace(/^\$/, "")).filter(Boolean);
  useEffect(() => {
    const ticketed = canCollect && !!externalEvent && !externalEvent.isFree && seatMode === "together";
    if (!(collecting || ticketed || donating) || payHandles !== undefined) return;
    Parse.Cloud.run("getMyPayHandles", {})
      .then((r: { handles: PayHandles | null }) => setPayHandles(r.handles))
      .catch(() => setPayHandles(null));
  }, [collecting, donating, payHandles, canCollect, externalEvent, seatMode]);
  const ticketSeats = canCollect && !!externalEvent && !externalEvent.isFree;
  // Filled in now (rather than left for later from the plan).
  const seatsNow = ticketSeats && seatMode === "together" && Boolean(seatPrice || seatCount);
  const collectCents = Math.round(parseFloat(collectPrice || "0") * 100);
  const collectCount = parseInt(collectSpots || "0", 10);
  const collectGuestSpots = collectCount - (spotIsMine ? 1 : 0);
  // "split": a total (a court) divided by however many come, locked later.
  const [collectMode, setCollectMode] = useState<"fixed" | "split">(prefill?.collectMode || "fixed");
  // A host request that asked to collect: the calendar can change the price
  // or approve without collecting. Saved with the approval, paid to the asker.
  const [requestCollect, setRequestCollect] = useState<CollectAsk>(() => collectAskFrom(prefill?.requestedP2p));
  const reviewsCollecting = Boolean(hostRequestMode && prefill?.requestedP2p);
  const [splitTotal, setSplitTotal] = useState("");
  const [splitMin, setSplitMin] = useState("");
  const [splitMax, setSplitMax] = useState("");
  const splitting = collecting && collectMode === "split";
  const splitTotalCents = Math.round(parseFloat(splitTotal || "0") * 100);
  const splitMinN = parseInt(splitMin || "0", 10);
  const splitMaxN = parseInt(splitMax || "0", 10);
  const splitGuestSpots = splitMaxN - (spotIsMine ? 1 : 0);
  const hostedRuleOptions = useMemo<RuleOption[]>(() => {
    const out: RuleOption[] = [];
    if (!hostIsOther) {
      out.push({ key: "weekly", label: "Every week", freq: "weekly" });
      out.push({ key: "biweekly", label: "Every other week", freq: "biweekly" });
    }
    const monthly = monthlyRuleOptionsForDate(date);
    if (monthly.length) out.push(...monthly);
    else {
      const generic: RuleOption = { key: "monthlyNth", label: "Monthly on a weekday", freq: "monthlyNthWeekday", nth: genericNth, weekday: genericWeekday };
      out.push(generic, { ...everyOtherMonth(generic), label: "Every other month on a weekday" });
    }
    if (hostIsOther) out.push({ key: "hostPicks", label: "Host picks each date", freq: "hostPicks" });
    return out;
  }, [hostIsOther, date, genericNth, genericWeekday]);
  useEffect(() => {
    if (!hostedRuleOptions.some((o) => o.key === seriesRuleKey)) {
      setSeriesRuleKey(hostedRuleOptions.find((o) => o.key === "monthlyNth")?.key || hostedRuleOptions[0].key);
    }
  }, [hostedRuleOptions, seriesRuleKey]);
  const selectedHostedRule = hostedRuleOptions.find((o) => o.key === seriesRuleKey) || hostedRuleOptions[0];
  const seriesHostName = hostPool.find((c) => c.id === seriesHostId)?.name || "";
  const seriesHostFirstName = seriesHostName.trim().split(/\s+/)[0] || "They";
  const [creating, setCreating] = useState(false);
  const [success, setSuccess] = useState(false);
  const [sentForApproval, setSentForApproval] = useState(false);
  // A hosted plan just created with the creator as its host. The drawer
  // stays open on the "record a 30-second hello" card instead of closing:
  // the ask belongs to the moment the plan went live.
  const [helloPlanId, setHelloPlanId] = useState<string | null>(null);
  const [loadingImage, setLoadingImage] = useState(false);
  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(null);
  // The calendar's waiting ideas (generated for it from its name, description,
  // area and settings, plus what followers shared), offered as a pick-list.
  // Picking one fills the form; its id goes back on save so the server takes
  // it off the list once the plan is live.
  const [hostIdeas, setHostIdeas] = useState<HostIdea[]>([]);
  const [pickedIdea, setPickedIdea] = useState<HostIdea | null>(null);
  const [unsplashPhotos, setUnsplashPhotos] = useState<{ id: string; url: string; thumbUrl: string; alt: string; photographerName: string; photographerUrl: string }[]>([]);
  const [unsplashLoading, setUnsplashLoading] = useState(false);
  // When the prompt bar populates unsplashPhotos with the LLM's vibe-tuned
  // query, this stays true. Prevents the title-based useEffect from
  // overwriting those better-targeted results — the earlier bug where
  // clicking an alternative photo triggered a title-based refetch that
  // collapsed the carousel down to one weaker match.
  const [unsplashPhotosFromPrompt, setUnsplashPhotosFromPrompt] = useState(false);
  // Manager-typed Unsplash query. Empty = search by title. Long event titles
  // ("Brooklyn Nets v. Houston Rockets (90s Night)") often return nothing,
  // so the cover section always offers a search box, in create and edit.
  const [photoQuery, setPhotoQuery] = useState("");
  // We trigger VenueSearch's auto-resolve when prefill gives us a venue name
  // but no placeId. The lookup is fast (~500ms); show a neutral "confirming"
  // hint during that window so the amber warning doesn't flash unnecessarily.
  const autoResolvingVenue = !!prefill?.venue?.name && !prefill?.venue?.placeId;
  const [venueResolveSettled, setVenueResolveSettled] = useState(!autoResolvingVenue);

  // Prompt-first drawer: the manager types a sentence, the LLM extracts a
  // partial plan and we populate empty/AI-filled fields. Never clobber fields
  // the manager has typed into ("user-touched" wins).
  const isCreateMode = !editMode && !hostRequestMode && !pollConvertMode;
  // The prompt bar is a create-mode affordance, but flows that hand us a
  // ready-made subject (marketplace) opt out — see prefill.hidePromptBar.
  const showPromptBar = isCreateMode && !prefill?.hidePromptBar;
  // A plan made from a ticketed event: when and where come from the event
  // (the server re-reads it on create and keeps the plan in step), tickets
  // are bought there, so the Leaf-side gates (cap, approval, hidden venue)
  // don't apply. `findingEvent` swaps the form for the event search.
  const [findingEvent, setFindingEvent] = useState(false);
  function applyExternalEvent(ev: ExternalEvent) {
    setExternalEvent(ev);
    setFindingEvent(false);
    setMode("plan");
    setTitle(ev.title);
    if (ev.description && !userTouched.has("description")) setDescription(ev.description);
    // Most games come with no write-up: draft a short one, but only into an
    // empty box, so anything typed meanwhile wins.
    if (!ev.description && !userTouched.has("description")) {
      Parse.Cloud.run("describeExternalEvent", { event: { title: ev.title, venue: { name: ev.venue?.name ?? null }, localDate: ev.localDate } })
        .then((r: { description?: string }) => {
          if (r?.description) setDescription((prev) => (prev.trim() ? prev : r.description!));
        })
        .catch(() => { /* leave it for the host */ });
    }
    if (ev.localDate) setDate(ev.localDate);
    setTime(ev.localTime || "");
    // The venue comes from the event server-side; the Google picker would
    // only ask the manager to confirm what the event already says.
    setVenueQuery("");
    setSelectedVenue(null);
    setHideVenue(false);
    setRequireApproval(false);
    setCapacity("");
    if (ev.imageUrl && !imageBase64) {
      setSelectedImageUrl(ev.imageUrl);
      setCoverExpanded(true);
    }
    setPromptInput("");
    setPromptError(null);
  }
  function clearExternalEvent() {
    setExternalEvent(null);
  }
  const [promptInput, setPromptInput] = useState("");
  const [promptLoading, setPromptLoading] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  // Recommendation pills under the prompt bar. Each `text` is a ready-to-send
  // sentence for draftPlanFromPrompt. The chip itself shows only `label` (a
  // short title); a tap puts the full sentence in "What are you planning?"
  // for the manager to read, edit and draft. `reason` is the data
  // justification, shown on hover.
  const [promptPills, setPromptPills] = useState<{ text: string; reason: string | null; label?: string | null }[]>([]);
  const [pillsLoading, setPillsLoading] = useState(false);
  const promptInputRef = useRef<HTMLInputElement>(null);
  // Where this CALENDAR is, resolved server-side (its own city, else its
  // parent org's, else the browser's). Used as the drafter's location hint so
  // "a nearby taproom" resolves near the community — not near a manager who
  // happens to be working from another city today.
  const [calendarArea, setCalendarArea] = useState<string | null>(null);
  const [aiFilled, setAiFilled] = useState<Set<PlanDraftField>>(() => new Set());
  const [userTouched, setUserTouched] = useState<Set<PlanDraftField>>(() => new Set());
  // Bumped whenever the prompt sets a new venue phrase — used as a `key` on
  // VenueSearch so it remounts and re-runs autoResolveInitial against the
  // new query (tier-1 fallback: single strong Places match → pre-fill).
  const [venueResolveKey, setVenueResolveKey] = useState(0);
  const [coverExpanded, setCoverExpanded] = useState(false);
  // Auto-expand the cover section the moment Unsplash suggestions arrive.
  // The collapsed "Add cover image" chip gives no hint that photo picks are
  // waiting behind it, so managers assumed the Unsplash picker was gone.
  useEffect(() => {
    if (unsplashPhotos.length > 0) setCoverExpanded(true);
  }, [unsplashPhotos]);
  // Sync to calendar — carousel of ranked slots (past-behavior + Google
  // Cal busy) optionally filtered to the selected venue's opening hours.
  const [syncSlots, setSyncSlots] = useState<{ iso: string; label: string; reason: string }[]>([]);
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncVenueHours, setSyncVenueHours] = useState<{ weekdayDescriptions: string[] | null } | null>(null);
  // undefined = we haven't checked yet (label as neutral "Sync to Calendar");
  // false = confirmed no Google Cal auth (label becomes "Connect Google Calendar");
  // true = connected (label stays "Sync to Calendar").
  const [syncGoogleConnected, setSyncGoogleConnected] = useState<boolean | undefined>(undefined);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  // Fire the presence check as soon as the drawer opens in a "create"
  // context so the button label ships right the first time. Skipped for
  // edit / host-request / poll-convert modes where Sync isn't offered.
  useEffect(() => {
    if (pollConvertMode || editMode || hostRequestMode) return;
    let cancelled = false;
    Parse.Cloud.run("getGoogleCalendarStatus")
      .then((result: { connected?: boolean }) => {
        if (cancelled) return;
        setSyncGoogleConnected(result?.connected === true);
      })
      .catch(() => {
        // Non-fatal — leave undefined so the button uses the neutral
        // "Sync to Calendar" label rather than "Connect Google Calendar".
      });
    return () => { cancelled = true; };
  }, [pollConvertMode, editMode, hostRequestMode]);

  // Timing hints under Date/Time — calendar-specific "best times to host"
  // stats with a platform-wide fallback. Keyed to the selected calendar so
  // switching targets in the dropdown swaps the guidance too. Skipped in
  // edit/host-request/poll-convert modes where the schedule is already set
  // (or locked).
  // Suggestions for the add-on picker, refreshed as the draft takes shape. Debounced
  // because `title` changes on every keystroke and each change is a round trip.
  //
  // The venue is passed as a Google `placeId`, not a Parse id — the composer's venue
  // is a raw Places result and only becomes a Location at save. The server looks the
  // placeId up (read-only) so an already-known venue still contributes its category;
  // an unknown one is simply unknown, and matching falls back to title and hour.
  useEffect(() => {
    if (isPoll || !date) {
      setAddonSuggestions([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      Parse.Cloud.run("getAddonFrameworkSuggestions", {
        draft: {
          placeId: selectedVenue?.placeId || undefined,
          startsAtIso: `${date}T${time || "12:00"}`,
          title: title || "",
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      })
        .then((r: { matched?: AddonSuggestion[] }) => {
          if (cancelled) return;
          setAddonsAllowed(true);
          setAddonSuggestions(r?.matched || []);
        })
        .catch(() => {
          // A 403 here means this user may not attach add-ons, which is the normal
          // case for everyone outside the v1 test — hide the section entirely
          // rather than showing an empty or broken one.
          if (cancelled) return;
          setAddonsAllowed(false);
          setAddonSuggestions([]);
        });
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
  }, [isPoll, date, time, title, selectedVenue?.placeId]);

  // Drop any picked add-on that stops being suggested — changing the venue or time
  // can make a framework ineligible, and attaching one the server would now reject
  // fails at save with nothing on screen to explain why.
  useEffect(() => {
    setSelectedAddons((prev) => prev.filter((s) => addonSuggestions.some((a) => a.slug === s)));
  }, [addonSuggestions]);

  const [timingHints, setTimingHints] = useState<TimingHints | null>(null);
  useEffect(() => {
    if (pollConvertMode || editMode || hostRequestMode) {
      setTimingHints(null);
      return;
    }
    const calId = selectedCalendarId;
    const cat = (prefill?.insightCategory || "").trim();
    const cacheKey = cat ? `${calId}::${cat.toLowerCase()}` : calId;
    if (timingHintsCache.has(cacheKey)) {
      setTimingHints(timingHintsCache.get(cacheKey) ?? null);
      return;
    }
    let cancelled = false;
    Parse.Cloud.run("getPlanTimingHints", { calendarId: calId, category: cat || undefined })
      .then((h: TimingHints) => {
        // A response with no surfaced hint renders nothing — cache that too.
        // Cadence alone is worth the panel: "you run this every 2 weeks, the
        // last one was Jul 16" is the answer to "what date?" on its own.
        const useful = h && (h.bestDay || h.bestTime || h.leadTime || h.cadence) ? h : null;
        timingHintsCache.set(cacheKey, useful);
        if (!cancelled) setTimingHints(useful);
      })
      .catch(() => {
        // Non-fatal — the panel just doesn't render. Don't cache errors so a
        // transient failure can recover on the next open.
        if (!cancelled) setTimingHints(null);
      });
    return () => { cancelled = true; };
  }, [selectedCalendarId, pollConvertMode, editMode, hostRequestMode, prefill?.insightCategory]);

  // Minimum scheduling lead for data-driven date suggestions. Driven by the
  // lead-time hint's bucket when the server surfaced one; when it didn't
  // clear its stat gates, default to a week of runway rather than 0 — a
  // suggestion that lands on tomorrow gives RSVPs no time to arrive, and
  // "tomorrow" was never what the data said, just what its absence allowed.
  // A surfaced "0-2 days wins" bucket still yields 0: that IS the data.
  const LEAD_MIN_DAYS: Record<string, number> = { "0-2": 0, "3-6": 3, "7-13": 7, "14+": 14 };
  const DEFAULT_MIN_LEAD_DAYS = 7;
  const hintMinLeadDays = timingHints?.leadTime
    ? LEAD_MIN_DAYS[timingHints.leadTime.bucket] ?? DEFAULT_MIN_LEAD_DAYS
    : DEFAULT_MIN_LEAD_DAYS;

  // Apply-chip target: the best day + the winning start time. Starts at the
  // next occurrence of the best day, then skips ahead in week steps until the
  // suggested date carries at least `hintMinLeadDays` of lead (e.g. a
  // "1–2 weeks ahead" winner never suggests this Saturday when that's only
  // 5 days out).
  const timingHintTarget = (() => {
    if (!timingHints || (!timingHints.bestDay && !timingHints.bestTime && !timingHints.cadence)) return null;
    let dateISO: string | null = null;
    let dateLabel: string | null = null;
    // A repeating event type's own rhythm beats the aggregate best-day: if
    // this thing runs every other Thursday, the next slot IS the answer.
    const cadenceISO = timingHints.cadence?.suggestedDateISO || null;
    if (cadenceISO) {
      dateISO = cadenceISO;
      // Parsed as local noon so the label can't slip a day across timezones.
      const d = new Date(`${cadenceISO}T12:00:00`);
      dateLabel = Number.isNaN(d.getTime())
        ? null
        : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
      if (!dateLabel) dateISO = null;
    }
    if (!dateISO && timingHints.bestDay) {
      const nowD = new Date();
      let delta = ((timingHints.bestDay.dayIndex - nowD.getDay()) + 7) % 7 || 7;
      while (delta < hintMinLeadDays) delta += 7;
      const d = new Date(nowD.getTime() + delta * 24 * 60 * 60 * 1000);
      dateISO = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      dateLabel = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    }
    const timeHHMM = timingHints.bestTime
      ? timingHints.bestTime.suggestedTime || BUCKET_DEFAULT_TIME[timingHints.bestTime.bucket] || null
      : null;
    if (!dateISO && !timeHHMM) return null;
    return { dateISO, dateLabel, timeHHMM };
  })();

  function applyTimingHint() {
    if (!timingHintTarget) return;
    if (timingHintTarget.dateISO) {
      setDate(timingHintTarget.dateISO);
      markTouched("date");
    }
    if (timingHintTarget.timeHHMM) {
      setTime(timingHintTarget.timeHHMM);
      markTouched("time");
    }
  }

  // Recommendation pills — grounded in this calendar's own history (best
  // weekday by RSVP share, typical start time, over-performing category, top
  // plans) and steered away from what's already on the books. Refetches when
  // the manager switches calendars, since the whole point is that they're
  // calendar-specific. Server caches per calendar, so this is cheap on reopen.
  useEffect(() => {
    if (!showPromptBar) return;
    if (!selectedCalendarId) return;
    let cancelled = false;
    setPillsLoading(true);
    setPromptPills([]);
    // Warm the edge-geo cache so the draft handler below (and a reopen of
    // this modal) resolves off physical location rather than the device
    // clock. Fire-and-forget: detectCity() falls back to the timezone
    // until it lands.
    void primeGeoCity();
    const detected = detectCity();
    Parse.Cloud.run("suggestPlanPrompts", {
      calendarId: selectedCalendarId,
      todayISO: new Date().toISOString().slice(0, 10),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      locationHint: detected.resolvedCity ?? undefined,
    })
      .then((result: { pills?: { text: string; reason: string | null }[]; area?: string | null }) => {
        if (cancelled) return;
        setPromptPills(Array.isArray(result?.pills) ? result.pills : []);
        setCalendarArea(result?.area || null);
      })
      .catch(() => {
        // Non-fatal — the prompt bar still works, the row just stays empty.
        if (!cancelled) setPromptPills([]);
      })
      .finally(() => {
        if (!cancelled) setPillsLoading(false);
      });
    return () => { cancelled = true; };
  }, [showPromptBar, selectedCalendarId]);

  useEffect(() => {
    if (!showPromptBar || !selectedCalendarId) return;
    let cancelled = false;
    setHostIdeas([]);
    setPickedIdea(null);
    Parse.Cloud.run("getCalendarHostIdeas", { calendarId: selectedCalendarId })
      .then((result: { ideas?: HostIdea[] }) => {
        if (!cancelled) setHostIdeas(Array.isArray(result?.ideas) ? result.ideas : []);
      })
      // Non-fatal: the row just doesn't show (also the case for a follower,
      // who isn't allowed the list).
      .catch(() => { if (!cancelled) setHostIdeas([]); });
    return () => { cancelled = true; };
  }, [showPromptBar, selectedCalendarId]);

  function pickHostIdea(idea: HostIdea) {
    setPickedIdea(idea);
    setTitle(idea.title);
    setDescription(idea.description || "");
    setPromptError(null);
    if (idea.venue?.placeId) {
      setSelectedVenue({ name: idea.venue.name, address: idea.venue.address, placeId: idea.venue.placeId });
      setVenueQuery(idea.venue.name);
    }
    if (idea.image) {
      setImageBase64(null);
      setSelectedImageUrl(idea.image);
      setImagePreview(idea.image);
    }
    if (idea.time) setTime(idea.time);
    // Only a real show or game comes with a day. Otherwise the date stays as
    // it was, for the host to choose.
    if (idea.eventDate) {
      const d = new Date(idea.eventDate);
      if (!Number.isNaN(d.getTime())) {
        setDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
      }
    }
  }

  async function handleConnectGoogleCalendar() {
    if (connectingGoogle) return;
    setConnectingGoogle(true);
    try {
      // Snapshot the in-flight draft so the manager doesn't lose what
      // they typed after the full-page redirect. Dashboard restores this
      // as `createPlanPrefill` when it detects openNewPlan=1 on return.
      try {
        const snapshot = {
          calendarId: selectedCalendarId,
          title,
          description,
          venue: selectedVenue,
          venueQuery,
          date,
          time,
          capacity,
          hostNote,
          mode,
          hideVenue,
          requireApproval,
          selectedImageUrl,
        };
        sessionStorage.setItem(NEW_PLAN_DRAFT_SESSION_KEY, JSON.stringify(snapshot));
      } catch {
        // sessionStorage may be disabled (Safari private mode etc.) —
        // still worth trying the redirect; draft loss is a lesser evil.
      }
      // returnTo → dashboard, Calendars tab, drawer reopened. The
      // openNewPlan=1 flag is what tells the dashboard to reopen; the
      // server also appends google_calendar=connected on success.
      const returnUrl = new URL(window.location.href);
      returnUrl.searchParams.set("tab", "calendars");
      returnUrl.searchParams.set("openNewPlan", "1");
      const result = await Parse.Cloud.run("createGoogleCalendarConnectUrl", {
        returnTo: returnUrl.toString(),
      });
      if (result?.url) {
        // Full-page redirect — a popup gets blocked by strict browsers
        // and Google's consent screen doesn't play nice inside iframes.
        window.location.href = result.url;
        return;
      }
      alert("Could not start Google Calendar connect. Try again in a moment.");
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Google Calendar connect failed");
    } finally {
      setConnectingGoogle(false);
    }
  }
  function markTouched(field: PlanDraftField) {
    setUserTouched((prev) => {
      if (prev.has(field)) return prev;
      const next = new Set(prev);
      next.add(field);
      return next;
    });
    setAiFilled((prev) => {
      if (!prev.has(field)) return prev;
      const next = new Set(prev);
      next.delete(field);
      return next;
    });
  }
  // Header context line: "Adding to · <Calendar name>"
  const contextCalendarName =
    calendars?.find((c) => c.objectId === selectedCalendarId)?.name ||
    calendars?.[0]?.name ||
    null;
  useEffect(() => {
    if (!autoResolvingVenue) return;
    const t = setTimeout(() => setVenueResolveSettled(true), 2000);
    return () => clearTimeout(t);
  }, [autoResolvingVenue]);

  const placeholderCover = getDefaultCoverForSeed(prefill?.coverSeed || title.trim() || "default");

  // If prefill has an image URL, fetch and convert to base64 (once on mount)
  const prefillImageLoaded = useRef(false);
  useEffect(() => {
    if (prefill?.imageUrl && !prefillImageLoaded.current) {
      prefillImageLoaded.current = true;
      setLoadingImage(true);
      fetch(prefill.imageUrl)
        .then((res) => res.blob())
        .then((blob) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = reader.result as string;
            setImageBase64(result.split(",")[1]);
            setImagePreview(result);
            setLoadingImage(false);
          };
          reader.readAsDataURL(blob);
        })
        .catch(() => {
          // Keep the URL preview even if base64 conversion fails
          setLoadingImage(false);
        });
    }
  }, [prefill?.imageUrl]);

  // Fetch Unsplash photo suggestions when title changes
  useEffect(() => {
    const typedQuery = photoQuery.trim();
    const query = typedQuery || title.trim();
    if (!query) {
      setUnsplashPhotos([]);
      setUnsplashLoading(false);
      return;
    }
    // Don't overwrite prompt-sourced results. The LLM's unsplashQuery
    // ("sauna wooden steam") is better-targeted than a title-based search
    // ("Steam & Soak on Atlantic Ave"); once the prompt bar populates the
    // carousel, clicking an alternative chip (which flips userTouched
    // -> true) previously re-triggered a title-based refetch and
    // collapsed the carousel. Stay locked until the manager explicitly
    // clears the cover.
    // A typed search always wins over the prompt lock.
    if (unsplashPhotosFromPrompt && !typedQuery) {
      setUnsplashLoading(false);
      return;
    }
    setUnsplashLoading(true);
    const timer = setTimeout(async () => {
      try {
        const results = await Parse.Cloud.run("searchUnsplashPhotos", {
          query,
          perPage: 8,
        });
        setUnsplashPhotos(results || []);
      } catch {
        setUnsplashPhotos([]);
      } finally {
        setUnsplashLoading(false);
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [title, photoQuery, unsplashPhotosFromPrompt]);

  async function handleImageSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      alert("Image must be under 5MB");
      return;
    }
    try {
      const { preview, base64 } = await processImageFile(file);
      setImagePreview(preview);
      setImageBase64(base64);
      setSelectedImageUrl(null);
      markTouched("cover");
    } catch {
      alert("Could not process this image. Please try a different file.");
    }
  }

  function validPollOptions(): PollOptionDraft[] {
    const cleaned = pollOptions
      .map((o) => ({ date: o.date.trim(), time: o.time }))
      .filter((o) => /^\d{4}-\d{2}-\d{2}$/.test(o.date));
    const seen = new Set<string>();
    const unique: PollOptionDraft[] = [];
    for (const opt of cleaned) {
      const key = `${opt.date}|${opt.time}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(opt);
    }
    return unique;
  }

  // `overrideText` is how a recommendation pill fires immediately — setState
  // is async, so reading promptInput back on the same tick would submit the
  // previous value (or empty on the first tap).
  /** `fromTitle`: drafted from "What are you planning?" itself, so the draft
   *  may shorten the title the manager typed (the sentence was the prompt). */
  async function handlePromptSubmit(overrideText?: string, opts?: { fromTitle?: boolean }) {
    const trimmed = (overrideText ?? promptInput).trim();
    if (!trimmed || promptLoading) return;
    setPromptError(null);
    setPromptLoading(true);
    // A pasted ticket link: read the event itself rather than drafting from
    // the URL's words.
    if (isEventLink(trimmed)) {
      try {
        const res = (await Parse.Cloud.run("resolveExternalEventFromUrl", { url: trimmed })) as
          { found: boolean; event?: ExternalEvent };
        if (res.found && res.event) applyExternalEvent(res.event);
        else setPromptError("Couldn't read the event from that page. Fill in the plan, or try the event's own page.");
      } catch (err: unknown) {
        setPromptError(err instanceof Error ? err.message : "Couldn't read that link.");
      } finally {
        setPromptLoading(false);
      }
      return;
    }
    try {
      // Anchor grounded venue/showtime search to a real place. The calendar's
      // own area wins when we have it — a chip that says "a nearby taproom"
      // was written about the community's neighborhood, so it has to resolve
      // there. detectCity is the fallback: edge geolocation when it has
      // resolved, device timezone otherwise, and undefined when neither
      // names a real place so the server can use the tz region.
      const detected = detectCity();
      const locationHint = calendarArea || (detected.resolvedCity ?? undefined);
      // Steer the drafter with this calendar's own timing data — without it
      // an undated sentence resolves to the soonest plausible slot (often
      // tomorrow), ignoring what actually draws RSVPs here.
      const schedulingHint = timingHints
        ? {
            bestDay: timingHints.bestDay?.day ?? null,
            minLeadDays: hintMinLeadDays,
            preferredTimeHHMM: timingHintTarget?.timeHHMM ?? null,
          }
        : undefined;
      const draft = await Parse.Cloud.run("draftPlanFromPrompt", {
        prompt: trimmed,
        todayISO: new Date().toISOString().slice(0, 10),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        locationHint,
        schedulingHint,
      });
      const nextAI = new Set(aiFilled);
      const apply = (field: PlanDraftField, setter: () => void, value: unknown) => {
        // Skip empty payloads.
        if (value == null || value === "") return;
        // Never clobber a field the manager typed into.
        if (userTouched.has(field) && !(opts?.fromTitle && field === "title")) return;
        setter();
        nextAI.add(field);
      };
      apply("title", () => setTitle(String(draft.title)), draft.title);
      apply("description", () => setDescription(String(draft.description)), draft.description);
      apply("date", () => setDate(String(draft.dateISO)), draft.dateISO);
      apply("time", () => setTime(String(draft.timeHHMM)), draft.timeHHMM);
      // The drafter returns null date/time rather than guessing. Fill the
      // gaps from the calendar's own timing data (same target as the
      // "What works" chip) instead of leaving the fields blank — the data
      // answering "when?" is the whole point of collecting it.
      if (!draft.dateISO && timingHintTarget?.dateISO) {
        apply("date", () => setDate(timingHintTarget.dateISO!), timingHintTarget.dateISO);
      }
      if (!draft.timeHHMM && timingHintTarget?.timeHHMM) {
        apply("time", () => setTime(timingHintTarget.timeHHMM!), timingHintTarget.timeHHMM);
      }
      // Cover image auto-pick — LLM returns an unsplashQuery like
      // "sauna wooden steam" tuned for stock-photo results. Fire an
      // Unsplash search with THAT query (not the title) and use the
      // first result as the picked cover. The carousel still renders
      // the same batch as alternatives so the manager can swap.
      if (
        !userTouched.has("cover") &&
        !imageBase64 &&
        !selectedImageUrl &&
        typeof draft.unsplashQuery === "string" &&
        draft.unsplashQuery.trim()
      ) {
        // Fire-and-forget — don't block the prompt UI on the Unsplash call.
        Parse.Cloud.run("searchUnsplashPhotos", { query: draft.unsplashQuery.trim() })
          .then((results: { id: string; url: string; thumbUrl: string; alt: string; photographerName: string; photographerUrl: string }[]) => {
            if (!results || results.length === 0) return;
            // Skip if manager has typed / uploaded / selected since we fired.
            if (userTouched.has("cover")) return;
            if (imageBase64 || selectedImageUrl) return;
            setUnsplashPhotos(results);
            // Lock the carousel to these results — clicking an alternative
            // shouldn't kick off a title-based refetch that overwrites the
            // LLM's better-targeted query.
            setUnsplashPhotosFromPrompt(true);
            setSelectedImageUrl(results[0].url);
            setImagePreview(null);
            setImageBase64(null);
            // Auto-expand the cover section so the picked image + the
            // rest of the carousel are visible at a glance. Manager can
            // collapse if they want the space back.
            setCoverExpanded(true);
            nextAI.add("cover");
            setAiFilled(new Set(nextAI));
          })
          .catch(() => {
            // Silent — the debounced title-based search still runs.
          });
      }
      apply(
        "venue",
        () => {
          setVenueQuery(String(draft.venueQuery));
          setSelectedVenue(null);
          // Remount VenueSearch so its autoResolveInitial fires against the
          // fresh phrase (tier-1: single strong Places match → pre-fill).
          setVenueResolveKey((k) => k + 1);
          // Show the neutral "Confirming location…" hint until Places settles
          // instead of flashing the amber "Select this venue…" warning.
          setVenueResolveSettled(false);
          setTimeout(() => setVenueResolveSettled(true), 2000);
        },
        draft.venueQuery,
      );
      // Only nudge mode when the LLM picked non-default and the user hasn't
      // touched it — spec: default is Plan, never invent.
      if (
        !userTouched.has("mode") &&
        (draft.planType === "idea" || draft.planType === "poll") &&
        draft.planType !== mode
      ) {
        if (draft.planType === "poll" && !pollAllowed) {
          // Silently stay on plan — starter tier can't create polls.
        } else {
          setMode(draft.planType);
          nextAI.add("mode");
        }
      }
      setAiFilled(nextAI);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Draft failed";
      setPromptError(msg);
    } finally {
      setPromptLoading(false);
    }
  }

  // When the drawer re-opens as a return from Google Cal OAuth, the
  // caller passes autoSyncOnMount=true. As soon as syncGoogleConnected
  // resolves to true, fire handleSyncSlots once — the manager just
  // finished the connect flow and shouldn't have to click Sync again
  // to get the payoff.
  const autoSyncFiredRef = useRef(false);
  useEffect(() => {
    if (!autoSyncOnMount) return;
    if (autoSyncFiredRef.current) return;
    if (syncGoogleConnected !== true) return;
    autoSyncFiredRef.current = true;
    handleSyncSlots();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSyncOnMount, syncGoogleConnected]);

  async function handleSyncSlots() {
    if (syncLoading) return;
    setSyncError(null);
    setSyncLoading(true);
    try {
      const result = await Parse.Cloud.run("suggestPlanSlots", {
        placeId: selectedVenue?.placeId || null,
        // 12 chips fills the carousel across a 14-day horizon so the
        // manager sees real range without doom-scrolling; horizon
        // bounded server-side so options past 2 weeks don't leak in.
        maxSlots: 12,
        horizonDays: 14,
      });
      const list = Array.isArray(result?.slots) ? result.slots : [];
      setSyncSlots(list);
      setSyncVenueHours(result?.venueHours || null);
      setSyncGoogleConnected(result?.googleConnected === true);
      if (list.length === 0) {
        setSyncError(
          selectedVenue
            ? "No open slots in the next few weeks match this venue's hours."
            : "No suggestions yet — try a venue or set a date manually.",
        );
      }
    } catch (err: unknown) {
      setSyncError(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncLoading(false);
    }
  }

  function pickSyncSlot(iso: string) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return;
    // Split into date + time using the browser's local timezone — the
    // manager typed everything else in local time; keep consistent.
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    setDate(`${yyyy}-${mm}-${dd}`);
    setTime(`${hh}:${mi}`);
    markTouched("date");
    markTouched("time");
  }

  // Unsaved-changes guard on dismiss (X, scrim, Esc). "Has changes" means
  // any user-touched field or AI-filled field currently holds a value.
  function hasUnsavedChanges(): boolean {
    if (creating) return false; // in-flight; don't nag
    if (success || helloPlanId) return false; // already saved; nothing to discard
    if (title.trim()) return true;
    if (description.trim()) return true;
    if (venueQuery.trim()) return true;
    if (date) return true;
    if (time) return true;
    if (capacity.trim()) return true;
    if (hostNote.trim()) return true;
    if (imageBase64 || selectedImageUrl) return true;
    if (promptInput.trim()) return true;
    return false;
  }
  async function requestDismiss() {
    if (creating) return;
    if (hasUnsavedChanges()) {
      const ok = await confirmDialog("Discard this plan draft?", { yes: "Discard", no: "Keep editing", danger: true });
      if (!ok) return;
    }
    onClose();
  }

  // Esc key closes the drawer, matching the scrim/X behavior.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") requestDismiss();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creating, title, description, venueQuery, date, time, capacity, hostNote, imageBase64, selectedImageUrl, promptInput, success, helloPlanId]);

  async function handleCreate() {
    if (!title) return;

    // A venue name without a Google Places match means we'd save a Location with
    // no placeId/coords, breaking maps and dedupe downstream. Require selection.
    if (!externalEvent && venueQuery.trim() && !selectedVenue) {
      alert("Please select the venue from the suggestions list so we can save its location details.");
      return;
    }

    // Retire the starter card this drawer was opened from, on the branches
    // that never reach createManualPlan. That call does it server-side and
    // properly — it stamps the source link onto the new EventGroup, which is
    // what fires the interest fan-out — but a poll or a series has no single
    // EventGroup to stamp, so dismissal is the honest retire there. Either
    // way the card stops rendering beside the thing it became. Fire-and-
    // forget: the plan is saved already, and a stale card is not worth an
    // error dialog over.
    const dismissStarterCard = () => {
      if (!prefill?.aiSourceEventUid && typeof prefill?.aiSourceEventIndex !== "number") return;
      Parse.Cloud.run("dismissAiSourceEvent", {
        calendarId: selectedCalendarId,
        eventUid: prefill?.aiSourceEventUid || undefined,
        eventIndex: prefill?.aiSourceEventIndex,
      }).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn("[dismissAiSourceEvent] starter retire failed:", msg);
      });
    };

    if (isPoll) {
      // Edit-mode polls only update safe fields (title/description/image/venue) —
      // dates and close-date stay locked to avoid orphaning votes.
      const isPollEdit = !!(editMode && eventGroupId);
      const optsClean = isPollEdit ? [] : validPollOptions();
      if (!isPollEdit && optsClean.length < MIN_POLL_OPTIONS) {
        alert(`Add at least ${MIN_POLL_OPTIONS} valid date options for the poll.`);
        return;
      }
      // Polls still require a cover — the poll card is image-forward and the
      // fallback gradient looks broken next to the vote options.
      if (!imageBase64 && !prefill?.imageUrl && !selectedImageUrl) {
        alert("Please upload a cover image for your poll.");
        return;
      }
      setCreating(true);
      try {
        if (isPollEdit) {
          await Parse.Cloud.run("updateCalendarDatePoll", {
            eventGroupId,
            title,
            description,
            venue: selectedVenue
              ? { name: selectedVenue.name, address: selectedVenue.address, placeId: selectedVenue.placeId }
              : null,
            imageBase64: imageBase64 || undefined,
            imageUrl: !imageBase64 ? (selectedImageUrl || prefill?.imageUrl || undefined) : undefined,
          });
        } else {
          await Parse.Cloud.run("createCalendarDatePoll", {
            calendarId: selectedCalendarId,
            title,
            description,
            options: optsClean.map((o) => ({ date: o.date, time: o.time || null })),
            closesAt: pollClosesAt ? new Date(`${pollClosesAt}T23:59:59`).toISOString() : undefined,
            venue: selectedVenue
              ? { name: selectedVenue.name, address: selectedVenue.address, placeId: selectedVenue.placeId }
              : null,
            imageBase64: imageBase64 || undefined,
            imageUrl: !imageBase64 ? (selectedImageUrl || prefill?.imageUrl || undefined) : undefined,
          });
          dismissStarterCard();
        }
        setSuccess(true);
        onCreated({ kind: isPollEdit ? "edited" : "poll", eventGroupId: isPollEdit ? eventGroupId : undefined });
        setTimeout(() => {
          setSuccess(false);
          onClose();
        }, 1500);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : (editMode ? "Failed to update poll" : "Failed to create poll");
        alert(message);
      } finally {
        setCreating(false);
      }
      return;
    }

    // A follower-hosted series may leave the first date to its host.
    if (!date && !hostIsOther) return;
    if (splitting) {
      const problem = !(splitTotalCents >= 100) ? "Enter the total you paid."
        : !(splitMinN >= 2) ? "A split needs at least 2 people."
        : !(splitMaxN >= splitMinN) ? "The most people must be at least the fewest."
        : splitGuestSpots < 1 ? "There's no room left for guests."
        : !payHandles ? "Add how guests should pay you."
        : null;
      if (problem) { alert(problem); return; }
    } else if (seatsNow) {
      const problem = !(seatCents >= 100) ? "Price per seat must be at least $1."
        : !(seatN >= 1) ? "How many seats?"
        : seatGuestN < 1 ? "With one seat for you, there are none left for guests."
        : !payHandles ? "Add how guests should pay you."
        : null;
      if (problem) { alert(problem); return; }
    } else if (collecting) {
      const problem = !(collectCents >= 100) ? "Price per spot must be at least $1."
        : !(collectCount >= 1) ? "How many tickets or spots do you have?"
        : collectGuestSpots < 1 ? "With one spot for you, there are none left for guests."
        : !payHandles ? "Add how guests should pay you."
        : null;
      if (problem) { alert(problem); return; }
    }
    if (donating) {
      const problem = !donateTitle.trim() ? "Say what the donations are for."
        : donateFilled.some((a) => !/^\d+(\.\d{1,2})?$/.test(a)) ? "Suggested donation amounts are dollar amounts, like 5 or 12.50."
        : donateFilled.some((a) => parseFloat(a) < 1 || parseFloat(a) > 1000) ? "Suggested donation amounts run from $1 to $1,000."
        : !payHandles ? "Add how donations should reach you."
        : null;
      if (problem) { alert(problem); return; }
    }
    // Cover image is optional in the drawer — the plan renders a placeholder
    // gradient seeded from the title when none is provided.
    setCreating(true);
    try {
      // Append local timezone offset so the server stores the correct UTC time
      // (e.g. "2026-04-28T18:00:00" + "-04:00" for Eastern Daylight Time)
      const offset = new Date().getTimezoneOffset();
      const sign = offset <= 0 ? "+" : "-";
      const absH = String(Math.floor(Math.abs(offset) / 60)).padStart(2, "0");
      const absM = String(Math.abs(offset) % 60).padStart(2, "0");
      const tzSuffix = `${sign}${absH}:${absM}`;

      // Every update path (poll convert, host-request approval, plan edit)
      // reports `edited`; the create branches below overwrite this.
      let result: CreatePlanResult = { kind: "edited", eventGroupId: pollEventGroupId || eventGroupId };

      if (pollConvertMode && pollEventGroupId && pollWinningDate) {
        // The winning date is locked at the moment the owner picked the option;
        // we don't let them edit the date in the modal (that would orphan votes).
        // Recurrence is opt-in via the toggle.
        const occInt = Math.min(
          Math.max(parseInt(seriesOccurrences, 10) || SERIES_DEFAULT_OCCURRENCES, 1),
          SERIES_MAX_OCCURRENCES,
        );
        await Parse.Cloud.run("convertPollToPlan", {
          eventGroupId: pollEventGroupId,
          winningDate: pollWinningDate,
          winningTime: pollWinningTime || undefined,
          title,
          description,
          venue: selectedVenue ? { name: selectedVenue.name, address: selectedVenue.address, placeId: selectedVenue.placeId } : null,
          imageBase64: imageBase64 || undefined,
          imageUrl: !imageBase64 ? (selectedImageUrl || prefill?.imageUrl || undefined) : undefined,
          capacity: capacity ? parseInt(capacity) : undefined,
          hostNote: hostNote.trim() || undefined,
          hideVenueUntilRsvp: hideVenue,
          requireApproval,
          ...(recurring
            ? {
                freq: seriesFreq,
                maxOccurrences: seriesEndType === "occurrences" ? occInt : undefined,
                endsAt: seriesEndType === "until" && seriesEndsAt ? `${seriesEndsAt}T23:59:59${tzSuffix}` : undefined,
              }
            : {}),
        });
      } else if (hostRequestMode && hostRequestId) {
        // Two-step: commit edits to the source EventDetail/EventGroup first,
        // then approve. Keeps approveHostRequest focused on the link-and-notify
        // flow and removes the override-application branch from approval.
        const askedCollect = reviewsCollecting ? collectAskPayload(requestCollect) : null;
        if (askedCollect?.error) throw new Error(askedCollect.error);
        await Parse.Cloud.run("updateHostRequestPlan", {
          calendarPlanId: hostRequestId,
          edits: {
            ...(askedCollect ? { p2p: askedCollect.p2p } : {}),
            title,
            description,
            date: `${date}T${time || "12:00"}:00${tzSuffix}`,
            time: time || null,
            // Tri-state per the venue contract on approveHostRequest: absent
            // = leave the venue alone, null = delete it, object = set it.
            // This sent `null` whenever nothing happened to be selected, which
            // reads as "delete the venue" — so an owner who opened Edit before
            // the venue finished loading and saved would silently strip it.
            // Clearing a venue is not an affordance in this modal, so the only
            // two states it can legitimately express are set-it and leave-it.
            venue: selectedVenue
              ? { name: selectedVenue.name, address: selectedVenue.address, placeId: selectedVenue.placeId }
              : undefined,
            capacity: capacity ? parseInt(capacity) : null,
            requireApproval,
            imageBase64: imageBase64 || undefined,
          },
        });
        await Parse.Cloud.run("approveHostRequest", { calendarPlanId: hostRequestId });
      } else if (editMode && eventGroupId) {
        // With extra stops present we send a `locations` array instead of the
        // single `venue` — the server treats `locations` as a full itinerary
        // replacement (with per-stop time). Lets the dashboard truly edit
        // multi-stop plans instead of clobbering stops 1..N via the
        // single-venue seatbelt.
        const hasMultiStop = additionalStops.length > 0;
        const primaryStopTime = time || "";
        const multiStopLocations = hasMultiStop
          ? [
              {
                objectId: null,
                name: selectedVenue?.name,
                address: selectedVenue?.address,
                placeId: selectedVenue?.placeId,
                time: primaryStopTime,
              },
              ...additionalStops.map((s) => ({
                objectId: s.objectId ?? null,
                name: s.venue?.name,
                address: s.venue?.address,
                placeId: s.venue?.placeId,
                time: s.time || "",
              })),
            ]
          : undefined;
        await Parse.Cloud.run("updatePlanDetails", {
          eventGroupId,
          title,
          description,
          date: `${date}T${time || "12:00"}:00${tzSuffix}`,
          time: time || null,
          imageBase64: imageBase64 || undefined,
          imageUrl: !imageBase64 ? (selectedImageUrl || prefill?.imageUrl || undefined) : undefined,
          // Pass EITHER `locations` (plural, full replacement) OR `venue`
          // (singular, preserves untouched stops via server seatbelt).
          ...(hasMultiStop
            ? { locations: multiStopLocations }
            : { venue: selectedVenue ? { name: selectedVenue.name, address: selectedVenue.address, placeId: selectedVenue.placeId } : null }
          ),
          capacity: capacity ? parseInt(capacity) : null,
          hostNote: hostNote.trim() || undefined,
          hideVenueUntilRsvp: hideVenue,
          requireApproval,
          reconfirmMode,
          guestListVisibility,
        });
        // Push the edit to the manager's Google Calendar too. Fire-and-forget:
        // if the token was only granted freebusy (pre-scope-upgrade), Google
        // returns 403 and we log it, but we don't block the plan update.
        Parse.Cloud.run("syncPlanToCalendar", {
          eventGroupId,
          action: "update",
          userTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }).catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn("[syncPlanToCalendar] update failed:", msg);
        });
      } else if (recurring && isHosted) {
        const occInt = Math.min(
          Math.max(parseInt(seriesOccurrences, 10) || SERIES_DEFAULT_OCCURRENCES, 1),
          SERIES_MAX_OCCURRENCES,
        );
        await Parse.Cloud.run("createPlanSeries", {
          calendarId: selectedCalendarId,
          title,
          description,
          venue: selectedVenue ? { name: selectedVenue.name, address: selectedVenue.address, placeId: selectedVenue.placeId } : null,
          firstInstanceDate: date ? `${date}T${time || "12:00"}:00${tzSuffix}` : undefined,
          time: time || null,
          capacity: capacity ? parseInt(capacity) : null,
          imageBase64: imageBase64 || undefined,
          imageUrl: !imageBase64 ? (selectedImageUrl || prefill?.imageUrl || undefined) : undefined,
          hostNote: hostNote.trim() || undefined,
          hideVenueUntilRsvp: hideVenue,
          requireApproval,
          freq: selectedHostedRule.freq,
          nth: selectedHostedRule.nth,
          weekday: selectedHostedRule.weekday,
          dayOfMonth: selectedHostedRule.dayOfMonth,
          intervalMonths: selectedHostedRule.intervalMonths,
          hostUserId: hostIsOther ? seriesHostId : undefined,
          maxOccurrences: !hostIsOther && seriesEndType === "occurrences" ? occInt : undefined,
          endsAt: !hostIsOther && seriesEndType === "until" && seriesEndsAt ? `${seriesEndsAt}T23:59:59${tzSuffix}` : undefined,
        });
        dismissStarterCard();
        result = { kind: "hosted-series" };
      } else if (recurring && mode === "idea") {
        const occInt = Math.min(
          Math.max(parseInt(seriesOccurrences, 10) || SERIES_DEFAULT_OCCURRENCES, 1),
          SERIES_MAX_OCCURRENCES,
        );
        await Parse.Cloud.run("createIdeaSeries", {
          calendarId: selectedCalendarId,
          title,
          description,
          suggestedVenue: selectedVenue ? { name: selectedVenue.name, address: selectedVenue.address, placeId: selectedVenue.placeId } : null,
          suggestedCapacity: capacity ? parseInt(capacity) : undefined,
          firstInstanceDate: `${date}T${time || "12:00"}:00${tzSuffix}`,
          time: time || null,
          imageBase64: imageBase64 || undefined,
          imageUrl: !imageBase64 ? (selectedImageUrl || prefill?.imageUrl || undefined) : undefined,
          freq: seriesFreq,
          maxOccurrences: seriesEndType === "occurrences" ? occInt : undefined,
          endsAt: seriesEndType === "until" && seriesEndsAt ? `${seriesEndsAt}T23:59:59${tzSuffix}` : undefined,
        });
        dismissStarterCard();
        result = { kind: "idea-series" };
      } else {
        const created = (await Parse.Cloud.run("createManualPlan", {
          calendarId: selectedCalendarId,
          title,
          description,
          venue: selectedVenue ? { name: selectedVenue.name, address: selectedVenue.address, placeId: selectedVenue.placeId } : null,
          date: `${date}T${time || "12:00"}:00${tzSuffix}`,
          time: time || null,
          capacity: splitting ? splitGuestSpots : collecting ? collectGuestSpots : capacity ? parseInt(capacity) : null,
          isHosted,
          imageBase64: imageBase64 || undefined,
          imageUrl: !imageBase64 ? (selectedImageUrl || prefill?.imageUrl || undefined) : undefined,
          hostNote: isHosted && hostNote.trim() ? hostNote.trim() : undefined,
          hideVenueUntilRsvp: hideVenue,
          requireApproval: isHosted ? requireApproval : undefined,
          clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          // Retires the starter card server-side — stamped onto the EventGroup
          // when hosted, dismissed when this saves as a suggestion instead.
          aiSourceEventUid: prefill?.aiSourceEventUid || undefined,
          aiSourceEventIndex: prefill?.aiSourceEventIndex,
          // Filled from one of the calendar's waiting ideas: the server takes
          // that idea off the list once this plan is live.
          fromIdeaId: pickedIdea?.objectId,
          // The server re-reads the event and takes date, venue and ticket
          // link from it. A picked idea that is a ticketed show goes the same
          // way, so its tickets link carries over.
          external: externalEvent
            ? { source: externalEvent.source, id: externalEvent.externalId }
            : pickedIdea?.external ?? undefined,
        })) as { success?: boolean; type?: string; eventGroupId?: string };
        // Trust the server's `type` over local `isHosted` — it's what got written.
        // "pending": a follower on an admin neighborhood calendar — the plan
        // went to the organizer for approval and isn't live yet.
        result = created?.type === "pending"
          ? { kind: "pending" }
          : created?.type === "idea" || !isHosted
            ? { kind: "idea" }
            : { kind: "hosted", eventGroupId: created?.eventGroupId };
        // Collecting is set once the plan exists; a failure leaves the plan
        // standing and says where to retry.
        if (collecting && created?.type !== "idea" && created?.eventGroupId) {
          try {
            await Parse.Cloud.run("setPlanP2pPayment", splitting
              ? {
                eventGroupId: created.eventGroupId, mode: "split", totalCents: splitTotalCents,
                minHeadcount: splitMinN, maxHeadcount: splitMaxN, hostInSplit: spotIsMine,
              }
              : {
                eventGroupId: created.eventGroupId, amountCents: collectCents,
                ticketCount: collectCount, hostHasTicket: spotIsMine,
              });
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Collecting money didn't turn on.";
            alert(`Plan created, but collecting money didn't turn on: ${msg} Turn it on from the plan's Payments page.`);
          }
        }
        // The donation item, the same way: the plan stands either way.
        if (donating && created?.type !== "idea" && created?.eventGroupId) {
          try {
            await Parse.Cloud.run("setPlanDonation", {
              eventGroupId: created.eventGroupId,
              title: donateTitle.trim(),
              note: donateNote.trim(),
              presetCents: donateFilled.map((a) => Math.round(parseFloat(a) * 100)),
            });
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "The donation item didn't save.";
            alert(`Plan created, but the donation item didn't save: ${msg} Add it from the plan: open it and choose "Add a donation item".`);
          }
        } else if (donating && created?.type === "pending") {
          alert("Your plan went to the organizer for approval. Once it's live, open it and choose \"Add a donation item\".");
        }
        // A ticketed event: seat the group the way the host chose.
        if (ticketSeats && created?.type !== "idea" && created?.eventGroupId) {
          try {
            if (seatMode === "own") {
              await Parse.Cloud.run("setTicketSeating", { eventGroupId: created.eventGroupId, seating: "own", section: seatSection.trim() });
            } else if (seatsNow) {
              await Parse.Cloud.run("setupTicketSeats", {
                eventGroupId: created.eventGroupId,
                amountCents: seatCents,
                seats: seatN,
                section: seatSection.trim(),
                hostGoing: seatMine,
              });
            }
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "The seats didn't save.";
            alert(`Plan created, but the seats didn't save: ${msg} Set them up from the plan's Tickets card.`);
          }
        }
        // Attach the picked add-ons. Sequential and awaited, not fire-and-forget:
        // the host is about to see the plan and should see what they chose on it.
        // Each is caught individually — the plan already exists, so one framework
        // the server now rejects must not lose the rest or surface as a create
        // failure. They land UNRESOLVED (no price, invisible to guests) until the
        // plan gets a host.
        if (created?.eventGroupId && selectedAddons.length) {
          for (const slug of selectedAddons) {
            try {
              await Parse.Cloud.run("attachPlanAddon", {
                eventGroupId: created.eventGroupId,
                frameworkSlug: slug,
              });
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : String(err);
              console.warn("[attachPlanAddon] failed:", slug, msg);
            }
          }
        }
        // Only sync HOSTED plans — ideas don't have a fixed schedule to
        // put on the manager's calendar. Fire-and-forget: a 403 from
        // Google (token granted only freebusy pre-scope-upgrade) is
        // logged but doesn't block the plan creation.
        if (isHosted && created?.eventGroupId) {
          Parse.Cloud.run("syncPlanToCalendar", {
            eventGroupId: created.eventGroupId,
            action: "create",
            userTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }).catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn("[syncPlanToCalendar] create failed:", msg);
          });
        }
      }
      setSentForApproval(result.kind === "pending");
      setSuccess(true);
      onCreated(result);
      if (result.kind === "hosted" && result.eventGroupId && !hostIsOther) {
        setHelloPlanId(result.eventGroupId);
      } else {
        setTimeout(() => {
          setSuccess(false);
          onClose();
        }, 1500);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : editMode ? "Failed to update plan" : "Failed to create plan";
      alert(message);
    } finally {
      setCreating(false);
    }
  }

  const today = new Date().toISOString().split("T")[0];

  const headerTitle = pollConvertMode
    ? "Confirm & Convert Poll"
    : hostRequestMode
      ? "Review Plan Request"
      : editMode
        ? isPoll
          ? "Edit Date Poll"
          : "Edit Plan"
        : isPoll
          ? "New Date Poll"
          : mode === "idea"
            ? "New Suggestion"
            : "New Plan";

  return (
    <div className="fixed inset-0 z-50">
      {/* Scrim — the drawer sits on the right at md+, so the scrim covers the
          center plans column. On mobile the drawer is a full-screen sheet
          and this scrim is behind it (invisible but keeps the tap-to-close
          semantics consistent). */}
      <div
        className="absolute inset-0 bg-black/40"
        onClick={requestDismiss}
      />

      {/* Drawer body — right-slide half-viewport on lg+ (matches the
          concierge chat drawer), 480px on md, full-screen sheet on mobile. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={headerTitle}
        className="absolute inset-0 md:left-auto md:right-0 md:top-0 md:bottom-0 md:w-[480px] lg:w-1/2 bg-white shadow-2xl flex flex-col"
      >
        <div className="border-b border-zinc-100 px-6 pt-4 pb-3 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-bold uppercase tracking-widest text-zinc-400">{headerTitle}</h2>
            {contextCalendarName && isCreateMode && (
              <p className="text-xs text-zinc-500 mt-1 truncate">
                Adding to · <span className="text-zinc-800 font-medium">{contextCalendarName}</span>
              </p>
            )}
          </div>
          <button
            onClick={requestDismiss}
            className="p-1.5 hover:bg-zinc-100 rounded-full transition-colors shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {helloPlanId && (
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            <div className="flex items-center gap-2 bg-emerald-50 text-emerald-700 px-4 py-3 rounded-lg text-sm">
              <Check className="w-4 h-4" /> Plan published. Two quick things, while you&rsquo;re here.
            </div>
            <PlanIntroSection eventGroupId={helloPlanId} hostName="You" planStarted={false} />
            {/* Direct invites: a personal text from the host is the best
                first push a new plan gets (cloud/plan-invites.js). */}
            <FriendInviteCard eventGroupId={helloPlanId} variant="host" />
            <button
              type="button"
              onClick={onClose}
              className="w-full text-center text-sm font-medium text-zinc-500 underline underline-offset-2"
            >
              Done
            </button>
          </div>
        )}
        {findingEvent && !helloPlanId && (
          <div className="flex-1 overflow-y-auto px-6 py-5">
            <ExternalEventPicker onPick={applyExternalEvent} onBack={() => setFindingEvent(false)} />
          </div>
        )}
        <div className={helloPlanId || findingEvent ? "hidden" : "flex-1 overflow-y-auto px-6 py-5 space-y-5"}>
          {success && (
            <div className="flex items-center gap-2 bg-emerald-50 text-emerald-700 px-4 py-3 rounded-lg text-sm">
              <Check className="w-4 h-4" /> {pollConvertMode ? "Poll converted — voters notified" : hostRequestMode ? "Approved — requester notified" : editMode ? (isPoll ? "Poll updated!" : "Plan updated!") : isPoll ? "Poll created — followers notified" : sentForApproval ? "Sent to the organizer — it goes live once they approve it" : "Plan created successfully!"}
            </div>
          )}

          {/* Ticketed events: find one on Ticketmaster/SeatGeek, or (once
              picked or pasted) the event the plan follows. */}
          {isCreateMode && !externalEvent && (
            <button
              type="button"
              onClick={() => setFindingEvent(true)}
              className="w-full flex items-center gap-4 border border-zinc-900 rounded-xl px-4 py-3.5 text-left hover:bg-zinc-50"
            >
              <span className="w-10 h-10 rounded-lg bg-zinc-900 text-white grid place-items-center shrink-0">
                <Ticket className="w-5 h-5" aria-hidden />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-zinc-900">Going to a ticketed event?</span>
                <span className="block text-xs text-zinc-600">Find a concert, game or show on Ticketmaster or SeatGeek and make it a plan.</span>
              </span>
              <span className="text-xs font-semibold text-zinc-900 whitespace-nowrap flex items-center gap-1">
                Find an event <ArrowRight className="w-4 h-4" aria-hidden />
              </span>
            </button>
          )}
          {externalEvent && (
            <div className="border border-zinc-200 rounded-xl p-4 flex gap-4">
              <div className="flex-1 min-w-0 space-y-1">
                <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                  <Ticket className="w-3.5 h-3.5" aria-hidden /> Tickets on {externalEvent.sourceLabel}
                </p>
                <p className="text-sm font-semibold text-zinc-900 truncate">{externalEvent.title}</p>
                <p className="text-xs text-zinc-600">
                  {[whenLine(externalEvent), externalEvent.venue?.name, priceLine(externalEvent)].filter(Boolean).join(" · ")}
                </p>
                <p className="text-xs text-zinc-500">
                  Date, time and venue follow {externalEvent.sourceLabel}; if the show moves, the plan moves and guests are told.
                </p>
              </div>
              {isCreateMode && (
                <div className="flex flex-col items-end gap-2 shrink-0">
                  <button type="button" onClick={() => setFindingEvent(true)} className="text-xs font-semibold text-zinc-900 hover:underline">Change</button>
                  <button type="button" onClick={clearExternalEvent} className="text-xs text-zinc-500 hover:underline">Remove</button>
                </div>
              )}
            </div>
          )}

          {/* "What are you planning?" — the title and the drafter in one
              field. Typed as a title it stays a title; typed as a sentence
              ("Paint & sip next Thursday at 7pm on the rooftop") a Draft
              button fills the rest of the form and shortens the title; a
              pasted ticket link offers Import. Create mode only; edit and
              review flows keep the plain Title field below. */}
          {showPromptBar && !externalEvent && (() => {
            const typed = title.trim();
            const looksLikeLink = isEventLink(typed);
            const looksLikeSentence = !looksLikeLink && typed.split(/\s+/).filter(Boolean).length >= 3 && aiFilled.size === 0;
            const submit = () => handlePromptSubmit(typed, { fromTitle: true });
            return (
              <div className="space-y-2">
                <label htmlFor="new-plan-title" className="block text-[15px] font-semibold text-zinc-900">What are you planning?</label>
                <div className={`flex items-end gap-3 border-b pb-2 ${typed ? "border-zinc-900" : "border-zinc-300"} focus-within:border-zinc-900`}>
                  <input
                    id="new-plan-title"
                    ref={promptInputRef}
                    value={title}
                    onChange={(e) => { setTitle(e.target.value); setPromptError(null); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (looksLikeLink || looksLikeSentence)) { e.preventDefault(); submit(); }
                    }}
                    placeholder="Paint & sip next Thursday at 7pm on the rooftop"
                    disabled={promptLoading || creating}
                    className="flex-1 min-w-0 text-2xl font-light tracking-tight placeholder:text-zinc-300 focus:outline-none bg-transparent disabled:opacity-60"
                    autoComplete="off"
                    data-1p-ignore
                    data-lpignore="true"
                  />
                  {(looksLikeSentence || looksLikeLink) && (
                    <button
                      type="button"
                      onClick={submit}
                      disabled={promptLoading || creating}
                      className={`shrink-0 h-9 px-3.5 rounded-full text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 ${looksLikeLink ? "bg-zinc-900 hover:bg-zinc-800" : "bg-emerald-600 hover:bg-emerald-700"}`}
                    >
                      {promptLoading ? (
                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : looksLikeLink ? (
                        <Ticket className="w-3.5 h-3.5" aria-hidden />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" aria-hidden />
                      )}
                      {looksLikeLink ? "Import event" : "Draft the rest"}
                    </button>
                  )}
                </div>
                {promptError ? (
                  <p className="text-xs text-red-600">{promptError}</p>
                ) : looksLikeLink ? (
                  <p className="text-xs text-zinc-600">That&rsquo;s a ticket link. Import reads the event&rsquo;s name, date, place and photo.</p>
                ) : looksLikeSentence ? (
                  <p className="text-xs text-zinc-600">
                    Sounds like a full plan. Draft fills in the date, time, place and photo, then shortens the title.{" "}
                    <span className="text-zinc-400">Or keep it as typed.</span>
                  </p>
                ) : aiFilled.size > 0 ? (
                  <p className="text-xs text-emerald-800/80">Drafted {aiFilled.size} field{aiFilled.size === 1 ? "" : "s"}. Review before creating.</p>
                ) : !typed && (pillsLoading || promptPills.length > 0) ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-zinc-500">Try</span>
                    {pillsLoading && [0, 1, 2].map((i) => (
                      <span key={`pill-skel-${i}`} className="h-[26px] rounded-full bg-zinc-100 animate-pulse" style={{ width: `${[124, 96, 148][i]}px` }} />
                    ))}
                    {!pillsLoading && promptPills.slice(0, 3).map((pill) => (
                      <button
                        key={pill.text}
                        type="button"
                        title={pill.reason ? `${pill.text} — ${pill.reason}` : pill.text}
                        onClick={() => {
                          setTitle(pill.text);
                          setPromptError(null);
                          requestAnimationFrame(() => {
                            const el = promptInputRef.current;
                            if (!el) return;
                            el.focus();
                            el.setSelectionRange(pill.text.length, pill.text.length);
                          });
                        }}
                        className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs text-zinc-700 hover:bg-zinc-100 hover:border-zinc-300"
                      >
                        {pillLabel(pill)}
                      </button>
                    ))}
                    <span className="text-xs text-zinc-500">· or paste a ticket link</span>
                  </div>
                ) : null}
              </div>
            );
          })()}

          {/* The calendar's waiting ideas. Shown until the form has a title of
              its own, and kept while one is picked so it can be swapped. */}
          {showPromptBar && !externalEvent && hostIdeas.length > 0 && (!title.trim() || pickedIdea) && (
            <div className="space-y-1.5">
              <p className="text-xs text-zinc-500">Ideas for this calendar</p>
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                {hostIdeas.map((idea) => {
                  const picked = pickedIdea?.objectId === idea.objectId;
                  return (
                    <button
                      key={idea.objectId}
                      type="button"
                      aria-pressed={picked}
                      title={idea.suggestedByName ? `${idea.title} (suggested by ${idea.suggestedByName})` : idea.title}
                      onClick={() => pickHostIdea(idea)}
                      className={`shrink-0 flex items-center gap-2 rounded-full border pl-1 pr-3.5 py-1 max-w-[240px] text-left ${
                        picked ? "border-zinc-900 bg-zinc-50" : "border-zinc-200 hover:border-zinc-400"
                      }`}
                    >
                      <span className="w-7 h-7 shrink-0 overflow-hidden rounded-full bg-zinc-100 flex items-center justify-center">
                        {idea.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={idea.image} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-zinc-300" />
                        )}
                      </span>
                      <span className="text-xs font-medium text-zinc-800 truncate">{idea.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {prefill?.justification && !editMode && (
            <div className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg text-xs leading-snug">
              <Sparkles className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <span>{prefill.justification}</span>
            </div>
          )}

          {/* Calendar selector (only when multiple calendars, hidden in edit/host-request modes) */}
          {!editMode && !hostRequestMode && calendars && calendars.length > 1 && (
            <div>
              <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Calendar</label>
              <select
                value={selectedCalendarId}
                onChange={(e) => setSelectedCalendarId(e.target.value)}
                className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900 bg-transparent"
              >
                {calendars.map((cal) => (
                  <option key={cal.objectId} value={cal.objectId}>{cal.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* Plan type — one compact row: the three kinds as a segmented
              control, with what the picked one means beside it. Hidden in
              edit, host-request and poll-convert modes, and for a ticketed
              event (always a hosted plan). */}
          {!editMode && !hostRequestMode && !pollConvertMode && !externalEvent && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-xs font-bold uppercase tracking-widest text-zinc-400">Type</span>
              <div role="radiogroup" aria-label="Plan type" className="inline-flex bg-zinc-100 rounded-lg p-[3px]">
                {([
                  { key: "plan", label: "Plan" },
                  { key: "idea", label: "Suggestion" },
                  { key: "poll", label: "Date Poll" },
                ] as const).map((opt) => {
                  const active = mode === opt.key;
                  const locked = opt.key === "poll" && !pollAllowed;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      title={locked ? "Date polls require the Pro plan" : undefined}
                      onClick={() => {
                        if (locked) { if (onUpgrade) onUpgrade(); return; }
                        setMode(opt.key);
                        markTouched("mode");
                      }}
                      className={`h-[30px] px-3 rounded-md text-xs flex items-center gap-1 transition-colors ${
                        active ? "bg-white shadow-sm font-semibold text-zinc-900" : "font-medium text-zinc-600 hover:text-zinc-900"
                      } ${locked ? "opacity-60" : ""}`}
                    >
                      {locked && <Lock className="w-3 h-3" aria-hidden />}
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-zinc-500">
                {mode === "plan" ? "You host, members RSVP" : mode === "idea" ? "Members can host" : "Followers vote on a date"}
              </span>
            </div>
          )}

          {(!showPromptBar || externalEvent) && <div>
            <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Title</label>
            <input
              value={title}
              onChange={(e) => { setTitle(e.target.value); markTouched("title"); }}
              className={`w-full border-b py-2 text-lg font-light focus:outline-none focus:border-zinc-900 ${aiFilled.has("title") && !userTouched.has("title") ? "border-emerald-300 bg-emerald-50/40" : "border-zinc-300"}`}
              placeholder="Plan title"
            />
          </div>}

          <div>
            <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Description</label>
            <textarea
              value={description}
              onChange={(e) => { setDescription(e.target.value); markTouched("description"); }}
              rows={2}
              className={`w-full border rounded-lg p-3 text-sm font-light focus:outline-none focus:border-zinc-400 resize-y ${aiFilled.has("description") && !userTouched.has("description") ? "border-emerald-300 bg-emerald-50/40" : "border-zinc-200"}`}
              placeholder="What's this plan about?"
            />
          </div>

          {/* Cover image — collapsed to a chip by default so the primary
              form fields (title, venue, date/time) claim the top of the drawer.
              Chip expands into the full uploader + Unsplash suggestions on click. */}
          {!coverExpanded && !imagePreview && !selectedImageUrl && (
            <button
              type="button"
              onClick={() => setCoverExpanded(true)}
              className="w-full inline-flex items-center justify-between gap-3 border border-dashed border-zinc-300 rounded-lg px-3 py-2 text-left text-sm text-zinc-600 hover:border-zinc-400 hover:bg-zinc-50 transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-zinc-500" />
                Add cover image
                <span className="text-xs text-zinc-400 font-normal">(optional)</span>
              </span>
              <ChevronDown className="w-4 h-4 text-zinc-400" />
            </button>
          )}
          {!coverExpanded && (imagePreview || selectedImageUrl) && (
            <button
              type="button"
              onClick={() => setCoverExpanded(true)}
              className="w-full inline-flex items-center justify-between gap-3 border border-zinc-200 rounded-lg pl-1.5 pr-3 py-1.5 text-left text-sm text-zinc-700 hover:border-zinc-300 transition-colors"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imagePreview || selectedImageUrl || ""} alt="Cover" className="w-9 h-9 rounded-md object-cover shrink-0" />
                <span className="truncate">Cover selected · tap to change</span>
              </span>
              <ChevronDown className="w-4 h-4 text-zinc-400" />
            </button>
          )}

          {coverExpanded && <div>
            <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-2">
              Cover Image
            </label>
            {imagePreview || selectedImageUrl ? (
              <div className="relative w-full h-36 rounded-lg overflow-hidden">
                <img src={imagePreview || selectedImageUrl || ""} alt="Preview" className="w-full h-full object-cover" />
                {loadingImage && (
                  <div className="absolute inset-0 bg-black/20 flex items-center justify-center">
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
                <button
                  onClick={() => {
                    setImagePreview(null);
                    setImageBase64(null);
                    setSelectedImageUrl(null);
                    // Clearing the picked cover releases the prompt-lock,
                    // so the title-based search re-fires (Photo Suggestions
                    // repopulate from whatever the manager typed).
                    setUnsplashPhotosFromPrompt(false);
                    markTouched("cover");
                  }}
                  className="absolute top-2 right-2 bg-black/50 text-white rounded-full p-1 hover:bg-black/70 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <label
                className="flex flex-col items-center justify-center w-full h-28 rounded-lg cursor-pointer transition-opacity hover:opacity-90"
                style={{ background: placeholderCover.gradient }}
              >
                <ImagePlus className="w-6 h-6 text-white/90 mb-2" />
                <span className="text-xs text-white/90">Click to upload an image</span>
                <input type="file" accept={IMAGE_ACCEPT} onChange={handleImageSelect} className="hidden" />
              </label>
            )}

            {/* Photo suggestions from Unsplash */}
              <div className="mt-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-bold uppercase tracking-widest text-zinc-400 shrink-0">Photo suggestions</p>
                  <div className="relative flex-1 max-w-[240px]">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={photoQuery}
                      onChange={(e) => setPhotoQuery(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                      placeholder="Search Unsplash"
                      className="w-full border border-zinc-200 rounded-md pl-7 pr-7 py-1.5 text-xs font-light focus:outline-none focus:border-zinc-400"
                    />
                    {photoQuery && (
                      <button
                        type="button"
                        onClick={() => setPhotoQuery("")}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                        aria-label="Clear photo search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {!unsplashLoading && unsplashPhotos.length === 0 && (
                  <p className="text-xs text-zinc-400">
                    {photoQuery.trim() || title.trim() ? "No photos found. Try a simpler search, like “basketball”." : "Type a search to find a photo."}
                  </p>
                )}
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {unsplashLoading && [0, 1, 2, 3].map((i) => (
                    <div key={`skel-${i}`} className="min-w-[120px] h-[80px] bg-zinc-100 rounded-lg animate-pulse shrink-0" />
                  ))}
                  {!unsplashLoading && unsplashPhotos.map((photo) => (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => {
                        setSelectedImageUrl(selectedImageUrl === photo.url ? null : photo.url);
                        setImagePreview(null);
                        setImageBase64(null);
                        markTouched("cover");
                      }}
                      className={`min-w-[120px] max-w-[120px] h-[80px] shrink-0 rounded-lg overflow-hidden border-2 transition-all relative ${
                        selectedImageUrl === photo.url
                          ? "border-zinc-900 shadow-lg"
                          : "border-zinc-200 hover:border-zinc-300"
                      }`}
                    >
                      {selectedImageUrl === photo.url && (
                        <div className="absolute top-1 right-1 bg-zinc-900 text-white rounded-full p-0.5 z-10">
                          <Check className="w-2.5 h-2.5" />
                        </div>
                      )}
                      <img src={photo.thumbUrl} className="w-full h-full object-cover" alt={photo.alt} />
                    </button>
                  ))}
                </div>
                {(() => {
                  const selected = unsplashPhotos.find(p => p.url === selectedImageUrl);
                  if (!selected) return null;
                  return (
                    <p className="text-xs text-zinc-400">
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
          </div>}

          <div>
            <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Venue</label>
            {externalEvent ? (
              <div className="py-2 border-b border-zinc-200">
                <p className="text-sm text-zinc-900">{externalEvent.venue?.name || "Venue to be announced"}</p>
                {externalEvent.venue?.address && (
                  <p className="text-xs text-zinc-400 mt-1 flex items-center gap-1"><MapPin className="w-3 h-3" /> {externalEvent.venue.address}</p>
                )}
              </div>
            ) : (<>
            <VenueSearch
              key={`venue-${venueResolveKey}`}
              value={venueQuery}
              onChange={(v) => {
                setVenueQuery(v);
                markTouched("venue");
                if (selectedVenue && v !== selectedVenue.name) setSelectedVenue(null);
              }}
              onSelect={(v) => { setSelectedVenue(v); setVenueQuery(v.name); }}
              autoResolveInitial={(!!prefill?.venue?.name && !prefill?.venue?.placeId) || venueResolveKey > 0}
              className={`w-full border-b py-2 text-sm font-light focus:outline-none focus:border-zinc-900 ${aiFilled.has("venue") && !userTouched.has("venue") ? "border-emerald-300 bg-emerald-50/40" : "border-zinc-300"}`}
            />
            {selectedVenue ? (
              <p className="text-xs text-zinc-400 mt-1 flex items-center gap-1">
                <MapPin className="w-3 h-3" /> {selectedVenue.address}
              </p>
            ) : venueQuery.trim() ? (
              !venueResolveSettled ? (
                <p className="text-xs text-zinc-400 mt-1 flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> Confirming location with Google Places…
                </p>
              ) : (
                <p className="text-xs text-amber-600 mt-1 flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> Select this venue from the suggestions to confirm its location
                </p>
              )
            ) : pollConvertMode ? (
              <p className="text-xs text-amber-600 mt-1 flex items-center gap-1">
                <MapPin className="w-3 h-3" /> Pick a venue so voters know where to go
              </p>
            ) : null}
            </>)}

            {/* Multi-stop itinerary — one row per additional stop with its
                own VenueSearch + optional per-stop time. Polls and
                idea/host-request modes stay single-venue since their
                downstream flows collapse to a single card anyway. */}
            {!isPoll && mode !== "idea" && !hostRequestMode && (additionalStops.length > 0 || editMode) && (
              <div className="mt-4 space-y-3">
                {additionalStops.map((stop, i) => (
                  <div key={i} className="flex gap-2 items-start">
                    <div className="flex-1 min-w-0 space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 block">
                        Stop {i + 2}
                      </label>
                      <VenueSearch
                        key={`stop-${i}-${stop.venue?.placeId || "empty"}`}
                        value={stop.query}
                        onChange={(v) => {
                          setAdditionalStops((prev) => prev.map((s, idx) =>
                            idx === i
                              ? { ...s, query: v, venue: s.venue && v !== s.venue.name ? null : s.venue }
                              : s
                          ));
                        }}
                        onSelect={(v) => {
                          setAdditionalStops((prev) => prev.map((s, idx) =>
                            idx === i ? { ...s, query: v.name, venue: v, objectId: null } : s
                          ));
                        }}
                        autoResolveInitial={!!stop.query && !stop.venue?.placeId}
                        className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                      />
                      {stop.venue?.address && (
                        <p className="text-xs text-zinc-400 flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> {stop.venue.address}
                        </p>
                      )}
                    </div>
                    <div className="w-20 shrink-0 space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 block">
                        Time
                      </label>
                      <input
                        type="time"
                        value={stop.time}
                        onChange={(e) => {
                          const v = e.target.value;
                          setAdditionalStops((prev) => prev.map((s, idx) =>
                            idx === i ? { ...s, time: v } : s
                          ));
                        }}
                        className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setAdditionalStops((prev) => prev.filter((_, idx) => idx !== i))}
                      aria-label={`Remove stop ${i + 2}`}
                      className="mt-5 p-1 text-zinc-400 hover:text-red-500"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setAdditionalStops((prev) => [
                    ...prev,
                    { query: "", venue: null, time: "", objectId: null },
                  ])}
                  className="text-xs font-semibold text-zinc-600 hover:text-zinc-900 flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Add stop
                </button>
              </div>
            )}
          </div>

          {!isPoll && (
            <>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Date</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => { setDate(e.target.value); markTouched("date"); }}
                  min={today}
                  disabled={pollConvertMode || !!externalEvent}
                  className={`w-full border-b py-2 text-sm font-light focus:outline-none focus:border-zinc-900 disabled:text-zinc-500 disabled:bg-transparent ${aiFilled.has("date") && !userTouched.has("date") ? "border-emerald-300 bg-emerald-50/40" : "border-zinc-300"}`}
                />
                {pollConvertMode && (
                  <p className="text-xs text-zinc-400 mt-1">Locked to the winning vote</p>
                )}
                {externalEvent && (
                  <p className="text-xs text-zinc-400 mt-1">Set by {externalEvent.sourceLabel}</p>
                )}
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Time</label>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => { setTime(e.target.value); markTouched("time"); }}
                  disabled={pollConvertMode || !!externalEvent}
                  className={`w-full border-b py-2 text-sm font-light focus:outline-none focus:border-zinc-900 disabled:text-zinc-500 disabled:bg-transparent ${aiFilled.has("time") && !userTouched.has("time") ? "border-emerald-300 bg-emerald-50/40" : "border-zinc-300"}`}
                />
              </div>
            </div>
            {/* Timing hints — what actually draws RSVPs, from this calendar's
                own history when it has enough, otherwise platform-wide. */}
            {timingHints && !externalEvent && (() => {
              const parts: string[] = [];
              if (timingHints.bestDay) {
                parts.push(`${timingHints.bestDay.day}s draw ${timingHints.bestDay.sharePct}% of RSVPs`);
              }
              if (timingHints.bestTime) {
                const b = timingHints.bestTime.bucket;
                parts.push(`${b.charAt(0).toUpperCase() + b.slice(1)} starts work best`);
              }
              if (timingHints.leadTime) {
                parts.push(
                  `plans posted ${timingHints.leadTime.label} average ${timingHints.leadTime.avgRsvps} RSVPs vs ${timingHints.leadTime.restAvgRsvps}`
                );
              }
              // Cadence — the series' own rhythm, which is what a Repeat is
              // really asking about. Rendered on its own line above the RSVP
              // stats since it answers "what date?" directly.
              const cadence = timingHints.cadence;
              const cadenceLine = cadence
                ? (() => {
                    const last = new Date(`${cadence.lastDateISO}T12:00:00`);
                    const lastLabel = Number.isNaN(last.getTime())
                      ? null
                      : last.toLocaleDateString("en-US", { month: "short", day: "numeric" });
                    const every =
                      cadence.medianGapDays === 7
                        ? "weekly"
                        : cadence.medianGapDays === 14
                          ? "every 2 weeks"
                          : cadence.medianGapDays % 7 === 0
                            ? `about every ${cadence.medianGapDays / 7} weeks`
                            : `about every ${cadence.medianGapDays} days`;
                    return `Hosted ${cadence.count}× ${every}${lastLabel ? ` · last on ${lastLabel}` : ""}`;
                  })()
                : null;
              if (parts.length === 0 && !cadenceLine) return null;
              const chipLabel = timingHintTarget
                ? [
                    timingHintTarget.dateLabel,
                    timingHintTarget.timeHHMM ? displayHintTime(timingHintTarget.timeHHMM) : null,
                  ].filter(Boolean).join(" · ")
                : null;
              return (
                <div className="border border-zinc-200 bg-zinc-50/60 rounded-lg px-3 py-2.5">
                  <div className="flex items-center gap-1.5 mb-1">
                    <TrendingUp className="w-3 h-3 text-emerald-600" />
                    <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                      {timingHints.source === "category" && timingHints.category
                        ? `What works for your ${timingHints.category} plans`
                        : timingHints.source === "global"
                          ? "What works across Leaf"
                          : "What works for your followers"}
                    </span>
                  </div>
                  {cadenceLine && (
                    <p className="text-xs text-zinc-900 font-medium leading-snug mb-0.5">{cadenceLine}</p>
                  )}
                  {parts.length > 0 && (
                    <p className="text-xs text-zinc-600 leading-snug">{parts.join(" · ")}</p>
                  )}
                  {chipLabel && (
                    <button
                      type="button"
                      onClick={applyTimingHint}
                      className="mt-2 inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:border-zinc-900 hover:text-zinc-900 transition-colors"
                    >
                      Use {chipLabel}
                    </button>
                  )}
                </div>
              );
            })()}
            {/* Sync to Calendar — one button that's either the connect
                CTA (when Google Cal isn't linked yet) or the actual sync
                fetch (once it is). Same button, same slot, no separate
                secondary CTA to compete with it. */}
            {!pollConvertMode && (() => {
              const needsConnect = syncGoogleConnected === false;
              const busy = needsConnect ? connectingGoogle : syncLoading;
              return (
              <div>
                <button
                  type="button"
                  onClick={needsConnect ? handleConnectGoogleCalendar : handleSyncSlots}
                  disabled={busy || creating}
                  className="w-full inline-flex items-center justify-center gap-2 border border-zinc-300 rounded-lg px-4 py-2.5 text-xs font-bold uppercase tracking-widest text-zinc-800 hover:border-zinc-900 hover:bg-zinc-50 disabled:opacity-50 transition-colors"
                >
                  {busy ? (
                    <div className="w-3.5 h-3.5 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" />
                  ) : needsConnect ? (
                    <Calendar className="w-3.5 h-3.5" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {needsConnect ? "Connect Google Calendar" : "Sync to Calendar"}
                  {!needsConnect && selectedVenue && (
                    <span className="text-zinc-400 font-normal normal-case tracking-normal">· within venue hours</span>
                  )}
                </button>
                {needsConnect && (
                  <p className="text-[11px] text-zinc-500 mt-2">
                    We&rsquo;ll suggest times that don&rsquo;t clash with your Google Calendar
                    {selectedVenue ? " and stay within the venue's hours" : ""}, and
                    publish plans you host to your calendar too.
                  </p>
                )}
                {syncError && (
                  <p className="text-xs text-amber-600 mt-2">{syncError}</p>
                )}
                {syncSlots.length > 0 && (
                  <div className="mt-3 flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
                    {syncSlots.map((slot) => {
                      const d = new Date(slot.iso);
                      if (Number.isNaN(d.getTime())) return null;
                      const yyyy = d.getFullYear();
                      const mm = String(d.getMonth() + 1).padStart(2, "0");
                      const dd = String(d.getDate()).padStart(2, "0");
                      const hh = String(d.getHours()).padStart(2, "0");
                      const mi = String(d.getMinutes()).padStart(2, "0");
                      const active = date === `${yyyy}-${mm}-${dd}` && time === `${hh}:${mi}`;
                      // Build a richer label than the server's "Fri 7pm":
                      // "Fri, Jul 25" + "7pm" so the chip carries the
                      // actual calendar date, not just a weekday.
                      const dateStr = d.toLocaleDateString("en-US", {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      });
                      const displayHour = d.getHours() === 0
                        ? 12
                        : d.getHours() > 12
                          ? d.getHours() - 12
                          : d.getHours();
                      const ampm = d.getHours() >= 12 ? "pm" : "am";
                      const timeStr = d.getMinutes() === 0
                        ? `${displayHour}${ampm}`
                        : `${displayHour}:${String(d.getMinutes()).padStart(2, "0")}${ampm}`;
                      return (
                        <button
                          key={slot.iso}
                          type="button"
                          onClick={() => pickSyncSlot(slot.iso)}
                          className={`shrink-0 rounded-lg px-3 py-2 text-xs text-left border transition-colors ${
                            active
                              ? "border-zinc-900 bg-zinc-900 text-white"
                              : "border-zinc-200 hover:border-zinc-400 text-zinc-700"
                          }`}
                        >
                          <div className="font-medium whitespace-nowrap">{dateStr}</div>
                          <div className={`text-[11px] mt-0.5 whitespace-nowrap ${active ? "text-zinc-300" : "text-zinc-500"}`}>
                            {timeStr}
                          </div>
                          {slot.reason && (
                            <div className={`text-[10px] mt-0.5 whitespace-nowrap ${active ? "text-zinc-400" : "text-zinc-400"}`}>
                              {slot.reason}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {syncVenueHours?.weekdayDescriptions && syncVenueHours.weekdayDescriptions.length > 0 && (
                  <p className="text-[11px] text-zinc-400 mt-2">
                    Filtered to {selectedVenue?.name || "venue"} hours.
                  </p>
                )}
                {/* Sync-worked confirmation. Reads Google Cal busy times
                    when googleConnected; falls back to sensible defaults
                    when the manager has few past plans. The "we skipped
                    N conflicts" beat is what tells them Sync actually
                    hit their calendar — otherwise a thin list looks
                    like nothing happened. */}
                {syncSlots.length > 0 && syncGoogleConnected === true && (
                  <p className="text-[11px] text-emerald-700/80 mt-2 flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    Synced to your Google Calendar — showing times that don&rsquo;t clash with your schedule.
                  </p>
                )}
                {syncSlots.length > 0 && syncSlots.length < 6 && (
                  <p className="text-[11px] text-zinc-500 mt-1">
                    Thin list? Host a few plans on this calendar and we&rsquo;ll learn your preferred times.
                  </p>
                )}
              </div>
              );
            })()}
            </>
          )}

          {isPoll && !editMode && (
            <>
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold uppercase tracking-widest text-zinc-400">
                    Date Options ({MIN_POLL_OPTIONS}–{MAX_POLL_OPTIONS})
                  </label>
                  {pollOptions.length < MAX_POLL_OPTIONS && (
                    <button
                      type="button"
                      onClick={() => setPollOptions((prev) => [...prev, emptyPollOption()])}
                      className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-widest text-zinc-700 hover:text-zinc-900"
                    >
                      <Plus className="w-3 h-3" /> Add
                    </button>
                  )}
                </div>
                <div className="space-y-2">
                  {pollOptions.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="date"
                        value={opt.date}
                        min={today}
                        onChange={(e) => {
                          const value = e.target.value;
                          setPollOptions((prev) => prev.map((p, i) => i === idx ? { ...p, date: value } : p));
                        }}
                        className="flex-1 border border-zinc-200 rounded-lg px-3 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                      />
                      <input
                        type="time"
                        value={opt.time}
                        onChange={(e) => {
                          const value = e.target.value;
                          setPollOptions((prev) => prev.map((p, i) => i === idx ? { ...p, time: value } : p));
                        }}
                        className="w-28 border border-zinc-200 rounded-lg px-3 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                      />
                      {pollOptions.length > MIN_POLL_OPTIONS && (
                        <button
                          type="button"
                          onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-zinc-400 hover:text-zinc-700"
                          aria-label="Remove option"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <p className="text-xs text-zinc-400 mt-2">Time is optional. Followers verify their phone via OTP, one vote per phone.</p>
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Voting closes (optional)</label>
                <input
                  type="date"
                  value={pollClosesAt}
                  min={today}
                  onChange={(e) => setPollClosesAt(e.target.value)}
                  className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                />
                <p className="text-xs text-zinc-400 mt-1">Defaults to 7 days from now.</p>
              </div>
            </>
          )}

          {!isPoll && addonsAllowed && addonSuggestions.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setAddonsOpen((o) => !o)}
                aria-expanded={addonsOpen || selectedAddons.length > 0}
                className="w-full flex items-center justify-between gap-3 py-1 text-left"
              >
                <span className="text-xs font-bold uppercase tracking-widest text-zinc-400">
                  Add-ons (optional)
                  {selectedAddons.length > 0 && (
                    <span className="ml-2 normal-case tracking-normal font-medium text-zinc-700">{selectedAddons.length} added</span>
                  )}
                </span>
                <ChevronDown className={`w-4 h-4 text-zinc-400 transition-transform ${addonsOpen ? "rotate-180" : ""}`} aria-hidden />
              </button>
              {addonsOpen && (
              <>
              <p className="text-xs text-zinc-400 mt-1 mb-3">
                {isHosted
                  ? "Guests can add these when they RSVP. Each is priced from a shop near the venue."
                  : "Guests can add these when they RSVP. The price is set when this plan gets a host."}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {addonSuggestions.map((s) => {
                  const on = selectedAddons.includes(s.slug);
                  return (
                    <button
                      key={s.slug}
                      type="button"
                      onClick={() => setSelectedAddons((p) => (on ? p.filter((x) => x !== s.slug) : [...p, s.slug]))}
                      className={`border rounded-lg p-2.5 text-left transition-all flex gap-2.5 items-center ${
                        on ? "border-zinc-900 bg-zinc-50" : "border-zinc-200 hover:border-zinc-300"
                      }`}
                    >
                      {s.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={s.imageUrl} alt="" className="w-9 h-9 rounded-md object-cover bg-zinc-100 flex-none" />
                      )}
                      <span className="min-w-0">
                        <span className="text-xs font-medium block truncate">{s.title}</span>
                        <span className="text-xs text-zinc-500">
                          ${s.priceMinCents / 100}&ndash;${s.priceMaxCents / 100}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              </>
              )}
            </div>
          )}

          {!isPoll && !collecting && !externalEvent && (
            <div>
              <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Capacity (optional)</label>
              <input
                type="number"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900 max-w-[120px]"
                placeholder="—"
                min="1"
              />
            </div>
          )}

          {/* Editing: collecting is set up (or changed) on the plan's /pay
              page, so point there instead of hiding it. A new tab keeps
              unsaved edits here. */}
          {editMode && isHosted && eventGroupId && (
            <a
              href={`/pay/${eventGroupId}`}
              target="_blank"
              rel="noopener"
              className="flex items-center justify-between py-1 no-underline group"
            >
              <div>
                <p className="text-xs font-medium text-zinc-700">Collect money</p>
                <p className="text-xs text-zinc-400">Set up or change payments on the plan&rsquo;s payments page</p>
              </div>
              <ArrowRight className="w-4 h-4 text-zinc-400 group-hover:text-zinc-900 shrink-0 ml-3" />
            </a>
          )}

          {ticketSeats && externalEvent && (
            <div className="space-y-3">
              <div>
                <p className="text-xs font-medium text-zinc-700">Seats</p>
                <p className="text-xs text-zinc-400">How the group gets tickets for {externalEvent.title}</p>
              </div>
              <div className="flex w-full rounded-xl bg-zinc-100 p-0.5" role="radiogroup" aria-label="Seating">
                {(["together", "own"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={seatMode === v}
                    onClick={() => setSeatMode(v)}
                    className={`flex-1 rounded-[10px] py-1.5 text-sm font-semibold transition-colors ${seatMode === v ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-600 hover:text-zinc-900"}`}
                  >
                    {v === "together" ? "Sit together" : "Each buys their own"}
                  </button>
                ))}
              </div>
              {seatMode === "own" ? (
                <>
                  <p className="text-xs text-zinc-500">Everyone buys their own ticket on {externalEvent.sourceLabel} and taps I&rsquo;m covered.</p>
                  <div className="max-w-[200px]">
                    <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Section to buy near (optional)</label>
                    <input
                      value={seatSection}
                      onChange={(e) => setSeatSection(e.target.value.slice(0, 40))}
                      className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                      placeholder="112"
                    />
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs text-zinc-500">
                    You set the section and price per seat; guests pay you to hold one, then you buy them in one order.
                    {priceLine(externalEvent) ? ` ${externalEvent.sourceLabel} lists ${priceLine(externalEvent)} before fees.` : ""}
                    {externalEvent.url && (
                      <> <a href={externalEvent.url} target="_blank" rel="noopener noreferrer" className="underline text-zinc-900">See seats ↗</a></>
                    )}
                  </p>
                  <div className="flex gap-4">
                    <div className="flex-1">
                      <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Section</label>
                      <input
                        value={seatSection}
                        onChange={(e) => setSeatSection(e.target.value.slice(0, 40))}
                        className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                        placeholder="112"
                      />
                    </div>
                    <div className="flex-1">
                      <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Per seat, with fees</label>
                      <input
                        inputMode="decimal"
                        value={seatPrice}
                        onChange={(e) => setSeatPrice(e.target.value.replace(/[^\d.]/g, "").slice(0, 7))}
                        className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                        placeholder="$85"
                      />
                    </div>
                    <div className="flex-1">
                      <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Seats</label>
                      <input
                        inputMode="numeric"
                        value={seatCount}
                        onChange={(e) => setSeatCount(e.target.value.replace(/\D/g, "").slice(0, 2))}
                        className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                        placeholder="4"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-zinc-600 cursor-pointer select-none">
                    <input type="checkbox" checked={seatMine} onChange={(e) => setSeatMine(e.target.checked)} className="w-4 h-4 accent-zinc-900" />
                    One of the seats is mine
                  </label>
                  {seatCents >= 100 && seatGuestN >= 1 ? (
                    <p className="text-xs text-emerald-900 bg-emerald-50 rounded-lg px-3 py-2">
                      {seatGuestN} {seatGuestN === 1 ? "seat" : "seats"} for guests at ${(seatCents / 100).toFixed(seatCents % 100 ? 2 : 0)}. Taking one means paying you to hold it; if the seats cost more or less, Leaf works out the difference.
                    </p>
                  ) : (
                    <p className="text-xs text-zinc-400">Not sure yet? Leave these blank and set them up from the plan&rsquo;s Tickets card.</p>
                  )}
                  {seatsNow && (payHandles === undefined ? null : !payHandles || editingHandles ? (
                    <div className="border border-zinc-200 rounded-xl p-3">
                      <PayHandlesForm
                        initial={payHandles}
                        onCancel={payHandles ? () => setEditingHandles(false) : undefined}
                        onSaved={(h) => { setPayHandles(h); setEditingHandles(false); }}
                      />
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 text-xs text-zinc-600 bg-zinc-50 rounded-lg px-3 py-2">
                      <span>Paid to {describeHandles(payHandles)}</span>
                      <button type="button" onClick={() => setEditingHandles(true)} className="underline text-zinc-400 hover:text-zinc-900">Edit</button>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {canCollect && !externalEvent && (
            <div className="space-y-3">
              <div className="flex items-center justify-between py-1">
                <div>
                  <p className="text-xs font-medium text-zinc-700">Collect money</p>
                  <p className="text-xs text-zinc-400">You bought the tickets or booked the spot; guests pay you back on Venmo, Cash App, PayPal or Zelle</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={collect}
                  aria-label="Collect money"
                  onClick={() => setCollect(!collect)}
                  className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ml-3 ${collect ? "bg-zinc-900" : "bg-zinc-200"}`}
                >
                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${collect ? "left-5" : "left-0.5"}`} />
                </button>
              </div>
              {collect && (
                <>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="How guests pay">
                    {(["fixed", "split"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={collectMode === m}
                        onClick={() => setCollectMode(m)}
                        className={`text-left rounded-lg border px-3 py-2 text-xs font-medium ${collectMode === m ? "border-zinc-900 bg-zinc-50 text-zinc-900" : "border-zinc-200 text-zinc-500"}`}
                      >
                        {m === "fixed" ? "Price per spot" : "Split a total"}
                        <span className="block font-normal text-[11px] text-zinc-400">{m === "fixed" ? "Tickets, a set price" : "A shared cost — divided by who comes"}</span>
                      </button>
                    ))}
                  </div>
                  {collectMode === "split" ? (
                    <>
                      <div className="flex gap-4">
                        <div className="flex-1">
                          <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Total paid</label>
                          <input
                            inputMode="decimal"
                            value={splitTotal}
                            onChange={(e) => setSplitTotal(e.target.value.replace(/[^\d.]/g, "").slice(0, 8))}
                            className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                            placeholder="$120"
                          />
                        </div>
                        <div className="flex-1">
                          <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Fewest</label>
                          <input
                            inputMode="numeric"
                            value={splitMin}
                            onChange={(e) => setSplitMin(e.target.value.replace(/\D/g, "").slice(0, 3))}
                            className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                            placeholder="4"
                          />
                        </div>
                        <div className="flex-1">
                          <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Most</label>
                          <input
                            inputMode="numeric"
                            value={splitMax}
                            onChange={(e) => setSplitMax(e.target.value.replace(/\D/g, "").slice(0, 3))}
                            className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                            placeholder="8"
                          />
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-zinc-600 cursor-pointer select-none">
                        <input type="checkbox" checked={spotIsMine} onChange={(e) => setSpotIsMine(e.target.checked)} className="w-4 h-4 accent-zinc-900" />
                        Count me in the split
                      </label>
                      {splitTotalCents >= 100 && splitMinN >= 2 && splitMaxN >= splitMinN && (
                        <p className="text-xs text-emerald-900 bg-emerald-50 rounded-lg px-3 py-2">
                          ${(Math.ceil(splitTotalCents / splitMaxN) / 100).toFixed(Math.ceil(splitTotalCents / splitMaxN) % 100 ? 2 : 0)}–$
                          {(Math.ceil(splitTotalCents / splitMinN) / 100).toFixed(Math.ceil(splitTotalCents / splitMinN) % 100 ? 2 : 0)} each,
                          {" "}depending on how many come. Locks a day before, or when you lock it.
                        </p>
                      )}
                    </>
                  ) : (
                  <>
                  <div className="flex gap-4">
                    <div className="flex-1">
                      <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Price per spot</label>
                      <input
                        inputMode="decimal"
                        value={collectPrice}
                        onChange={(e) => setCollectPrice(e.target.value.replace(/[^\d.]/g, "").slice(0, 7))}
                        className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                        placeholder="$60"
                      />
                    </div>
                    <div className="flex-1">
                      <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Tickets / spots</label>
                      <input
                        inputMode="numeric"
                        value={collectSpots}
                        onChange={(e) => setCollectSpots(e.target.value.replace(/\D/g, "").slice(0, 3))}
                        className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                        placeholder="8"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-zinc-600 cursor-pointer select-none">
                    <input type="checkbox" checked={spotIsMine} onChange={(e) => setSpotIsMine(e.target.checked)} className="w-4 h-4 accent-zinc-900" />
                    One of these is mine
                  </label>
                  {collectCents >= 100 && collectGuestSpots >= 1 && (
                    <p className="text-xs text-emerald-900 bg-emerald-50 rounded-lg px-3 py-2">
                      {collectGuestSpots} {collectGuestSpots === 1 ? "spot" : "spots"} for guests · a full plan pays you back $
                      {((collectCents * collectGuestSpots) / 100).toFixed((collectCents * collectGuestSpots) % 100 ? 2 : 0)}
                    </p>
                  )}
                  </>
                  )}
                  {payHandles === undefined ? null : !payHandles || editingHandles ? (
                    <div className="border border-zinc-200 rounded-xl p-3">
                      <PayHandlesForm
                        initial={payHandles}
                        onCancel={payHandles ? () => setEditingHandles(false) : undefined}
                        onSaved={(h) => { setPayHandles(h); setEditingHandles(false); }}
                      />
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 text-xs text-zinc-600 bg-zinc-50 rounded-lg px-3 py-2">
                      <span>Paid to {describeHandles(payHandles)}</span>
                      <button type="button" onClick={() => setEditingHandles(true)} className="underline text-zinc-400 hover:text-zinc-900">Edit</button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {canCollect && (
            <div className="space-y-3">
              <div className="flex items-center justify-between py-1">
                <div>
                  <p className="text-xs font-medium text-zinc-700">Donation item</p>
                  <p className="text-xs text-zinc-400">Raising money for this? Anyone who sees the plan can chip in, coming or not, sent straight to you</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={donate}
                  aria-label="Donation item"
                  onClick={() => setDonate(!donate)}
                  className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ml-3 ${donate ? "bg-zinc-900" : "bg-zinc-200"}`}
                >
                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${donate ? "left-5" : "left-0.5"}`} />
                </button>
              </div>
              {donate && (
                <>
                  <div>
                    <label htmlFor="donate-title" className="text-xs font-medium text-zinc-700 block mb-1">What it&apos;s for</label>
                    <input
                      id="donate-title"
                      value={donateTitle}
                      onChange={(e) => setDonateTitle(e.target.value)}
                      maxLength={60}
                      placeholder="Supplies, a cause, a group gift"
                      className="w-full border border-zinc-200 rounded-lg px-3 py-2 text-sm font-light focus:outline-none focus:border-zinc-400"
                    />
                  </div>
                  <div>
                    <label htmlFor="donate-note" className="text-xs font-medium text-zinc-700 block mb-1">A line about it (optional)</label>
                    <textarea
                      id="donate-note"
                      value={donateNote}
                      onChange={(e) => setDonateNote(e.target.value)}
                      rows={2}
                      maxLength={280}
                      placeholder="What the money covers, and how far a gift goes."
                      className="w-full border border-zinc-200 rounded-lg p-3 text-sm font-light focus:outline-none focus:border-zinc-400 resize-none"
                    />
                  </div>
                  <fieldset>
                    <legend className="text-xs font-medium text-zinc-700 mb-1">Suggested amounts (up to 4)</legend>
                    <div className="grid grid-cols-4 gap-2">
                      {donateAmounts.map((a, i) => (
                        <label key={i} className="flex items-center gap-1 border border-zinc-200 rounded-lg px-2.5 py-2 focus-within:border-zinc-400">
                          <span className="text-sm text-zinc-400">$</span>
                          <input
                            inputMode="decimal"
                            value={a}
                            aria-label={`Suggested amount ${i + 1}`}
                            onChange={(e) => setDonateAmounts((p) => p.map((x, j) => (j === i ? e.target.value : x)))}
                            className="w-full min-w-0 bg-transparent text-sm font-light focus:outline-none"
                          />
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-zinc-400 mt-1">People can always type their own amount.</p>
                  </fieldset>
                  {/* One set of pay details per host: when Collect money (or
                      seats) is already showing them above, don't repeat. */}
                  {collecting || seatsNow ? null : payHandles === undefined ? null : !payHandles || editingHandles ? (
                    <div className="border border-zinc-200 rounded-xl p-3">
                      <PayHandlesForm
                        initial={payHandles}
                        onCancel={payHandles ? () => setEditingHandles(false) : undefined}
                        onSaved={(h) => { setPayHandles(h); setEditingHandles(false); }}
                      />
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 text-xs text-zinc-600 bg-zinc-50 rounded-lg px-3 py-2">
                      <span>Paid to {describeHandles(payHandles)}</span>
                      <button type="button" onClick={() => setEditingHandles(true)} className="underline text-zinc-400 hover:text-zinc-900">Edit</button>
                    </div>
                  )}
                  <p className="text-xs text-zinc-500 bg-zinc-50 rounded-lg px-3 py-2">
                    These are gifts sent to you directly. Leaf doesn&apos;t issue tax receipts, so only call them tax-deductible if your organization sends its own.
                  </p>
                </>
              )}
            </div>
          )}

          {reviewsCollecting && (
            <CollectAskFields
              value={requestCollect}
              onChange={setRequestCollect}
              self={false}
              subtitle={`${prefill?.requesterName || "The host"} asked to collect. Guests pay them directly, with no buyer protection. Change the price, or turn it off to approve without collecting.`}
            >
              <p className="text-xs text-zinc-600 bg-zinc-50 rounded-lg px-3 py-2">Paid to {prefill?.requesterName || "the host"}</p>
            </CollectAskFields>
          )}

          {isHosted && (
            <div>
              <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Host Note (optional)</label>
              <textarea
                value={hostNote}
                onChange={(e) => setHostNote(e.target.value)}
                rows={2}
                maxLength={500}
                className="w-full border border-zinc-200 rounded-lg p-3 text-sm font-light focus:outline-none focus:border-zinc-400 resize-none"
                placeholder="A note for attendees (visible in the plan)"
              />
            </div>
          )}

          {/* Recurring series — create-mode only. For hosted plans, each
              materialized instance is a regular plan with its own RSVPs.
              For ideas, each instance is a CalendarGeneratedPlan that members
              can claim — counts against orgPlanIdeasPerWeek per instance, so
              series self-throttle when the quota is full. */}
          {(isHosted || mode === "idea") && !editMode && !hostRequestMode && !externalEvent && (
            <div>
              <div className="flex items-center justify-between py-1">
                <div className="flex items-start gap-2">
                  <Repeat className="w-3.5 h-3.5 text-zinc-700 mt-0.5" />
                  <div>
                    <p className="text-xs font-medium text-zinc-700">Repeats</p>
                    <p className="text-xs text-zinc-400">{mode === "idea" ? "Automatically offer the same suggestion each cycle" : "Automatically create the same plan each cycle"}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRecurring(!recurring)}
                  className={`relative w-10 h-5 rounded-full transition-colors ${recurring ? "bg-zinc-900" : "bg-zinc-200"}`}
                  aria-label="Toggle recurring plan"
                >
                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${recurring ? "left-5" : "left-0.5"}`} />
                </button>
              </div>

              {recurring && (
                <div className="mt-3 space-y-3 pl-6">
                  {isHosted && (
                    <div>
                      <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Host</label>
                      {hostPool.length > 6 && (
                        <input
                          value={hostSearch}
                          onChange={(e) => setHostSearch(e.target.value)}
                          placeholder="Search followers and past guests"
                          className="w-full border-b border-zinc-200 py-1.5 text-xs font-light focus:outline-none focus:border-zinc-900 bg-transparent mb-2"
                        />
                      )}
                      {/* A list rather than a <select>: filtering a native
                          dropdown's options is invisible until it's open, so
                          the search box looked broken. */}
                      <div className="max-h-44 overflow-y-auto border border-zinc-100 rounded-lg">
                        <button
                          type="button"
                          onClick={() => setSeriesHostId("me")}
                          className={`w-full text-left px-3 py-2 text-sm transition-colors ${seriesHostId === "me" ? "bg-zinc-900 text-white" : "hover:bg-zinc-50"}`}
                        >
                          Me
                        </button>
                        {visibleHostCandidates.map((c) => {
                          const note = hostCandidateNote(c);
                          const selected = seriesHostId === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              disabled={!c.hasPhone}
                              title={c.hasPhone ? undefined : "No phone on file — they can't be texted"}
                              onClick={() => setSeriesHostId(c.id)}
                              className={`w-full text-left px-3 py-2 text-sm border-t border-zinc-50 transition-colors disabled:opacity-40 ${selected ? "bg-zinc-900 text-white" : "hover:bg-zinc-50"}`}
                            >
                              {c.name}
                              {note && <span className={selected ? "text-zinc-300" : "text-zinc-400"}>{` · ${note}`}</span>}
                            </button>
                          );
                        })}
                        {fetchedHostCandidates === null ? (
                          <p className="px-3 py-2 text-xs text-zinc-400 border-t border-zinc-50">Loading followers and past guests…</p>
                        ) : visibleHostCandidates.length === 0 ? (
                          <p className="px-3 py-2 text-xs text-zinc-400 border-t border-zinc-50">
                            {hostSearch.trim() ? "Nobody matches that name." : "Nobody has followed or RSVP'd yet."}
                          </p>
                        ) : null}
                      </div>
                      {hostIsOther && (
                        <p className="text-xs text-zinc-400 mt-1">
                          {`${seriesHostFirstName} gets a text to accept. We'll remind them 3 weeks before each date, and skip that date if they don't confirm. The first date is optional.`}
                        </p>
                      )}
                    </div>
                  )}

                  {isHosted ? (
                    <div>
                      <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Repeats</label>
                      <select
                        value={seriesRuleKey}
                        onChange={(e) => setSeriesRuleKey(e.target.value as HostedRuleKey)}
                        className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900 bg-transparent"
                      >
                        {hostedRuleOptions.map((o) => (
                          <option key={o.key} value={o.key}>{o.label}</option>
                        ))}
                      </select>
                      {(seriesRuleKey === "monthlyNth" || seriesRuleKey === "otherMonthNth") && !date && (
                        <div className="flex items-center gap-2 mt-2">
                          <select
                            value={genericNth}
                            onChange={(e) => setGenericNth(parseInt(e.target.value, 10))}
                            className="border-b border-zinc-300 py-1.5 text-sm font-light focus:outline-none focus:border-zinc-900 bg-transparent"
                            aria-label="Which week"
                          >
                            {[1, 2, 3, 4, -1].map((n) => <option key={n} value={n}>{NTH_LABELS[n]}</option>)}
                          </select>
                          <select
                            value={genericWeekday}
                            onChange={(e) => setGenericWeekday(parseInt(e.target.value, 10))}
                            className="border-b border-zinc-300 py-1.5 text-sm font-light focus:outline-none focus:border-zinc-900 bg-transparent"
                            aria-label="Weekday"
                          >
                            {WEEKDAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}
                          </select>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Every</label>
                      <select
                        value={seriesFreq}
                        onChange={(e) => setSeriesFreq(e.target.value as SeriesFreq)}
                        className="w-full border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900 bg-transparent"
                      >
                        <option value="weekly">Week</option>
                        <option value="biweekly">Other week</option>
                        <option value="monthly">Month</option>
                        <option value="bimonthly">Other month</option>
                      </select>
                    </div>
                  )}

                  {!hostIsOther && (
                  <div>
                    <label className="text-xs font-bold uppercase tracking-widest text-zinc-400 block mb-1">Ends</label>
                    <div className="flex items-center gap-2">
                      <select
                        value={seriesEndType}
                        onChange={(e) => setSeriesEndType(e.target.value as SeriesEndType)}
                        className="border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900 bg-transparent"
                      >
                        <option value="occurrences">After</option>
                        <option value="until">On</option>
                      </select>
                      {seriesEndType === "occurrences" ? (
                        <>
                          <input
                            type="number"
                            value={seriesOccurrences}
                            onChange={(e) => setSeriesOccurrences(e.target.value)}
                            min={1}
                            max={SERIES_MAX_OCCURRENCES}
                            className="w-16 border-b border-zinc-300 py-2 text-sm font-light text-center focus:outline-none focus:border-zinc-900"
                          />
                          <span className="text-sm text-zinc-500">occurrences</span>
                        </>
                      ) : (
                        <input
                          type="date"
                          value={seriesEndsAt}
                          min={date || today}
                          onChange={(e) => setSeriesEndsAt(e.target.value)}
                          className="flex-1 border-b border-zinc-300 py-2 text-sm font-light focus:outline-none focus:border-zinc-900"
                        />
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 mt-1">Max {SERIES_MAX_OCCURRENCES} occurrences.</p>
                  </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Venue privacy toggle (not relevant for polls — venue isn't being voted on) */}
          {!isPoll && !externalEvent && (
            <div className="flex items-center justify-between py-1">
              <div>
                <p className="text-xs font-medium text-zinc-700">Hide venue until RSVP</p>
                <p className="text-xs text-zinc-400">Only show neighborhood on public page</p>
              </div>
              <button
                type="button"
                onClick={() => setHideVenue(!hideVenue)}
                className={`relative w-10 h-5 rounded-full transition-colors ${hideVenue ? "bg-zinc-900" : "bg-zinc-200"}`}
              >
                <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${hideVenue ? "left-5" : "left-0.5"}`} />
              </button>
            </div>
          )}

          {/* Require approval toggle */}
          {isHosted && !externalEvent && (
            <div className="flex items-center justify-between py-1">
              <div>
                <p className="text-xs font-medium text-zinc-700">Require approval to attend</p>
                <p className="text-xs text-zinc-400">Visitors must be approved before confirming</p>
              </div>
              <button
                type="button"
                onClick={() => setRequireApproval(!requireApproval)}
                className={`relative w-10 h-5 rounded-full transition-colors ${requireApproval ? "bg-zinc-900" : "bg-zinc-200"}`}
              >
                <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${requireApproval ? "left-5" : "left-0.5"}`} />
              </button>
            </div>
          )}


          {/* "Still coming?" reminders — editing a plan only; skipped for polls and
              paid tickets, where the server never asks. */}
          {isHosted && editMode && (
            <div className="py-1">
              <label htmlFor="reconfirm-mode" className="block text-xs font-medium text-zinc-700">Ask guests to reconfirm</label>
              <p className="text-xs text-zinc-400 mb-1.5">
                The 24-hour and 4-hour reminders ask guests who RSVP&apos;d earlier &ldquo;Still coming?&rdquo;. Not used for ticketed plans.
              </p>
              <select
                id="reconfirm-mode"
                value={reconfirmMode}
                onChange={(e) => setReconfirmMode(e.target.value as ReconfirmMode)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-800"
              >
                <option value="ask">Ask; release no-replies only if someone is on the waitlist</option>
                <option value="ask_and_release">Ask; always release guests who don&apos;t reply</option>
                <option value="off">Don&apos;t ask</option>
              </select>
            </div>
          )}

          {/* Guest list — editing a plan only. The calendar's own switch is in
              its settings; this is the one-plan exception either way (a
              surprise dinner on an open calendar, an open night on a closed
              one). Polls have votes, not guests. */}
          {editMode && !isPoll && (
            <div className="py-1">
              <label htmlFor="guest-list-visibility" className="block text-xs font-medium text-zinc-700">Guest list</label>
              <p className="text-xs text-zinc-400 mb-1.5">
                Whether people with a confirmed RSVP can see the first names and photos of the other guests.
              </p>
              <select
                id="guest-list-visibility"
                value={guestListVisibility}
                onChange={(e) => setGuestListVisibility(e.target.value as "calendar" | "show" | "hide")}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-800"
              >
                <option value="calendar">Use this calendar&apos;s setting</option>
                <option value="show">Guests can see who&apos;s going</option>
                <option value="hide">Keep the guest list hidden</option>
              </select>
            </div>
          )}

        </div>

        {/* Sticky footer — always in view so the Create action never scrolls
            off-screen (mobile keyboard covers the bottom of the drawer). */}
        <div className={helloPlanId || findingEvent ? "hidden" : "border-t border-zinc-100 px-6 py-3 flex items-center justify-end gap-2 bg-white shrink-0"}>
          <button
            type="button"
            onClick={requestDismiss}
            disabled={creating}
            className="px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest text-zinc-600 hover:bg-zinc-100 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleCreate}
            disabled={
              !title ||
              creating ||
              (isPoll
                ? (!editMode && validPollOptions().length < MIN_POLL_OPTIONS) || (!imageBase64 && !prefill?.imageUrl && !selectedImageUrl)
                : (!date && !hostIsOther)) ||
              (pollConvertMode && !selectedVenue) ||
              (recurring && !hostIsOther && (isHosted || mode === "idea") && seriesEndType === "until" && !seriesEndsAt)
            }
            className="bg-zinc-900 text-white px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest hover:bg-zinc-800 transition-colors disabled:opacity-50"
          >
            {creating
              ? (pollConvertMode ? "Converting..." : hostRequestMode ? "Approving..." : editMode ? "Saving..." : hostIsOther ? "Sending invite..." : recurring && (isHosted || mode === "idea") ? "Starting Series..." : "Creating...")
              : pollConvertMode
                ? (recurring ? "Convert & Start Series" : "Convert to Plan")
                : hostRequestMode
                  ? "Approve & Notify Requester"
                  : editMode
                    ? "Save Changes"
                    : isPoll
                      ? "Create Date Poll"
                      : isHosted
                        ? (hostIsOther ? "Send invite" : recurring ? "Start Recurring Plan" : "Create plan")
                        : (recurring ? "Start Recurring Suggestion" : "Create plan suggestion")}
          </button>
        </div>
      </div>
    </div>
  );
}

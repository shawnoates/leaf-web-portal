"use client";

import { admissionOf, admissionWords, type PlanExternal } from "@/lib/externalEvents";
import PlanTicketToggle from "@/components/PlanTicketToggle";
import { useEffect, useRef, useState } from "react";
import { PlanModalTopBar, useTitleScrolledPast } from "./PlanModalTopBar";
import Link from "next/link";
import Parse from "@/lib/parse-client";
import { confirmDialog } from "@/lib/confirm-dialog";
import { renderLinkedText } from "@/lib/linkify";
import { formatWallClockTime12h } from "@/lib/date-utils";
import {
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Copy,
  DollarSign,
  MessageCircle,
  Pencil,
  RefreshCw,
  Send,
  UserPlus,
  Users,
  Vote,
  X,
} from "lucide-react";
import PersonSearchInput, { matchesPersonSearch } from "@/components/PersonSearchInput";
import PlanAttendeeList, { isPendingStatus } from "./PlanAttendeeList";
import { CrossPromoEyebrow } from "./CrossPromoBadge";
import PlanIntroSection from "./PlanIntroSection";
import FittedImage from "./FittedImage";
import FriendInviteCard from "./FriendInviteCard";
import CopyHostLinkButton from "./CopyHostLinkButton";
import TextFriendsDrawer from "./dashboard/TextFriendsDrawer";
import AddGuestForm from "./dashboard/AddGuestForm";
import PlanPaymentsProgress, { type P2pRosterSummary } from "./dashboard/PlanPaymentsProgress";
import PlanDonationCard from "./PlanDonationCard";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2";

export type PlanDetailData = {
  objectId: string;
  title: string;
  description: string;
  image: string | null;
  date: string | null;
  /** Venue's IANA timezone (e.g. "America/New_York"). Used by the edit
   *  pre-fill so a cross-zone editor sees the plan's wall-clock, not their
   *  own. Falls back to viewer-local when null. */
  timezone: string | null;
  time: string | null;
  hostName: string;
  /** A second person named on the byline. Display only: `hostName` stays the host. */
  secondHost?: { id: string; name: string } | null;
  /** "Lamar and Shawn", from the server, when there is a second host. */
  hostByline?: string | null;
  /** The named host is a paid Leaf roster host on `assignedHost`, not the owner. */
  hostIsRoster?: boolean;
  /** The roster host cancelled and the seat is still empty. */
  awaitingHost?: boolean;
  rsvpCount: number;
  location: { name: string; address: string } | null;
  /** Full itinerary from the API (matches `getOrgCalendarPage.plans[i].locations`).
   * Present when the plan has multiple stops from an iOS multi-stop edit; the
   * dashboard's edit modal uses this to hydrate `additionalStops`. */
  locations?: {
    objectId?: string | null;
    name: string | null;
    address: string | null;
    isPrivate?: boolean;
    time?: string | null;
  }[];
  isPoll?: boolean;
  pollOptionCount?: number;
  pollClosesAt?: string | null;
  pollVoteCount?: number;
  hideVenueUntilRsvp?: boolean;
  requireApproval?: boolean;
  reconfirmMode?: "off" | "ask" | "ask_and_release";
  guestListVisibility?: "calendar" | "show" | "hide";
  /** Max attendees; null/undefined = no limit. Threaded into the edit
   *  pre-fill — updatePlanDetails treats a missing capacity as "clear it". */
  capacity?: number | null;
  /** Host's note to attendees. Same round-trip rule as `capacity`. */
  hostNote?: string | null;
  /** When set, this plan was materialized from a recurring PlanSeries. The
   *  modal exposes a "Cancel future occurrences" action that stops further
   *  materialization without touching already-created instances. */
  planSeriesId?: string | null;
  /** Pending note from a host who can't edit from the app (requestPlanChange). */
  changeRequest?: {
    note: string;
    requestedByName: string;
    requestedAt: string;
  } | null;
  /** Cross-promotion: hosted on another calendar, accepted onto this one.
   *  The modal goes read-only — edit/cancel/host belong to the other owner —
   *  and offers "Remove from this calendar" instead. */
  promotedFrom?: {
    promotionId: string;
    calendarId: string | null;
    name: string | null;
    shareId: string | null;
    photoUrl?: string | null;
    description?: string | null;
    followerCount?: number | null;
  } | null;
  /** Follows a Ticketmaster/SeatGeek/Eventbrite/Luma event: date and venue
   *  come from it, guests buy tickets there, and an hourly sync moves the
   *  plan (and tells guests) when the show moves. */
  external?: import("@/lib/externalEvents").PlanExternal | null;
};

type PollOptionDetail = { date: string; time: string | null; count: number };
type PollVoter = {
  name: string;
  phone: string | null;
  selectedDateTimes: { date: string; time: string | null }[];
};

type Rsvp = {
  notificationId: string;
  name: string;
  phone: string | null;
  sharePhoneWithHost: boolean;
  source: string;
  status: string;
  /** Requested row queued for a spot on a full plan, not awaiting approval. */
  waitlisted?: boolean;
  /** Tapped "I'm still coming" on a reminder. */
  reconfirmed?: boolean;
  hasTicket?: boolean;
  rsvpNote: string | null;
};

type Props = {
  plan: PlanDetailData;
  /** Calendar this plan belongs to — required to open the AI-assisted host purchase sheet. */
  calendarId: string;
  onClose: () => void;
  /** Called after any change that should refresh parent data (cancel, approve, decline, remove, pick-poll-winner). */
  onChanged: () => void;
  /** Open the create modal in duplicate mode. Receives current poll options when this is a poll plan. */
  onDuplicate: (plan: PlanDetailData, pollOptions?: { date: string; time: string }[]) => void;
  /** Open the create modal in edit mode. Receives current poll options + close date when this is a poll plan. */
  onEdit: (plan: PlanDetailData, pollOptions?: { date: string; time: string }[], pollClosesAt?: string) => void;
  /** Open the create modal in poll-convert mode, pre-filled with the poll's
   *  current data and the winning date. The owner reviews/edits and optionally
   *  toggles Repeats; submission calls convertPollToPlan. */
  onConvertPoll?: (plan: PlanDetailData, winningDate: string, winningTime: string | null) => void;
  /**
   * If false, Duplicate calls `onConnectApp` instead of `onDuplicate` (used by the dashboard
   * to gate duplication behind the iOS-app pairing flow). Defaults to true.
   */
  leafAppConnected?: boolean;
  onConnectApp?: () => void;
  /** Optional callback when a pending RSVP is approved/declined — lets the parent reconcile its
   *  pendingRsvpRequests list without a full refetch. */
  onPendingRsvpResolved?: (notificationId: string) => void;
  /** Cross-promotion: open the "Cross-promote" sheet for this plan.
   *  Hidden for polls and past plans. Absent = no share action. */
  onShare?: (plan: PlanDetailData) => void;
  /** Show "Text friends from your contacts". On the web it opens the texting
   *  tool in a drawer on top of this plan; in the app (LeafText/1) the row
   *  opens the native queue instead. */
  canTextFriends?: boolean;
};

export default function PlanDetailModal({
  plan,
  calendarId,
  onClose,
  onChanged,
  onDuplicate,
  onEdit,
  onConvertPoll,
  leafAppConnected = true,
  onConnectApp,
  onPendingRsvpResolved,
  onShare,
  canTextFriends = false,
}: Props) {
  const [textFriendsOpen, setTextFriendsOpen] = useState(false);
  // Bumped when the drawer closes so "n texted · n opened" re-reads.
  const [textedNonce, setTextedNonce] = useState(0);
  // An app build with the Text your friends queue says so in its user agent.
  const [nativeText] = useState(() => typeof navigator !== "undefined" && /LeafText\//.test(navigator.userAgent));
  // Flashes "Copied" on the Copy Link action after the direct /p/<id> URL is
  // written to the clipboard.
  const [linkCopied, setLinkCopied] = useState(false);
  // A cover URL that failed to load (stale hotlink) shows the placeholder.
  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null);

  const [pollDetail, setPollDetail] = useState<{
    options: PollOptionDetail[];
    totalVotes: number;
    isExpired: boolean;
    voters: PollVoter[];
    canSeeVoters: boolean;
  } | null>(null);
  const [pollDetailLoading, setPollDetailLoading] = useState(false);
  const [closingPoll, setClosingPoll] = useState(false);
  const [planRsvps, setPlanRsvps] = useState<Rsvp[]>([]);
  const [planRsvpsLoading, setPlanRsvpsLoading] = useState(false);
  const [planRsvpsError, setPlanRsvpsError] = useState<string | null>(null);
  const [planRsvpsRefreshTick, setPlanRsvpsRefreshTick] = useState(0);
  // "Add guest": the host enters someone who said yes in person (AddGuestForm).
  const [addingGuest, setAddingGuest] = useState(false);
  // The plan's event link (Partiful, Luma, Eventbrite, ...). A host can add
  // one to a live plan, change it or take it off (setPlanExternalEvent); the
  // new value shows here at once, without waiting for the parent to refetch.
  const [externalOverride, setExternalOverride] = useState<PlanExternal | null | undefined>(undefined);
  const external = externalOverride !== undefined ? externalOverride : plan.external ?? null;
  const [linkDraft, setLinkDraft] = useState("");
  const [linkEditing, setLinkEditing] = useState(false);
  const [linkSaving, setLinkSaving] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkNote, setLinkNote] = useState<string | null>(null);
  async function saveEventLink(url: string) {
    setLinkSaving(true);
    setLinkError(null);
    setLinkNote(null);
    try {
      const r = (await Parse.Cloud.run("setPlanExternalEvent", { eventGroupId: plan.objectId, url })) as {
        external: PlanExternal | null;
        dateDiffers: { eventDate: string; planDate: string } | null;
      };
      setExternalOverride(r.external ?? null);
      setSeating(r.external?.seating === "own" ? "own" : "together");
      setLinkDraft("");
      setLinkEditing(false);
      if (r.dateDiffers) {
        const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
        setLinkNote(`That page lists ${day(r.dateDiffers.eventDate)}; this plan is on ${day(r.dateDiffers.planDate)}. Check it's the right event.`);
      }
      onChanged();
    } catch (err: unknown) {
      setLinkError(err instanceof Error ? err.message : "That didn't save.");
    } finally {
      setLinkSaving(false);
    }
  }

  // Not on polls (no date yet) or another calendar's plan shared here.
  const canEditEventLink = !plan.isPoll && !plan.promotedFrom;
  const eventLinkForm = (
    <form
      className="space-y-1.5 pt-1"
      onSubmit={(e) => { e.preventDefault(); if (linkDraft.trim()) void saveEventLink(linkDraft.trim()); }}
    >
      <div className="flex gap-2">
        <input
          type="url"
          inputMode="url"
          value={linkDraft}
          onChange={(e) => setLinkDraft(e.target.value)}
          placeholder="Paste a Partiful, Luma, Eventbrite or ticket link"
          aria-label="Event link"
          className="min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={linkSaving || !linkDraft.trim()}
          className="shrink-0 rounded-lg bg-zinc-900 px-3 py-2 text-sm font-semibold text-white disabled:bg-zinc-300"
        >
          {linkSaving ? "Checking\u2026" : external ? "Save" : "Add"}
        </button>
        {external && (
          <button type="button" onClick={() => { setLinkEditing(false); setLinkDraft(""); setLinkError(null); }} className="shrink-0 px-1 text-sm text-zinc-500 hover:text-zinc-900">
            Cancel
          </button>
        )}
      </div>
      <p className={`text-xs ${linkError ? "text-red-600" : "text-zinc-500"}`}>
        {linkError ?? "Guests on your public calendar get a button to the event page."}
      </p>
    </form>
  );

  // How often the plan's "Get tickets" link was opened (trackTicketClick),
  // for a plan made from a ticketed event. Host-only on the server.
  const [ticketClicks, setTicketClicks] = useState<{ clicks: number; people: number } | null>(null);
  useEffect(() => {
    if (!external) return;
    let cancelled = false;
    Parse.Cloud.run("getPlanTickets", { eventGroupId: plan.objectId })
      .then((r: { clicks?: number; clickPeople?: number }) => {
        if (!cancelled && typeof r?.clicks === "number") setTicketClicks({ clicks: r.clicks, people: r.clickPeople ?? 0 });
      })
      .catch(() => { /* not the host, or no clicks yet */ });
    return () => { cancelled = true; };
  }, [plan.objectId, external]);

  // Where the group sits, so guests buying their own can buy near it.
  const [ticketSection, setTicketSection] = useState(external?.section ?? "");
  const [sectionSaved, setSectionSaved] = useState<string | null>(external?.section ?? null);
  const [sectionError, setSectionError] = useState<string | null>(null);
  async function saveTicketSection() {
    setSectionError(null);
    try {
      const r = (await Parse.Cloud.run("setTicketSeating", { eventGroupId: plan.objectId, section: ticketSection.trim() })) as { section: string | null };
      setSectionSaved(r.section ?? null);
    } catch (err: unknown) {
      setSectionError(err instanceof Error ? err.message : "That didn't save.");
    }
  }

  // Sit together (one buyer, everyone pays them back) is on for every
  // ticketed plan; the host can switch a plan to each buying their own.
  const [seating, setSeating] = useState<"together" | "own">(external?.seating === "own" ? "own" : "together");
  const [seatingSaving, setSeatingSaving] = useState(false);
  async function saveSeating(next: "together" | "own") {
    if (next === seating) return;
    setSeatingSaving(true);
    setSectionError(null);
    try {
      const r = (await Parse.Cloud.run("setTicketSeating", { eventGroupId: plan.objectId, seating: next })) as { seating: "together" | "own" | null };
      setSeating(r.seating === "own" ? "own" : "together");
    } catch (err: unknown) {
      setSectionError(err instanceof Error ? err.message : "That didn't save.");
    } finally {
      setSeatingSaving(false);
    }
  }

  // Change-host picker (owner/co-host reassigns this plan's host to a
  // follower/member, or themselves). Candidates load on open; the override
  // reflects the new host name immediately without waiting for a parent refetch.
  const [showChangeHost, setShowChangeHost] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelNote, setCancelNote] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [hostCandidates, setHostCandidates] = useState<
    { id: string; name: string; isCurrentHost: boolean; isSelf: boolean; suffix?: string; hasPhone?: boolean }[] | null
  >(null);
  // For a series occurrence, default to handing over the whole series: the
  // new host then confirms each month from a texted link. Off = this
  // occurrence only (next month reverts to the series host).
  const [applyToSeries, setApplyToSeries] = useState(true);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [changingHostId, setChangingHostId] = useState<string | null>(null);
  const [changeHostError, setChangeHostError] = useState<string | null>(null);
  const [hostNameOverride, setHostNameOverride] = useState<string | null>(null);

  // Second host: a second name on the byline ("Hosted by Lamar and Shawn").
  // `undefined` = untouched this session, so the plan's own value shows.
  const [secondHostOverride, setSecondHostOverride] = useState<{ id: string; name: string } | null | undefined>(undefined);
  const [bylineOverride, setBylineOverride] = useState<string | null>(null);
  const [showSecondHost, setShowSecondHost] = useState(false);
  const [secondCandidates, setSecondCandidates] = useState<
    { id: string; name: string; isCurrentHost: boolean; isSelf: boolean }[] | null
  >(null);
  const [secondBusyId, setSecondBusyId] = useState<string | null>(null);
  // What's typed into the open picker's search box; cleared when one opens.
  const [hostSearch, setHostSearch] = useState("");
  const [secondHostError, setSecondHostError] = useState<string | null>(null);
  const secondHost = secondHostOverride === undefined ? plan.secondHost ?? null : secondHostOverride;
  const hostNameNow = hostNameOverride || plan.hostName;
  // The server's joined names until something changes here; after that the
  // answer to the change, or the same join done locally after a host change.
  const hostByline = !secondHost
    ? hostNameNow
    : bylineOverride
      || (secondHostOverride === undefined && !hostNameOverride && plan.hostByline)
      || `${hostNameNow.trim().split(/\s+/)[0]} and ${secondHost.name}`;

  // AI-assisted host purchase sheet, opened from the Change host popup —
  // attaches (and pays for, unless Concierge-tier) an AI-assisted host that
  // replaces whoever is currently hosting this plan, live RSVPs included.
  // Attaching a persona mid-session flips this on without a parent refetch.

  // Cross-promoted onto this calendar: someone else's plan. No edit, cancel,
  // host change or re-promotion from here — only removal from this calendar.
  // The guest list stays with the host calendar too: getPlanRsvps authorizes
  // against the plan's own calendar and would 403 here, so we never ask.
  const isPromoted = Boolean(plan.promotedFrom);

  // Load attendees for non-poll plans. Re-fires when the parent triggers a
  // refresh (planRsvpsRefreshTick) so RSVPs that land after the modal
  // opened get picked up. Errors used to be swallowed silently, which
  // masked auth failures and any server-side inconsistency; we now log
  // them and surface a short message so the "Attendees (1)" state has an
  // explanation when it doesn't match reality.
  useEffect(() => {
    if (plan.isPoll || isPromoted) {
      setPlanRsvps([]);
      return;
    }
    setPlanRsvpsLoading(true);
    setPlanRsvpsError(null);
    // Log the plan id we're querying so the user can grep it out of the
    // devtools console when app RSVPs aren't showing up — quicker than
    // rooting around the URL for the EventGroup objectId.
    console.info("[PlanDetailModal] getPlanRsvps →", plan.objectId);
    Parse.Cloud.run("getPlanRsvps", { eventGroupId: plan.objectId })
      .then((result: Rsvp[]) => {
        console.info(
          "[PlanDetailModal] getPlanRsvps result",
          plan.objectId,
          result
        );
        setPlanRsvps(result || []);
      })
      .catch((err: unknown) => {
        console.error("[PlanDetailModal] getPlanRsvps failed:", err);
        setPlanRsvps([]);
        setPlanRsvpsError(
          err instanceof Error ? err.message : "Failed to load attendees."
        );
      })
      .finally(() => setPlanRsvpsLoading(false));
  }, [plan.objectId, plan.isPoll, isPromoted, planRsvpsRefreshTick]);

  // Peer-to-peer payments: once the plan collects money, a progress card
  // stands in for "Collect money". `undefined` while loading, so the button
  // doesn't flash before the card; `null` when not collecting (or on error).
  const [p2pRoster, setP2pRoster] = useState<P2pRosterSummary | null | undefined>(undefined);
  useEffect(() => {
    if (plan.isPoll || isPromoted) {
      setP2pRoster(null);
      return;
    }
    let cancelled = false;
    setP2pRoster(undefined);
    Parse.Cloud.run("getP2pRoster", { eventGroupId: plan.objectId })
      .then((r: P2pRosterSummary) => { if (!cancelled) setP2pRoster(r?.p2pPayment ? r : null); })
      .catch(() => { if (!cancelled) setP2pRoster(null); });
    return () => { cancelled = true; };
  }, [plan.objectId, plan.isPoll, isPromoted, planRsvpsRefreshTick]);

  // Load poll detail for poll plans.
  useEffect(() => {
    if (!plan.isPoll) {
      setPollDetail(null);
      return;
    }
    setPollDetailLoading(true);
    Parse.Cloud.run("getCalendarDatePollForGuest", { eventGroupId: plan.objectId })
      .then((result: {
        poll: { options: PollOptionDetail[]; totalVotes: number; isExpired: boolean };
        voters?: PollVoter[];
        canSeeVoters?: boolean;
      }) => {
        setPollDetail({
          options: result.poll.options || [],
          totalVotes: result.poll.totalVotes || 0,
          isExpired: result.poll.isExpired || false,
          voters: result.voters || [],
          canSeeVoters: !!result.canSeeVoters,
        });
      })
      .catch(() => setPollDetail(null))
      .finally(() => setPollDetailLoading(false));
  }, [plan.objectId, plan.isPoll]);

  // Copy the plan's public direct link (/p/<eventGroupId>) — same canonical
  // share URL the card and SMS flows use — so the owner can hand someone a
  // single event without sending them to the whole calendar page.
  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const titleScrolledPast = useTitleScrolledPast(detailScrollRef, titleRef, plan.objectId);

  const copyPlanLink = async () => {
    try {
      // Cross-promoted: the link keeps recipients on this calendar (?via=),
      // not the host calendar's page and its follow prompts.
      const via = plan.promotedFrom ? `?via=${calendarId}` : "";
      await navigator.clipboard.writeText(`${window.location.origin}/p/${plan.objectId}${via}`);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      // Clipboard blocked (permissions / insecure context) — silently no-op.
    }
  };

  const handleDuplicate = () => {
    if (!leafAppConnected && onConnectApp) {
      onConnectApp();
      return;
    }
    const pollOptions = plan.isPoll
      ? pollDetail?.options.map((o) => ({ date: o.date, time: o.time || "" }))
      : undefined;
    onDuplicate(plan, pollOptions);
  };

  // Local copy so Dismiss hides the banner immediately; the parent refetch
  // (onChanged) reconciles the row in Needs You.
  const [changeRequest, setChangeRequest] = useState(plan.changeRequest ?? null);
  const [dismissingChangeRequest, setDismissingChangeRequest] = useState(false);
  const dismissChangeRequest = async () => {
    setDismissingChangeRequest(true);
    try {
      await Parse.Cloud.run("resolvePlanChangeRequest", { eventGroupId: plan.objectId });
      setChangeRequest(null);
      onChanged();
    } catch (err) {
      console.error("resolvePlanChangeRequest failed", err);
    } finally {
      setDismissingChangeRequest(false);
    }
  };

  const handleEdit = () => {
    if (plan.isPoll) {
      const closesAtYmd = plan.pollClosesAt
        ? new Date(plan.pollClosesAt).toISOString().slice(0, 10)
        : undefined;
      const pollOptions = pollDetail?.options.map((o) => ({ date: o.date, time: o.time || "" }));
      onEdit(plan, pollOptions, closesAtYmd);
      return;
    }
    onEdit(plan);
  };

  const openChangeHost = async () => {
    setHostSearch("");
    setShowChangeHost(true);
    setChangeHostError(null);
    if (hostCandidates) return; // already loaded
    setLoadingCandidates(true);
    try {
      if (plan.planSeriesId) {
        // Series: followers AND past RSVPers of the calendar — the person who
        // wants to run a monthly club is often a regular who never followed.
        const res = (await Parse.Cloud.run("getSeriesHostCandidates", { calendarId })) as {
          candidates?: { id: string; name: string; hasPhone: boolean; follower: boolean; attendee: boolean; rsvps: number; attended: boolean }[];
        };
        setHostCandidates(
          (res?.candidates || []).map((c) => ({
            id: c.id,
            name: c.name,
            isCurrentHost: c.name === (hostNameOverride || plan.hostName),
            isSelf: false,
            hasPhone: c.hasPhone,
            suffix: [
              c.attendee ? (c.attended ? "attended" : `${c.rsvps} RSVP${c.rsvps === 1 ? "" : "s"}`) : c.follower ? "follower" : null,
              c.hasPhone ? null : "no phone",
            ].filter(Boolean).join(" · "),
          })),
        );
      } else {
        const res = await Parse.Cloud.run("getPlanHostCandidates", { eventGroupId: plan.objectId });
        setHostCandidates(res?.candidates || []);
      }
    } catch (err) {
      setChangeHostError(err instanceof Error ? err.message : "Couldn't load people to assign");
      setHostCandidates([]);
    } finally {
      setLoadingCandidates(false);
    }
  };

  const handleChangeHost = async (candidate: { id: string; name: string }) => {
    setChangingHostId(candidate.id);
    setChangeHostError(null);
    try {
      // Whole-series handover reassigns every future occurrence (this one
      // included) and texts the new host their invite link.
      const res = plan.planSeriesId && applyToSeries
        ? await Parse.Cloud.run("changeSeriesHost", { seriesId: plan.planSeriesId, hostUserId: candidate.id })
        : await Parse.Cloud.run("changePlanHost", { eventGroupId: plan.objectId, newHostUserId: candidate.id });
      setHostNameOverride(res?.hostName || candidate.name);
      // The second host taking over leaves the second seat empty (the server
      // clears it too); either way the joined names are recomputed.
      setBylineOverride(null);
      if (secondHost?.id === candidate.id) setSecondHostOverride(null);
      setSecondCandidates(null); // its "current host" flags are stale now
      // Reflect the new current-host flag in the loaded candidate list.
      setHostCandidates((prev) =>
        prev ? prev.map((c) => ({ ...c, isCurrentHost: c.id === candidate.id })) : prev
      );
      setShowChangeHost(false);
      onChanged();
    } catch (err) {
      setChangeHostError(err instanceof Error ? err.message : "Couldn't change the host");
    } finally {
      setChangingHostId(null);
    }
  };

  const openSecondHost = async () => {
    setHostSearch("");
    setShowSecondHost(true);
    setShowChangeHost(false);
    setSecondHostError(null);
    if (secondCandidates) return; // already loaded
    try {
      const res = await Parse.Cloud.run("getPlanHostCandidates", { eventGroupId: plan.objectId });
      setSecondCandidates(res?.candidates || []);
    } catch (err) {
      setSecondHostError(err instanceof Error ? err.message : "Couldn't load people to add");
      setSecondCandidates([]);
    }
  };

  // Add (a user id) or remove (null) the second host.
  const handleSetSecondHost = async (userId: string | null) => {
    setSecondBusyId(userId || "remove");
    setSecondHostError(null);
    try {
      const res = (await Parse.Cloud.run("setPlanSecondHost", { eventGroupId: plan.objectId, userId })) as {
        secondHost?: { id: string; name: string } | null;
        hostByline?: string | null;
      };
      setSecondHostOverride(res?.secondHost ?? null);
      setBylineOverride(res?.hostByline ?? null);
      setShowSecondHost(false);
      onChanged();
    } catch (err) {
      setSecondHostError(err instanceof Error ? err.message : "Couldn't update the second host");
      // A failed remove has no open picker to show the error in.
      if (!userId) setShowSecondHost(true);
    } finally {
      setSecondBusyId(null);
    }
  };

  // Plans open a confirm sheet with an optional note to the host; polls keep
  // the plain confirm (no host to tell).
  const handleCancel = async () => {
    if (!plan.isPoll) {
      setCancelNote("");
      setCancelOpen(true);
      return;
    }
    if (!confirm("Cancel this poll? Voters won't be notified. This cannot be undone.")) return;
    try {
      await Parse.Cloud.run("removePlanFromCalendar", { eventGroupId: plan.objectId });
      onClose();
      onChanged();
    } catch (err) {
      console.error("Failed to cancel:", err);
      alert("Failed to cancel poll.");
    }
  };

  const confirmCancelPlan = async () => {
    setCancelling(true);
    try {
      await Parse.Cloud.run("removePlanFromCalendar", {
        eventGroupId: plan.objectId,
        reason: cancelNote.trim() || undefined,
      });
      setCancelOpen(false);
      onClose();
      onChanged();
    } catch (err) {
      console.error("Failed to cancel:", err);
      alert("Failed to cancel plan.");
    } finally {
      setCancelling(false);
    }
  };

  const handleCancelSeries = async () => {
    if (!plan.planSeriesId) return;
    if (!confirm("End this recurring series? Already-created occurrences stay; no new ones will be scheduled. This cannot be undone.")) return;
    try {
      await Parse.Cloud.run("cancelPlanSeries", { planSeriesId: plan.planSeriesId });
      onClose();
      onChanged();
    } catch (err) {
      console.error("Failed to cancel series:", err);
      alert(err instanceof Error ? err.message : "Failed to end series.");
    }
  };

  const handlePickPollWinner = async (opt: PollOptionDetail, dateLabel: string, timeLabel: string | null) => {
    // Newer flow: open the create modal pre-filled with the poll's data + the
    // winning date so the owner can edit copy/venue/image and optionally toggle
    // Repeats. Falls back to the legacy inline conversion if the parent didn't
    // wire onConvertPoll (e.g. /plans page hasn't been updated yet).
    if (onConvertPoll) {
      onConvertPoll(plan, opt.date, opt.time);
      return;
    }
    if (!confirm(`Pick ${dateLabel}${timeLabel ? ` at ${timeLabel}` : ""}? All followers will be SMS'd to RSVP.`)) return;
    setClosingPoll(true);
    try {
      await Parse.Cloud.run("closeAndConvertPoll", {
        eventGroupId: plan.objectId,
        winningDate: opt.date,
        winningTime: opt.time || undefined,
      });
      onClose();
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to close poll.");
    } finally {
      setClosingPoll(false);
    }
  };

  const goingCount = planRsvps.filter((r) => r.status === "Accepted").length;
  const pendingCount = planRsvps.filter((r) => isPendingStatus(r.status) && !r.waitlisted).length;
  const waitlistCount = planRsvps.filter((r) => isPendingStatus(r.status) && r.waitlisted).length;
  // iOS Safari treats `+` in `sms:` URLs as a space and is inconsistent
  // with comma-separated multi-recipient links. The `&addresses=` query
  // form is the documented way to populate multiple recipients on iOS;
  // Android handles either format fine.
  const sharingPhones = planRsvps
    .filter((r) => r.status === "Accepted" && r.sharePhoneWithHost && r.phone)
    .map((r) => r.phone as string);
  const messageAllHref = `sms:&addresses=${sharingPhones.map((p) => encodeURIComponent(p)).join(",")}`;

  const approveRsvp = async (r: { notificationId: string }) => {
    try {
      // grantOverCapacity: the host has just confirmed a dialog that spells
      // out the new headcount, so a full plan gets one more seat instead of
      // the old 409 "raise the capacity first" dead-end. The server seats the
      // guest before it raises the cap, so no one else can slip into the gap.
      await Parse.Cloud.run("approveRsvpRequest", {
        notificationId: r.notificationId,
        grantOverCapacity: true,
      });
      setPlanRsvps((prev) => prev.map((rsvp) => rsvp.notificationId === r.notificationId ? { ...rsvp, status: "Accepted", waitlisted: false } : rsvp));
      onPendingRsvpResolved?.(r.notificationId);
    } catch (err) {
      console.error("Failed to approve:", err);
      alert(err instanceof Error ? err.message : "Couldn't approve this request.");
    }
  };
  const declineRsvp = async (r: { notificationId: string }) => {
    try {
      await Parse.Cloud.run("declineRsvpRequest", { notificationId: r.notificationId });
      setPlanRsvps((prev) => prev.filter((rsvp) => rsvp.notificationId !== r.notificationId));
      onPendingRsvpResolved?.(r.notificationId);
    } catch (err) {
      console.error("Failed to decline:", err);
    }
  };
  const removeRsvp = async (r: { notificationId: string }) => {
    const snapshot = planRsvps;
    setPlanRsvps((prev) => prev.filter((rsvp) => rsvp.notificationId !== r.notificationId));
    try {
      await Parse.Cloud.run("removeAttendeeFromPlan", { notificationId: r.notificationId });
    } catch (err) {
      console.error("Failed to remove attendee:", err);
      setPlanRsvps(snapshot);
      alert("Failed to remove attendee.");
    }
  };

  const [removingPromotion, setRemovingPromotion] = useState(false);
  const handleRemovePromotion = async () => {
    if (!plan.promotedFrom) return;
    if (!confirm(`Remove "${plan.title}" from this calendar? ${plan.promotedFrom.name || "The host calendar"} keeps the plan and its RSVPs.`)) return;
    setRemovingPromotion(true);
    try {
      await Parse.Cloud.run("withdrawPlanPromotion", { promotionId: plan.promotedFrom.promotionId });
      onChanged();
      onClose();
    } catch (err) {
      console.error("Failed to remove cross-promoted plan:", err);
      alert("Couldn't remove it. Please try again.");
    } finally {
      setRemovingPromotion(false);
    }
  };

  const canShare = !!onShare && !plan.isPoll && !isPromoted && (!plan.date || new Date(plan.date).getTime() > Date.now());
  // "Text people yourself": personal invites from the host's own phone.
  const canInvite = !plan.isPoll && !isPromoted && (!plan.date || new Date(plan.date).getTime() > Date.now());
  const primaryActionCount = (plan.isPoll ? 0 : 1) + (canShare ? 1 : 0);

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-4 bg-zinc-900/60 backdrop-blur-sm">
      <div className="bg-white w-full max-w-5xl max-h-[90vh] md:h-[85vh] md:max-h-[85vh] overflow-hidden flex flex-col md:flex-row shadow-2xl rounded-t-3xl md:rounded-none relative">
        <div className="hidden md:block w-1/2 h-full bg-zinc-100">
          {plan.image && failedImageSrc !== plan.image ? (
            <FittedImage src={plan.image} onError={() => setFailedImageSrc(plan.image)} />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Calendar className="w-20 h-20 text-zinc-300" />
            </div>
          )}
        </div>

        <div className="relative flex-1 min-h-0 min-w-0 flex flex-col">
        <PlanModalTopBar
          title={plan.title}
          showTitle={titleScrolledPast}
          onClose={onClose}
          onCopyLink={copyPlanLink}
          linkCopied={linkCopied}
        />
        <div ref={detailScrollRef} className="flex-1 min-h-0 overflow-y-auto p-8 md:p-16 space-y-12">
          {changeRequest && (
            <div className="border border-amber-200 bg-amber-50 rounded-xl p-4 space-y-3">
              <div className="flex items-start gap-3">
                <MessageCircle className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-amber-800">
                    Change requested by {changeRequest.requestedByName}
                    <span className="font-normal normal-case tracking-normal text-amber-700">
                      {" · "}
                      {new Date(changeRequest.requestedAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </p>
                  <p className="text-sm text-zinc-900 mt-1 whitespace-pre-wrap">{changeRequest.note}</p>
                </div>
              </div>
              <div className="flex gap-2 pl-7">
                <button
                  onClick={handleEdit}
                  className="px-3.5 py-1.5 min-h-[30px] bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors"
                >
                  Edit plan
                </button>
                <button
                  onClick={dismissChangeRequest}
                  disabled={dismissingChangeRequest}
                  className="px-3.5 py-1.5 min-h-[30px] text-zinc-600 rounded-full text-xs font-medium hover:text-zinc-900 transition-colors disabled:opacity-50"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          <div className="space-y-4">
            {plan.promotedFrom && (
              <div className="flex">
                <CrossPromoEyebrow source={plan.promotedFrom} />
              </div>
            )}
            <h2 ref={titleRef} className="text-4xl md:text-5xl font-light tracking-tighter mr-16 md:mr-0">
              {plan.title}
            </h2>
            <div className="flex items-center gap-3 flex-wrap">
              <p className="text-sm font-bold uppercase tracking-widest text-zinc-900">
                {plan.awaitingHost && !hostNameOverride ? (
                  <>
                    Needs a host
                    <span className="ml-2 normal-case tracking-normal font-medium text-xs text-rose-700 bg-rose-50 rounded-full px-2 py-0.5">
                      Host cancelled
                    </span>
                  </>
                ) : (
                  <>Hosted by {hostByline}</>
                )}
                {plan.hostIsRoster && !hostNameOverride && (
                  <span className="ml-2 normal-case tracking-normal font-medium text-xs text-emerald-700 bg-emerald-50 rounded-full px-2 py-0.5">
                    Leaf host
                  </span>
                )}
              </p>
              {/* A roster host is placed and replaced from the Leaf side (the
                  needs-host queue), not by picking a follower here. */}
              {!plan.isPoll && !plan.hostIsRoster && !isPromoted && (
                <button
                  onClick={() => { setShowSecondHost(false); openChangeHost(); }}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-900 underline underline-offset-2 transition-colors"
                >
                  Change host
                </button>
              )}
              {/* A second name on the byline. Needs a host to stand next to. */}
              {!plan.isPoll && !plan.hostIsRoster && !isPromoted && !(plan.awaitingHost && !hostNameOverride) && (
                secondHost ? (
                  <button
                    onClick={() => handleSetSecondHost(null)}
                    disabled={!!secondBusyId}
                    className="text-xs font-medium text-zinc-500 hover:text-zinc-900 underline underline-offset-2 transition-colors disabled:opacity-50"
                  >
                    {secondBusyId === "remove" ? "Removing…" : `Remove ${secondHost.name}`}
                  </button>
                ) : (
                  <button
                    onClick={openSecondHost}
                    className="text-xs font-medium text-zinc-500 hover:text-zinc-900 underline underline-offset-2 transition-colors"
                  >
                    Add second host
                  </button>
                )
              )}
            </div>


            {/* The host's 30-second hello. The recorder when the viewer IS
                the host; the take plus a "remove" when someone else hosts
                it on this calendar. Roster-hosted plans record from the
                offer page, and the server says so — the section stays
                empty for them. */}
            {!plan.isPoll && !plan.hostIsRoster && !isPromoted && (
              <PlanIntroSection
                eventGroupId={plan.objectId}
                hostName={hostNameOverride || plan.hostName}
                planStarted={Boolean(plan.date && new Date(plan.date).getTime() <= Date.now())}
                compact
              />
            )}

            {/* Change-host picker — owner/co-host reassigns hosting to a
                follower/member (or themselves). Inline so it stays in the
                detail context. */}
            {showChangeHost && (
              <div className="border border-zinc-200 rounded-xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100">
                  <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">
                    Assign hosting to
                  </p>
                  <button
                    onClick={() => setShowChangeHost(false)}
                    className="p-1 rounded-full hover:bg-zinc-100 transition-colors"
                  >
                    <X className="w-4 h-4 text-zinc-400" />
                  </button>
                </div>
                {changeHostError && (
                  <p className="text-xs text-red-500 px-4 pt-3">{changeHostError}</p>
                )}
                {/* Someone who doesn't follow the calendar yet: send them a
                    link and they take the plan over themselves. It hands
                    over this one plan, so it hides while Whole series is on. */}
                {!(plan.planSeriesId && applyToSeries) && (
                  <div className="px-4 py-3 border-b border-zinc-100">
                    <p className="text-xs text-zinc-500 mb-1.5">Not on the list? Send them a link to host it.</p>
                    <CopyHostLinkButton
                      eventGroupId={plan.objectId}
                      className="px-3 py-1.5 rounded-full border border-zinc-200 text-xs font-medium text-zinc-700 hover:border-zinc-400 transition-colors"
                    />
                  </div>
                )}
                {plan.planSeriesId && (
                  <label className="flex items-start gap-2.5 px-4 py-3 border-b border-zinc-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyToSeries}
                      onChange={(e) => setApplyToSeries(e.target.checked)}
                      className="mt-0.5 accent-zinc-900"
                    />
                    <span className="text-xs text-zinc-700 leading-snug">
                      <span className="font-medium text-zinc-900">Whole series.</span>{" "}
                      They get a text to accept, then confirm each month&apos;s date from a link.
                      Unchecked, only this occurrence changes and next month reverts to you.
                    </span>
                  </label>
                )}
                {hostCandidates && hostCandidates.length > 0 && (
                  <PersonSearchInput value={hostSearch} onChange={setHostSearch} className="mx-3 mt-3" />
                )}
                <div className="max-h-64 overflow-y-auto p-1">
                  {loadingCandidates ? (
                    <div className="flex items-center justify-center py-6">
                      <div className="w-5 h-5 border-2 border-zinc-300 border-t-zinc-900 rounded-full animate-spin" />
                    </div>
                  ) : hostCandidates && hostCandidates.length > 0 && !hostCandidates.some((c) => matchesPersonSearch(c.name, hostSearch)) ? (
                    <p className="text-sm text-zinc-400 text-center py-6 px-4">No one matches &ldquo;{hostSearch.trim()}&rdquo;.</p>
                  ) : hostCandidates && hostCandidates.length > 0 ? (
                    hostCandidates.filter((c) => matchesPersonSearch(c.name, hostSearch)).map((c) => (
                      <button
                        key={c.id}
                        onClick={() => { if (!c.isCurrentHost) handleChangeHost(c); }}
                        disabled={!!changingHostId || c.isCurrentHost || Boolean(plan.planSeriesId && applyToSeries && c.hasPhone === false)}
                        title={c.hasPhone === false ? "No phone on file — can't be texted" : undefined}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg hover:bg-zinc-50 transition-colors text-left disabled:cursor-default disabled:hover:bg-transparent"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-full bg-zinc-100 flex items-center justify-center shrink-0">
                            <Users className="w-3.5 h-3.5 text-zinc-400" />
                          </span>
                          <span className="text-sm font-medium text-zinc-900 truncate">
                            {c.name}{c.isSelf ? " (you)" : ""}
                            {c.suffix ? <span className="font-normal text-zinc-400"> · {c.suffix}</span> : null}
                          </span>
                        </span>
                        {c.isCurrentHost ? (
                          <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 shrink-0">
                            Current host
                          </span>
                        ) : changingHostId === c.id ? (
                          <span className="w-4 h-4 border-2 border-zinc-300 border-t-zinc-900 rounded-full animate-spin shrink-0" />
                        ) : null}
                      </button>
                    ))
                  ) : (
                    <p className="text-sm text-zinc-400 text-center py-6 px-4">
                      {plan.planSeriesId ? "Nobody has followed or RSVP'd yet." : "No followers or members to assign yet."}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Second-host picker — the Change host list minus the host. */}
            {showSecondHost && (
              <div className="border border-zinc-200 rounded-xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100">
                  <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">
                    Add a second host
                  </p>
                  <button
                    onClick={() => setShowSecondHost(false)}
                    aria-label="Close"
                    className="p-1 rounded-full hover:bg-zinc-100 transition-colors"
                  >
                    <X className="w-4 h-4 text-zinc-400" />
                  </button>
                </div>
                <p className="text-xs text-zinc-500 px-4 pt-3">
                  Their name joins the byline. {hostNameNow.trim().split(/\s+/)[0]} stays the host: the hello, the checklist and any payments stay with them.
                </p>
                {secondHostError && (
                  <p className="text-xs text-red-500 px-4 pt-3">{secondHostError}</p>
                )}
                {secondCandidates && secondCandidates.some((c) => !c.isCurrentHost) && (
                  <PersonSearchInput value={hostSearch} onChange={setHostSearch} className="mx-3 mt-3" />
                )}
                <div className="max-h-64 overflow-y-auto p-1 mt-2">
                  {!secondCandidates ? (
                    <div className="flex items-center justify-center py-6">
                      <div className="w-5 h-5 border-2 border-zinc-300 border-t-zinc-900 rounded-full animate-spin" />
                    </div>
                  ) : secondCandidates.some((c) => !c.isCurrentHost) && !secondCandidates.some((c) => !c.isCurrentHost && matchesPersonSearch(c.name, hostSearch)) ? (
                    <p className="text-sm text-zinc-400 text-center py-6 px-4">No one matches &ldquo;{hostSearch.trim()}&rdquo;.</p>
                  ) : secondCandidates.filter((c) => !c.isCurrentHost).length > 0 ? (
                    secondCandidates.filter((c) => !c.isCurrentHost && matchesPersonSearch(c.name, hostSearch)).map((c) => (
                      <button
                        key={c.id}
                        onClick={() => handleSetSecondHost(c.id)}
                        disabled={!!secondBusyId}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg hover:bg-zinc-50 transition-colors text-left disabled:cursor-default disabled:hover:bg-transparent"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-full bg-zinc-100 flex items-center justify-center shrink-0">
                            <Users className="w-3.5 h-3.5 text-zinc-400" />
                          </span>
                          <span className="text-sm font-medium text-zinc-900 truncate">
                            {c.name}{c.isSelf ? " (you)" : ""}
                          </span>
                        </span>
                        {secondBusyId === c.id ? (
                          <span className="w-4 h-4 border-2 border-zinc-300 border-t-zinc-900 rounded-full animate-spin shrink-0" />
                        ) : null}
                      </button>
                    ))
                  ) : (
                    <p className="text-sm text-zinc-400 text-center py-6 px-4">
                      No followers or members to add yet.
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="flex gap-6 text-sm text-zinc-500 font-light border-y border-zinc-100 py-6">
              {plan.isPoll ? (
                <>
                  <span className="flex items-center gap-2">
                    <Vote className="w-4 h-4" />
                    {plan.pollOptionCount || 0}{" "}
                    {plan.pollOptionCount === 1 ? "option" : "options"}
                    {plan.pollClosesAt && (() => {
                      const ms = new Date(plan.pollClosesAt).getTime() - Date.now();
                      if (ms <= 0) return <> &middot; closed</>;
                      const days = Math.ceil(ms / (24 * 60 * 60 * 1000));
                      return <> &middot; {days}d left</>;
                    })()}
                  </span>
                  <span className="flex items-center gap-2">
                    <Users className="w-4 h-4" />{" "}
                    {pollDetail?.totalVotes ?? plan.pollVoteCount ?? 0}{" "}
                    {(pollDetail?.totalVotes ?? plan.pollVoteCount ?? 0) === 1 ? "vote" : "votes"}
                  </span>
                </>
              ) : (
                <>
                  {plan.date && (
                    <span className="flex items-center gap-2">
                      <Clock className="w-4 h-4" />
                      {new Date(plan.date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
                      {plan.time && ` at ${formatWallClockTime12h(plan.time)}`}
                    </span>
                  )}
                  <span className="flex items-center gap-2">
                    <Users className="w-4 h-4" />{" "}
                    {isPromoted || planRsvpsLoading ? plan.rsvpCount : goingCount} going
                  </span>
                </>
              )}
            </div>
          </div>

          {(plan.description || plan.location || external) && (
            <div className="-mt-6 space-y-6">
              {plan.description && (
                <p className="text-xl font-light leading-relaxed text-zinc-600 whitespace-pre-wrap">
                  {renderLinkedText(plan.description)}
                </p>
              )}
              {plan.location && (
                <div className="space-y-2">
                  <h4 className="text-xs tracking-wider uppercase font-bold text-zinc-400">
                    Location
                  </h4>
                  <p className="text-sm text-zinc-700">{plan.location.name}</p>
                  <p className="text-sm text-zinc-500">{plan.location.address}</p>
                </div>
              )}
            {/* Tickets: right under where the plan is, as on the canvas. */}
            {external && (
              <div className="border border-zinc-200 rounded-xl p-4 space-y-1.5">
                <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">
                  {admissionWords(external).eyebrow}
                </p>
                {(external.status === "cancelled" || external.status === "postponed") ? (
                  <p className="text-sm text-amber-700">
                    {external.sourceLabel} lists this event as {external.status}. Let your guests know, or cancel the plan.
                  </p>
                ) : (
                  <p className="text-xs text-zinc-500">
                    {external.linkOnly
                      ? `Guests see a link to ${external.sourceLabel}. The plan keeps your date, time and venue.`
                      : `Date, time and venue follow ${external.sourceLabel}; if the show moves, guests are told.`}
                  </p>
                )}
                {goingCount > 0 && !(admissionOf(external) === "ticket" && seating === "together") && (
                  <p className="text-sm text-zinc-700">
                    {(() => {
                      const going = planRsvps.filter((r) => r.status === "Accepted");
                      const have = going.filter((r) => r.hasTicket).length;
                      const word = admissionOf(external!) === "registration" ? "registered" : "covered";
                      return have === going.length ? `Everyone going is ${word}.` : `${have} of ${going.length} going are ${word}.`;
                    })()}
                  </p>
                )}
                {admissionOf(external) === "ticket" && (
                  <div className="pt-2 space-y-1">
                    <div className="flex w-full rounded-xl bg-zinc-100 p-0.5" role="radiogroup" aria-label="Seating">
                      {(["together", "own"] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          role="radio"
                          aria-checked={seating === v}
                          disabled={seatingSaving}
                          onClick={() => void saveSeating(v)}
                          className={`flex-1 rounded-[10px] py-1.5 text-sm font-semibold transition-colors ${seating === v ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-600 hover:text-zinc-900"}`}
                        >
                          {v === "together" ? "Sit together" : "Each buys their own"}
                        </button>
                      ))}
                    </div>
                    {seating === "own" && (
                      <p className="text-xs text-zinc-500">Everyone buys their own ticket and taps I&rsquo;m covered.</p>
                    )}
                  </div>
                )}
                {admissionOf(external) === "ticket" && seating === "together" && (
                  <div className="pt-2">
                    <PlanTicketToggle
                      eventGroupId={plan.objectId}
                      refreshKey={seating}
                      sourceLabel={external.sourceLabel}
                      ticketHref={external.ticketUrl ? `/tickets/${plan.objectId}?s=dashboard` : null}
                      variant="host"
                    />
                  </div>
                )}
                {admissionOf(external) === "ticket" && seating === "own" && (
                  <form
                    className="flex flex-wrap items-center gap-2 pt-1"
                    onSubmit={(e) => { e.preventDefault(); void saveTicketSection(); }}
                  >
                    <label htmlFor="ticket-section" className="text-sm text-zinc-700">Where the group sits</label>
                    <input
                      id="ticket-section"
                      value={ticketSection}
                      onChange={(e) => setTicketSection(e.target.value)}
                      placeholder="Section 112"
                      maxLength={40}
                      className="w-32 rounded-md border border-zinc-300 px-2 py-1 text-sm"
                    />
                    <button type="submit" disabled={ticketSection.trim() === (sectionSaved ?? "")}
                      className="text-sm font-semibold text-zinc-900 underline disabled:no-underline disabled:text-zinc-400">
                      Save
                    </button>
                    <span className="basis-full text-xs text-zinc-500">
                      {sectionError ?? "Guests see \u201cBuy near the group\u201d with this section."}
                    </span>
                  </form>
                )}
                <p className="pt-2 text-xs text-zinc-500">
                  {ticketClicks && ticketClicks.clicks > 0 && (
                    <>Get tickets opened {ticketClicks.clicks}&times;{ticketClicks.people > 0 ? ` by ${ticketClicks.people}` : ""} &middot; </>
                  )}
                  {external.lastSyncedAt
                    ? `Checked ${new Date(external.lastSyncedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                    : "Checked when created"}
                  {external.ticketUrl && (
                    <> &middot; <a href={external.ticketUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-zinc-900">Event page</a></>
                  )}
                  {canEditEventLink && !linkEditing && (
                    <>
                      {" "}&middot;{" "}
                      <button type="button" onClick={() => { setLinkEditing(true); setLinkError(null); setLinkNote(null); }} className="underline underline-offset-2 hover:text-zinc-900">
                        Change link
                      </button>
                      {" "}&middot;{" "}
                      <button
                        type="button"
                        disabled={linkSaving}
                        onClick={async () => {
                          if (await confirmDialog(`Take the ${external.sourceLabel} link off this plan? Guests stop seeing it.`, { yes: "Take it off", danger: true })) void saveEventLink("");
                        }}
                        className="underline underline-offset-2 hover:text-zinc-900 disabled:text-zinc-400"
                      >
                        Remove
                      </button>
                    </>
                  )}
                </p>
                {canEditEventLink && linkEditing && eventLinkForm}
                {linkNote && <p className="text-xs text-amber-700">{linkNote}</p>}
                {linkError && !linkEditing && <p className="text-xs text-red-600">{linkError}</p>}
              </div>
            )}
            </div>
          )}

          {/* The donation item: what's come in, or the way to add one. */}
          {!plan.isPoll && (
            <div className="space-y-2 empty:hidden">
              <PlanDonationCard eventGroupId={plan.objectId} variant="host" />
            </div>
          )}

          {/* A live plan posted without its invite page: add one. */}
          {canEditEventLink && !external && (
            <div className="space-y-2">
              <h4 className="text-xs tracking-wider uppercase font-bold text-zinc-400">Event link</h4>
              {eventLinkForm}
            </div>
          )}


          {/* Poll branch — vote results, voter list, "Pick this date" */}
          {isPromoted ? (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600">
              <span className="font-medium text-zinc-900">{plan.rsvpCount} going.</span>{" "}
              The guest list stays with {plan.promotedFrom?.name || "the host calendar"}.
            </div>
          ) : plan.isPoll ? (
            <div className="space-y-3">
              <h4 className="text-xs tracking-wider uppercase font-bold text-zinc-400">
                Vote Results
              </h4>
              {pollDetailLoading && <p className="text-sm text-zinc-400">Loading results…</p>}
              {!pollDetailLoading && pollDetail && (
                <>
                  {pollDetail.isExpired && (
                    <div className="px-3 py-2 bg-amber-50 text-amber-700 text-xs rounded-md">
                      This poll is closed. Convert anyway by picking a date below.
                    </div>
                  )}
                  <div className="space-y-2">
                    {[...pollDetail.options]
                      .sort((a, b) => b.count - a.count || a.date.localeCompare(b.date))
                      .map((opt, idx) => {
                        const total = pollDetail.totalVotes;
                        const pct = total > 0 ? Math.round((opt.count / total) * 100) : 0;
                        const dateLabel = (() => {
                          const [y, m, d] = opt.date.split("-").map(Number);
                          if (!y || !m || !d) return opt.date;
                          return new Date(y, m - 1, d).toLocaleDateString("en-US", {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          });
                        })();
                        const timeLabel = opt.time ? formatWallClockTime12h(opt.time) : null;
                        return (
                          <div key={`${opt.date}|${opt.time || ""}`} className="relative border border-zinc-200 rounded-lg overflow-hidden">
                            <div className="absolute inset-y-0 left-0 bg-zinc-100" style={{ width: `${pct}%` }} />
                            <div className="relative flex items-center justify-between gap-3 p-3">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-zinc-900">
                                  {dateLabel}
                                  {timeLabel && <span className="text-zinc-500"> · {timeLabel}</span>}
                                  {idx === 0 && opt.count > 0 && (
                                    <span className="ml-2 text-[9px] font-bold uppercase tracking-widest bg-emerald-600 text-white px-1.5 py-0.5 rounded">
                                      Leader
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-zinc-400">
                                  {opt.count} {opt.count === 1 ? "vote" : "votes"}{total > 0 ? ` · ${pct}%` : ""}
                                </p>
                              </div>
                              <button
                                disabled={closingPoll}
                                onClick={() => handlePickPollWinner(opt, dateLabel, timeLabel)}
                                className="shrink-0 text-xs font-bold uppercase tracking-widest bg-zinc-900 text-white px-3 py-2 rounded hover:bg-zinc-800 transition-colors disabled:opacity-50"
                              >
                                Pick this date
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed pt-1">
                    Picking a date locks voting and promotes this to a real plan. Every voter gets a text with the chosen date and an RSVP link.
                  </p>

                  {/* Voter roster — host/owner/co-host only */}
                  {pollDetail.canSeeVoters && pollDetail.voters.length > 0 && (
                    <div className="pt-6">
                      <h4 className="text-xs tracking-wider uppercase font-bold text-zinc-400 mb-3">
                        Voters ({pollDetail.voters.length})
                      </h4>
                      <div className="border border-zinc-200 rounded-xl overflow-hidden">
                        <table className="w-full text-sm">
                          <thead className="bg-zinc-50 text-left">
                            <tr>
                              <th className="px-4 py-2 text-xs font-bold uppercase tracking-widest text-zinc-400">Name</th>
                              <th className="px-4 py-2 text-xs font-bold uppercase tracking-widest text-zinc-400">Phone</th>
                              <th className="px-4 py-2 text-xs font-bold uppercase tracking-widest text-zinc-400">Picked</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100">
                            {pollDetail.voters.map((v, i) => (
                              <tr key={i}>
                                <td className="px-4 py-2.5 text-zinc-700">{v.name}</td>
                                <td className="px-4 py-2.5 text-zinc-400">{v.phone || "—"}</td>
                                <td className="px-4 py-2.5 text-zinc-500 text-[12px]">
                                  {v.selectedDateTimes.map((dt, j) => {
                                    const [y, m, d] = dt.date.split("-").map(Number);
                                    const dateLabel = (y && m && d)
                                      ? new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" })
                                      : dt.date;
                                    const timeLabel = dt.time ? (() => {
                                      const [hh, mm] = dt.time.split(":");
                                      let h = parseInt(hh, 10);
                                      const ampm = h >= 12 ? "PM" : "AM";
                                      if (h === 0) h = 12; else if (h > 12) h -= 12;
                                      return `${h}:${mm} ${ampm}`;
                                    })() : null;
                                    return (
                                      <span key={j}>
                                        {j > 0 && ", "}
                                        {dateLabel}{timeLabel && ` ${timeLabel}`}
                                      </span>
                                    );
                                  })}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
              {!pollDetailLoading && !pollDetail && (
                <p className="text-sm text-zinc-400">Couldn&apos;t load poll details.</p>
              )}
            </div>
          ) : (
            // Non-poll branch — attendees list
            // One card: who's coming on top, the direct-invite composer as its
            // footer — inviting is how the list grows, so they live together.
            <div className="rounded-xl border border-zinc-200">
              <div className="flex items-center justify-between gap-2 px-3.5 py-3">
                <div className="flex items-baseline min-w-0">
                  <h4 className="text-[15px] font-semibold text-zinc-900">Attendees</h4>
                  {!planRsvpsLoading && (
                    <span className="text-xs font-medium text-zinc-500 ml-2 whitespace-nowrap">
                      {goingCount} going
                      {pendingCount > 0 && (
                        <span className="text-amber-600"> · {pendingCount} pending</span>
                      )}
                      {waitlistCount > 0 && (
                        <span className="text-zinc-700"> · {waitlistCount} on waitlist</span>
                      )}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPlanRsvpsRefreshTick((n) => n + 1)}
                    disabled={planRsvpsLoading}
                    aria-label="Refresh attendees"
                    className={`h-8 w-8 rounded-lg border border-zinc-200 text-zinc-600 grid place-items-center hover:bg-zinc-50 disabled:opacity-60 ${FOCUS_RING}`}
                  >
                    <RefreshCw className={`w-4 h-4 ${planRsvpsLoading ? "animate-spin" : ""}`} />
                  </button>
                  {sharingPhones.length > 0 && (
                    <a
                      href={messageAllHref}
                      className={`h-8 px-3 rounded-lg bg-zinc-900 text-white text-[13px] font-medium inline-flex items-center gap-1.5 no-underline hover:bg-zinc-800 ${FOCUS_RING}`}
                    >
                      <MessageCircle className="w-4 h-4" />
                      Message all
                    </a>
                  )}
                </div>
              </div>
              {planRsvpsError && (
                <div className="mx-3.5 mb-3 border border-red-200 bg-red-50 text-red-700 rounded-lg px-3 py-2 text-xs">
                  Couldn&apos;t load attendees: {planRsvpsError}
                </div>
              )}
              {planRsvpsLoading ? (
                <p className="border-t border-zinc-100 px-3.5 py-3 text-sm text-zinc-400">Loading...</p>
              ) : planRsvps.length > 0 ? (
                <div className="border-t border-zinc-100">
                  <PlanAttendeeList
                    attendees={planRsvps}
                    capacity={plan.capacity}
                    onApprove={approveRsvp}
                    onDecline={declineRsvp}
                    onRemove={removeRsvp}
                  />
                </div>
              ) : (
                <p className="border-t border-zinc-100 px-3.5 py-4 text-sm text-zinc-500">
                  No one&apos;s RSVP&apos;d yet.{" "}
                  {canInvite ? (
                    "A text from you gets more yeses than any link."
                  ) : canShare ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onShare?.(plan)}
                        className={`font-medium text-zinc-900 underline underline-offset-2 rounded ${FOCUS_RING}`}
                      >
                        Cross-promote
                      </button>{" "}
                      it to nearby communities to get it moving.
                    </>
                  ) : null}
                </p>
              )}
              {canInvite && (
                <div className="border-t border-zinc-100 bg-zinc-50/60 rounded-b-xl px-3.5 pt-3 pb-3.5">
                  {nativeText || canTextFriends ? (
                    <div>
                      {nativeText ? (
                        <a
                          href={`leaf://text-friends/${calendarId}?plan=${plan.objectId}`}
                          className={`flex items-center justify-between gap-3 rounded-lg no-underline ${FOCUS_RING}`}
                        >
                          <TextFriendsRowLabel />
                          <MessageCircle className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden />
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setTextFriendsOpen(true)}
                          className={`w-full flex items-center justify-between gap-3 rounded-lg text-left ${FOCUS_RING}`}
                        >
                          <TextFriendsRowLabel />
                          <MessageCircle className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden />
                        </button>
                      )}
                      <TextedForPlan key={textedNonce} calendarId={calendarId} planId={plan.objectId} />
                    </div>
                  ) : (
                    // No Text friends here (no handler, not the app): the one-off invite.
                    <>
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700">
                        <UserPlus className="w-3.5 h-3.5" aria-hidden />
                        {planRsvps.length > 0 ? "Invite more" : "Send a direct invite"}
                      </p>
                      <FriendInviteCard eventGroupId={plan.objectId} variant="host" limitedSpots={plan.capacity != null} bare />
                    </>
                  )}
                  {/* The same link as the header's link icon, where hosts look for it. */}
                  <div className="mt-3 pt-3 border-t border-zinc-100">
                    <p className="text-xs font-semibold text-zinc-900">Or share the link</p>
                    <p className="text-xs text-zinc-500">For a group chat, your story, anywhere.</p>
                    <button
                      type="button"
                      onClick={copyPlanLink}
                      className={`mt-2 w-full flex items-center gap-2 border border-zinc-200 bg-white rounded-lg pl-3 pr-1 py-1 text-left hover:border-zinc-300 ${FOCUS_RING}`}
                    >
                      <span className="flex-1 min-w-0 truncate text-xs text-zinc-600">
                        {typeof window !== "undefined" ? window.location.host : ""}/p/{plan.objectId}
                      </span>
                      <span className="shrink-0 inline-flex items-center gap-1 rounded-md bg-zinc-900 text-white text-xs font-medium px-2.5 py-1.5">
                        {linkCopied ? <Check className="w-3.5 h-3.5" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />}
                        {linkCopied ? "Copied" : "Copy"}
                      </span>
                    </button>
                  </div>
                  {/* Third way the list grows: the host enters someone who said
                      yes in person. Down here with the other two, not in the
                      header, which only has room for the count and two buttons. */}
                  <div className="mt-3 pt-3 border-t border-zinc-100">
                    {addingGuest ? (
                      <>
                        <p className="text-xs font-semibold text-zinc-900 mb-2">Add someone yourself</p>
                        <AddGuestForm
                          eventGroupId={plan.objectId}
                          onAdded={() => {
                            setPlanRsvpsRefreshTick((n) => n + 1);
                            onChanged();
                          }}
                          onClose={() => setAddingGuest(false)}
                        />
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAddingGuest(true)}
                        className={`w-full flex items-center justify-between gap-3 rounded-lg text-left ${FOCUS_RING}`}
                      >
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold text-zinc-900">Or add someone yourself</span>
                          <span className="block text-xs text-zinc-500">They said yes in person. They get a confirmed spot and a text.</span>
                        </span>
                        <UserPlus className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="pt-4 border-t border-zinc-100 flex flex-col gap-2.5">
            {p2pRoster && !isPromoted && (
              <PlanPaymentsProgress planId={plan.objectId} roster={p2pRoster} focusRing={FOCUS_RING} />
            )}
            {primaryActionCount > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {!plan.isPoll && (
                  <Link
                    href={`/chat/${plan.objectId}`}
                    className={`h-11 rounded-[10px] bg-zinc-900 text-white text-sm font-medium inline-flex items-center justify-center gap-2 no-underline hover:bg-zinc-800 transition-colors ${primaryActionCount === 1 ? "col-span-2" : ""} ${FOCUS_RING}`}
                  >
                    <MessageCircle className="w-4 h-4" />
                    Plan chat
                  </Link>
                )}
                {canShare && (
                  <button
                    type="button"
                    onClick={() => onShare?.(plan)}
                    className={`h-11 rounded-[10px] border border-zinc-300 bg-white text-zinc-900 text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-zinc-50 transition-colors ${primaryActionCount === 1 ? "col-span-2" : ""} ${FOCUS_RING}`}
                  >
                    <Send className="w-4 h-4" />
                    Cross-promote
                  </button>
                )}
              </div>
            )}
            {isPromoted ? (
              <div className="flex flex-wrap items-center justify-center gap-3 text-[13px]">
                <span className="text-zinc-500">
                  {plan.promotedFrom?.name || "The host calendar"} runs this plan and manages its RSVPs.
                </span>
                <button
                  type="button"
                  onClick={handleRemovePromotion}
                  disabled={removingPromotion}
                  className={`h-9 px-3 rounded-lg font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 inline-flex items-center transition-colors ${FOCUS_RING}`}
                >
                  Remove from this calendar
                </button>
              </div>
            ) : (
            <div className="flex flex-wrap items-center justify-center gap-1">
              <button
                type="button"
                onClick={handleEdit}
                className={`h-9 px-3 rounded-lg text-[13px] font-medium text-zinc-600 hover:bg-zinc-100 inline-flex items-center gap-1.5 transition-colors ${FOCUS_RING}`}
              >
                <Pencil className="w-[15px] h-[15px]" />
                Edit
              </button>
              <button
                type="button"
                onClick={handleDuplicate}
                className={`h-9 px-3 rounded-lg text-[13px] font-medium text-zinc-600 hover:bg-zinc-100 inline-flex items-center gap-1.5 transition-colors ${FOCUS_RING}`}
              >
                <Copy className="w-[15px] h-[15px]" />
                Duplicate
              </button>
              {/* Peer-to-peer payments: the /pay page sets collecting up. Once
                  it's on, the progress card above links there instead. */}
              {!plan.isPoll && p2pRoster === null && (
                <Link
                  href={`/pay/${plan.objectId}`}
                  className={`h-9 px-3 rounded-lg text-[13px] font-medium text-zinc-600 hover:bg-zinc-100 inline-flex items-center gap-1.5 no-underline transition-colors ${FOCUS_RING}`}
                >
                  <DollarSign className="w-[15px] h-[15px]" />
                  Collect money
                </Link>
              )}
              <span aria-hidden="true" className="w-px h-5 bg-zinc-200 mx-1.5" />
              <button
                type="button"
                onClick={handleCancel}
                className={`h-9 px-3 rounded-lg text-[13px] font-medium text-red-600 hover:bg-red-50 inline-flex items-center transition-colors ${FOCUS_RING}`}
              >
                {plan.isPoll
                  ? "Cancel poll"
                  : plan.planSeriesId
                    ? "Cancel this occurrence"
                    : "Cancel plan"}
              </button>
              {plan.planSeriesId && (
                <button
                  type="button"
                  onClick={handleCancelSeries}
                  className={`h-9 px-3 rounded-lg text-[13px] font-medium text-red-600 hover:bg-red-50 inline-flex items-center transition-colors ${FOCUS_RING}`}
                >
                  End recurring series
                </button>
              )}
            </div>
            )}
          </div>
        </div>
        </div>
      </div>
      {cancelOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-zinc-900/40" onClick={() => !cancelling && setCancelOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-plan-title"
            className="w-full max-w-md bg-white rounded-2xl shadow-xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 id="cancel-plan-title" className="text-base font-semibold text-zinc-900">
                {plan.planSeriesId ? "Cancel this occurrence?" : "Cancel this plan?"}
              </h3>
              <p className="text-sm text-zinc-500 mt-1">
                {plan.planSeriesId
                  ? "Future occurrences will continue. Attendees will be notified. This cannot be undone."
                  : "Attendees will be notified. This cannot be undone."}
              </p>
            </div>
            <label className="block">
              <span className="text-xs font-bold uppercase tracking-widest text-zinc-500">
                Note to the host (optional)
              </span>
              <textarea
                value={cancelNote}
                onChange={(e) => setCancelNote(e.target.value)}
                maxLength={300}
                rows={3}
                placeholder="e.g. Plans here need a set location. Pick a spot and resubmit."
                className={`mt-1.5 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 ${FOCUS_RING}`}
              />
              <span className="block text-xs text-zinc-400 mt-1">
                If someone else is hosting, they&apos;re told it was taken down, with this note. Attendees don&apos;t see it.
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelOpen(false)}
                disabled={cancelling}
                className={`h-9 px-3 rounded-lg text-[13px] font-medium text-zinc-600 hover:bg-zinc-100 transition-colors ${FOCUS_RING}`}
              >
                Keep plan
              </button>
              <button
                type="button"
                onClick={confirmCancelPlan}
                disabled={cancelling}
                className={`h-9 px-3 rounded-lg text-[13px] font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 transition-colors ${FOCUS_RING}`}
              >
                {cancelling ? "Cancelling…" : plan.planSeriesId ? "Cancel occurrence" : "Cancel plan"}
              </button>
            </div>
          </div>
        </div>
      )}
      {textFriendsOpen && (
        <TextFriendsDrawer
          calendarId={calendarId}
          planId={plan.objectId}
          planTitle={plan.title}
          onClose={() => { setTextFriendsOpen(false); setTextedNonce((n) => n + 1); }}
        />
      )}
    </div>
  );
}

/** "Text your friends" for one plan: each friend gets their own link. */
function TextFriendsRowLabel() {
  return (
    <span className="min-w-0">
      <span className="block text-xs font-semibold text-zinc-900">Text friends from your contacts</span>
      <span className="block text-xs text-zinc-500">One text each, with their own link. See who opens it and RSVPs.</span>
    </span>
  );
}

type TextedFriend = { phone: string; name: string; status: "sent" | "opened" | "joined"; sentAt: string | null };

/**
 * Who the host texted for this plan (getTextInvites with planId): folded to a
 * one-line count, a tap opens the list. Hidden until someone was texted.
 */
function TextedForPlan({ calendarId, planId }: { calendarId: string; planId: string }) {
  const [friends, setFriends] = useState<TextedFriend[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    Parse.Cloud.run("getTextInvites", { calendarId, planId })
      .then((r: unknown) => { if (live) setFriends(((r as { friends?: TextedFriend[] })?.friends) ?? []); })
      .catch(() => { if (live) setFriends([]); });
    return () => { live = false; };
  }, [calendarId, planId]);

  if (!friends || friends.length === 0) return null;
  const opened = friends.filter((f) => f.status !== "sent").length;
  const going = friends.filter((f) => f.status === "joined").length;

  return (
    <div className="mt-2.5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 text-xs text-zinc-600 hover:text-zinc-900 rounded ${FOCUS_RING}`}
      >
        <span>
          {`${friends.length} texted · ${opened} opened · ${going} RSVP'd`}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <ul className="mt-2 divide-y divide-zinc-100 border border-zinc-200 rounded-lg bg-white">
          {friends.map((f) => (
            <li key={f.phone} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
              <span className="truncate text-zinc-900">{f.name || f.phone}</span>
              <span
                className={`shrink-0 font-semibold ${
                  f.status === "joined" ? "text-emerald-700" : f.status === "opened" ? "text-zinc-700" : "text-zinc-400"
                }`}
              >
                {f.status === "joined"
                  ? "RSVP'd"
                  : f.status === "opened"
                    ? "Opened"
                    : f.sentAt
                      ? `Texted ${new Date(f.sentAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
                      : "Texted"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

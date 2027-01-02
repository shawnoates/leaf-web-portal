"use client";

import { FriendModeIcon } from "@/components/crew/FriendModeGlyphs";
import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import Parse from "@/lib/parse-client";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import SubscriptionModal from "@/components/SubscriptionModal";
import ConciergeDashboardBanner from "@/components/ConciergeDashboardBanner";
import DashboardSkeleton from "@/components/DashboardSkeleton";
import type { AnalyticsRange, OrgAnalytics } from "@/components/analytics/types";
import PlanChatDrawer from "@/components/PlanChatDrawer";
import { type ConciergeMenu } from "@/components/ConciergeMenuCard";
import ConciergeThread from "@/components/ConciergeThread";
import PlansManager from "@/components/PlansManager";
import ConciergeEventReports from "@/components/ConciergeEventReports";
import MarketplaceTab, { type MarketplaceEvent, type OrgSettings } from "@/components/MarketplaceTab";
import CreatePlanModal, { type CreatePlanPrefill, NEW_PLAN_DRAFT_SESSION_KEY } from "@/components/CreatePlanModal";
import PlanDetailModal from "@/components/PlanDetailModal";
import PhoneVerificationModal from "@/components/PhoneVerificationModal";
import DashboardSidebar, { type DashboardSidebarProps } from "@/components/dashboard/DashboardSidebar";
import CrewClient from "@/app/crew/[token]/CrewClient";
import { CrewEmbed, useInApp } from "@/components/crew/CrewShell";
import DashboardMobileMenu from "@/components/dashboard/DashboardMobileMenu";
import { CalendarActionsMenu, CalendarsMobileTitle, type CalendarAction } from "@/components/dashboard/CalendarsMobileBar";
import HomeTab from "@/components/dashboard/HomeTab";
import CommunityTab, { type CommunitySegment } from "@/components/dashboard/CommunityTab";
import NudgeModal from "@/components/dashboard/NudgeModal";
import CreateCalendarModal from "@/components/dashboard/CreateCalendarModal";
import SeriesHostModal, { type SeriesLimit } from "@/components/dashboard/SeriesHostModal";
import P2pIntroModal from "@/components/dashboard/P2pIntroModal";
import PromotePrompt, { PROMOTE_GOAL, promotePromptSnoozed } from "@/components/dashboard/PromotePrompt";
import TextedFriendsCard from "@/components/dashboard/TextedFriendsCard";
import InviteFriendsSection from "@/components/dashboard/InviteFriendsSection";
import { seriesCountsTowardLimit, type SeriesSummary } from "@/lib/series";
import GrowPerformance from "@/components/dashboard/GrowPerformance";
import SharePlanSheet from "@/components/dashboard/SharePlanSheet";
import CollabsSection from "@/components/dashboard/CollabsSection";
import { track } from "@/lib/track";
import type {
  CalActivePlan,
  DashboardTab,
  GrowSection,
  OrgDashboard,
  OrgDashboardCalendar,
  PaymentToConfirm,
  PlanPromotionRow,
} from "@/components/dashboard/types";
import {
  buildRsvpCountIndex,
  formatPlanDay,
  paymentKey,
  rsvpCountForPerson,
  rsvpWindowDays,
  senderNameFor,
  tidyTitle,
} from "@/components/dashboard/types";
// recharts is the largest dependency on this route (~200KB gzipped) and only
// the "All charts" disclosure under Grow › Performance uses it. Keep it out of
// the first-paint bundle. `ssr: false` because the charts measure their
// container on mount and render nothing useful on the server anyway.
const AnalyticsTab = dynamic(() => import("@/components/analytics/AnalyticsTab"), {
  ssr: false,
  loading: () => (
    <div className="border border-zinc-200 rounded-xl p-12 flex items-center justify-center text-zinc-400 text-sm">
      <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
      Loading charts…
    </div>
  ),
});
import { processImageFile, IMAGE_ACCEPT } from "@/lib/image-utils";
import { formatDateInputInTimezone } from "@/lib/date-utils";
import { trackScorecard } from "@/lib/scorecard-track";
import SettingsSwitch from "@/components/SettingsSwitch";
import {
  Calendar,
  Check,
  Code,
  ImagePlus,
  Link2,
  Lock,
  Mail,
  Megaphone,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";

// NOTE: do not import recharts here. It is loaded only via the dynamic
// <AnalyticsTab> above; a static import would pull it back into the
// first-paint bundle for every dashboard visitor.

// ── Constants ──────────────────────────────────────────────────────────

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const TIME_OF_DAY_OPTIONS: { id: string; label: string; hint: string }[] = [
  { id: "morning", label: "Morning", hint: "6a – 12p" },
  { id: "afternoon", label: "Afternoon", hint: "12p – 5p" },
  { id: "evening", label: "Evening", hint: "5p – 9p" },
  { id: "night", label: "Night", hint: "9p – late" },
];

const BLACKLIST_PRESETS: string[] = [
  "Bars",
  "Nightclubs",
  "Casinos",
  "Adult venues",
  "Smoking lounges",
  "Religious venues",
  "Late-night venues",
  "Fast food",
];

// Tiers that unlock paid features. Concierge includes everything in Pro, and
// `growth` is the retired Social tier treated as Pro.
const PAID_TIERS = ["pro", "growth", "concierge"];

// Old seven-tab ids still arrive via bookmarks and emails — map them onto the
// four places (+ Inbox + off-nav Settings) so every existing ?tab= deep link
// keeps working.
const LEGACY_TAB_MAP: Record<string, DashboardTab> = {
  overview: "home",
  followers: "community",
  members: "community",
  users: "community",
  analytics: "grow",
  marketplace: "grow",
  // Text your friends on the web (Grow → Invite friends).
  invite: "grow",
};

function normalizeTab(raw: string | null): DashboardTab {
  if (!raw) return "home";
  if (raw in LEGACY_TAB_MAP) return LEGACY_TAB_MAP[raw];
  if (["home", "calendars", "community", "grow", "settings", "crew"].includes(raw)) {
    return raw as DashboardTab;
  }
  return "home";
}

const GROW_SECTIONS: { id: GrowSection; label: string }[] = [
  { id: "invite", label: "Invite friends" },
  { id: "performance", label: "Performance" },
  { id: "marketplace", label: "Marketplace" },
  { id: "collabs", label: "Collabs" },
  { id: "concierge", label: "Concierge" },
];

// ── Component ──────────────────────────────────────────────────────────

export default function OrgDashboardPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const calendarId = params.calendarId as string;
  const rawInitialTab = searchParams.get("tab");
  const initialTab = normalizeTab(rawInitialTab);

  const [user, setUser] = useState<Parse.User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  // Inside the app's calendar web view: its nav bar already names the
  // calendar, and the app owns sign-in, so the page drops both.
  const inApp = useInApp();
  const [dashboard, setDashboard] = useState<OrgDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  // Mirror of `dashboard` for use inside stable callbacks without re-creating
  // them (see fetchDashboard's stale-while-revalidate check).
  const dashboardRef = useRef<OrgDashboard | null>(null);
  useEffect(() => { dashboardRef.current = dashboard; }, [dashboard]);
  // Per-calendar cache key for the last successful getOrgDashboard payload.
  const dashboardCacheKey = `org_dashboard_cache_${calendarId}`;
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>(initialTab);
  // Friend Mode: a crew opened by link (?tab=crew&crew=…) shows in the main pane.
  const [selectedCrewId] = useState<string | null>(searchParams.get("crew"));
  const [growSection, setGrowSection] = useState<GrowSection>(
    rawInitialTab === "marketplace" ? "marketplace" : rawInitialTab === "invite" ? "invite" : "performance",
  );
  // Grow → Invite friends: the calendar picked there ("" = its default), and a
  // plan when it was opened from that plan (?tab=invite&cal=&plan= works too).
  const [inviteCalendarId, setInviteCalendarId] = useState(searchParams.get("cal") || "");
  const [invitePlan] = useState({ id: searchParams.get("plan") || "", nonce: 0 });

  // Publish confirmation banner on Home (set after CreatePlanModal succeeds).
  const [publishBanner, setPublishBanner] = useState<string | null>(null);
  const publishBannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (publishBannerTimer.current) clearTimeout(publishBannerTimer.current);
  }, []);

  // Community deep-link segment (Home "See them" / Grow "See the N"). Changing
  // the nonce remounts CommunityTab with the segment applied.
  const [communitySegment, setCommunitySegment] = useState<CommunitySegment | undefined>(undefined);
  const [communityNonce, setCommunityNonce] = useState(0);

  // Inbox unread — feeds the sidebar dot and the mobile header dot.
  const [inboxUnread, setInboxUnread] = useState(0);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    const tick = () =>
      Parse.Cloud.run("getInbox")
        .then((r: { totalUnread: number }) => {
          if (alive) setInboxUnread(r?.totalUnread || 0);
        })
        .catch(() => {});
    tick();
    const t = setInterval(tick, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [user]);

  // Navigate between places. Inbox is a real page (three-pane, cross-calendar)
  // rather than a pane here, so the nav item routes to it. Everything else
  // mirrors into ?tab= so refresh and deep links keep working.
  const setTab = useCallback(
    (tab: DashboardTab) => {
      if (tab === "inbox") {
        router.push("/inbox");
        return;
      }
      setActiveTab(tab);
      const next = new URLSearchParams(searchParams.toString());
      next.set("tab", tab);
      if (tab !== "crew") next.delete("crew");
      router.replace(`/dashboard/${calendarId}?${next.toString()}`, { scroll: false });
    },
    [router, searchParams, calendarId],
  );

  // Edit states (Organization details — lives in Settings now)
  const [editName, setEditName] = useState(false);
  const [nameValue, setNameValue] = useState("");
  const [descValue, setDescValue] = useState("");
  const [saving, setSaving] = useState(false);

  // Settings states
  const [settingsDaysOfWeek, setSettingsDaysOfWeek] = useState<number[]>([]);
  const [settingsPreferredTimes, setSettingsPreferredTimes] = useState<string[]>([]);
  const [settingsBlacklistCategories, setSettingsBlacklistCategories] = useState<string[]>([]);
  const [settingsExcludeKeywords, setSettingsExcludeKeywords] = useState<string[]>([]);
  const [excludeKeywordInput, setExcludeKeywordInput] = useState("");
  const [settingsBrandColor, setSettingsBrandColor] = useState("#18181b");
  const [settingsLogoPreview, setSettingsLogoPreview] = useState<string | null>(null);
  const [settingsLogoBase64, setSettingsLogoBase64] = useState<string | null>(null);
  const [settingsImageStyle, setSettingsImageStyle] = useState("default");
  // Pending business-event requests for THIS org's primary calendar.
  // Surfaced in Home's NEEDS YOU card, linking to the primary calendar's edit
  // page where owners can review + decide.
  const [eventApprovals, setEventApprovals] = useState<
    {
      objectId: string;
      eventTitle: string;
      businessName: string | null;
      eventDate: string | null;
    }[]
  >([]);

  const loadEventApprovals = useCallback(async () => {
    try {
      const r: { approvals?: typeof eventApprovals } = await Parse.Cloud.run(
        "listCalendarEventApprovals",
        { calendarId }
      );
      setEventApprovals(r.approvals || []);
    } catch {
      /* not permitted / none — leave empty */
    }
  }, [calendarId]);
  useEffect(() => {
    // Load once on mount so Home's NEEDS YOU card can surface pending requests
    // from any place. Server-gated to the owner; non-owners get an empty list.
    loadEventApprovals();
  }, [loadEventApprovals]);

  // People who say they paid the viewer back, for Home's NEEDS YOU card.
  const [paymentsToConfirm, setPaymentsToConfirm] = useState<PaymentToConfirm[]>([]);
  const [confirmingPayment, setConfirmingPayment] = useState<string | null>(null);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    Parse.Cloud.run("getPaymentsToConfirm", { calendarId })
      .then((r: { payments?: PaymentToConfirm[] }) => { if (!cancelled) setPaymentsToConfirm(r.payments || []); })
      .catch(() => { if (!cancelled) setPaymentsToConfirm([]); /* none, or a server without it yet */ });
    return () => { cancelled = true; };
  }, [calendarId, user]);
  const confirmPayment = async (p: PaymentToConfirm) => {
    setConfirmingPayment(paymentKey(p));
    try {
      if (p.kind === "bill") {
        await Parse.Cloud.run("confirmPlanBillPaid", { notificationId: p.notificationId, token: p.token, userId: p.userId });
      } else {
        await Parse.Cloud.run("confirmP2pPayment", { notificationId: p.notificationId });
      }
      setPaymentsToConfirm((list) => list.filter((x) => paymentKey(x) !== paymentKey(p)));
      setToast(`Confirmed ${p.name}'s payment`);
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Couldn't confirm that. Try again.");
    } finally {
      setConfirmingPayment(null);
      setTimeout(() => setToast(null), 2500);
    }
  };
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSection, setSettingsSection] = useState<"general" | "notifications" | "subscription">("general");

  // Dev helper — Leaf-admin-only concierge reset (see _resetConciergeForTesting).
  const [resettingConcierge, setResettingConcierge] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const _me = user as any;
  const isLeafAdmin = !!(
    _me &&
    (_me.get?.("is_admin") === true ||
      _me.get?.("is_admin") === "yes" ||
      _me.get?.("isLeafTeam") === true ||
      (Array.isArray(_me.get?.("roles")) &&
        _me.get("roles").some((r: string) => ["super_admin", "growth", "sales", "admin"].includes(r))))
  );
  const handleResetConcierge = async (simulate: boolean) => {
    if (
      !confirm(
        simulate
          ? "Reset concierge AND simulate onboarding (welcome + first menu)? This deletes the current intake, messages, and menu for this org."
          : "Reset this org's concierge back to eligible? This deletes the current intake, messages, and menu."
      )
    )
      return;
    setResettingConcierge(true);
    try {
      const r = await Parse.Cloud.run("_resetConciergeForTesting", { calendarId, simulate });
      console.log("[dev] reset concierge:", r);
      setToast(simulate ? "Reset + simulated onboarding" : "Concierge reset to eligible");
      setTimeout(() => setToast(null), 2500);
      await fetchDashboard();
      loadPendingMenu();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Reset failed");
    } finally {
      setResettingConcierge(false);
    }
  };

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  // Cross-promotion: the "Share with communities" sheet for one plan, and the
  // "Always accept from {A}?" follow-up after an incoming share is added.
  const [sharePlan, setSharePlan] = useState<{ eventGroupId: string; title: string } | null>(null);
  const [partnerPrompt, setPartnerPrompt] = useState<{ promotionId: string; sourceName: string } | null>(null);
  const [embedCalId, setEmbedCalId] = useState<string | null>(null);

  // Analytics — powers Grow › Performance AND Home's deltas / best-day prompts.
  const [analytics, setAnalytics] = useState<OrgAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [analyticsRange, setAnalyticsRange] = useState<AnalyticsRange>("30d");
  const [analyticsCalFilter, setAnalyticsCalFilter] = useState<string>("all");

  // Dismissed insights — persisted per-calendar in localStorage. Key per
  // insight is `${type}|${message}` so when the underlying insight changes
  // (different top category, different best day, etc.) the new one shows
  // even if the prior was dismissed.
  const dismissedStorageKey = `analytics_dismissed_${calendarId}`;
  const [dismissedInsights, setDismissedInsights] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      const raw = localStorage.getItem(dismissedStorageKey);
      if (raw) setDismissedInsights(new Set(JSON.parse(raw)));
    } catch { /* ignore */ }
  }, [dismissedStorageKey]);
  const dismissInsight = useCallback((key: string) => {
    setDismissedInsights((prev) => {
      const next = new Set(prev);
      next.add(key);
      try { localStorage.setItem(dismissedStorageKey, JSON.stringify([...next])); } catch { /* quota */ }
      return next;
    });
  }, [dismissedStorageKey]);

  // Modals
  const [showAddCalendar, setShowAddCalendar] = useState(false);
  const [showSubscription, setShowSubscription] = useState(false);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [cancelAt, setCancelAt] = useState<number | null>(null);

  // Plan detail modal
  const [selectedActivePlan, setSelectedActivePlan] = useState<CalActivePlan | null>(null);
  // Create plan modal (used by marketplace + duplicate + Home's Fill-it CTAs)
  const [createPlanPrefill, setCreatePlanPrefill] = useState<CreatePlanPrefill | null>(null);
  const [showCreatePlanModal, setShowCreatePlanModal] = useState(false);
  // Flipped true when the drawer opens as a return from Google Cal OAuth
  // (?google_calendar=connected + ?openNewPlan=1). Drawer's autoSyncOnMount
  // effect reads this + syncGoogleConnected to auto-fire Sync exactly once.
  const [autoSyncNewPlanOnMount, setAutoSyncNewPlanOnMount] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editingHostRequestId, setEditingHostRequestId] = useState<string | null>(null);
  const [editingHostRequestCalendarId, setEditingHostRequestCalendarId] = useState<string | null>(null);
  // Poll → plan conversion. When set, CreatePlanModal opens in pollConvertMode
  // pre-filled with the poll's data and the winning date.
  const [pollConvertEventGroupId, setPollConvertEventGroupId] = useState<string | null>(null);
  const [pollConvertWinningDate, setPollConvertWinningDate] = useState<string | null>(null);
  const [pollConvertWinningTime, setPollConvertWinningTime] = useState<string | null>(null);

  // Leaf app connection (explicit OTP verification, not auto-populated from phone field)
  const [leafAppConnected, setLeafAppConnected] = useState(false);
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [phoneJustVerified, setPhoneJustVerified] = useState(false);

  // Edit-scope popover (Community › Manage)
  const [editScopeFor, setEditScopeFor] = useState<{
    name: string;
    userId: string | null;
    email: string | null;
  } | null>(null);
  const [editScopeAll, setEditScopeAll] = useState(true);
  const [editScopeIds, setEditScopeIds] = useState<string[]>([]);
  const [savingScope, setSavingScope] = useState(false);

  // A signed link (`?u=<userId>&t=<token>`, the pair /me and /org take) lands
  // signed in: the app's calendar web view opens the dashboard this way
  // (getCalendarWebLink). A bad or expired pair falls through to the gate.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const sp = new URLSearchParams(window.location.search);
      const uid = sp.get("u");
      const token = sp.get("t");
      if (uid && token) {
        if (Parse.User.current()?.id !== uid) {
          try {
            const r = (await Parse.Cloud.run("getDashboardSession", { userId: uid, token })) as { sessionToken?: string } | null;
            if (r?.sessionToken?.startsWith("r:")) await Parse.User.become(r.sessionToken);
          } catch { /* expired or bad token — ordinary gate applies */ }
        }
        const url = new URL(window.location.href);
        url.searchParams.delete("u");
        url.searchParams.delete("t");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
      if (cancelled) return;
      try {
        const current = Parse.User.current();
        if (current) {
          setUser(current);
          setLeafAppConnected(current.get("leafAppConnected") === true);
        }
      } catch {
        // No session
      }
      setAuthChecked(true);
    })();
    return () => { cancelled = true; };
  }, []);

  // Mirrors a dashboard payload into the Settings tab's form fields.
  //
  // Called from BOTH the cache hydrate and the network response, deliberately:
  // the two paths have to leave identical component state, because that
  // equivalence is what lets fetchDashboard skip re-applying an unchanged
  // payload below. When only the network path seeded these, an early return
  // there left the Settings tab blank on a cache hit.
  const applySettingsFields = useCallback((d: OrgDashboard) => {
    setNameValue(d.name);
    setDescValue(d.description);
    setSettingsDaysOfWeek(d.daysOfWeek);
    setSettingsPreferredTimes(d.preferredTimes || []);
    setSettingsBlacklistCategories(d.blacklistCategories || []);
    setSettingsExcludeKeywords(d.excludeKeywords || []);
    setSettingsBrandColor(d.brandColor);
    setSettingsImageStyle(d.imageStyle || "default");
    if (d.leafAppConnected) setLeafAppConnected(true);
  }, []);

  // Hydrate instantly from the last-known dashboard so returning owners see
  // their data on paint instead of a blank spinner; fetchDashboard then
  // revalidates in the background.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(dashboardCacheKey);
      if (raw) {
        const cached = JSON.parse(raw) as OrgDashboard;
        dashboardRef.current = cached; // sync, so fetchDashboard skips the spinner
        setDashboard(cached);
        applySettingsFields(cached);
        setLoading(false);
      }
    } catch { /* corrupt cache — ignore, fall back to network */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendarId]);

  const fetchDashboard = useCallback(async () => {
    // Only block the whole page on the spinner when we have nothing to show.
    // If a cached (or already-loaded) dashboard is on screen, revalidate in the
    // background so login feels instant instead of staring at a spinner.
    if (!dashboardRef.current) setLoading(true);
    let redirecting = false;
    try {
      const result = (await Parse.Cloud.run("getOrgDashboard", {
        calendarId,
      })) as OrgDashboard;
      setError(null);

      // Byte-compare against what's already on screen before touching state.
      //
      // `getOrgDashboard` returns a stable payload — no generatedAt, no
      // timestamps, and `profilePhoto` is a plain Parse File URL rather than a
      // signed one that rotates per call — so an identical string genuinely
      // means nothing changed. Re-applying it would hand React a fresh
      // `dashboard` identity, re-render the whole tree and re-run all eleven
      // effects that depend on the object, for zero visible difference. That
      // churn is the cache→network swap users were seeing as a flicker.
      //
      // A real change still applies immediately — showing an RSVP that just
      // landed isn't flicker, it's the feature working. Only the no-op is
      // suppressed. It also means a background refresh no longer clobbers
      // half-typed Settings fields when nothing upstream actually moved.
      //
      // Compared against `dashboardRef.current` (live state) rather than a
      // "last applied response" ref on purpose: the optimistic
      // `setDashboard(d => ({...d}))` updates scattered through the mutation
      // handlers move state away from the last server payload. Diffing against
      // live state means a response that reverts a failed optimistic edit still
      // counts as a change and gets applied.
      const serialized = JSON.stringify(result);
      if (dashboardRef.current && JSON.stringify(dashboardRef.current) === serialized) {
        return;
      }

      setDashboard(result);
      try {
        localStorage.setItem(dashboardCacheKey, serialized);
      } catch { /* quota / serialization — cache is best-effort */ }
      applySettingsFields(result);
    } catch (err: unknown) {
      // getOrgDashboard only accepts an org root. Links built from a plan's own
      // calendar (iOS "Edit on web", the plan-created email) can carry a child
      // calendar's id instead, which 404s as "Object not found." Hop to the
      // parent org, keeping ?openPoll= etc., so the link still lands.
      if (!dashboardRef.current) {
        try {
          const cal = await new Parse.Query("Groups").get(calendarId);
          const parentId = cal.get("parentOrganization")?.id;
          if (parentId && parentId !== calendarId) {
            const qs = window.location.search;
            redirecting = true; // keep the spinner up until the new route mounts
            router.replace(`/dashboard/${parentId}${qs}`);
            return;
          }
        } catch { /* not a readable calendar — fall through to the error screen */ }
      }
      const message = err instanceof Error ? err.message : "Failed to load dashboard";
      // A background revalidation failure shouldn't wipe out a cached dashboard
      // that's already on screen — only surface the error screen when we have
      // nothing to show.
      if (!dashboardRef.current) setError(message);
      else console.warn("[Dashboard] background refresh failed:", message);
    } finally {
      if (!redirecting) setLoading(false);
    }
    // dashboardCacheKey is derived from calendarId, and applySettingsFields is a
    // useCallback with an empty dep list, so [calendarId] is exhaustive. Keeping
    // fetchDashboard's identity pinned to calendarId matters: the effect below
    // re-runs whenever it changes, and an unstable identity would refetch on
    // every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendarId]);

  useEffect(() => {
    if (user) fetchDashboard();
  }, [user, fetchDashboard]);

  // Legacy compat: ?editCal=<id> used to open a modal on this page. The
  // edit surface is now its own route — redirect once dashboard is loaded
  // enough to know the calendar exists and is accessible.
  useEffect(() => {
    if (!dashboard) return;
    const editCalParam = searchParams.get("editCal");
    if (!editCalParam) return;
    const cal = dashboard.calendars.find((c) => c.objectId === editCalParam);
    if (cal) {
      router.replace(`/dashboard/${calendarId}/calendars/${cal.objectId}/edit`);
    }
  }, [dashboard, searchParams, router, calendarId]);

  // Auto-open the plan detail modal when ?openPoll=<eventGroupId> is in the URL.
  // Used by the "Pick a date" button in the poll-expired notification email.
  const autoOpenedPollRef = useRef<string | null>(null);
  useEffect(() => {
    if (!dashboard) return;
    const pollId = searchParams.get("openPoll");
    if (!pollId || autoOpenedPollRef.current === pollId) return;
    for (const cal of dashboard.calendars) {
      const match = cal.activePlans?.find((p) => p.objectId === pollId);
      if (match) {
        setSelectedActivePlan(match);
        setActiveTab("calendars");
        autoOpenedPollRef.current = pollId;
        break;
      }
    }
  }, [dashboard, searchParams]);

  // The Stripe return handler for the AI-assisted host purchase lived here.
  // Removed 2026-09-02 — the virtual host is no longer for sale, and
  // getVirtualHostAttachStatus is deleted server-side.

  // Manage-plans slide-over — opened from the Calendars tab; replaces the old
  // standalone /dashboard/[calendarId]/plans route. ?managePlans=<calId>
  // auto-opens it, carrying prefill/returnTo for the /m "Host Another"
  // deep-link (which used to target the /plans page).
  const [managePlansCalId, setManagePlansCalId] = useState<string | null>(null);
  const [managePlansPrefill, setManagePlansPrefill] = useState<CreatePlanPrefill | null>(null);
  const [managePlansReturnTo, setManagePlansReturnTo] = useState<string | null>(null);
  // Concierge chat slide-over — the serviced calendar looks like any other; the
  // concierge conversation opens as a drawer from its "Concierge" button.
  const [showConciergeChat, setShowConciergeChat] = useState(false);
  // Per-plan chat drawer — plan rows route here. Keeps the owner on the
  // dashboard instead of navigating to /chat/[eventGroupId].
  const [chatPlanId, setChatPlanId] = useState<string | null>(null);

  // Auto-open the drawer when the global ConciergeInbox routes a
  // click here with ?conciergeChat=1. Strips the param after firing
  // so a refresh doesn't re-open, and so the URL stays clean when
  // the owner closes the drawer.
  const conciergeChatOpenedRef = useRef(false);
  useEffect(() => {
    if (conciergeChatOpenedRef.current) return;
    if (searchParams.get("conciergeChat") !== "1") return;
    conciergeChatOpenedRef.current = true;
    setShowConciergeChat(true);
    const next = new URLSearchParams(searchParams.toString());
    next.delete("conciergeChat");
    const qs = next.toString();
    router.replace(`/dashboard/${calendarId}${qs ? `?${qs}` : ""}`);
  }, [searchParams, router, calendarId]);
  const managePlansOpenedRef = useRef(false);
  useEffect(() => {
    if (!dashboard || managePlansOpenedRef.current) return;
    const mp = searchParams.get("managePlans");
    if (!mp) return;
    managePlansOpenedRef.current = true;
    const prefillTitle = searchParams.get("prefillTitle");
    let prefill: CreatePlanPrefill | null = null;
    if (prefillTitle) {
      let venue: { name: string; address: string; placeId?: string | null } | null = null;
      const venueStr = searchParams.get("prefillVenue");
      if (venueStr) {
        try {
          const v = JSON.parse(venueStr);
          venue = { name: v.name, address: v.address, placeId: v.placeId || null };
        } catch {
          // Invalid venue JSON — ignore
        }
      }
      prefill = {
        title: prefillTitle,
        description: searchParams.get("prefillDescription") || "",
        date: searchParams.get("prefillDate") || "",
        time: searchParams.get("prefillTime") || "",
        capacity: searchParams.get("prefillCapacity") || "",
        venue,
      };
    }
    setManagePlansPrefill(prefill);
    setManagePlansReturnTo(searchParams.get("returnTo"));
    setManagePlansCalId(mp);
    setActiveTab("calendars");
  }, [dashboard, searchParams]);

  // After concierge checkout, Stripe returns with ?concierge_enrolled=1 — drop
  // the owner straight into the concierge chat on the Calendars tab, then strip
  // the params so a refresh doesn't re-open it.
  const conciergeEnrolledRef = useRef(false);
  useEffect(() => {
    if (!dashboard || conciergeEnrolledRef.current) return;
    if (searchParams.get("concierge_enrolled") !== "1") return;
    conciergeEnrolledRef.current = true;
    setActiveTab("calendars");
    setShowConciergeChat(true);
    router.replace(`/dashboard/${calendarId}?tab=calendars`);
  }, [dashboard, searchParams, router, calendarId]);

  // Concierge emails (proposal ready / updated) deep-link with ?concierge=1 —
  // land on the Calendars tab and pop the concierge chat drawer, then strip the
  // param so a refresh doesn't re-open it.
  const conciergeParamRef = useRef(false);
  useEffect(() => {
    if (!dashboard || conciergeParamRef.current) return;
    if (searchParams.get("concierge") !== "1") return;
    conciergeParamRef.current = true;
    setActiveTab("calendars");
    setShowConciergeChat(true);
    router.replace(`/dashboard/${calendarId}?tab=calendars`);
  }, [dashboard, searchParams, router, calendarId]);

  // After the Google Calendar web OAuth flow, the server bounces back
  // here with ?google_calendar=<connected|denied|...>. Show a toast, then
  // strip the param so a refresh doesn't re-fire it.
  const googleCalendarReturnRef = useRef(false);
  useEffect(() => {
    if (googleCalendarReturnRef.current) return;
    const flag = searchParams.get("google_calendar");
    if (!flag) return;
    googleCalendarReturnRef.current = true;
    const openNewPlan = searchParams.get("openNewPlan") === "1";
    if (flag === "connected") {
      setToast("Google Calendar connected — Sync will now skip your busy times.");
    } else if (flag === "denied") {
      setToast("Google Calendar connect was cancelled.");
    } else {
      setToast("Google Calendar connect failed — please try again.");
    }
    setTimeout(() => setToast(null), 4000);
    // If the connect flow was kicked off from inside the New Plan drawer,
    // reopen the drawer on the Calendars tab with the manager's snapshot
    // restored as the prefill so they don't lose what they typed.
    if (openNewPlan) {
      setActiveTab("calendars");
      try {
        const raw = sessionStorage.getItem(NEW_PLAN_DRAFT_SESSION_KEY);
        if (raw) {
          const snap = JSON.parse(raw) as {
            calendarId?: string;
            title?: string;
            description?: string;
            venue?: { name: string; address: string; placeId: string } | null;
            venueQuery?: string;
            date?: string;
            time?: string;
            capacity?: string;
            hostNote?: string;
            mode?: "plan" | "idea" | "poll";
            hideVenue?: boolean;
            requireApproval?: boolean;
            selectedImageUrl?: string | null;
          };
          setCreatePlanPrefill({
            title: snap.title || undefined,
            description: snap.description || undefined,
            venue: snap.venue
              ? { name: snap.venue.name, address: snap.venue.address, placeId: snap.venue.placeId || null }
              : snap.venueQuery
                ? { name: snap.venueQuery, address: "", placeId: null }
                : null,
            date: snap.date || undefined,
            time: snap.time || undefined,
            capacity: snap.capacity || undefined,
            imageUrl: snap.selectedImageUrl || undefined,
            mode: snap.mode,
            hideVenueUntilRsvp: snap.hideVenue,
            requireApproval: snap.requireApproval,
          });
        }
      } catch {
        // Corrupt snapshot — drop it and open the drawer empty.
      }
      try { sessionStorage.removeItem(NEW_PLAN_DRAFT_SESSION_KEY); } catch { /* ignore */ }
      setAutoSyncNewPlanOnMount(true);
      setShowCreatePlanModal(true);
    }
    // Preserve any other params (tab, etc.) but drop the return-flag pair.
    const next = new URLSearchParams(searchParams.toString());
    next.delete("google_calendar");
    next.delete("openNewPlan");
    const qs = next.toString();
    router.replace(`/dashboard/${calendarId}${qs ? `?${qs}` : ""}`);
  }, [searchParams, router, calendarId]);

  // After an AI adopt that couldn't create a Groups sub-calendar
  // (calendar limit reached), the /cal page routes here with
  // ?adoptSkip=limit. Show a toast that names the ceiling and points
  // the manager at the Calendars tab where they can free space, then
  // strip the flag so a refresh doesn't re-fire.
  const adoptSkipReturnRef = useRef(false);
  useEffect(() => {
    if (adoptSkipReturnRef.current) return;
    const flag = searchParams.get("adoptSkip");
    if (!flag) return;
    adoptSkipReturnRef.current = true;
    if (flag === "limit") {
      setToast(
        "Calendar limit reached — remove a calendar to publish the one you just generated.",
      );
      setActiveTab("calendars");
    } else if (flag === "needs_org") {
      setToast(
        "Create a calendar first, then you can adopt AI-generated ones under it.",
      );
    } else {
      setToast("Couldn’t publish that calendar right now.");
    }
    setTimeout(() => setToast(null), 5000);
    const next = new URLSearchParams(searchParams.toString());
    next.delete("adoptSkip");
    const qs = next.toString();
    router.replace(`/dashboard/${calendarId}${qs ? `?${qs}` : ""}`);
  }, [searchParams, router, calendarId]);

  // Prefetch marketplace data as soon as dashboard is available
  const [prefetchedMarketplace, setPrefetchedMarketplace] = useState<MarketplaceEvent[] | null>(null);
  const marketplacePrefetched = useRef(false);

  useEffect(() => {
    if (!dashboard || marketplacePrefetched.current) return;
    marketplacePrefetched.current = true;

    const city = dashboard.calendars.find((c) => c.objectId === calendarId)?.city;
    const params = new URLSearchParams();
    if (city) params.set("city", city);
    const qs = params.toString() ? `?${params.toString()}` : "";

    Promise.allSettled([
      city ? fetch(`/api/yelp${qs}`).then((r) => r.json()) : Promise.resolve({ events: [] }),
      city ? fetch(`/api/ticketmaster${qs}`).then((r) => r.json()) : Promise.resolve({ events: [] }),
      fetch("/api/tmdb").then((r) => r.json()),
      city ? fetch(`/api/scrape?city=${encodeURIComponent(city)}`).then((r) => r.json()) : Promise.resolve({ events: [] }),
    ]).then(([yelp, tm, tmdb, scrape]) => {
      const all: MarketplaceEvent[] = [];
      if (yelp.status === "fulfilled") all.push(...(yelp.value.events || []));
      if (tm.status === "fulfilled") all.push(...(tm.value.events || []));
      if (tmdb.status === "fulfilled") all.push(...(tmdb.value.events || []));
      if (scrape.status === "fulfilled") all.push(...(scrape.value.events || []));
      setPrefetchedMarketplace(all);
    });
  }, [dashboard, calendarId]);

  // Pending concierge menu (the owner's "choose this month's event" card).
  // Only relevant on concierge calendars; refetched after a selection so the
  // card disappears once the pick is locked and the event is published.
  const [pendingMenu, setPendingMenu] = useState<ConciergeMenu | null>(null);
  const loadPendingMenu = useCallback(async () => {
    if (!dashboard || dashboard.tier !== "concierge") {
      setPendingMenu(null);
      return;
    }
    try {
      const r: { menu: ConciergeMenu | null } = await Parse.Cloud.run(
        "getPendingConciergeMenu",
        { calendarId }
      );
      setPendingMenu(r.menu);
    } catch (err) {
      console.warn("[Concierge] pending menu load failed:", err);
      setPendingMenu(null);
    }
  }, [dashboard, calendarId]);

  useEffect(() => {
    loadPendingMenu();
  }, [loadPendingMenu]);

  // Unread concierge messages — badges the serviced calendar in the list. The
  // inline thread marks messages read server-side, so the next poll clears it.
  const [conciergeUnread, setConciergeUnread] = useState(0);
  // The Calendars tab's phone header + opens New plan inside PlansManager.
  const [calendarsNewPlanNonce, setCalendarsNewPlanNonce] = useState(0);
  useEffect(() => {
    if (!dashboard || dashboard.tier !== "concierge") {
      setConciergeUnread(0);
      return;
    }
    let alive = true;
    const tick = () =>
      Parse.Cloud.run("getConciergeUnread", { calendarId })
        .then((r: { unread: number }) => {
          if (alive) setConciergeUnread(r?.unread || 0);
        })
        .catch(() => {});
    tick();
    const t = setInterval(tick, 20000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [dashboard, calendarId]);

  // Selected calendar in the Calendars tab's master/detail layout.
  // Seeded from ?cal= so returns from the edit page (a fresh mount) land on
  // the calendar that was being edited instead of falling back to primary.
  const [calendarsSelectedId, setCalendarsSelectedId] = useState<string | null>(
    () => searchParams.get("cal"),
  );

  // Analytics fetcher — Pro tier only.
  //
  // Deliberately depends on the derived `isPaidTier` boolean rather than the
  // `dashboard` object (see the original note on identity churn). Loaded as
  // soon as the dashboard is available — the payload now powers Home's growth
  // deltas and best-day prompts, not just Grow › Performance.
  const isPaidTier = dashboard ? PAID_TIERS.includes(dashboard.tier) : false;

  const fetchAnalytics = useCallback(
    async (range: AnalyticsRange, calFilter?: string) => {
      if (!isPaidTier) return;
      setAnalyticsLoading(true);
      setAnalyticsError(null);
      try {
        const filterCal = calFilter ?? analyticsCalFilter;
        const result = await Parse.Cloud.run("getOrgAnalytics", {
          calendarId,
          range,
          ...(filterCal !== "all" ? { filterCalendarId: filterCal } : {}),
        });
        setAnalytics(result);
      } catch (err: unknown) {
        setAnalyticsError(
          err instanceof Error ? err.message : "Failed to load analytics"
        );
      } finally {
        setAnalyticsLoading(false);
      }
    },
    [calendarId, isPaidTier, analyticsCalFilter]
  );

  // Auto-load analytics once the tier is known, and again when the range or
  // calendar filter changes.
  useEffect(() => {
    if (isPaidTier) {
      fetchAnalytics(analyticsRange);
    }
  }, [analyticsRange, analyticsCalFilter, isPaidTier, fetchAnalytics]);

  // ── Handlers ──

  async function handleSaveOverview() {
    setSaving(true);
    try {
      await Parse.Cloud.run("updateOrganization", {
        calendarId,
        name: nameValue,
        description: descValue,
      });
      setDashboard((d) => d ? { ...d, name: nameValue, description: descValue } : d);
      setEditName(false);
    } catch (err) {
      console.error("Save failed:", err);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSettings() {
    setSettingsSaving(true);
    try {
      const params: Record<string, unknown> = {
        calendarId,
        brandColor: settingsBrandColor,
        daysOfWeek: settingsDaysOfWeek,
        preferredTimes: settingsPreferredTimes,
        blacklistCategories: settingsBlacklistCategories,
        excludeKeywords: settingsExcludeKeywords,
        imageStyle: settingsImageStyle,
      };
      if (settingsLogoBase64) {
        params.profilePhotoBase64 = settingsLogoBase64;
      }
      await Parse.Cloud.run("updateOrganization", params);
      setDashboard((d) => {
        if (!d) return d;
        return {
          ...d,
          brandColor: settingsBrandColor,
          daysOfWeek: settingsDaysOfWeek,
          preferredTimes: settingsPreferredTimes,
          blacklistCategories: settingsBlacklistCategories,
          excludeKeywords: settingsExcludeKeywords,
          imageStyle: settingsImageStyle,
          profilePhoto: settingsLogoPreview || d.profilePhoto,
        };
      });
      setSettingsLogoBase64(null);
      setToast("Settings saved");
      setTimeout(() => setToast(null), 3000);
    } catch (err) {
      console.error("Save settings failed:", err);
      setToast("Failed to save settings");
      setTimeout(() => setToast(null), 3000);
    } finally {
      setSettingsSaving(false);
    }
  }

  async function handleLogoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { preview, base64 } = await processImageFile(file);
      setSettingsLogoPreview(preview);
      setSettingsLogoBase64(base64);
    } catch {
      alert("Could not process this image. Please try a different file.");
    }
  }

  // The form, generation preview and createCalendarUnderOrg call live in
  // CreateCalendarModal; this is what the dashboard does once a calendar exists.
  function handleCalendarCreated(createdId?: string) {
    if (createdId) setCalendarsSelectedId(createdId);
    setShowAddCalendar(false);
    // Land the owner on the calendar they just made. The modal opens from
    // Home/Grow/Settings too, where selecting it in state alone left them
    // on the old tab looking at an unchanged screen. Done as one replace
    // rather than setTab(...) + a second write so `tab` and `cal` land
    // together; `cal` is what makes the selection survive a refresh
    // (activeTab is seeded from the URL only at mount, so the state write
    // is still required — the URL alone would not switch the pane).
    if (createdId) {
      setActiveTab("calendars");
      const next = new URLSearchParams(searchParams.toString());
      next.set("tab", "calendars");
      next.set("cal", createdId);
      router.replace(`/dashboard/${calendarId}?${next.toString()}`, { scroll: false });
    }
    fetchDashboard();
  }

  async function handleSubscriptionChange(tier: string, billingPeriod: "monthly" | "yearly" = "monthly") {
    setSubscriptionLoading(true);
    try {
      if (tier === "starter") {
        // Downgrade to free — schedule Stripe cancel-at-period-end
        if (!confirm("Switching to Free will cancel your subscription at the end of the current billing period. Continue?")) {
          setSubscriptionLoading(false);
          return;
        }
        await Parse.Cloud.run("cancelOrgSubscription", { calendarId });
        setShowSubscription(false);
        fetchDashboard();
      } else {
        // Paid upgrade — open Stripe Checkout
        const result = await Parse.Cloud.run("createOrgSubscriptionCheckout", {
          calendarId,
          tier,
          billingPeriod,
          returnUrl: `${window.location.origin}/dashboard/${calendarId}`,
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

  async function handleCancelSubscription() {
    if (!confirm("Are you sure you want to cancel your subscription? You will be downgraded to the Free plan at the end of your current billing period.")) return;
    setSubscriptionLoading(true);
    try {
      const result = await Parse.Cloud.run("cancelOrgSubscription", { calendarId });
      if (result.cancelAt) setCancelAt(result.cancelAt);
      fetchDashboard();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to cancel";
      alert(message);
    } finally {
      setSubscriptionLoading(false);
    }
  }

  async function handleLogout() {
    try {
      await Parse.User.logOut();
    } catch {
      // ignore
    }
    // Drop the cached dashboard so the next (possibly different) user never
    // flashes this owner's data before their own load completes.
    try { localStorage.removeItem(dashboardCacheKey); } catch { /* ignore */ }
    router.push("/dashboard");
  }

  async function handleRegenerate(targetCalendarId: string) {
    try {
      await Parse.Cloud.run("generateCalendarPlansForOne", {
        calendarId: targetCalendarId,
        count: 3,
      });
      // Wait a moment for background generation
      setTimeout(() => {
        fetchDashboard();
      }, 3000);
    } catch (err) {
      console.error("Regenerate failed:", err);
    }
  }
  // handleRegenerate is kept wired for the calendar edit surface; referenced
  // here so the Calendars place can grow a Regenerate affordance without
  // re-plumbing. (PlansManager owns suggestions today.)
  void handleRegenerate;

  // Notification preferences. A convenience for signed-in users; the tokenized
  // /unsubscribe link in every email stays the compliance mechanism, because
  // CAN-SPAM opt-out cannot require an account.
  const [notifPrefs, setNotifPrefs] = useState<{ ownerDrip: boolean; chatDigest: boolean } | null>(null);
  const [notifSaving, setNotifSaving] = useState<string | null>(null);
  const [notifError, setNotifError] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab !== "settings") return;
    if (notifPrefs) return;
    Parse.Cloud.run("getMyNotificationPrefs")
      .then((r: { ownerDrip: boolean; chatDigest: boolean }) => setNotifPrefs(r))
      .catch(() => setNotifPrefs(null));
  }, [activeTab, notifPrefs]);

  const updateNotifPref = useCallback(
    async (key: "ownerDrip" | "chatDigest", value: boolean) => {
      if (!notifPrefs) return;
      const prev = notifPrefs;
      setNotifPrefs({ ...notifPrefs, [key]: value }); // optimistic
      setNotifSaving(key);
      setNotifError(null);
      try {
        const r = await Parse.Cloud.run("setMyNotificationPrefs", { [key]: value });
        setNotifPrefs(r as { ownerDrip: boolean; chatDigest: boolean });
      } catch (e) {
        // Roll back, or the switch silently lies about what the server holds.
        setNotifPrefs(prev);
        setNotifError(e instanceof Error ? e.message : "Could not save that.");
      } finally {
        setNotifSaving(null);
      }
    },
    [notifPrefs]
  );

  // Follower plan texts (server: follower-plan-texts.js). A Pro setting, off
  // by default: on a Free calendar the switch opens the upgrade instead, the
  // way New calendar does at the calendar limit.
  const [planTextsSaving, setPlanTextsSaving] = useState(false);
  const [planTextsError, setPlanTextsError] = useState<string | null>(null);
  const setFollowerPlanTexts = useCallback(
    async (value: boolean) => {
      if (value && !isPaidTier) { setShowSubscription(true); return; }
      setPlanTextsSaving(true);
      setPlanTextsError(null);
      try {
        await Parse.Cloud.run("updateOrganization", { calendarId, followerPlanTexts: value });
        setDashboard((d) => d ? { ...d, followerPlanTextsSetting: value, followerPlanTexts: value && isPaidTier } : d);
      } catch (e) {
        setPlanTextsError(e instanceof Error ? e.message : "Could not save that.");
      } finally {
        setPlanTextsSaving(false);
      }
    },
    [calendarId, isPaidTier]
  );

  const handleInviteCoHost = useCallback(
    async (email: string, name: string, scope: { all: boolean; ids: string[] }) => {
      await Parse.Cloud.run("inviteCoHost", {
        calendarId,
        email,
        name,
        ...(scope.all ? {} : { calendarIds: scope.ids }),
      });
      fetchDashboard();
    },
    [calendarId, fetchDashboard],
  );

  async function handleSaveScope() {
    if (!editScopeFor) return;
    if (!editScopeAll && editScopeIds.length === 0) {
      alert("Pick at least one calendar, or choose All Calendars.");
      return;
    }
    setSavingScope(true);
    try {
      await Parse.Cloud.run("setCoHostScope", {
        orgId: calendarId,
        ...(editScopeFor.userId ? { userId: editScopeFor.userId } : { email: editScopeFor.email }),
        allCalendars: editScopeAll,
        calendarIds: editScopeAll ? [] : editScopeIds,
      });
      setEditScopeFor(null);
      await fetchDashboard();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to update scope";
      alert(message);
    } finally {
      setSavingScope(false);
    }
  }

  // ── NEEDS YOU / Community mutation handlers ──

  const approveHostRequest = useCallback(
    async (req: OrgDashboard["hostRequests"][number]) => {
      try {
        await Parse.Cloud.run("approveHostRequest", { calendarPlanId: req.planId });
        setDashboard((d) => d ? { ...d, hostRequests: d.hostRequests.filter((r) => r.planId !== req.planId) } : d);
      } catch (err) {
        console.error("Failed to approve:", err);
      }
    },
    [],
  );

  const declineHostRequest = useCallback(
    async (req: OrgDashboard["hostRequests"][number]) => {
      try {
        await Parse.Cloud.run("declineHostRequest", { calendarPlanId: req.planId });
        setDashboard((d) => d ? { ...d, hostRequests: d.hostRequests.filter((r) => r.planId !== req.planId) } : d);
      } catch (err) {
        console.error("Failed to decline:", err);
      }
    },
    [],
  );

  const editHostRequest = useCallback(
    (req: OrgDashboard["hostRequests"][number]) => {
      const d = req.requestedDate ? new Date(req.requestedDate) : null;
      const pad = (n: number) => String(n).padStart(2, "0");
      setCreatePlanPrefill({
        title: req.title,
        description: req.description || "",
        venue: req.requestedVenue ? { name: req.requestedVenue.name, address: req.requestedVenue.address, placeId: req.requestedVenue.placeId ?? null } : null,
        date: d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : "",
        time: d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "",
        capacity: req.requestedCapacity != null ? String(req.requestedCapacity) : "",
        imageUrl: req.image || null,
        requireApproval: req.requestedRequireApproval,
        requestedP2p: req.requestedP2p ?? null,
        requesterName: req.requesterName,
      });
      setEditingHostRequestId(req.planId);
      setEditingHostRequestCalendarId(req.calendarId);
      setShowCreatePlanModal(true);
    },
    [],
  );

  const approveRsvpRequest = useCallback(
    async (req: OrgDashboard["pendingRsvpRequests"][number]) => {
      try {
        await Parse.Cloud.run("approveRsvpRequest", { notificationId: req.notificationId });
        setDashboard((d) => d ? { ...d, pendingRsvpRequests: d.pendingRsvpRequests.filter((r) => r.notificationId !== req.notificationId) } : d);
      } catch (err) {
        console.error("Failed to approve:", err);
      }
    },
    [],
  );

  const declineRsvpRequest = useCallback(
    async (req: OrgDashboard["pendingRsvpRequests"][number]) => {
      try {
        await Parse.Cloud.run("declineRsvpRequest", { notificationId: req.notificationId });
        setDashboard((d) => d ? { ...d, pendingRsvpRequests: d.pendingRsvpRequests.filter((r) => r.notificationId !== req.notificationId) } : d);
      } catch (err) {
        console.error("Failed to decline:", err);
      }
    },
    [],
  );

  const approveFollower = useCallback(
    async (pf: OrgDashboard["pendingFollowers"][number]) => {
      try {
        await Parse.Cloud.run("approveFollowerRequest", {
          calendarId: pf.calendarId || calendarId,
          membershipId: pf.membershipId,
        });
        setDashboard((d) => d ? {
          ...d,
          pendingFollowers: d.pendingFollowers.filter((x) => x.membershipId !== pf.membershipId),
          pendingFollowerCount: d.pendingFollowerCount - 1,
          followers: [...d.followers, { membershipId: pf.membershipId, objectId: pf.objectId, name: pf.name, phone: pf.phone, calendarId: pf.calendarId, calendarName: pf.calendarName, joinedAt: new Date().toISOString() }],
          followerCount: d.followerCount + 1,
          calendars: d.calendars.map((c) => c.objectId === pf.calendarId ? { ...c, pendingFollowerCount: Math.max(0, c.pendingFollowerCount - 1) } : c),
        } : d);
        setToast("Follower approved!");
        setTimeout(() => setToast(null), 2000);
      } catch (err) {
        console.error("Failed to approve follower:", err);
        alert(err instanceof Error ? err.message : "Failed to approve.");
      }
    },
    [calendarId],
  );

  const rejectFollower = useCallback(
    async (pf: OrgDashboard["pendingFollowers"][number]) => {
      try {
        await Parse.Cloud.run("rejectFollowerRequest", {
          calendarId: pf.calendarId || calendarId,
          membershipId: pf.membershipId,
        });
        setDashboard((d) => d ? {
          ...d,
          pendingFollowers: d.pendingFollowers.filter((x) => x.membershipId !== pf.membershipId),
          pendingFollowerCount: d.pendingFollowerCount - 1,
          calendars: d.calendars.map((c) => c.objectId === pf.calendarId ? { ...c, pendingFollowerCount: Math.max(0, c.pendingFollowerCount - 1) } : c),
        } : d);
        setToast("Request rejected.");
        setTimeout(() => setToast(null), 2000);
      } catch (err) {
        console.error("Failed to reject follower:", err);
      }
    },
    [calendarId],
  );

  // Nudge — host-authored re-engagement text to one follower, composed in
  // NudgeModal and delivered server-side (nudgeFollower). nudgedIds only marks
  // rows nudged this session; the durable record lives on the membership row.
  const [nudgeFor, setNudgeFor] =
    useState<OrgDashboard["followers"][number][] | null>(null);
  // Caller-authored default message. Set by the Home prompt cards (host ask /
  // re-engagement invite); null means NudgeModal writes its own draft.
  const [nudgeDraft, setNudgeDraft] = useState<string | null>(null);
  // Set only by the host-ask card: the idea the ask is about, so the send also
  // records a durable invite on the follower's /me page.
  const [nudgeIdeaId, setNudgeIdeaId] = useState<string | null>(null);
  const [nudgedIds, setNudgedIds] = useState<Set<string>>(new Set());
  const handleNudgeSent = useCallback(
    (membershipIds: string[], toastText: string, scheduledFor?: string | null) => {
      setNudgedIds((prev) => {
        const next = new Set(prev);
        for (const id of membershipIds) next.add(id);
        return next;
      });
      // Mark the rows now, the way a reload would via getOrgDashboard: queued
      // for 9 AM (quiet hours) → nudgeScheduledFor; sent → lastNudgedAt, which
      // starts the 7-day cooldown.
      if (membershipIds.length) {
        const ids = new Set(membershipIds);
        const sentAt = new Date().toISOString();
        setDashboard((d) =>
          d
            ? {
                ...d,
                followers: d.followers.map((f) =>
                  ids.has(f.membershipId)
                    ? scheduledFor
                      ? { ...f, nudgeScheduledFor: scheduledFor }
                      : { ...f, lastNudgedAt: sentAt }
                    : f,
                ),
              }
            : d,
        );
      }
      setToast(toastText);
      setTimeout(() => setToast(null), 2500);
    },
    [],
  );

  // Series hosts — "Host a series" on a Community-tab follower row hands them
  // a recurring plan (SERIES_HOST_DESIGN_SPEC.md). The series list drives the
  // "Invited" collapse and the Starter one-series-host limit prompt.
  const [seriesHostFor, setSeriesHostFor] =
    useState<OrgDashboard["followers"][number] | null>(null);
  const [calendarSeries, setCalendarSeries] = useState<SeriesSummary[]>([]);
  const [seriesInvitedIds, setSeriesInvitedIds] = useState<Set<string>>(new Set());
  const refreshCalendarSeries = useCallback(async () => {
    try {
      const r = (await Parse.Cloud.run("getCalendarPlanSeries", { calendarId })) as { series: SeriesSummary[] };
      setCalendarSeries(r.series || []);
      setSeriesInvitedIds((prev) => {
        const next = new Set(prev);
        for (const s of r.series || []) if (seriesCountsTowardLimit(s) && s.host) next.add(s.host.id);
        return next;
      });
    } catch (err) {
      console.warn("[Dashboard] getCalendarPlanSeries failed:", err);
    }
  }, [calendarId]);
  useEffect(() => {
    if (activeTab === "community" && dashboard) void refreshCalendarSeries();
  }, [activeTab, dashboard, refreshCalendarSeries]);
  const seriesLimit: SeriesLimit | null = (() => {
    if (!dashboard || dashboard.tier !== "starter") return null;
    const running = calendarSeries.find(seriesCountsTowardLimit);
    return running ? { title: running.title, hostName: running.host?.name || "its host" } : null;
  })();
  const canHostSeries = Boolean(
    dashboard && (dashboard.isOwner || dashboard.calendars.some((c) => c.role === "Host")),
  );

  // Peer-to-peer payments intro, per account: the server says whether it's
  // due (once a month until they first collect on a plan). Shown a moment
  // after the dashboard settles, never over another modal. `?p2pIntro=1`
  // shows it regardless (for a demo or a support thread).
  const [showP2pIntro, setShowP2pIntro] = useState(false);
  const [p2pIntroDue, setP2pIntroDue] = useState(false);
  const p2pIntroShown = useRef(false);
  const [showPromote, setShowPromote] = useState(false);
  const promoteShown = useRef(false);
  const anotherModalOpen = showCreatePlanModal || showSubscription || showAddCalendar || showPhoneModal || showPromote || Boolean(nudgeFor?.length);

  // "Get your first 10 followers" share kit, for the owner of a calendar
  // still under PROMOTE_GOAL followers. Snoozed per org in localStorage
  // (3 days on dismiss, 7 after a share); `?promote=1` — the welcome email's
  // link — opens it regardless. Never over another modal or the P2P intro,
  // and it goes first: a calendar with no followers has no one to collect from.
  useEffect(() => {
    if (!dashboard?.isOwner || promoteShown.current) return;
    if (anotherModalOpen || showP2pIntro) return;
    let forced = false;
    try { forced = new URLSearchParams(window.location.search).get("promote") === "1"; } catch { /* no window */ }
    if (!forced && (dashboard.followerCount >= PROMOTE_GOAL || promotePromptSnoozed(dashboard.objectId))) return;
    const t = setTimeout(() => {
      promoteShown.current = true;
      setShowPromote(true);
    }, forced ? 400 : 1200);
    return () => clearTimeout(t);
  }, [dashboard, anotherModalOpen, showP2pIntro]);
  useEffect(() => {
    if (!canHostSeries) return;
    let forced = false;
    try { forced = new URLSearchParams(window.location.search).get("p2pIntro") === "1"; } catch { /* no window */ }
    if (forced) { setP2pIntroDue(true); return; }
    let cancelled = false;
    Parse.Cloud.run("getP2pIntro", {})
      .then((r: { show?: boolean }) => { if (!cancelled && r?.show) setP2pIntroDue(true); })
      .catch(() => { /* not shown is fine */ });
    return () => { cancelled = true; };
  }, [canHostSeries]);
  useEffect(() => {
    if (!p2pIntroDue || anotherModalOpen || p2pIntroShown.current) return;
    // Let the promote prompt have this visit when it's due.
    if (promoteShown.current === false && dashboard?.isOwner && dashboard.followerCount < PROMOTE_GOAL && !promotePromptSnoozed(dashboard.objectId)) return;
    const t = setTimeout(() => {
      p2pIntroShown.current = true;
      setShowP2pIntro(true);
      Parse.Cloud.run("markP2pIntroSeen", {}).catch(() => {});
    }, 1200);
    return () => clearTimeout(t);
  }, [p2pIntroDue, anotherModalOpen, dashboard]);

  // Home NEEDS YOU prompt cards. Both open the same composer the Community
  // tab uses; the server addresses the send by the membership id it handed
  // back, so these are real followers, not synthesized rows.
  const hostFirstName = useCallback(
    () =>
      String(user?.get("full_name") || user?.get("name") || "")
        .trim()
        .split(/\s+/)[0] || "",
    [user],
  );

  const promptFollower = useCallback(
    (
      person: { name: string; phone: string | null; membership_id: string },
      calendarId: string,
    ): OrgDashboard["followers"][number] => ({
      membershipId: person.membership_id,
      objectId: null,
      name: person.name,
      phone: person.phone,
      calendarId,
      calendarName:
        dashboard?.calendars.find((c) => c.objectId === calendarId)?.name || null,
      joinedAt: new Date().toISOString(),
    }),
    [dashboard],
  );

  const handleNudgeToHost = useCallback(
    (
      hc: NonNullable<OrgDashboardCalendar["host_candidate"]>,
      calId: string,
    ) => {
      if (!isPaidTier) { setShowSubscription(true); return; }
      if (!dashboard) return;
      const cal = dashboard.calendars.find((c) => c.objectId === calId);
      const first = hc.candidate_user.name.trim().split(/\s+/)[0] || "there";
      const me = hostFirstName();
      const senderName = senderNameFor(dashboard, calId);
      const from = me ? `it's ${me} from ${senderName}` : `it's ${senderName}`;
      const link = cal?.shareId
        ? ` Claim it here: https://www.os.joinleaf.com/org/${cal.shareId}?idea=${hc.idea.objectId}`
        : "";
      setNudgeDraft(
        `Hey ${first}, ${from}. Would you host "${tidyTitle(hc.idea.title)}"? It's really easy, for most plans you just show up and keep the group chat going.${link}`,
      );
      setNudgeIdeaId(hc.idea.objectId);
      setNudgeFor([promptFollower(hc.candidate_user, calId)]);
    },
    [dashboard, isPaidTier, hostFirstName, promptFollower],
  );

  const handleReengagementEdit = useCallback(
    (
      re: NonNullable<OrgDashboardCalendar["reengagement"]>,
      calId: string,
    ) => {
      if (!isPaidTier) { setShowSubscription(true); return; }
      if (!dashboard) return;
      const cal = dashboard.calendars.find((c) => c.objectId === calId);
      const first = re.target_user.name.trim().split(/\s+/)[0] || "there";
      const me = hostFirstName();
      const senderName = senderNameFor(dashboard, calId);
      const from = me ? `it's ${me} from ${senderName}` : `it's ${senderName}`;
      const day = formatPlanDay(re.plan.date, re.plan.timezone);
      const link = cal?.shareId
        ? ` https://www.os.joinleaf.com/org/${cal.shareId}`
        : "";
      setNudgeDraft(
        `Hey ${first}, ${from}. We've got ${tidyTitle(re.plan.title)}${day ? ` on ${day}` : ""} and I'd love for you to come to this one.${link}`,
      );
      setNudgeIdeaId(null);
      setNudgeFor([promptFollower(re.target_user, calId)]);
    },
    [dashboard, isPaidTier, hostFirstName, promptFollower],
  );

  // Cross-promotion: Add / Skip an incoming share. The row leaves the list
  // optimistically; an Add offers the one-tap partnership next.
  const handleDecidePromotion = useCallback(
    async (promo: PlanPromotionRow, accept: boolean) => {
      setDashboard((d) =>
        d
          ? { ...d, incoming_promotions: (d.incoming_promotions ?? []).filter((p) => p.promotion_id !== promo.promotion_id) }
          : d,
      );
      try {
        await Parse.Cloud.run("decidePlanPromotion", { promotionId: promo.promotion_id, accept });
        track("cross_promo_decided", { promotionId: promo.promotion_id, accept }, calendarId);
        setToast(
          accept
            ? `Added ${promo.plan.title} to ${promo.target_calendar?.name ?? "your calendar"}`
            : `Skipped ${promo.plan.title}`,
        );
        setTimeout(() => setToast(null), 3000);
        if (accept && promo.source_calendar) {
          setPartnerPrompt({ promotionId: promo.promotion_id, sourceName: promo.source_calendar.name });
        }
      } catch (err) {
        setToast(err instanceof Error ? err.message : "Something went wrong");
        setTimeout(() => setToast(null), 3000);
        setDashboard((d) =>
          d ? { ...d, incoming_promotions: [promo, ...(d.incoming_promotions ?? [])] } : d,
        );
      }
    },
    [calendarId],
  );

  const removeFollower = useCallback(
    async (f: OrgDashboard["followers"][number]) => {
      if (!confirm(`Remove ${f.name} as a follower?`)) return;
      try {
        await Parse.Cloud.run("removeFollower", {
          membershipId: f.membershipId,
          calendarId,
        });
        setDashboard((d) =>
          d ? { ...d, followers: d.followers.filter((x) => x.membershipId !== f.membershipId), followerCount: d.followerCount - 1 } : d
        );
      } catch (err) {
        console.error("Failed to remove follower:", err);
      }
    },
    [calendarId],
  );

  const removeMember = useCallback(
    async (m: OrgDashboard["members"][number]) => {
      if (!confirm(`Remove ${m.name} from this calendar?`)) return;
      try {
        if (m.status === "Host") {
          await Parse.Cloud.run("removeCoHost", {
            orgId: calendarId,
            ...(m.objectId ? { userId: m.objectId } : { email: m.email }),
          });
        } else if (m.membershipId) {
          await Parse.Cloud.run("removeMember", {
            membershipId: m.membershipId,
            calendarId,
          });
        }
        fetchDashboard();
      } catch (err) {
        console.error("Failed to remove member:", err);
        alert(err instanceof Error ? err.message : "Failed to remove user.");
      }
    },
    [calendarId, fetchDashboard],
  );

  const openEditScope = useCallback((m: OrgDashboard["members"][number]) => {
    const all = m.scope?.allCalendars ?? true;
    const ids = m.scope?.calendars.map((c) => c.id) ?? [];
    setEditScopeFor({
      name: m.name,
      userId: m.objectId,
      email: m.email,
    });
    setEditScopeAll(all);
    setEditScopeIds(all ? [] : ids);
  }, []);

  const openNewPlan = useCallback((prefillDate?: string) => {
    setCreatePlanPrefill(prefillDate ? { date: prefillDate } : null);
    setShowCreatePlanModal(true);
  }, []);

  const goCommunity = useCallback(
    (segment?: CommunitySegment) => {
      setCommunitySegment(segment);
      setCommunityNonce((n) => n + 1);
      setTab("community");
    },
    [setTab],
  );

  // ── Auth gate ──

  // This is what the server renders — `authChecked` can only flip in an effect,
  // so the SSR response for this route is always this branch. Painting the real
  // chrome here means the hydration swap fills text into boxes that already
  // exist instead of replacing a centered spinner with a full page.
  if (!authChecked) {
    return <DashboardSkeleton />;
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6">
        <div className="max-w-sm w-full text-center">
          <h1 className="text-2xl font-light tracking-tight mb-2">Sign in to continue</h1>
          {/* Google blocks its sign-in inside the app's web view; the app signs
              this page in through its link, so a miss there means reopening. */}
          {inApp ? (
            <p className="text-sm text-zinc-500">Go back and open the calendar again.</p>
          ) : (
            <>
              <p className="text-sm text-zinc-500 mb-8">You need to sign in to access the dashboard.</p>
              <GoogleSignInButton onSignIn={(u) => setUser(u)} onError={(err) => console.error(err)} />
            </>
          )}
        </div>
      </div>
    );
  }

  // Only reached on a cold load (no cached dashboard in localStorage) — the
  // cache-hydrate effect clears `loading` synchronously when there is one.
  if (loading) {
    return <DashboardSkeleton />;
  }

  if (error || !dashboard) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6">
        <p className="text-zinc-500 mb-4">{error || "Organization not found."}</p>
        <Link href="/dashboard" className="text-sm underline">Back to Dashboard</Link>
      </div>
    );
  }

  // `growth` is the retired Social tier — existing subscribers still carry it
  // in the DB until the server-side migration runs, so treat them as Pro.
  // Same value as `isPaidTier` above, re-bound here where `dashboard` is
  // known non-null so the render body reads naturally.
  const isPaid = isPaidTier;
  const tierLabel = dashboard.tier === "concierge" ? "Concierge" : isPaid ? "Pro" : "Free";

  const rsvpIndex = buildRsvpCountIndex(dashboard.rsvps);
  const neverRsvpdCount = dashboard.followers.filter(
    (f) => rsvpCountForPerson(rsvpIndex, f, f.calendarId) === 0,
  ).length;

  // Mirrors HomeTab's NEEDS YOU rows: the four actionable queues plus the
  // never-RSVP'd nudge row, so the sidebar badge matches the section.
  const changeRequestCount = dashboard.calendars.reduce(
    (n, c) => n + (c.activePlans ?? []).filter((p) => p.changeRequest).length,
    0,
  );
  const needsYouCount =
    dashboard.hostRequests.length +
    dashboard.pendingRsvpRequests.length +
    dashboard.pendingFollowers.length +
    eventApprovals.length +
    paymentsToConfirm.length +
    changeRequestCount +
    (dashboard.incoming_promotions?.length ?? 0) +
    (neverRsvpdCount > 0 ? 1 : 0);

  // ── Shared fragments ──

  // Concierge entry card — shown at the top of Home for concierge orgs. The
  // chat drawer is the canonical surface (menu selection, messages); this just
  // opens it.
  const conciergeEntryCard = dashboard.tier === "concierge" ? (
    <button
      onClick={() => setShowConciergeChat(true)}
      className="w-full text-left relative overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 px-5 py-4 flex items-center gap-4 hover:bg-zinc-900 transition-colors"
    >
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-16 -right-12 h-40 w-40 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />
      </div>
      <div className="relative w-10 h-10 rounded-full bg-white/10 flex items-center justify-center overflow-hidden shrink-0">
        {dashboard.conciergePersona?.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={dashboard.conciergePersona.avatarUrl}
            alt={dashboard.conciergePersona.name}
            className="w-full h-full object-cover"
          />
        ) : (
          <Sparkles className="w-5 h-5 text-emerald-400" />
        )}
      </div>
      <div className="relative min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-white">
          {pendingMenu
            ? `Your ${pendingMenu.month ? new Date(`${pendingMenu.month}-01T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : "new"} menu is ready`
            : "Your concierge"}
        </h3>
        <p className="text-xs text-zinc-400 truncate">
          {pendingMenu
            ? "Tap to pick the event you'd like us to run."
            : "Message your concierge — ideas, questions, dates."}
        </p>
      </div>
      {conciergeUnread > 0 && (
        <span className="relative shrink-0 bg-emerald-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full leading-none">
          {conciergeUnread}
        </span>
      )}
      <MessageCircle className="relative w-5 h-5 text-zinc-500 shrink-0" />
    </button>
  ) : null;

  const homeTopSlot = (
    <div className="space-y-3 mb-4 empty:mb-0 empty:hidden">
      {conciergeEntryCard}
      {!leafAppConnected && !inApp && (
        <div className="flex items-center gap-3 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl">
          <Smartphone className="w-4 h-4 text-amber-600 shrink-0" />
          <p className="text-xs text-amber-800 flex-1">
            <span className="font-medium">Connect to Leaf app</span> to manage plans, chat with attendees, and get RSVP notifications.
          </p>
          <button
            onClick={() => setShowPhoneModal(true)}
            className="text-xs font-medium text-amber-700 hover:text-amber-900 underline shrink-0"
          >
            Connect now
          </button>
        </div>
      )}
      {phoneJustVerified && leafAppConnected && (
        <div className="flex items-center gap-3 px-4 py-3 bg-green-50 border border-green-300 rounded-xl">
          <Check className="w-4 h-4 text-emerald-700 shrink-0" />
          <p className="text-xs text-emerald-800 flex-1">
            <span className="font-medium">Connected to Leaf app</span>
          </p>
          <button
            onClick={() => setPhoneJustVerified(false)}
            className="text-xs text-emerald-700 hover:text-emerald-800 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      {dashboard.rsvpLimit !== null && dashboard.rsvpsThisMonth >= 40 && (
        <div className={`border rounded-xl p-4 flex items-start gap-3 ${
          dashboard.rsvpsThisMonth >= dashboard.rsvpLimit
            ? "border-red-200 bg-red-50"
            : "border-amber-200 bg-amber-50"
        }`}>
          <div className="flex-1">
            <p className={`text-sm font-medium ${
              dashboard.rsvpsThisMonth >= dashboard.rsvpLimit ? "text-red-900" : "text-amber-900"
            }`}>
              {dashboard.rsvpsThisMonth >= dashboard.rsvpLimit
                ? "You've hit this month's RSVP limit."
                : "You're near this month's RSVP limit."}
            </p>
            <p className={`text-xs mt-0.5 ${
              dashboard.rsvpsThisMonth >= dashboard.rsvpLimit ? "text-red-700" : "text-amber-700"
            }`}>
              {dashboard.rsvpsThisMonth}/{dashboard.rsvpLimit} RSVPs used. Upgrade to Pro for unlimited — resets on the 1st.
            </p>
          </div>
          <button
            onClick={() => setShowSubscription(true)}
            className="bg-zinc-900 text-white px-3 py-1.5 text-xs font-semibold rounded-full hover:bg-zinc-800 transition-colors shrink-0"
          >
            Upgrade
          </button>
        </div>
      )}
    </div>
  );

  const lockedPanel = (label: string) => (
    <div className="border border-zinc-200 rounded-xl p-10 text-center">
      <Lock className="w-5 h-5 text-zinc-300 mx-auto mb-3" />
      <p className="text-sm font-medium text-zinc-900 mb-1">{label} is a Pro feature</p>
      <p className="text-xs text-zinc-500 mb-4">
        Upgrade to unlock analytics, the marketplace, and unlimited RSVPs.
      </p>
      <button
        onClick={() => setShowSubscription(true)}
        className="px-5 py-2.5 bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors"
      >
        Upgrade
      </button>
    </div>
  );

  // ── Render ──

  function addCalendarOrUpgrade() {
    const atLimit = !!(dashboard!.calendarLimit && dashboard!.calendars.length >= dashboard!.calendarLimit);
    if (atLimit) setShowSubscription(true);
    else setShowAddCalendar(true);
  }

  // The calendar the Calendars tab has open (same pick as the tab body).
  const calendarsCal =
    dashboard.calendars.find((c) => c.objectId === calendarsSelectedId) ||
    dashboard.calendars.find((c) => c.isConciergeServiced) ||
    dashboard.calendars.find((c) => c.isPrimary) ||
    dashboard.calendars[0] ||
    null;
  const mobileCalendarsCal = activeTab === "calendars" ? calendarsCal : null;

  const sidebarProps: DashboardSidebarProps = {
    orgName: dashboard.name,
    tierLabel: tierLabel,
    logoUrl: dashboard.profilePhoto,
    activeTab: activeTab,
    needsYouCount: needsYouCount,
    inboxUnread: inboxUnread,
    calendars: dashboard.calendars,
    selectedCalendarId: calendarsSelectedId ||
      dashboard.calendars.find((c) => c.isPrimary)?.objectId ||
      null,
    isOwner: dashboard.isOwner,
    onNavigate: setTab,
    onSelectCalendar: (id) => {
      setCalendarsSelectedId(id);
      setTab("calendars");
    },
    onAddCalendar: addCalendarOrUpgrade,
    onLogout: handleLogout,
  };

  const inviteDefaultCalendarId =
    dashboard.calendars.find((c) => c.objectId === dashboard.objectId)?.objectId ?? dashboard.calendars[0]?.objectId ?? dashboard.objectId;

  return (
    <div className="min-h-screen bg-white lg:flex">
      {/* Desktop sidebar */}
      <DashboardSidebar {...sidebarProps} />
      {/* Content column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Concierge state banner (renders only when relevant) */}
        <ConciergeDashboardBanner calendarId={calendarId} />

        {/* Mobile header. The Calendars tab swaps the org bar for the open
            calendar as the title (switcher) plus a + for a new plan. */}
        {mobileCalendarsCal ? (
          <CalendarsMobileTitle
            menu={<DashboardMobileMenu {...sidebarProps} dot={inboxUnread > 0} />}
            calendars={dashboard.calendars}
            selected={mobileCalendarsCal}
            onSelect={setCalendarsSelectedId}
            onAdd={dashboard.isOwner ? addCalendarOrUpgrade : undefined}
            onNewPlan={mobileCalendarsCal.isActive === false ? undefined : () => setCalendarsNewPlanNonce((n) => n + 1)}
          />
        ) : (
          <header className="lg:hidden border-b border-zinc-100 px-4 py-3.5 flex items-center gap-3">
            <DashboardMobileMenu {...sidebarProps} />
            {inApp ? (
              <div className="flex-1" />
            ) : dashboard.profilePhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={dashboard.profilePhoto}
                alt=""
                className="w-[30px] h-[30px] rounded-lg object-cover shrink-0"
              />
            ) : dashboard.friendMode?.enabled ? (
              <FriendModeIcon size={30} className="shrink-0" />
            ) : (
              <div className="w-[30px] h-[30px] rounded-lg bg-zinc-200 flex items-center justify-center shrink-0">
                <span className="text-xs font-semibold text-zinc-500">
                  {dashboard.name.charAt(0).toUpperCase()}
                </span>
              </div>
            )}
            {!inApp && (
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-zinc-900 truncate">
                  {dashboard.name}
                </p>
                <p className="text-[10px] text-zinc-400">{tierLabel} Plan · all calendars</p>
              </div>
            )}
            <Link
              href="/inbox"
              aria-label={`Inbox${inboxUnread > 0 ? ` (${inboxUnread} unread)` : ""}`}
              className="relative w-8 h-8 border border-zinc-200 rounded-[9px] flex items-center justify-center text-zinc-500"
            >
              <Mail className="w-4 h-4" />
              {inboxUnread > 0 && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500" />
              )}
            </Link>
          </header>
        )}

        <main className="flex-1 min-w-0">
          {/* ──────── FRIEND MODE CREW ──────── */}
          {activeTab === "crew" && selectedCrewId && (
            <div className="p-3 lg:p-6">
              <CrewEmbed>
                <CrewClient key={selectedCrewId} token={selectedCrewId} />
              </CrewEmbed>
            </div>
          )}
          {/* ──────── HOME ──────── */}
          {activeTab === "home" && (
            <HomeTab
              dashboard={dashboard}
              analytics={analytics}
              publishBanner={publishBanner}
              topSlot={homeTopSlot}
              onNewPlan={openNewPlan}
              onOpenPlan={(plan) => setSelectedActivePlan(plan)}
              onGoCommunity={goCommunity}
              onApproveHostRequest={approveHostRequest}
              onDeclineHostRequest={declineHostRequest}
              onEditHostRequest={editHostRequest}
              onApproveRsvp={approveRsvpRequest}
              onDeclineRsvp={declineRsvpRequest}
              onApproveFollower={approveFollower}
              onRejectFollower={rejectFollower}
              onNudgeToHost={handleNudgeToHost}
              onReengagementEdit={handleReengagementEdit}
              onDecidePromotion={handleDecidePromotion}
              onSharePlan={(plan) => setSharePlan({ eventGroupId: plan.objectId, title: plan.title })}
              nudgedIds={nudgedIds}
              isPaidTier={isPaidTier}
              eventApprovalsCount={eventApprovals.length}
              eventApprovalsHref={`/dashboard/${calendarId}/calendars/${calendarId}/edit`}
              paymentsToConfirm={paymentsToConfirm}
              confirmingPayment={confirmingPayment}
              onConfirmPayment={confirmPayment}
            />
          )}
          {/* ──────── CALENDARS ──────── */}
          {activeTab === "calendars" && (() => {
            if (!calendarsCal) return null;
            const cal = calendarsCal;
            const inactive = cal.isActive === false;
            const copyCalLink = () => {
              const url = `${window.location.origin}/org/${cal.shareId}`;
              navigator.clipboard.writeText(url);
              setToast("Link copied!");
              setTimeout(() => setToast(null), 2000);
            };
            // Phones: the header's buttons collapse into the ⋯ by the plan tabs.
            const editHref = `/dashboard/${calendarId}/calendars/${cal.objectId}/edit`;
            const mobileActions: CalendarAction[] = inactive
              ? [
                  { label: "Reactivate", onSelect: () => setShowSubscription(true) },
                  { label: "Edit calendar", href: editHref },
                ]
              : [
                  ...(cal.isConciergeServiced
                    ? [{ label: "Concierge", onSelect: () => setShowConciergeChat(true), badge: conciergeUnread }]
                    : []),
                  { label: "Copy link", onSelect: copyCalLink },
                  { label: "View public page", href: `/org/${cal.shareId}`, external: true },
                  { label: "Promote", href: `/org/${cal.shareId}/promote?org=${calendarId}` },
                  { label: "Edit calendar", href: editHref },
                ];
            const mobileCaption = [
              cal.isPrimary ? "Primary" : null,
              cal.role === "Host" ? "Co-host" : null,
              cal.city || "No city set",
            ].filter(Boolean).join(" · ");
            return (
              <div>
                {/* Calendar header */}
                <div className="hidden lg:flex lg:flex-wrap px-8 py-5 border-b border-zinc-100 items-center gap-3">
                  {cal.calendarImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={cal.calendarImage} alt={cal.name} className="w-9 h-9 rounded-[9px] object-cover shrink-0" />
                  ) : (
                    <div className="w-9 h-9 rounded-[9px] bg-zinc-100 flex items-center justify-center shrink-0">
                      <Calendar className="w-4 h-4 text-zinc-300" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0 sm:min-w-[180px]">
                    <div className="flex items-center gap-2 sm:flex-wrap">
                      <a
                        href={`/org/${cal.shareId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`min-w-0 truncate sm:whitespace-normal text-[15px] sm:text-base lg:text-lg font-semibold tracking-[-0.01em] hover:underline ${inactive ? "text-zinc-400" : "text-zinc-900"}`}
                      >
                        {cal.name}
                      </a>
                      {cal.isPrimary && (
                        <span className="hidden sm:inline px-2 py-[3px] bg-zinc-100 text-zinc-600 rounded-[5px] text-[9px] font-semibold tracking-[0.1em] uppercase">
                          Primary
                        </span>
                      )}
                      {cal.role === "Host" && (
                        <span className="shrink-0 px-2 py-[3px] bg-emerald-50 text-emerald-700 rounded-[5px] text-[9px] font-semibold tracking-[0.1em] uppercase">
                          Co-host
                        </span>
                      )}
                      {inactive && (
                        <span className="shrink-0 px-2 py-[3px] bg-amber-100 text-amber-700 rounded-[5px] text-[9px] font-semibold tracking-[0.1em] uppercase">
                          Inactive
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 mt-0.5 truncate">
                      {/* Phones: Primary rides on the city line, not as a badge */}
                      {cal.isPrimary && <span className="sm:hidden">Primary · </span>}
                      {cal.city || "No city set"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 sm:flex-wrap">
                    {inactive ? (
                      <button
                        onClick={() => setShowSubscription(true)}
                        className="inline-flex items-center gap-1.5 h-9 px-4 bg-zinc-900 text-white rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors"
                      >
                        <Lock className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Upgrade to reactivate</span><span className="sm:hidden">Reactivate</span>
                      </button>
                    ) : (
                      <>
                        {cal.isConciergeServiced && (
                          <button
                            onClick={() => setShowConciergeChat(true)}
                            aria-label="Concierge"
                            className="relative inline-flex items-center justify-center gap-1.5 h-9 w-9 sm:w-auto sm:px-3.5 border border-zinc-200 text-zinc-600 rounded-full text-xs font-medium hover:border-zinc-300 transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Concierge</span>
                            {conciergeUnread > 0 && (
                              <span className="absolute -top-1.5 -right-1.5 bg-emerald-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full leading-none min-w-[16px] text-center">
                                {conciergeUnread}
                              </span>
                            )}
                          </button>
                        )}
                        <button
                          onClick={copyCalLink}
                          aria-label="Copy link"
                          className="inline-flex items-center justify-center gap-1.5 h-9 w-9 sm:w-auto sm:px-3.5 border border-zinc-200 text-zinc-600 rounded-full text-xs font-medium hover:border-zinc-300 transition-colors"
                        >
                          <Link2 className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Copy link</span>
                        </button>
                        <button
                          onClick={() => setEmbedCalId(embedCalId === cal.objectId ? null : cal.objectId)}
                          title="Get embed code"
                          className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 border border-zinc-200 text-zinc-600 rounded-full text-xs font-medium hover:border-zinc-300 transition-colors"
                        >
                          <Code className="w-3.5 h-3.5" /> Embed
                        </button>
                        <Link
                          href={`/org/${cal.shareId}/promote?org=${calendarId}`}
                          title="Promote — print flyers and door hangers"
                          className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 border border-zinc-200 text-zinc-600 rounded-full text-xs font-medium hover:border-emerald-300 hover:text-emerald-700 transition-colors"
                        >
                          <Megaphone className="w-3.5 h-3.5" /> Promote
                        </Link>
                        <Link
                          href={`/dashboard/${calendarId}/calendars/${cal.objectId}/edit`}
                          aria-label="Edit calendar"
                          className="inline-flex items-center justify-center gap-1.5 h-9 w-9 sm:w-auto sm:px-3.5 border border-zinc-200 text-zinc-600 rounded-full text-xs font-medium hover:border-zinc-300 transition-colors"
                        >
                          <Pencil className="w-3 h-3" /> <span className="hidden sm:inline">Edit</span>
                        </Link>
                      </>
                    )}
                  </div>
                </div>

                <div className="px-4 sm:px-6 lg:px-8 py-5 space-y-4">
                  {embedCalId === cal.objectId && (
                    <div className="border border-zinc-200 rounded-xl p-4">
                      <p className="text-[10px] font-semibold tracking-[0.14em] uppercase text-zinc-500 mb-2">Embed on your website</p>
                      <p className="text-xs text-zinc-500 mb-3">Copy this code and paste it into your website&apos;s HTML to show upcoming events.</p>
                      <div className="relative">
                        <pre className="bg-zinc-50 border border-zinc-200 rounded-lg p-3 pr-20 text-xs text-zinc-600 overflow-x-auto whitespace-pre-wrap break-all">{`<iframe src="${typeof window !== "undefined" ? window.location.origin : ""}/embed/${cal.shareId}" width="100%" height="400" frameborder="0" style="border:none;border-radius:12px;"></iframe>`}</pre>
                        <button
                          onClick={() => {
                            const snippet = `<iframe src="${window.location.origin}/embed/${cal.shareId}" width="100%" height="400" frameborder="0" style="border:none;border-radius:12px;"></iframe>`;
                            navigator.clipboard.writeText(snippet);
                            setToast("Embed code copied!");
                            setTimeout(() => setToast(null), 2000);
                          }}
                          className="absolute top-2 right-2 text-xs bg-zinc-900 text-white px-3 py-1.5 rounded-full hover:bg-zinc-800 transition-colors font-medium"
                        >
                          Copy
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <PlansManager
                      calendarId={cal.objectId}
                      orgId={calendarId}
                      canTextFriends
                      initialPrefill={managePlansCalId === cal.objectId ? managePlansPrefill : null}
                      returnTo={managePlansCalId === cal.objectId ? managePlansReturnTo : null}
                      newPlanNonce={calendarsNewPlanNonce}
                      mobileActions={<CalendarActionsMenu actions={mobileActions} caption={mobileCaption} />}
                    />
                  </div>
                </div>
              </div>
            );
          })()}

          {/* ──────── COMMUNITY ──────── */}
          {activeTab === "community" && (
            <CommunityTab
              key={`community-${communityNonce}`}
              dashboard={dashboard}
              initialSegment={communitySegment}
              onApproveFollower={approveFollower}
              onRejectFollower={rejectFollower}
              onRemoveFollower={removeFollower}
              onRemoveMember={removeMember}
              onEditScope={openEditScope}
              onInviteCoHost={handleInviteCoHost}
              onNudge={(f) => {
                // Pro feature — server enforces the same gate in nudgeFollower.
                if (isPaidTier) { setNudgeIdeaId(null); setNudgeFor([f]); }
                else setShowSubscription(true);
              }}
              onNudgeAll={(fs) => {
                if (isPaidTier) { setNudgeIdeaId(null); setNudgeFor(fs); }
                else setShowSubscription(true);
              }}
              nudgedIds={nudgedIds}
              onHostSeries={(f) => setSeriesHostFor(f)}
              seriesInvitedIds={seriesInvitedIds}
              canHostSeries={canHostSeries}
            />
          )}

          {/* ──────── GROW ──────── */}
          {activeTab === "grow" && (
            <div>
              <div className="px-4 sm:px-6 lg:px-8 pt-4 lg:pt-5">
                <h1 className="text-lg lg:text-xl font-semibold tracking-[-0.01em] text-zinc-900">
                  Grow
                </h1>
              </div>
              <div className="px-4 sm:px-6 lg:px-8 flex gap-6 border-b border-zinc-100 overflow-x-auto no-scrollbar">
                {GROW_SECTIONS.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setGrowSection(s.id)}
                    className={`py-3 text-[13px] font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${
                      growSection === s.id
                        ? "border-zinc-900 text-zinc-900"
                        : "border-transparent text-zinc-500 hover:text-zinc-700"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="px-4 sm:px-6 lg:px-8 py-5">
                {growSection === "performance" &&
                  (isPaid ? (
                    <GrowPerformance
                      analytics={analytics}
                      loading={analyticsLoading}
                      error={analyticsError}
                      range={analyticsRange}
                      onRangeChange={setAnalyticsRange}
                      onRetry={() => fetchAnalytics(analyticsRange)}
                      neverRsvpdCount={neverRsvpdCount}
                      rsvpWindowDays={rsvpWindowDays(dashboard)}
                      onNewPlan={() => openNewPlan()}
                      onGoCommunity={goCommunity}
                      allCharts={
                        <AnalyticsTab
                          analytics={analytics}
                          loading={analyticsLoading}
                          error={analyticsError}
                          range={analyticsRange}
                          onRangeChange={setAnalyticsRange}
                          calendars={dashboard.calendars}
                          calFilter={analyticsCalFilter}
                          onCalFilterChange={setAnalyticsCalFilter}
                          dismissedInsights={dismissedInsights}
                          onDismissInsight={dismissInsight}
                        />
                      }
                    />
                  ) : (
                    lockedPanel("Performance")
                  ))}

                {growSection === "marketplace" &&
                  (isPaid ? (
                    <MarketplaceTab
                      calendarId={calendarId}
                      city={dashboard.calendars.find((c) => c.objectId === calendarId)?.city}
                      prefetchedEvents={prefetchedMarketplace}
                      orgSettings={{
                        name: dashboard.name,
                        description: dashboard.description,
                        orgType: dashboard.orgType,
                        calendarDescription: dashboard.calendars.find((c) => c.objectId === calendarId)?.description || "",
                        blacklistCategories: dashboard.blacklistCategories,
                        excludeKeywords: dashboard.excludeKeywords,
                        daysOfWeek: dashboard.daysOfWeek,
                        preferredTimes: dashboard.preferredTimes,
                      } satisfies OrgSettings}
                      onAddEvent={(event: MarketplaceEvent) => {
                        // Gate: require Leaf app connection before creating plans
                        if (!leafAppConnected) {
                          setShowPhoneModal(true);
                          return;
                        }

                        // Use plan title/description when available (Yelp in recommended view)
                        const title = event.planTitle || event.title;
                        const description = event.planDescription || event.description;

                        // Build a suggested date from suggestedDays (find the next matching day)
                        let date = event.suggestedDate || "";
                        if (!date && event.suggestedDays?.length > 0) {
                          const dayMap: Record<string, number> = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };
                          const targetDay = dayMap[event.suggestedDays[0]];
                          if (targetDay !== undefined) {
                            const d = new Date();
                            const diff = (targetDay - d.getDay() + 7) % 7 || 7;
                            d.setDate(d.getDate() + diff);
                            date = d.toISOString().slice(0, 10);
                          }
                        }

                        // Build a suggested time from suggestedTimes
                        let time = event.suggestedTime || "";
                        if (!time && event.suggestedTimes?.length > 0) {
                          const timeMap: Record<string, string> = { morning: "10:00 AM", afternoon: "2:00 PM", evening: "7:00 PM", night: "9:00 PM" };
                          time = timeMap[event.suggestedTimes[0]] || "";
                        }

                        setCreatePlanPrefill({
                          title,
                          description,
                          venue: event.venue,
                          date,
                          time,
                          capacity: event.capacityMax?.toString() || "",
                          imageUrl: event.image,
                          coverSeed: event.id,
                          // The event IS the subject here — a "describe it"
                          // prompt bar would only offer to overwrite what was
                          // just picked.
                          hidePromptBar: true,
                          // A Ticketmaster listing: make it a plan that follows
                          // the event (createManualPlan re-reads it by id and
                          // takes the real date, venue and ticket link).
                          external: event.source === "ticketmaster_direct" && event.id.startsWith("tm-")
                            ? {
                                source: "ticketmaster",
                                sourceLabel: "Ticketmaster",
                                externalId: event.id.slice(3),
                                title,
                                description: description || null,
                                url: event.url,
                                imageUrl: event.image,
                                localDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
                                localTime: null,
                                timezone: null,
                                startUtc: null,
                                venue: event.venue ? { ...event.venue, city: null, lat: null, lng: null } : null,
                                priceMin: null,
                                priceMax: null,
                                isFree: false,
                                status: "scheduled",
                              }
                            : null,
                        });
                        setShowCreatePlanModal(true);
                      }}
                    />
                  ) : (
                    lockedPanel("Marketplace")
                  ))}

                {growSection === "invite" && (
                  <div className="space-y-8">
                    <InviteFriendsSection
                      key={`${invitePlan.id}-${invitePlan.nonce}`}
                      calendars={dashboard.calendars}
                      defaultCalendarId={inviteCalendarId || inviteDefaultCalendarId}
                      defaultPlanId={invitePlan.id}
                      onCalendarChange={setInviteCalendarId}
                    />
                    {/* Who was texted for the calendar picked above. */}
                    <div className="max-w-2xl">
                      <TextedFriendsCard key={inviteCalendarId || inviteDefaultCalendarId} calendarId={inviteCalendarId || inviteDefaultCalendarId} />
                    </div>
                  </div>
                )}

                {growSection === "collabs" && (
                  <CollabsSection
                    calendarId={calendarId}
                    onToast={(m) => { setToast(m); setTimeout(() => setToast(null), 3000); }}
                    onPartnerPrompt={(promotionId, sourceName) => setPartnerPrompt({ promotionId, sourceName })}
                    onSharePlan={() => {
                      // Soonest upcoming real plan across the org, else make one.
                      const next = dashboard.calendars
                        .flatMap((c) => c.activePlans ?? [])
                        .filter((p) => !p.isPoll && new Date(p.date).getTime() > Date.now())
                        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0];
                      if (next) setSharePlan({ eventGroupId: next.objectId, title: next.title });
                      else openNewPlan();
                    }}
                  />
                )}

                {growSection === "concierge" && (
                  <div className="space-y-6 max-w-3xl">
                    {dashboard.tier === "concierge" ? (
                      <>
                        {conciergeEntryCard}
                        <ConciergeEventReports calendarId={calendarId} />
                      </>
                    ) : (
                      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 p-6 shadow-xl shadow-black/40">
                        <div aria-hidden className="pointer-events-none absolute inset-0">
                          <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-zinc-950 to-black" />
                          <div className="absolute inset-0">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src="https://images.unsplash.com/photo-1545315003-c5ad6226c272?w=1600&q=70&auto=format&fit=crop"
                              alt=""
                              className="h-full w-full object-cover object-[center_30%] opacity-60"
                            />
                            <div className="absolute inset-0 bg-zinc-950/70" />
                            <div className="absolute inset-0 bg-black/40" />
                          </div>
                          <div className="absolute -top-24 -right-16 h-64 w-64 rounded-full bg-emerald-500/20 blur-3xl" />
                          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />
                        </div>
                        <div className="relative">
                          <div className="flex items-center justify-between gap-3 mb-2">
                            <h3 className="text-lg font-semibold tracking-tight text-white">We&apos;ll run your events for you</h3>
                            <span className="shrink-0 bg-emerald-500 text-black text-[9px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-full">New</span>
                          </div>
                          <p className="text-sm text-zinc-400 leading-relaxed mb-4">
                            Don&apos;t have time to plan, post, and show up? Bring on a dedicated host to run your calendar and host plans on behalf of your community. From $499/mo.
                          </p>
                          <ul className="space-y-2 mb-5 list-disc list-inside marker:text-emerald-500/60">
                            <li className="text-xs text-zinc-400 leading-relaxed"><strong className="text-zinc-100">Plans posted for you</strong> — your host drafts, schedules, and publishes plans to your calendar on a steady cadence.</li>
                            <li className="text-xs text-zinc-400 leading-relaxed"><strong className="text-zinc-100">Hosted on your behalf</strong> — a real person shows up, greets attendees, and represents your community at every gathering.</li>
                            <li className="text-xs text-zinc-400 leading-relaxed"><strong className="text-zinc-100">RSVP &amp; chat management</strong> — from approvals to day-of reminders, your host handles the back-and-forth so you don&apos;t have to.</li>
                          </ul>
                          <a href="https://calendar.app.google/NCUYc6LUKSiwLUa67" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-white text-black px-5 py-2.5 rounded-full text-xs font-bold uppercase tracking-widest hover:bg-zinc-200 transition-colors">
                            Book a demo
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ──────── SETTINGS (off-nav) ──────── */}
          {activeTab === "settings" && (
            <div>
              <div className="px-4 sm:px-6 lg:px-8 py-4 lg:py-5 border-b border-zinc-100 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] text-zinc-400 truncate">{dashboard.name}</p>
                  <h1 className="text-lg lg:text-xl font-semibold tracking-[-0.01em] text-zinc-900">
                    Settings
                  </h1>
                </div>
                <button
                  onClick={() => setTab("home")}
                  className="h-9 px-4 border border-zinc-200 text-zinc-600 rounded-full text-xs font-medium hover:border-zinc-300 transition-colors"
                >
                  Back to dashboard
                </button>
              </div>

              <div className="px-4 sm:px-6 lg:px-8 py-5 max-w-3xl">
                {/* Settings sub-tabs — org settings are owner-only; co-hosts
                    only get the Account section below */}
                {dashboard.isOwner && (
                <div className="flex gap-1 border-b border-zinc-100 mb-6">
                  <button
                    onClick={() => setSettingsSection("general")}
                    className={`px-4 py-2 text-xs font-medium uppercase tracking-widest border-b-2 transition-colors ${
                      settingsSection === "general"
                        ? "border-zinc-900 text-zinc-900"
                        : "border-transparent text-zinc-400 hover:text-zinc-600"
                    }`}
                  >
                    General
                  </button>
                  <button
                    onClick={() => setSettingsSection("notifications")}
                    className={`px-4 py-2 text-xs font-medium uppercase tracking-widest border-b-2 transition-colors ${
                      settingsSection === "notifications"
                        ? "border-zinc-900 text-zinc-900"
                        : "border-transparent text-zinc-400 hover:text-zinc-600"
                    }`}
                  >
                    Notifications
                  </button>
                  <button
                    onClick={() => setSettingsSection("subscription")}
                    className={`px-4 py-2 text-xs font-medium uppercase tracking-widest border-b-2 transition-colors ${
                      settingsSection === "subscription"
                        ? "border-zinc-900 text-zinc-900"
                        : "border-transparent text-zinc-400 hover:text-zinc-600"
                    }`}
                  >
                    Plan &amp; billing
                  </button>
                </div>
                )}

                {dashboard.isOwner && settingsSection === "general" && (
                <div className="space-y-8">
                {/* Organization details */}
                <section className="border border-zinc-200 rounded-xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                      Organization
                    </h2>
                    {!editName ? (
                      <button
                        onClick={() => setEditName(true)}
                        className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-900 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          onClick={() => { setEditName(false); setNameValue(dashboard.name); setDescValue(dashboard.description); }}
                          className="text-xs text-zinc-500 hover:text-zinc-900"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={handleSaveOverview}
                          disabled={saving}
                          className="flex items-center gap-1 text-xs bg-zinc-900 text-white px-3 py-1.5 rounded-full hover:bg-zinc-800 disabled:opacity-50"
                        >
                          {saving ? "Saving..." : "Save"}
                        </button>
                      </div>
                    )}
                  </div>
                  {editName ? (
                    <div className="space-y-4">
                      <div>
                        <label className="text-[9px] font-semibold uppercase tracking-[0.12em] text-zinc-400 block mb-1.5">Name</label>
                        <input
                          value={nameValue}
                          onChange={(e) => setNameValue(e.target.value)}
                          className="w-full border border-zinc-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-zinc-900"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-semibold uppercase tracking-[0.12em] text-zinc-400 block mb-1.5">Description</label>
                        <textarea
                          value={descValue}
                          onChange={(e) => setDescValue(e.target.value)}
                          rows={3}
                          className="w-full border border-zinc-200 rounded-lg p-3 text-sm focus:outline-none focus:border-zinc-900 resize-none"
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h3 className="text-lg font-medium tracking-tight mb-1">{dashboard.name}</h3>
                      <p className="text-sm text-zinc-500">{dashboard.description || "No description"}</p>
                    </div>
                  )}
                </section>

                {/* Phone / Leaf App Connection */}
                <div className="flex items-center justify-between py-3 border-b border-zinc-100">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-3.5 h-3.5 text-zinc-400" />
                    <span className="text-xs text-zinc-500">Connected to Leaf app</span>
                    {!inApp && <a href="https://apps.apple.com/us/app/leaf-build-your-community/id1040588046" target="_blank" rel="noopener noreferrer" className="text-xs text-zinc-400 hover:text-zinc-600 underline">Visit App Store</a>}
                  </div>
                  {leafAppConnected ? (
                    <div className="flex items-center gap-1.5">
                      <Check className="w-3 h-3 text-green-600" />
                      <span className="text-xs text-green-700">Phone number verified</span>
                    </div>
                  ) : (
                    <button
                      onClick={() => setShowPhoneModal(true)}
                      className="text-xs text-zinc-500 hover:text-zinc-900 underline"
                    >
                      Connect phone
                    </button>
                  )}
                </div>

                {/* Organization Logo — open to all users */}
                <section className="border border-zinc-200 rounded-xl p-6">
                  <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500 mb-4">Organization logo</h2>
                  <div className="flex items-center gap-6">
                    <div className="w-20 h-20 rounded-xl border border-zinc-200 overflow-hidden bg-zinc-50 flex items-center justify-center shrink-0">
                      {settingsLogoPreview || dashboard.profilePhoto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={settingsLogoPreview || dashboard.profilePhoto || ""}
                          alt="Logo"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImagePlus className="w-6 h-6 text-zinc-300" />
                      )}
                    </div>
                    <div>
                      <label className="inline-flex items-center gap-2 bg-zinc-900 text-white px-4 py-2.5 rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors cursor-pointer">
                        <ImagePlus className="w-4 h-4" />
                        {dashboard.profilePhoto || settingsLogoPreview ? "Replace" : "Upload logo"}
                        <input
                          type="file"
                          accept={IMAGE_ACCEPT}
                          onChange={handleLogoSelect}
                          className="hidden"
                        />
                      </label>
                      <p className="text-xs text-zinc-400 mt-2">Square image recommended. Visible on your public calendar page.</p>
                    </div>
                  </div>
                </section>

                {/* Brand Color — open to all users */}
                <section className="border border-zinc-200 rounded-xl p-6">
                  <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500 mb-4">Brand color</h2>
                  <div className="flex items-center gap-4 flex-wrap">
                    <div
                      className="w-10 h-10 rounded-lg border border-zinc-200"
                      style={{ backgroundColor: settingsBrandColor }}
                    />
                    <input
                      type="text"
                      value={settingsBrandColor}
                      onChange={(e) => setSettingsBrandColor(e.target.value)}
                      className="border border-zinc-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-zinc-900 w-28"
                      placeholder="#18181b"
                    />
                    <div className="flex gap-2">
                      {["#18181b", "#dc2626", "#2563eb", "#059669", "#7c3aed", "#ea580c"].map((c) => (
                        <button
                          key={c}
                          onClick={() => setSettingsBrandColor(c)}
                          className={`w-7 h-7 rounded-full border-2 transition-all ${
                            settingsBrandColor === c ? "border-zinc-900 scale-110" : "border-zinc-200"
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  </div>
                </section>

                {/* AI Idea Generation */}
                <div className="relative">
                  {!isPaid && (
                    <div className="absolute top-4 right-4 z-10" onClick={() => setShowSubscription(true)}>
                      <div className="flex items-center gap-2 bg-zinc-900 text-white px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer hover:bg-zinc-800 transition-colors">
                        <Lock className="w-3 h-3" /> Upgrade
                      </div>
                    </div>
                  )}
                  <section className={`border border-zinc-200 rounded-xl p-6 space-y-8 ${!isPaid ? "opacity-40 pointer-events-none" : ""}`}>
                    <div>
                      <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Suggested plans</h2>
                      <p className="text-xs text-zinc-500 mt-1">Control how Leaf suggests ready-to-host plans for your community.</p>
                    </div>

                    {/* Preferred Days */}
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-700 mb-1">Preferred days</h3>
                      <p className="text-xs text-zinc-500 mb-3">Automated scheduling will be limited to these timeframes.</p>
                      <div className="flex gap-2 flex-wrap">
                        {DAY_NAMES.map((day, i) => {
                          const active = settingsDaysOfWeek.includes(i);
                          return (
                            <button
                              key={day}
                              onClick={() => {
                                setSettingsDaysOfWeek((prev) =>
                                  active ? prev.filter((d) => d !== i) : [...prev, i]
                                );
                              }}
                              className={`w-12 h-10 rounded-lg text-xs font-medium transition-colors ${
                                active
                                  ? "bg-zinc-900 text-white"
                                  : "border border-zinc-200 text-zinc-400 hover:border-zinc-300"
                              }`}
                            >
                              {day}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Preferred Times */}
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-700 mb-1">Preferred times</h3>
                      <p className="text-xs text-zinc-500 mb-3">Suggested days &amp; time will only fall during these designated windows.</p>
                      <div className="flex gap-2 flex-wrap">
                        {TIME_OF_DAY_OPTIONS.map((opt) => {
                          const active = settingsPreferredTimes.includes(opt.id);
                          return (
                            <button
                              key={opt.id}
                              onClick={() => {
                                setSettingsPreferredTimes((prev) =>
                                  active ? prev.filter((t) => t !== opt.id) : [...prev, opt.id]
                                );
                              }}
                              className={`px-4 py-2.5 rounded-lg text-xs font-medium transition-colors flex flex-col items-center gap-0.5 ${
                                active
                                  ? "bg-zinc-900 text-white"
                                  : "border border-zinc-200 text-zinc-400 hover:border-zinc-300"
                              }`}
                            >
                              <span>{opt.label}</span>
                              <span className={`text-[9px] font-normal ${active ? "text-zinc-300" : "text-zinc-400"}`}>
                                {opt.hint}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Blacklisted Categories */}
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-700 mb-1">Excluded venue categories</h3>
                      <p className="text-xs text-zinc-500 mb-3">These categories will be omitted from the suggestion engine.</p>
                      <div className="flex gap-2 flex-wrap">
                        {BLACKLIST_PRESETS.map((cat) => {
                          const active = settingsBlacklistCategories.includes(cat);
                          return (
                            <button
                              key={cat}
                              onClick={() => {
                                setSettingsBlacklistCategories((prev) =>
                                  active ? prev.filter((c) => c !== cat) : [...prev, cat]
                                );
                              }}
                              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                                active
                                  ? "bg-red-600 text-white border border-red-600"
                                  : "border border-zinc-200 text-zinc-500 hover:border-zinc-300"
                              }`}
                            >
                              {cat}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Excluded Keywords */}
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-700 mb-1">Excluded keywords</h3>
                      <p className="text-xs text-zinc-500 mb-3">AI won&apos;t suggest plans involving these topics (e.g. wine, drinking, gambling).</p>
                      <div className="flex gap-2 mb-3">
                        <input
                          type="text"
                          value={excludeKeywordInput}
                          onChange={(e) => setExcludeKeywordInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              const kw = excludeKeywordInput.trim().toLowerCase();
                              if (kw && !settingsExcludeKeywords.includes(kw)) {
                                setSettingsExcludeKeywords((prev) => [...prev, kw]);
                              }
                              setExcludeKeywordInput("");
                            }
                          }}
                          placeholder="Type a keyword and press Enter"
                          className="flex-1 border border-zinc-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-zinc-900 transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const kw = excludeKeywordInput.trim().toLowerCase();
                            if (kw && !settingsExcludeKeywords.includes(kw)) {
                              setSettingsExcludeKeywords((prev) => [...prev, kw]);
                            }
                            setExcludeKeywordInput("");
                          }}
                          className="px-4 py-2 bg-zinc-900 text-white text-xs font-medium rounded-full hover:bg-zinc-800 transition-colors"
                        >
                          Add
                        </button>
                      </div>
                      {settingsExcludeKeywords.length > 0 && (
                        <div className="flex gap-2 flex-wrap">
                          {settingsExcludeKeywords.map((kw) => (
                            <span
                              key={kw}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-red-600 text-white"
                            >
                              {kw}
                              <button
                                type="button"
                                onClick={() => setSettingsExcludeKeywords((prev) => prev.filter((k) => k !== kw))}
                                className="hover:text-red-200 transition-colors"
                              >
                                &times;
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Photo Style */}
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-700 mb-1">Photo style</h3>
                      <p className="text-xs text-zinc-500 mb-3">Control what kind of images AI selects for suggested plans.</p>
                      <div className="flex gap-2 flex-wrap">
                        {([
                          { id: "default", label: "Default" },
                          { id: "no-people", label: "No People" },
                          { id: "venue-focused", label: "Venue & Activity" },
                        ] as const).map((opt) => (
                          <button
                            key={opt.id}
                            onClick={() => setSettingsImageStyle(opt.id)}
                            className={`px-4 py-2.5 rounded-lg text-xs font-medium transition-colors ${
                              settingsImageStyle === opt.id
                                ? "bg-zinc-900 text-white"
                                : "border border-zinc-200 text-zinc-400 hover:border-zinc-300"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </section>
                </div>

                {/* Save */}
                <button
                  onClick={handleSaveSettings}
                  disabled={settingsSaving}
                  className="h-11 bg-zinc-900 text-white px-6 rounded-full text-[13px] font-medium hover:bg-zinc-800 transition-colors disabled:opacity-50"
                >
                  {settingsSaving ? "Saving..." : "Save changes"}
                </button>

                {/* Delete organization — single terminal action. Cascade-deletes
                    this organization AND the underlying account in one step. For
                    a non-org (personal) user the same destination page reads
                    "Delete account" — same flow, contextual label. */}
                <section className="border border-zinc-200 rounded-xl p-6">
                  <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500 mb-4">Danger zone</h2>
                  <a
                    href={`/account/delete?from=${calendarId}`}
                    className="text-sm text-red-700 hover:text-red-800 underline font-medium"
                  >
                    Delete organization
                  </a>
                  <p className="text-xs text-zinc-500 mt-2">
                    Permanently removes this organization, its calendar, and your
                    sign-in. Followers and past plans are erased.
                  </p>
                </section>
                </div>
                )}

                {dashboard.isOwner && settingsSection === "subscription" && (
                <div className="space-y-8">
                  <section className="border border-zinc-200 rounded-xl p-6">
                    <div className="flex items-center gap-2 mb-1">
                      <h2 className="text-[15px] font-semibold text-zinc-900">{tierLabel}</h2>
                      {dashboard.tier !== "starter" && dashboard.subscriptionStatus !== "cancelling" && (
                        <span className="px-2 py-[3px] bg-green-50 text-emerald-700 rounded-[5px] text-[9px] font-semibold tracking-[0.08em] uppercase">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500">
                      {dashboard.tier === "starter"
                        ? "Free — basic features"
                        : dashboard.tier === "concierge"
                        ? "$499/month — done-for-you resident events"
                        : dashboard.tier === "growth"
                        ? dashboard.billingInterval === "year" ? "$49.99/year — legacy Social plan, grandfathered into Pro features" : "$4.99/month — legacy Social plan, grandfathered into Pro features"
                        : dashboard.billingInterval === "year" ? "$99/year — full features" : "$9.99/month — full features"}
                    </p>
                    {dashboard.subscriptionStatus === "cancelling" && (
                      <div className="mt-4 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
                        <p className="text-sm font-medium text-amber-800">Subscription cancelling</p>
                        <p className="text-xs text-amber-600 mt-0.5">
                          Your plan remains active until {(cancelAt || dashboard.subscriptionCancelAt) ? new Date((cancelAt || dashboard.subscriptionCancelAt!) * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "the end of your billing period"}. After that, you&apos;ll be downgraded to the Free plan.
                        </p>
                      </div>
                    )}
                  </section>

                  <button
                    onClick={() => setShowSubscription(true)}
                    className="h-11 bg-zinc-900 text-white px-6 rounded-full text-[13px] font-medium hover:bg-zinc-800 transition-colors"
                  >
                    {dashboard.tier === "starter" ? "Upgrade plan" : "Manage billing"}
                  </button>

                  {dashboard.tier !== "starter" && dashboard.subscriptionStatus !== "cancelling" && (
                    <button
                      onClick={handleCancelSubscription}
                      disabled={subscriptionLoading}
                      className="block text-xs text-red-500 hover:text-red-700 transition-colors disabled:opacity-50"
                    >
                      Cancel subscription
                    </button>
                  )}

                  {/* Dev — concierge reset (Leaf admins + the org owner) */}
                  {(isLeafAdmin || dashboard.isOwner) && (
                    <section className="border border-dashed border-zinc-300 rounded-xl p-6">
                      <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500 mb-1">
                        Developer · Concierge
                      </h2>
                      <p className="text-xs text-zinc-500 mb-4">
                        Reset this org&apos;s concierge state to re-run onboarding (deletes the current
                        intake, chat messages, and menu).
                      </p>
                      <div className="flex flex-wrap gap-3">
                        <button
                          onClick={() => handleResetConcierge(false)}
                          disabled={resettingConcierge}
                          className="text-xs font-medium text-zinc-700 hover:text-zinc-900 border border-zinc-300 rounded-full px-4 py-2 transition-colors disabled:opacity-50"
                        >
                          {resettingConcierge ? "Working…" : "Reset Concierge"}
                        </button>
                        <button
                          onClick={() => handleResetConcierge(true)}
                          disabled={resettingConcierge}
                          className="text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-full px-4 py-2 transition-colors disabled:opacity-50"
                        >
                          {resettingConcierge ? "Working…" : "Reset + Simulate Onboarding"}
                        </button>
                      </div>
                    </section>
                  )}
                </div>
                )}

                {/* Notifications — per person, not per calendar */}
                {dashboard.isOwner && settingsSection === "notifications" && (
                <section className="border border-zinc-200 rounded-xl p-6 mb-8">
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                      Texts to followers
                    </h2>
                    {!isPaid && (
                      <button
                        onClick={() => setShowSubscription(true)}
                        className="flex items-center gap-1.5 bg-zinc-900 text-white px-3 py-1.5 rounded-full text-xs font-medium hover:bg-zinc-800 transition-colors"
                      >
                        <Lock className="w-3 h-3" /> Upgrade
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-zinc-500 mb-5">
                    These apply to everyone who follows this calendar.
                  </p>
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm text-zinc-900">Text each new plan</p>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        {isPaid
                          ? "Followers get a text when you post a plan, as well as the weekly roundup."
                          : "Followers get a text when you post a plan, as well as the weekly roundup. Available on Pro. On Free, new plans go out in the weekly roundup only."}
                      </p>
                      <p className="text-xs text-zinc-500 mt-2">
                        New followers agree to these texts when they follow. Your current followers keep the weekly roundup unless they switch to a text for each plan on their Leaf page (the link in their weekly text). Followers with the Leaf app get a notification for every new plan either way.
                      </p>
                    </div>
                    <SettingsSwitch
                      label="Text each new plan"
                      checked={isPaid && dashboard.followerPlanTextsSetting === true}
                      disabled={planTextsSaving}
                      onChange={(v) => setFollowerPlanTexts(v)}
                    />
                  </div>
                  {planTextsError && <p className="text-xs text-red-500 mt-3">{planTextsError}</p>}
                </section>
                )}

                {(!dashboard.isOwner || settingsSection === "notifications") && (
                <section className="border border-zinc-200 rounded-xl p-6">
                  <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500 mb-1">
                    Email notifications
                  </h2>
                  <p className="text-xs text-zinc-500 mb-5">
                    These apply to you, not to this calendar.
                  </p>

                  {notifPrefs === null ? (
                    <p className="text-xs text-zinc-400">Loading…</p>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm text-zinc-900">Organizer emails</p>
                          <p className="text-xs text-zinc-500 mt-0.5">
                            Occasional notes about the calendars you run.
                          </p>
                        </div>
                        <SettingsSwitch
                          label="Organizer emails"
                          checked={notifPrefs.ownerDrip}
                          disabled={notifSaving === "ownerDrip"}
                          onChange={(v) => updateNotifPref("ownerDrip", v)}
                        />
                      </div>

                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm text-zinc-900">Chat digest</p>
                          <p className="text-xs text-zinc-500 mt-0.5">
                            A daily summary of messages in your plan chats.
                          </p>
                        </div>
                        <SettingsSwitch
                          label="Chat digest"
                          checked={notifPrefs.chatDigest}
                          disabled={notifSaving === "chatDigest"}
                          onChange={(v) => updateNotifPref("chatDigest", v)}
                        />
                      </div>

                      {notifError && (
                        <p className="text-xs text-red-500">{notifError}</p>
                      )}
                      <p className="text-[11px] text-zinc-400 pt-1">
                        You can also unsubscribe from any email using the link in its
                        footer, without signing in.
                      </p>
                    </div>
                  )}
                </section>
                )}

                {/* Account — shown to everyone; the only logout on mobile,
                    where the sidebar footer is hidden */}
                {!inApp && (!dashboard.isOwner || settingsSection === "general") && (
                <section className={`border border-zinc-200 rounded-xl p-6 ${dashboard.isOwner ? "mt-8" : ""}`}>
                  <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500 mb-1">
                    Account
                  </h2>
                  <p className="text-xs text-zinc-500 mb-4">
                    Signed in as {user?.get("email") || user?.get("username") || "your account"}
                  </p>
                  <button
                    onClick={handleLogout}
                    className="text-xs font-medium text-red-500 hover:text-red-700 transition-colors"
                  >
                    Log out
                  </button>
                </section>
                )}
              </div>
            </div>
          )}
        </main>
      </div>


      {/* ──────── MODALS ──────── */}

      {/* Add Calendar Modal */}
      {showAddCalendar && (
        <CreateCalendarModal
          organizationId={calendarId}
          parentOrgType={dashboard.orgType}
          onClose={() => setShowAddCalendar(false)}
          onCreated={handleCalendarCreated}
        />
      )}

      {/* Subscription Modal */}
      {showSubscription && (
        <SubscriptionModal
          currentTier={dashboard.tier}
          onSelect={handleSubscriptionChange}
          onClose={() => setShowSubscription(false)}
          loading={subscriptionLoading}
        />
      )}

      {/* Edit Co-Host Scope Modal */}
      {editScopeFor && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-zinc-900/45 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-t-[20px] md:rounded-[14px] p-8 relative shadow-[0_20px_50px_rgba(0,0,0,0.25)]">
            <button
              onClick={() => setEditScopeFor(null)}
              className="absolute top-4 right-4 p-2 rounded-full hover:bg-zinc-100"
            >
              <Plus className="w-5 h-5 rotate-45" />
            </button>
            <h2 className="text-[19px] font-semibold tracking-tight mb-1">Edit co-host scope</h2>
            <p className="text-xs text-zinc-500 mb-6">
              {editScopeFor.name}
            </p>
            <div className="mb-6">
              <label className="text-[9px] font-semibold uppercase tracking-[0.12em] text-zinc-400 block mb-2">Calendars</label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => { setEditScopeAll(true); setEditScopeIds([]); }}
                  className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                    editScopeAll
                      ? "bg-zinc-900 text-white border-zinc-900"
                      : "bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400"
                  }`}
                >
                  All Calendars
                </button>
                {dashboard.calendars.map((cal) => {
                  const selected = !editScopeAll && editScopeIds.includes(cal.objectId);
                  return (
                    <button
                      key={cal.objectId}
                      type="button"
                      onClick={() => {
                        setEditScopeAll(false);
                        setEditScopeIds((prev) =>
                          prev.includes(cal.objectId)
                            ? prev.filter((id) => id !== cal.objectId)
                            : [...prev, cal.objectId]
                        );
                      }}
                      className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                        selected
                          ? "bg-zinc-900 text-white border-zinc-900"
                          : "bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400"
                      }`}
                    >
                      {cal.name}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-zinc-400 mt-2">
                {editScopeAll
                  ? "Co-host will have access to every current and future calendar in this organization."
                  : `Co-host will have access only to ${editScopeIds.length === 0 ? "the calendars you select" : `${editScopeIds.length} selected calendar${editScopeIds.length === 1 ? "" : "s"}`}.`}
              </p>
            </div>
            <button
              onClick={handleSaveScope}
              disabled={savingScope || (!editScopeAll && editScopeIds.length === 0)}
              className="w-full h-11 bg-zinc-900 text-white rounded-full text-[13px] font-medium hover:bg-zinc-800 transition-colors disabled:opacity-50"
            >
              {savingScope ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      )}

      {showPromote && dashboard && (
        <PromotePrompt
          orgId={dashboard.objectId}
          calendarName={dashboard.name}
          shareId={dashboard.shareId}
          orgType={dashboard.orgType}
          followerCount={dashboard.followerCount}
          onClose={() => setShowPromote(false)}
        />
      )}

      {showP2pIntro && (
        <P2pIntroModal
          onClose={() => setShowP2pIntro(false)}
          onStart={() => {
            setShowP2pIntro(false);
            setCreatePlanPrefill({ mode: "plan", collectMode: "fixed" });
            setShowCreatePlanModal(true);
          }}
        />
      )}

      {/* Nudge follower(s) */}
      {nudgeFor && nudgeFor.length > 0 && dashboard && (
        <NudgeModal
          dashboard={dashboard}
          followers={nudgeFor}
          hostFirstName={
            String(user?.get("full_name") || user?.get("name") || "")
              .trim()
              .split(/\s+/)[0] || ""
          }
          draft={nudgeDraft ?? undefined}
          hostInviteIdeaId={nudgeIdeaId ?? undefined}
          onClose={() => {
            setNudgeFor(null);
            setNudgeDraft(null);
            setNudgeIdeaId(null);
          }}
          onSent={handleNudgeSent}
        />
      )}

      {/* Hand a follower a recurring plan (series host) */}
      {seriesHostFor && (
        <SeriesHostModal
          follower={seriesHostFor}
          calendarId={calendarId}
          limit={seriesLimit}
          onClose={() => setSeriesHostFor(null)}
          onSent={(_seriesId, hostUserId) => {
            setSeriesInvitedIds((prev) => new Set(prev).add(hostUserId));
            void refreshCalendarSeries();
          }}
          onUpgrade={() => {
            setSeriesHostFor(null);
            setShowSubscription(true);
          }}
        />
      )}

      {/* Concierge chat slide-over — opened from the serviced calendar's
          "Concierge" button. The calendar itself looks like any other. */}
      {showConciergeChat && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-zinc-900/45" onClick={() => setShowConciergeChat(false)} />
          <div className="relative bg-white w-full lg:w-1/2 h-full shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100 shrink-0">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-zinc-900">Concierge</h2>
                <p className="text-xs text-zinc-400 truncate">
                  {dashboard.calendars.find((c) => c.isConciergeServiced)?.name || dashboard.name}
                </p>
              </div>
              <button onClick={() => setShowConciergeChat(false)} className="text-zinc-400 hover:text-zinc-900 transition-colors shrink-0" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 p-4">
              <ConciergeThread
                calendarId={calendarId}
                onMenuResolved={() => {
                  loadPendingMenu();
                  fetchDashboard();
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Per-plan chat drawer — right-side slide-over hosting the same
          ChatShell the /chat/[eventGroupId] route uses, so the owner reads
          and replies without leaving the dashboard. */}
      {chatPlanId && (
        <PlanChatDrawer
          eventGroupId={chatPlanId}
          onClose={() => setChatPlanId(null)}
        />
      )}

      {/* Active Plan Detail Modal — shared component */}
      {selectedActivePlan && (
        <PlanDetailModal
          plan={{
            objectId: selectedActivePlan.objectId,
            title: selectedActivePlan.title,
            description: selectedActivePlan.description,
            image: selectedActivePlan.image,
            date: selectedActivePlan.date,
            timezone: selectedActivePlan.timezone ?? null,
            time: selectedActivePlan.time,
            hostName: selectedActivePlan.hostName,
            secondHost: selectedActivePlan.secondHost ?? null,
            hostByline: selectedActivePlan.hostByline ?? null,
            awaitingHost: selectedActivePlan.awaitingHost === true,
            rsvpCount: selectedActivePlan.rsvpCount,
            location: selectedActivePlan.location,
            isPoll: selectedActivePlan.isPoll,
            pollOptionCount: selectedActivePlan.pollOptionCount,
            pollVoteCount: selectedActivePlan.pollVoteCount,
            pollClosesAt: selectedActivePlan.pollClosesAt,
            hideVenueUntilRsvp: selectedActivePlan.hideVenueUntilRsvp,
            requireApproval: selectedActivePlan.requireApproval,
            capacity: selectedActivePlan.capacity ?? null,
            hostNote: selectedActivePlan.hostNote ?? null,
            planSeriesId: selectedActivePlan.planSeriesId,
            changeRequest: selectedActivePlan.changeRequest ?? null,
            promotedFrom: selectedActivePlan.promotedFrom ?? null,
            external: selectedActivePlan.external ?? null,
          }}
          calendarId={selectedActivePlan.calendarId || calendarId}
          onClose={() => setSelectedActivePlan(null)}
          canTextFriends
          onChanged={fetchDashboard}
          onShare={(p) => setSharePlan({ eventGroupId: p.objectId, title: p.title })}
          leafAppConnected={leafAppConnected}
          onConnectApp={() => setShowPhoneModal(true)}
          onDuplicate={(plan, pollOptions) => {
            setCreatePlanPrefill({
              title: plan.title,
              description: plan.description,
              venue: plan.location,
              imageUrl: plan.image,
              capacity: plan.capacity != null ? String(plan.capacity) : undefined,
              hostNote: plan.hostNote || undefined,
              // The plan being copied IS the subject — no "describe it" bar.
              hidePromptBar: true,
              ...(plan.isPoll
                ? { mode: "poll" as const, pollOptions }
                : {}),
            });
            setSelectedActivePlan(null);
            setShowCreatePlanModal(true);
          }}
          onEdit={(plan, pollOptions, pollClosesAt) => {
            if (plan.isPoll) {
              setEditingPlanId(plan.objectId);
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
              setSelectedActivePlan(null);
              setShowCreatePlanModal(true);
              return;
            }
            const planDate = plan.date ? formatDateInputInTimezone(plan.date, plan.timezone) : "";
            setEditingPlanId(plan.objectId);
            setCreatePlanPrefill({
              title: plan.title,
              description: plan.description,
              venue: plan.location,
              date: planDate,
              time: plan.time || "",
              imageUrl: plan.image,
              // Both must round-trip: updatePlanDetails clears whatever the
              // form doesn't send back.
              capacity: plan.capacity != null ? String(plan.capacity) : undefined,
              hostNote: plan.hostNote || undefined,
              hideVenueUntilRsvp: plan.hideVenueUntilRsvp,
              requireApproval: plan.requireApproval,
            });
            setSelectedActivePlan(null);
            setShowCreatePlanModal(true);
          }}
          onPendingRsvpResolved={(notificationId) => {
            setDashboard((d) => d ? {
              ...d,
              pendingRsvpRequests: d.pendingRsvpRequests.filter((pr) => pr.notificationId !== notificationId),
            } : d);
          }}
          onConvertPoll={(plan, winningDate, winningTime) => {
            setPollConvertEventGroupId(plan.objectId);
            setPollConvertWinningDate(winningDate);
            setPollConvertWinningTime(winningTime);
            // Pre-fill copy/venue/image from the poll; the date input renders
            // the winning date (locked) so the owner sees what's being chosen.
            setCreatePlanPrefill({
              title: plan.title,
              description: plan.description,
              venue: plan.location,
              imageUrl: plan.image,
              date: winningDate,
              time: winningTime || "",
              hideVenueUntilRsvp: plan.hideVenueUntilRsvp,
              requireApproval: plan.requireApproval,
            });
            setSelectedActivePlan(null);
            setShowCreatePlanModal(true);
          }}
        />
      )}

      {/* Create Plan Modal (marketplace + duplicate + Home CTAs) */}
      {showCreatePlanModal && (
        <CreatePlanModal
          calendarId={editingHostRequestCalendarId || calendarId}
          calendars={dashboard.calendars.map((c) => ({ objectId: c.objectId, name: c.name }))}
          hostCandidates={(() => {
            const seen = new Map<string, string>();
            for (const m of dashboard.members) if (m.objectId && !seen.has(m.objectId)) seen.set(m.objectId, m.name || "Member");
            for (const f of dashboard.followers) if (f.objectId && !seen.has(f.objectId)) seen.set(f.objectId, f.name || "Follower");
            return [...seen.entries()].map(([id, name]) => ({ id, name }));
          })()}
          tier={dashboard.tier}
          prefill={createPlanPrefill}
          hideVenueDefault={dashboard.calendars.find((c) => c.objectId === calendarId)?.hideVenueUntilRsvp}
          requireApprovalDefault={dashboard.calendars.find((c) => c.objectId === calendarId)?.requireApprovalDefault}
          editMode={!!editingPlanId}
          eventGroupId={editingPlanId || undefined}
          hostRequestMode={!!editingHostRequestId}
          hostRequestId={editingHostRequestId || undefined}
          pollConvertMode={!!pollConvertEventGroupId}
          pollEventGroupId={pollConvertEventGroupId || undefined}
          pollWinningDate={pollConvertWinningDate || undefined}
          pollWinningTime={pollConvertWinningTime}
          autoSyncOnMount={autoSyncNewPlanOnMount}
          onClose={() => { setShowCreatePlanModal(false); setCreatePlanPrefill(null); setEditingPlanId(null); setEditingHostRequestId(null); setEditingHostRequestCalendarId(null); setPollConvertEventGroupId(null); setPollConvertWinningDate(null); setPollConvertWinningTime(null); setAutoSyncNewPlanOnMount(false); }}
          onCreated={async (result) => {
            if (!editingPlanId) {
              // Check if this was the first plan created on this calendar.
              // Fetch fresh to see activePlanCount before the UI state updates.
              try {
                const freshDashboard = (await Parse.Cloud.run("getOrgDashboard", {
                  calendarId,
                })) as OrgDashboard;
                const cal = freshDashboard.calendars?.find((c) => c.objectId === calendarId);
                if (cal?.activePlans?.length === 1) {
                  trackScorecard("first_plan_created", {
                    calendar_id: calendarId,
                    calendar_name: cal.name,
                  });
                }
              } catch (err) {
                console.warn("[Dashboard] first_plan_created tracking failed:", err);
              }
            }

            fetchDashboard();
            // Publish confirmation on Home, worded by what the server actually
            // does. This used to say "N followers will be notified" for every
            // non-edit save, including suggestions — which create a
            // CalendarGeneratedPlan idea and notify nobody. What really fires:
            //  - hosted: EventGroup afterSave pushes followers who have the app;
            //    per-plan follower SMS is gated OFF (`perPlanFollowerSmsEnabled`)
            //    in favor of the Sunday digest. Same note on the /org confirm sheet.
            //  - poll: createCalendarDatePoll texts web followers right away.
            //  - idea / idea-series: nothing goes out.
            const banner: Record<typeof result.kind, string | null> = {
              hosted: "Plan published · app followers get a push, everyone else sees it in the weekly roundup",
              "hosted-series": "Series published · app followers get a push, everyone else sees it in the weekly roundup",
              idea: "Suggestion added · it waits for a host, no one has been notified",
              "idea-series": "Recurring suggestion added · each cycle waits for a host, no one has been notified",
              poll: "Poll published · followers are being texted to vote",
              pending: "Sent to the organizer · it goes live once they approve it",
              edited: null,
            };
            const copy = banner[result.kind];
            if (copy) {
              setPublishBanner(copy);
              if (publishBannerTimer.current) clearTimeout(publishBannerTimer.current);
              publishBannerTimer.current = setTimeout(() => setPublishBanner(null), 12_000);
            }
          }}
          onUpgrade={() => { setShowCreatePlanModal(false); setShowSubscription(true); }}
        />
      )}

      {/* Phone Verification Modal */}
      {showPhoneModal && (
        <PhoneVerificationModal
          onVerified={() => { setLeafAppConnected(true); setShowPhoneModal(false); setPhoneJustVerified(true); }}
          onClose={() => setShowPhoneModal(false)}
        />
      )}

      {/* Cross-promotion: share sheet */}
      {sharePlan && (
        <SharePlanSheet
          eventGroupId={sharePlan.eventGroupId}
          planTitle={sharePlan.title}
          calendarId={calendarId}
          onClose={() => setSharePlan(null)}
          onSent={() => { fetchDashboard(); }}
        />
      )}

      {/* Cross-promotion: one-tap partnership after an Add */}
      {partnerPrompt && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-zinc-900/45 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-t-2xl md:rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.25)]">
            <div className="px-6 py-5 space-y-2">
              <h2 className="text-base font-semibold text-zinc-900">
                Always accept plans from {partnerPrompt.sourceName}?
              </h2>
              <p className="text-xs text-zinc-500 leading-relaxed">
                Their future cross-promotions land on your calendar instantly, no approval step.
                You can undo this any time under Grow › Collabs.
              </p>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-zinc-100 bg-zinc-50 rounded-b-2xl">
              <button
                onClick={() => setPartnerPrompt(null)}
                className="text-sm text-zinc-500 px-3 py-2 hover:text-zinc-900 transition-colors"
              >
                Not now
              </button>
              <button
                onClick={async () => {
                  const { promotionId, sourceName } = partnerPrompt;
                  setPartnerPrompt(null);
                  try {
                    await Parse.Cloud.run("decidePlanPromotion", { promotionId, accept: true, alwaysAcceptFromSource: true });
                    track("cross_promo_decided", { promotionId, accept: true, partnered: true }, calendarId);
                    setToast(`Plans from ${sourceName} will be added automatically`);
                  } catch (err) {
                    setToast(err instanceof Error ? err.message : "Couldn't save that");
                  }
                  setTimeout(() => setToast(null), 3000);
                }}
                className="bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium px-4 py-2.5 rounded-full transition-colors"
              >
                Always accept
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 left-6 max-w-[calc(100vw-3rem)] z-50 bg-zinc-900 text-white px-5 py-3 rounded-[10px] shadow-lg text-sm flex items-center gap-2 animate-fade-in">
          <Check className="w-4 h-4" />
          {toast}
        </div>
      )}
    </div>
  );
}

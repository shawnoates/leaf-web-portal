"use client";

import { Fragment, useEffect, useState, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import Parse from "@/lib/parse-client";
import { SITE_URL } from "@/lib/site";
import { getChatDatabase, signInToChat } from "@/lib/firebase-client";
import {
  ref,
  onChildAdded,
  onChildChanged,
  remove as fbRemove,
  push as fbPush,
  set as fbSet,
  update as fbUpdate,
  query,
  orderByChild,
  limitToLast,
} from "firebase/database";
import { Loader2, Send, ArrowLeft, Calendar, MapPin, Users, X, Smartphone } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import MessageRow from "./MessageRow";
import { HostOtpModal } from "@/app/m/[notificationId]/MemoryClient";
import { useEmailCodeSignIn } from "@/lib/email-code";
import { parseReactions, reactionAfterPicking } from "./reactions";
import type { FirMessage, UserLite } from "./types";

type AuthState = "checking" | "ready" | "denied" | "error";

// getChatToken's `interestGroup` (leaflets-server cloud/interest-group.js):
// set when this chat gathers the people interested in one night.
type InterestGroupInfo = {
  state: "gathering" | "on" | "off";
  calendarShareId: string | null;
  viewer: boolean;
  /** Said Can't make it: still read-only here, and can change their mind. */
  declined?: boolean;
  nightLabel: string | null;
  deadlineLabel: string | null;
  minConfirmed: number;
  confirmed: number;
  booked: boolean;
  bookingAskOpen: boolean;
};
type InterestAnswer = "going" | "cant_make_it";

/** "Be the first" beats "0 attendees" on a plan nobody has joined yet. */
function attendeeLabel(n: number) {
  if (n === 0) return "Be the first";
  return `${n} attendee${n === 1 ? "" : "s"}`;
}

/** The viewer's calendar day a message was sent on (RTDB stores seconds). */
function messageDay(timestamp?: number | null): Date | null {
  if (!timestamp || !isFinite(timestamp) || timestamp <= 0) return null;
  const d = new Date(timestamp * 1000);
  return isNaN(d.getTime()) ? null : d;
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "Today", "Yesterday", else "Monday, Dec 21": so a "see you tomorrow"
 *  from last week can't be read as written this morning. */
function dayLabel(d: Date) {
  const now = new Date();
  if (sameDay(d, now)) return "Today";
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(d, yesterday)) return "Yesterday";
  return d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}
type DeviceType = "ios" | "android" | "desktop";
const APP_STORE_URL = "https://apps.apple.com/us/app/leaf-build-your-community/id1040588046";

function detectDevice(): DeviceType {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua) || (ua.includes("Mac") && navigator.maxTouchPoints > 1)) {
    return "ios";
  }
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

// hidePlanDetails hides the desktop plan sidebar (title, date, about,
// attendees, Back-to-calendar link) so the shell can render as the
// chat column alone. Used when ChatShell is embedded inside a drawer
// or modal that already provides context (e.g., PlanChatDrawer on the
// dashboard — the owner opened the drawer FROM a plan card and doesn't
// need the sidebar repeating what they just clicked).
export default function ChatShell({
  eventGroupId,
  hidePlanDetails = false,
  fitParent = false,
  initialDraft,
}: {
  eventGroupId: string;
  hidePlanDetails?: boolean;
  /**
   * Seeds the composer, unsent. The host assistant hands a drafted group
   * message off this way: the card opens the chat with the text already typed,
   * so it gets read in the room it's going to and sent with the composer's own
   * button. Nothing here sends — a draft that arrives and posts itself would be
   * the virtual host again.
   */
  initialDraft?: string;
  // Standalone /chat pages have no height-defining parent, so the shell
  // sizes itself to the viewport (h-dvh). When embedded in a container that
  // already sets a height (PlanChatDrawer's bottom-sheet / slide-over), pass
  // fitParent so the shell fills THAT box instead — otherwise h-dvh makes the
  // shell taller than the drawer and its overflow-hidden clips the composer
  // off the bottom.
  fitParent?: boolean;
}) {
  const router = useRouter();
  // When opened from the attendee dashboard (/chat/{id}?from=me), Back returns
  // to /me instead of the calendar. Read after mount to avoid SSR mismatch.
  const [fromMe, setFromMe] = useState(false);
  useEffect(() => {
    setFromMe(new URLSearchParams(window.location.search).get("from") === "me");
  }, []);
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [planTitle, setPlanTitle] = useState<string | null>(null);
  const [planDate, setPlanDate] = useState<string | null>(null);
  const [planTimeString, setPlanTimeString] = useState<string | null>(null);
  const [planDescription, setPlanDescription] = useState<string | null>(null);
  const [planLocationName, setPlanLocationName] = useState<string | null>(null);
  const [attendeeCount, setAttendeeCount] = useState<number | null>(null);
  // The plan was cancelled: history stays readable, the composer is replaced
  // by a notice. The RTDB rules refuse the write anyway (groups/{id}/closed);
  // this is so the page says why instead of a send that silently fails.
  const [planCancelled, setPlanCancelled] = useState(false);
  const [interestGroup, setInterestGroup] = useState<InterestGroupInfo | null>(null);
  const [answering, setAnswering] = useState<InterestAnswer | null>(null);
  // Said they can't make it: no longer in this chat.
  const [leftGroup, setLeftGroup] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [notificationId, setNotificationId] = useState<string | null>(null);
  const [device, setDevice] = useState<DeviceType>("desktop");
  const [showQrModal, setShowQrModal] = useState(false);
  // Roster hosts arrive from an SMS/email with no account session. Their
  // minted user carries the phone they applied with, so the /m/ phone-OTP
  // sign-in lands them in the right account; a reload then re-runs init.
  const [showHostOtp, setShowHostOtp] = useState(false);
  const [showEmailSignIn, setShowEmailSignIn] = useState(false);
  // Why the chat is closed to this visitor: nobody is signed in on this
  // browser, or someone is and they hold no seat here. A host tapping a text
  // is almost always the first, and telling them to RSVP was wrong.
  const [signedOut, setSignedOut] = useState(false);
  const [messages, setMessages] = useState<FirMessage[]>([]);
  const [users, setUsers] = useState<Map<string, UserLite>>(new Map());
  const [composeText, setComposeText] = useState(initialDraft ?? "");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setDevice(detectDevice());
  }, []);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  // The composer grows with the message (up to ~6 lines, then scrolls) and
  // shrinks back once it's sent.
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [composeText]);

  // A tap-to-mention affordance lived here: the persona only replied when
  // tagged by name, so the composer offered "Ask @Marcus". Removed 2026-09-02 —
  // there is no one to tag, and questions go to the human host.

  // Tell the server the user has caught up. Failures are silent — stale read
  // state just means an extra digest email, not a user-visible error.
  const answerInterest = useCallback(
    async (answer: InterestAnswer) => {
      setAnswering(answer);
      setAnswerError(null);
      try {
        const result = (await Parse.Cloud.run("answerInterestGroup", { eventGroupId, answer })) as {
          state: string;
          confirmed?: number;
        };
        if (result.state === "going") {
          setInterestGroup((prev) =>
            prev ? { ...prev, viewer: false, declined: false, confirmed: result.confirmed ?? prev.confirmed + 1 } : prev,
          );
        } else if (result.state === "declined") {
          setInterestGroup((prev) => (prev ? { ...prev, viewer: false, declined: true } : prev));
        } else {
          setLeftGroup(true);
        }
      } catch (err) {
        setAnswerError(err instanceof Error ? err.message : "Couldn’t save that — try again.");
      } finally {
        setAnswering(null);
      }
    },
    [eventGroupId],
  );

  const claimBooking = useCallback(async () => {
    try {
      await Parse.Cloud.run("claimInterestGroupBooking", { eventGroupId });
      setInterestGroup((prev) => (prev ? { ...prev, bookingAskOpen: false } : prev));
    } catch (err) {
      setAnswerError(err instanceof Error ? err.message : "Couldn’t take the booking.");
    }
  }, [eventGroupId]);

  const markRead = useCallback(() => {
    Parse.Cloud.run("markChatRead", { eventGroupId }).catch(() => undefined);
  }, [eventGroupId]);

  // Auth + Firebase wiring. Runs once per eventGroupId.
  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | undefined;

    async function init() {
      // A signed link (u + t, the same pair /me takes) signs the reader in
      // first: interest-group pushes open the chat in the app's in-app
      // browser, which has no web session of its own.
      const params = new URLSearchParams(window.location.search);
      const linkUser = params.get("u");
      const linkToken = params.get("t");
      if (linkUser && linkToken) {
        if (Parse.User.current()?.id !== linkUser) {
          try {
            const r = (await Parse.Cloud.run("getDashboardSession", { userId: linkUser, token: linkToken })) as {
              sessionToken?: string;
            };
            if (r?.sessionToken?.startsWith("r:")) await Parse.User.become(r.sessionToken);
          } catch { /* fall through to the signed-out screen */ }
        }
        params.delete("u");
        params.delete("t");
        const rest = params.toString();
        window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : ""));
      }
      const user = Parse.User.current();
      if (!user) {
        setSignedOut(true);
        setAuthState("denied");
        return;
      }
      currentUserIdRef.current = user.id;

      try {
        const tokenResult = (await Parse.Cloud.run("getChatToken", {
          eventGroupId,
        })) as {
          firebaseToken: string;
          planTitle?: string | null;
          planDate?: string | null;
          planTimeString?: string | null;
          planDescription?: string | null;
          planLocationName?: string | null;
          attendeeCount?: number | null;
          notificationId?: string | null;
          planCancelled?: boolean;
          users?: Record<string, { name: string; profilePictureUrl?: string | null }>;
          interestGroup?: InterestGroupInfo | null;
        };

        await signInToChat(tokenResult.firebaseToken);
        if (!mounted) return;

        const db = getChatDatabase();

        // Mirror iOS makeChatGroup: ensure the sender exists in
        // groups/{id}/users/{userId} so the mobile app's fallback name
        // lookup (PlanChatViewModel.getUser) resolves us instead of
        // rendering "Unknown User".
        const senderName =
          (user.get("name") as string) ||
          (user.get("full_name") as string) ||
          (user.get("first_name") as string) ||
          "";
        if (senderName) {
          const userRef = ref(db, `groups/${eventGroupId}/users/${user.id}`);
          fbUpdate(userRef, { name: senderName }).catch(() => undefined);
        }
        // Server resolves names for every participant (User.name → User.full_name
        // → User.first_name → EventNotification.rsvpName), bypassing the
        // unreliable client-side _User read ACL. This pre-fills sender names
        // for any historical messages from users whose _User fields the web
        // SDK can't read.
        if (tokenResult.users) {
          setUsers((prev) => {
            const next = new Map(prev);
            for (const [userId, info] of Object.entries(tokenResult.users || {})) {
              if (!info?.name) continue;
              next.set(userId, {
                objectId: userId,
                name: info.name,
                profilePictureUrl: info.profilePictureUrl || undefined,
              });
            }
            return next;
          });
        }
        if (tokenResult.planTitle) setPlanTitle(tokenResult.planTitle);
        if (tokenResult.planDate) setPlanDate(tokenResult.planDate);
        if (tokenResult.planTimeString) setPlanTimeString(tokenResult.planTimeString);
        if (tokenResult.planDescription) setPlanDescription(tokenResult.planDescription);
        if (tokenResult.planLocationName) setPlanLocationName(tokenResult.planLocationName);
        if (typeof tokenResult.attendeeCount === "number") setAttendeeCount(tokenResult.attendeeCount);
        if (tokenResult.notificationId) setNotificationId(tokenResult.notificationId);
        setPlanCancelled(tokenResult.planCancelled === true);
        setInterestGroup(tokenResult.interestGroup || null);
        // The persona name/avatar and the servicing timeline were read here.
        // Both went with the virtual host (2026-09-02); getVirtualHostTimeline
        // no longer exists server-side.

        const messagesRef = ref(db, `groups/${eventGroupId}/messages`);
        const recentMessages = query(
          messagesRef,
          orderByChild("timestamp"),
          limitToLast(100)
        );

        const stopAdded = onChildAdded(recentMessages, (snapshot) => {
          const msg = snapshot.val() as FirMessage;
          if (!msg) return;
          setMessages((prev) => {
            if (prev.some((m) => m.message_id === msg.message_id)) return prev;
            return [...prev, msg].sort(
              (a, b) => (a.timestamp || 0) - (b.timestamp || 0)
            );
          });
        });
        // Reactions land on a message that's already loaded.
        const stopChanged = onChildChanged(recentMessages, (snapshot) => {
          const msg = snapshot.val() as FirMessage;
          if (!msg) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.message_id === msg.message_id ? { ...m, reactions: msg.reactions } : m
            )
          );
        });
        unsubscribe = () => {
          stopAdded();
          stopChanged();
        };

        setAuthState("ready");
        markRead();
      } catch (err) {
        if (!mounted) return;
        const code = (err as { code?: number })?.code;
        if (code === 141 /* OBJECT_NOT_FOUND from getChatToken */) {
          setAuthState("denied");
        } else {
          setAuthState("error");
          setErrorMsg(err instanceof Error ? err.message : "Could not load chat");
        }
      }
    }

    init();
    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [eventGroupId, markRead]);

  // Mark chat as read when the tab regains focus.
  useEffect(() => {
    if (authState !== "ready") return;
    const onVisibility = () => {
      if (document.visibilityState === "visible") markRead();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [authState, markRead]);

  // Auto-scroll to bottom on new messages (not on a reaction to an old one).
  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

  // Resolve sender names + avatars for any unseen users.
  useEffect(() => {
    const senderIds = new Set<string>();
    for (const m of messages) {
      if (m.from && m.from !== "leaf_ai" && !users.has(m.from)) {
        senderIds.add(m.from);
      }
    }
    if (senderIds.size === 0) return;

    const userQuery = new Parse.Query(Parse.User);
    userQuery.containedIn("objectId", Array.from(senderIds));
    userQuery
      .find()
      .then((found: Array<{ id: string; get: (k: string) => unknown }>) => {
        setUsers((prev) => {
          const next = new Map(prev);
          for (const u of found) {
            const pic = u.get("profilePicture") as
              | { url?: () => string }
              | string
              | undefined;
            const profilePicUrl =
              typeof pic === "string"
                ? pic
                : typeof pic?.url === "function"
                  ? pic.url()
                  : undefined;
            next.set(u.id, {
              objectId: u.id,
              // Match iOS User.getFullName() preference order: `name` first
              // (set by iOS sign-up), then `full_name` (dashboard/non-app
              // users), then `first_name`. Skipping `name` was leaving
              // iOS-registered senders without a resolved display name.
              name:
                (u.get("name") as string) ||
                (u.get("full_name") as string) ||
                (u.get("first_name") as string) ||
                "",
              profilePictureUrl: profilePicUrl,
            });
          }
          return next;
        });
      })
      .catch(() => undefined);
  }, [messages, users]);

  function reactToMessage(message: FirMessage, emoji: string) {
    const userId = currentUserIdRef.current;
    if (!userId || !message.message_id) return;
    const reactionRef = ref(
      getChatDatabase(),
      `groups/${eventGroupId}/messages/${message.message_id}/reactions/${userId}`
    );
    const reaction = reactionAfterPicking(emoji, parseReactions(message.reactions)[userId]);
    (reaction ? fbSet(reactionRef, reaction) : fbRemove(reactionRef)).catch((err: unknown) => {
      console.warn("[chat] reaction failed:", err);
    });
  }

  async function handleSend() {
    const text = composeText.trim();
    const userId = currentUserIdRef.current;
    if (!text || !userId || sending || planCancelled) return;
    setSending(true);
    setComposeText("");
    try {
      const db = getChatDatabase();
      const messagesRef = ref(db, `groups/${eventGroupId}/messages`);
      const newRef = fbPush(messagesRef);
      await fbSet(newRef, {
        message_id: newRef.key,
        text,
        from: userId,
        to: eventGroupId,
        timestamp: Date.now() / 1000,
      });
      // Fire-and-forget: notify other attendees via push (and one-time SMS
      // nudge for web RSVPers without the app). Same cloud function the iOS
      // app calls when it sends a chat message — keeps notification parity.
      // iOS prefixes the push with "<first name> sent a message: " — without
      // it the notification shows only the raw text.
      const me = Parse.User.current();
      const fullName =
        (me?.get("name") as string) ||
        (me?.get("full_name") as string) ||
        (me?.get("first_name") as string) ||
        "";
      const firstName = fullName.trim().split(/\s+/)[0] || "Someone";
      Parse.Cloud.run("sendPushNotificationsToAttendeesOfGroup", {
        groupId: eventGroupId,
        message: `${firstName} sent a message: ${text}`,
      }).catch((err: unknown) => {
        console.warn("[chat] push notification failed:", err);
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to send");
      setComposeText(text);
    } finally {
      setSending(false);
    }
  }

  if (authState === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50">
        <div className="flex items-center gap-2 text-zinc-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading chat...
        </div>
      </div>
    );
  }

  // A viewer answers under the latest of Leaf's night cards (the ask, or
  // "it's on"); the bottom bar only carries the buttons when that card isn't
  // in the loaded history.
  const viewerCanAnswer =
    !!interestGroup && interestGroup.state !== "off" && interestGroup.viewer && !planCancelled && !leftGroup;
  // Said Can't make it: the conversation stays blurred, with a way back in.
  const declinedView =
    !!interestGroup && interestGroup.state !== "off" && !!interestGroup.declined && !planCancelled && !leftGroup;
  const answerAnchorId = [...messages]
    .reverse()
    .find((m) => m.type === "occurrenceAsk" || m.type === "occurrenceOn")?.message_id;

  if (authState === "denied") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 p-6">
        <div className="max-w-md w-full bg-white border border-zinc-200 rounded-xl p-8 text-center space-y-4">
          {signedOut ? (
            <>
              <h2 className="text-lg font-medium">Sign in to open the chat</h2>
              <p className="text-sm text-zinc-500">
                Use the phone number you RSVP&rsquo;d or host with. We&rsquo;ll text you a
                code, and this browser will remember you.
              </p>
              <button
                type="button"
                onClick={() => setShowHostOtp(true)}
                className="inline-block bg-zinc-900 text-white px-6 py-3 text-xs uppercase tracking-wider font-bold rounded-lg"
              >
                Sign in with your phone
              </button>
              <p className="text-sm text-zinc-500">
                <button
                  type="button"
                  onClick={() => setShowEmailSignIn(true)}
                  className="underline text-zinc-800 hover:text-zinc-900"
                >
                  Use your email instead
                </button>
              </p>
            </>
          ) : (
            <>
              <h2 className="text-lg font-medium">You&rsquo;re not in this chat yet</h2>
              <p className="text-sm text-zinc-500">
                This chat is for the people going. RSVP, or tap I&rsquo;m interested on the
                calendar, to join.
              </p>
              <p className="text-sm text-zinc-500 pt-2">
                Going or hosting under a different number or email?{" "}
                <button
                  type="button"
                  onClick={() => setShowHostOtp(true)}
                  className="underline text-zinc-800 hover:text-zinc-900"
                >
                  Sign in with that phone
                </button>{" "}
                or{" "}
                <button
                  type="button"
                  onClick={() => setShowEmailSignIn(true)}
                  className="underline text-zinc-800 hover:text-zinc-900"
                >
                  that email
                </button>
              </p>
            </>
          )}
        </div>
        {showHostOtp && (
          <HostOtpModal
            title="Sign in to Leaf"
            onClose={() => setShowHostOtp(false)}
            onVerified={() => {
              window.location.reload();
            }}
          />
        )}
        {showEmailSignIn && <EmailSignInModal onClose={() => setShowEmailSignIn(false)} />}
      </div>
    );
  }

  if (authState === "error") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 p-6">
        <div className="max-w-md w-full bg-white border border-zinc-200 rounded-xl p-8 text-center space-y-4">
          <h2 className="text-lg font-medium">Couldn&apos;t load the chat</h2>
          <p className="text-sm text-zinc-500">{errorMsg || "Please try again."}</p>
          <button
            onClick={() => window.location.reload()}
            className="inline-block bg-zinc-900 text-white px-6 py-3 text-xs uppercase tracking-wider font-bold rounded-lg"
          >
            Reload
          </button>
        </div>
      </div>
    );
  }

  const handleBack = () => {
    // A group chat goes back to its calendar: the plan page is for plans
    // with a host and an RSVP, which a gathering group isn't yet.
    if (!fromMe && interestGroup?.calendarShareId) {
      router.push(`/org/${interestGroup.calendarShareId}`);
      return;
    }
    router.push(fromMe ? "/me" : `/p/${eventGroupId}`);
  };

  const formattedDate = planDate
    ? new Date(planDate).toLocaleDateString("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
      })
    : null;

  // Server-stored time strings can come in 24h ("07:00") — normalize to
  // 12h with no leading zero ("7:00 AM") for display.
  const formattedTime = (() => {
    if (!planTimeString) return null;
    if (/[APap][Mm]/.test(planTimeString)) return planTimeString;
    const [h, m] = planTimeString.split(":").map(Number);
    if (isNaN(h)) return planTimeString;
    const period = h >= 12 ? "PM" : "AM";
    const hour12 = h % 12 || 12;
    return `${hour12}:${String(m || 0).padStart(2, "0")} ${period}`;
  })();

  // Universal Link to /c/{notificationId} — same handler as the iOS deep
  // link entry route. Encodes the user's specific RSVP so the iOS app opens
  // the right plan chat. QR code on desktop renders this so a phone scan
  // routes through the app's own /c/ handling.
  const appLinkUrl = notificationId ? `${SITE_URL}/c/${notificationId}` : null;
  const iosDeepLink = notificationId ? `leaf://planChat?planId=${notificationId}` : null;

  const handleOpenInApp = () => {
    if (!iosDeepLink) return;
    window.location.href = iosDeepLink;
    // Fall back to App Store if the app isn't installed.
    setTimeout(() => {
      window.location.href = APP_STORE_URL;
    }, 1500);
  };

  return (
    <div className={`${fitParent ? "h-full" : "h-dvh"} flex flex-col md:flex-row bg-zinc-50 overflow-hidden`}>
      {/* Mobile-only top header (no sidebar shown). On desktop the sidebar carries the same nav. */}
      <header className={`${hidePlanDetails ? "hidden" : "md:hidden"} bg-white border-b border-zinc-200 px-4 py-3 flex items-center gap-3 z-10 shrink-0`}>
        <button
          onClick={handleBack}
          aria-label="Back"
          className="p-1.5 -ml-1.5 text-zinc-500 hover:text-zinc-900 rounded-lg"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-medium truncate">{planTitle || "Plan chat"}</h1>
          <p className="text-xs text-zinc-500 truncate">
            {[
              formattedDate,
              formattedTime,
              attendeeCount != null ? attendeeLabel(attendeeCount) : `${messages.length} message${messages.length === 1 ? "" : "s"}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {device === "ios" && iosDeepLink && (
          <button
            onClick={handleOpenInApp}
            className="text-xs text-zinc-500 hover:text-zinc-900 underline"
          >
            Open in app
          </button>
        )}
      </header>

      {/* Desktop sidebar with plan details */}
      {!hidePlanDetails && (
      <aside className="hidden md:flex md:flex-col md:w-80 lg:w-96 bg-white border-r border-zinc-200 overflow-y-auto shrink-0">
        <div className="p-6 space-y-6">
          <button
            onClick={handleBack}
            className="flex items-center gap-2 text-sm text-zinc-500 hover:text-zinc-900 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> {fromMe ? "Back to your week" : "Back to calendar"}
          </button>

          <div>
            <p className="text-xs uppercase tracking-wider font-bold text-zinc-400 mb-2">
              Plan
            </p>
            <h1 className="text-2xl font-light tracking-tight text-zinc-900 leading-tight">
              {planTitle || "Plan chat"}
            </h1>
          </div>

          <div className="space-y-3 text-sm">
            {(formattedDate || formattedTime) && (
              <div className="flex items-start gap-2.5">
                <Calendar className="w-4 h-4 mt-0.5 text-zinc-400 shrink-0" />
                <div className="text-zinc-700">
                  {formattedDate}
                  {formattedDate && formattedTime && <span className="text-zinc-400"> · </span>}
                  {formattedTime}
                </div>
              </div>
            )}
            {planLocationName && (
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 mt-0.5 text-zinc-400 shrink-0" />
                <div className="text-zinc-700">{planLocationName}</div>
              </div>
            )}
            {attendeeCount != null && (
              <div className="flex items-start gap-2.5">
                <Users className="w-4 h-4 mt-0.5 text-zinc-400 shrink-0" />
                <div className="text-zinc-700">
                  {attendeeLabel(attendeeCount)}
                </div>
              </div>
            )}
          </div>

          {planDescription && (
            <div className="pt-4 border-t border-zinc-100">
              <p className="text-xs uppercase tracking-wider font-bold text-zinc-400 mb-2">
                About
              </p>
              <p className="text-sm text-zinc-700 leading-relaxed whitespace-pre-wrap">
                {planDescription}
              </p>
            </div>
          )}

          {/* Open-in-app CTA: desktop opens QR modal; iOS fires deep link with
              App Store fallback; Android is hidden (Leaf is iOS-only). */}
          {device !== "android" && iosDeepLink && (
            <div className="pt-4 border-t border-zinc-100">
              {device === "desktop" ? (
                <button
                  onClick={() => setShowQrModal(true)}
                  className="block w-full border border-zinc-200 py-2.5 text-xs uppercase tracking-wider font-bold text-center rounded-lg hover:bg-zinc-50 transition-colors text-zinc-900"
                >
                  Open in Leaf app
                </button>
              ) : (
                <button
                  onClick={handleOpenInApp}
                  className="block w-full border border-zinc-200 py-2.5 text-xs uppercase tracking-wider font-bold text-center rounded-lg hover:bg-zinc-50 transition-colors text-zinc-900"
                >
                  Open in Leaf app
                </button>
              )}
              <p className="text-[11px] text-zinc-400 text-center mt-2">
                Push notifications, split bill, save photos
              </p>
            </div>
          )}
        </div>
      </aside>
      )}

      {/* QR modal — desktop only. Encodes the Universal Link to /c/{notificationId}
          so a scan from iPhone opens the plan chat in the app (or App Store). */}
      {showQrModal && appLinkUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/60 backdrop-blur-sm p-4"
          onClick={() => setShowQrModal(false)}
        >
          <div
            className="bg-white rounded-2xl p-8 max-w-sm w-full relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowQrModal(false)}
              aria-label="Close"
              className="absolute top-4 right-4 p-1.5 text-zinc-400 hover:text-zinc-900 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 mb-2 text-zinc-900">
              <Smartphone className="w-5 h-5" />
              <h3 className="text-lg font-medium">Open in Leaf app</h3>
            </div>
            <p className="text-sm text-zinc-500 mb-6">
              Scan with your iPhone to open this chat in the Leaf app — or
              install it from the App Store if you don&rsquo;t have it yet.
            </p>
            <div className="flex justify-center bg-white border border-zinc-200 rounded-xl p-4">
              <QRCodeSVG value={appLinkUrl} size={220} level="M" />
            </div>
            <p className="text-[11px] text-zinc-400 text-center mt-4 break-all">
              {appLinkUrl}
            </p>
          </div>
        </div>
      )}

      {/* Chat column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Desktop-only mini-header for the chat column. When
            hidePlanDetails is set, the sidebar is gone and this header
            becomes the ONLY place the owner sees which plan they're
            looking at — so promote plan title + date-line + attendee
            count into it. Standalone /chat (hidePlanDetails=false)
            keeps the terse "Chat · N messages" header because the
            sidebar already carries the context. */}
        <header className="hidden md:flex bg-white border-b border-zinc-200 px-6 py-4 items-center gap-3 shrink-0">
          <div className="flex-1 min-w-0">
            {hidePlanDetails ? (
              <>
                <h2 className="text-sm font-semibold text-zinc-900 truncate pr-8">
                  {planTitle || "Plan chat"}
                </h2>
                <p className="text-xs text-zinc-500 truncate">
                  {[
                    formattedDate,
                    formattedTime,
                    attendeeCount != null
                      ? `${attendeeCount} attendee${attendeeCount === 1 ? "" : "s"}`
                      : null,
                    `${messages.length} message${messages.length === 1 ? "" : "s"}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </>
            ) : (
              <>
                <h2 className="text-sm font-medium text-zinc-900">Chat</h2>
                <p className="text-xs text-zinc-500">
                  {messages.length} message{messages.length === 1 ? "" : "s"}
                </p>
              </>
            )}
          </div>
        </header>

        {interestGroup && interestGroup.state !== "off" && !leftGroup && (
          <div className="bg-emerald-50 border-b border-emerald-100 px-4 md:px-6 py-2.5 shrink-0 text-xs text-emerald-900">
            {interestGroup.state === "on" ? (
              <>
                <span className="font-semibold">It&rsquo;s on</span>
                {interestGroup.nightLabel ? ` · ${interestGroup.nightLabel}` : ""}
                {` · ${interestGroup.confirmed} going`}
                {interestGroup.booked ? " · Booked" : " · Booking in progress"}
              </>
            ) : (
              <>
                {/* No "0 of 3": until someone's in, just the night and when
                    it's decided. */}
                {interestGroup.confirmed > 0 ? (
                  <>
                    <span className="font-semibold">
                      {interestGroup.confirmed} of {interestGroup.minConfirmed} going
                    </span>
                    {interestGroup.nightLabel ? ` for ${interestGroup.nightLabel}` : ""}
                  </>
                ) : (
                  <span className="font-semibold">{interestGroup.nightLabel || "This night"}</span>
                )}
                {interestGroup.deadlineLabel ? ` · RSVP by ${interestGroup.deadlineLabel}` : ""}
              </>
            )}
          </div>
        )}

        <div
          ref={messagesContainerRef}
          className="flex-1 overflow-y-auto px-4 md:px-6 py-4 space-y-3"
        >
          {messages.length === 0 ? (
            <div className="text-center text-sm text-zinc-400 py-12">
              No messages yet. Say hi!
            </div>
          ) : (
            messages.map((msg, idx) => {
              const prev = idx > 0 ? messages[idx - 1] : null;
              // A line naming the day, before the first message of each day.
              const day = messageDay(msg.timestamp);
              const prevDay = prev ? messageDay(prev.timestamp) : null;
              const newDay = Boolean(day && (!prevDay || !sameDay(day, prevDay)));
              const sameUser =
                prev &&
                !newDay &&
                prev.from === msg.from &&
                !prev.type &&
                !msg.type &&
                Math.abs((msg.timestamp || 0) - (prev.timestamp || 0)) < 60;
              // Someone who hasn't answered sees Leaf's cards (to answer) but
              // only a blur of the conversation until they say Going.
              const blurred = (viewerCanAnswer || declinedView) && msg.from !== "leaf_ai";
              const row = (
                <MessageRow
                  key={msg.message_id || `${msg.timestamp}-${idx}`}
                  message={msg}
                  user={users.get(msg.from)}
                  isFromCurrentUser={msg.from === currentUserIdRef.current}
                  hideAvatar={Boolean(sameUser)}
                  currentUserId={currentUserIdRef.current}
                  billHref={notificationId ? `/bill/${notificationId}` : null}
                  onReact={
                    planCancelled || viewerCanAnswer || declinedView || leftGroup
                      ? undefined
                      : (emoji) => reactToMessage(msg, emoji)
                  }
                  onClaimBooking={
                    interestGroup?.state === "on" && interestGroup.bookingAskOpen && !interestGroup.viewer
                      ? claimBooking
                      : undefined
                  }
                  answer={
                    viewerCanAnswer && msg.message_id === answerAnchorId
                      ? { onAnswer: answerInterest, answering, error: answerError }
                      : undefined
                  }
                  night={
                    interestGroup
                      ? {
                          title: planTitle,
                          nightLabel: interestGroup.nightLabel,
                          deadlineLabel: interestGroup.deadlineLabel,
                          minConfirmed: interestGroup.minConfirmed,
                          confirmed: interestGroup.confirmed,
                          youreGoing: !interestGroup.viewer,
                        }
                      : undefined
                  }
                />
              );
              const body = blurred ? (
                <div
                  key={msg.message_id || `${msg.timestamp}-${idx}`}
                  aria-hidden="true"
                  className="blur-[5px] select-none pointer-events-none"
                >
                  {row}
                </div>
              ) : (
                row
              );
              if (!newDay || !day) return body;
              return (
                <Fragment key={`day-${msg.message_id || `${msg.timestamp}-${idx}`}`}>
                  <div role="separator" className="flex items-center gap-3 pt-2">
                    <span className="h-px flex-1 bg-zinc-200" />
                    <span className="text-[11px] font-medium text-zinc-400">{dayLabel(day)}</span>
                    <span className="h-px flex-1 bg-zinc-200" />
                  </div>
                  {body}
                </Fragment>
              );
            })
          )}
        </div>

        {leftGroup ? (
          <div role="status" className="bg-zinc-50 border-t border-zinc-200 px-4 md:px-6 py-4 shrink-0 text-center">
            <p className="text-sm font-medium text-zinc-900">You&rsquo;re out of this one</p>
            <p className="mt-0.5 text-xs text-zinc-500">Thanks for letting the group know.</p>
          </div>
        ) : declinedView ? (
          <div role="status" className="bg-zinc-50 border-t border-zinc-200 px-4 md:px-6 py-3 shrink-0 flex items-center justify-center gap-3 text-sm">
            <span className="text-zinc-600">You said you can&rsquo;t make it.</span>
            <button
              type="button"
              onClick={() => answerInterest("going")}
              disabled={answering !== null}
              className="font-medium text-zinc-900 underline underline-offset-2 disabled:opacity-50"
            >
              {answering === "going" ? "Saving…" : "I can go after all"}
            </button>
            {answerError && <span className="text-xs text-rose-600">{answerError}</span>}
          </div>
        ) : viewerCanAnswer && answerAnchorId ? (
          // The buttons sit under Leaf's ask in the thread; this just says why
          // there's no composer.
          <div className="bg-white border-t border-zinc-200 px-4 md:px-6 py-3 shrink-0 text-center text-sm text-zinc-500">
            Tap Going above to see the conversation and chat with the group.
          </div>
        ) : viewerCanAnswer ? (
          // A viewer reads but can't post until they say they're going (the
          // RTDB rules hold that line too).
          <div className="bg-white border-t border-zinc-200 px-4 md:px-6 py-3 shrink-0 space-y-2.5">
            <p className="text-sm text-zinc-900">
              <span className="font-medium">Going{interestGroup.nightLabel ? ` ${interestGroup.nightLabel}` : ""}?</span>
              <span className="text-zinc-500">
                {interestGroup.state === "on"
                  ? " It’s on. Say you’re going to chat with the group."
                  : interestGroup.deadlineLabel
                    ? ` Needs ${interestGroup.minConfirmed} · RSVP by ${interestGroup.deadlineLabel}.`
                    : " Say you’re going to chat with the group."}
              </span>
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => answerInterest("going")}
                disabled={answering !== null}
                className="flex-1 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
              >
                {answering === "going" ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Going"}
              </button>
              <button
                type="button"
                onClick={() => answerInterest("cant_make_it")}
                disabled={answering !== null}
                className="flex-1 rounded-lg border border-zinc-200 px-4 py-2.5 text-sm font-medium text-zinc-900 disabled:opacity-50"
              >
                {answering === "cant_make_it" ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Can’t make it"}
              </button>
            </div>
            {answerError && <p className="text-xs text-rose-600">{answerError}</p>}
          </div>
        ) : planCancelled ? (
          <div
            role="status"
            className="bg-zinc-50 border-t border-zinc-200 px-4 md:px-6 py-4 shrink-0 text-center"
          >
            {interestGroup?.state === "off" ? (
              <>
                <p className="text-sm font-medium text-zinc-900">Not enough people this time</p>
                <p className="mt-0.5 text-xs text-zinc-500">This one&rsquo;s off. Earlier messages are still here.</p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-zinc-900">This plan was cancelled</p>
                <p className="mt-0.5 text-xs text-zinc-500">The chat is closed. Earlier messages are still here.</p>
              </>
            )}
          </div>
        ) : (
        <div className="bg-white border-t border-zinc-200 px-4 md:px-6 py-3 shrink-0">
          {/* Deliberately NOT a <form>. Chrome only offers credit-card autofill
              inside a form context, and it ignores autocomplete="off" for
              payment/address suggestions — so a lone unnamed field in a form
              got heuristically classified as a card field and popped the
              "Pay now / Pay later" sheet over the composer. A div + explicit
              Enter handling removes the form context entirely; the name/type
              and the password-manager opt-outs below stop the field from
              looking anonymous to the remaining heuristics. */}
          <div className="flex items-end gap-2">
            <textarea
              ref={composerRef}
              rows={1}
              enterKeyHint="enter"
              value={composeText}
              onChange={(e) => setComposeText(e.target.value)}
              onKeyDown={(e) => {
                // On a computer Enter sends and Shift+Enter is a new line. On a
                // phone or tablet (no Shift key) Return is a new line and the
                // send button sends. Never while an IME is still composing.
                const touch = window.matchMedia("(pointer: coarse)").matches;
                if (e.key === "Enter" && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              name="chat-message"
              id="chat-message"
              placeholder="Message"
              className="flex-1 resize-none overflow-y-auto border border-zinc-200 rounded-lg px-4 py-2.5 text-sm leading-5 focus:outline-none focus:border-zinc-400"
              maxLength={2000}
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore
              data-form-type="other"
            />
            <button
              type="button"
              onClick={handleSend}
              disabled={!composeText.trim() || sending}
              className="bg-zinc-900 text-white p-2.5 rounded-lg disabled:opacity-40"
              aria-label="Send"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}

// The email way in, for someone whose RSVP or host seat is on an email with
// no phone behind it: a phone code would open a different, empty account.
function EmailSignInModal({ onClose }: { onClose: () => void }) {
  const email = useEmailCodeSignIn(() => {
    window.location.reload();
  });
  const field =
    "w-full px-3 py-2 text-base border border-zinc-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-zinc-300 mb-3";
  const primary =
    "w-full py-2.5 text-sm font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-700 disabled:opacity-50 transition-colors";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-6 relative text-left">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-600"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>
        <h3 className="text-sm font-semibold text-zinc-900">Sign in to Leaf</h3>
        <p className="text-xs text-zinc-500 mb-4">
          {email.step === "email"
            ? "Use the email you RSVP\u2019d or host with. We\u2019ll send you a code."
            : `Enter the 6-digit code we sent to ${email.email.trim()}.`}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void (email.step === "email" ? email.sendCode() : email.verify());
          }}
        >
          {email.step === "email" ? (
            <input
              type="email"
              value={email.email}
              onChange={(e) => email.setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              aria-label="Email"
              className={field}
              autoFocus
            />
          ) : (
            <input
              type="text"
              inputMode="numeric"
              value={email.code}
              onChange={(e) => email.setCode(e.target.value)}
              placeholder="Enter code"
              autoComplete="one-time-code"
              aria-label="Code"
              className={`${field} text-center tracking-widest`}
              autoFocus
            />
          )}
          {email.error && <p role="alert" className="text-xs text-red-500 mb-2">{email.error}</p>}
          <button type="submit" disabled={email.busy} className={primary}>
            {email.step === "email"
              ? email.busy ? "Sending\u2026" : "Email me a code"
              : email.busy ? "Checking\u2026" : "Sign in"}
          </button>
        </form>
        {email.step === "code" && (
          <button
            type="button"
            onClick={email.restart}
            className="w-full text-xs text-zinc-400 hover:text-zinc-600 mt-2"
          >
            Use a different email
          </button>
        )}
      </div>
    </div>
  );
}

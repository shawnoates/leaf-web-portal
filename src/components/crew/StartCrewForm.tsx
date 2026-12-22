"use client";

/**
 * Start a crew from the web, one question a screen. First what it's for:
 *   - Get together regularly: how often, then where (somewhere new: the kinds
 *     of place and a few to start the book; or always the same place) and who
 *     books;
 *   - Follow a team or a show ("76ers home games"): which one (its real dates,
 *     previewCrewFollow), how many (about one a month by vote, every one, or
 *     the ones you pick), and for a team, at the game or at a bar;
 *   - Plan one night: where (or a birthday party, /birthday);
 *   - When it's nice out (BETA): a place and the weather it needs.
 * Then a name and who's in, sign in (Google, email or phone: the same Leaf
 * account the app and calendars use; skipped when signed in), and the crew
 * exists. The last step hands back the invite link to send the group and the
 * organizer's own crew page, plus texts for anyone who signed in without a
 * phone, and calendar availability after Google.
 *
 * `repurpose`: What's next for a crew that already exists (its page, after a
 * one-night crew's night): the same questions, then its name instead of
 * who's in; no sign-in and no invites. The people stay, and everyone else
 * hears what's next (repurposeCrew).
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { CalendarCheck, Check, ChevronLeft, Copy, MapPin, PartyPopper, Repeat, Search, Share, Sun, Ticket, X } from "lucide-react";
import Parse from "@/lib/parse-client";
import { trackMarketingEvent } from "@/components/marketing/analytics";
import LeafSignIn, { type SignInMethod } from "@/components/LeafSignIn";
import VenueSearch from "@/components/VenueSearch";
import StarterPlaces, { type StarterArea, type StarterPlace } from "@/components/crew/StarterPlaces";

const PACES = [
  { days: 7, label: "Every week" },
  { days: 14, label: "Every 2 weeks" },
  { days: 28, label: "Every month" },
];
const WEEK = ["S", "M", "T", "W", "T", "F", "S"];
const WEEK_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TRIGGER_TIMES = [{ time: "14:00", label: "Afternoon" }, { time: "18:00", label: "Evening" }];

/** What the crew is for: the first question, and which ones follow. */
type Kind = "regular" | "follow" | "once" | "weather";
type Question = "what" | "pace" | "where" | "team" | "often" | "watch" | "weather" | "who" | "name";
type Step = Question | "signin" | "done";
/** Following a team or a show: how the crew runs it (crew-follow.js on the server). */
type FollowMode = "vote" | "each" | "picked";
/** Someone already on Leaf, picked before the form opened (people you go out with). */
export type CrewPerson = { userId: string; name: string };
type Created = { crewId: string; link: string; inviteLink: string };
/** A date of what's followed (previewCrewFollow): a game says who it's against and whether it's at home. */
type FollowDate = { key: string; date: string; time: string | null; title: string; label: string | null; home: boolean | null; venueName: string; watchParty: boolean };
type Found = { kind: "team" | "event" | null; title: string | null; short: string | null; side: "home" | "away" | "all"; games: FollowDate[] };

const KINDS: { kind: Kind; title: string; sub: string; icon: ReactNode; tag?: string }[] = [
  { kind: "regular", title: "Get together regularly", sub: "Every week, every month. Leaf finds a night that works.", icon: <Repeat size={20} aria-hidden /> },
  { kind: "follow", title: "Follow a team or a show", sub: "Your team\u2019s games, a comedian\u2019s tour. Each date can be a get-together.", icon: <Ticket size={20} aria-hidden />, tag: "NEW" },
  { kind: "once", title: "Plan one night", sub: "A birthday, a reunion, a send-off. It can keep going after.", icon: <PartyPopper size={20} aria-hidden /> },
  { kind: "weather", title: "When it\u2019s nice out", sub: "A rooftop or a beach, when the forecast looks good.", icon: <Sun size={20} aria-hidden />, tag: "BETA" },
];
const FLOWS: Record<Kind, Question[]> = {
  regular: ["what", "pace", "where", "who"],
  follow: ["what", "team", "often", "watch", "who"],
  once: ["what", "where", "who"],
  weather: ["what", "weather", "who"],
};
/** A vote's dates: from this many days out, up to the first window that has some (as the server picks them). */
const VOTE_FROM_DAYS = 5;
const VOTE_TO_DAYS = [40, 90];
const VOTE_DATES = 4;
/** Ticked dates a crew can follow. */
const MAX_PICKED = 30;

const field = "h-12 w-full rounded-2xl border border-fm-line bg-fm-canvas px-4 text-base text-fm-ink placeholder:text-fm-muted focus:border-fm-accent focus:outline-none";
const primary = "flex h-12 w-full items-center justify-center gap-2 rounded-full bg-fm-accent px-6 text-[15px] font-bold text-fm-canvas transition hover:brightness-105 disabled:opacity-60";
const choiceBase = "flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition";
const choiceOn = "border-fm-accent bg-fm-card ring-1 ring-fm-accent";
const choiceOff = "border-fm-line bg-fm-surface hover:border-fm-ink-2";

const todayYmd = () => new Date().toLocaleDateString("en-CA");
/** Friday through Sunday, the same as the server's weekends (crew-follow.js onRuleDays). */
const isWeekend = (ymd: string) => [5, 6, 0].includes(new Date(`${ymd}T12:00:00Z`).getUTCDay());
const daysFrom = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
/** "Wed 12/23" */
const dayLabel = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric", timeZone: "UTC" }).replace(",", "");
/** "7:30 PM" */
const timeLabel = (hhmm: string | null) => {
  if (!hhmm) return "Time TBA";
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
/** A game's other team, shorter: "vs. Hawks" → "Hawks"; a show: its venue. */
const shortLabel = (g: FollowDate) => (g.label || g.venueName || "").replace(/^(vs\.|at)\s+/, "");

export default function StartCrewForm({ onOpenCrew, people = [], suggestedName = "", source = "landing", fromCalendar = null, repurpose = null }: {
  /** In the dashboard: open the new crew there instead of leaving for its page. */
  onOpenCrew?: (crewId: string) => void;
  /** Invited by account when the crew is made ("Start a crew with Maya and Dev"). */
  people?: CrewPerson[];
  suggestedName?: string;
  /** Where it started, for friendMode.enabledVia ("me", "landing", …). */
  source?: string;
  /** Started from a calendar's prompt: credited to it, and its places can start the book. */
  fromCalendar?: { id: string; name: string | null } | null;
  /** What's next for an existing crew: its name now, what saves the new direction, and whether this person takes over organizing it. */
  repurpose?: { crewName: string; takesOver?: boolean; submit: (params: Record<string, unknown>) => Promise<void> } | null;
} = {}) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [step, setStep] = useState<Step>("what");

  const [seedBook, setSeedBook] = useState(true);
  const [crewName, setCrewName] = useState(repurpose ? repurpose.crewName : suggestedName);
  // The name Leaf filled in (from the team), replaced when what's followed changes, never once typed over.
  // A crew that's getting a new direction keeps its name unless it follows a team now.
  const autoName = useRef(repurpose ? repurpose.crewName : suggestedName ? null : "");
  const [pace, setPace] = useState(14);
  // Where a regular or one-night crew goes: its kinds of place, roughly where, and the places tapped to start the book.
  const [starter, setStarter] = useState<StarterPlace[]>([]);
  const [placeKinds, setPlaceKinds] = useState<string[]>([]);
  const [area, setArea] = useState<StarterArea | null>(null);
  // "Always the same place": one place, no book (venue rotation off, as the crew page's settings set it).
  const [samePlace, setSamePlace] = useState(false);
  const [onePlace, setOnePlace] = useState<{ placeId: string; name: string; address: string; kind?: "place" | "address" } | null>(null);
  const [oneQuery, setOneQuery] = useState("");
  // "Who books each night?": the organizer, or the crew takes turns (a crew that repeats and moves around).
  const [takeTurns, setTakeTurns] = useState(false);

  // Following a team or a show.
  const [followQuery, setFollowQuery] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [looking, setLooking] = useState(false);
  const lookup = useRef(0);
  const [side, setSide] = useState<"home" | "all">("home");
  // "Weekends": only the dates Friday through Sunday (the server keeps it on the rule).
  const [onDays, setOnDays] = useState<"any" | "weekend">("any");
  const [mode, setMode] = useState<FollowMode>("vote");
  const [picked, setPicked] = useState<string[]>([]);
  const [watchAt, setWatchAt] = useState<"game" | "bar">("game");

  // When it's nice out: a place, with its rule.
  const [place, setPlace] = useState<{ placeId?: string | null; name: string } | null>(null);
  const [trigQuery, setTrigQuery] = useState("");
  const [minF, setMinF] = useState(80);
  const [noRain, setNoRain] = useState(true);
  const [days, setDays] = useState<number[]>([6, 0]);
  const [trigTime, setTrigTime] = useState("14:00");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Created | null>(null);
  const [copied, setCopied] = useState(false);
  const [how, setHow] = useState<SignInMethod | null>(null);
  const [hasPhone, setHasPhone] = useState(true);
  const [textPhone, setTextPhone] = useState("");
  const [textsOn, setTextsOn] = useState(false);

  const isTeam = found?.kind === "team";
  // Following a show (not a team): no at-the-game-or-a-bar question.
  const flow = (kind === "follow" && found && !isTeam ? FLOWS.follow.filter((q) => q !== "watch") : FLOWS[kind || "regular"])
    // An existing crew: its people stay; the last question is its name.
    .map((q): Question => (repurpose && q === "who" ? "name" : q));
  const at = flow.indexOf(step as Question);
  const atBar = kind === "follow" && isTeam && watchAt === "bar";
  // Goes somewhere Leaf picks from a book: the places to start it with.
  const usesBook = (kind === "regular" || kind === "once") ? !samePlace : atBar;
  const needsStarter = usesBook && !(fromCalendar && seedBook);
  const canTakeTurns = kind === "regular" && !samePlace;

  // What's followed: its dates as the crew sees them (home games only, unless all).
  const dates = useMemo(() => (found?.games || []).filter((g) => (!isTeam || side === "all" || g.home) && (onDays === "any" || isWeekend(g.date))), [found, isTeam, side, onDays]);
  const homeLeft = (found?.games || []).filter((g) => g.home).length;
  const noun = isTeam ? (side === "home" ? "home game" : "game") : "date";
  const savedQuery = isTeam && found?.short ? `${found.short} ${side === "home" ? "home games" : "games"}` : followQuery.trim();
  const arena = (found?.games || []).find((g) => g.home)?.venueName || null;
  // The vote's first dates, as the server will pick them (crew-follow.js voteDatesFrom).
  const firstVote = useMemo(() => {
    const today = todayYmd();
    for (const to of VOTE_TO_DAYS) {
      let ok = dates.filter((g) => {
        const d = daysFrom(today, g.date);
        return d >= VOTE_FROM_DAYS && d <= to && (watchAt === "bar" || (!g.watchParty && g.home !== false));
      });
      if (watchAt !== "bar" && ok.length) ok = ok.filter((g) => g.venueName === ok[0].venueName);
      if (ok.length) return ok.slice(0, VOTE_DATES);
    }
    return [];
  }, [dates, watchAt]);

  // Look up what's followed as they type: its real dates, nothing saved.
  useEffect(() => {
    const q = followQuery.trim();
    if (q.length < 3) { setFound(null); setLooking(false); return; }
    const n = ++lookup.current;
    setLooking(true);
    const t = setTimeout(async () => {
      try {
        const r = (await Parse.Cloud.run("previewCrewFollow", { query: q, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })) as Found;
        if (n !== lookup.current) return;
        setFound(r);
        setSide(r.side === "away" || (r.side === "all" && /\ball\b/i.test(q)) ? "all" : "home");
        // "76ers games on the weekend": start on Weekends.
        setOnDays(/\bweekends?\b/i.test(q) ? "weekend" : "any");
        setPicked([]);
      } catch (e) {
        if (n === lookup.current) { setFound(null); setError(e instanceof Error ? e.message : "Couldn't look that up."); }
      } finally {
        if (n === lookup.current) setLooking(false);
      }
    }, 500);
    return () => clearTimeout(t);
  }, [followQuery]);

  // Each screen is its own height: a new one starts at the form's top, in view.
  const box = useRef<HTMLDivElement>(null);
  const go = (to: Step) => {
    setError("");
    setStep(to);
    const el = box.current;
    // In a sheet (an existing crew), the sheet scrolls back to the top.
    if (el && (repurpose || el.getBoundingClientRect().top < 0)) {
      el.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  };
  const back = () => {
    if (step === "signin") { go("who"); return; }
    if (at > 0) go(flow[at - 1]);
  };

  /** Each question's own check, then the next one (the last one starts the crew). */
  const next = async () => {
    if (step === "what" && !kind) { setError("Pick what the crew is for."); return; }
    if (step === "where" && samePlace && !onePlace) { setError("Pick the place the crew meets."); return; }
    if ((step === "where" || step === "watch") && needsStarter && starter.length === 0) { setError(area ? "Tap at least one place to start the book." : "Say where, then tap at least one place."); return; }
    if (step === "team" && !dates.length) { setError(looking ? "Still looking…" : "Type a team, a comedian or a band Leaf can find dates for."); return; }
    if (step === "often" && mode === "picked" && !picked.length) { setError(`Tick at least one ${noun}.`); return; }
    if (step === "weather" && !place) { setError("Pick the place to go when it's nice."); return; }
    if (step === "weather" && days.length === 0) { setError("Pick at least one day."); return; }
    if (step === "name") {
      if (crewName.trim().length < 2) { setError("Give the crew a name."); return; }
      await create();
      return;
    }
    if (step === "who") {
      if (!crewName.trim()) { setError("Give the crew a name, like \"Thursday dinners\"."); return; }
      setError("");
      trackMarketingEvent("friend_mode_cta_click", { surface: "friends_page_form" });
      if (Parse.User.current()) { await create(); return; }
      go("signin");
      return;
    }
    const to = flow[at + 1];
    // The name from what's followed ("76ers crew"), until they type their own.
    if ((to === "who" || to === "name") && kind === "follow" && autoName.current !== null && (crewName === autoName.current || !crewName.trim())) {
      const name = `${found?.short || savedQuery} crew`.slice(0, 60);
      autoName.current = name;
      setCrewName(name);
    }
    go(to);
  };

  const create = async () => {
    setBusy(true); setError("");
    try {
      const follow = kind === "follow"
        ? { kind: "event", query: savedQuery, mode, where: atBar ? "bar" : "game", ...(mode === "picked" ? { picked } : {}), ...(onDays === "weekend" ? { days: "weekend" } : {}) }
        : null;
      // What the crew is for, and where: the same for a new crew and a new direction.
      const setup = {
        name: crewName.trim(),
        rhythmDays: kind === "regular" ? pace : 28,
        oneTime: kind === "once",
        ...(kind === "weather" && place ? {
          triggerOnly: true,
          trigger: { kind: "weather", minF, noRain, days, time: trigTime },
          triggerPlace: { placeId: place.placeId || null, name: place.name },
        } : {}),
        // By vote it's a regular crew; every date or the picked ones, only the follow starts nights.
        ...(follow ? { trigger: follow, ...(mode !== "vote" ? { triggerOnly: true } : {}) } : {}),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...((kind === "regular" || kind === "once") && samePlace && onePlace
          ? { fixedPlace: { placeId: onePlace.placeId, label: onePlace.name, address: onePlace.address, kind: onePlace.kind || "place" } }
          : usesBook ? { placeKinds, area, starterPlaces: starter } : {}),
        ...(canTakeTurns && takeTurns ? { hostRotation: true } : {}),
      };
      if (repurpose) {
        await repurpose.submit(setup);
        trackMarketingEvent("friend_mode_crew_repurposed", { kind: kind || "regular", ...(follow ? { followMode: mode } : {}) });
        return;
      }
      const r = (await Parse.Cloud.run("createFriendCrew", {
        ...setup,
        invitees: people.map((p) => ({ userId: p.userId })),
        source,
        ...(fromCalendar ? { fromCalendarId: fromCalendar.id, seedFromCalendar: seedBook } : {}),
      })) as Created;
      setCreated(r);
      setHasPhone(Boolean(Parse.User.current()?.get("phone")));
      go("done");
      trackMarketingEvent("friend_mode_crew_created", { surface: "friends_page", oneTime: kind === "once", kind: kind || "regular", ...(follow ? { followMode: mode } : {}) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the crew. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const turnOnTexts = async () => {
    if (!created) return;
    const d = textPhone.replace(/\D/g, "");
    if (d.length < 10) { setError("Enter a 10-digit phone number."); return; }
    setBusy(true); setError("");
    try {
      await Parse.Cloud.run("setCrewTexts", { crewId: created.crewId, on: true, phone: `+1${d.slice(-10)}` });
      setTextsOn(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't turn on texts.");
    } finally { setBusy(false); }
  };

  const connectCalendar = async () => {
    if (!created) return;
    setBusy(true); setError("");
    try {
      const r = (await Parse.Cloud.run("createGoogleCalendarConnectUrl", { returnTo: created.link })) as { url: string };
      window.location.href = r.url;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't connect your calendar.");
      setBusy(false);
    }
  };

  const inviteText = created ? `Join ${crewName.trim()} on Leaf. It finds a night that works for all of us: ${created.inviteLink}` : "";
  const copy = async () => {
    if (!created) return;
    await navigator.clipboard?.writeText(created.inviteLink).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  const share = async () => {
    if (!created) return;
    if (navigator.share) await navigator.share({ text: inviteText }).catch(() => {});
    else await copy();
  };

  const doneLine = kind === "weather" && place
    ? `Send the link to the group. Leaf watches the forecast at ${place.name} and invites everyone when a good day comes up.`
    : kind === "follow" && mode === "vote"
      ? `Send the link to the group. As soon as one of them joins, Leaf puts the next few ${savedQuery} to a vote.`
      : kind === "follow" && mode === "picked"
        ? picked.length > 1 ? `Send the link to the group. The vote on which ${noun} to go to is open now, and the winner is the plan.` : `Send the link to the group. Leaf is asking everyone who\u2019s in.`
      : kind === "follow"
        ? `Send the link to the group. A week before each ${noun}, Leaf asks everyone who\u2019s in.`
        : "Send the link to the group. Leaf starts planning the first night as soon as one of them joins.";

  const question = step !== "signin" && step !== "done";

  return (
    <div ref={box} className={repurpose ? "flex scroll-mt-4 flex-col gap-5 text-left" : "flex scroll-mt-24 flex-col gap-5 rounded-[28px] border border-fm-line-dim bg-fm-surface p-5 text-left sm:p-7"}>
      {question && (
        <div className="flex min-h-11 items-center justify-between gap-3">
          {at > 0 ? (
            <button type="button" onClick={back} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-fm-ink hover:bg-fm-card">
              <ChevronLeft size={20} aria-hidden />
            </button>
          ) : (
            <span className="font-fm-mono text-[11px] uppercase tracking-[0.1em] text-fm-muted">{repurpose ? "Same people, something new" : "Start a crew · free"}</span>
          )}
          {kind && <span className="font-fm-mono text-[11px] tracking-[0.1em] text-fm-muted">{at + 1} / {flow.length}</span>}
        </div>
      )}

      {step === "what" && (
        <>
          <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">{repurpose ? "What\u2019s next?" : "What brings you together?"}</h2>
          <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="What the crew is for">
            {(repurpose ? KINDS.map((k) => (k.kind === "once" ? { ...k, title: "One more night", sub: "Somewhere new, or a place you know." } : k)) : KINDS).map((k) => (
              <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} onClick={() => { setKind(k.kind); setError(""); }}
                className={`${choiceBase} ${kind === k.kind ? choiceOn : choiceOff}`}>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${kind === k.kind ? "bg-fm-accent text-fm-canvas" : "bg-fm-card text-fm-accent"}`}>{k.icon}</span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-base font-bold leading-snug text-fm-ink">
                    {k.title}
                    {k.tag && <span className={`ml-2 inline-block rounded-md px-1.5 py-0.5 align-[2px] font-fm-mono text-[9px] leading-none tracking-[0.08em] ${k.tag === "NEW" ? "bg-fm-accent text-fm-canvas" : "border border-fm-accent text-fm-accent"}`}>{k.tag}</span>}
                  </span>
                  <span className="text-[13px] leading-snug text-fm-muted">{k.sub}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {step === "pace" && (
        <>
          <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">How often?</h2>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="How often">
            {PACES.map((p) => (
              <button key={p.days} type="button" role="radio" aria-checked={pace === p.days} onClick={() => setPace(p.days)}
                className={`flex h-12 items-center justify-center rounded-full border text-[15px] font-semibold transition ${pace === p.days ? "border-fm-accent bg-fm-accent text-fm-canvas" : "border-fm-line text-fm-ink hover:bg-fm-card"}`}>
                {p.label}
              </button>
            ))}
          </div>
          <p className="m-0 text-xs leading-relaxed text-fm-muted">Leaf picks a few nights that work for everyone and the crew votes. You can change this any time in Settings.</p>
        </>
      )}

      {step === "where" && (
        <>
          <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">{kind === "once" ? "Where to?" : "Where do you meet?"}</h2>
          {kind === "once" && !repurpose && (
            // A one-time night for a birthday has its own setup (/birthday): whose day, a vote or the host decides, the guests' perks.
            <Link
              href="/birthday?utm_source=crew_setup"
              onClick={() => trackMarketingEvent("crew_setup_birthday_tapped", { surface: source })}
              className="flex items-center gap-3 rounded-2xl border border-fm-line bg-fm-surface p-3 text-left hover:border-fm-ink-2"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/birthday-cake.jpg" alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-semibold text-fm-ink">For a birthday?</span>
                <span className="text-xs text-fm-muted">Plan a birthday party instead: guests vote, Leaf handles the rest.</span>
              </span>
              <span className="shrink-0 text-sm font-semibold text-fm-accent">Plan it &rarr;</span>
            </Link>
          )}
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Where you meet">
            {([[false, "Somewhere new"], [true, kind === "once" ? "I know the place" : "Always the same place"]] as const).map(([same, label]) => (
              <button key={label} type="button" role="radio" aria-checked={samePlace === same} onClick={() => setSamePlace(same)}
                className={`flex h-11 items-center justify-center rounded-full border text-sm font-semibold transition ${samePlace === same ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink hover:bg-fm-card"}`}>
                {label}
              </button>
            ))}
          </div>
          {samePlace ? (
            <>
              {onePlace ? (
                <div className="flex h-12 items-center gap-2.5 rounded-2xl border border-fm-accent bg-fm-canvas px-4 text-[15px]">
                  <MapPin size={16} aria-hidden className="shrink-0 text-fm-accent" />
                  <span className="min-w-0 flex-1 truncate">{onePlace.name}</span>
                  <button type="button" aria-label="Change the place" onClick={() => { setOnePlace(null); setOneQuery(""); }} className="flex h-11 w-11 items-center justify-center text-fm-muted hover:text-fm-ink"><X size={16} aria-hidden /></button>
                </div>
              ) : (
                <VenueSearch
                  value={oneQuery}
                  onChange={setOneQuery}
                  onSelect={(v) => setOnePlace({ placeId: v.placeId, name: v.name, address: v.address, kind: v.kind })}
                  placeholder="Home, the usual bar, an address…"
                  className={field}
                />
              )}
              <p className="m-0 text-xs leading-relaxed text-fm-muted">Leaf only finds the date. No book, and nobody&rsquo;s asked to book.</p>
            </>
          ) : (
            <>
              {fromCalendar && (
                <label className="flex items-start gap-3 rounded-2xl border border-fm-line bg-fm-card px-4 py-3 text-sm">
                  <input type="checkbox" checked={seedBook} onChange={(e) => setSeedBook(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-fm-accent)]" />
                  <span className="flex flex-col gap-0.5">
                    <span className="font-semibold text-fm-ink">Start the book with {fromCalendar.name ? `${fromCalendar.name}\u2019s` : "the calendar\u2019s"} places</span>
                    <span className="text-xs text-fm-muted">The spots its plans go to. Add your own any time.</span>
                  </span>
                </label>
              )}
              <StarterPlaces crewName={crewName} picked={starter} onPicked={setStarter} onKinds={setPlaceKinds} onArea={setArea} oneTime={kind === "once"} />
            </>
          )}
          {canTakeTurns && (
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-2 text-sm font-semibold text-fm-ink-2">Who books each night?</legend>
              <div className="grid grid-cols-2 gap-2">
                {([[false, "Me"], [true, "Take turns"]] as const).map(([turns, label]) => (
                  <button key={label} type="button" aria-pressed={takeTurns === turns} onClick={() => setTakeTurns(turns)}
                    className={`flex h-11 items-center justify-center rounded-full border text-sm font-semibold transition ${takeTurns === turns ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink hover:bg-fm-card"}`}>
                    {label}
                  </button>
                ))}
              </div>
              <p className="m-0 text-xs leading-relaxed text-fm-muted">
                {takeTurns
                  ? "Each night goes to the next person. Leaf gives them a heads-up first, and they can pass. You can change this in Settings."
                  : "Leaf asks you to book each night. You can switch to taking turns in Settings."}
              </p>
            </fieldset>
          )}
        </>
      )}

      {step === "team" && (
        <>
          <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">What are you following?</h2>
          <label className="flex h-12 items-center gap-2.5 rounded-2xl border border-fm-line bg-fm-canvas px-4 focus-within:border-fm-accent">
            <Search size={16} aria-hidden className="shrink-0 text-fm-muted" />
            <input
              value={followQuery}
              onChange={(e) => setFollowQuery(e.target.value)}
              placeholder="A team, a comedian, a band…"
              aria-label="A team or a show"
              autoComplete="off"
              maxLength={80}
              className="min-w-0 flex-1 bg-transparent! text-base text-fm-ink placeholder:text-fm-muted focus:outline-none"
            />
            {followQuery && (
              <button type="button" aria-label="Clear" onClick={() => setFollowQuery("")} className="flex h-11 w-11 shrink-0 items-center justify-center text-fm-muted hover:text-fm-ink"><X size={16} aria-hidden /></button>
            )}
          </label>
          {looking && !found && (
            <div className="h-[260px] animate-pulse rounded-2xl bg-fm-card" aria-label="Looking up dates" />
          )}
          {found && found.games.length > 0 && (
            <div className={`flex flex-col gap-3 rounded-2xl border border-fm-accent bg-fm-card p-4 transition ${looking ? "opacity-60" : ""}`}>
              <div className="flex flex-col">
                <span className="text-[17px] font-extrabold text-fm-ink">{found.title}</span>
                <span className="text-[13px] text-fm-muted">
                  {isTeam ? `${homeLeft} home game${homeLeft === 1 ? "" : "s"} left this season` : `${found.games.length} date${found.games.length === 1 ? "" : "s"} coming up`}
                </span>
              </div>
              {isTeam && (
                <div className="flex gap-1 rounded-xl bg-fm-canvas p-1" role="radiogroup" aria-label="Which games">
                  {([["home", "Home games"], ["all", "All games"]] as const).map(([s, label]) => (
                    <button key={s} type="button" role="radio" aria-checked={side === s} onClick={() => { setSide(s); setPicked([]); }}
                      className={`h-11 flex-1 rounded-lg text-sm font-semibold transition ${side === s ? "bg-fm-accent text-fm-canvas" : "text-fm-muted hover:text-fm-ink"}`}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-1 rounded-xl bg-fm-canvas p-1" role="radiogroup" aria-label="Which days">
                {([["any", "Any day"], ["weekend", "Weekends"]] as const).map(([d, label]) => (
                  <button key={d} type="button" role="radio" aria-checked={onDays === d} onClick={() => { setOnDays(d); setPicked([]); }}
                    className={`h-11 flex-1 rounded-lg text-sm font-semibold transition ${onDays === d ? "bg-fm-accent text-fm-canvas" : "text-fm-muted hover:text-fm-ink"}`}>
                    {label}
                  </button>
                ))}
              </div>
              {onDays === "weekend" && <span className="-mt-1 text-[12px] text-fm-muted">Friday through Sunday.</span>}
              <div className="flex flex-col">
                <span className="font-fm-mono text-[10px] uppercase tracking-[0.1em] text-fm-muted">Next {noun}s</span>
                <ul className="m-0 list-none p-0">
                  {dates.slice(0, 4).map((g) => (
                    <li key={g.key} className="grid grid-cols-[84px_1fr] gap-2.5 border-t border-fm-line-dim py-2.5 first:mt-1.5">
                      <span className="font-fm-mono text-[11px] uppercase leading-relaxed text-fm-ink">{dayLabel(g.date)}<span className="block text-fm-muted">{timeLabel(g.time)}</span></span>
                      <span className="min-w-0 text-[15px] font-bold leading-snug text-fm-ink">{g.label || g.title}<span className="block truncate text-xs font-medium text-fm-muted">{g.venueName}</span></span>
                    </li>
                  ))}
                </ul>
                {dates.length > 4 && <span className="border-t border-fm-line-dim pt-2 text-[13px] text-fm-muted">+ {dates.length - 4} more {isTeam ? "this season" : "after that"}</span>}
              </div>
            </div>
          )}
          {found && !found.games.length && !looking && (
            <p className="m-0 rounded-2xl border border-fm-line-dim p-4 text-sm text-fm-ink-2">Leaf didn&rsquo;t find dates for &ldquo;{followQuery.trim()}&rdquo;. Try a team&rsquo;s name, a comedian or a band.</p>
          )}
          <p className="m-0 text-[13px] leading-relaxed text-fm-muted">Not a team? Try a comedian, a band or a series. Leaf finds their dates near you.</p>
        </>
      )}

      {step === "often" && (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">How many {isTeam ? "games" : "dates"}?</h2>
            <p className="m-0 text-sm text-fm-ink-2">{isTeam && side === "home" ? `${onDays === "weekend" ? `${dates.length} weekend home games` : `${homeLeft} home games`} left.` : `${dates.length} ${onDays === "weekend" ? "on weekends" : "coming up"}.`} Pick how the crew goes.</p>
          </div>
          <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="How many">
            {([
              ["vote", "About one a month", `Each month Leaf puts the next few ${noun}s to a vote. The one most of you can make is the night.`],
              ["each", `Every ${noun}`, "A week before each one, Leaf asks who\u2019s in. Go to the ones you can."],
              ["picked", `I\u2019ll pick the ${noun}s`, `Tick the ones you like. The crew votes on which ${noun} to go to.`],
            ] as const).map(([m, title, sub]) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => { setMode(m); setError(""); }}
                className={`${choiceBase} ${mode === m ? choiceOn : choiceOff}`}>
                <span aria-hidden className={`mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 ${mode === m ? "border-[6px] border-fm-accent" : "border-fm-line"}`} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-base font-bold leading-snug text-fm-ink">
                    {title}
                    {m === "vote" && <span className="ml-2 inline-block rounded-md border border-fm-accent px-1.5 py-0.5 align-[2px] font-fm-mono text-[9px] leading-none tracking-[0.08em] text-fm-accent">SUGGESTED</span>}
                  </span>
                  <span className="text-[13px] leading-snug text-fm-muted">{sub}</span>
                </span>
              </button>
            ))}
          </div>
          {mode === "vote" && firstVote.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="font-fm-mono text-[10px] uppercase tracking-[0.1em] text-fm-muted">The first vote, once a friend joins</span>
              <div className="flex flex-wrap gap-1.5">
                {firstVote.map((g) => <span key={g.key} className="inline-flex h-[34px] items-center rounded-full bg-fm-card px-3 text-[13px] font-semibold text-fm-ink">{dayLabel(g.date)} &middot; {shortLabel(g)}</span>)}
              </div>
            </div>
          )}
          {mode === "picked" && (
            <fieldset className="m-0 flex flex-col border-0 p-0">
              <legend className="mb-1 font-fm-mono text-[10px] uppercase tracking-[0.1em] text-fm-muted">{picked.length ? `${picked.length} picked` : `Tick the ${noun}s`}</legend>
              <div className="flex max-h-[320px] flex-col overflow-y-auto">
                {dates.slice(0, 40).map((g) => {
                  const on = picked.includes(g.date);
                  return (
                    <label key={g.key} className="flex min-h-12 cursor-pointer items-center gap-3 border-t border-fm-line-dim py-2 first:border-t-0">
                      <input type="checkbox" checked={on} disabled={!on && picked.length >= MAX_PICKED}
                        onChange={() => setPicked(on ? picked.filter((d) => d !== g.date) : [...picked, g.date])}
                        className="h-5 w-5 shrink-0 accent-[var(--color-fm-accent)]" />
                      <span className="min-w-0 flex-1 text-[15px] font-semibold text-fm-ink">{dayLabel(g.date)} &middot; {timeLabel(g.time)}<span className="block truncate text-xs font-medium text-fm-muted">{g.label ? `${g.label} · ${g.venueName}` : g.venueName}</span></span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
        </>
      )}

      {step === "watch" && (
        <>
          <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">Where do you watch?</h2>
          <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Where you watch">
            {([
              ["game", "At the game", `${arena ? `${arena}. ` : ""}One person gets the tickets, so you sit together.`],
              ["bar", "At a bar", "Watch together near you. Leaf picks a spot each time from the places you start with."],
            ] as const).map(([w, title, sub]) => (
              <button key={w} type="button" role="radio" aria-checked={watchAt === w} onClick={() => { setWatchAt(w); setError(""); }}
                className={`${choiceBase} ${watchAt === w ? choiceOn : choiceOff}`}>
                <span aria-hidden className={`mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 ${watchAt === w ? "border-[6px] border-fm-accent" : "border-fm-line"}`} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-base font-bold text-fm-ink">{title}</span>
                  <span className="text-[13px] leading-snug text-fm-muted">{sub}</span>
                </span>
              </button>
            ))}
          </div>
          {watchAt === "game" && side === "all" && (
            <p className="m-0 text-[13px] leading-relaxed text-fm-muted">Away games are skipped at the game. Pick At a bar to watch those too.</p>
          )}
          {watchAt === "bar" && (
            <StarterPlaces crewName={crewName} picked={starter} onPicked={setStarter} onKinds={setPlaceKinds} onArea={setArea} initialKinds={["bars"]} />
          )}
        </>
      )}

      {step === "weather" && (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">Where, when it&rsquo;s nice?</h2>
            <p className="m-0 text-sm text-fm-ink-2">Leaf watches the 10-day forecast there. When a day looks good it gives everyone a heads-up, then sends the invites 3 days before.</p>
          </div>
          {place ? (
            <div className="flex h-12 items-center gap-2.5 rounded-2xl border border-fm-accent bg-fm-canvas px-4 text-[15px]">
              <MapPin size={16} aria-hidden className="shrink-0 text-fm-accent" />
              <span className="min-w-0 flex-1 truncate">{place.name}</span>
              <button type="button" aria-label="Change the place" onClick={() => { setPlace(null); setTrigQuery(""); }} className="flex h-11 w-11 items-center justify-center text-fm-muted hover:text-fm-ink"><X size={16} aria-hidden /></button>
            </div>
          ) : (
            <VenueSearch
              value={trigQuery}
              onChange={setTrigQuery}
              onSelect={(v) => setPlace(v as { placeId?: string | null; name: string })}
              placeholder="A beach, a rooftop, a park…"
              className={field}
            />
          )}
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-semibold text-fm-ink-2">When it&rsquo;s at least</span>
            <span className="flex items-center gap-2">
              <button type="button" aria-label="Cooler" onClick={() => setMinF(Math.max(50, minF - 5))} className="h-11 w-11 rounded-full border border-fm-line text-fm-ink">&minus;</button>
              <span className="w-12 text-center font-fm-serif text-[22px]">{minF}&deg;</span>
              <button type="button" aria-label="Warmer" onClick={() => setMinF(Math.min(100, minF + 5))} className="h-11 w-11 rounded-full border border-fm-line text-fm-ink">+</button>
            </span>
          </div>
          <label className="flex min-h-11 items-center justify-between text-sm font-semibold text-fm-ink-2">
            No rain
            <input type="checkbox" checked={noRain} onChange={(e) => setNoRain(e.target.checked)} className="h-5 w-5 accent-[var(--color-fm-accent)]" />
          </label>
          <DayChips days={days} onChange={setDays} />
          <div className="flex gap-2">
            {TRIGGER_TIMES.map((t) => (
              <button key={t.time} type="button" aria-pressed={trigTime === t.time} onClick={() => setTrigTime(t.time)}
                className={`h-11 flex-1 rounded-full border text-sm font-semibold ${trigTime === t.time ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink-2"}`}>
                {t.label}
              </button>
            ))}
          </div>
        </>
      )}

      {step === "who" && (
        <>
          <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">Who&rsquo;s in?</h2>
          <div className="flex flex-col gap-2">
            <label htmlFor="crew-name" className="text-sm font-semibold text-fm-ink-2">Name your crew</label>
            <input id="crew-name" className={field} value={crewName} onChange={(e) => { setCrewName(e.target.value); autoName.current = null; }} placeholder="Thursday dinners" maxLength={60} autoComplete="off" />
          </div>
          {people.length > 0 ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                {people.map((p) => (
                  <span key={p.userId} className="flex h-9 items-center rounded-full border border-fm-line bg-fm-card px-3.5 text-sm">{p.name}</span>
                ))}
              </div>
              <span className="text-xs text-fm-muted">They get the invite from you. You can add more from the crew page.</span>
            </div>
          ) : (
            <p className="m-0 text-sm leading-relaxed text-fm-ink-2">Next you get a link to send the group. Your friends don&rsquo;t need the app; they join from the link.</p>
          )}
          {kind === "follow" && (
            <div className="flex flex-col gap-0 rounded-2xl border border-fm-line-dim bg-fm-canvas p-4">
              <span className="pb-2 font-fm-mono text-[10px] uppercase tracking-[0.1em] text-fm-muted">Your crew</span>
              <span className="border-t border-fm-line-dim py-2 text-[15px] font-bold text-fm-ink first:border-t-0">{savedQuery}</span>
              <span className="border-t border-fm-line-dim py-2 text-[15px] font-bold text-fm-ink">
                {mode === "vote" ? `About one a month${onDays === "weekend" ? " on weekends" : ""}, by vote` : mode === "each" ? `Every ${onDays === "weekend" ? "weekend " : ""}${noun}, a week ahead` : picked.length === 1 ? `1 ${noun} picked` : `${picked.length} ${noun}s, the crew votes on which`}
              </span>
              <span className="border-t border-fm-line-dim pt-2 text-[15px] font-bold text-fm-ink">{atBar ? "At a bar near you" : arena && isTeam ? `At ${arena}` : "At the venue"}</span>
            </div>
          )}
        </>
      )}

      {step === "name" && (
        <>
          <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">Keep the name?</h2>
          <div className="flex flex-col gap-2">
            <label htmlFor="crew-rename" className="text-sm font-semibold text-fm-ink-2">The crew&rsquo;s name</label>
            <input id="crew-rename" className={field} value={crewName} onChange={(e) => { setCrewName(e.target.value); autoName.current = null; }} maxLength={60} autoComplete="off" />
          </div>
          {kind === "follow" && (
            <div className="flex flex-col gap-0 rounded-2xl border border-fm-line-dim bg-fm-canvas p-4">
              <span className="pb-2 font-fm-mono text-[10px] uppercase tracking-[0.1em] text-fm-muted">What&rsquo;s next</span>
              <span className="border-t border-fm-line-dim py-2 text-[15px] font-bold text-fm-ink first:border-t-0">{savedQuery}</span>
              <span className="border-t border-fm-line-dim py-2 text-[15px] font-bold text-fm-ink">
                {mode === "vote" ? `About one a month${onDays === "weekend" ? " on weekends" : ""}, by vote` : mode === "each" ? `Every ${onDays === "weekend" ? "weekend " : ""}${noun}, a week ahead` : picked.length === 1 ? `1 ${noun} picked` : `${picked.length} ${noun}s, the crew votes on which`}
              </span>
              <span className="border-t border-fm-line-dim pt-2 text-[15px] font-bold text-fm-ink">{atBar ? "At a bar near you" : arena && isTeam ? `At ${arena}` : "At the venue"}</span>
            </div>
          )}
          <p className="m-0 text-sm text-fm-ink-2">
            Everyone gets a note and can stay or leave.{repurpose?.takesOver && " You\u2019ll organize it."}
          </p>
        </>
      )}

      {question && (
        <button type="button" className={primary} onClick={next} disabled={busy || (step === "team" && looking && !dates.length)}>
          {busy ? "Starting…" : step === "who" ? `Start ${crewName.trim() || "the crew"}` : step === "name" ? "Start what\u2019s next" : "Next"}
        </button>
      )}

      {step === "signin" && (
        <>
          <div className="flex flex-col gap-1">
            <span className="font-fm-mono text-[11px] uppercase tracking-[0.1em] text-fm-muted">Almost there</span>
            <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">Sign in to start {crewName.trim()}</h2>
            <p className="m-0 text-sm text-fm-ink-2">Your Leaf account, the same one the app uses.</p>
          </div>
          {busy ? (
            <p className="m-0 text-[15px] text-fm-ink-2">Starting your crew…</p>
          ) : (
            <LeafSignIn
              tone="dark"
              askName
              phoneNote="Leaf texts you about this crew's plans. Reply STOP any time."
              onSignedIn={async (_u, method) => { setHow(method); await create(); }}
            />
          )}
          <button type="button" className="self-start text-sm text-fm-muted underline" onClick={back}>Back</button>
        </>
      )}

      {step === "done" && created && (
        <>
          <div className="flex flex-col gap-1">
            <span className="font-fm-mono text-[11px] uppercase tracking-[0.1em] text-fm-accent">You&rsquo;re set</span>
            <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-tight">{crewName.trim()} is ready.</h2>
            <p className="m-0 text-[15px] leading-relaxed text-fm-ink-2">{doneLine}</p>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-fm-line bg-fm-canvas p-2 pl-4">
            <span className="min-w-0 flex-1 truncate font-fm-mono text-[13px] text-fm-ink-2">{created.inviteLink.replace(/^https?:\/\//, "")}</span>
            <button type="button" onClick={copy} className="flex h-10 items-center gap-1.5 rounded-full border border-fm-line px-3.5 text-[13px] font-semibold text-fm-ink hover:bg-fm-card">
              {copied ? <><Check size={15} aria-hidden /> Copied</> : <><Copy size={15} aria-hidden /> Copy</>}
            </button>
          </div>
          <button type="button" className={primary} onClick={share}><Share size={16} aria-hidden /> Send the invite</button>
          {onOpenCrew ? (
            <button type="button" onClick={() => onOpenCrew(created.crewId)} className="flex h-12 items-center justify-center rounded-full border border-fm-line text-[15px] font-semibold text-fm-ink hover:bg-fm-card">Open your crew</button>
          ) : (
            <a href={created.link} className="flex h-12 items-center justify-center rounded-full border border-fm-line text-[15px] font-semibold text-fm-ink hover:bg-fm-card">Open your crew page</a>
          )}
          {!hasPhone && (
            <div className="flex flex-col gap-2 rounded-2xl border border-fm-line-dim bg-fm-canvas p-4">
              {textsOn ? (
                <p className="m-0 flex items-center gap-2 text-sm text-fm-ink"><Check size={16} className="text-fm-accent" aria-hidden /> Texts are on. Leaf will text you about this crew.</p>
              ) : (
                <>
                  <label htmlFor="crew-texts-phone" className="text-sm font-semibold text-fm-ink">Text me about this crew</label>
                  <p className="m-0 text-xs leading-relaxed text-fm-muted">Date polls, the night that locks, and the booking link. Reply STOP any time.</p>
                  <div className="flex gap-2">
                    <input id="crew-texts-phone" className={`${field} h-11`} value={textPhone} onChange={(e) => setTextPhone(e.target.value)} placeholder="(555) 123-4567" inputMode="tel" autoComplete="tel-national" />
                    <button type="button" onClick={turnOnTexts} disabled={busy} className="h-11 shrink-0 rounded-full bg-fm-ink px-4 text-sm font-bold text-fm-canvas disabled:opacity-60">Text me</button>
                  </div>
                </>
              )}
            </div>
          )}
          {how === "google" && (
            <button type="button" onClick={connectCalendar} disabled={busy} className="flex items-center gap-3 rounded-2xl border border-fm-line-dim bg-fm-canvas p-4 text-left hover:bg-fm-card disabled:opacity-60">
              <CalendarCheck size={20} className="shrink-0 text-fm-accent" aria-hidden />
              <span className="flex flex-col">
                <span className="text-sm font-semibold text-fm-ink">Connect your Google Calendar</span>
                <span className="text-xs text-fm-muted">So Leaf only suggests nights you&rsquo;re free.</span>
              </span>
            </button>
          )}
        </>
      )}

      {error && <p role="alert" className="m-0 text-sm text-fm-danger">{error}</p>}
    </div>
  );
}

/** Which days of the week: one tap each, Sunday first. */
function DayChips({ days, onChange }: { days: number[]; onChange: (days: number[]) => void }) {
  return (
    <div className="flex gap-1.5">
      {WEEK.map((d, i) => {
        const on = days.includes(i);
        return (
          <button
            key={i}
            type="button"
            aria-label={WEEK_NAMES[i]}
            aria-pressed={on}
            onClick={() => onChange(on ? days.filter((x) => x !== i) : [...days, i])}
            className={`h-11 flex-1 rounded-xl border text-sm font-semibold ${on ? "border-fm-accent bg-fm-accent text-fm-canvas" : "border-fm-line text-fm-ink-2"}`}
          >
            {d}
          </button>
        );
      })}
    </div>
  );
}

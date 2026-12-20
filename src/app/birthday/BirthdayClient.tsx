"use client";

/**
 * /birthday: Leaf plans your birthday. Where ads land, so it should feel like
 * a party, not a form: one question per screen on a phone (the button pinned
 * under the thumb, a confetti progress bar), and on desktop the party page
 * building on the left as you answer.
 *
 * About you → the vibe → how many → Leaf's picks (1–4) → nights (1–3) and who
 * decides → invite → sign in (if needed) → sent. The party is made with
 * createBirthdayParty; its page is /birthday/[token].
 *
 * "Make it a weekend" on the nights step: pick a Fri–Sun weekend instead,
 * then build it (2–4 plans, each with a day, a time and its places).
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import VenueSearch from "@/components/VenueSearch";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowRight, Cake, CalendarCheck, Check, Receipt, Copy, Gamepad2, LocateFixed, MapPin, Martini, Mic, Music, Plus, Share, Smile, Sparkles, Star, Users, UtensilsCrossed, X, Coffee, CircleDot,
  MessageCircle, Search, Gift, Tag, Clock,
} from "lucide-react";
import Parse from "@/lib/parse-client";
import LeafSignIn from "@/components/LeafSignIn";
import { trackMarketingEvent } from "@/components/marketing/analytics";
import { track } from "@/lib/track";
import {
  PARTY_KINDS, MONTH_NAMES, MAX_WEEKEND_PLANS, MIN_WEEKEND_PLANS, WEEKEND_SLOTS, addDays, draftWeekendPlans, weekendDay, weekendDayIndex, weekendLine, miles, birthdayCount, birthdayDateIdeas, birthdaySuggestions, clock, cleanPhone, createBirthdayParty, adAttribution, daysInMonth, daysUntil, mmdd, nextBirthdayDate,
  possessive, prettyPhone, shortDay, type PartyCreated, type PartyDate, type PartyPlace, type PartyWeekend, type WeekendPlan,
} from "@/lib/birthday";
import s from "./birthday.module.css";
import CountdownPill from "@/components/crew/CountdownPill";
import PartyPicksMap from "./PartyPicksMap";
import AreaSuggest from "./AreaSuggest";
import HoldInvites, { FAR_PARTY_DAYS } from "./HoldInvites";
import InviteByLeaf from "./InviteByLeaf";

type Step = "landing" | "about" | "vibe" | "size" | "picks" | "dates" | "weekend" | "invite" | "signin" | "sent";
const NIGHT_FLOW: Step[] = ["about", "vibe", "size", "picks", "dates"];
const WEEKEND_FLOW: Step[] = ["about", "vibe", "size", "picks", "dates", "weekend"];
const CONFETTI = ["#c8f25a", "#ff7ab6", "#ff9f4a", "#7cc8ff", "#b69cff", "#f5c84b"];
const GOLD = "#f5c84b";
const MAX_PLACES = 4;
/** The label for a center the user panned the map to (no place name for it). */
const MAP_AREA = "Map area";
const MAX_DATES = 3;
const SIZES = [{ label: "4–6", value: 6 }, { label: "7–12", value: 12 }, { label: "13–20", value: 18 }, { label: "20+", value: 25 }];
/** Every night starts at 8pm; "Change time" opens the rest. */
const DEFAULT_TIME = "20:00";
const TIMES = ["18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30", "22:00"];
// A weekend's plans run from brunch to late.
const ALL_TIMES = ["10:00", "11:00", "11:30", "12:00", "12:30", "13:00", "14:00", "15:00", "16:00", "17:00", ...TIMES, "22:30", "23:00"];
const DAY_NAMES = ["Fri", "Sat", "Sun"];
const PHOTOS = [
  "/photo-row/restaurant-dinner.jpg", "/friend-mode/addons/cake.jpg", "/photo-row/bar-night.jpg", "/friend-mode/crews/dinner.jpg",
  "/friend-mode/addons/champagne.jpg", "/photo-row/kitchen-dinner.jpg", "/friend-mode/crews/crew.jpg", "/photo-row/backyard-lunch.jpg",
];
const KIND_ICONS: Record<string, ReactNode> = {
  dinner: <UtensilsCrossed size={20} aria-hidden />,
  karaoke: <Mic size={20} aria-hidden />,
  drinks: <Martini size={20} aria-hidden />,
  bowling: <CircleDot size={20} aria-hidden />,
  dancing: <Music size={20} aria-hidden />,
  brunch: <Coffee size={20} aria-hidden />,
  games: <Gamepad2 size={20} aria-hidden />,
  comedy: <Smile size={20} aria-hidden />,
  surprise: <Sparkles size={20} aria-hidden />,
};
const SUGGEST = ["rooftop", "private room", "live music", "tacos", "a big table", "late night"];

/** The ad someone clicked (utm_content) picks the headline they land on. */
const HEROES: Record<string, { lead: string; word: string; tail: string; sub: string; cta?: string }> = {
  default: { lead: "Your", word: "birthday", tail: ", planned.", sub: "Pick a few spots you love and a few nights that work. Leaf gets your friends to vote, books the table, and keeps everyone posted. You just show up." },
  "plan-own": { lead: "You shouldn't plan your own", word: "birthday", tail: ".", sub: "Pick a few spots. Friends vote by text. Leaf books the table, finds group deals, and makes splitting the bill easy.", cta: "Let Leaf plan it" },
  "group-chat": { lead: "Skip the group chat. Keep the", word: "birthday", tail: ".", sub: "No more 47 messages and still no plan. Leaf gets everyone to pick a night and a place, and books it.", cta: "Get it planned" },
  "two-minutes": { lead: "Your", word: "birthday", tail: " plans, in 2 minutes.", sub: "Pick 3 spots you love. Pick a few nights. Invite your people. Leaf handles the rest, from the vote to the table for 12.", cta: "Start · 2 minutes" },
  friend: { lead: "Your friend's", word: "birthday", tail: ", planned.", sub: "Pick a few spots and invite everyone. Friends vote by text, Leaf books the table, and gifts can be waiting when they sit down. Keep it a surprise if you want.", cta: "Let Leaf plan it" },
  december: { lead: "Your December", word: "birthday", tail: ", not an afterthought.", sub: "No more \u201clet's celebrate after the holidays.\u201d Pick a few spots and a few nights, your friends vote by text, and Leaf books the table." },
  january: { lead: "Your January", word: "birthday", tail: ", easy to say yes to.", sub: "Everyone's broke and cold. Give them a few options and a vote, and Leaf books the table and sends the reminders." },
  "reel-weekend": { lead: "Your", word: "birthday", tail: " weekend, planned.", sub: "Pick a few plans across the weekend, from brunch to karaoke. Your friends say which ones they're in for, and Leaf handles the rest.", cta: "Plan my weekend" },
  // Dec 14, 2026: "we ask your spots for a group deal" (the party page's deal, by hand). Effort, never a promise.
  perks: { lead: "Your", word: "birthday", tail: ", with perks.", sub: "Pick the spots you'd love. Leaf reaches out and asks them for a birthday deal for your group, like a reserved section or a round on the house. Your friends vote by text, and Leaf books it.", cta: "Plan it with perks" },
  // The A/B pair of the perks ad: A says what Leaf did, B what you get.
  "perks-a": { lead: "We texted 5 bars about your", word: "birthday", tail: ".", sub: "Pick the spots you'd love. Leaf reaches out and asks them for a birthday deal for your group, like a reserved section or a round on the house. Your friends vote by text, and Leaf books it.", cta: "Plan it with perks" },
  "perks-b": { lead: "", word: "Birthday", tail: " deals that aren't on the menu.", sub: "Pick the spots you'd love. Leaf asks them for a deal made just for your group, like a reserved section or a round on the house. Your friends vote by text, and Leaf books it.", cta: "Plan it with perks" },
  after: { lead: "Your", word: "birthday", tail: " first. Then every month.", sub: "The best birthday parties don't end. Leaf plans yours, then turns the group into a monthly night out with the same people." },
};

const primary = "flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-fm-accent px-6 text-[15px] font-extrabold text-fm-canvas transition hover:brightness-105 disabled:opacity-50";
const field = "h-12 w-full rounded-2xl border border-fm-line-dim bg-fm-surface px-4 text-base font-semibold text-fm-ink placeholder:font-normal placeholder:text-fm-muted focus:border-fm-accent focus:outline-none";
const label = "font-fm-mono text-[11px] uppercase tracking-[0.12em] text-fm-muted";
const question = "m-0 font-fm-serif text-[34px] font-normal leading-[1.02] lg:text-[52px]";

/**
 * One step of /birthday reached, in Leaf's own event log (Analytics › Ads
 * draws the drop-off from it), with the ad that brought them if any.
 */
function funnel(step: string, variant: string, message?: string, extra?: Record<string, number | string>) {
  const ad = adAttribution();
  track("birthday_funnel", {
    step,
    variant,
    source: ad?.source || null,
    content: ad?.content || null,
    ...(message ? { message: message.slice(0, 160) } : {}),
    ...extra,
  });
}

/**
 * BirthdayStart (the Meta Pixel event the Leads ads optimize for), once per
 * visit: tapping Start again after going back, or after a reload in the same
 * tab, isn't a new start.
 */
function trackStartOnce(variant: string) {
  const key = "leaf_bday_start_sent";
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    // Storage blocked (private mode): count it, as before.
  }
  trackMarketingEvent("birthday_cta_click", { variant });
}

export default function BirthdayClient({ variant = "default", weekend: startWeekend = false }: { variant?: string; weekend?: boolean }) {
  const router = useRouter();
  const hero = HEROES[variant] || HEROES.default;
  const [step, setStep] = useState<Step>("landing");
  // Which way they're signing in: the sign-in headline asks for a number only on the phone form.
  const [signinBy, setSigninBy] = useState<"phone" | "email" | "google" | "in">("phone");
  const [dir, setDir] = useState<"forward" | "back">("forward");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // About you (or the friend it's for)
  // From the "your friend's birthday" ad: start on "Someone else's".
  const [forOther, setForOther] = useState(variant === "friend");
  const [name, setName] = useState("");
  const [theirPhone, setTheirPhone] = useState("");
  const [surprise, setSurprise] = useState(false);
  const [month, setMonth] = useState(0);
  const [day, setDay] = useState(0);
  // The ads only run in NYC: start there, and let them change it.
  // Asked on the first step (it used to start as "New York", so most picks were citywide, not near them).
  const [areaText, setAreaText] = useState("");
  const areaRef = useRef<HTMLInputElement>(null);
  const [center, setCenter] = useState<{ lat: number; lng: number; label: string | null } | null>(null);
  const [foundCenter, setFoundCenter] = useState<{ lat: number; lng: number; label: string | null } | null>(null);
  const [locating, setLocating] = useState(false);
  // On the picks step: searching somewhere else.
  const [moving, setMoving] = useState(false);
  const [moveText, setMoveText] = useState("");
  // The typed area matched nowhere: say so, with the area box open (not "try another vibe").
  const [areaMissing, setAreaMissing] = useState(false);
  // On the picks step: a spot of their own (Google search), added to the picks.
  const [ownQuery, setOwnQuery] = useState("");
  // The vibe
  const [kinds, setKinds] = useState<string[]>([]);
  const [popped, setPopped] = useState<string | null>(null);
  const [vibeText, setVibeText] = useState("");
  // How many
  const [size, setSize] = useState(10);
  // Leaf's picks
  const [places, setPlaces] = useState<PartyPlace[] | null>(null);
  // The answers the places on screen were found for (a ref: setting it mustn't re-run the fetch).
  const placesKey = useRef("");
  const [picked, setPicked] = useState<PartyPlace[]>([]);
  // How many of the picks Leaf made (they start picked); 0 once the person changes them.
  const [leafPicked, setLeafPicked] = useState(0);
  // "Not sure yet": on to the nights with no spot; the planner adds it from the party page (setPartyPlaces).
  // Dec 12, 2026: most people who left /birthday left here, after turning Leaf's picks down.
  const [placesLater, setPlacesLater] = useState(false);
  const ownSearchRef = useRef<HTMLDivElement>(null);
  const pickLater = () => {
    picksOnce("later");
    setError("");
    setPlacesLater(true);
    setWeekendMode(false);
    go("dates");
  };
  const openSearch = () => {
    picksOnce("search_open");
    ownSearchRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    ownSearchRef.current?.querySelector("input")?.focus();
  };
  const pickedRef = useRef<PartyPlace[]>([]);
  useEffect(() => { pickedRef.current = picked; }, [picked]);
  // The card in view or under the pointer (its pin lifts on the map).
  const [activePlace, setActivePlace] = useState<string | null>(null);
  const cardsRef = useRef<HTMLDivElement>(null);
  // What people do on Leaf's picks (where most drop off): each thing logged once per visit to the step,
  // so Analytics › Ads can say whether leavers touched anything first.
  const picksSeen = useRef<Set<string>>(new Set());
  const picksAt = useRef(0);
  const picksOnce = (what: string, extra?: Record<string, number>) => {
    if (step !== "picks" || picksSeen.current.has(what)) return;
    picksSeen.current.add(what);
    funnel(`picks_${what}`, variant, undefined, extra);
  };
  const showCard = (placeId: string) => {
    setActivePlace(placeId);
    const el = cardsRef.current?.querySelector<HTMLElement>(`[data-place="${CSS.escape(placeId)}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
  };
  // Phones: the card the carousel stopped on.
  const onCardsScroll = () => {
    const row = cardsRef.current;
    if (!row || row.scrollWidth <= row.clientWidth) return;
    picksOnce("swiped");
    const left = row.getBoundingClientRect().left + 20;
    let best: string | null = null;
    let dist = Infinity;
    row.querySelectorAll<HTMLElement>("[data-place]").forEach((el) => {
      const d = Math.abs(el.getBoundingClientRect().left - left);
      if (d < dist) { dist = d; best = el.dataset.place || null; }
    });
    if (best) setActivePlace(best);
  };
  // Dates
  const [ideas, setIdeas] = useState<PartyDate[] | null>(null);
  const [ideasFor, setIdeasFor] = useState("");
  const [dates, setDates] = useState<{ date: string; time: string }[]>([]);
  const [otherDay, setOtherDay] = useState("");
  const [decider, setDecider] = useState<"host" | "vote">("host");
  // The dates step starts simple: these open on a tap.
  const [showTimes, setShowTimes] = useState(false);
  const [showDecider, setShowDecider] = useState(false);
  const [showOtherDay, setShowOtherDay] = useState(false);
  // A birthday weekend instead of one night.
  // `?plan=weekend` (the weekend ads) starts on "A whole weekend"; the toggle still switches.
  const [weekendMode, setWeekendMode] = useState(startWeekend);
  const [weekends, setWeekends] = useState<PartyWeekend[] | null>(null);
  const [weekendStart, setWeekendStart] = useState("");
  const [plans, setPlans] = useState<WeekendPlan[]>([]);
  // Next year's birthday text: its own consent, unticked (not the party's texts).
  const [textMe, setTextMe] = useState(false);
  const [created, setCreated] = useState<PartyCreated | null>(null);
  const [copied, setCopied] = useState(false);

  const bday = month && day ? mmdd(month, day) : "";
  const bdayAt = bday ? nextBirthdayDate(bday) : null;
  const daysAway = bdayAt ? daysUntil(bdayAt) : null;
  const first = name.trim().split(/\s+/)[0] || "";
  // Where the picks are, in words: "Park Slope", "" for the user's location or a panned map.
  const areaName = center?.label && center.label !== "Near you" && center.label !== MAP_AREA ? center.label
    : !center && areaText.trim() && areaText.trim() !== "Near you" ? areaText.trim() : "";
  const nearArea = areaName ? ` near ${areaName}` : center?.label === MAP_AREA ? " here" : " near you";
  const FLOW = weekendMode ? WEEKEND_FLOW : NIGHT_FLOW;
  const flowIndex = FLOW.indexOf(step);
  const weekend = weekends?.find((w) => w.start === weekendStart) || null;
  const bdayYmd = bdayAt ? `${bdayAt.getFullYear()}-${String(bdayAt.getMonth() + 1).padStart(2, "0")}-${String(bdayAt.getDate()).padStart(2, "0")}` : "";

  // Keep the ad's tags for this tab now, before any step can drop them from the URL.
  useEffect(() => { adAttribution(); trackMarketingEvent("birthday_page_view", { variant }); funnel("view", variant); }, [variant]);
  // Each step starts at the top (a phone scrolled down the last one).
  useEffect(() => { if (step !== "landing") window.scrollTo({ top: 0 }); }, [step]);
  // Each step reached (going forward): where people drop off, for the Pixel.
  useEffect(() => {
    if (step !== "landing" && dir === "forward") {
      trackMarketingEvent("birthday_step", { step });
      // "sent" is logged as "created" once the party exists (below).
      if (step !== "sent") funnel(step, variant);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // On Leaf's picks: a fresh count each visit, and how long they'd been there when they left the tab or app.
  useEffect(() => {
    if (step !== "picks") return;
    picksSeen.current = new Set();
    picksAt.current = Date.now();
    const away = () => { if (document.visibilityState === "hidden") picksOnce("away", { ms: Date.now() - picksAt.current }); };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // On sign-in (the next biggest drop): how long they'd been there when they left the tab or app, or went back.
  // What they did there (typed a number, tapped the button) comes from LeafSignIn's events.
  const signinAt = useRef(0);
  const signinLeft = useRef(false);
  useEffect(() => {
    if (step !== "signin") return;
    signinAt.current = Date.now();
    signinLeft.current = false;
    const away = () => {
      if (document.visibilityState !== "hidden" || signinLeft.current) return;
      signinLeft.current = true;
      funnel("signin_away", variant, undefined, { ms: Date.now() - signinAt.current });
    };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Reached sign-in and left: their answers stay in this browser for 3 days, and
  // the landing offers to pick up there (most who left sign-in came from an ad
  // and would otherwise start over). One night only; a weekend starts fresh.
  const [draft, setDraft] = useState<BirthdayDraft | null>(null);
  useEffect(() => { setDraft(readDraft()); }, []);
  useEffect(() => {
    if (step !== "signin" || weekendMode) return;
    writeDraft({ at: Date.now(), name, month, day, forOther, theirPhone, surprise, areaText, center, foundCenter, kinds, vibeText, size, places: (places || []).slice(0, 8), picked, placesLater, dates, decider, textMe });
  }, [step, weekendMode, name, month, day, forOther, theirPhone, surprise, areaText, center, foundCenter, kinds, vibeText, size, places, picked, placesLater, dates, decider, textMe]);
  const resumeDraft = (d: BirthdayDraft) => {
    setName(d.name); setMonth(d.month); setDay(d.day); setForOther(d.forOther); setTheirPhone(d.theirPhone); setSurprise(d.surprise);
    setAreaText(d.areaText); setCenter(d.center); setFoundCenter(d.foundCenter); setKinds(d.kinds); setVibeText(d.vibeText); setSize(d.size);
    setPlaces(d.places); setPicked(d.picked); setPlacesLater(d.placesLater); setDates(d.dates); setDecider(d.decider); setTextMe(d.textMe);
    setWeekendMode(false);
    funnel("resume", variant);
    go("signin");
  };

  const go = (next: Step, back = false) => { setError(""); setDir(back ? "back" : "forward"); setStep(next); };
  const back = () => {
    if (step === "signin") {
      funnel("signin_back", variant, undefined, { ms: Date.now() - signinAt.current });
      return go(FLOW[FLOW.length - 1], true);
    }
    const i = FLOW.indexOf(step);
    go(i > 0 ? FLOW[i - 1] : "landing", true);
  };

  // Leaf's picks: fetched on the way to that step, again only if the answers changed.
  const searchKey = `${center?.lat},${center?.lng}|${areaText.trim()}|${[...kinds].sort().join(",")}|${vibeText.trim()}|${size >= 13 ? "big" : "small"}`;
  useEffect(() => {
    if (step !== "picks" || placesKey.current === searchKey) return;
    let gone = false;
    placesKey.current = searchKey;
    let done = false;
    setPlaces(null);
    setAreaMissing(false);
    const askedAt = Date.now();
    birthdaySuggestions({ kinds, text: vibeText.trim(), partySize: size, lat: center?.lat ?? null, lng: center?.lng ?? null, area: center ? null : areaText.trim() })
      .then((r) => {
        done = true;
        if (gone) return;
        setPlaces(r.places);
        const missing = !center && !r.center;
        if (missing) { setAreaMissing(true); setMoveText(areaText.trim()); setMoving(true); }
        // Leaf's top two nearby start picked, so the step is a yes rather than a chore. Only when nothing's picked yet.
        const top = r.places.filter((p) => p.nearby !== false).slice(0, 2);
        if (!pickedRef.current.length && top.length) { setPicked(top); setLeafPicked(top.length); }
        // How long Leaf took and what it found: slow or empty results show up in the event log.
        // (Not a funnel step: Analytics › Ads only counts the steps it knows.)
        funnel("picks_loaded", variant, undefined, { found: r.places.length, nearby: r.places.filter((p) => p.nearby !== false).length, ms: Date.now() - askedAt, ...(missing ? { areaMissing: areaText.trim().slice(0, 40) } : {}) });
        // Where the typed area is (for the party), without changing the search.
        if (r.center && !center) setFoundCenter(r.center);
      })
      .catch((e) => {
        done = true;
        funnel("error", variant, `picks: ${e instanceof Error ? e.message : String(e)}`);
        if (!gone) { setPlaces([]); setError("Couldn't find places just now. Try again."); }
      });
    // Left before it came back: search again next time.
    return () => { gone = true; if (!done) placesKey.current = ""; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, searchKey, kinds, vibeText, size, center, areaText]);

  // The nights around the birthday.
  useEffect(() => {
    if (!bday || ideasFor === bday) return;
    setIdeasFor(bday);
    setIdeas(null);
    birthdayDateIdeas(bday)
      .then((r) => {
        setIdeas(r.options);
        setWeekends(r.weekends || []);
        setWeekendStart((r.weekends || []).find((w) => w.birthday)?.start || r.weekends?.[0]?.start || "");
        setPlans([]);
        // One night starts picked: the birthday when it's a Fri or Sat, else the Fri or Sat closest to it.
        const b = r.options.find((o) => o.birthday);
        const weekendNights = r.options.filter((o) => ["Fri", "Sat"].includes(o.weekday));
        const near = (o: PartyDate) => Math.abs(new Date(`${o.date}T12:00:00`).getTime() - new Date(`${b?.date || r.options[0]?.date}T12:00:00`).getTime());
        const start = b && ["Fri", "Sat"].includes(b.weekday) ? b : [...weekendNights].sort((x, y) => near(x) - near(y))[0] || b || r.options[0];
        setDates(start ? [{ date: start.date, time: DEFAULT_TIME }] : []);
      })
      .catch(() => setIdeas([]));
  }, [bday, ideasFor]);

  // Picks somewhere else: a typed area, or the middle of the panned map. Picks so far stay.
  const searchArea = (text: string) => {
    const t = text.trim();
    if (!t) return;
    picksOnce("moved");
    setAreaText(t); setCenter(null); setFoundCenter(null); setMoving(false); setMoveText(""); setError("");
  };
  const searchMapArea = (at: { lat: number; lng: number }) => {
    picksOnce("moved");
    setCenter({ ...at, label: MAP_AREA }); setAreaText(""); setFoundCenter(null); setMoving(false); setError("");
  };
  const locate = () => {
    if (!navigator.geolocation) { setError("Type a neighborhood instead."); return; }
    picksOnce("moved");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setCenter({ lat: p.coords.latitude, lng: p.coords.longitude, label: "Near you" }); setAreaText("Near you"); setLocating(false); },
      () => { setLocating(false); setError("Couldn't get your location. Type a neighborhood instead."); },
      { timeout: 8000 },
    );
  };

  const next = () => {
    setError("");
    if (step === "picks") picksOnce("next", { ms: Date.now() - picksAt.current });
    if (step === "about") {
      if (!first) return setError(forOther ? "What's their first name?" : "What's your first name?");
      if (!bday) return setError("Pick the month and day.");
      if (forOther && !cleanPhone(theirPhone)) return setError("Add their phone number (10 digits).");
      if (!center && !areaText.trim()) { areaRef.current?.focus(); return setError("Where do you want to celebrate? A neighborhood works."); }
      return go("vibe");
    }
    if (step === "vibe") return go("size");
    if (step === "size") return go("picks");
    if (step === "picks") {
      if (!picked.length) return setError("Pick at least one place.");
      return go("dates");
    }
    if (step === "dates") {
      if (weekendMode) {
        if (!weekend) return setError("Pick a weekend.");
        if (!plans.length || plans[0].date < weekend.start || plans[0].date > weekend.end) setPlans(draftPlans(weekend.start));
        return go("weekend");
      }
      if (!dates.length) return setError("Pick at least one night.");
      return finish();
    }
    if (step === "weekend") {
      if (plans.length < MIN_WEEKEND_PLANS) return setError(`A weekend needs at least ${MIN_WEEKEND_PLANS} plans.`);
      const empty = plans.find((p) => !p.placeIds.length);
      if (empty) return setError(`Pick a spot for ${empty.label.toLowerCase()}.`);
      const slots = plans.map((p) => `${p.date} ${p.time}`);
      if (new Set(slots).size < slots.length) return setError("Two plans are at the same time. Move one.");
      return finish();
    }
  };

  // No guest list step: the sent screen opens Messages or the share sheet with the invite.
  const finish = () => {
    if (Parse.User.current()) return void create();
    go("signin");
  };

  const create = async () => {
    setBusy(true); setError("");
    try {
      const phones: string[] = [];
      const placeArg = (p: PartyPlace) => ({ placeId: p.placeId, name: p.name, address: p.address, lat: p.lat, lng: p.lng });
      const byId = new Map([...(places || []), ...picked].map((p) => [p.placeId, p]));
      // "Not sure yet" with picks on screen: Leaf's top ones go to the vote, so the party never starts empty.
      const leafOnes = !weekendMode && picked.length === 0 && placesLater ? leafSpots : [];
      const r = await createBirthdayParty({
        name: first,
        birthday: bday,
        places: weekendMode ? [] : (picked.length ? picked : leafOnes).map(placeArg),
        placesLater: !weekendMode && picked.length === 0 && placesLater && !leafOnes.length,
        spotsByLeaf: leafOnes.length > 0,
        options: weekendMode ? [] : dates,
        weekend: weekendMode && weekend ? {
          start: weekend.start,
          end: weekend.end,
          plans: sortedPlans.map((p) => ({ kind: p.kind, label: p.label, date: p.date, time: p.time, places: p.placeIds.map((id) => byId.get(id)).filter((x): x is PartyPlace => Boolean(x)).map(placeArg) })),
        } : null,
        // One night and one spot: the server locks it as soon as someone's in, no vote.
        decider,
        partySize: size,
        phones,
        marketingOptIn: !forOther && textMe,
        honoree: forOther ? { name: first, phone: cleanPhone(theirPhone) || theirPhone, surprise } : null,
        area: (() => { const c = center || foundCenter; return c ? { lat: c.lat, lng: c.lng, label: (c.label && c.label !== "Near you" ? c.label : null) || areaText.trim() || null } : null; })(),
      });
      setCreated(r);
      clearDraft();
      funnel("created", variant);
      trackMarketingEvent("birthday_party_created", { whose: forOther ? "someone_else" : "mine", places: picked.length, dates: weekendMode ? plans.length : dates.length, guests: phones.length, decider, variant, weekend: weekendMode });
      go("sent");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't plan the party. Try again.");
      funnel("error", variant, e instanceof Error ? e.message : String(e));
      if (step === "signin") setStep(FLOW[FLOW.length - 1]);
    } finally {
      setBusy(false);
    }
  };

  // "That's the most": a short note right under the tiles that were tapped,
  // gone on the next tap or after a few seconds (not the bottom error box).
  const [limitNote, setLimitNote] = useState<"places" | "dates" | null>(null);
  const limitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showLimit = (where: "places" | "dates") => {
    setLimitNote(where);
    if (limitTimer.current) clearTimeout(limitTimer.current);
    limitTimer.current = setTimeout(() => setLimitNote(null), 4000);
  };
  useEffect(() => () => { if (limitTimer.current) clearTimeout(limitTimer.current); }, []);

  const togglePlace = (p: PartyPlace) => {
    setError("");
    setLimitNote(null);
    setLeafPicked(0);
    const on = picked.some((x) => x.placeId === p.placeId);
    picksOnce(on ? "unpicked" : "tapped");
    if (!on && picked.length >= MAX_PLACES) return showLimit("places");
    setPicked((list) => on ? list.filter((x) => x.placeId !== p.placeId) : [...list, p]);
  };
  const toggleDate = (d: { date: string; time: string }) => {
    setError("");
    setLimitNote(null);
    const on = dates.some((x) => x.date === d.date);
    if (!on && dates.length >= MAX_DATES) return showLimit("dates");
    setDates((list) => on ? list.filter((x) => x.date !== d.date) : [...list, d].sort((a, b) => a.date.localeCompare(b.date)));
  };
  // A day picked by hand that's months past the birthday (Dec 10, 2026: told "after today" on her birthday, someone moved the year on).
  const [farDay, setFarDay] = useState("");
  const addOtherDay = (sure = false) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(otherDay)) return;
    // Today in their own time zone (not UTC, which is already tomorrow on a US evening).
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const tonightOk = otherDay === today && (ideas || []).some((o) => o.date === today);
    if (otherDay < today || (otherDay === today && !tonightOk)) { setError("Pick a day after today."); return; }
    const bdayYmd = (ideas || []).find((o) => o.birthday)?.date || (bdayAt ? `${bdayAt.getFullYear()}-${String(bdayAt.getMonth() + 1).padStart(2, "0")}-${String(bdayAt.getDate()).padStart(2, "0")}` : "");
    const daysAfter = bdayYmd ? (new Date(`${otherDay}T12:00:00`).getTime() - new Date(`${bdayYmd}T12:00:00`).getTime()) / 86_400_000 : 0;
    if (!sure && daysAfter > 60) { setFarDay(otherDay); return; }
    setFarDay("");
    toggleDate({ date: otherDay, time: DEFAULT_TIME });
    setOtherDay("");
  };

  // The picks step's cards: spots picked in an earlier search first (they stay picked), then what Leaf found here.
  // "Not sure yet": the top 3 of Leaf's picks (nearby first) go to the guests' vote; the planner can swap them from the party page.
  const leafSpots = (places || []).filter((p) => p.nearby !== false).concat((places || []).filter((p) => p.nearby === false)).slice(0, 3);
  const shown = places === null ? [] : [...picked.filter((p) => !places.some((x) => x.placeId === p.placeId)), ...places];

  // ── The weekend's plans ──
  // The sign-in step's checklist: what they've told Leaf so far, in their words.
  const anyOf = (items: string[]) => items.length <= 1 ? items[0] || "" : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
  // `note`: what saving gets them for that row (Leaf goes after a deal at their spots: a try, not a promise).
  // The sign-in screen's page card, and the button that leads to it.
  const pageCta = forOther && first ? `See ${possessive(first)} birthday page` : "See my birthday page";
  const pageSpotNames = weekendMode ? [] : (picked.length ? picked : placesLater ? leafSpots : []).map((p) => p.name);
  const pageSpotCount = pageSpotNames.length;
  const pageSpots = pageSpotCount ? anyOf(pageSpotNames) : "";
  const pageNights = weekendMode ? weekendLine(sortedPlansFor(plans))
    : [...dates].sort((a, b) => a.date.localeCompare(b.date)).map((d) => shortDay(d.date)).join(" or ");
  const sortedPlans = [...plans].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  // The spots a plan can go to: its kind's first (picked ones before the rest), then everything else Leaf found.
  const spotsFor = (kind: string) => {
    const all = [...picked, ...(places || []).filter((p) => !picked.some((x) => x.placeId === p.placeId))];
    return [...all.filter((p) => p.kind === kind), ...all.filter((p) => p.kind !== kind)];
  };
  const defaultSpots = (kind: string, used: Set<string>) => {
    const mine = picked.filter((p) => p.kind === kind).map((p) => p.placeId);
    if (mine.length) return mine.slice(0, MAX_PLACES);
    const first = spotsFor(kind).find((p) => p.kind === kind && !used.has(p.placeId)) || spotsFor(kind).find((p) => !used.has(p.placeId));
    return first ? [first.placeId] : [];
  };
  const draftPlans = (start: string): WeekendPlan[] => {
    const used = new Set<string>();
    return draftWeekendPlans(kinds, start).map((p, i) => {
      const placeIds = defaultSpots(p.kind, used);
      placeIds.forEach((id) => used.add(id));
      return { ...p, id: `${p.kind}-${i}`, placeIds };
    });
  };
  const updatePlan = (id: string, patch: Partial<WeekendPlan>) => setPlans((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const togglePlanSpot = (plan: WeekendPlan, placeId: string) => {
    setError("");
    if (plan.placeIds.includes(placeId)) return updatePlan(plan.id, { placeIds: plan.placeIds.filter((x) => x !== placeId) });
    if (plan.placeIds.length >= MAX_PLACES) return setError(`Up to ${MAX_PLACES} spots a plan.`);
    updatePlan(plan.id, { placeIds: [...plan.placeIds, placeId] });
  };
  const addPlan = () => {
    if (!weekend || plans.length >= MAX_WEEKEND_PLANS) return;
    const kind = [...kinds, ...Object.keys(WEEKEND_SLOTS)].find((k) => WEEKEND_SLOTS[k] && !plans.some((p) => p.kind === k)) || "dinner";
    const slot = WEEKEND_SLOTS[kind];
    const used = new Set(plans.flatMap((p) => p.placeIds));
    // On a day that has no plan yet, where one suits it.
    const day = weekendDay(kind, new Set(plans.map((p) => weekendDayIndex(weekend.start, p.date))));
    setPlans((list) => [...list, { id: `${kind}-${Date.now()}`, kind, label: PARTY_KINDS.find((k) => k.key === kind)?.label || kind, date: addDays(weekend.start, day), time: slot.time, placeIds: defaultSpots(kind, used) }]);
  };

  // Sent by the person themself (Messages or the share sheet), so it's in their voice.
  const whose = forOther ? `${possessive(first)} birthday` : "My birthday";
  const helping = forOther ? "I'm planning it with Leaf" : "Leaf is helping me plan it";
  // The date in the text itself, so a guest can hold it before they even tap.
  const bdayWords = bdayAt ? `${bdayAt.toLocaleDateString("en-US", { month: "long" })} ${bdayAt.getDate()}` : "";
  // Dec 20: their own birthday reads like a friend wrote it, with the nights in it (not "Leaf is helping me plan it").
  const nightWords = [...dates].sort((a, b) => a.date.localeCompare(b.date)).map((d) => shortDay(d.date));
  const inviteText = weekendMode && plans.length
    ? `${whose} weekend is coming up and ${helping}: ${weekendLine(sortedPlans)}. Help me pick which ones you're in for:`
    : !forOther && nightWords.length
      ? `Doing something for my birthday 🎉 ${anyOf(nightWords)}. ${nightWords.length > 1 ? "Which nights work for you?" : "Can you make it?"} Tap to say:`
      : `${whose} is ${bdayWords || "coming up"} and ${helping}. Help me pick where and when:`;
  // The first night on offer, for the Sent screen's "send it by when".
  const firstNight = weekendMode && weekend ? weekend.start : [...dates].sort((a, b) => a.date.localeCompare(b.date))[0]?.date || "";
  // What the planner did with the invite, tied to the party (Analytics › Ads lists it per party).
  const inviteEvent = (step: "invite_sms" | "invite_share" | "invite_share_closed" | "invite_copied" | "party_page" | "invite_held" | "far_crew" | "sent_seen" | "invite_remind" | "invite_leaf", count?: number) => {
    if (created) funnel(step, variant, undefined, { crewId: created.crewId, ...(count !== undefined ? { count } : {}) });
  };
  const sentSeen = useCallback(() => inviteEvent("sent_seen"), [created]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new message in Messages with the invite typed in; they pick the group chat.
  // "sms:?&body=" opens on both iPhone and Android.
  const smsHref = created ? `sms:?&body=${encodeURIComponent(`${inviteText}\n${created.inviteLink}`)}` : "";

  const share = async () => {
    if (!created) return;
    const text = inviteText;
    try {
      // The link inside the text, on its own line: passed as a separate url,
      // some share targets glue the text onto the link and break it.
      if (navigator.share) { await navigator.share({ title: created.crewName, text: `${text}\n${created.inviteLink}` }); inviteEvent("invite_share"); return; }
    } catch { inviteEvent("invite_share_closed"); /* closed the sheet */ }
    await navigator.clipboard.writeText(`${text}\n${created.inviteLink}`).catch(() => {});
    inviteEvent("invite_copied");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const preview = (
    <LivePreview
      first={first} forOther={forOther} bdayAt={bdayAt} areaLabel={center?.label && center.label !== "Near you" ? center.label : areaText.trim()}
      size={size} picked={picked} dates={weekendMode ? sortedPlans : dates} guests={0} step={step}
    />
  );

  if (step === "landing") {
    return (
      <Landing
        hero={hero} forOther={forOther}
        month={month} day={day}
        onMonth={(m) => { setMonth(m); if (day > daysInMonth(m)) setDay(0); }} onDay={setDay}
        onStart={() => { trackStartOnce(variant); go("about"); }}
        resume={draft ? { label: `${draft.forOther && draft.name.trim() ? `${possessive(draft.name.trim().split(/\s+/)[0])} birthday page` : "Your birthday page"} is waiting`, onResume: () => resumeDraft(draft) } : null}
        onSeen={(what) => funnel(`landing_${what}`, variant)}
      />
    );
  }

  const stepClass = dir === "forward" ? s.stepForward : s.stepBack;
  return (
    <main className="min-h-dvh bg-fm-canvas font-fm-sans text-fm-ink lg:grid lg:grid-cols-2">
      {/* Desktop: the party page, building as you answer. */}
      <aside className="relative hidden overflow-hidden border-r border-[#1f2e28] bg-[#0c1411] lg:block">
        <div className="sticky top-0 flex h-dvh flex-col gap-6 px-14 py-12">{preview}</div>
      </aside>

      <div className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-5 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-4 lg:px-14 lg:pt-10">
        <div className="flex items-center gap-4">
          {step !== "sent" && (
            <button type="button" onClick={back} aria-label="Back" className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fm-ink-2 transition hover:bg-fm-surface">
              <ArrowLeft size={20} aria-hidden />
            </button>
          )}
          {flowIndex >= 0 && (
            <div className="flex flex-1 gap-1.5" role="progressbar" aria-label="Progress" aria-valuemin={1} aria-valuemax={FLOW.length} aria-valuenow={flowIndex + 1}>
              {FLOW.map((f, i) => (
                <span key={f} className="h-1.5 flex-1 rounded-full transition-colors duration-500" style={{ background: i <= flowIndex ? CONFETTI[i] : "#25352f" }} />
              ))}
            </div>
          )}
          {/* Sign-in: every step filled and one left (saving), so it reads as the last step, not a wall. */}
          {step === "signin" && (
            <div className="flex flex-1 gap-1.5" role="progressbar" aria-label="Progress" aria-valuemin={1} aria-valuemax={FLOW.length + 1} aria-valuenow={FLOW.length + 1}>
              {FLOW.map((f, i) => <span key={f} className="h-1.5 flex-1 rounded-full" style={{ background: CONFETTI[i % CONFETTI.length] }} />)}
              <span className="h-1.5 flex-1 animate-pulse rounded-full bg-fm-ink motion-reduce:animate-none" />
            </div>
          )}
        </div>

        {/* Phones: a peek at the party page above each step. */}
        {step !== "sent" && step !== "signin" && first && <div className="mt-4 lg:hidden"><PeekStrip first={first} daysAway={daysAway} picked={picked} dates={weekendMode ? sortedPlans : dates} /></div>}

        <div key={step} className={`flex flex-1 flex-col gap-5 pt-6 lg:gap-6 lg:pt-10 ${stepClass}`}>
          {step === "about" && (
            <>
              <h1 className={question}>{forOther ? "Whose birthday are you planning?" : bday ? "Who's celebrating?" : "When's your birthday?"}</h1>
              <div role="radiogroup" aria-label="Whose birthday" className="grid grid-cols-2 gap-1 rounded-full bg-[#16231e] p-1">
                {[{ v: false, t: "It's my birthday" }, { v: true, t: "Someone else's" }].map((o) => (
                  <button key={o.t} type="button" role="radio" aria-checked={forOther === o.v} onClick={() => { if (o.v !== forOther) trackMarketingEvent("birthday_whose", { whose: o.v ? "someone_else" : "mine", variant }); setForOther(o.v); setError(""); }}
                    className={`h-10 rounded-full text-[14px] font-bold transition ${forOther === o.v ? "bg-fm-surface text-fm-ink" : "text-fm-muted hover:text-fm-ink-2"}`}>
                    {o.t}
                  </button>
                ))}
              </div>
              <label className="flex flex-col gap-2">
                <span className={label}>{forOther ? "Their first name" : "Your first name"}</span>
                <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={forOther ? "Their name" : "Your name"} autoComplete={forOther ? "off" : "given-name"} maxLength={30} />
              </label>
              <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className={`${label} mb-2`}>{forOther ? "Their birthday" : "Your birthday"}</legend>
                <div className="grid grid-cols-[1.4fr_1fr] gap-2">
                  <select aria-label="Month" className={field} value={month || ""} onChange={(e) => { const m = Number(e.target.value); setMonth(m); if (day > daysInMonth(m)) setDay(0); }}>
                    <option value="" disabled>Month</option>
                    {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                  <select aria-label="Day" className={field} value={day || ""} onChange={(e) => setDay(Number(e.target.value))}>
                    <option value="" disabled>Day</option>
                    {Array.from({ length: month ? daysInMonth(month) : 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                  </select>
                </div>
              </fieldset>
              {bdayAt && daysAway !== null && (
                <p className={`m-0 self-start rounded-2xl px-4 py-2.5 text-[14px] font-bold text-fm-canvas ${s.bob}`} style={{ background: "#ff7ab6" }} aria-live="polite">
                  {daysAway === 0 ? "That's today! Let's plan next year's." : `That's in ${daysAway} day${daysAway === 1 ? "" : "s"}, and it's a ${bdayAt.toLocaleDateString(undefined, { weekday: "long" })}.`}
                </p>
              )}
              {forOther && (
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-2">
                    <span className={label}>Their phone</span>
                    <input className={field} type="tel" inputMode="tel" value={theirPhone} onChange={(e) => setTheirPhone(e.target.value)} placeholder="(555) 555-5555" autoComplete="off" />
                  </label>
                  <label className="flex cursor-pointer items-start gap-2.5 text-[14px] leading-snug text-fm-ink-2">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-fm-accent" checked={surprise} onChange={(e) => setSurprise(e.target.checked)} />
                    <span>It&apos;s a surprise. Leaf won&apos;t text {first || "them"}, and tells everyone to keep it quiet.</span>
                  </label>
                  <p className="m-0 text-[12px] leading-relaxed text-fm-muted">
                    {surprise ? `You make the calls. Leaf keeps ${possessive(first || "their")} birthday so it can help plan the next one.` : `You make the calls, and Leaf texts ${first || "them"} the plans with everyone else.`}
                  </p>
                </div>
              )}
              <div className="flex flex-col gap-2">
                <span className={label} id="area-label">Where do you want to celebrate?</span>
                <AreaSuggest
                  inputRef={areaRef}
                  className={`${field} pl-11`}
                  value={areaText}
                  onType={(t) => { setAreaText(t); setCenter(null); setFoundCenter(null); }}
                  onPick={(p) => { setAreaText(p.label); setCenter({ lat: p.lat, lng: p.lng, label: p.label }); setError(""); }}
                  placeholder="Neighborhood or city, like Park Slope"
                />
              </div>
              <button type="button" onClick={locate} className="inline-flex items-center gap-2 self-start text-sm font-semibold text-fm-ink-2 underline-offset-4 hover:text-fm-ink hover:underline">
                <LocateFixed size={15} aria-hidden /> {locating ? "Finding you…" : "Use my location"}
              </button>
            </>
          )}

          {step === "vibe" && (
            <>
              <h1 className={question}>What&apos;s your kind of night{first ? `, ${first}` : ""}?</h1>
              <p className="-mt-2 m-0 text-[15px] text-fm-ink-2">Pick as many as you like.</p>
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {PARTY_KINDS.map((k, i) => {
                  const on = kinds.includes(k.key);
                  const color = CONFETTI[i % CONFETTI.length];
                  return (
                    <button
                      key={k.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => { setKinds((list) => (on ? list.filter((x) => x !== k.key) : [...list, k.key])); setPopped(k.key); }}
                      onAnimationEnd={() => setPopped(null)}
                      className={`flex h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl border text-[13px] font-bold transition ${on ? "bg-fm-surface text-fm-ink" : "border-fm-line-dim bg-[#16231e] text-fm-ink-2 hover:border-fm-line"} ${popped === k.key ? s.pop : ""}`}
                      style={on ? { borderColor: color, borderWidth: 2, color } : undefined}
                    >
                      {KIND_ICONS[k.key]}
                      <span className={on ? "text-fm-ink" : ""}>{k.label}</span>
                    </button>
                  );
                })}
              </div>
              <label className="flex flex-col gap-2">
                <span className={label}>Anything else?</span>
                <input className={field} value={vibeText} onChange={(e) => setVibeText(e.target.value)} placeholder="tacos and a big table" maxLength={80} />
              </label>
              <div className="flex flex-wrap gap-2">
                {SUGGEST.filter((x) => !vibeText.toLowerCase().includes(x)).slice(0, 4).map((x) => (
                  <button key={x} type="button" onClick={() => setVibeText((t) => (t.trim() ? `${t.trim()}, ${x}` : x))} className="rounded-full bg-fm-surface px-3.5 py-2 text-[13px] text-fm-ink-2 transition hover:text-fm-ink">
                    + {x}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === "size" && (
            <>
              <h1 className={question}>How many people are you thinking?</h1>
              <div className="flex flex-col items-center gap-1 pt-2">
                <span className="font-fm-serif text-[120px] leading-[0.9] lg:text-[150px]" aria-live="polite">{size >= 30 ? "30+" : size}</span>
                <span className="text-[13px] text-fm-muted">including you</span>
              </div>
              <div className="flex flex-wrap justify-center px-4" aria-hidden>
                {Array.from({ length: Math.min(size, 30) }, (_, i) => (
                  <span key={i} className={`-m-1 h-9 w-9 rounded-full border-[3px] border-fm-canvas ${i === Math.min(size, 30) - 1 ? s.pop : ""}`} style={{ background: CONFETTI[i % CONFETTI.length] }} />
                ))}
              </div>
              <label className="flex flex-col gap-2 pt-2">
                <span className={label}>Drag to set</span>
                <input type="range" min={2} max={30} value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-full accent-[#c8f25a]" />
              </label>
              <div className="grid grid-cols-4 gap-2">
                {SIZES.map((b) => {
                  const on = b.value === 6 ? size <= 6 : b.value === 12 ? size >= 7 && size <= 12 : b.value === 18 ? size >= 13 && size <= 20 : size > 20;
                  return (
                    <button key={b.label} type="button" aria-pressed={on} onClick={() => setSize(b.value)} className={`h-11 rounded-full border text-[14px] font-bold transition ${on ? "border-fm-accent bg-fm-accent text-fm-canvas" : "border-fm-line text-fm-ink"}`}>
                      {b.label}
                    </button>
                  );
                })}
              </div>
              <p className="m-0 text-[13px] leading-relaxed text-fm-muted">
                {size >= 13 ? "Leaf will look for places that take big groups and reservations." : "At 13 or more, Leaf looks for places that take big groups and reservations."}
              </p>
            </>
          )}

          {step === "picks" && (
            <>
              <h1 className={question}>
                {places === null ? `Leaf is finding spots${nearArea}…`
                  : areaMissing ? "Where's the party?"
                  : places.length && leafPicked ? `Leaf picked ${leafPicked === 1 ? "a spot" : "two spots"}${nearArea}`
                  : places.length ? `Leaf found ${places.filter((p) => p.nearby !== false).length || places.length} spots${places.some((p) => p.nearby !== false) ? nearArea : " around town"}` : "Nothing came up"}
              </h1>
              <p className="-mt-2 m-0 text-[15px] text-fm-ink-2">
                {areaMissing ? `Leaf couldn't find "${areaText.trim()}" on the map. Try a city or neighborhood name, or use your location.`
                  : places?.length === 0 ? "Try another vibe or a different neighborhood."
                  : leafPicked ? `Keep ${leafPicked === 1 ? "it" : "them"}, or tap another to add it (up to ${MAX_PLACES}). Your friends choose from these.${places?.some((p) => p.nearby === false) ? " The pink ones are a short trip, and worth it." : ""}`
                  : `Pick the ones you'd love (up to ${MAX_PLACES}). Your friends choose from these.${places?.some((p) => p.nearby === false) ? " The pink ones are a short trip, and worth it." : ""}`}
              </p>
              {places !== null && !areaMissing && (
                <p className="-mt-1 m-0 flex items-start gap-2 rounded-2xl bg-fm-surface px-3.5 py-2.5 text-[13.5px] leading-snug text-fm-ink-2">
                  <Tag size={15} className="mt-0.5 shrink-0 text-fm-accent" aria-hidden />
                  <span><b className="text-fm-ink">Leaf asks your spots for a birthday deal.</b> Our team reaches out to the places you pick, like a reserved section or a free round, and tells you what they offer.</span>
                </p>
              )}
              {moving ? (
                <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); searchArea(moveText); }}>
                  <span className="flex items-center gap-2">
                    <span className="relative block flex-1">
                      <MapPin size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fm-accent" aria-hidden />
                      <input autoFocus className={`${field} pl-11`} value={moveText} onChange={(e) => setMoveText(e.target.value)} placeholder="Another neighborhood or city" aria-label="Search another area" autoComplete="address-level2" enterKeyHint="search" />
                    </span>
                    <button type="submit" disabled={!moveText.trim()} className="h-12 shrink-0 rounded-full bg-fm-accent px-5 text-[14px] font-extrabold text-fm-canvas disabled:opacity-50">Search</button>
                  </span>
                  <span className="flex items-center gap-4 text-sm font-semibold text-fm-ink-2">
                    <button type="button" onClick={() => { setMoving(false); locate(); }} className="inline-flex items-center gap-2 underline-offset-4 hover:text-fm-ink hover:underline">
                      <LocateFixed size={15} aria-hidden /> Use my location
                    </button>
                    <button type="button" onClick={() => setMoving(false)} className="underline-offset-4 hover:text-fm-ink hover:underline">Cancel</button>
                  </span>
                </form>
              ) : (
                <button type="button" onClick={() => { setMoveText(""); setMoving(true); }} className="inline-flex items-center gap-2 self-start rounded-full border border-fm-line-dim px-3.5 py-1.5 text-[13px] font-bold text-fm-ink-2 transition hover:border-fm-line hover:text-fm-ink">
                  <MapPin size={14} className="text-fm-accent" aria-hidden />
                  {areaName || (center?.label === MAP_AREA ? "This part of the map" : locating ? "Finding you…" : "Near you")}
                  <span className="text-fm-muted">·</span> Search somewhere else
                </button>
              )}
              <div ref={cardsRef} onScroll={onCardsScroll} className="-mx-5 flex scroll-px-5 snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2 pt-1 no-scrollbar lg:mx-0 lg:grid lg:grid-cols-2 lg:overflow-visible lg:px-0 xl:grid-cols-3">
                {places === null
                  ? Array.from({ length: 4 }, (_, i) => <div key={i} className={`h-[260px] w-[min(240px,72vw)] shrink-0 rounded-[22px] lg:w-auto ${s.shimmer}`} aria-hidden />)
                  : shown.map((p, i) => {
                    const n = picked.findIndex((x) => x.placeId === p.placeId);
                    // A picked card doesn't unpick on a tap (people tapped Leaf's two to look, and lost them):
                    // it gets its own Remove. A card that isn't picked is one button that adds it.
                    const body = (
                      <>
                        <div className="relative h-[150px] w-full bg-fm-card">
                          {p.photo && <img src={p.photo} alt="" loading="lazy" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
                          {p.nearby === false ? (
                            <span className="absolute left-2.5 top-2.5 rounded-lg px-2 py-1 text-[11px] font-bold text-fm-canvas" style={{ background: "#ff7ab6" }}>Worth the trip</span>
                          ) : (p.goodForGroups || p.reservable) && (
                            <span className="absolute left-2.5 top-2.5 rounded-lg bg-fm-canvas/85 px-2 py-1 text-[11px] font-bold text-fm-accent">
                              {p.goodForGroups ? "Good for groups" : "Takes reservations"}
                            </span>
                          )}
                          <span className={`absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full text-[14px] font-extrabold ${n >= 0 ? "bg-fm-accent text-fm-canvas" : "border-2 border-white/90 bg-black/20"}`}>
                            {n >= 0 ? n + 1 : ""}
                          </span>
                        </div>
                        <div className="flex w-full min-w-0 flex-col gap-1 px-3.5 pb-3.5 pt-3">
                          <span className="truncate text-[16px] font-extrabold">{p.name}</span>
                          <span className="truncate text-[12.5px] text-fm-muted">
                            {[p.category || p.kindLabel, p.price, miles(p.distanceKm) || p.shortAddress?.split(",")[0]].filter(Boolean).join(" · ")}
                          </span>
                          {p.nearby === false && p.why ? <span className="truncate text-[12px] font-semibold" style={{ color: "#ff7ab6" }}>{p.why}</span>
                            : p.rating && <span className="inline-flex items-center gap-1 text-[12px] text-fm-ink-2"><Star size={12} className="fill-current text-[#f5c84b]" aria-hidden />{p.rating.toFixed(1)} ({p.reviews.toLocaleString()})</span>}
                        </div>
                      </>
                    );
                    return (
                      <div
                        key={p.placeId}
                        data-place={p.placeId}
                        onMouseEnter={() => setActivePlace(p.placeId)}
                        onFocus={() => setActivePlace(p.placeId)}
                        className={`relative flex w-[min(240px,72vw)] shrink-0 snap-start flex-col overflow-hidden rounded-[22px] bg-fm-surface text-left transition lg:w-auto ${n >= 0 ? "ring-2 ring-fm-accent" : "ring-1 ring-fm-line-dim hover:ring-fm-line"} ${s.flip}`}
                        style={{ animationDelay: `${i * 70}ms` }}
                      >
                        {n >= 0 ? (
                          <>
                            {body}
                            <div className="mt-auto flex items-center justify-between pb-1.5 pl-3.5 pr-1.5">
                              <span className="text-[12.5px] font-extrabold text-fm-accent">Picked</span>
                              <button type="button" onClick={() => togglePlace(p)} aria-label={`Remove ${p.name}`} className="h-9 rounded-full px-3 text-[12.5px] font-bold text-fm-ink-2 underline underline-offset-4 transition hover:text-fm-ink">Remove</button>
                            </div>
                          </>
                        ) : (
                          <button type="button" onClick={() => togglePlace(p)} aria-label={`Add ${p.name}`} className="flex w-full flex-1 flex-col text-left">{body}</button>
                        )}
                      </div>
                    );
                  })}
              </div>
              {limitNote === "places" && (
                <p className="-mt-1 m-0 text-[13.5px] font-semibold text-fm-accent" role="status">That&apos;s {MAX_PLACES}, the most. Remove one to swap it out.</p>
              )}
              {places !== null && !areaMissing && picked.length === 0 && (
                <div className="flex flex-col gap-2 rounded-2xl border border-fm-line p-3.5" role="status">
                  <span className="text-[14.5px] font-bold">None of these feel right?</span>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={openSearch} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-fm-accent px-4 text-[13.5px] font-extrabold text-fm-canvas">
                      <Search size={15} aria-hidden /> Search for your spot
                    </button>
                    <button type="button" onClick={pickLater} className="h-10 rounded-full border border-fm-line px-4 text-[13.5px] font-bold text-fm-ink">
                      Not sure yet, let Leaf pick
                    </button>
                  </div>
                </div>
              )}
              {picked.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className={label}>Picked</span>
                  {picked.map((p, i) => (
                    <span key={p.placeId} className="inline-flex items-center gap-1.5 rounded-full border border-fm-accent bg-fm-surface py-1 pl-1 pr-3 text-[12.5px] font-bold">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-fm-accent text-[11px] text-fm-canvas">{i + 1}</span>{p.name}
                    </span>
                  ))}
                </div>
              )}
              {places && shown.length > 0 && (
                <PartyPicksMap places={shown} picked={picked.map((p) => p.placeId)} center={center || foundCenter} active={activePlace} onPin={showCard} onSearchArea={searchMapArea} />
              )}
              <div className="relative" ref={ownSearchRef}>
                <Search size={16} className="pointer-events-none absolute left-4 top-1/2 z-10 -translate-y-1/2 text-fm-muted" aria-hidden />
                <VenueSearch
                  value={ownQuery}
                  onChange={setOwnQuery}
                  placeholder="Know a spot? Search for it"
                  onlyPlaces
                  className={`${field} pl-11`}
                  onSelect={(v) => {
                    setOwnQuery("");
                    picksOnce("searched");
                    if (picked.some((x) => x.placeId === v.placeId)) return;
                    togglePlace({ placeId: v.placeId, name: v.name, address: v.address || null, shortAddress: v.address ? v.address.split(",")[0] : null, category: null, rating: null, reviews: 0, lat: null, lng: null, photo: null, price: null, reservable: false, goodForGroups: false, kind: null, kindLabel: null });
                    // A searched place has no photo yet: Google's first one (the search
                    // just loaded Maps in this browser, so ask it here), then fill it in.
                    const g = window.google?.maps?.places;
                    if (g) {
                      new g.PlacesService(document.createElement("div")).getDetails({ placeId: v.placeId, fields: ["photos"] }, (place, status) => {
                        const url = status === g.PlacesServiceStatus.OK ? place?.photos?.[0]?.getUrl({ maxWidth: 600 }) : null;
                        if (url) setPicked((list) => list.map((x) => (x.placeId === v.placeId ? { ...x, photo: url } : x)));
                      });
                    }
                  }}
                />
              </div>
            </>
          )}

          {step === "dates" && (
            <>
              <h1 className={question}>{weekendMode ? "Which weekend?" : "Which nights could work?"}</h1>
              {picked.length === 0 && placesLater && (
                <p className="-mt-2 m-0 text-[14px] text-fm-ink-2">{leafSpots.length === 1
                    ? <>No problem. Leaf will go with its top pick, {leafSpots[0].name}. Swap it for your own on your party page any time before anyone votes.</>
                    : leafSpots.length > 1 ? <>No problem. Your friends will vote on Leaf&apos;s top {leafSpots.length}: {leafSpots.slice(0, -1).map((p) => p.name).join(", ")} and {leafSpots[leafSpots.length - 1].name}. Swap them for your own on your party page any time before anyone votes.</>
                    : <>No spot yet, that&apos;s fine. You&apos;ll pick it on your party page, and Leaf&apos;s team will ask it for a birthday deal.</>}</p>
              )}
              {(weekends?.length ?? 0) > 0 && picked.length > 0 && <div className="grid grid-cols-2 gap-1 rounded-full bg-[#16231e] p-1" role="radiogroup" aria-label="One night or a weekend">
                {([{ v: false, t: "One night" }, { v: true, t: "A whole weekend" }] as const).map((o) => (
                  <button
                    key={o.t}
                    type="button"
                    role="radio"
                    aria-checked={weekendMode === o.v}
                    onClick={() => { setError(""); setWeekendMode(o.v); }}
                    className={`h-10 rounded-full text-[14px] font-bold transition ${weekendMode === o.v ? "bg-fm-accent text-fm-canvas" : "text-fm-ink-2 hover:text-fm-ink"}`}
                  >
                    {o.t}
                  </button>
                ))}
              </div>}
              {weekendMode ? (
                <>
                  <p className="-mt-1 m-0 text-[15px] text-fm-ink-2">Dinner Friday, something Saturday, brunch Sunday. Friends say which ones they&apos;re in for.</p>
                  <div className="flex flex-col gap-2">
                    {weekends === null && Array.from({ length: 3 }, (_, i) => <div key={i} className={`h-[72px] rounded-2xl ${s.shimmer}`} aria-hidden />)}
                    {(weekends || []).map((w) => {
                      const on = w.start === weekendStart;
                      return (
                        <button
                          key={w.start}
                          type="button"
                          aria-pressed={on}
                          onClick={() => { setError(""); setWeekendStart(w.start); }}
                          className={`flex items-center gap-4 rounded-2xl px-4 py-3 text-left transition ${on ? "border-2 bg-fm-surface" : "border border-fm-line-dim bg-[#16231e] hover:border-fm-line"}`}
                          style={on ? { borderColor: w.birthday ? GOLD : "#c8f25a" } : undefined}
                        >
                          <span className="flex gap-1" aria-hidden>
                            {[0, 1, 2].map((i) => {
                              const d = addDays(w.start, i);
                              const isBday = d === bdayYmd;
                              return (
                                <span key={d} className="flex h-12 w-10 flex-col items-center justify-center rounded-xl text-[9px] font-bold uppercase" style={isBday ? { background: GOLD, color: "#0f1a16" } : { background: "#1f2e28", color: "#9fb0a8" }}>
                                  {DAY_NAMES[i]}
                                  <span className="text-[17px] font-extrabold normal-case" style={isBday ? undefined : { color: "#eef2ef" }}>{new Date(`${d}T12:00:00`).getDate()}</span>
                                </span>
                              );
                            })}
                          </span>
                          <span className="flex flex-col gap-0.5">
                            <span className="text-[15px] font-bold">{shortDay(w.start).split(", ")[1]} – {shortDay(w.end).split(", ")[1]}</span>
                            <span className="text-[13px]" style={{ color: w.birthday ? GOLD : "#8a9b93" }}>{w.birthday ? (forOther ? `${possessive(first || "Their")} birthday weekend` : "Your birthday weekend") : w.end < bdayYmd ? "The weekend before" : "The weekend after"}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
              <>
              <p className="-mt-1 m-0 text-[15px] text-fm-ink-2">Pick up to {MAX_DATES}. Your friends say which work for them. Just one? Then it&apos;s set.</p>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-4 xl:grid-cols-6">
                {ideas === null && Array.from({ length: 6 }, (_, i) => <div key={i} className={`h-[88px] rounded-2xl ${s.shimmer}`} aria-hidden />)}
                {(ideas || []).map((o) => {
                  const on = dates.some((d) => d.date === o.date);
                  const d = new Date(`${o.date}T12:00:00`);
                  return (
                    <button
                      key={o.date}
                      type="button"
                      aria-pressed={on}
                      aria-label={`${shortDay(o.date)}${o.birthday ? `, ${forOther ? `${possessive(first || "their")}` : "your"} birthday` : ""}`}
                      onClick={() => toggleDate({ date: o.date, time: DEFAULT_TIME })}
                      className={`flex h-[88px] flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-bold uppercase transition ${on ? "border-2 border-fm-accent bg-fm-surface text-fm-accent" : "border border-fm-line-dim bg-[#16231e] text-fm-muted hover:border-fm-line"}`}
                    >
                      {o.weekday}
                      <span className="text-[22px] font-extrabold normal-case leading-none text-fm-ink">{d.getDate()}</span>
                      <span className="text-[10px] font-semibold normal-case text-fm-muted">{monthLabel(o.date)}{o.birthday && <span className="ml-0.5" aria-hidden>🎂</span>}</span>
                    </button>
                  );
                })}
                {dates.filter((d) => !(ideas || []).some((o) => o.date === d.date)).map((d) => (
                  <button key={d.date} type="button" aria-pressed onClick={() => toggleDate(d)} className="flex h-[88px] flex-col items-center justify-center gap-0.5 rounded-2xl border-2 border-fm-accent bg-fm-surface text-[11px] font-bold uppercase text-fm-accent">
                    {shortDay(d.date).split(",")[0]}
                    <span className="text-[22px] font-extrabold leading-none text-fm-ink">{new Date(`${d.date}T12:00:00`).getDate()}</span>
                    <span className="text-[10px] font-semibold normal-case text-fm-muted">{monthLabel(d.date)}</span>
                  </button>
                ))}
              </div>
              {limitNote === "dates" && (
                <p className="-mt-1 m-0 text-[13.5px] font-semibold text-fm-accent" role="status">That&apos;s {MAX_DATES}, the most. Tap a picked night to swap it out.</p>
              )}
              {showOtherDay ? (
                <div className="flex items-center gap-2">
                  <label className="sr-only" htmlFor="other-day">Another day</label>
                  <input id="other-day" type="date" value={otherDay} onChange={(e) => setOtherDay(e.target.value)} className={`${field} h-11 flex-1 font-normal`} />
                  <button type="button" onClick={() => addOtherDay()} disabled={!otherDay} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-dashed border-fm-line px-4 text-[13px] font-semibold text-fm-ink-2 disabled:opacity-50">
                    <Plus size={15} aria-hidden /> Add
                  </button>
                </div>
              ) : null}
              {farDay && (
                <div className="flex flex-col gap-2 rounded-2xl border border-fm-line bg-fm-surface p-3" role="alert">
                  <p className="m-0 text-[14px] font-semibold">{new Date(`${farDay}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })} is months after the birthday. Did you mean one of these?</p>
                  <div className="flex flex-wrap gap-2">
                    {(ideas || []).slice(0, 3).map((o) => (
                      <button key={o.date} type="button" onClick={() => { setFarDay(""); setOtherDay(""); if (!dates.some((x) => x.date === o.date)) toggleDate({ date: o.date, time: DEFAULT_TIME }); }} className="h-10 rounded-full border border-fm-accent px-4 text-[13.5px] font-bold text-fm-ink">
                        {shortDay(o.date)}{o.birthday ? " 🎂" : ""}
                      </button>
                    ))}
                    <button type="button" onClick={() => addOtherDay(true)} className="h-10 rounded-full px-3 text-[13px] font-semibold text-fm-ink-2 underline">Keep {new Date(`${farDay}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</button>
                  </div>
                </div>
              )}
              {/* The extras, one line: times, another day, and who decides each open on a tap. */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px] text-fm-ink-2">
                {dates.length > 0 && !showTimes && (
                  <span>
                    {dates.every((d) => d.time === dates[0].time) ? `At ${clock(dates[0].time)}` : "Times set"}
                    {" · "}
                    <button type="button" onClick={() => setShowTimes(true)} className="font-semibold underline underline-offset-4 hover:text-fm-ink">Change time</button>
                  </span>
                )}
                {!showOtherDay && (
                  <button type="button" onClick={() => setShowOtherDay(true)} className="inline-flex items-center gap-1 font-semibold underline underline-offset-4 hover:text-fm-ink">
                    <Plus size={14} aria-hidden /> Another day
                  </button>
                )}
              </div>
              {showTimes && dates.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className={label}>What time?</span>
                  {dates.map((d) => {
                    const isBday = (ideas || []).some((o) => o.date === d.date && o.birthday);
                    return (
                      <label key={d.date} className="flex items-center justify-between gap-3 rounded-2xl bg-fm-surface px-4 py-2.5 text-[14px]" style={isBday ? { color: GOLD } : undefined}>
                        <span className="font-semibold">{shortDay(d.date)}{isBday ? ` · ${forOther ? possessive(first || "their") : "your"} birthday` : ""}</span>
                        <select
                          value={d.time}
                          onChange={(e) => setDates((list) => list.map((x) => (x.date === d.date ? { ...x, time: e.target.value } : x)))}
                          className="h-9 rounded-xl border border-fm-line-dim bg-fm-canvas px-2 text-[14px] font-bold text-fm-ink"
                          aria-label={`Time on ${shortDay(d.date)}`}
                        >
                          {TIMES.map((t) => <option key={t} value={t}>{clock(t)}</option>)}
                        </select>
                      </label>
                    );
                  })}
                </div>
              )}
              {dates.length === 1 && picked.length === 1 ? (
                // One night, one spot: nothing to decide. The invite reads "You're invited".
                <p className="m-0 rounded-2xl border border-fm-line-dim bg-[#16231e] px-4 py-3 text-[14px] text-fm-ink-2">
                  <span className="font-bold text-fm-ink">It&apos;s set.</span>{" "}One night, one spot, so there&apos;s no vote: guests get the invitation and just say if they&apos;re in.
                </p>
              ) : !showDecider ? (
                // "I'll decide" unless they ask for a vote.
                <p className="m-0 text-[13.5px] text-fm-ink-2">
                  {decider === "host" ? "Guests say what works. You make the final call." : "Most votes wins when the poll closes."}{" "}
                  <button type="button" onClick={() => setShowDecider(true)} className="font-semibold underline underline-offset-4 hover:text-fm-ink">
                    {decider === "host" ? "Let guests vote instead" : "Change"}
                  </button>
                </p>
              ) : (
              <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className={`${label} mb-2`}>Who makes the final call?</legend>
                {([
                  { v: "host", t: "I'll decide", d: "Guests say what works for them. You pick the night." },
                  { v: "vote", t: "Let my guests vote", d: "Most votes wins when the poll closes." },
                ] as const).map((o) => (
                  <label key={o.v} className={`flex cursor-pointer items-start gap-3 rounded-2xl px-4 py-3 transition ${decider === o.v ? "border-2 border-fm-accent bg-fm-surface" : "border border-fm-line-dim bg-[#16231e]"}`}>
                    <input type="radio" name="decider" checked={decider === o.v} onChange={() => setDecider(o.v)} className="mt-1 accent-[#c8f25a]" />
                    <span className="flex flex-col gap-0.5">
                      <span className="text-[15px] font-bold">{o.t}</span>
                      <span className="text-[13px] text-fm-muted">{o.d}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              )}
              </>
              )}
            </>
          )}

          {step === "weekend" && weekend && (
            <>
              <h1 className={question}>Build your weekend</h1>
              <p className="-mt-2 m-0 text-[15px] text-fm-ink-2">
                {shortDay(weekend.start)} – {shortDay(weekend.end).split(", ")[1]}. {MIN_WEEKEND_PLANS}–{MAX_WEEKEND_PLANS} plans. Pick a spot for each, or a few and let your friends vote.
              </p>
              <ol className="m-0 flex list-none flex-col gap-3 p-0">
                {sortedPlans.map((plan, i) => {
                  const color = CONFETTI[i % CONFETTI.length];
                  const dayIndex = weekendDayIndex(weekend.start, plan.date);
                  return (
                    <li key={plan.id} className="flex flex-col gap-3 rounded-[22px] bg-fm-surface p-4" style={{ boxShadow: `inset 4px 0 0 ${color}` }}>
                      <div className="flex items-center gap-2">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: `${color}22`, color }}>{KIND_ICONS[plan.kind] || <Sparkles size={18} aria-hidden />}</span>
                        <select
                          aria-label="What"
                          value={plan.kind}
                          onChange={(e) => {
                            const kind = e.target.value;
                            const slot = WEEKEND_SLOTS[kind];
                            const used = new Set(plans.filter((p) => p.id !== plan.id).flatMap((p) => p.placeIds));
                            const day = weekendDay(kind, new Set(plans.filter((p) => p.id !== plan.id).map((p) => weekendDayIndex(weekend.start, p.date))));
                            updatePlan(plan.id, { kind, label: PARTY_KINDS.find((k) => k.key === kind)?.label || kind, date: addDays(weekend.start, day), time: slot.time, placeIds: defaultSpots(kind, used) });
                          }}
                          className="h-9 min-w-0 flex-1 rounded-xl border border-fm-line-dim bg-fm-canvas px-2 text-[15px] font-bold text-fm-ink"
                        >
                          {PARTY_KINDS.filter((k) => WEEKEND_SLOTS[k.key]).map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                        </select>
                        {plans.length > MIN_WEEKEND_PLANS && (
                          <button type="button" aria-label={`Remove ${plan.label}`} onClick={() => setPlans((list) => list.filter((p) => p.id !== plan.id))} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-fm-muted hover:bg-fm-card hover:text-fm-ink">
                            <X size={16} aria-hidden />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex gap-1" role="radiogroup" aria-label={`Day for ${plan.label}`}>
                          {DAY_NAMES.map((d, di) => (
                            <button key={d} type="button" role="radio" aria-checked={dayIndex === di} onClick={() => updatePlan(plan.id, { date: addDays(weekend.start, di) })}
                              className={`h-9 w-12 rounded-xl text-[13px] font-bold transition ${dayIndex === di ? "bg-fm-accent text-fm-canvas" : "bg-fm-canvas text-fm-ink-2 hover:text-fm-ink"}`}>
                              {d}
                            </button>
                          ))}
                        </div>
                        <select aria-label={`Time for ${plan.label}`} value={plan.time} onChange={(e) => updatePlan(plan.id, { time: e.target.value })} className="h-9 flex-1 rounded-xl border border-fm-line-dim bg-fm-canvas px-2 text-[14px] font-bold text-fm-ink">
                          {(ALL_TIMES.includes(plan.time) ? ALL_TIMES : [...ALL_TIMES, plan.time].sort()).map((t) => <option key={t} value={t}>{clock(t)}</option>)}
                        </select>
                      </div>
                      <div className="-mx-4 flex scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 pt-0.5 no-scrollbar" role="group" aria-label={`Spots for ${plan.label}`}>
                        {spotsFor(plan.kind).slice(0, 8).map((p) => {
                          const n = plan.placeIds.indexOf(p.placeId);
                          return (
                            <button key={p.placeId} type="button" aria-pressed={n >= 0} onClick={() => togglePlanSpot(plan, p.placeId)}
                              className={`flex w-[150px] shrink-0 flex-col overflow-hidden rounded-2xl bg-fm-canvas text-left transition ${n >= 0 ? "ring-2 ring-fm-accent" : "ring-1 ring-fm-line-dim hover:ring-fm-line"}`}>
                              <span className="relative block h-[70px] bg-fm-card">
                                {p.photo && <img src={p.photo} alt="" loading="lazy" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
                                {n >= 0 && <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-fm-accent text-fm-canvas"><Check size={14} aria-hidden /></span>}
                              </span>
                              <span className="truncate px-2.5 pt-2 text-[13px] font-bold">{p.name}</span>
                              <span className="truncate px-2.5 pb-2 text-[11.5px] text-fm-muted">{[p.kindLabel || p.category, miles(p.distanceKm)].filter(Boolean).join(" · ")}</span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="m-0 text-[12.5px] text-fm-muted">
                        {plan.placeIds.length === 0 ? "Pick a spot." : plan.placeIds.length === 1 ? "Set: it's on as soon as someone's in." : `Friends vote on these ${plan.placeIds.length}. You can pick one any time.`}
                      </p>
                    </li>
                  );
                })}
              </ol>
              {plans.length < MAX_WEEKEND_PLANS && (
                <button type="button" onClick={addPlan} className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-dashed border-fm-line text-[14px] font-bold text-fm-ink-2 transition hover:text-fm-ink">
                  <Plus size={16} aria-hidden /> Add a plan
                </button>
              )}
            </>
          )}

          {step === "signin" && (
            <>
              {signinBy === "in" ? (
                <h1 className={question}>{forOther && first ? `${possessive(first)} party is` : "Your party is"} saved. One more thing.</h1>
              ) : (
                // Dec 16, 2026: most who reached sign-in left in ~11s without typing. The button before
                // said "Save my party" and this read as a sign-up wall; now it shows the page they made,
                // says friends get nothing yet, and asks one question with the keyboard already up.
                <>
                  <span className="-mb-2 font-fm-mono text-[11px] uppercase tracking-[0.16em]" style={{ color: GOLD }}>{forOther && first ? `${possessive(first)} birthday page` : "Your birthday page"} · just for you so far</span>
                  <div className="flex items-center gap-3.5 rounded-[22px] border border-fm-line bg-fm-surface p-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/birthday-cake.jpg" alt="" className="h-14 w-14 shrink-0 rounded-full object-cover" />
                    <span className="flex min-w-0 flex-col">
                      <span className="font-fm-serif text-[26px] leading-none">{first ? `${possessive(first)} Birthday` : "Your Birthday"}</span>
                      {pageNights && <span className="mt-1.5 text-[13.5px] text-fm-ink-2">{pageNights}</span>}
                      {pageSpots && <span className="truncate text-[13px] text-fm-muted">{pageSpots}</span>}
                      {pageSpots && <span className="mt-1.5 inline-flex items-center gap-1.5 text-[12px] font-bold" style={{ color: GOLD }}><Tag size={12} strokeWidth={2.5} aria-hidden />Leaf asks {pageSpotCount > 1 ? "them" : "it"} for a group deal</span>}
                    </span>
                  </div>
                  <h1 className={`${question} mt-1`}>{forOther ? "Where should Leaf text you the birthday page?" : "Where should Leaf text your birthday page?"}</h1>
                  <p className="-mt-2 m-0 text-[15px] leading-snug text-fm-ink-2">Nothing goes to your friends. You&apos;ll share it when you&apos;re ready, or change it first.</p>
                </>
              )}
              <LeafSignIn
                tone="dark"
                firstMethod="phone"
                // Their own birthday: the first name they gave is theirs, saved
                // without asking. Someone else's: no name here (it's optional,
                // asked on the Sent screen once the party is made).
                askName={!forOther}
                knownName={forOther ? undefined : first}
                onEvent={(event, message) => {
                  if (event === "switch_phone" || event === "switch_email" || event === "switch_google") setSigninBy(event === "switch_phone" ? "phone" : event === "switch_email" ? "email" : "google");
                  // Signed in by email or Google: next is the phone step ("Last step: your phone").
                  if (event === "with_email" || event === "with_google") setSigninBy("in");
                  funnel(event === "error" ? "error" : `signin_${event}`, variant, event === "error" ? `signin: ${message || ""}` : undefined);
                }}
                phoneLabel={null}
                phoneAutoFocus
                phoneButton="Text me a code"
                phoneNote="One code saves your page so you can come back to it. Leaf only texts about this party. Reply STOP any time."
                // Required: the app signs in by phone, so a party on an email-only
                // account never shows up there.
                askPhone={{
                  title: "Last step: your phone",
                  note: "Leaf texts you as people pick nights and spots, and it's how the party shows up in the Leaf app. Only about this party.",
                  button: "Text me a code",
                }}
                onSignedIn={async () => { await create(); }}
              />
            </>
          )}

          {step === "sent" && created && (
            <Sent first={first} forOther={forOther} bdayAt={bdayAt} created={created} copied={copied} smsHref={smsHref} inviteText={inviteText} firstNight={firstNight} decider={decider} weekend={weekendMode} nights={pageNights} spots={pageSpots} onShare={share} onSms={() => inviteEvent("invite_sms")} onHeld={() => inviteEvent("invite_held")} onCrew={() => inviteEvent("far_crew")} onSeen={sentSeen} onRemind={() => inviteEvent("invite_remind")} onLeaf={(count) => inviteEvent("invite_leaf", count)} onOpen={() => { inviteEvent("party_page"); router.push(`/birthday/${encodeURIComponent(created.token)}`); }} />
          )}

          {error && <p className="m-0 rounded-2xl bg-[#3a2321] px-4 py-3 text-sm text-fm-danger" role="alert">{error}</p>}

          {FLOW.includes(step) && (
            <div className="sticky bottom-0 mt-auto bg-gradient-to-t from-fm-canvas from-70% to-transparent pb-1 pt-6">
              {step === FLOW[FLOW.length - 1] && !forOther && (
                <label className="mb-3 flex cursor-pointer items-start gap-2.5 text-[13px] leading-snug text-fm-ink-2">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-fm-accent" checked={textMe} onChange={(e) => setTextMe(e.target.checked)} />
                  <span>Text me a few weeks before next year&apos;s birthday so Leaf can plan that one too. Msg &amp; data rates may apply. Reply STOP to opt out.</span>
                </label>
              )}
              <button type="button" className={primary} disabled={busy} onClick={next}>
                {busy ? "Planning…" : step === "about" || step === "vibe" ? "Next"
                  : step === "size" ? "Find my spots"
                  : step === "picks" ? (!picked.length ? "Pick at least one"
                    : leafPicked ? `Keep ${leafPicked === 1 ? "this one" : "these two"}, pick the ${weekendMode ? "weekend" : "nights"}`
                    : `Next with ${picked.length} spot${picked.length === 1 ? "" : "s"}`)
                  : step === "dates" ? (weekendMode ? "Next · build the weekend" : pageCta)
                  : step === "weekend" ? pageCta
                  : "Next"}
                {!busy && <ArrowRight size={17} aria-hidden />}
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

/** "May", or "Jan ’27" when it's not this year. */
function monthLabel(ymd: string) {
  const d = new Date(`${ymd}T12:00:00`);
  const m = d.toLocaleDateString("en-US", { month: "short" });
  return d.getFullYear() === new Date().getFullYear() ? m : `${m} \u2019${String(d.getFullYear()).slice(2)}`;
}

/** The first screen: the headline, drifting party photos, one button. */
/**
 * Above the headline: the app's rating as stars, the last one filled to 4.8
 * (the iPhone App Store average, as on the homepage's TrustPill; re-check it
 * each release).
 */
const RATING = 4.8;
function TrustPill() {
  return (
    <div className={`inline-flex w-fit items-center gap-2 whitespace-nowrap rounded-full border border-fm-line bg-fm-surface px-4 py-2.5 text-[13px] font-semibold leading-none text-fm-ink ${s.rise}`}>
      <span role="img" aria-label={`Rated ${RATING} out of 5`} className="inline-flex items-center gap-0.5">
        {[0, 1, 2, 3, 4].map((i) => {
          const fill = Math.max(0, Math.min(1, RATING - i));
          return (
            <span key={i} aria-hidden className="relative inline-flex h-3.5 w-3.5">
              <Star size={14} className="absolute inset-0 text-fm-line" fill="currentColor" strokeWidth={0} />
              <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star size={14} fill="currentColor" strokeWidth={0} style={{ color: GOLD }} />
              </span>
            </span>
          );
        })}
      </span>
      <span aria-hidden>{RATING}</span>
    </div>
  );
}

/**
 * A running count of every plan made with Leaf: counts up on arrival and stays
 * current while the page is open. Null until it's read. Read once per page,
 * shown in the top bar on desktop and by the button on phones.
 */
function usePlansCount() {
  const [count, setCount] = useState<number | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => birthdayCount().then(({ plans }) => { if (live && plans !== null && plans > 0) setCount(plans); });
    read();
    const every = setInterval(read, 2 * 60 * 1000);
    return () => { live = false; clearInterval(every); };
  }, []);
  useEffect(() => {
    if (count === null) return;
    const from = shown ?? Math.round(count * 0.9);
    if (from === count || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(count); return; }
    const t0 = performance.now();
    const ms = shown === null ? 1600 : 600;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setShown(Math.round(from + (count - from) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);
  return shown;
}

function PlansCounter({ n, className = "" }: { n: number | null; className?: string }) {
  if (n === null) return null;
  return (
    // `className` sets the display (inline-flex, or hidden at some widths).
    <span className={`items-center gap-2 whitespace-nowrap text-[14px] font-semibold text-fm-ink-2 ${className}`}>
      <span aria-hidden className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-fm-accent opacity-60 motion-reduce:hidden" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-fm-accent" />
      </span>
      <span><span className="tabular-nums text-fm-ink">{n.toLocaleString()}</span> nights out planned with Leaf</span>
    </span>
  );
}

function Landing({ hero, forOther, month, day, onMonth, onDay, onStart, onSeen, resume = null }: {
  /** They made it to sign-in before and left: one tap back there. */
  resume?: { label: string; onResume: () => void } | null;
  hero: (typeof HEROES)[string]; forOther: boolean; month: number; day: number;
  onMonth: (m: number) => void; onDay: (d: number) => void; onStart: () => void;
  /** Once each: still here after 10s, scrolled down, touched the birthday. Says why the landing loses people. */
  onSeen: (what: "10s" | "scrolled" | "date") => void;
}) {
  // Phones: once the button scrolls away, the same button sits at the bottom of the screen.
  const ctaRef = useRef<HTMLButtonElement>(null);
  const [ctaGone, setCtaGone] = useState(false);
  const seen = useRef(new Set<string>());
  const once = (what: "10s" | "scrolled" | "date") => { if (!seen.current.has(what)) { seen.current.add(what); onSeen(what); } };
  useEffect(() => {
    const el = ctaRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setCtaGone(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    const timer = setTimeout(() => once("10s"), 10_000);
    const onScroll = () => { if (window.scrollY > 200) once("scrolled"); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { io.disconnect(); clearTimeout(timer); window.removeEventListener("scroll", onScroll); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const plans = usePlansCount();
  const bdayAt = month && day ? nextBirthdayDate(mmdd(month, day)) : null;
  const away = bdayAt ? daysUntil(bdayAt) : null;
  const pick = "h-[58px] rounded-full border border-fm-line bg-fm-surface px-5 text-[17px] font-bold text-fm-ink focus:border-fm-accent focus:outline-none";
  return (
    <main className="relative min-h-dvh overflow-hidden bg-fm-canvas font-fm-sans text-fm-ink">
      <Confetti count={8} />
      <div className="relative mx-auto flex min-h-dvh max-w-[1240px] flex-col px-5 pb-8 pt-6 lg:px-10">
        <nav className="flex h-12 items-center justify-between">
          <Link href="/" aria-label="Leaf home" className="flex items-center no-underline">
            <img src="/leaf-logo-white.svg" alt="Leaf" className="h-7 w-auto" />
          </Link>
          <div className="flex items-center gap-6">
            {/* Desktop: the running count sits up here, by Sign in. */}
            <PlansCounter n={plans} className={`hidden lg:inline-flex ${s.rise}`} />
            <a href="/sign-in" className="text-sm font-semibold text-fm-ink-2 no-underline hover:text-fm-ink">Sign in</a>
          </div>
        </nav>
        <div className="grid flex-1 items-center gap-10 py-4 sm:py-8 lg:grid-cols-[1.05fr_1fr] lg:gap-12">
          <div className="flex flex-col gap-5 sm:gap-6">
            <TrustPill />
            <span className={`font-fm-mono text-[12px] uppercase tracking-[0.14em] ${s.rise}`} style={{ color: GOLD }}>Birthdays, by Leaf</span>
            <h1 className={`m-0 font-fm-serif text-[48px] font-normal leading-[0.95] sm:text-[80px] lg:text-[104px] ${s.rise}`} style={{ animationDelay: "80ms" }}>
              {hero.lead} <i className={s.cycle}>{hero.word}</i>{hero.tail}
            </h1>
            <p className={`m-0 max-w-[520px] text-[16px] leading-relaxed text-fm-ink-2 sm:text-[17px] lg:text-[20px] ${s.rise}`} style={{ animationDelay: "160ms" }}>{hero.sub}</p>
            {/* The first tap answers a question: the birthday carries into the next step. */}
            <fieldset className={`m-0 flex max-w-[520px] flex-col gap-2.5 border-0 p-0 ${s.rise}`} style={{ animationDelay: "220ms" }}>
              <legend className="mb-2.5 text-[15px] font-bold text-fm-ink">{forOther ? "When's their birthday?" : "When's your birthday?"}</legend>
              <div className="grid grid-cols-[1.4fr_1fr] gap-2">
                <select aria-label="Birthday month" className={pick} value={month || ""} onFocus={() => once("date")} onChange={(e) => onMonth(Number(e.target.value))}>
                  <option value="" disabled>Month</option>
                  {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
                <select aria-label="Birthday day" className={pick} value={day || ""} onFocus={() => once("date")} onChange={(e) => onDay(Number(e.target.value))}>
                  <option value="" disabled>Day</option>
                  {Array.from({ length: month ? daysInMonth(month) : 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                </select>
              </div>
              {away !== null && (
                <p className="m-0 mt-1 text-[14px] font-bold" style={{ color: "#ff7ab6" }} aria-live="polite">
                  {away === 0 ? "That's today! 🎉" : `That's in ${away} day${away === 1 ? "" : "s"} 🎉 Let's plan it.`}
                </p>
              )}
            </fieldset>
            {resume && (
              <button type="button" onClick={resume.onResume} className="flex items-center justify-between gap-3 rounded-2xl border border-fm-accent bg-fm-surface px-4 py-3 text-left">
                <span className="flex flex-col">
                  <span className="text-[15px] font-extrabold text-fm-ink">{resume.label}</span>
                  <span className="text-[13px] text-fm-ink-2">Pick up where you left off</span>
                </span>
                <ArrowRight size={18} className="shrink-0 text-fm-accent" aria-hidden />
              </button>
            )}
            <div className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5 ${s.rise}`} style={{ animationDelay: "240ms" }}>
              <button ref={ctaRef} type="button" onClick={onStart} className="inline-flex h-[58px] shrink-0 items-center justify-center gap-2.5 whitespace-nowrap rounded-full bg-fm-accent px-8 text-[17px] font-extrabold text-fm-canvas transition hover:brightness-105">
                {hero.cta || "Plan my birthday"} <ArrowRight size={18} aria-hidden />
              </button>
              {/* By the button: the running count (phones; desktop has it in the top bar), then what it costs. */}
              <div className="flex flex-col items-center gap-1 sm:items-start">
                <PlansCounter n={plans} className="inline-flex lg:hidden" />
                <span className="whitespace-nowrap text-[13px] text-fm-muted">Free · works over text, no app</span>
              </div>
            </div>
            {/* What Leaf does past the vote, as one strip: two rows of two on phones, one row on wider screens. */}
            <ul className={`m-0 grid max-w-[560px] list-none grid-cols-2 gap-x-3 gap-y-2.5 border-y border-fm-line-dim px-1.5 py-2.5 sm:grid-cols-4 ${s.rise}`} style={{ animationDelay: "280ms" }} aria-label="What Leaf handles">
              {[
                { icon: <Check size={13} strokeWidth={2.5} aria-hidden />, color: "#c8f25a", t: "Votes by text" },
                { icon: <Tag size={13} strokeWidth={2.5} aria-hidden />, color: GOLD, t: "Group deals" },
                { icon: <Gift size={13} strokeWidth={2.5} aria-hidden />, color: "#b69cff", t: "Group gifting" },
                { icon: <Receipt size={13} strokeWidth={2.5} aria-hidden />, color: "#ff7ab6", t: "Easy bill splitting" },
              ].map((x) => (
                <li key={x.t} className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-bold"><span style={{ color: x.color }}>{x.icon}</span>{x.t}</li>
              ))}
            </ul>
            {/* Phones: the sample party right under the button (desktop has it beside the headline). */}
            <div className={`-my-2 lg:hidden ${s.rise}`} style={{ animationDelay: "300ms" }}><SamplePartyStage /></div>
            <ol className={`m-0 mt-2 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-3 ${s.rise}`} style={{ animationDelay: "360ms" }}>
              {[
                { n: "01", t: "Pick spots", d: "Leaf suggests places that fit your crowd." },
                { n: "02", t: "Friends vote", d: "Everyone answers from one text. No group chat." },
                { n: "03", t: "Leaf books it", d: "The table, the reminders, a cake split if you want one." },
              ].map((x, i) => (
                <li key={x.n} className="flex flex-col gap-1.5 rounded-[18px] border border-fm-line-dim bg-[#16231e] p-4">
                  <span className="font-fm-mono text-[11px]" style={{ color: CONFETTI[i + 0] === "#c8f25a" ? "#c8f25a" : CONFETTI[i] }}>{x.n}</span>
                  <span className="text-[15px] font-bold">{x.t}</span>
                  <span className="text-[13px] leading-snug text-fm-muted">{x.d}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="hidden lg:block"><SamplePartyStage /></div>
        </div>
      </div>
      {/* Phones: the button follows once it scrolls off the top. */}
      <div
        className={`fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-fm-canvas from-60% to-transparent px-5 pb-[calc(env(safe-area-inset-bottom)+14px)] pt-6 transition duration-300 lg:hidden ${ctaGone ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-full opacity-0"}`}
        aria-hidden={!ctaGone}
      >
        <button type="button" tabIndex={ctaGone ? 0 : -1} onClick={onStart} className="flex h-[54px] w-full items-center justify-center gap-2.5 rounded-full bg-fm-accent px-8 text-[16px] font-extrabold text-fm-canvas">
          {hero.cta || "Plan my birthday"} <ArrowRight size={18} aria-hidden />
        </button>
      </div>
      <div className="relative overflow-hidden pb-24 lg:pb-6" aria-hidden>
        <div className={s.strip}>
          {[...PHOTOS, ...PHOTOS].map((src, i) => (
            <img key={i} src={src} alt="" loading="lazy" className="h-[110px] w-[160px] rounded-2xl object-cover lg:h-[130px] lg:w-[190px]" style={{ transform: `rotate(${(i % 3) - 1}deg)` }} />
          ))}
        </div>
      </div>
    </main>
  );
}

/** Landing's right side: a sample party page and a few floating cards. Decoration. */
function SamplePartyStage() {
  return (
    // Phones get the same scene, scaled down to fit (it's laid out at 540 wide).
    <div className="relative mx-auto h-[400px] w-[340px] lg:h-[600px] lg:w-auto" aria-hidden>
    <div className="absolute left-0 top-0 h-[600px] w-[540px] origin-top-left scale-[0.63] lg:static lg:w-auto lg:scale-100">
      <div className={`absolute left-[60px] top-2 flex h-[590px] w-[300px] flex-col gap-3 rounded-[40px] border-8 border-[#0b0f0d] bg-fm-canvas px-[18px] py-10 shadow-[0_30px_80px_rgba(0,0,0,0.45)] ${s.bob}`} style={{ ["--r" as string]: "-4deg" }}>
        <span className="font-fm-mono text-[10px] tracking-[0.12em]" style={{ color: GOLD }}>SAT · BIRTHDAY</span>
        <span className="font-fm-serif text-[42px] leading-[0.95]">Maya&apos;s Birthday</span>
        {/* The party page's countdown, as it looks 6 weeks out. */}
        <span className="inline-flex items-center gap-2 font-bold" style={{ color: GOLD }}>
          <Cake size={17} aria-hidden /><span className="font-fm-mono text-[14px] tabular-nums">43d 22h 10m 08s</span><span className="text-[14px] opacity-80">to go</span>
        </span>
        <img src="/photo-row/restaurant-dinner.jpg" alt="" className="h-[150px] w-full rounded-2xl object-cover" />
        <span className="text-[15px] font-bold">Dinner, then karaoke</span>
        <span className="-mt-2 text-[12px] text-fm-muted">Guests are voting · 5 to 3</span>
        <div className="flex pl-1.5">
          {CONFETTI.slice(0, 5).map((c) => <span key={c} className="-ml-1.5 h-[30px] w-[30px] rounded-full border-[3px] border-fm-canvas" style={{ background: c }} />)}
        </div>
      </div>
      {/* What Leaf does past the vote: a deal, a group gift, the split. */}
      <div className={`absolute right-3 top-[50px] flex w-[220px] flex-col gap-1 rounded-[20px] border border-dashed p-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.4)] ${s.bob}`} style={{ borderColor: GOLD, background: "#1e1a0e", ["--r" as string]: "5deg", animationDelay: "-1.5s" }}>
        <span className="font-fm-mono text-[10px] font-bold tracking-[0.12em]" style={{ color: GOLD }}>BIRTHDAY DEAL</span>
        <span className="font-fm-serif text-[24px] leading-[1.05]">15% off at Essex</span>
        <span className="text-[12px] text-fm-ink-2">Leaf asked. Essex said yes.</span>
      </div>
      <div className={`absolute right-0 top-[190px] flex w-[240px] items-center gap-3 rounded-[20px] border border-[#4a3f6b] bg-[#1d1a2b] p-3 shadow-[0_20px_50px_rgba(0,0,0,0.4)] ${s.bob}`} style={{ ["--r" as string]: "-3deg", animationDelay: "-2.6s" }}>
        <img src="/friend-mode/addons/gift-flowers.jpg" alt="" className="h-[72px] w-[72px] shrink-0 rounded-xl object-cover" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-fm-mono text-[10px] font-bold tracking-[0.12em]" style={{ color: "#b69cff" }}>GROUP GIFT</span>
          <span className="text-[14px] font-bold leading-tight">Flowers from all 8 of you</span>
          <span className="text-[12px] text-fm-ink-2">$10 each · at the table</span>
        </span>
      </div>
      <div className={`absolute right-[40px] top-[320px] max-w-[230px] rounded-[18px] rounded-bl-md bg-[#2a2f2c] px-4 py-3 text-[13px] leading-snug text-[#e4e7e5] shadow-[0_20px_50px_rgba(0,0,0,0.4)] ${s.bob}`} style={{ ["--r" as string]: "-3deg", animationDelay: "-3s" }}>
        Maya&apos;s birthday is coming up and Leaf is planning it. Pick where and when: leaf.link/…
      </div>
      <div className={`absolute left-0 top-[410px] flex w-[220px] flex-col gap-1.5 rounded-[20px] border border-fm-line bg-fm-surface p-3.5 shadow-[0_30px_70px_rgba(0,0,0,0.5)] ${s.bob}`} style={{ ["--r" as string]: "-5deg", animationDelay: "-0.8s" }}>
        <span className="font-fm-mono text-[10px] font-bold tracking-[0.12em]" style={{ color: "#ff7ab6" }}>THE SPLIT</span>
        <span className="text-[15px] font-bold">$51.50 each</span>
        <span className="text-[12px] font-bold text-fm-accent">7 of 8 paid you back</span>
      </div>
      <div className={`absolute right-[120px] top-[480px] rounded-2xl px-4 py-2.5 text-[13px] font-extrabold text-fm-canvas shadow-[0_20px_50px_rgba(0,0,0,0.4)] ${s.bob}`} style={{ background: GOLD, ["--r" as string]: "4deg", animationDelay: "-2.2s" }}>
        Sat · 7 can make it
      </div>
    </div>
    </div>
  );
}

/** Confetti drifting down the page. Decoration; gone with "reduce motion". */
function Confetti({ count }: { count: number }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={s.confetti}
          style={{ left: `${(i * 97) % 100}%`, background: CONFETTI[i % CONFETTI.length], animationDelay: `-${(i * 1.3) % 9}s`, animationDuration: `${8 + (i % 4)}s`, width: i % 2 ? 7 : 10 }}
        />
      ))}
    </div>
  );
}

/** Desktop's left half: the party page as it'll look, filling in as you go. */
function LivePreview({ first, forOther = false, bdayAt, areaLabel, size, picked, dates, guests, step }: {
  first: string; forOther?: boolean; bdayAt: Date | null; areaLabel: string; size: number;
  picked: PartyPlace[]; dates: { date: string; time: string }[]; guests: number; step: Step;
}) {
  return (
    <>
      <span className="font-fm-mono text-[11px] uppercase tracking-[0.12em]" style={{ color: GOLD }}>Live preview · {forOther ? (first ? `${possessive(first)} birthday page` : "their birthday page") : "your birthday page"}</span>
      <h2 className="m-0 font-fm-serif text-[84px] font-normal leading-[0.9] xl:text-[96px]">
        {first ? <>{possessive(first)}<br />Birthday</> : <span className="text-fm-line">{forOther ? "Their" : "Your"}<br />Birthday</span>}
      </h2>
      {bdayAt
        ? <CountdownPill target={bdayAt} big className="self-start" />
        : <span className="font-fm-mono text-[20px] text-fm-muted">–d –h –m to go</span>}
      <span className="text-[15px] text-fm-ink-2">
        {[bdayAt ? bdayAt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : null, areaLabel || null, step !== "about" && step !== "vibe" ? `about ${size} people` : null].filter(Boolean).join(" · ") || "Answer on the right and watch it come together."}
      </span>
      <div className="relative mt-2 h-[260px]">
        {picked.length === 0 && (
          <div className="absolute left-0 top-6 flex h-[200px] w-[220px] -rotate-2 items-center justify-center rounded-[20px] border-2 border-dashed border-fm-line-dim text-[13px] text-fm-muted">Your spots land here</div>
        )}
        {picked.map((p, i) => (
          <div key={p.placeId} className={`absolute w-[210px] overflow-hidden rounded-[20px] border-2 border-fm-accent bg-fm-surface shadow-[0_24px_60px_rgba(0,0,0,0.5)] ${s.land}`} style={{ left: i * 150, top: 10 + (i % 2) * 34, ["--r" as string]: `${i % 2 ? 4 : -5}deg` }}>
            <div className="h-[130px] bg-fm-card">{p.photo && <img src={p.photo} alt="" className="h-full w-full object-cover" />}</div>
            <div className="px-3 py-2.5"><span className="block truncate text-[14px] font-bold">{p.name}</span><span className="block truncate text-[11.5px] text-fm-muted">{[p.category, p.price].filter(Boolean).join(" · ")}</span></div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {dates.length ? dates.map((d) => (
          <span key={d.date} className={`rounded-xl bg-fm-surface px-3.5 py-2.5 text-[13px] font-semibold ${s.land}`}>{shortDay(d.date)} · {clock(d.time)}</span>
        )) : <span className="rounded-xl border border-dashed border-fm-line-dim px-3.5 py-2.5 text-[13px] text-fm-muted">Nights</span>}
        <span className={`rounded-xl px-3.5 py-2.5 text-[13px] ${guests ? "bg-fm-surface font-semibold" : "border border-dashed border-fm-line-dim text-fm-muted"}`}>
          <Users size={13} className="mr-1.5 inline" aria-hidden />{guests ? `${guests} invited` : "Guests"}
        </span>
      </div>
    </>
  );
}

/** Phones: a slim strip of the party so far, above each step. */
function sortedPlansFor(plans: WeekendPlan[]) {
  return [...plans].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

function PeekStrip({ first, daysAway, picked, dates }: { first: string; daysAway: number | null; picked: PartyPlace[]; dates: { date: string }[] }) {
  // The desktop live preview, folded into one card: name and countdown, then the spots' photos and the nights.
  return (
    <div className="flex flex-col gap-2.5 rounded-[20px] border border-[#1f2e28] bg-[#0c1411] px-3.5 py-3" aria-label="Your party so far">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-fm-serif text-[22px] leading-none">{possessive(first)} Birthday</span>
        {daysAway !== null && <span className="shrink-0 font-fm-mono text-[10px] uppercase tracking-[0.12em]" style={{ color: GOLD }}>{daysAway === 0 ? "Today" : `In ${daysAway} day${daysAway === 1 ? "" : "s"}`}</span>}
      </div>
      {(picked.length > 0 || dates.length > 0) && (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center pl-2">
            {picked.slice(0, 4).map((p, i) => (
              <span key={p.placeId} className="-ml-2 h-8 w-8 overflow-hidden rounded-full border-2 border-[#0c1411] bg-fm-card" style={{ transform: `rotate(${(i % 2 ? 1 : -1) * 4}deg)` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.photo ? <img src={p.photo} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center text-[11px] font-bold" style={{ background: CONFETTI[i % CONFETTI.length], color: "#0f1a16" }}>{p.name[0]}</span>}
              </span>
            ))}
            {picked.length > 0 && <span className="ml-2 text-[12px] font-semibold text-fm-ink-2">{picked.length} spot{picked.length > 1 ? "s" : ""}</span>}
          </div>
          <div className="flex gap-1">
            {dates.slice(0, 3).map((d) => {
              const x = new Date(`${d.date}T12:00:00`);
              return (
                <span key={d.date} className="flex w-8 flex-col items-center rounded-lg bg-fm-surface py-1">
                  <span className="font-fm-mono text-[8px] uppercase text-fm-muted">{x.toLocaleDateString("en-US", { weekday: "short" })}</span>
                  <span className="font-fm-serif text-[15px] leading-none">{x.getDate()}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Sent: first the made-it moment ("Happy Birthday, Shawn", candles, a wish),
 * then the party's four steps with the planner's one left to do (send the
 * link) open in the middle, and a confetti burst.
 */
function Sent({ first, forOther = false, bdayAt, created, copied, smsHref, inviteText, firstNight, decider, weekend, nights, spots, onShare, onSms, onHeld, onCrew, onOpen, onSeen, onRemind, onLeaf }: { first: string; forOther?: boolean; bdayAt: Date | null; created: PartyCreated; copied: boolean; smsHref: string; inviteText: string; firstNight: string; decider: "host" | "vote"; weekend: boolean; nights: string; spots: string; onShare: () => void; onSms: () => void; onHeld: () => void; onCrew: () => void; onOpen: () => void; onSeen: () => void; onRemind: () => void; onLeaf: (count: number) => void }) {
  // Far off (Dec 13, 2026): nobody sends a link for a birthday months away. Dec 20: the main button is
  // "Remind me" (the server's 3-weeks-out text, partyNobodyHold, is that reminder); Leaf can also hold numbers.
  const far = Boolean(firstNight) && daysUntil(new Date(`${firstNight}T00:00:00`)) > FAR_PARTY_DAYS;
  const remindOn = firstNight ? (() => { const d = new Date(`${firstNight}T12:00:00`); d.setDate(d.getDate() - 21); return d; })() : null;
  const remindLabel = remindOn ? remindOn.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
  // Only phones have Messages to open.
  const [phone, setPhone] = useState(false);
  useEffect(() => { queueMicrotask(() => setPhone(/iPhone|iPad|Android/i.test(navigator.userAgent))); }, []);
  const [intro, setIntro] = useState(true);
  const [byLeaf, setByLeaf] = useState(false);
  const [reminded, setReminded] = useState(false);
  // Once the steps are on screen (after the cake): "left during the cake" vs "saw the invite and left".
  const seen = useRef(false);
  const showing = !(intro && first);
  useEffect(() => { if (showing && !seen.current) { seen.current = true; onSeen(); } }, [showing, onSeen]);
  if (!showing) return <MadeIt first={first} onDone={() => setIntro(false)} />;
  const ghost = "flex h-11 w-full items-center justify-center gap-2 rounded-full border border-fm-line text-[14px] font-bold text-fm-ink transition hover:bg-fm-surface";
  const small = "inline-flex items-center gap-1.5 text-[13.5px] font-bold text-fm-ink-2 hover:text-fm-ink";
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const dot = (n: number | null, state: "done" | "busy" | "now" | "next") => (
    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold ${state === "done" ? "bg-fm-accent text-fm-canvas" : state === "busy" ? "border-2 border-fm-accent" : state === "now" ? "border-2" : "border-2 border-fm-line text-fm-muted"}`} style={state === "now" ? { borderColor: GOLD, color: GOLD } : undefined}>
      {state === "done" ? <Check size={15} strokeWidth={3} aria-hidden /> : state === "busy" ? <span className="h-2 w-2 animate-pulse rounded-full bg-fm-accent motion-reduce:animate-none" aria-hidden /> : n}
    </span>
  );
  // Leaf's ask to the spots is a step of its own when there are spots to ask.
  const asking = Boolean(spots) || weekend;
  let n = 1;
  const step = () => ++n;
  const textBtn = phone ? (
    <a href={smsHref} onClick={() => { trackMarketingEvent("birthday_invite_sms"); onSms(); }} className={far ? ghost : primary}>
      <MessageCircle size={16} aria-hidden /> {far ? "Text a friend now" : "Text a friend"}
    </a>
  ) : (
    <button type="button" onClick={onShare} className={far ? ghost : primary}>
      {copied ? <><Check size={16} aria-hidden /> Link copied</> : <><Copy size={16} aria-hidden /> Copy the invite link</>}
    </button>
  );
  return (
    <div className={`relative flex flex-1 flex-col gap-5 ${s.rise}`}>
      <Burst />
      <div className="flex flex-col gap-2.5">
        <h1 className="m-0 font-fm-serif text-[34px] font-normal leading-[1.02] lg:text-[48px]">{first ? `${possessive(first)} birthday is saved.` : "The birthday is saved."}</h1>
        {/* Phones: the countdown desktop shows in the live preview. */}
        {bdayAt && <CountdownPill target={bdayAt} className="self-start lg:hidden" />}
      </div>
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        <li className="flex gap-3">
          {dot(1, "done")}
          <div className="flex min-w-0 flex-col gap-0.5 pt-1">
            <span className="text-[15px] text-fm-muted line-through">{weekend ? "Pick the weekend's plans" : "Pick spots and nights"}</span>
            {(nights || spots) && <span className="text-[13px] leading-snug text-fm-ink-2">{[nights, spots].filter(Boolean).join(" · ")}</span>}
          </div>
        </li>
        {asking && (
          <li className="flex gap-3">
            {dot(step(), "busy")}
            <div className="flex flex-col gap-0.5 pt-1">
              <b className="text-[15px]">Leaf asks your spots for a group deal</b>
              <span className="text-[13px] leading-snug text-fm-muted">On it now. Nothing for you to do: a deal shows up on your page, and Leaf texts you.</span>
            </div>
          </li>
        )}
        <li className="flex gap-3">
          {dot(step(), "now")}
          <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-[20px] border bg-fm-surface p-4" style={{ borderColor: "#3a3115" }}>
            <span className="-mb-1 font-mono text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>Your turn</span>
            <b className="font-fm-serif text-[28px] font-normal leading-none">{far ? "Send it now, or closer to the day?" : "Who should see it first?"}</b>
            <span className="-mt-1 text-[14px] leading-snug text-fm-ink-2">
              {far
                ? "Most people send a birthday invite 3 to 4 weeks out. Leaf can remind you then."
                : created.invited > 0
                  ? `Leaf texted ${created.invited} already. Send it to anyone else: when someone taps a night, the vote opens.`
                  : "Start with one friend. When they tap a night, the vote opens."}
            </span>
            {far && remindOn && (reminded ? (
              <p className="m-0 flex items-start gap-2 text-[14px] leading-snug text-fm-ink">
                <Check size={16} className="mt-0.5 shrink-0 text-fm-accent" aria-hidden />
                <span>Leaf texts you on {remindOn.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })} with the invite ready to send.</span>
              </p>
            ) : (
              <button type="button" onClick={() => { setReminded(true); onRemind(); }} className={primary}>
                <Clock size={16} aria-hidden /> Remind me {remindLabel}
              </button>
            ))}
            {/* What the friend gets: the text Messages opens with. */}
            {!far && <p className="m-0 max-w-[92%] self-end rounded-[18px] rounded-br-[6px] bg-[#2b6cf0] px-3.5 py-2.5 text-[13px] leading-snug text-white [overflow-wrap:anywhere]">{inviteText}</p>}
            {textBtn}
            <div className="flex flex-wrap justify-center gap-x-5 gap-y-1">
              {phone && (
                <button type="button" onClick={onShare} className={small}>
                  {copied ? <><Check size={14} aria-hidden /> Link copied</> : <>{canShare ? <Share size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {canShare ? "Share" : "Copy link"}</>}
                </button>
              )}
            </div>
            {created.textYourself.length > 0 && (
              <p className="m-0 text-[13px] text-fm-muted">
                Leaf couldn&apos;t text {created.textYourself.map((p) => prettyPhone(p.replace(/\D/g, "").slice(-10))).join(", ")}. Send them the link yourself.
              </p>
            )}
            {forOther && <PlannerName honoree={first} />}
            <div className="flex flex-col gap-2.5 border-t border-fm-line pt-3">
              {byLeaf ? (
                far ? <HoldInvites crewId={created.crewId} firstNight={firstNight} onHeld={onHeld} />
                  : <InviteByLeaf crewId={created.crewId} onSent={onLeaf} />
              ) : (
                <span className="text-[13.5px] text-fm-ink-2">
                  Rather not ask yourself?{" "}
                  <button type="button" onClick={() => setByLeaf(true)} className="font-bold text-fm-accent underline underline-offset-2">Have Leaf text them</button>
                </span>
              )}
            </div>
          </div>
        </li>
        <li className="flex gap-3">
          {dot(step(), "next")}
          <div className="flex flex-col gap-0.5 pt-1">
            <b className="text-[15px]">{weekend ? "Friends pick their plans, in a few taps" : "Friends pick, in a few taps"}</b>
            <span className="text-[13px] leading-snug text-fm-muted">No app for them. Leaf keeps count and texts you as they answer.</span>
          </div>
        </li>
        <li className="flex gap-3">
          {dot(step(), "next")}
          <div className="flex flex-col gap-0.5 pt-1">
            <b className="text-[15px]">{weekend ? "The weekend comes together, Leaf books it" : decider === "vote" ? "The most votes wins, Leaf books it" : "You lock the night, Leaf books it"}</b>
            <span className="text-[13px] leading-snug text-fm-muted">{asking ? "With the deal if a spot said yes. " : ""}Leaf texts everyone the plan, then splits the bill after.</span>
          </div>
        </li>
      </ol>
      {/* Months to wait: get the same people together before then (a crew, from /friends). */}
      {far && !forOther && (
        <Link href="/friends?utm_source=leaf&utm_campaign=bday_far" onClick={onCrew} className="flex flex-col gap-1 rounded-[20px] border border-fm-line bg-fm-surface p-4 no-underline transition hover:border-fm-accent">
          <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-fm-accent">Before then</span>
          <b className="text-[15px] text-fm-ink">Get your people together this month too</b>
          <span className="text-[13.5px] leading-snug text-fm-muted">Start a crew and Leaf plans a night out for the group every month, free. <span className="font-bold text-fm-ink">Start a crew →</span></span>
        </Link>
      )}
      <p className="m-0 mt-auto text-center text-[13.5px] text-fm-muted">
        Not ready?{" "}
        <button type="button" onClick={onOpen} className="font-bold text-fm-accent underline underline-offset-2">
          {forOther ? `See ${possessive(first)} birthday page` : "See my birthday page"}
        </button>
      </p>
    </div>
  );
}

/**
 * Planning a friend's birthday, sign-in doesn't ask the planner's name. Here,
 * after the party is made, it's offered (optional) so guests and the party
 * page say "Shawn is planning it" rather than "a friend". Hidden when the
 * account already has a name.
 */
function PlannerName({ honoree }: { honoree: string }) {
  const named = () => String(Parse.User.current()?.get("full_name") || Parse.User.current()?.get("name") || "").trim();
  const [has, setHas] = useState<string | null>(null);
  useEffect(() => { queueMicrotask(() => setHas(named())); }, []);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  if (has === null || (has && !/^\+?\d[\d\s()-]*$/.test(has) && !saved)) return null;
  if (saved) return <p className="m-0 text-[13px] text-fm-muted"><Check size={13} className="mr-1 inline" aria-hidden />Friends will see {saved} is planning {possessive(honoree)} birthday.</p>;
  const save = async () => {
    const me = Parse.User.current();
    const v = name.trim();
    if (!me || !v) return;
    setBusy(true);
    me.set("full_name", v);
    me.set("name", v);
    await me.save().then(() => setSaved(v.split(/\s+/)[0])).catch(() => {});
    setBusy(false);
  };
  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <label htmlFor="planner-name" className="text-[13px] font-semibold text-fm-ink-2">Add your first name so friends know it&apos;s from you <span className="font-normal text-fm-muted">(optional)</span></label>
      <div className="flex gap-2">
        <input id="planner-name" className="h-11 min-w-0 flex-1 rounded-full border border-fm-line bg-fm-canvas px-4 text-[15px] text-fm-ink outline-none placeholder:text-fm-muted focus:border-fm-accent" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your first name" autoComplete="given-name" />
        <button type="submit" disabled={busy || !name.trim()} className="h-11 shrink-0 rounded-full border border-fm-line px-4 text-[14px] font-bold text-fm-ink transition hover:bg-fm-surface disabled:opacity-50">{busy ? "Saving…" : "Add"}</button>
      </div>
    </form>
  );
}

/**
 * The made-it moment, once, right after the party is saved: "Happy Birthday,"
 * then the name letter by letter, a cake whose candles light, "Make a wish",
 * the candles go out, and it opens onto the steps. About 2.8s; a tap skips
 * it, and "reduce motion" skips it entirely.
 */
function MadeIt({ first, onDone }: { first: string; onDone: () => void }) {
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => done.current(), reduce ? 0 : 2850);
    return () => clearTimeout(t);
  }, []);
  const letters = [...first];
  // Long names shrink so they stay on one line.
  const size = Math.min(84, Math.floor(560 / Math.max(5, letters.length)));
  return (
    <button type="button" onClick={onDone} aria-label={`Happy birthday, ${first}. Tap to continue.`} className={`fixed inset-0 z-50 flex flex-col items-center justify-center gap-7 bg-fm-canvas text-fm-ink ${s.madeOut}`}>
      <span className="flex flex-col items-center gap-1">
        <span className={`font-fm-serif text-[40px] leading-none ${s.madeRise}`}>Happy Birthday,</span>
        <span className="font-fm-serif leading-[0.95]" style={{ fontSize: size }}>
          {letters.map((ch, i) => (
            <span key={i} className={`inline-block ${s.madeLetter}`} style={{ color: CONFETTI[i % 5], animationDelay: `${0.35 + i * 0.08}s` }}>{ch === " " ? "\u00a0" : ch}</span>
          ))}
        </span>
      </span>
      <span className={`flex flex-col items-center ${s.madeCake}`} aria-hidden>
        <span className="flex h-[58px] items-end gap-3.5">
          {CONFETTI.slice(0, 5).map((c, i) => (
            <span key={c} className="relative h-[34px] w-2 rounded-[3px]" style={{ background: `repeating-linear-gradient(180deg,#f2f1ec 0 5px,${c} 5px 10px)` }}>
              <span className={s.madeFlame} style={{ animationDelay: `${1.25 + i * 0.12}s, ${1.5 + i * 0.12}s, 2.3s` }} />
              <span className={s.madeSmoke} />
            </span>
          ))}
        </span>
        <span className="relative h-[22px] w-[190px] rounded-t-[10px] bg-[#ff7ab6]" />
        <span className="h-[44px] w-[190px] bg-[#f2e6d3]" />
        <span className="h-3 w-[236px] rounded-md bg-[#3b5449]" />
      </span>
      <span className={`font-fm-mono text-[12px] tracking-[0.24em] ${s.madeWish}`} style={{ color: GOLD }}>MAKE A WISH</span>
    </button>
  );
}

/** One burst of confetti from the middle (canvas, no library). Skipped for "reduce motion". */
function Burst() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const bits = Array.from({ length: 90 }, (_, i) => ({
      a: Math.random() * Math.PI * 2, v: 4 + Math.random() * 7, c: CONFETTI[i % CONFETTI.length], w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, spin: Math.random() * 0.3 - 0.15,
    }));
    const cv = ref.current;
    if (!cv || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.offsetWidth; const h = cv.offsetHeight;
    cv.width = w * dpr; cv.height = h * dpr; ctx.scale(dpr, dpr);
    const parts = bits.map((b) => ({ ...b, x: w / 2, y: h * 0.42, vx: Math.cos(b.a) * b.v, vy: Math.sin(b.a) * b.v - 4, r: 0 }));
    let frame = 0; let raf = 0;
    const tick = () => {
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        p.vy += 0.18; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.spin;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.globalAlpha = Math.max(0, 1 - frame / 150);
        ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      }
      frame += 1;
      if (frame < 150) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />;
}

/** /birthday answers kept in this browser at sign-in, for "Pick up where you left off". */
type BirthdayDraft = {
  at: number; name: string; month: number; day: number; forOther: boolean; theirPhone: string; surprise: boolean;
  areaText: string; center: { lat: number; lng: number; label: string | null } | null; foundCenter: { lat: number; lng: number; label: string | null } | null;
  kinds: string[]; vibeText: string; size: number; places: PartyPlace[]; picked: PartyPlace[]; placesLater: boolean;
  dates: { date: string; time: string }[]; decider: "host" | "vote"; textMe: boolean;
};
const DRAFT_KEY = "leaf_birthday_draft_v1";
const DRAFT_DAYS = 3;
function readDraft(): BirthdayDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null") as BirthdayDraft | null;
    if (!d || Date.now() - d.at > DRAFT_DAYS * 86400000 || !d.month || !d.day || !d.dates?.length) return null;
    // A night that's already passed: start over rather than offer a stale page.
    const today = new Date().toISOString().slice(0, 10);
    if (d.dates.every((x) => x.date < today)) return null;
    return d;
  } catch { return null; }
}
function writeDraft(d: BirthdayDraft) { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* private mode */ } }
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch { /* private mode */ } }

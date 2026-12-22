"use client";

/**
 * The crew page — /crew/[token]
 *
 * Read on a phone, from a text. One job: let a member answer whatever the crew
 * needs from them right now (vote on dates, IN/OUT, mark it booked), and show
 * the nights coming up and the ones that happened. Members are names only;
 * no phone numbers reach this page.
 *
 * Desktop (lg+) splits into two columns: who the crew is and its settings on
 * the left, what needs you on the right.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CountdownPill from "@/components/crew/CountdownPill";
import { ArrowUp, ArrowUpRight, CalendarDays, Check, ChevronUp, Eye, MapPin, MessageCircle, Phone, Play, Plus, Search, Settings, SlidersHorizontal, Smartphone, Tag, Users, X } from "lucide-react";
import VenueSearch from "@/components/VenueSearch";
import StarterPlaces, { type StarterPlace } from "@/components/crew/StarterPlaces";
import Parse from "@/lib/parse-client";
import { track } from "@/lib/track";
import { useCrewAuth } from "@/components/crew/useCrewAuth";
import {
  Avatar, Button, Card, CrewShell, MoreFaces, CrewTopBar, DeadState, DisplayTitle, Eyebrow, Mono, SectionTitle, Spinner, useInApp, useCrewEmbedded,
} from "@/components/crew/CrewShell";
import { LeafPerks } from "@/components/crew/LeafPerks";
import ProposeNight from "@/components/crew/ProposeNight";
import StartCrewForm from "@/components/crew/StartCrewForm";
import BirthdayPlanSheet from "@/components/crew/BirthdayPlanSheet";
import DayCalendar, { addDays, todayYmd } from "@/components/crew/DayCalendar";
import { AddGame, MAX_GAMES } from "@/components/crew/ScheduleGames";
import CrewPulseCard from "@/components/crew/CrewPulseCard";
import { EMPTY_PULSE } from "@/lib/crew-pulse";
import CrewMoneyCard from "@/components/crew/CrewMoneyCard";
import GameTickets from "@/components/crew/GameTickets";
import CrewAddOnCard from "@/components/crew/CrewAddOnCard";
import CrewMomentsCard from "@/components/crew/CrewMomentsCard";
import FixedPlacePicker from "@/components/crew/FixedPlacePicker";
import ShareFromInstagramHint from "@/components/crew/ShareFromInstagramHint";
import WatchingStrip from "@/components/crew/WatchingStrip";
import SecondStop from "@/components/crew/SecondStop";
import PartyDealCard from "@/components/crew/PartyDealCard";
import { CrewVenueOffers } from "@/components/crew/CrewVenueOfferCard";
import { AddPhotos, CrewPhotosSection, PhotoStrip, useCrewNights } from "@/components/crew/CrewPhotos";
import { BookStrip, Carousel, LastNightAsk, LatestPhotos, MiniCard, PastNightsList, PulseMini, RoundMini, Sheet02, StartCrewRow, WeekMini, weekMissLine } from "@/components/crew/Crew02";
import WeekSheet from "@/components/crew/WeekSheet";
import { usePlaceDrag } from "@/components/crew/usePlaceDrag";
import { dealDates, dealForNight, dealTime, samePlace, daysLabel, readDealWhen } from "@/lib/dealWhen";

import PlacePhoto from "@/components/crew/PlacePhoto";
import PhoneVerificationModal from "@/components/PhoneVerificationModal";
import { FriendModeSwitch } from "@/components/crew/FriendModeGlyphs";
import {
  type EventMatch,
  type MeetupOffer,
  RHYTHM_LABELS, crewHref, dayLabel, optionLabel, crewIsEvening, areGames, cycleIsEvening, eveningAt, cycleStatusLine, dayParts, rhythmLabel, cadenceLabel, run, tellLeafReceipt, timeLabel, toDate,
  type BookSpot, type CrewPlaceDeal, type CarryPill, type CrewAuth, type CrewPage, type CycleView, type Member, type TellLeafResult, type TellLeafPlace,
  type CrewAddOn, type CrewSplit, type LastNight, type QuickQuestion, type CrewAnswer,
} from "@/lib/crew";

/** The Monday of a date's week, 'YYYY-MM-DD' (a week's notes are kept by it). */
function mondayYmd(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * The app's "Choose from contacts" link. It carries who's already in, invited
 * or said no (user ids), so the app opens its picker right away with them
 * marked instead of loading the crew first.
 */
function crewInviteHref(crewId: string, crewName: string, members: Member[], myMembershipId: string) {
  const ids = (status: Member["status"]) => members.filter((m) => m.status === status && m.userId).map((m) => m.userId).join(",");
  const meId = members.find((m) => m.membershipId === myMembershipId)?.userId || "";
  // Slower paces, "userId:days", so the picker can say "In crew · every 2 weeks".
  const pace = members.filter((m) => m.status === "in" && m.userId && m.paceDays).map((m) => `${m.userId}:${m.paceDays}`).join(",");
  // encodeURIComponent, not URLSearchParams: that writes a space as "+", which
  // the app's URL parsing keeps as a "+" ("Leaf + Ovo" came out "Leaf+++Ovo").
  const q = Object.entries({ in: ids("in"), invited: ids("invited"), declined: ids("declined"), me: meId, name: crewName, pace })
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return `leaf://crew-invite/${crewId}?${q}`;
}

export default function CrewClient({ token }: { token: string }) {
  const load = useCrewAuth(token);
  if (load.status === "loading") return <Spinner label="Loading your crew…" />;
  if (load.status === "expired") {
    return (
      <DeadState
        title="This link has expired."
        body="Links stop working when someone leaves a crew or asks Leaf to stop texting. If that's not you, text PLAN to the number Leaf wrote from and you'll get a fresh one."
      />
    );
  }
  if (load.status === "error") return <DeadState title="Couldn't load your crew." body={load.message} />;
  return <CrewPageView auth={load.auth} data={load.data} reload={load.reload} />;
}

/** "Thursday Dinner Club" → ["Thursday", "Dinner Club"]: the second half sets in italic. */
function splitName(name: string): [string, string | undefined] {
  const words = name.trim().split(/\s+/);
  if (words.length < 2) return [name, undefined];
  const cut = Math.floor(words.length / 2);
  return [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
}

function CrewPageView({ auth, data, reload }: { auth: CrewAuth; data: CrewPage; reload: () => Promise<void> }) {
  const embedded = useCrewEmbedded();
  const { crew, me, members, names, open, past } = data;
  // A birthday party (/birthday): its own page until it becomes a crew.
  const party = crew.party || null;
  // A party being planned is just the party: no book, no Discover. They come back once it's over (keepGoing).
  const partyPlanning = Boolean(party && !party.keepGoing);
  usePartyPath(Boolean(party));
  // A birthday weekend: its plans in order (each is a round).
  const weekend = party?.weekend || null;
  const rounds = weekend ? [...open].sort((a, b) => (a.weekendPlan?.index ?? 0) - (b.weekendPlan?.index ?? 0)) : open;
  // The book's rows (newer servers): Places in the carousel, Happenings and
  // Discover under it. Older ones send one list.
  const book = data.bookPlaces ?? data.book;
  const happenings = data.bookHappenings ?? [];
  // Daytime crews (coffee, brunch) aren't "nights": go by the latest round's
  // time, else when the crew usually meets (what members said, or its name).
  const ev = crewIsEvening(data);
  const night = ev ? "night" : "get-together";
  const nights = ev ? "nights" : "get-togethers";
  // Money: the latest night's bill, and each set night's cost. Kept here so a
  // claim or "I paid" updates the card at once (the server returns the new view).
  const [split, setSplit] = useState(data.split ?? null);
  const [costs, setCosts] = useState(data.costs ?? {});
  const [addOns, setAddOns] = useState(data.addOns ?? []);
  useEffect(() => { setSplit(data.split ?? null); setCosts(data.costs ?? {}); setAddOns(data.addOns ?? []); }, [data]);
  const setAddOn = (cycleId: string, next: CrewAddOn | null) =>
    setAddOns((list) => (next ? list.map((x) => (x.cycleId === cycleId ? next : x)) : list.filter((x) => x.cycleId !== cycleId)));
  const addOnFor = (cycleId: string) => addOns.find((x) => x.cycleId === cycleId) || null;
  const pastAddOns = addOns.filter((x) => !open.some((c) => c.cycleId === x.cycleId));
  // Make it a moment (a booked party night): one card per night.
  const [moments, setMoments] = useState(data.moments ?? []);
  useEffect(() => { setMoments(data.moments ?? []); }, [data]);
  const setMomentsFor = (cycleId: string, next: import("@/lib/crew").CrewMoments | null) =>
    setMoments((list) => (next ? list.map((x) => (x.cycleId === cycleId ? next : x)) : list.filter((x) => x.cycleId !== cycleId)));
  const momentsFor = (cycleId: string) => moments.find((x) => x.cycleId === cycleId) || null;
  const pastMoments = moments.filter((x) => !open.some((c) => c.cycleId === x.cycleId));
  // A birthday crew before the party: gifts and moments sit on the page, not only in the night's sheet.
  // A birthday weekend has several plans, each with the same preview until its night's picked: the preview shows once.
  const partyMoments = party ? moments.filter((x) => open.some((c) => c.cycleId === x.cycleId)).filter((x, i, list) => !x.teaser || list.findIndex((y) => y.teaser) === i) : [];
  // Back from Stripe: the webhook may land a moment after the page does.
  const [momentNote, setMomentNote] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("moment");
    if (!q) return;
    setMomentNote(q === "paid" ? "Paid. Leaf is setting it up with the place." : null);
    const url = new URL(window.location.href);
    url.searchParams.delete("moment");
    window.history.replaceState(null, "", url.toString());
    if (q === "paid") { const t = setTimeout(() => void reload(), 2500); return () => clearTimeout(t); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pills = data.prefPills || [];
  // What they told Leaf in their other crews: one tap each to say it here too.
  const carryPills = data.pillsFromOtherCrews || [];
  const [allPills, setAllPills] = useState(false);
  const [pace, setPace] = useState<string>(me.rhythmDays ? String(me.rhythmDays) : "");
  const [proposing, setProposing] = useState(false);
  // "Add a plan" from a week of the lineup: the form opens on that week's date.
  const [proposeDate, setProposeDate] = useState("");
  // From a standard deal's "Plan a night here": Add a plan opens with that book place picked.
  // Plan it on a deal: what Add a plan is filled in with.
  const [proposeDeal, setProposeDeal] = useState<{ place: string; name: string; text: string; when: string | null; days: number[] | null; dates: string[]; time: string | null; freeBy: Record<string, { free: number; known: number }> | null; checking: boolean } | null>(null);
  const [proposeVenue, setProposeVenue] = useState<{ name: string; address: string; placeId: string | null; locationId: string | null } | null>(null);
  // From Home's birthday card: ?propose=<date>&spot=<locationId> opens Add a plan
  // on the birthday with the crew's dinner spot picked. Once; the URL is cleaned.
  useEffect(() => {
    const url = new URL(window.location.href);
    const date = url.searchParams.get("propose");
    if (!date) return;
    const spotId = url.searchParams.get("spot");
    ["propose", "spot", "time"].forEach((k) => url.searchParams.delete(k));
    window.history.replaceState(null, "", url.toString());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || crew.enabled === false || me.status !== "in") return;
    const spot = spotId ? (book || []).find((b) => b.locationId === spotId && !b.needsPlace) : null;
    setProposeDate(date);
    setProposeVenue(spot ? { name: spot.name, address: spot.address || "", placeId: spot.placeId, locationId: spot.locationId } : null);
    setProposeDeal(null);
    setProposing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // "Plan Micah's birthday": Home's birthday card opens it (?birthday=<their id>),
  // and so does the card below. Once; the URL is cleaned.
  const [birthdayFor, setBirthdayFor] = useState<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("birthday");
    if (!id) return;
    url.searchParams.delete("birthday");
    window.history.replaceState(null, "", url.toString());
    if (/^[A-Za-z0-9]{6,20}$/.test(id) && me.status === "in") setBirthdayFor(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const inApp = useInApp();
  const [confirmLeave, setConfirmLeave] = useState(false);
  // Whoever started a crew deletes it rather than leaving it.
  const canDelete = me.isOwner && crew.origin === "friends";
  const [deleted, setDeleted] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // Turning a one-time crew back on asks how often first (AgainChooser).
  const [askAgain, setAskAgain] = useState(false);
  // What's next for this crew (anyone who's in): the Start a crew questions, then its name.
  const [whatsNext, setWhatsNext] = useState(false);
  // Someone else's What's next: Leave the crew asks once more.
  const [leavingForGood, setLeavingForGood] = useState(false);
  // "It's a go" on an event another crew already has a night for: this crew joined it.
  const [eventNote, setEventNote] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [noteSent, setNoteSent] = useState<string | null>(null);
  const [notePlace, setNotePlace] = useState<TellLeafPlace | null>(null);
  const [placeDone, setPlaceDone] = useState<string | null>(null);
  const [error, setError] = useState("");
  // "Text me about this crew's plans": never pre-ticked (10DLC).
  const [smsBox, setSmsBox] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Someone who joined by text or in the app never saw the tap-to-add step.
  // Offer it once here, dismissible, above the book it feeds.
  // "How often for you?" — asked once, right after joining.
  const [paceDone, setPaceDone] = useState(false);
  // The invite screen's "How often for you?": "" is the crew's own rhythm.
  const [joinPace, setJoinPace] = useState("");
  // Invite: the owner picks followers not yet invited; anyone in can share the link.
  const [inviteOpen, setInviteOpen] = useState(false);
  // Phones have no member list beside the page: the avatars open one.
  const [membersOpen, setMembersOpen] = useState(false);
  // 02's sheets: Tell Leaf (sliders), a round's full card, last night, a week
  // ahead, the full Pulse, past nights and every night's photos.
  const [tellOpen, setTellOpen] = useState(false);
  const [sheetCycle, setSheetCycle] = useState<string | null>(null);
  // "+ Add a game": the team's other dates (crewGameChoices), null while loading.
  type GameChoice = { key: string; date: string; time: string | null; label: string | null; title: string | null; venueName: string | null; priceFrom?: number | null };
  const [gamePicker, setGamePicker] = useState<{ games: GameChoice[] | null; query: string | null; adding: string | null; error: string | null } | null>(null);
  const openGamePicker = () => {
    setGamePicker({ games: null, query: null, adding: null, error: null });
    run<{ games: GameChoice[]; query?: string }>("crewGameChoices", auth)
      .then((r) => setGamePicker((g) => (g ? { ...g, games: r.games || [], query: r.query || null } : g)))
      .catch(() => setGamePicker((g) => (g ? { ...g, games: [], error: "Couldn't load the games. Try again." } : g)));
  };
  const addGame = (key: string) => {
    setGamePicker((g) => (g ? { ...g, adding: key, error: null } : g));
    run("addCrewGame", auth, { key })
      .then(async () => { await reload(); setGamePicker(null); })
      .catch((e: Error) => setGamePicker((g) => (g ? { ...g, adding: null, error: e.message || "Couldn't add it. Try again." } : g)));
  };
  const [lastOpen, setLastOpen] = useState(false);
  const [slotOpen, setSlotOpen] = useState<string | null>(null);
  // Update preferences on a week ahead: the week's date, while its box is open.
  const [pulseOpen, setPulseOpen] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  // Every night's photos: the latest 6 on the page, and each past night's count.
  const photoNights = useCrewNights(auth, data);
  // A link to a round (#plan-<id>, from a text or the lineup) opens its card.
  useEffect(() => {
    const id = window.location.hash.match(/^#plan-(.+)$/)?.[1];
    if (!id) return;
    if (data.lastNight?.cycleId === id) setLastOpen(true);
    else if (open.some((c) => c.cycleId === id)) setSheetCycle(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [invitable, setInvitable] = useState<{ userId: string; name: string; pending?: boolean }[] | null>(null);
  const [invitePicked, setInvitePicked] = useState<Set<string>>(new Set());
  const [inviteNote, setInviteNote] = useState("");
  const [linkDone, setLinkDone] = useState("");
  // Only a crew built on a real calendar has followers to pick from. A crew
  // from Start a crew has a calendar behind it that nobody ever sees, so the
  // sheet never mentions one.
  const hasFollowers = me.isOwner && crew.origin !== "friends";
  // Venue rotation off: the crew always meets at its own place, so there's
  // no book, no seeding and no booking.
  const fixedPlace = crew.placeMode === "fixed" ? crew.fixedPlace || null : null;
  // The organizer can drag a place from the book onto an open week (Up next).
  const canDragPlaces = Boolean(me.isOwner && !party && !fixedPlace);
  const [placeOn, setPlaceOn] = useState(crew.placeMode === "fixed");
  const openInvite = () => {
    setInviteOpen(true);
    setInviteNote("");
    setLinkDone("");
    if (hasFollowers) {
      run<{ people: { userId: string; name: string; canInvite: boolean; pending?: boolean }[] }>("previewCrewInvites", auth)
        .then((r) => {
          const list = r.people.filter((p) => p.canInvite);
          setInvitable(list);
          setInvitePicked(new Set(list.map((p) => p.userId)));
        })
        .catch(() => setInvitable([]));
    }
  };
  // Sent by the person themself, so it's in their voice ("My birthday…" for the birthday person).
  const myId = members.find((m) => m.membershipId === me.membershipId)?.userId || "";
  const whose = party && party.birthdayOfId && party.birthdayOfId === myId ? "My birthday" : crew.name;
  // A party whose night is set: the invite is to that night (the link opens it, and
  // I'm in there marks them going), so it says when and where.
  const setNight = party && !weekend ? open.find((c) => (c.state === "locked" || c.state === "booked") && c.chosenOption) || null : null;
  const setDay = setNight?.chosenOption ? new Date(`${setNight.chosenOption.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "";
  const setAt = [setDay, setNight?.chosenOption?.time ? timeLabel(setNight.chosenOption.time) : null].filter(Boolean).join(", ");
  const setPlace = setNight?.venue?.name || "";
  const inviteText = setNight
    ? `${whose} is ${setAt}${setPlace ? ` at ${setPlace}` : ""}. Tap to say you're in: ${me.inviteLink}`
    : weekend
    ? `${whose} weekend is coming up and Leaf is helping plan it. Help me pick which plans you're in for: ${me.inviteLink}`
    : party
    ? `${whose} is coming up and Leaf is helping plan it. Help me pick where and when: ${me.inviteLink}`
    : `Join our crew on Leaf so we can ${ev ? "plan nights out together" : "get together"}: ${me.inviteLink}`;
  const [onPhone, setOnPhone] = useState(false);
  useEffect(() => { queueMicrotask(() => setOnPhone(/iPhone|iPad|Android/i.test(navigator.userAgent))); }, []);
  const copyInviteLink = async () => {
    if (!me.inviteLink) return;
    try { await navigator.clipboard.writeText(me.inviteLink); setLinkDone("Link copied"); setTimeout(() => setLinkDone(""), 2000); } catch { /* ignore */ }
  };
  const shareInviteLink = async () => {
    if (!me.inviteLink) return;
    // The link's preview already shows the crew (name, who invited you, how
    // often), so the message stays short: no name, no title field.
    const text = inviteText;
    try {
      if (navigator.share) { await navigator.share({ text }); setLinkDone("Shared"); return; }
    } catch { return; }
    try { await navigator.clipboard.writeText(me.inviteLink); setLinkDone("Link copied"); } catch { /* ignore */ }
  };
  // Calendar sync needs a Leaf sign-in (a crew link alone isn't an account session).
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => { setSignedIn(Boolean(Parse.User.current())); }, []);

  // Calendar connect needs a real session, not just this crew link: a
  // forwarded link must not be able to attach someone else's Google
  // calendar to this account. Signed in as this member → straight to
  // Google; otherwise a phone code first, and only this member's account.
  const [verifyForCalendar, setVerifyForCalendar] = useState(false);
  // Google or Outlook: Leaf reads either to find when you're free.
  const [calProvider, setCalProvider] = useState<"google" | "outlook">("google");
  const goConnectCalendar = async (provider: "google" | "outlook" = "google") => {
    const fn = provider === "outlook" ? "createOutlookCalendarConnectUrl" : "createGoogleCalendarConnectUrl";
    const r = (await Parse.Cloud.run(fn, { returnTo: window.location.href })) as { url: string };
    window.location.href = r.url;
  };
  const connectCalendar = (provider: "google" | "outlook" = "google") => {
    setCalProvider(provider);
    const current = Parse.User.current();
    if (current && (!me.userId || current.id === me.userId)) {
      void act("gcal", () => goConnectCalendar(provider));
    } else {
      setVerifyForCalendar(true);
    }
  };
  const [smsPhone, setSmsPhone] = useState("");
  const phoneOk = !smsBox || Boolean(me.phoneLast4) || smsPhone.replace(/\D/g, "").length >= 10;

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    try {
      await fn();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  };

  // The organizer drags a place from the book onto an open week: that week's place.
  const placeDrag = usePlaceDrag((date, place) => {
    void act(`lineup-${date}`, () => run("editCrewLineup", auth, { calendarId: data.crew.id, date, action: "place", spotId: place.spotId }));
  });

  // The place a Tell Leaf note named: change this round's place, suggest
  // it, or add it to the book (TellLeafPlaceCard).
  const goNotePlace = () => {
    const p = notePlace;
    if (!p) return;
    const where = p.spotId ? { spotId: p.spotId } : p.locationId ? { locationId: p.locationId } : { venue: p.venue };
    if (p.action === "change") {
      void act("notePlace", async () => { await run("changeCrewPlace", auth, { cycleId: p.cycleId, ...where }); setPlaceDone(`${p.name} is the place now. Everyone going hears about it.`); });
    } else if (p.action === "suggest") {
      void act("notePlace", async () => { await run("suggestCrewPlaceSwap", auth, { cycleId: p.cycleId, ...where }); setPlaceDone("Suggested in the plan chat. The host can swap it in."); });
    } else if (p.action === "book") {
      void act("notePlace", async () => { await run("addToCrewBook", auth, p.venue ? { placeId: p.venue.placeId, venue: p.venue } : { locationId: p.locationId }); setPlaceDone(`${p.name} is in the book. Leaf plans nights from it first.`); });
    }
  };

  // Tell Leaf at onboarding (once): what was picked and typed goes through
  // the same pills and Tell Leaf as the box further down.
  const [askDone, setAskDone] = useState(false);
  const [askReceipt, setAskReceipt] = useState<string | null>(null);
  const finishAsk = (picked: { pillIds: string[]; carried: CarryPill[]; text: string } | null) => act("tellAsk", async () => {
    if (picked) {
      for (const pillId of picked.pillIds) await run("toggleCrewPrefPill", auth, { pillId, on: true });
      for (const p of picked.carried) await run("toggleCrewPrefPill", auth, { pillId: p.id, label: p.label, fromOtherCrew: true });
      if (picked.text) {
        const r = await run<TellLeafResult>("crewTellLeaf", auth, { text: picked.text });
        setAskReceipt(tellLeafReceipt(r));
        setNotePlace(r.place && (r.place.action || r.place.alreadyThere) ? r.place : null);
        setPlaceDone(null);
      } else if (picked.pillIds.length || picked.carried.length) {
        setAskReceipt("Got it. Thanks.");
      }
    }
    await run("crewTellLeafAskDone", auth);
    setAskDone(true);
  });

  // "Connect your calendar": for members who haven't, when no vote is open
  // (the vote has its own prompt). Not now hides it for this crew on this device.
  const calKey = `crew-cal-nudge:${crew.id}`;
  // First the full card (what it does); closed once, a slim row; closed again, gone.
  const [calStage, setCalStage] = useState<"big" | "slim" | "hidden">("hidden");
  useEffect(() => {
    const t = setTimeout(() => {
      try { const v = window.localStorage.getItem(calKey); setCalStage(v === "1" ? "hidden" : v === "slim" ? "slim" : "big"); } catch { setCalStage("big"); }
    }, 0);
    return () => clearTimeout(t);
  }, [calKey]);
  const hideCal = () => {
    const next = calStage === "big" ? "slim" : "hidden";
    setCalStage(next);
    try { window.localStorage.setItem(calKey, next === "slim" ? "slim" : "1"); } catch { /* private mode */ }
  };
  const showCalNudge = !party && me.status === "in" && !me.calendarSynced && calStage !== "hidden" && !open.some((c) => c.state === "polling");

  const joined = members.filter((m) => m.status === "in");
  // A party nobody else has joined yet: the host's page asks for the invite
  // first (Dec 17, 2026: 12 of 16 hosts opened this page instead of sending it).
  const inviteFirst = Boolean(party && me.isOwner && !party.keepGoing && me.status === "in" && me.inviteLink && joined.length <= 1);
  // The host's invite taps here, as birthday_funnel rows (scripts/birthday-invite-funnel.js).
  const logInvite = (how: "text" | "share" | "copy") => {
    if (party && me.isOwner) track("birthday_funnel", { step: `party_page_${how}`, crewId: crew.id, first: inviteFirst ? 1 : 0 });
  };
  const invited = members.filter((m) => m.status === "invited");
  // Nothing new starts while Friend Mode is off (the toggle, or Do it again).
  // Otherwise a member can always add a plan: one for a later week sits
  // beside whatever's being planned now, and the server says when a week's taken.
  const canStart = crew.enabled !== false && me.status === "in";
  // A standard deal's Plan it: Add a plan with the place picked (when it's in the
  // book list), the next days the deal runs and a time inside its hours, read
  // from its words. Make a plan here: just the place.
  const planHere = (place: string, deal?: CrewPlaceDeal) => {
    const key = place.trim().toLowerCase();
    const spot = (book || []).find((b) => b.locationId && !b.needsPlace && b.name.trim().toLowerCase() === key);
    setProposeDate("");
    setProposeVenue(spot ? { name: spot.name, address: spot.address || "", placeId: spot.placeId, locationId: spot.locationId } : null);
    if (!deal) { setProposeDeal(null); setProposing(true); return; }
    const when = readDealWhen(deal.text, deal.detail);
    const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString("en-CA");
    const days = daysLabel(when.days);
    const hours = when.start ? `${timeLabel(when.start)}${when.end ? `–${timeLabel(when.end)}` : " on"}` : null;
    const time = dealTime(when);
    // Its name, ready to change: "Happy hour: $5 Frizzante at Roey's".
    const happy = /happy ?hour/i.test(`${deal.text} ${deal.detail || ""}`) && !/happy ?hour/i.test(deal.text);
    const what = `${happy ? "Happy hour: " : ""}${deal.text}${deal.text.toLowerCase().includes(place.toLowerCase()) ? "" : ` at ${place}`}`;
    const base = {
      place,
      name: (what.charAt(0).toUpperCase() + what.slice(1)).slice(0, 80),
      text: deal.text,
      when: [days, hours].filter(Boolean).join(", ") || deal.detail || null,
      days: when.days,
      dates: dealDates(when, tomorrow, when.days ? 3 : 1),
      time,
      freeBy: null as Record<string, { free: number; known: number }> | null,
      checking: true,
    };
    // The days the crew looks free while it runs (the server weighs everyone's
    // usual days, notes and calendars); the next days it runs if that fails.
    // The sheet opens now on the next days it runs; the answer fills in after,
    // unless the sheet has moved on to something else by then.
    setProposeDeal(base);
    setProposing(true);
    void run<{ dates: { date: string; free: number; known: number }[]; picks: string[] }>("crewDealDates", auth, { days: when.days, time })
      .then((r) => ({ ...base, checking: false, dates: r.picks.length ? r.picks : base.dates, freeBy: Object.fromEntries(r.dates.map((x) => [x.date, { free: x.free, known: x.known }])) }))
      .catch(() => ({ ...base, checking: false }))
      .then((filled) => setProposeDeal((cur) => (cur === base ? filled : cur)));
  };
  const [first, second] = splitName(crew.name);
  const summary = [`${joined.length} in`, invited.length ? `${invited.length} invited` : null, cadenceLabel(crew).toLowerCase(), crew.hostRotation && !crew.oneTime ? "taking turns booking" : null, crew.status === "paused" ? "paused" : null]
    .filter(Boolean)
    .join(" · ");
  // Beside the faces: who's in (how often sits above it).
  const whoLine = [`${joined.length} in`, invited.length ? `${invited.length} invited` : null, crew.hostRotation && !crew.oneTime ? "taking turns booking" : null, crew.status === "paused" ? "paused" : null]
    .filter(Boolean)
    .join(" · ");

  // Invited (or said no): answer first. Nothing about the crew's nights,
  // book or members shows until they've joined.
  if (me.status === "invited" || me.status === "declined") {
    const declined = me.status === "declined";
    const inviter = (crew.ownerId && names[crew.ownerId]) || members.find((m) => m.userId === crew.ownerId)?.name || "A friend";
    const others = joined.filter((m) => m.userId !== me.userId);
    const faces = others.slice(0, 5);
    // Picking a pace is part of joining (a crew on a rhythm only): the crew's
    // own, or up to three slower ones. Leaf only asks them on that pace.
    const askPace = !declined && !crew.oneTime && !crew.triggerOnly;
    const slower = Object.entries(RHYTHM_LABELS).filter(([d]) => Number(d) > crew.rhythmDays).slice(0, 3);
    return (
      <CrewShell>
        <div className="flex min-h-[70vh] flex-col justify-center py-6">
          <Eyebrow>{declined ? "You said no thanks" : `${inviter.split(" ")[0]} invited you`}</Eyebrow>
          <div className="mt-4">
            <DisplayTitle italic={second}>{first}</DisplayTitle>
          </div>
          <p className="mt-4 text-[15px] leading-relaxed text-fm-ink-2">
            {crew.oneTime
              ? `One ${ev ? "night out" : "get-together"} with this crew. Leaf finds a date that works for everyone and plans it.`
              : `${ev ? "Nights out" : "Get-togethers"} with this crew, ${rhythmLabel(crew.rhythmDays).toLowerCase()}. Leaf finds a date that works for everyone and plans it.`}
            {crew.hostRotation && !crew.oneTime && " This crew takes turns booking: Leaf gives you a heads-up before yours, and you can pass."}
          </p>
          {faces.length > 0 && (
            <div className="mt-5 flex items-center gap-3">
              <div className="flex -space-x-2">
                {faces.map((m) => <Avatar key={m.membershipId} name={m.name} src={m.avatar} ring="ring-2 ring-fm-canvas" />)}
                <MoreFaces count={others.length - faces.length} ring="ring-2 ring-fm-canvas" />
              </div>
              <span className="text-sm text-fm-muted">{joined.length} in so far</span>
            </div>
          )}

          <div className="mt-7 rounded-3xl border border-fm-line bg-fm-surface p-5">
            {declined ? (
              <p className="m-0 text-[15px] text-fm-ink-2">Changed your mind? You can still join.</p>
            ) : (
              <p className="m-0 text-[15px] text-fm-ink-2">Join to see what the crew is planning. Nobody sees your number.</p>
            )}
            {/* A number is asked for only when there's none on file. Texts can
                be turned off later (STOP, or the crew page's settings). */}
            {!me.phoneLast4 && (
              <label className="mt-3 block">
                <span className="block text-xs text-fm-muted">Mobile number, for texts</span>
                <input
                  value={smsPhone}
                  onChange={(e) => setSmsPhone(e.target.value)}
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="(555) 555-5555"
                  className="mt-1 h-11 w-full rounded-xl border px-3 text-[14px]"
                />
              </label>
            )}
            {askPace && (
              <fieldset className="mt-4 border-0 p-0">
                <legend className="text-[15px] font-semibold text-fm-ink">How often for you?</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {[["", `${rhythmLabel(crew.rhythmDays)}, with the crew`] as const, ...slower].map(([d, l]) => (
                    <button
                      key={d || "crew"}
                      type="button"
                      aria-pressed={joinPace === d}
                      onClick={() => setJoinPace(d)}
                      className={`min-h-11 rounded-full px-4 text-sm font-semibold ${joinPace === d ? "bg-fm-ink text-fm-canvas" : "border border-fm-line text-fm-ink"}`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <p className="mb-0 mt-2 text-xs text-fm-muted">Leaf only asks you on your pace. Change it any time in settings.</p>
              </fieldset>
            )}
            <div className={`mt-4 grid gap-2 ${declined ? "grid-cols-1" : "grid-cols-2"}`}>
              <Button
                onClick={() => act("join", async () => {
                  await run("respondToCrewInvite", auth, { accept: true, sms: true, phone: me.phoneLast4 ? null : smsPhone || null });
                  if (askPace) await run("setCrewPace", auth, { weeks: joinPace ? Number(joinPace) / 7 : null }).catch(() => {});
                })}
                disabled={busy !== null || (!me.phoneLast4 && smsPhone.replace(/\D/g, "").length < 10)}
              >
                {busy === "join" ? "Joining…" : "Join"}
              </Button>
              {!declined && (
                <Button kind="ghost" onClick={() => act("decline", () => run("respondToCrewInvite", auth, { accept: false }))} disabled={busy !== null}>
                  No thanks
                </Button>
              )}
            </div>
            {/* Joining turns on texts about this crew; the disclosure sits right
                under the button so the tap is the consent. */}
            <p className="mb-0 mt-3 text-[11px] leading-snug text-fm-muted">
              By joining, you agree to get texts about this crew&rsquo;s plans (date polls and the night&rsquo;s details){me.phoneLast4 ? ` at the number ending in ${me.phoneLast4}` : ""}. Up to 5 msgs/wk. Msg &amp; data rates may apply. Reply HELP for help, STOP to opt out.
            </p>
            {error && <p className="mb-0 mt-3 text-sm text-fm-danger">{error}</p>}
          </div>
          <p className="mt-4 text-xs text-fm-muted">No thanks just means Leaf won&rsquo;t ask you about this crew.</p>
        </div>
      </CrewShell>
    );
  }

  if (deleted) {
    return (
      <CrewShell>
        <div className="flex min-h-[60vh] flex-col justify-center gap-3 py-6">
          <Eyebrow>Deleted</Eyebrow>
          <DisplayTitle>{crew.name}</DisplayTitle>
          <p className="m-0 text-[15px] text-fm-ink-2">The crew, its book and anything being planned are gone. Nights already set stay on everyone&rsquo;s plans.</p>
        </div>
      </CrewShell>
    );
  }

  // The faces open who's in; the dashed + right after them invites. Beside
  // them: how often (the party's day for a party), then who's in.
  const facesRow = (
    <div className="flex min-w-0 items-center gap-3">
      <span className="flex shrink-0 items-center">
        <button type="button" onClick={() => setMembersOpen(true)} aria-label={`See who's in ${crew.name}`} className="flex">
          {[...joined, ...invited].slice(0, 5).map((m, i) => (
            <span key={m.membershipId} className={i ? "-ml-2.5" : ""}>
              <Avatar name={m.name} src={m.avatar} invited={m.status === "invited"} ring="ring-2 ring-fm-canvas" />
            </span>
          ))}
          {joined.length + invited.length > 5 && (
            <span className="-ml-2.5"><MoreFaces count={joined.length + invited.length - 5} ring="ring-2 ring-fm-canvas" /></span>
          )}
        </button>
        {me.inviteLink && (
          <button
            type="button"
            onClick={openInvite}
            aria-label="Invite people"
            title="Invite"
            className="-ml-2 flex h-8 w-8 items-center justify-center rounded-full border-[1.5px] border-dashed border-fm-accent bg-fm-canvas text-fm-accent"
          >
            <Plus size={15} strokeWidth={2.6} aria-hidden />
          </button>
        )}
      </span>
      <button type="button" onClick={() => setMembersOpen(true)} className="flex min-w-0 flex-col text-left">
        <span className="truncate text-[13px] font-bold text-fm-accent">{party ? (weekend ? "Birthday weekend" : "Birthday") : cadenceLabel(crew)}</span>
        <span className="truncate text-[13px] text-fm-muted">{whoLine}</span>
      </button>
    </div>
  );

  const nights02 = photoNights;
  const pulse = data.pulse && data.pulse.score == null ? { ...data.pulse, bandLabel: "Warming up" } : (data.pulse || EMPTY_PULSE);
  const pulseMini = !party ? <PulseMini pulse={pulse} onOpen={() => setPulseOpen(true)} /> : null;
  const pastList = past.length > 0 ? <PastNightsList past={past} nights={nights02} ev={ev} limit={3} onSeeAll={() => setPastOpen(true)} openId={data.lastNight?.cycleId} onOpenRow={() => setLastOpen(true)} /> : null;
  const sheetRound = sheetCycle ? rounds.find((c) => c.cycleId === sheetCycle) || null : null;

  // Up next, in time order: last time, the rounds in the works, the weeks ahead. Add a plan is by the title.
  const weeksAhead = crew.lineup && me.status === "in" && !party
    ? crew.lineup.filter((s) => !(s.cycle && rounds.some((r) => r.cycleId === s.cycle!.cycleId)))
    : [];
  // A one-time crew after its night: anyone who's in picks what's next (a
  // new direction, maybe a new name); the organizer can also run the same again.
  const lastOneTimeCard = crew.lastOneTime && !party ? (
    <section key="again" className="flex w-full flex-col gap-3 rounded-[24px] border border-fm-line bg-fm-card p-5">
      <Eyebrow>{crew.lastOneTime.happened ? `That was the ${ev ? "night" : "day"}` : "It didn't come together"}</Eyebrow>
      <h2 className="m-0 font-fm-serif text-[28px] font-normal leading-[1.05]">What&rsquo;s next?</h2>
      <p className="m-0 text-[15px] leading-relaxed text-fm-ink-2">
        Same people, something new.
      </p>
      {me.status === "in" ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <button
            type="button"
            onClick={() => setWhatsNext(true)}
            className="flex h-12 items-center justify-center rounded-full bg-fm-accent px-6 text-[15px] font-bold text-fm-canvas transition hover:brightness-105"
          >
            Plan what&rsquo;s next
          </button>
          {me.isOwner && (
            <button type="button" onClick={() => setAskAgain(true)} className="min-h-11 text-left text-sm font-semibold text-fm-ink-2 underline underline-offset-4 hover:text-fm-ink">
              Same again
            </button>
          )}
        </div>
      ) : (
        <p className="m-0 text-sm text-fm-muted">Join the crew to pick what&rsquo;s next.</p>
      )}
    </section>
  ) : null;
  // Someone else picked what's next: everyone else who's in stays in, or leaves.
  const direction = crew.newDirection && me.status === "in" ? crew.newDirection : null;
  const directionCard = direction ? (
    <section key="direction" className="flex w-full flex-col gap-3 rounded-[24px] border border-fm-accent bg-fm-card p-5">
      <Eyebrow>{`What\u2019s next${direction.by ? ` \u00b7 from ${direction.by}` : ""}`}</Eyebrow>
      <h2 className="m-0 font-fm-serif text-[28px] font-normal leading-[1.05]">{direction.label.charAt(0).toUpperCase() + direction.label.slice(1)}</h2>
      <p className="m-0 text-[15px] leading-relaxed text-fm-ink-2">
        {[direction.organizing ? `${direction.by || "They"} organizes it now` : null, direction.renamedFrom ? `Was ${direction.renamedFrom}` : null].filter(Boolean).join(" \u00b7 ") || "You\u2019re still in."}
      </p>
      {leavingForGood ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => act("leave", async () => { await run("leaveCrew", auth); window.location.reload(); })}
            className="h-11 rounded-full bg-fm-danger px-4 text-sm font-semibold text-fm-canvas disabled:opacity-60"
          >
            {busy === "leave" ? "Leaving\u2026" : `Yes, leave ${crew.name}`}
          </button>
          <button type="button" onClick={() => setLeavingForGood(false)} className="h-11 rounded-full px-3 text-sm font-medium text-fm-ink-2 hover:bg-fm-surface">Stay</button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => act("direction", () => run("seenCrewDirection", auth))}
            className="flex h-12 items-center justify-center rounded-full bg-fm-accent px-6 text-[15px] font-bold text-fm-canvas transition hover:brightness-105 disabled:opacity-60"
          >
            {busy === "direction" ? "Saving\u2026" : "Stay in"}
          </button>
          {/* Whoever picked it is the organizer, so everyone who sees this can leave (the old organizer too). */}
          {!me.isOwner && (
            <button type="button" onClick={() => setLeavingForGood(true)} className="min-h-11 text-sm font-semibold text-fm-ink-2 underline underline-offset-4 hover:text-fm-ink">
              Leave the crew
            </button>
          )}
        </div>
      )}
    </section>
  ) : null;
  const nothingPlanned = open.length === 0 && !crew.lastOneTime && weeksAhead.length === 0 ? (
    <Card key="nothing" className="w-full">
      <Eyebrow>Nothing being planned</Eyebrow>
      <p className="mt-3 text-[15px] leading-relaxed text-fm-ink-2">
        {crew.enabled === false ? "Friend Mode is off, so Leaf isn't planning anything for this crew."
          : crew.picksGames
            ? "No game on the vote right now. Add one and Leaf asks the crew."
          : crew.triggerOnly
            ? `Leaf plans a ${night} when one of this crew's triggers comes true.${crew.birthdays ? " Birthdays count too." : ""}`
          : crew.oneTime ? `Leaf starts planning the ${night} as soon as enough people are in.`
          : `Leaf starts the next ${night} on its own (${rhythmLabel(crew.rhythmDays).toLowerCase()}).${crew.nextTheme ? ` Next theme: ${crew.nextTheme.label}.` : ""}`}
      </p>
      {crew.picksGames && crew.enabled !== false && me.status === "in" && (
        <div className="mt-3"><Button small onClick={openGamePicker}>Add a game</Button></div>
      )}
      {me.isOwner && crew.enabled !== false && !crew.oneTime && !crew.triggerOnly && crew.nextRoundAt && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="text-sm text-fm-muted">
            Next round starts around {new Date(crew.nextRoundAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}.
          </span>
          <Button small kind="ghost" disabled={busy !== null} onClick={() => act("skip", () => run("skipCrewRound", auth, { calendarId: crew.id }))}>
            {busy === "skip" ? "Skipping…" : "Skip the next one"}
          </Button>
        </div>
      )}
    </Card>
  ) : null;
  // Rounds and weeks share one timeline: a round by its night (the chosen date,
  // else its earliest option; one with no dates yet comes first), a week by its date.
  // A weekend's plans keep their own order.
  const roundDay = (c: CycleView) => c.chosenOption?.date || c.options.map((o) => o.date).sort()[0] || "";
  const timeline: ({ day: string; round: CycleView } | { day: string; week: (typeof weeksAhead)[number] })[] = [
    ...rounds.map((c) => ({ day: roundDay(c), round: c })),
    ...weeksAhead.map((w) => ({ day: w.date, week: w })),
  ];
  if (!weekend) timeline.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
  // A set night's deal: an offer the crew booked for that night, a standard
  // offer (nothing to do, just go) or one of the place's own deals that runs
  // then; or one it misses ("Ends at 6pm…"). On its card and in See the night.
  const nightDealFor = (c: CycleView) => {
    if (c.state !== "locked" && c.state !== "booked") return null;
    const date = c.chosenOption?.date;
    const time = c.chosenOption?.time;
    const offers = crew.venueOffers?.length ? crew.venueOffers : crew.venueOffer ? [crew.venueOffer] : [];
    const booked = offers.find((o) => o.handoff?.bookedAt && o.request?.when === date && samePlace(o.place, c.venue?.name));
    if (booked) return { text: booked.offer, detail: booked.terms, source: null, missed: null, how: "Booked with the place for this night. Mention the booking when you get there." };
    const standard = dealForNight(
      offers.filter((o) => o.claim === "none").map((o) => ({ place: o.place, text: o.offer, detail: o.terms, expiresAt: o.validUntil, source: null as string | null })),
      c.venue?.name, date, time,
    );
    if (standard && !standard.missed) return { text: standard.deal.text, detail: standard.deal.detail, source: null, missed: null, how: "Nothing to do. Just go." };
    const own = dealForNight(crew.placeDeals || [], c.venue?.name, date, time);
    const hit = own && !own.missed ? own : standard || own;
    if (!hit) return null;
    const isOwn = hit === own;
    return { text: hit.deal.text, detail: hit.deal.detail, source: hit.deal.source, missed: hit.missed, how: isOwn ? "Their regular deal. Nothing to book, just go." : "Nothing to do. Just go." };
  };
  // A member's birthday coming up that the crew isn't planning yet.
  const bdaySoon = !party && me.status === "in" ? (crew.birthdaysSoon || [])[0] : undefined;
  // The carousel's own card: their photo on top, the day, Plan it.
  const bdayPhoto = bdaySoon ? members.find((m) => m.userId === bdaySoon.userId)?.avatar || null : null;
  const birthdayCard = bdaySoon ? (
    <MiniCard
      key={`bday-${bdaySoon.userId}`}
      eyebrow={`Birthday \u00b7 ${dayLabel(bdaySoon.date)}`}
      badge={<span aria-hidden className="text-[18px] leading-none">{"\ud83c\udf82"}</span>}
      // eslint-disable-next-line @next/next/no-img-element
      photo={bdayPhoto ? <span className="relative flex h-full w-full items-center justify-center overflow-hidden"><img src={bdayPhoto} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-xl" /><img src={bdayPhoto} alt="" className="relative h-[72px] w-[72px] rounded-full object-cover ring-2 ring-fm-accent" /></span> : undefined}
      title={`${bdaySoon.name}\u2019s birthday`}
      sub={"Pick nights you\u2019re all free. The crew votes."}
      action="Plan it"
      needsYou
      onOpen={() => setBirthdayFor(bdaySoon.userId)}
    />
  ) : null;
  const upNext = [
    directionCard,
    birthdayCard,
    lastOneTimeCard,
    ...timeline.map((t) => {
      if ("week" in t) {
        const monday = mondayYmd(t.week.date);
        const mine = (me.weekPrefs || []).find((w) => w.week === monday) || null;
        const canTell = !party && me.status === "in" && !t.week.skipped;
        const lineupEdit = (action: "skip" | "unskip") => void act(`lineup-${t.week.date}`, () => run("editCrewLineup", auth, { calendarId: crew.id, date: t.week.date, action }));
        const drop = placeDrag.dragging && !t.week.skipped ? (placeDrag.over === t.week.date ? "over" : "can") : null;
        return (
          <div key={t.week.date} data-week-drop={canDragPlaces && !t.week.skipped ? t.week.date : undefined} className="relative flex w-full">
          <WeekMini
            s={t.week}
            onOpen={() => setSlotOpen(t.week.date)}
            mine={mine}
            onPrefs={canTell ? () => setSlotOpen(t.week.date) : undefined}
            onUndoPrefs={() => void act(`week-${monday}`, () => run("crewWeekPrefs", auth, { week: monday, text: "" }))}
            undoing={busy === `week-${monday}`}
            // The organizer skips the week for the crew; a member is out all week (their note for it).
            onSkip={me.isOwner && !party ? () => lineupEdit("skip") : undefined}
            onUndoSkip={me.isOwner && !party ? () => lineupEdit("unskip") : undefined}
            // A skipped week stays skipped; the organizer can add their own plan on it instead.
            onAddPlan={me.isOwner && canStart && !party && !fixedPlace ? () => { setProposeDate(t.week.date); setProposeVenue(null); setProposeDeal(null); setProposing(true); } : undefined}
            onOut={!me.isOwner && canTell ? () => void act(`week-${monday}`, () => run("crewWeekPrefs", auth, { week: monday, text: "Out all week" })) : undefined}
            topBusy={busy === `lineup-${t.week.date}` || busy === `week-${monday}`}
            ideas={crew.bestPlans?.date === t.week.date ? crew.bestPlans.plans : null}
            // The organizer pins the idea's first place for the week; its stops go on the plan when the night is set.
            // (A crew that always meets at one place keeps it, with the stop for after.)
            onPlanIdea={me.isOwner && !party ? (p) => void act(`idea-${t.week.date}`, () => run("editCrewLineup", auth, {
              calendarId: crew.id, date: t.week.date, action: "place", locationId: p.stops[0].locationId,
              stops: p.stops.slice(1).map((x) => x.locationId).filter(Boolean),
              stopPlaces: p.stops.slice(1).filter((x) => !x.locationId && x.placeId).map((x) => ({ placeId: x.placeId, name: x.name })),
            })) : undefined}
            ideaBusy={busy === `idea-${t.week.date}`}
          />
          {drop && (
            <span aria-hidden className={`pointer-events-none absolute inset-0 flex items-center justify-center rounded-[24px] border-2 transition ${drop === "over" ? "border-fm-accent bg-fm-canvas/80" : "border-dashed border-fm-accent/70"}`}>
              {drop === "over" && <span className="rounded-full bg-fm-accent px-4 py-2 text-[14px] font-bold text-fm-canvas">Plan this week at {placeDrag.dragging!.name}</span>}
            </span>
          )}
          </div>
        );
      }
      const c = t.round;
      return (
      <RoundMini
        key={c.cycleId}
        c={c}
        members={members}
        meId={me.userId}
        partyTitle={party ? crew.name : null}
        bookPhoto={c.venueLocationId ? [...book, ...happenings].find((b) => b.locationId === c.venueLocationId && b.photo)?.photo : null}
        nightDeal={nightDealFor(c)}
        onOpen={() => setSheetCycle(c.cycleId)}
        onTellLeaf={!party && me.status === "in" ? () => setTellOpen(true) : undefined}
        onSkip={me.isOwner && !crew.oneTime && crew.enabled !== false ? () => act("skip", () => run("skipCrewRound", auth, { calendarId: crew.id })) : undefined}
        onSitOut={!me.isOwner && me.status === "in" && !party ? (out) => act("skip", () => run("sitOutCrewRound", auth, { cycleId: c.cycleId, out })) : undefined}
        skipping={busy === "skip"}
        onRsvp={(going) => act(going ? "in" : "out", () => run("crewRsvp", auth, { cycleId: c.cycleId, going }))}
        rsvping={busy === "in" || busy === "out" ? busy : null}
        onVoteDates={c.invited !== false ? (options) => run("crewVote", auth, { cycleId: c.cycleId, options }) : undefined}
        onVotePlace={c.invited !== false ? (index) => run("crewPlaceVote", auth, { cycleId: c.cycleId, index }) : undefined}
        onVoted={() => void reload()}
        onAddGame={me.status === "in" && c.schedule?.picked ? openGamePicker : undefined}
        onConnectCalendar={me.status === "in" && !me.calendarSynced ? connectCalendar : undefined}
      />
      );
    }),
    nothingPlanned,
  ].filter(Boolean);
  const canAddPlan = canStart && !party && !fixedPlace;

  // One ask at a time under the carousel, most pressing first.
  const hostTurnShown = me.hostTurn && !(me.hostTurn.kind === "now" && !me.hostTurn.canPass);
  const paceAsk = me.needsPace && !paceDone && !crew.oneTime;
  // Last time: "How was it?" leads the asks for a week after the night, until they rate it (only if they were there).
  const last = data.lastNight;
  const lastAt = last ? toDate(last.startsAt) : null;
  const rateAsk = Boolean(last && !last.myRating && (last.myAttendance === "yes" || (last.myAttendance == null && last.iWent))
    && lastAt && Date.now() - lastAt.getTime() < 7 * 86_400_000);
  const keepGoingAsk = Boolean(party?.keepGoing && me.isOwner);
  const rateShown = rateAsk && !keepGoingAsk;
  const ask = keepGoingAsk ? <KeepGoingCard auth={auth} crewName={crew.name} ownerName={me.name} kinds={party!.kinds || []} onDone={reload} />
    : rateShown && last ? <LastNightAsk night={last} auth={auth} hasBill={Boolean(split && split.cycleId === last.cycleId && (split.receipt || split.went))} onOpen={() => setLastOpen(true)} />
    : hostTurnShown ? <HostTurnCard turn={me.hostTurn!} busy={busy} onAct={act} auth={auth} />
    : me.question && me.status === "in" && !party ? <QuickQuestionCard question={me.question} auth={auth} onSaved={reload} />
    : me.birthdayAsk ? <BirthdayPick ask={me.birthdayAsk} auth={auth} book={book} onDone={() => void reload()} />
    : me.needsBirthday ? <AddBirthday auth={auth} onDone={() => void reload()} />
    : paceAsk ? (
      <section className="rounded-[28px] border border-fm-line-dim bg-fm-surface p-5 lg:p-7">
        <label htmlFor="first-pace" className="block font-fm-serif text-[26px] leading-tight">How often for you?</label>
        <p className="mb-0 mt-2 text-[14px] leading-relaxed text-fm-ink-2">
          The crew goes out {cadenceLabel(crew).toLowerCase()}. Slower works too: Leaf only asks you on your pace.
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <select id="first-pace" value={pace} onChange={(e) => setPace(e.target.value)} className="h-11 min-w-0 flex-1 rounded-xl border px-3 text-sm">
            <option value="">Same as the crew ({cadenceLabel(crew).toLowerCase()})</option>
            {Object.entries(RHYTHM_LABELS)
              .filter(([d]) => Number(d) > crew.rhythmDays)
              .map(([d, l]) => (
                <option key={d} value={d}>{l}</option>
              ))}
          </select>
          <Button small disabled={busy !== null} onClick={() => act("pace", async () => { await run("setCrewPace", auth, { weeks: pace ? Number(pace) / 7 : null }); setPaceDone(true); })}>
            {busy === "pace" ? "Saving…" : "Save"}
          </Button>
        </div>
        <p className="mb-0 mt-2 text-xs text-fm-muted">You can change it any time in your settings.</p>
      </section>
    )
    : me.tellLeafAsk && !party && !askDone ? <TellLeafAsk kind={me.tellLeafAsk} pills={pills} carry={carryPills} busy={busy} onDone={(picked) => void finishAsk(picked)} />
    : showCalNudge ? <CalNudge slim={calStage === "slim"} ev={ev} busy={busy} onConnect={connectCalendar} onClose={hideCal} />
    : null;

  return (
    <CrewShell wide topBar={<CrewTopBar auth={auth} active="crew" noTabs={partyPlanning} leafLogo={Boolean(party)} />}>
      {verifyForCalendar && (
        <PhoneVerificationModal
          onClose={() => setVerifyForCalendar(false)}
          onVerified={() => {
            setVerifyForCalendar(false);
            setSignedIn(true);
            const current = Parse.User.current();
            if (me.userId && current?.id !== me.userId) {
              setError("That number belongs to a different Leaf account, so the calendar wasn't connected. Use the number this crew knows you by.");
              return;
            }
            void act("gcal", () => goConnectCalendar(calProvider));
          }}
        />
      )}
      {error && <p className="mb-4 rounded-2xl bg-[#3A2321] px-4 py-3 text-sm text-fm-danger">{error}</p>}

      <div className="lg:grid lg:grid-cols-[400px_minmax(0,1fr)] lg:gap-x-[72px]">
        {/* Who the crew is: the name, the faces (+ invites), how often. Tell Leaf and settings sit by the name. */}
        <div className="flex flex-col gap-4 lg:col-start-1 lg:row-start-1 lg:gap-8 lg:self-start">
          <div className="flex flex-col gap-4">
            <div className={`flex justify-between gap-3 ${inApp ? "items-center" : "items-start"}`}>
              {/* In the app the screen's own top bar already names the crew. */}
              {inApp ? facesRow : party ? (
                <div className="flex min-w-0 items-center gap-3 lg:gap-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/birthday-cake.jpg" alt="" className="h-14 w-14 shrink-0 rounded-2xl object-cover lg:h-16 lg:w-16" />
                  <DisplayTitle italic={second && <span className="block">{second}</span>}>{first}</DisplayTitle>
                </div>
              ) : <DisplayTitle italic={second && <span className="block">{second}</span>}>{first}</DisplayTitle>}
              <div className={`flex shrink-0 items-center gap-2 ${inApp ? "" : "pt-1 lg:pt-3"}`}>
                {!party && me.status === "in" && (
                  <button
                    type="button"
                    onClick={() => setTellOpen(true)}
                    aria-label="Tell Leaf what works for you"
                    title="Tell Leaf"
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-fm-line text-fm-ink transition hover:bg-fm-card"
                  >
                    <SlidersHorizontal size={18} aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  aria-label="Crew settings"
                  title="Settings"
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-fm-line text-fm-ink transition hover:bg-fm-card"
                >
                  <Settings size={19} aria-hidden />
                </button>
              </div>
            </div>
            {!inApp && facesRow}
            {party && <PartyCountdown party={party} cycle={open[0] || null} cycles={rounds} title={crew.name} />}
            {inviteFirst && (
              <section className="flex flex-col gap-3 rounded-[24px] border-2 bg-fm-card p-5" style={{ borderColor: "#f5c84b" }}>
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: "#f5c84b" }}>Step 2 of 3 · Nobody&rsquo;s in yet</span>
                <h2 className="m-0 font-fm-serif text-[32px] font-normal leading-none">Send the invite</h2>
                <p className="m-0 text-[14px] leading-snug text-fm-ink-2">{setNight ? `Friends see ${setAt}${setPlace ? ` at ${setPlace}` : ""} from the link and say they're in, no app.` : "Friends pick nights and spots from the link, no app. Leaf sends the vote as soon as one joins."}</p>
                {/* The text Messages opens with. */}
                <p className="m-0 max-w-[92%] self-end rounded-[18px] rounded-br-[6px] bg-[#2b6cf0] px-3.5 py-2.5 text-[13px] leading-snug text-white [overflow-wrap:anywhere]">{inviteText}</p>
                {onPhone && (
                  <a href={`sms:?&body=${encodeURIComponent(inviteText)}`} onClick={() => logInvite("text")} className="flex h-12 items-center justify-center gap-2 rounded-full bg-fm-accent text-[15px] font-bold text-fm-canvas">
                    <MessageCircle size={16} aria-hidden /> Text the invite
                  </a>
                )}
                <div className="flex gap-2">
                  {onPhone && (
                    <button type="button" onClick={() => { logInvite("share"); void shareInviteLink(); }} className="flex h-11 flex-1 items-center justify-center rounded-full border border-fm-line text-[14px] font-bold text-fm-ink">
                      {linkDone === "Shared" ? "Shared" : "Share"}
                    </button>
                  )}
                  <button type="button" onClick={() => { logInvite("copy"); void copyInviteLink(); }} className={`flex flex-1 items-center justify-center rounded-full text-[14px] font-bold ${onPhone ? "h-11 border border-fm-line text-fm-ink" : "h-12 bg-fm-accent text-fm-canvas"}`}>
                    {linkDone === "Link copied" ? "Copied" : "Copy link"}
                  </button>
                </div>
              </section>
            )}
            {party && !inApp && me.status === "in" && (
              <PartyAppRow set={rounds.some((c) => c.state === "locked" || c.state === "booked")} />
            )}
            {/* No deal yet: say that Leaf's team is out asking (they are, by hand: Analytics › Ads › Needs a nudge). */}
            {party && !party.deal && me.isOwner && !party.keepGoing && open.some((c) => c.state === "picking" || c.state === "polling") && (
              <p className="m-0 flex items-start gap-2.5 rounded-2xl bg-fm-surface px-4 py-3 text-[14px] leading-snug text-fm-ink-2">
                <Tag size={16} className="mt-0.5 shrink-0 text-fm-accent" aria-hidden />
                <span><b className="text-fm-ink">Leaf is asking your spots for a birthday deal.</b> Our team reaches out to them for you. If one offers something, like a reserved section or a free round, it shows up here and we text you.</span>
              </p>
            )}
            {/* A far-off party: the invites Leaf is holding for the planner (/birthday's last screen). */}
            {party?.held && me.isOwner && !party.keepGoing && (
              <p className="m-0 flex items-start gap-2.5 rounded-2xl bg-fm-surface px-4 py-3 text-[14px] leading-snug text-fm-ink-2">
                <MessageCircle size={16} className="mt-0.5 shrink-0 text-fm-accent" aria-hidden />
                <span>{party.held.pending
                  ? <><b className="text-fm-ink">Leaf texts {party.held.count} {party.held.count === 1 ? "friend" : "friends"} the invite{party.held.sendOn ? ` on ${new Date(`${party.held.sendOn}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}` : ""}.</b> You can still send the link yourself below.</>
                  : <><b className="text-fm-ink">Leaf sent your invite to {party.held.invited ?? party.held.count} {(party.held.invited ?? party.held.count) === 1 ? "friend" : "friends"}.</b> Send the link to anyone else below.</>}</span>
              </p>
            )}
            {/* Guests who tapped I'm in and left before the phone code: what they wanted, so it isn't lost. */}
            {(party?.interest?.length ?? 0) > 0 && me.isOwner && !party!.keepGoing && (() => {
              const list = party!.interest!;
              const count = (key: string, get: (x: { dates: string[]; place: string | null }) => string[]) => list.reduce((n, x) => n + (get(x).includes(key) ? 1 : 0), 0);
              const nights = [...new Set(list.flatMap((x) => x.dates))].sort().map((d) => `${new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} (${count(d, (x) => x.dates)})`);
              const spots = [...new Set(list.map((x) => x.place).filter((x): x is string => Boolean(x)))].map((p) => `${p} (${count(p, (x) => (x.place ? [x.place] : []))})`);
              return (
                <p className="m-0 flex items-start gap-2.5 rounded-2xl bg-fm-surface px-4 py-3 text-[14px] leading-snug text-fm-ink-2">
                  <Users size={16} className="mt-0.5 shrink-0 text-fm-accent" aria-hidden />
                  <span><b className="text-fm-ink">{list.length} more {list.length === 1 ? "friend" : "friends"} tapped I&rsquo;m in but didn&rsquo;t finish joining.</b>{nights.length ? ` Nights: ${nights.join(", ")}.` : ""}{spots.length ? ` Spots: ${spots.join(", ")}.` : ""} Nudge them to finish so their votes count.</span>
                </p>
              );
            })()}
            {/* The invite link lives here, so it's never lost after the first share. */}
            {party && !party.keepGoing && me.status === "in" && me.inviteLink && !inviteFirst && (
              <div className="flex items-center gap-3 rounded-full border border-fm-line bg-fm-surface py-2 pl-5 pr-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold">{setNight ? `Invite people to ${setDay.replace(/^\w+, /, "")}` : "Invite people"}</div>
                  <div className="truncate text-[12px] leading-snug text-fm-muted">{setNight ? [setPlace, setNight.chosenOption?.time ? timeLabel(setNight.chosenOption.time) : null].filter(Boolean).join(" · ") || "Anyone with the link" : "Anyone with the link"}</div>
                </div>
                {onPhone && (
                  <a href={`sms:?&body=${encodeURIComponent(inviteText)}`} onClick={() => logInvite("text")} aria-label="Text the invite" className="flex h-10 items-center gap-1.5 rounded-full bg-fm-accent px-4 text-[13px] font-bold text-fm-canvas">
                    <MessageCircle size={14} aria-hidden /> Text
                  </a>
                )}
                <button type="button" onClick={() => { logInvite(onPhone ? "share" : "copy"); void (onPhone ? shareInviteLink() : copyInviteLink()); }} className="flex h-10 items-center rounded-full border border-fm-line px-4 text-[13px] font-bold text-fm-ink">
                  {onPhone ? (linkDone === "Shared" ? "Shared" : "Share") : linkDone === "Link copied" ? "Copied" : "Copy link"}
                </button>
              </div>
            )}
          </div>

          {/* A round already out (a team's or a show's date doesn't wait for people to join): nothing to wait on. */}
          {crew.joinedCount < crew.quorum && !rounds.length && (
            <p className="m-0 text-sm text-fm-ink-2">
              {party ? "Leaf sends the vote as soon as someone joins." : `Waiting on ${crew.quorum - crew.joinedCount} more to join before Leaf plans the first ${night}.`}
            </p>
          )}

          {/* Wide screens: the Pulse and past nights sit under the name. */}
          <div className="hidden flex-col gap-8 lg:flex">
            {pulseMini}
            {pastList}
          </div>
        </div>

        {/* What needs you, then the book, perks and photos */}
        <div className="mt-7 flex min-w-0 flex-col gap-10 lg:col-start-2 lg:row-start-1 lg:mt-0 lg:gap-12">
          {crew.importing && <ImportingCard startedAt={crew.importing.startedAt} onTick={reload} />}
          {(data.eventMatches || []).map((m) => (
            <EventMatchCard
              key={m.spotId}
              match={m}
              busy={busy}
              onAnswer={(go) => act(`ev-${m.spotId}`, async () => {
                const r = await run<{ joined?: boolean; withCrew?: string | null }>("answerCrewEventMatch", auth, { spotId: m.spotId, go });
                if (r?.joined) setEventNote(`${m.title} is already on with ${r.withCrew || "another crew"}, so it's one night, not two. Everyone here gets that plan's invite.`);
              })}
            />
          ))}
          {eventNote && <p className="m-0 rounded-2xl border border-fm-line px-4 py-3 text-sm text-fm-ink-2">{eventNote}</p>}
          {me.isOwner && data.meetupOffer && (
            <MeetupOfferCard
              offer={data.meetupOffer}
              crewName={crew.name}
              busy={busy}
              onAnswer={(yes) => act("meetup", () => run("answerCrewMeetup", auth, { calendarId: crew.id, meetupId: data.meetupOffer!.id, yes }))}
            />
          )}

          {/* One carousel of nights, in time order: last time, what's being planned, the weeks ahead. */}
          {(upNext.length > 0 || canAddPlan) && (
            <section className="flex flex-col gap-3 lg:gap-4">
              <div className="flex items-baseline justify-between gap-3">
                <SectionTitle>{party ? (weekend ? "The weekend" : "The party") : "Up next"}</SectionTitle>
                {canAddPlan && (
                  <button type="button" onClick={() => { setProposeDate(""); setProposeVenue(null); setProposeDeal(null); setProposing(true); }}
                    className="flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold text-fm-accent">
                    <Plus size={15} strokeWidth={2.6} aria-hidden /> Add a plan
                  </button>
                )}
              </div>
              <div data-week-drop-row={canDragPlaces ? "" : undefined} className="contents">
                <Carousel label={party ? "The plans" : "Up next"}>{upNext}</Carousel>
              </div>
            </section>
          )}

          {/* The planner's deals at the party's spots (admin › Venue Deals), under the party: one card each, side by side. */}
          {(() => {
            const deals = party && me.isOwner && !party.keepGoing ? (party.deals?.length ? party.deals : party.deal ? [party.deal] : []) : [];
            if (!deals.length) return null;
            // See the place: the spot's own Google Maps page when the party's rounds name it; the card searches Maps by name otherwise.
            const placeUrl = (name: string) => {
              const key = name.trim().toLowerCase();
              for (const c of rounds) {
                for (const p of c.proposedPlaces || []) if (typeof p !== "string" && p.name.trim().toLowerCase() === key) return p.url;
                const at = c.venue?.name?.trim().toLowerCase() === key ? c.venue : (c.placeOptions || []).find((o) => o.name.trim().toLowerCase() === key);
                if (at) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([at.name, at.address].filter(Boolean).join(" "))}${"placeId" in at && at.placeId ? `&query_place_id=${encodeURIComponent(at.placeId)}` : ""}`;
              }
              return null;
            };
            return (
              <section className="flex flex-col gap-3 lg:gap-4">
                <SectionTitle>{deals.length > 1 ? "Deals for the party" : "A deal for the party"}</SectionTitle>
                <Carousel label="Birthday deals">
                  {deals.map((d, i) => <PartyDealCard key={d.id || i} deal={d} auth={auth} crewName={crew.name} placeUrl={placeUrl(d.place)} onDone={() => reload()} />)}
                </Carousel>
              </section>
            );
          })()}

          {/* Standard deals at the party's spots (what the place publishes for anyone): everyone in sees them. */}
          {party && !party.keepGoing && me.status === "in" && (crew.placeDeals?.length ?? 0) > 0 && (
            <section className="flex flex-col gap-3 lg:gap-4">
              <SectionTitle>{crew.placeDeals!.length > 1 ? "Deals at your spots" : "A deal at one of your spots"}</SectionTitle>
              <CrewVenueOffers offers={[]} deals={crew.placeDeals!} dealLabel="One of your spots" crewName={crew.name} auth={auth} meId={me.userId} needEmail={!me.hasEmail} needPhone={!(me.hasBookingPhone ?? me.hasPhone)} onDone={() => reload()} />
            </section>
          )}

          {/* One ask at a time under the carousel. */}
          {ask}
          {askDone && askReceipt && (
            <section className="flex flex-col gap-1 rounded-[28px] border border-fm-line-dim bg-fm-surface p-5 lg:p-7">
              <p className="m-0 flex items-start gap-1.5 text-sm text-fm-ink"><Check size={16} aria-hidden className="mt-0.5 shrink-0" /> {askReceipt}</p>
              {notePlace && <TellLeafPlaceCard place={notePlace} done={placeDone} busy={busy} onGo={goNotePlace} />}
            </section>
          )}
          {momentNote && (
            <p role="status" className="m-0 rounded-2xl bg-fm-accent/15 px-4 py-3 text-sm text-fm-ink">{momentNote}</p>
          )}
          {split && (split.receipt || split.went) && !(rateShown && split.cycleId === data.lastNight?.cycleId) && (
            <CrewMoneyCard kind="after" split={split} auth={auth} onChange={setSplit} />
          )}
          {pastAddOns.map((x) => (
            <CrewAddOnCard key={x.cycleId} addOn={x} auth={auth} onChange={(next) => setAddOn(x.cycleId, next)} />
          ))}
          {[...partyMoments, ...pastMoments].map((x) => (
            <CrewMomentsCard key={`m-${x.cycleId}`} moments={x} auth={auth} meId={me.userId || ""} onChange={(next) => setMomentsFor(x.cycleId, next)} />
          ))}

          {/* A party's page is the party: no book, no Tell Leaf, no pulse (they come back once it's a crew). */}
          {partyPlanning ? null : fixedPlace ? (
            <section className="flex flex-col gap-2 rounded-[28px] border border-fm-line-dim bg-fm-surface p-5 lg:p-7">
              <Eyebrow>Where</Eyebrow>
              <div className="font-fm-serif text-[28px] leading-tight">{fixedPlace.label}</div>
              {fixedPlace.address && <p className="m-0 text-sm text-fm-muted">{fixedPlace.address}</p>}
              <p className="m-0 text-xs text-fm-muted">Every {night} is here. Leaf just finds the date.</p>
            </section>
          ) : book.length === 0 && happenings.length === 0 ? (
            <section className="flex flex-col gap-3 lg:gap-4">
              <SectionTitle>The book</SectionTitle>
              {!data.bookHappenings && (data.watching?.length ?? 0) > 0 && (
                <WatchingStrip items={data.watching!} auth={auth} isOwner={me.isOwner} onChange={reload} />
              )}
              <div className="flex flex-col items-start gap-4 rounded-[28px] border border-dashed border-fm-line p-6 lg:flex-row lg:items-center lg:justify-between lg:p-8">
                <p className="m-0 max-w-[44ch] text-[15px] leading-relaxed text-fm-ink-2 lg:text-base">
                  No places yet. Add a few you&rsquo;ve been wanting to try and Leaf will plan {nights} around them. Or have Leaf watch for a game, a show or a tour.
                </p>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Link href={`${crewHref(auth, "book")}?add=1`} className="inline-flex h-11 items-center gap-1.5 rounded-full bg-fm-ink px-5 text-sm font-semibold text-fm-canvas">
                    <Plus size={16} strokeWidth={2.2} aria-hidden /> Add a place
                  </Link>
                  {me.status === "in" && (
                    <Link href={`${crewHref(auth, "book")}?watch=1`} className="inline-flex h-11 items-center gap-1.5 rounded-full border border-fm-accent px-5 text-sm font-semibold text-fm-accent">
                      <Eye size={16} strokeWidth={2.2} aria-hidden /> Watch for an event <span className="font-fm-mono text-[9px]">BETA</span>
                    </Link>
                  )}
                </div>
              </div>
            </section>
          ) : (
            <div className="flex flex-col gap-3">
              {!data.bookHappenings && (data.watching?.length ?? 0) > 0 && (
                <WatchingStrip items={data.watching!} auth={auth} isOwner={me.isOwner} onChange={reload} />
              )}
              <BookStrip book={book} happenings={happenings} total={data.bookTotal ?? 0} auth={auth} inApp={inApp}
                dragSource={canDragPlaces ? (b) => (b.spotId && b.locationId && !b.needsPlace && !b.eventStart && b.kind !== "watch"
                  ? placeDrag.source({ spotId: b.spotId, name: b.plan?.title || b.name, photo: b.photo || b.plan?.imageUrl || null }) : null) : undefined} />
              {placeDrag.ghost}
              {me.status === "in" && (
                <ShareFromInstagramHint crewName={crew.name} inApp={inApp} auth={auth} hiddenTips={me.hiddenTips} />
              )}
            </div>
          )}

          {/* Leaf perks, under the nights and the book: a party has its own perk, so not there. */}
          {!party && me.status === "in" && <CrewVenueOffers offers={crew.venueOffers?.length ? crew.venueOffers : crew.venueOffer ? [crew.venueOffer] : []} deals={crew.placeDeals || []} onPlanHere={canStart && !fixedPlace ? planHere : undefined} crewName={crew.name} auth={auth} meId={me.userId} needEmail={!me.hasEmail} needPhone={!(me.hasBookingPhone ?? me.hasPhone)} onDone={() => reload()} />}
          {!party && <LeafPerks auth={auth} onInvite={openInvite} />}

          {/* Phones: the Pulse and past nights, before the photos. */}
          <div className="flex flex-col gap-10 lg:hidden">
            {pulseMini}
            {pastList}
          </div>

          {me.status === "in" && <LatestPhotos nights={photoNights} onSeeAll={() => setPhotosOpen(true)} />}

          {/* Everyone here has other groups: the way to start one for them. Not
              inside the dashboard, which has Start a crew in its sidebar. */}
          {!embedded && !partyPlanning && <StartCrewRow />}
        </div>
      </div>

      {membersOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={() => setMembersOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Who's in ${crew.name}`}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-fm-line bg-fm-surface px-5 pb-5 pt-4 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-semibold">Who&rsquo;s in</div>
                <div className="text-[13px] text-fm-muted">{summary}</div>
              </div>
              <button type="button" aria-label="Close" className="-mr-1.5 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fm-card text-fm-ink hover:bg-fm-line" onClick={() => setMembersOpen(false)}><X size={20} strokeWidth={2.2} aria-hidden /></button>
            </div>
            <ul className="mt-2">
              {joined.map((m) => (
                <MemberRow key={m.membershipId} m={m} note={m.userId === crew.ownerId ? "Started it" : m.membershipId === me.membershipId ? "You" : undefined} />
              ))}
              {invited.map((m) => <MemberRow key={m.membershipId} m={m} note="Invited" />)}
            </ul>
          </div>
        </div>
      )}

      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={() => setInviteOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Invite to ${crew.name}`}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-fm-line bg-fm-surface px-5 pb-5 pt-4 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-semibold">Invite to {crew.name}</div>
                <div className="text-[13px] text-fm-muted">Nobody joins until they say yes.</div>
              </div>
              <button type="button" aria-label="Close" className="-mr-1.5 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fm-card text-fm-ink hover:bg-fm-line" onClick={() => setInviteOpen(false)}><X size={20} strokeWidth={2.2} aria-hidden /></button>
            </div>

            {inApp && (
              <a
                href={crewInviteHref(crew.id, crew.name, members, me.membershipId)}
                className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-fm-line px-4 text-[15px] font-semibold text-fm-ink"
              >
                Choose from contacts
              </a>
            )}

            {hasFollowers && (
              <div className="mt-4">
                <div className="flex items-center justify-between">
                  <Eyebrow>Your followers not in yet</Eyebrow>
                  {invitable && invitable.length > 0 && (
                    <button
                      className="text-xs text-fm-ink underline underline-offset-4"
                      onClick={() => setInvitePicked(invitePicked.size === invitable.length ? new Set() : new Set(invitable.map((p) => p.userId)))}
                    >
                      {invitePicked.size === invitable.length ? "Clear" : "Select all"}
                    </button>
                  )}
                </div>
                {invitable === null ? (
                  <p className="mt-2 text-sm text-fm-muted">Loading…</p>
                ) : invitable.length === 0 ? (
                  <p className="mt-2 text-sm text-fm-muted">All your followers are in, or were invited in the last two weeks.</p>
                ) : (
                  <>
                    <ul className="mt-2 space-y-1.5">
                      {invitable.map((p) => {
                        const sel = invitePicked.has(p.userId);
                        return (
                          <li key={p.userId}>
                            <label className={`flex cursor-pointer items-center gap-3 rounded-xl border border-fm-line px-3 py-2 ${sel ? "bg-fm-card" : ""}`}>
                              <input
                                type="checkbox"
                                checked={sel}
                                onChange={() => { const n = new Set(invitePicked); if (sel) n.delete(p.userId); else n.add(p.userId); setInvitePicked(n); }}
                              />
                              <span className="flex-1 text-[15px]">{p.name}</span>
                              {p.pending && <span className="text-[11px] text-fm-muted">invited before · no answer</span>}
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="mt-3">
                      <Button
                        small
                        disabled={busy !== null || invitePicked.size === 0}
                        onClick={() => act("invite", async () => {
                          const r = await run<{ invited: number }>("inviteCrewMembers", auth, { userIds: [...invitePicked] });
                          setInviteNote(`${r.invited} ${r.invited === 1 ? "person was" : "people were"} invited.`);
                          setInvitable((l) => (l || []).filter((p) => !invitePicked.has(p.userId)));
                          setInvitePicked(new Set());
                        })}
                      >
                        Invite {invitePicked.size || ""}
                      </Button>
                    </div>
                  </>
                )}
                {inviteNote && <p className="mt-2 text-sm text-fm-ink-2">{inviteNote}</p>}
              </div>
            )}

            <div className="mt-5 rounded-2xl border border-fm-line p-4">
              <div className="text-[15px] font-semibold">{hasFollowers || inApp ? "Or share the invite link" : "Share the invite link"}</div>
              <p className="mt-1 text-[13px] text-fm-muted">Send it from your phone to anyone you want in. They join with one tap.</p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button small onClick={shareInviteLink}>{linkDone || "Share the link"}</Button>
                <span className="min-w-0 truncate text-xs text-fm-muted">{me.inviteLink}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={() => setSettingsOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Your settings"
            className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-fm-line bg-fm-surface sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Stays put while the settings scroll: only the body below scrolls (a sticky header left a gap on iOS that content showed through). */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-fm-line-dim px-5 pb-3 pt-4">
              <div>
                <div className="text-lg font-semibold">Your settings</div>
                <div className="text-[13px] text-fm-muted">{crew.name} · only you see these</div>
              </div>
              <button type="button" aria-label="Close" className="-mr-1.5 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fm-card text-fm-ink hover:bg-fm-line" onClick={() => setSettingsOpen(false)}><X size={20} strokeWidth={2.2} aria-hidden /></button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
            <div className="mt-2 divide-y divide-fm-line-dim">
              {me.isOwner && (
                <CrewNameRow name={crew.name} busy={busy} onSave={(name) => act("rename", () => run("setCrewName", auth, { calendarId: crew.id, name }))} />
              )}
              {me.isOwner && !party && (
                <div className="flex items-center gap-4 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold">Friend Mode</div>
                    <div className="text-[13px] text-fm-muted">
                      {crew.enabled === false ? "Off · nothing is planned or texted" : `On · Leaf plans ${nights} for this group`}
                    </div>
                  </div>
                  <FriendModeSwitch
                    label="Friend Mode"
                    checked={crew.enabled !== false}
                    disabled={busy !== null}
                    onChange={(v) => {
                      // A one-time crew coming back on: once more, or regularly? Ask first.
                      if (v && crew.enabled === false && (crew.oneTime || crew.lastOneTime)) { setSettingsOpen(false); setAskAgain(true); return; }
                      act("fm", () => run("setFriendModeOnCalendar", auth, { calendarId: crew.id, enabled: v }));
                    }}
                  />
                </div>
              )}
              {me.status === "in" && (
                <div className="py-4">
                  <div className="text-[15px] font-semibold">Texts about this crew</div>
                  <div className="text-[13px] text-fm-muted">
                    {me.smsOptIn ? `On${me.phoneLast4 ? ` · number ending ${me.phoneLast4}` : ""}` : "Off · you get these in the app or on this page"}
                  </div>
                  {me.smsOptIn ? (
                    <div className="mt-3">
                      <Button kind="ghost" small disabled={busy !== null} onClick={() => act("texts", () => run("setCrewTexts", auth, { on: false }))}>
                        Turn off texts
                      </Button>
                    </div>
                  ) : (
                    <>
                      <SmsOptInBox checked={smsBox} onChange={setSmsBox} phone={smsPhone} onPhone={setSmsPhone} last4={me.phoneLast4 ?? null} />
                      <div className="mt-3">
                        <Button small onClick={() => act("texts", () => run("setCrewTexts", auth, { on: true, phone: smsPhone || null }))} disabled={busy !== null || !smsBox || !phoneOk}>
                          Turn on texts
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {me.status === "in" && signedIn && (
              <div className="flex items-center gap-3.5 py-4">
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-semibold">Your calendar</div>
                  <div className="text-[13px] text-fm-muted">{me.calendarSynced ? `Synced · Leaf offers ${ev ? "nights" : "days"} you're free` : `Sync Google or Outlook and Leaf offers ${ev ? "nights" : "days"} you're free`}</div>
                </div>
                {!me.calendarSynced && (
                  <div className="flex shrink-0 gap-2">
                    <Button small disabled={busy !== null} onClick={() => act("gcal", () => goConnectCalendar("google"))}>Google</Button>
                    <Button small kind="ghost" disabled={busy !== null} onClick={() => act("gcal", () => goConnectCalendar("outlook"))}>Outlook</Button>
                  </div>
                )}
              </div>
              )}

              {me.isOwner && (
                <div className="border-b border-fm-line-dim py-4">
                  <label htmlFor="crew-rhythm" className="block text-[15px] font-semibold">How often the crew goes out</label>
                  <select
                    id="crew-rhythm"
                    value={crew.triggerOnly ? "-1" : crew.oneTime ? "0" : String(crew.rhythmDays)}
                    disabled={busy !== null}
                    onChange={(e) => {
                      const days = Number(e.target.value);
                      act("rhythm", () => run("setCrewRhythm", auth, days === -1
                        ? { calendarId: crew.id, triggerOnly: true }
                        : days === 0 ? { calendarId: crew.id, oneTime: true } : { calendarId: crew.id, rhythmDays: days }));
                    }}
                    className="mt-2 h-11 w-full rounded-xl border px-3 text-sm"
                  >
                    {Object.entries(RHYTHM_LABELS).map(([d, l]) => (
                      <option key={d} value={d}>{l}</option>
                    ))}
                    <option value="0">Just once</option>
                    <option value="-1">On a trigger (BETA): only its triggers start nights</option>
                  </select>
                  <p className="mb-0 mt-2 text-xs text-fm-muted">
                    {crew.triggerOnly
                      ? `Only the crew's triggers start a ${night}: nice weather at its place, and anything the book watches for.`
                      : `Leaf starts each ${night} on this rhythm. Members can set a slower pace of their own below.`}
                  </p>
                </div>
              )}

              {me.isOwner && (
                <div className="border-b border-fm-line-dim py-4">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-semibold">Skip venue rotation</div>
                      <div className="text-[13px] text-fm-muted">Always meet at one place: home, or the same spot every time.</div>
                    </div>
                    <FriendModeSwitch
                      label="Skip venue rotation"
                      checked={placeOn}
                      disabled={busy !== null}
                      onChange={(v) => {
                        setPlaceOn(v);
                        // Turning it off takes effect now; turning it on waits for the place.
                        if (!v && crew.placeMode === "fixed") act("place", () => run("setCrewPlaceMode", auth, { calendarId: crew.id, mode: "book" }));
                      }}
                    />
                  </div>
                  {placeOn && (
                    <FixedPlacePicker
                      auth={auth}
                      calendarId={crew.id}
                      current={crew.placeMode === "fixed" ? crew.fixedPlace || null : null}
                      busy={busy === "place"}
                      onSave={(params) => act("place", () => run("setCrewPlaceMode", auth, params))}
                    />
                  )}
                </div>
              )}

              {me.isOwner && (
                <div className="flex items-center gap-3 border-b border-fm-line-dim py-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold">Rotate who hosts</div>
                    <div className="text-[13px] text-fm-muted">Each {night} Leaf plans goes to the next person in the crew, you first.</div>
                  </div>
                  <FriendModeSwitch
                    label="Rotate who hosts"
                    checked={Boolean(crew.hostRotation)}
                    disabled={busy !== null}
                    onChange={(v) => act("rotation", () => run("setCrewHostRotation", auth, { calendarId: crew.id, enabled: v }))}
                  />
                </div>
              )}

              {me.isOwner && !crew.oneTime && (
                <div className="flex items-center gap-3 border-b border-fm-line-dim py-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold">Nights with other crews</div>
                    <div className="text-[13px] text-fm-muted">When someone here is in another crew too, Leaf can suggest doing a {night} together. You say yes or no each time.</div>
                  </div>
                  <FriendModeSwitch
                    label="Nights with other crews"
                    checked={crew.meetups !== false}
                    disabled={busy !== null}
                    onChange={(v) => act("meetups", () => run("setCrewMeetups", auth, { calendarId: crew.id, on: v }))}
                  />
                </div>
              )}

              {me.status === "in" && crew.placeMode !== "fixed" && (
                <div className="flex items-center gap-3 border-b border-fm-line-dim py-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold">Book nudges</div>
                    <div className="text-[13px] text-fm-muted">What&rsquo;s new in the book each evening, and what&rsquo;s leading two days before Leaf picks the next spot.</div>
                  </div>
                  <FriendModeSwitch
                    label="Book nudges"
                    checked={me.bookNudges !== false}
                    disabled={busy !== null}
                    onChange={(v) => act("booknudges", () => run("setCrewBookNudges", auth, { on: v }))}
                  />
                </div>
              )}

              <div className="py-4">
                <label htmlFor="my-pace" className="block text-[15px] font-semibold">Your pace</label>
                <select
                  id="my-pace"
                  value={pace}
                  disabled={busy !== null}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPace(v);
                    act("pace", () => run("setCrewPace", auth, { weeks: v ? Number(v) / 7 : null }));
                  }}
                  className="mt-2 h-11 w-full rounded-xl border px-3 text-sm"
                >
                  <option value="">Same as the crew ({cadenceLabel(crew).toLowerCase()})</option>
                  {/* Only slower: Leaf runs rounds at the crew's pace, so a faster one would never happen. */}
                  {Object.entries(RHYTHM_LABELS)
                    .filter(([d]) => Number(d) > crew.rhythmDays)
                    .map(([d, l]) => (
                      <option key={d} value={d}>{l}</option>
                    ))}
                </select>
                <p className="mb-0 mt-2 text-xs text-fm-muted">Slower than the crew? Leaf only asks you on your pace.</p>
              </div>

              <div className="flex flex-wrap gap-1 pt-3">
                {crew.status === "active" ? (
                  <button className="h-11 rounded-full px-3 text-sm font-medium text-fm-muted hover:bg-fm-card" onClick={() => act("pause", () => run("setCrewPaused", auth, { paused: true }))}>
                    Pause the crew
                  </button>
                ) : (
                  <button className="h-11 rounded-full px-3 text-sm font-medium text-fm-ink hover:bg-fm-card" onClick={() => act("resume", () => run("setCrewPaused", auth, { paused: false }))}>
                    Resume the crew
                  </button>
                )}
                {/* Confirm in-page: window.confirm() is silently false inside the app's web view. */}
                {/* A birthday party nobody's joined yet: one tap says why and deletes it (Analytics › Ads counts the reasons). */}
                {confirmLeave && canDelete && party && joined.filter((m) => m.userId !== crew.ownerId).length === 0 ? (
                  <div className="flex w-full flex-col gap-2">
                    <p className="m-0 text-sm font-semibold text-fm-ink">Before it goes: why delete it?</p>
                    <div className="flex flex-wrap gap-2">
                      {([["starting_over", "Starting over"], ["just_looking", "Just looking"], ["something_off", "Something's off"]] as const).map(([key, label]) => (
                        <button
                          key={key}
                          className="h-11 rounded-full border border-fm-danger px-4 text-sm font-semibold text-fm-danger hover:bg-fm-card disabled:opacity-50"
                          disabled={busy !== null}
                          onClick={() => act("delete", async () => { await run("deleteFriendCrew", auth, { crewId: crew.id, reason: key }); setSettingsOpen(false); setDeleted(true); })}
                        >
                          {busy === "delete" ? "Deleting…" : label}
                        </button>
                      ))}
                      <button className="h-11 rounded-full px-3 text-sm font-medium text-fm-ink-2 hover:bg-fm-card" onClick={() => setConfirmLeave(false)}>
                        Keep it
                      </button>
                    </div>
                  </div>
                ) : confirmLeave ? (
                  <>
                    <button
                      className="h-11 rounded-full bg-fm-danger px-4 text-sm font-semibold text-fm-canvas"
                      disabled={busy !== null}
                      onClick={() => canDelete
                        ? act("delete", async () => { await run("deleteFriendCrew", auth, { crewId: crew.id }); setSettingsOpen(false); setDeleted(true); })
                        : act("leave", async () => { await run("leaveCrew", auth); window.location.reload(); })}
                    >
                      {canDelete ? (busy === "delete" ? "Deleting…" : `Yes, delete ${crew.name}`) : `Yes, leave ${crew.name}`}
                    </button>
                    <button className="h-11 rounded-full px-3 text-sm font-medium text-fm-ink-2 hover:bg-fm-card" onClick={() => setConfirmLeave(false)}>
                      Stay
                    </button>
                  </>
                ) : (
                  <button className="h-11 rounded-full px-3 text-sm font-medium text-fm-danger hover:bg-fm-card" onClick={() => setConfirmLeave(true)}>
                    {canDelete ? (party ? "Delete party" : "Delete crew") : "Leave"}
                  </button>
                )}
              </div>
              {confirmLeave && (
                <p className="mb-0 mt-1 text-xs text-fm-muted">
                  {canDelete
                    ? "Ends anything being planned, removes everyone, and deletes the crew's book. Nights already set stay on."
                    : "Leaf will stop texting you about this crew."}
                </p>
              )}
            </div>
            </div>
          </div>
        </div>
      )}

      {gamePicker && (
        <Sheet02 title="Add a game" sub={open.some((c) => c.state === "polling" && c.schedule) ? "It joins the vote for everyone, counted as yours. The crew hears about it." : "Leaf asks the crew who can make it."} onClose={() => setGamePicker(null)}>
          <div className="flex flex-col">
            {gamePicker.error && <p className="m-0 pb-3 text-[13px] text-fm-danger">{gamePicker.error}</p>}
            {gamePicker.games === null ? (
              <p className="m-0 text-[15px] text-fm-muted">Finding the games…</p>
            ) : gamePicker.games.length === 0 ? (
              <p className="m-0 text-[15px] text-fm-muted">No other games on the schedule right now.</p>
            ) : gamePicker.games.map((g) => {
              const d = dayParts(g.date);
              return (
                <button key={g.key} type="button" disabled={gamePicker.adding !== null} onClick={() => addGame(g.key)}
                  className="flex items-center gap-4 border-t border-fm-line-dim py-3 text-left first:border-t-0 disabled:opacity-60">
                  <span className="w-[92px] shrink-0 whitespace-nowrap">
                    <span className="block font-fm-mono text-[10px] uppercase tracking-[0.1em] text-fm-muted">{d.dow}{g.time ? ` ${timeLabel(g.time)}` : ""}</span>
                    <span className="block font-fm-serif text-[22px] leading-none">{d.month} {d.day}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{g.label || g.title}</span>
                    {(g.priceFrom || g.venueName) && <span className="block truncate text-[12px] text-fm-muted">{[g.priceFrom ? `from $${g.priceFrom}` : null, g.venueName].filter(Boolean).join(" · ")}</span>}
                  </span>
                  <span className="shrink-0 text-[13px] font-semibold text-fm-ink-2">{gamePicker.adding === g.key ? "Adding…" : <Plus size={18} aria-hidden />}</span>
                </button>
              );
            })}
          </div>
        </Sheet02>
      )}

      {/* A round's full card: the vote, RSVP, the place and the date, what to split. */}
      {sheetRound && (
        <Sheet02
          title={sheetRound.weekendPlan?.label || (sheetRound.state === "polling" ? (areGames(sheetRound.options) ? "Which game?" : "The vote") : sheetRound.venue?.name || (party ? crew.name : `The ${night}`))}
          sub={cycleStatusLine(sheetRound, names)}
          onClose={() => setSheetCycle(null)}
        >
          <div className="flex flex-col gap-3">
            {sheetRound.canPickNight && <PickNightCard cycle={sheetRound} auth={auth} onDone={reload} />}
            {(() => {
              // The deal that night: what it is, when it runs, whether the night catches it, how to get it.
              const nd = nightDealFor(sheetRound);
              if (!nd) return null;
              const w = readDealWhen(nd.text, nd.detail);
              const hours = w.start ? `${timeLabel(w.start)}${w.end ? `–${timeLabel(w.end)}` : " on"}` : null;
              const when = [daysLabel(w.days), hours].filter(Boolean).join(", ");
              const at = sheetRound.chosenOption?.time ? timeLabel(sheetRound.chosenOption.time) : null;
              const site = nd.source && /^https?:\/\//i.test(nd.source) ? nd.source : null;
              return (
                <section className={`flex flex-col gap-2 rounded-[18px] border border-dashed p-4 ${nd.missed ? "border-[#6b5a2a]" : "border-[#f5c84c] bg-[#2a2412]"}`}>
                  <span className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#f5c84c] text-[12px] font-extrabold text-[#101a16]" aria-hidden>%</span>
                    <span className="font-fm-mono text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#f5c84c]">{nd.missed ? "A deal here, not at your time" : "The deal that night"}</span>
                  </span>
                  <span className="text-[16px] font-bold leading-snug text-fm-ink first-letter:uppercase">{nd.text}</span>
                  {nd.detail && <span className="text-[13px] leading-snug text-[#d8caa0]">{nd.detail}</span>}
                  {nd.missed ? (
                    <span className="text-[13px] font-semibold text-fm-ink">{nd.missed}</span>
                  ) : (
                    <>
                      {when && at && <span className="text-[13px] text-[#d8caa0]">{when}. You&rsquo;re there at {at}, so it counts.</span>}
                      <span className="text-[13px] font-bold text-[#f5c84c]">How to get it: {nd.how}</span>
                    </>
                  )}
                  {site && <a href={site} target="_blank" rel="noreferrer" className="w-fit text-[13px] text-fm-ink-2 underline underline-offset-2">See the deal on their site</a>}
                </section>
              );
            })()}
            <CycleCard key={sheetRound.cycleId} cycle={sheetRound} names={names} members={members} busy={busy} onAct={act} auth={auth} quorum={crew.quorum} joined={joined.length} calendarSynced={Boolean(me.calendarSynced)} onConnectCalendar={connectCalendar} hostRotation={Boolean(crew.hostRotation)} isOwner={me.isOwner} canSkip={me.isOwner && !crew.oneTime && crew.enabled !== false} crewId={crew.id} meName={me.name} partySize={crew.party ? crew.party.partySize ?? null : undefined} book={book} canAddPlace={me.status === "in"} meId={me.userId || ""} />
            {costs[sheetRound.cycleId] && (
              <CrewMoneyCard kind="cost" tickets={Boolean(sheetRound.chosenOption?.ticketUrl)} split={costs[sheetRound.cycleId]!} auth={auth} onChange={(next) => setCosts((m) => ({ ...m, [sheetRound.cycleId]: next }))} />
            )}
            {/* A party night with Make it a moment doesn't also offer Split something; one already added stays until it's settled. */}
            {addOnFor(sheetRound.cycleId) && !(momentsFor(sheetRound.cycleId) && addOnFor(sheetRound.cycleId)!.state === "suggested") && (
              <CrewAddOnCard addOn={addOnFor(sheetRound.cycleId)!} auth={auth} onChange={(next) => setAddOn(sheetRound.cycleId, next)} />
            )}
            {momentsFor(sheetRound.cycleId) && !party && (
              <CrewMomentsCard moments={momentsFor(sheetRound.cycleId)!} auth={auth} meId={me.userId || ""} onChange={(next) => setMomentsFor(sheetRound.cycleId, next)} />
            )}
          </div>
        </Sheet02>
      )}

      {/* Last time: did you make it, how was it, the bill, the photos. */}
      {lastOpen && data.lastNight && (
        <Sheet02 title={data.lastNight.venue?.name || `Last ${night}`} onClose={() => setLastOpen(false)}>
          <LastNightCard
            night={data.lastNight}
            meId={me.userId || null}
            auth={auth}
            split={split && split.cycleId === data.lastNight.cycleId ? split : null}
            onSplit={setSplit}
            nextRoundAt={crew.enabled !== false && !crew.oneTime ? crew.nextRoundAt || null : null}
            onChanged={reload}
          />
        </Sheet02>
      )}

      {/* A week ahead, in one sheet: its plan (the organizer picks the place), then what you said about it. */}
      {slotOpen && (() => {
        const slot = crew.lineup?.find((s) => s.date === slotOpen);
        if (!slot) return null;
        const monday = mondayYmd(slot.date);
        return (
          <WeekSheet
            slot={slot}
            monday={monday}
            auth={auth}
            calendarId={crew.id}
            isOwner={me.isOwner}
            fixedPlace={Boolean(fixedPlace)}
            book={[...happenings, ...book]}
            rhythmDays={crew.rhythmDays || 7}
            mine={(me.weekPrefs || []).find((w) => w.week === monday) || null}
            canTell={!party && me.status === "in" && !slot.skipped}
            onClose={() => setSlotOpen(null)}
            onChanged={reload}
          />
        );
      })()}

      {proposing && (
        <Sheet02 title="Add a plan" sub="Your place and your dates. Leaf asks the crew." onClose={() => setProposing(false)}>
          <ProposeNight
            key={`${proposeDate}:${proposeVenue?.locationId || ""}:${proposeDeal?.text || ""}`}
            auth={auth}
            book={book}
            initialDate={proposeDate}
            initialDates={proposeDeal?.dates}
            initialTime={proposeDeal?.time}
            initialVenue={proposeVenue}
            deal={proposeDeal}
            onDone={async () => { setProposing(false); await reload(); }}
          />
        </Sheet02>
      )}

      {/* Plan a member's birthday: the nights most of the crew is free, then the vote. */}
      {birthdayFor && (
        <BirthdayPlanSheet
          auth={auth}
          birthdayOf={birthdayFor}
          name={(members.find((m) => m.userId === birthdayFor)?.name || "").split(" ")[0] || null}
          onClose={() => setBirthdayFor(null)}
          onStarted={async () => { setBirthdayFor(null); await reload(); }}
        />
      )}

      {/* What's next for this crew: the Start a crew questions, then its name. Everyone else hears it. */}
      {whatsNext && me.status === "in" && (
        <Sheet02 title={`What\u2019s next for ${crew.name}`} sub="Same people, something new" onClose={() => setWhatsNext(false)}>
          <StartCrewForm
            repurpose={{
              crewName: crew.name,
              // A member who picks it organizes it from now on.
              takesOver: !me.isOwner,
              submit: async (params) => {
                await run("repurposeCrew", auth, params);
                setWhatsNext(false);
                await reload();
              },
            }}
          />
        </Sheet02>
      )}

      {/* A one-time crew coming back on: once more, or regularly? Friend Mode only turns on once a pace is picked. */}
      {me.isOwner && askAgain && (
        <Sheet02 title="Back on: once more, or regularly?" onClose={() => setAskAgain(false)}>
          <AgainChooser
            inline
            night={night}
            busy={busy}
            onPick={(params) => act("again", async () => { await run("runCrewAgain", auth, { calendarId: crew.id, ...params }); setAskAgain(false); })}
          />
          <button type="button" onClick={() => setAskAgain(false)} className="mt-3 min-h-11 text-sm text-fm-muted underline underline-offset-4 hover:text-fm-ink">Not now</button>
        </Sheet02>
      )}

      {/* Tell Leaf: from the sliders by the name, or the vote card. */}
      {tellOpen && (
        <Sheet02 title="Tell Leaf" sub="Only Leaf reads what you write" onClose={() => setTellOpen(false)}>
          <div className="flex flex-col gap-4">
            <p className="m-0 text-sm text-fm-muted">
              Days that never work, places to avoid, anything. The crew sees the topics below with counts, never who said what.
            </p>
            {pills.length > 0 && me.status === "in" && (
              <div className="flex flex-wrap gap-1.5" aria-label="What the crew has told Leaf">
                {(allPills ? pills : pills.slice(0, 6)).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={p.mine}
                    disabled={busy !== null}
                    title={p.mine ? "Tap to take back your +1" : "Tap to +1"}
                    onClick={() => act("pill", () => run("toggleCrewPrefPill", auth, { pillId: p.id, on: !p.mine }))}
                    className={`inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-[13px] transition disabled:opacity-60 ${
                      p.mine ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink hover:border-fm-ink-2"
                    }`}
                  >
                    {p.mine && <Check size={14} strokeWidth={2.4} aria-hidden />}
                    <span className="truncate">{p.label}</span>
                    <span className={p.mine ? "font-semibold" : "text-fm-muted"}>{p.count}</span>
                  </button>
                ))}
                {!allPills && pills.length > 6 && (
                  <button type="button" onClick={() => setAllPills(true)} className="inline-flex h-8 items-center rounded-full border border-fm-line px-3 text-[13px] text-fm-ink hover:border-fm-ink-2">
                    +{pills.length - 6}
                  </button>
                )}
              </div>
            )}
            {carryPills.length > 0 && me.status === "in" && (
              <div className="flex flex-col gap-2">
                <span className="font-fm-mono text-[11px] uppercase tracking-[0.12em] text-fm-muted">From your other crews</span>
                <div className="flex flex-wrap gap-1.5" aria-label="What you told Leaf in your other crews">
                  {carryPills.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={busy !== null}
                      title={`You said this in ${p.from}. Tap to add it here.`}
                      onClick={() => act("pill", () => run("toggleCrewPrefPill", auth, { pillId: p.id, label: p.label, fromOtherCrew: true }))}
                      className="inline-flex h-8 max-w-full items-center gap-1 rounded-full border border-dashed border-fm-line px-3 text-[13px] text-fm-ink transition hover:border-fm-ink-2 disabled:opacity-60"
                    >
                      <Plus size={13} strokeWidth={2.4} aria-hidden className="shrink-0" />
                      <span className="truncate">{p.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {noteSent ? (
              <>
                <p className="m-0 flex items-center gap-1.5 text-sm text-fm-ink-2"><Check size={16} aria-hidden /> {noteSent}</p>
                {notePlace && (
                  <TellLeafPlaceCard
                    place={notePlace}
                    done={placeDone}
                    busy={busy}
                    onGo={goNotePlace}
                  />
                )}
              </>
            ) : (
              <form
                className="flex h-14 items-center gap-2 rounded-full border border-fm-line bg-fm-canvas pl-[18px] pr-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!note.trim()) return;
                  act("note", async () => {
                    const r = await run<TellLeafResult>("crewTellLeaf", auth, { text: note });
                    // Read the days back: it's the only way someone catches
                    // Leaf reading "Thursdays mostly" the wrong way round.
                    setNoteSent(tellLeafReceipt(r));
                    setNotePlace(r.place && (r.place.action || r.place.alreadyThere) ? r.place : null);
                    setPlaceDone(null);
                  });
                }}
              >
                <label htmlFor="tell-leaf" className="sr-only">Message to Leaf</label>
                <input
                  id="tell-leaf"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Mondays never work for me"
                  className="min-w-0 flex-1 border-0 !bg-transparent text-[15px] text-fm-ink outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send to Leaf"
                  disabled={busy !== null || !note.trim()}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fm-ink text-fm-canvas disabled:opacity-40"
                >
                  <ArrowUp size={18} strokeWidth={2.2} aria-hidden />
                </button>
              </form>
            )}
            {me.isOwner && (data.crewAnswers || []).some((a) => a.answered > 0) && <CrewAnswersCard answers={data.crewAnswers!} />}
          </div>
        </Sheet02>
      )}

      {pulseOpen && (
        <Sheet02 title="Crew Pulse" onClose={() => setPulseOpen(false)}>
          <CrewPulseCard pulse={pulse} crewName={crew.name} shareToken={me.token || null} evening={ev} />
        </Sheet02>
      )}

      {pastOpen && (
        <Sheet02 title={ev ? "Past nights" : "Past get-togethers"} onClose={() => setPastOpen(false)}>
          <PastNightsList past={past} nights={photoNights} ev={ev} openId={data.lastNight?.cycleId} onOpenRow={() => { setPastOpen(false); setLastOpen(true); }} />
        </Sheet02>
      )}

      {photosOpen && (
        <Sheet02 title="Photos" sub="Every night's, newest first" onClose={() => setPhotosOpen(false)}>
          <CrewPhotosSection auth={auth} meId={me.userId || null} title="" />
        </Sheet02>
      )}
    </CrewShell>
  );
}

const ASK_STARTERS = ["Weekends", "Weeknights", "Not Mondays", "Daytime", "Evenings", "Kid-friendly places", "Cheap eats"];

/**
 * Tell Leaf, once, right after joining (or starting) a crew. A member taps
 * the crew's pills (agree) and starter chips, or types; the organizer is
 * asked about particular places. Done or Skip, it isn't shown again.
 */
function TellLeafAsk({ kind, pills, carry, busy, onDone }: {
  kind: "member" | "organizer";
  pills: { id: string; label: string; count: number; mine: boolean }[];
  /** What they told Leaf in their other crews: one tap each, never pre-ticked. */
  carry: CarryPill[];
  busy: string | null;
  onDone: (picked: { pillIds: string[]; carried: CarryPill[]; text: string } | null) => void;
}) {
  const [pillIds, setPillIds] = useState<string[]>([]);
  const [carryIds, setCarryIds] = useState<string[]>([]);
  const [starters, setStarters] = useState<string[]>([]);
  const [text, setText] = useState("");
  // A pill the crew already has is offered there (with its count), not twice.
  const crewLabels = new Set(pills.map((p) => p.label.toLowerCase()));
  const yours = carry.filter((p) => !crewLabels.has(p.label.toLowerCase()));
  const crewPills = pills.filter((p) => !p.mine).slice(0, 6);
  const taken = new Set([...pills, ...yours].map((p) => p.label.toLowerCase()));
  const own = kind === "member" ? ASK_STARTERS.filter((l) => !taken.has(l.toLowerCase())) : [];
  const flip = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const chip = (key: string, label: string, on: boolean, onClick: () => void, count?: number) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-sm transition ${on ? "bg-fm-ink font-semibold text-fm-canvas" : "border border-fm-line text-fm-ink hover:border-fm-ink-2"}`}
    >
      {on && <Check size={14} strokeWidth={2.4} aria-hidden />}
      <span>{label}</span>
      {count != null && <span className={on ? "font-semibold" : "text-fm-muted"}>{count}</span>}
    </button>
  );
  const typed = [...starters, text.trim()].filter(Boolean).join(". ");
  const any = pillIds.length > 0 || carryIds.length > 0 || typed.length > 0;
  return (
    <section className="flex flex-col gap-4 rounded-[28px] border border-fm-line-dim bg-fm-surface p-5 lg:p-7">
      <div className="flex flex-col gap-2">
        <Eyebrow>{kind === "organizer" ? "New crew · one last thing" : "You're in · one last thing"}</Eyebrow>
        <h2 className="m-0 font-fm-serif text-[28px] font-normal leading-tight">{kind === "organizer" ? "Anywhere in particular?" : "Anything Leaf should know?"}</h2>
        <p className="m-0 text-[14px] leading-relaxed text-fm-ink-2">
          {kind === "organizer"
            ? "Name a spot or two and Leaf adds them to the book, where it plans the first night from. Only Leaf reads what you write."
            : "So the first dates Leaf offers work for you. Only Leaf reads what you write."}
        </p>
      </div>
      {yours.length > 0 && (
        <div className="flex flex-col gap-2">
          <Mono className="text-fm-muted">From your other crews · tap to add</Mono>
          <div className="flex flex-wrap gap-2">{yours.map((p) => chip(p.id, p.label, carryIds.includes(p.id), () => flip(carryIds, setCarryIds, p.id)))}</div>
        </div>
      )}
      {crewPills.length > 0 && (
        <div className="flex flex-col gap-2">
          <Mono className="text-fm-muted">The crew so far · tap to agree</Mono>
          <div className="flex flex-wrap gap-2">{crewPills.map((p) => chip(p.id, p.label, pillIds.includes(p.id), () => flip(pillIds, setPillIds, p.id), p.count))}</div>
        </div>
      )}
      {own.length > 0 && (
        <div className="flex flex-wrap gap-2">{own.map((l) => chip(l, l, starters.includes(l), () => flip(starters, setStarters, l)))}</div>
      )}
      <div className="flex h-12 items-center rounded-full border border-fm-line bg-fm-canvas px-[18px]">
        <label htmlFor="tell-leaf-ask" className="sr-only">{kind === "organizer" ? "Places for the crew" : "Anything else for Leaf"}</label>
        <input
          id="tell-leaf-ask"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={kind === "organizer" ? "e.g. Tara Mór, and somewhere with a patio" : "Anything else? e.g. Sundays after naps"}
          className="min-w-0 flex-1 border-0 !bg-transparent text-[15px] text-fm-ink outline-none"
        />
      </div>
      <div className="flex gap-2">
        <Button small disabled={busy !== null || !any} onClick={() => onDone({ pillIds, carried: yours.filter((p) => carryIds.includes(p.id)), text: typed })}>{busy === "tellAsk" ? "Saving…" : "Done"}</Button>
        <Button small kind="ghost" disabled={busy !== null} onClick={() => onDone(null)}>Skip</Button>
      </div>
    </section>
  );
}

/**
 * A quick question: chips save on tap, Skip hides it for a while. After an
 * answer it says what Leaf will do with it, and offers one more if there is one.
 * Keeps its own state, so the page reloading under it (new pills) doesn't wipe the reply.
 */
function QuickQuestionCard({ question, auth, onSaved }: { question: QuickQuestion; auth: CrewAuth; onSaved: () => Promise<void> }) {
  const [q, setQ] = useState<QuickQuestion | null>(question);
  const [done, setDone] = useState<{ answer: string | null; ack: string | null; next: QuickQuestion | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const answer = async (key: string | null) => {
    if (!q) return;
    setBusy(key || "skip");
    setError("");
    try {
      const r = await run<{ answer: { label: string } | null; ack: string | null; next: QuickQuestion | null }>(
        "answerCrewQuestion", auth, key ? { questionId: q.id, key } : { questionId: q.id, skip: true },
      );
      setDone({ answer: r?.answer?.label || null, ack: r?.ack || null, next: r?.next || null });
      setQ(null);
      void onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  };
  if (done && !q) {
    if (!done.answer) return null; // skipped: the card goes quietly
    return (
      <section className="flex flex-col gap-2 rounded-[24px] border border-fm-line bg-fm-surface p-5" aria-live="polite">
        <p className="m-0 flex items-center gap-2 text-[15px] font-semibold text-fm-ink">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-fm-accent text-fm-canvas" aria-hidden><Check size={14} strokeWidth={3} /></span>
          Got it: {done.answer}
        </p>
        {done.ack && <p className="m-0 text-sm leading-relaxed text-fm-ink-2">{`${done.ack} It\u2019s in Tell Leaf below, where you can take it back.`}</p>}
        {done.next && (
          <button type="button" onClick={() => { setQ(done.next); setDone(null); }} className="min-h-11 w-fit text-left text-sm font-semibold text-fm-accent underline-offset-4 hover:underline">
            One more? {done.next.prompt}
          </button>
        )}
      </section>
    );
  }
  if (!q) return null;
  return (
    <section className="flex flex-col gap-3 rounded-[24px] border border-fm-line bg-fm-surface p-5" aria-labelledby={`quick-q-${q.id}`}>
      <div className="flex items-center justify-between">
        <Mono className="text-fm-accent">Quick question</Mono>
        <Mono className="text-fm-muted">{q.number} of {q.total}</Mono>
      </div>
      <h2 id={`quick-q-${q.id}`} className="m-0 font-fm-serif text-[24px] font-normal leading-tight">{q.prompt}</h2>
      <div className="flex flex-wrap gap-2">
        {q.options.map((o) => (
          <button
            key={o.key}
            type="button"
            disabled={busy !== null}
            onClick={() => void answer(o.key)}
            className="inline-flex min-h-11 items-center rounded-full border border-fm-line px-4 text-sm text-fm-ink transition hover:border-fm-ink-2 disabled:opacity-60"
          >
            {busy === o.key ? "Saving…" : o.label}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-fm-muted">Only Leaf sees your answer.</span>
        <button type="button" disabled={busy !== null} onClick={() => void answer(null)} className="min-h-11 px-1 text-sm text-fm-muted underline underline-offset-4 hover:text-fm-ink">
          Skip
        </button>
      </div>
      {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}
    </section>
  );
}

/**
 * A shared link still being read into this new crew's book: a progress bar
 * that eases toward done over the usual half minute, and the page checks back
 * every few seconds until the event lands (then the server stops sending it).
 */
const IMPORT_EXPECTED_MS = 40_000;
function ImportingCard({ startedAt, onTick }: { startedAt: string; onTick: () => Promise<void> }) {
  const started = new Date(startedAt).getTime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 500);
    const check = setInterval(() => { void onTick(); }, 5000);
    return () => { clearInterval(tick); clearInterval(check); };
  }, [onTick]);
  // Eases toward 95% and waits there: it only reads done when the event lands.
  const pct = Math.min(95, Math.round(95 * (1 - Math.exp(-Math.max(0, now - started) / (IMPORT_EXPECTED_MS / 2.5)))));
  return (
    <section className="flex flex-col gap-3 rounded-[24px] border border-fm-line bg-fm-surface px-5 py-4" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <p className="m-0 text-[15px] font-semibold text-fm-ink">Reading the link</p>
        <Mono className="text-fm-muted">{pct}%</Mono>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-fm-card" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Adding the shared link to the book">
        <div className="h-full rounded-full bg-fm-accent transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
      <p className="m-0 text-sm text-fm-ink-2">Leaf is adding it to the book and naming the crew after it. This takes about half a minute.</p>
    </section>
  );
}

/**
 * A one-time crew going again: just once more, or on a pace from now on.
 * The organizer picks; Leaf starts finding a date right away (runCrewAgain).
 */
const AGAIN_CHOICES: { label: string; params: { oneTime: boolean; rhythmDays?: number } }[] = [
  { label: "Just once more", params: { oneTime: true } },
  { label: "Every week", params: { oneTime: false, rhythmDays: 7 } },
  { label: "Every 2 weeks", params: { oneTime: false, rhythmDays: 14 } },
  { label: "Monthly", params: { oneTime: false, rhythmDays: 28 } },
];
function AgainChooser({ night, busy, onPick, onCancel, inline = false }: {
  night: string; busy: string | null; onPick: (params: { oneTime: boolean; rhythmDays?: number }) => void; onCancel?: () => void; inline?: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const body = (
    <div className="flex flex-col gap-2.5">
      <p className="m-0 text-sm font-semibold text-fm-ink-2">How often?</p>
      <div className="grid grid-cols-2 gap-2">
        {AGAIN_CHOICES.map((c) => (
          <button
            key={c.label}
            type="button"
            disabled={busy !== null}
            onClick={() => { setPicked(c.label); onPick(c.params); }}
            className="flex min-h-11 items-center justify-center rounded-full border border-fm-line px-3 text-sm font-semibold text-fm-ink transition hover:bg-fm-card disabled:opacity-60"
          >
            {busy === "again" && picked === c.label ? "Starting…" : c.label}
          </button>
        ))}
      </div>
      <p className="m-0 text-xs text-fm-muted">{`Leaf starts finding a date for the next ${night} right away. You can change the pace later in Settings.`}</p>
    </div>
  );
  if (inline) return body;
  return (
    <section className="flex flex-col gap-3 rounded-[24px] border border-fm-line bg-fm-surface p-5" aria-label="Turn this crew back on">
      <p className="m-0 text-[15px] font-semibold text-fm-ink">{`Back on: once more, or regularly?`}</p>
      {body}
      {onCancel && (
        <button type="button" onClick={onCancel} className="min-h-11 w-fit text-sm text-fm-muted underline underline-offset-4 hover:text-fm-ink">Not now</button>
      )}
    </section>
  );
}

/** Taking turns booking: your turn (pass it while the date isn't set), you're next, or you're out for now. */
function HostTurnCard({ turn, busy, onAct, auth }: {
  turn: NonNullable<CrewPage["me"]["hostTurn"]>; busy: string | null; onAct: (key: string, fn: () => Promise<unknown>) => Promise<void>; auth: CrewAuth;
}) {
  if (turn.kind === "now" && !turn.canPass) return null; // the night's card already says so
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-[24px] border border-fm-line bg-fm-surface px-5 py-4">
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[15px] font-semibold text-fm-ink">
          {turn.kind === "now" ? "You're hosting the next night" : turn.kind === "next" ? "You're up next to host" : "You're out of the hosting rotation for now"}
        </p>
        <p className="m-0 mt-1 text-sm text-fm-ink-2">
          {turn.kind === "now" ? "Leaf sends the booking details once the date is set. Can't do it? Pass it to the next person."
            : turn.kind === "next" ? "Leaf gives you a heads-up when the next round starts, and you can pass then."
              : "You passed twice in a row, so Leaf is skipping you. Back in whenever you can host."}
        </p>
      </div>
      {turn.kind === "now" && (
        <Button small kind="ghost" disabled={busy !== null} onClick={() => onAct("passTurn", () => run("passCrewHostTurn", auth, { cycleId: turn.cycleId }))}>
          {busy === "passTurn" ? "Passing…" : "Pass"}
        </Button>
      )}
      {turn.kind === "skipped" && (
        <Button small kind="ghost" disabled={busy !== null} onClick={() => onAct("turnsBack", () => run("setCrewHostTurns", auth, {}))}>
          {busy === "turnsBack" ? "Saving…" : "Put me back in"}
        </Button>
      )}
    </section>
  );
}

/** The organizer's view of the quick questions: how the crew answered, counts only. */
function CrewAnswersCard({ answers }: { answers: CrewAnswer[] }) {
  return (
    <section className="flex flex-col gap-3 lg:max-w-[640px]">
      <SectionTitle>What the crew said</SectionTitle>
      <p className="m-0 text-sm text-fm-muted">From the quick questions. Counts only, never who. Leaf already plans with these.</p>
      <div className="flex flex-col gap-4 rounded-[24px] border border-fm-line-dim bg-fm-surface p-5">
        {answers.map((a) => {
          const top = [...a.counts].sort((x, y) => y.count - x.count).filter((c) => c.count > 0);
          return (
            <div key={a.id} className="flex flex-col gap-1.5">
              <div className="flex justify-between gap-3 text-sm">
                <span className="text-fm-ink">{a.label}</span>
                <span className="text-fm-muted">{a.answered ? `${a.answered} of ${a.total} answered` : "not asked yet"}</span>
              </div>
              {a.answered > 0 ? (
                <>
                  <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
                    {top.map((c, i) => (
                      <span key={c.key} className={i === 0 ? "bg-fm-accent" : "bg-fm-line"} style={{ width: `${(c.count / a.answered) * 100}%` }} />
                    ))}
                  </div>
                  <span className="text-xs text-fm-ink-2">{top.map((c) => `${c.count} ${c.label}`).join(" · ")}</span>
                </>
              ) : (
                <div className="h-2.5 rounded-full border border-dashed border-fm-line" aria-hidden />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** After Tell Leaf: the place the note named, and one tap to use it. */
function TellLeafPlaceCard({ place: p, done, busy, onGo }: { place: TellLeafPlace; done: string | null; busy: string | null; onGo: () => void }) {
  const ask = p.alreadyThere
    ? "That's already this round's place."
    : p.action === "change"
      ? `Make it the place${p.current ? ` instead of ${p.current}` : ""}?`
      : p.action === "suggest"
        ? `Suggest it to the crew${p.current ? ` instead of ${p.current}` : ""}?`
        : "Add it to the book? Leaf plans nights from there first.";
  const label = p.action === "change" ? "Make it the place" : p.action === "suggest" ? "Suggest it" : "Add to the book";
  return (
    <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-fm-line bg-fm-surface p-4">
      <div className="flex items-start gap-3">
        <MapPin size={18} aria-hidden className="mt-0.5 shrink-0 text-fm-muted" />
        <div className="min-w-0">
          {p.area && <div className="font-fm-mono text-[11px] uppercase tracking-[0.12em] text-fm-muted">A place in {p.area}</div>}
          <div className="text-[15px] font-semibold">{p.name}</div>
          {p.address && <div className="truncate text-[13px] text-fm-muted">{p.address}</div>}
          <div className="mt-1 text-sm text-fm-ink-2">{done || ask}</div>
        </div>
      </div>
      {!done && p.action && !p.alreadyThere && (
        <div className="self-start">
          <Button small onClick={onGo} disabled={busy !== null}>{busy === "notePlace" ? "One sec…" : label}</Button>
        </div>
      )}
    </div>
  );
}

function MemberRow({ m, note }: { m: Member; note?: string }) {
  const inv = m.status === "invited";
  // A slower pace than the crew's shows next to them: "every 2 weeks".
  note = [note, m.paceDays ? rhythmLabel(m.paceDays).toLowerCase() : null].filter(Boolean).join(" · ") || undefined;
  return (
    <li className="flex items-center gap-3 border-b border-fm-line-dim py-2.5">
      <Avatar name={m.name} src={m.avatar} invited={inv} />
      <span className={`min-w-0 flex-1 truncate text-[15px] ${inv ? "text-fm-muted" : "font-medium"}`}>{m.name}</span>
      {note && <span className="text-xs text-fm-muted">{note}</span>}
    </li>
  );
}

/**
 * "About this event" on a set night from a shared happening: its photo, its
 * own words and links. Open by default; the header folds it away.
 */
function HappeningAbout({ h }: { h: NonNullable<CycleView["happening"]> }) {
  const [open, setOpen] = useState(true);
  const [noPhoto, setNoPhoto] = useState(false);
  const linkCls = "inline-flex h-9 items-center gap-1.5 rounded-full border border-fm-line px-3.5 text-[13px] font-semibold text-fm-ink hover:bg-fm-card";
  // A reel or TikTok (or its own video link) plays from the photo.
  const isVideo = Boolean(h.videoUrl) || /(^|\.)(instagram\.com|tiktok\.com|youtube\.com|youtu\.be)\//i.test(String(h.sourceUrl || "").replace(/^https?:\/\//, ""));
  const photoLink = h.videoUrl || h.sourceUrl || null;
  return (
    <div className="flex flex-col gap-3 border-t border-fm-line-dim pt-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 items-center justify-between text-left">
        <Mono className="text-fm-muted">About this event</Mono>
        <ChevronUp size={16} aria-hidden className={`text-fm-muted transition ${open ? "" : "rotate-180"}`} />
      </button>
      {open && (
        <>
          {h.imageUrl && !noPhoto && (photoLink ? (
            // The photo opens what the buttons below open: the video, else the post or event page.
            <a href={photoLink} target="_blank" rel="noreferrer" aria-label={isVideo ? "Play the video" : "Open the event page"} className="group relative block overflow-hidden rounded-2xl">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={h.imageUrl} alt="" onError={() => setNoPhoto(true)} className="max-h-56 w-full object-cover transition group-hover:brightness-90" />
              {isVideo && (
                <span aria-hidden className="absolute inset-0 flex items-center justify-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition group-hover:scale-105">
                    <Play size={24} fill="currentColor" className="ml-1" />
                  </span>
                </span>
              )}
            </a>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={h.imageUrl} alt="" onError={() => setNoPhoto(true)} className="max-h-56 w-full rounded-2xl object-cover" />
          ))}
          {h.description && <p className="m-0 whitespace-pre-line text-sm leading-relaxed text-fm-ink-2">{h.description}</p>}
          {(h.sourceUrl || h.videoUrl) && (
            <div className="flex flex-wrap gap-2">
              {h.sourceUrl && <a href={h.sourceUrl} target="_blank" rel="noreferrer" className={linkCls}>Event page <ArrowUpRight size={14} aria-hidden /></a>}
              {h.videoUrl && <a href={h.videoUrl} target="_blank" rel="noreferrer" className={linkCls}><Play size={13} aria-hidden /> Video</a>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** What booking a table for a group takes (bookingTips in crew-texts.js on the server). */
function bookingTips(size: number | null): string {
  const n = Number(size) || 0;
  if (n >= 13) return `For ${n}, call the restaurant: big groups usually need a deposit or a set menu, so book 2 weeks ahead.`;
  if (n >= 8) return `For ${n}, many places want a call or a card to hold the table, so book a week or two ahead.`;
  return "Saturdays fill up, so book a week ahead.";
}

/**
 * A party started without a spot ("Not sure yet" on /birthday): the planner
 * searches and adds 1–4 places (setPartyPlaces); several go to the guests'
 * vote. Guests see that the spot is still coming.
 */
function PartyAddSpots({ isOwner, busy, onSave }: { isOwner: boolean; busy: boolean; onSave: (places: { placeId: string; name: string; address: string | null }[]) => void }) {
  const [query, setQuery] = useState("");
  const [list, setList] = useState<{ placeId: string; name: string; address: string | null }[]>([]);
  if (!isOwner) {
    return <p className="m-0 rounded-2xl bg-fm-surface px-4 py-3 text-[14px] text-fm-ink-2">The spot is still being picked. Say which nights work, and you&apos;ll hear where once it&apos;s set.</p>;
  }
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-fm-accent/60 bg-fm-surface p-4">
      <span className="text-[16px] font-extrabold">Where&apos;s the party?</span>
      <span className="text-[13.5px] text-fm-ink-2">Add 1–4 spots. With more than one, your friends vote. Leaf&apos;s team will ask them for a birthday deal.</span>
      <VenueSearch
        value={query}
        onChange={setQuery}
        placeholder="Search for a spot"
        onlyPlaces
        className="h-12 w-full rounded-xl border border-fm-line bg-fm-canvas px-4 text-[15px] text-fm-ink outline-none focus:border-fm-accent"
        onSelect={(v) => {
          setQuery("");
          setList((l) => (l.some((x) => x.placeId === v.placeId) || l.length >= 4 ? l : [...l, { placeId: v.placeId, name: v.name, address: v.address || null }]));
        }}
      />
      {list.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {list.map((p) => (
            <span key={p.placeId} className="inline-flex items-center gap-1.5 rounded-full border border-fm-accent py-1 pl-3 pr-1.5 text-[13px] font-bold">
              {p.name}
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setList((l) => l.filter((x) => x.placeId !== p.placeId))} className="flex h-6 w-6 items-center justify-center rounded-full text-fm-ink-2 hover:text-fm-ink">×</button>
            </span>
          ))}
        </div>
      )}
      <button type="button" disabled={!list.length || busy} onClick={() => onSave(list)} className="h-11 w-full rounded-full bg-fm-accent text-[14.5px] font-extrabold text-fm-canvas disabled:opacity-50 sm:w-fit sm:px-6">
        {busy ? "Saving…" : list.length > 1 ? `Put these ${list.length} to a vote` : list.length ? `Make it ${list[0].name}` : "Add a spot"}
      </button>
    </div>
  );
}

function CycleCard({
  cycle: c, names, members, busy, onAct, auth, quorum, joined, calendarSynced, onConnectCalendar, hostRotation = false, isOwner = false, canSkip = false, crewId = "", meName = "", partySize, book = [], canAddPlace = false, meId = "",
}: {
  meId?: string;
  /** The crew's book: one tap to add a place to the vote. */
  book?: BookSpot[];
  /** In the crew: may add a place to a night's vote. */
  canAddPlace?: boolean;
  /** A birthday party's head count (undefined: not a party): booking tips and "Have Leaf book it". */
  partySize?: number | null;
  cycle: CycleView;
  /** This member's name, left out of "… sitting this one out" (they get their own line). */
  meName?: string;
  names: Record<string, string>;
  members: Member[];
  busy: string | null;
  onAct: (key: string, fn: () => Promise<unknown>) => Promise<void>;
  auth: CrewAuth;
  quorum: number;
  joined: number;
  /** The member's Google Calendar is connected (Leaf pre-ticks their free nights). */
  calendarSynced: boolean;
  onConnectCalendar: (provider?: "google" | "outlook") => void;
  /** Host rotation is on: say whose turn this night is. */
  hostRotation?: boolean;
  /** The crew's owner: may answer a combine offer like the round's host. */
  isOwner?: boolean;
  /** The organizer of a recurring crew: may skip a round being planned. */
  canSkip?: boolean;
  crewId?: string;
}) {
  const inApp = useInApp();
  const ev = cycleIsEvening(c);
  // Where the place opens: its page in the app, Google Maps on the web.
  const placeHref = !c.venue?.name ? null
    : inApp && c.venueLocationId ? `leaf://location/${c.venueLocationId}`
    : c.venue.placeId ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(c.venue.placeId)}`
    : c.venueLocationId || c.venue.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([c.venue.name, c.venue.address].filter(Boolean).join(" "))}`
    : null;
  // Not voted yet: start from the dates their calendar says they're free.
  // Nothing pre-ticked: Leaf already picked these dates around everyone's
  // calendars, so a tap here is a preference, and it saves by itself.
  const [picked, setPicked] = useState<Set<number>>(new Set(c.myVotes ?? []));
  // A date's ✕ asks on the tile (window.confirm is always false in the app's web view).
  const [removingDate, setRemovingDate] = useState<number | null>(null);
  const [voteState, setVoteState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // The page paints its saved copy first, then the fresh one: follow the
  // fresh votes when they arrive (unless a tap is still being saved), or a
  // copy from before you voted would keep your dates looking unpicked.
  const votesKey = JSON.stringify(c.myVotes ?? []);
  const [seenVotesKey, setSeenVotesKey] = useState(votesKey);
  if (votesKey !== seenVotesKey) {
    setSeenVotesKey(votesKey);
    if (voteState !== "saving") setPicked(new Set(c.myVotes ?? []));
  }
  // Saves on every tap, right away: waiting for taps to settle lost the vote
  // when someone tapped and left the page (the app closes its web view).
  // One save at a time; taps made meanwhile go in the next one.
  const saving = useRef(false);
  const queued = useRef<Set<number> | null>(null);
  const saveVotes = (next: Set<number>) => {
    queued.current = next;
    if (saving.current) return;
    saving.current = true;
    setVoteState("saving");
    void (async () => {
      let failed = false;
      while (queued.current) {
        const sending = queued.current;
        queued.current = null;
        try {
          await run("crewVote", auth, { cycleId: c.cycleId, options: [...sending] });
        } catch {
          failed = true;
        }
      }
      saving.current = false;
      setVoteState(failed ? "error" : "saved");
      if (!failed) setTimeout(() => setVoteState((v) => (v === "saved" ? "idle" : v)), 2200);
    })();
  };
  const toggleDate = (i: number) => {
    const n = new Set(picked);
    if (n.has(i)) n.delete(i); else n.add(i);
    setPicked(n);
    saveVotes(n);
  };
  const goingIds = Object.entries(c.rsvps).filter(([, r]) => r === "in").map(([id]) => id);
  const going = goingIds.map((id) => names[id] || "Someone");
  const closes = toDate(c.pollClosesAt);
  const settled = c.state === "locked" || c.state === "booked";
  // Past its start time: it's on now (Leaf closes it out 2–4h later). No more
  // RSVP, cancel, stops or date changes (the place can still move); who's going and the chat stay.
  const startAt = toDate(c.startsAt);
  const started = settled && !!startAt && startAt <= new Date();
  // A game the crew goes to: tickets, not a table to book.
  const gameTickets = settled && !started && Boolean(c.chosenOption?.ticketUrl) && partySize === undefined;
  // Asked on the page itself: the app's web view has no confirm() dialog.
  const [confirmCancel, setConfirmCancel] = useState(false);
  // A party on Leaf's picks: the planner opened "Choose your own".
  const [swapSpots, setSwapSpots] = useState(false);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const stateWord = started ? "Happening now" : { picking: "Picking", polling: "Voting", locked: "Locked in", booked: "Booked" }[c.state as string];
  const who = c.trigger === "member_proposal" ? `${names[c.hostId || ""] || "A member"}'s idea`
    : c.trigger === "weather" ? "Nice day ahead"
    // First name only: "Shawn's birthday", not "Shawn Dates's birthday".
    : c.trigger === "birthday" ? `${(names[c.birthdayOfId || ""] || "Someone").split(" ")[0]}'s birthday`
    : c.trigger === "event" ? "It's on"
    : c.trigger === "free" ? (c.freeCount ? `${c.freeCount} of you are free` : "You're free") : "Up next";
  const chosen = c.chosenOption ? dayParts(c.chosenOption.date) : null;
  // A set night from a shared happening: the event is the headline, the place under it.
  const hap = settled ? c.happening || null : null;
  const hapTitle = hap?.title && c.venue?.name ? hap.title : null;
  // "Dinner at Apapachó" already says where: no "at Apapacho" under it.
  const plain = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const titleNamesPlace = Boolean(hapTitle && plain(hapTitle).includes(plain(c.venue!.name)));
  // A set birthday night: the party is the headline, where it is right under it, then Add to calendar.
  // A party still voting: say what the guest is doing, and who has the last word.
  const partyVote = c.state === "polling" && (c.trigger === "birthday" || partySize !== undefined);
  const decidedBy = c.decider === "host" ? names[c.birthdayOfId || c.hostId || ""] || null : null;
  const bday = settled && !hapTitle && c.venue?.name && (c.trigger === "birthday" || partySize !== undefined)
    ? `${names[c.birthdayOfId || ""] ? `${names[c.birthdayOfId || ""]}\u2019s` : "The"} Birthday` : null;
  // Any other set night: the plan's name is the headline and its first place sits under it,
  // like a birthday ("Meet up with Shawn at Ramirez Al Carbon", then the place and address).
  const planHead = settled && !bday && !hapTitle && c.venue?.name && c.planTitle ? c.planTitle : null;
  const placeUnder = Boolean(bday || planHead);
  // Voting on the place too: no one place heads the card (nor "Your pick") until the vote picks it.
  const placeVote = c.state === "polling" && (c.placeOptions?.length ?? 0) > 1;

  return (
    <Card className="flex flex-col gap-4 lg:gap-5">
      <div className="flex items-center justify-between gap-3">
        <Eyebrow>{bday && stateWord ? stateWord : stateWord ? `${who} · ${stateWord}` : who}</Eyebrow>
        {c.state === "polling" && closes && (
          <span className="text-xs text-fm-muted lg:text-[13px]">Closes {closes.toLocaleDateString("en-US", { weekday: "short", hour: "numeric" })}</span>
        )}
      </div>

      <div className="flex items-start gap-4 lg:gap-[18px]">
        {settled && chosen && (
          <div className="flex h-[72px] w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl border border-fm-line bg-fm-card lg:h-[84px] lg:w-[76px] lg:rounded-[18px]">
            <Mono className="text-[10px] text-fm-muted lg:text-[11px]">{chosen.month}</Mono>
            <span className="font-fm-serif text-[32px] leading-none lg:text-[38px]">{chosen.day}</span>
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-1">
          {c.eventWindow?.title && !hapTitle && (
            <Mono className="text-fm-accent">{c.eventWindow.kind === "movie" ? "Movie" : "Event"} · {c.eventWindow.title}</Mono>
          )}
          {c.withCrew && <Mono className="text-fm-accent">With {c.withCrew}</Mono>}
          {!placeVote && (c.pickedBy || c.crewPicked || c.addedBy) && (
            <Mono className="text-fm-accent">
              {c.pickedBy ? (c.pickedBy === "you" ? "Your pick" : `${c.pickedBy}\u2019s pick`)
                : c.crewPicked ? "The crew\u2019s pick"
                : c.addedBy === "you" ? "Added by you" : `Added by ${c.addedBy}`}
            </Mono>
          )}
          {c.theme?.label && (
            <span className="flex items-center gap-1">
              <Mono className="text-fm-accent">Theme · {c.theme.label}</Mono>
              {/* The host or organizer: not a theme night after all (the place changed, say). */}
              {(c.isHost || isOwner) && (
                <button
                  type="button"
                  aria-label={`Drop the theme ${c.theme.label}`}
                  title="Not a theme night"
                  disabled={busy !== null}
                  onClick={() => onAct("dropTheme", () => run("dropCrewNightTheme", auth, { cycleId: c.cycleId }))}
                  className="-my-2 flex h-8 w-8 items-center justify-center rounded-full text-fm-muted hover:text-fm-ink disabled:opacity-60"
                >
                  <X size={13} strokeWidth={2.4} aria-hidden />
                </button>
              )}
            </span>
          )}
          {/* A specials theme: the special that made this place fit ("Happy hour, Daily 9 PM–close"). */}
          {c.theme?.special && <p className="m-0 text-sm text-fm-ink-2">{c.theme.special}</p>}
          {settled && c.planId ? (
            // A set night is a plan: its title opens it (the app opens it natively).
            <a href={`/p/${c.planId}${c.myInviteId ? `?n=${c.myInviteId}` : ""}`} className="w-fit hover:underline decoration-fm-line underline-offset-4">
              <h2 className={`m-0 font-fm-serif font-normal leading-[1.05] ${planHead && planHead.length > 26 ? "text-[28px] lg:text-[34px]" : "text-[34px] lg:text-[40px]"}`}>{bday || hapTitle || planHead || c.venue?.name || (ev ? "Your night" : "Your plan")}</h2>
            </a>
          ) : placeVote || (c.state === "picking" && (c.proposedPlaces?.length ?? 0) > 1) ? (
            // A party before its vote: several spots are on the table, so no one place in the title.
            <h2 className="m-0 font-fm-serif text-[34px] font-normal leading-[1.05] lg:text-[40px]">Up for a vote</h2>
          ) : placeHref ? (
            // While it's voting, the place opens its page: the app's location detail, else Google Maps.
            <a href={placeHref} target={inApp ? undefined : "_blank"} rel="noreferrer" className="w-fit underline decoration-fm-line decoration-1 underline-offset-[6px] hover:decoration-fm-ink-2">
              <h2 className="m-0 font-fm-serif text-[34px] font-normal leading-[1.05] lg:text-[40px]">{c.venue?.name}</h2>
            </a>
          ) : (
            <h2 className="m-0 font-fm-serif text-[34px] font-normal leading-[1.05] lg:text-[40px]">{c.venue?.name || (partyVote ? `Help pick the ${ev ? "night" : "day"}` : "Picking a place…")}</h2>
          )}
          {placeUnder && (
            <a href={placeHref || undefined} target={inApp ? undefined : "_blank"} rel="noreferrer" className="mt-0.5 flex w-fit min-w-0 items-start gap-1.5 text-[15px] text-fm-ink hover:underline underline-offset-4">
              <MapPin size={15} aria-hidden className="mt-[3px] shrink-0 text-fm-accent" />
              <span className="min-w-0"><span className="font-semibold">{c.venue!.name}</span>{c.venue!.address ? <span className="text-fm-muted"> · {c.venue!.address}</span> : null}</span>
            </a>
          )}
          <p className="m-0 text-sm text-fm-muted">
            {placeUnder && c.chosenOption
              ? [chosen?.dow, timeLabel(c.chosenOption.time)].filter(Boolean).join(" · ")
              : placeVote
              ? `${c.placeOptions!.length} places · ${c.options.length} ${c.options.length === 1 ? "day" : "days"}`
              : settled && c.chosenOption
              ? [hapTitle && !titleNamesPlace ? `at ${c.venue?.name}` : null, chosen?.dow, timeLabel(c.chosenOption.time), c.venue?.address].filter(Boolean).join(" · ")
              : c.venue?.address && placeHref
                ? <a href={placeHref} target={inApp ? undefined : "_blank"} rel="noreferrer" className="hover:underline underline-offset-4">{c.venue.address}</a>
                : partyVote
                  ? [`${Object.keys(c.votes || {}).length} answered so far`, decidedBy ? `${decidedBy} makes the final pick` : null].filter(Boolean).join(" · ")
                  : c.venue?.address || cycleStatusLine(c, names)}
          </p>
          {/* The set night's forecast, once it's within ~10 days (refreshed every few hours). */}
          {bday && toDate(c.startsAt) && (
            <button type="button" onClick={() => downloadIcs(bday, toDate(c.startsAt)!, c)} className="mt-1 inline-flex w-fit items-center gap-2 rounded-full border border-fm-line px-3.5 py-1.5 text-[13px] font-semibold text-fm-ink hover:border-fm-ink-2">
              <CalendarDays size={14} aria-hidden /> Add to calendar
            </button>
          )}
          {settled && c.chosenOption && c.weather?.[c.chosenOption.date] && (
            <p className="m-0 flex items-center gap-1.5 text-sm text-fm-ink-2">
              <span className="font-fm-mono text-[10px] uppercase tracking-[0.1em] text-fm-muted">Forecast</span>
              <WeatherLine w={c.weather[c.chosenOption.date]} on={false} />
            </p>
          )}
          {settled && c.chosenOption && c.showtimes?.[c.chosenOption.date]?.bookingUrl && (
            <a href={c.showtimes[c.chosenOption.date].bookingUrl!} target="_blank" rel="noreferrer" className="w-fit text-sm font-semibold text-fm-ink underline underline-offset-4">
              Get tickets for the {timeLabel(c.showtimes[c.chosenOption.date].time)} showing
            </a>
          )}
          {hostRotation && c.hostId && (
            <p className="m-0 text-sm text-fm-ink-2">{c.isHost ? "You're hosting this one" : `${names[c.hostId] || "Someone"} is hosting`}</p>
          )}
          {c.closedThen && (
            <p className="m-0 text-sm text-fm-danger">
              {`${c.venue?.name || "The place"} looks closed then, going by its hours.${c.isHost || isOwner ? " Change the date or the place below." : " The host can change the date or the place."}`}
            </p>
          )}
        </div>
      </div>

      {c.invited === false && (
        <p className="m-0 text-xs text-fm-muted">You&rsquo;re sitting this one out (your pace). Answer here anyway if you want in.</p>
      )}
      {(() => {
        // Others off this round on their own pace, so nobody wonders why they haven't voted.
        const out = [...(c.sittingOut || [])];
        const mine = c.invited === false && meName ? out.indexOf(meName) : -1;
        if (mine >= 0) out.splice(mine, 1);
        if (!out.length) return null;
        const firsts = out.map((n) => n.split(" ")[0]);
        const who = firsts.length === 1 ? firsts[0] : `${firsts.slice(0, -1).join(", ")} and ${firsts[firsts.length - 1]}`;
        return <p className="m-0 text-xs text-fm-muted">{who} {firsts.length === 1 ? "is" : "are"} sitting this one out (their pace).</p>;
      })()}

      {c.state === "picking" && partySize !== undefined && c.options.length > 0 && (
        // A party before its first guest: what's on the table. The vote opens as soon as someone joins.
        <div className="flex flex-col gap-3">
          <Mono className="text-[10px] text-fm-muted">{c.options.length > 1 ? "The nights on the vote" : "The night"}</Mono>
          <div className="flex flex-wrap gap-2">
            {c.options.map((o) => {
              const d = new Date(`${o.date}T12:00:00`);
              return (
                <div key={o.date} className="flex w-[78px] flex-col items-center rounded-2xl border border-fm-line bg-fm-canvas py-2">
                  <Mono className="text-[10px] text-fm-muted">{d.toLocaleDateString("en-US", { weekday: "short" })}</Mono>
                  <span className="font-fm-serif text-[28px] leading-none">{d.getDate()}</span>
                  <span className="mt-0.5 text-[11px] text-fm-ink-2">{d.toLocaleDateString("en-US", { month: "short" })}{o.time ? ` ${timeLabel(o.time)}` : ""}</span>
                </div>
              );
            })}
          </div>
          {(c.placesLater || (c.spotsByLeaf && isOwner && swapSpots)) && <PartyAddSpots isOwner={isOwner} busy={busy === "partyPlaces"} onSave={(list) => onAct("partyPlaces", () => run("setPartyPlaces", auth, { places: list }))} />}
          {(c.proposedPlaces?.length ?? 0) > 0 && (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <Mono className="text-[10px] text-fm-muted">{c.spotsByLeaf ? ((c.proposedPlaces?.length ?? 0) > 1 ? "Leaf\u2019s picks on the vote" : "Leaf\u2019s pick") : (c.proposedPlaces?.length ?? 0) > 1 ? "The spots on the vote" : "The spot"}</Mono>
                {/* "Not sure yet" on /birthday: Leaf picked these; the planner can put their own in until the vote opens. */}
                {c.spotsByLeaf && isOwner && !swapSpots && (
                  <button type="button" onClick={() => setSwapSpots(true)} className="text-[13px] font-bold text-fm-accent underline-offset-4 hover:underline">Choose your own</button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {c.proposedPlaces!.map((p) => {
                  const info = typeof p === "string" ? { name: p, url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p)}`, photo: null, category: null } : p;
                  return (
                    // Opens the place (Google Maps: photos, menu, reviews).
                    // Every spot is the same size: photo (or the clay storefront), name, then the kind of place or "Open in Maps".
                    <a key={info.name} href={info.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-3 rounded-2xl border border-fm-line bg-fm-canvas py-2 pl-2 pr-3.5 text-fm-ink no-underline transition hover:border-fm-ink-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={info.photo || "/place-placeholder.jpg"} alt="" className="h-10 w-10 shrink-0 rounded-xl object-cover" />
                      <span className="flex min-w-0 flex-1 flex-col leading-tight">
                        <span className="truncate text-[15px] font-semibold">{info.name}</span>
                        <span className="truncate text-[12px] text-fm-muted">{info.category || "Open in Maps"}</span>
                      </span>
                      <ArrowUpRight size={14} className="shrink-0 text-fm-muted" aria-hidden />
                    </a>
                  );
                })}
              </div>
            </>
          )}
          <p className="m-0 text-[14px] text-fm-ink-2">The vote opens as soon as the first guest joins. Guests pick from these on the invite.</p>
          {/* Nobody's said yes yet: the planner can call it off (Leaf asks two days out). */}
          {c.waitingForQuorum && (c.isHost || isOwner) && (
            confirmCancel ? (
              <div className="flex flex-col gap-2.5 rounded-[18px] border border-fm-line px-4 py-3.5">
                <p className="m-0 text-sm leading-snug text-fm-ink">Call off the party? Nobody&rsquo;s said yes yet, so Leaf just stops sending invites.</p>
                <div className="flex flex-wrap gap-2">
                  <Button small disabled={busy !== null} onClick={() => onAct("cancelNight", () => run("cancelCrewNight", auth, { cycleId: c.cycleId }))}>
                    {busy === "cancelNight" ? "Calling it off…" : "Yes, call it off"}
                  </Button>
                  <Button small kind="ghost" disabled={busy !== null} onClick={() => setConfirmCancel(false)}>Keep it</Button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmCancel(true)} className="min-h-11 w-fit text-sm text-fm-muted underline underline-offset-4 hover:text-fm-danger">
                Call off the party
              </button>
            )
          )}
        </div>
      )}
      {c.state === "picking" && !(partySize !== undefined && c.options.length > 0) && (
        <p className="m-0 text-[15px] text-fm-ink-2">
          {c.schedule?.picked
            ? "The vote on which one to go to opens shortly."
            : c.waitingForQuorum
            ? `${joined} of ${quorum} needed have joined. Leaf starts planning as soon as the rest say IN.`
            : c.placeSuggestion || !isOwner
              ? "Waiting on a place. Once it's in the book, Leaf finds dates that work for everyone."
              : "Leaf is picking a place. You'll get the dates to vote on next."}
        </p>
      )}

      {c.state === "picking" && c.placeSuggestion && (
        <>
          <div className="flex flex-col gap-3 rounded-[18px] border border-fm-line px-4 py-4">
            <p className="m-0 text-[15px] leading-snug text-fm-ink">
              {c.placeSuggestion.why === "history" ? `Back to ${c.placeSuggestion.name}, like last time?` : `How about ${c.placeSuggestion.name}?`}
              {c.placeSuggestion.address && <span className="mt-0.5 block text-xs text-fm-muted">{c.placeSuggestion.address}</span>}
            </p>
            <div>
              <Button
                small
                disabled={busy !== null}
                onClick={() => onAct("addSuggested", () => run("addToCrewBook", auth, c.placeSuggestion!.locationId
                  ? { locationId: c.placeSuggestion!.locationId }
                  : { placeId: c.placeSuggestion!.placeId, venue: { name: c.placeSuggestion!.name, address: c.placeSuggestion!.address, lat: c.placeSuggestion!.lat, lng: c.placeSuggestion!.lng, placeId: c.placeSuggestion!.placeId } }))}
              >
                {busy === "addSuggested" ? "Adding…" : `Add ${c.placeSuggestion.name}`}
              </Button>
            </div>
          </div>
          <Link href={crewHref(auth, "book")} className="w-fit text-sm text-fm-muted underline underline-offset-4 hover:text-fm-ink">Pick somewhere else</Link>
        </>
      )}

      {c.state === "polling" && (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <p className="m-0 text-[15px] text-fm-ink-2">
              {areGames(c.options) && c.options.length > 1 ? "Which game should we go to? Tap every one you could make." : calendarSynced && c.fit?.some((f) => f.known > 0) ? "Picked around everyone's calendars. Tap any you'd go to." : `Which ${ev ? "nights" : "days"} work? Tap any you'd go to.`}
            </p>
            <span role="status" aria-live="polite" className={`shrink-0 text-xs ${voteState === "error" ? "text-fm-danger" : "text-fm-muted"}`}>
              {voteState === "saving" ? "Saving…" : voteState === "saved" ? "Saved ✓" : voteState === "error" ? "Didn't save — tap again" : ""}
            </span>
          </div>
          {!calendarSynced && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-fm-line-dim px-3.5 py-2.5">
              <p className="m-0 min-w-[200px] flex-1 basis-full text-[13px] leading-snug text-fm-ink-2 sm:basis-0">Connect your calendar and Leaf ticks the {ev ? "nights" : "days"} you&rsquo;re free.</p>
              <button
                type="button"
                onClick={() => onConnectCalendar("google")}
                disabled={busy !== null}
                className="h-9 shrink-0 rounded-full border border-fm-line px-3.5 text-[13px] font-semibold text-fm-ink hover:bg-fm-card disabled:opacity-50"
              >
                Google
              </button>
              <button
                type="button"
                onClick={() => onConnectCalendar("outlook")}
                disabled={busy !== null}
                className="h-9 shrink-0 rounded-full border border-fm-line px-3.5 text-[13px] font-semibold text-fm-ink hover:bg-fm-card disabled:opacity-50"
              >
                Outlook
              </button>
            </div>
          )}
          {c.combineOffer && (c.isHost || isOwner) && (
            <div className="flex flex-col gap-3 rounded-[18px] border border-fm-line bg-fm-card p-4">
              <p className="m-0 text-[15px] leading-snug text-fm-ink">
                {c.combineOffer.crewName} is already set for{" "}
                {c.options[c.combineOffer.optionIndex] ? `${dayParts(c.options[c.combineOffer.optionIndex].date).dow} ${dayParts(c.options[c.combineOffer.optionIndex].date).month} ${dayParts(c.options[c.combineOffer.optionIndex].date).day}` : `one of these ${ev ? "nights" : "days"}`}
                {c.combineOffer.venue ? ` at ${c.combineOffer.venue}` : ""}, with some of the same people. Combine them into one {ev ? "night" : "plan"}?
              </p>
              <p className="m-0 text-[13px] text-fm-muted">Combine invites everyone here to that {ev ? "night" : "plan"} and skips this round. Keep separate drops that date from this poll.</p>
              <div className="flex flex-wrap gap-2">
                <Button small disabled={busy !== null} onClick={() => onAct("combine", () => run("resolveCrewClash", auth, { cycleId: c.cycleId, choice: "combine" }))}>
                  {busy === "combine" ? "Combining…" : "Combine"}
                </Button>
                <Button small kind="ghost" disabled={busy !== null} onClick={() => onAct("combine", () => run("resolveCrewClash", auth, { cycleId: c.cycleId, choice: "separate" }))}>
                  Keep separate
                </Button>
              </div>
            </div>
          )}
          {((c.placeOptions?.length ?? 0) > 1 || (canAddPlace && c.state === "polling" && !c.venue?.fixed && c.venue?.name)) && (
            <PlaceVote c={c} auth={auth} decidedBy={decidedBy} names={names} meId={meId} book={book} canAdd={canAddPlace && c.state === "polling" && !c.venue?.fixed} busy={busy} onAct={onAct} />
          )}
          <ul className={`grid gap-2 lg:gap-2.5 ${areGames(c.options) ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-3"}`}>
            {c.options.map((o, i) => {
              const clash = c.clashes?.[String(i)];
              const p = dayParts(o.date);
              const on = picked.has(i);
              const baseCount = c.votes ? Object.values(c.votes).filter((v) => v.includes(i)).length : 0;
              // The count including this member's own taps, saved or not.
              const count = baseCount - (c.myVotes?.includes(i) ? 1 : 0) + (on ? 1 : 0);
              // Whoever added it, or the organizer or host, can take it off while nobody else has voted for it.
              // A date with no adder came with the round: it's whoever started it.
              const adder = o.addedBy || c.startedById || null;
              const othersFor = c.votes ? Object.entries(c.votes).filter(([id, v]) => id !== adder && v.includes(i)).length : 0;
              const canRemove = c.options.length > 1 && othersFor === 0 && (adder === meId || isOwner || c.isHost);
              return (
                <li key={`${o.date}|${o.time || ""}`} className="relative min-w-0">
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleDate(i)}
                    className={`flex h-full min-h-[116px] w-full flex-col items-start justify-between gap-1 rounded-[18px] border p-3 text-left transition lg:min-h-[124px] lg:rounded-[20px] lg:p-3.5 ${
                      on ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line bg-fm-canvas text-fm-ink hover:border-fm-ink-2"
                    }`}
                  >
                    <Mono className={`whitespace-nowrap ${on ? "" : "text-fm-muted"}`}>{p.dow}{o.time ? ` ${timeLabel(o.time)}` : ""}</Mono>
                    <span className="font-fm-serif text-[34px] leading-none lg:text-[38px]">{p.month} {p.day}</span>
                    {o.label && <span className={`w-full truncate text-[13px] font-semibold ${on ? "" : "text-fm-ink"}`}>{o.label}</span>}
                    {o.priceFrom ? <span className={`text-xs ${on ? "font-semibold" : "text-fm-ink-2"}`}>from ${o.priceFrom}</span> : null}
                    {c.weather?.[o.date] && <WeatherLine w={c.weather[o.date]} on={on} />}
                    <span className={`w-full min-w-0 text-xs ${on ? "font-semibold" : "text-fm-muted"}`}>
                      {count} can
                      {c.fit?.[i] && c.fit[i].known > 0 ? ` · ${c.fit[i].free} of ${c.fit[i].known} free` : ""}
                      {(c.freeBy?.[i] || []).length > 0 && (
                        <span className="mt-0.5 line-clamp-2 break-words">
                          Free: {(c.freeBy![i]).map((id) => (id === meId ? "You" : (members.find((m) => m.userId === id)?.name || "").split(/\s+/)[0])).filter(Boolean).join(", ")}
                        </span>
                      )}
                      {c.meLeftOut && c.myFree && <span className="mt-0.5 block truncate">{c.myFree.includes(i) ? "You\u2019re free" : "You\u2019re busy"}</span>}
                      {clash && <span className={`mt-0.5 block truncate ${on ? "" : "text-fm-danger"}`}>Clashes with {clash.crewName}</span>}
                    </span>
                  </button>
                  {canRemove && removingDate === i && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 rounded-[18px] border border-fm-line bg-fm-surface p-2 text-center lg:rounded-[20px]">
                      <span className="text-[13px] font-semibold">{`Take ${p.month} ${p.day} off?`}</span>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => { setRemovingDate(null); void onAct("removeDate", () => run("removeCrewPollDate", auth, { cycleId: c.cycleId, index: i })); }}
                        className="h-9 w-full rounded-full bg-fm-danger text-[13px] font-semibold text-fm-canvas disabled:opacity-50"
                      >
                        Take it off
                      </button>
                      <button type="button" onClick={() => setRemovingDate(null)} className="h-8 w-full rounded-full text-[13px] font-medium text-fm-ink-2">Keep</button>
                    </div>
                  )}
                  {canRemove && removingDate !== i && (
                    <button
                      type="button"
                      aria-label={`Take ${p.month} ${p.day}${o.label ? ` ${o.label}` : ""} off the vote`}
                      disabled={busy !== null}
                      onClick={() => setRemovingDate(i)}
                      className={`absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full ${on ? "text-fm-canvas/70 hover:text-fm-canvas" : "text-fm-muted hover:text-fm-ink"} disabled:opacity-50`}
                    >
                      <X size={14} strokeWidth={2.2} aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {weekMissLine(c.myWeekMisses) && <p className="m-0 text-xs leading-snug text-fm-muted">{weekMissLine(c.myWeekMisses)}</p>}
          {picked.size === 0 && (
            <button
              type="button"
              className="w-fit text-sm text-fm-muted underline underline-offset-4 hover:text-fm-ink"
              // Same as Skip this one: it sits them out (and calls the round off
              // when fewer than 2 are left). Unticking every date doesn't.
              onClick={() => { setPicked(new Set()); onAct("skip", () => run("sitOutCrewRound", auth, { cycleId: c.cycleId, out: true })); }}
            >
              {c.satOut ? "You're sitting this one out" : c.myVotes !== null && c.myVotes.length === 0 ? "You said none of these work" : "None of these work for me"}
            </button>
          )}
          {c.schedule
            ? c.options.length < MAX_GAMES && <AddGame cycle={c} auth={auth} busy={busy} onAct={onAct} />
            : <AddDates cycle={c} auth={auth} meId={meId} isOwner={isOwner} onAct={onAct} />}
        </>
      )}

      {/* Save time: before the night's picked, the host can have Leaf book whichever wins (a party only). */}
      {c.isHost && partySize !== undefined && (c.state === "polling" || c.state === "picking") && !c.venue?.fixed && (
        c.leafBookAhead ? (
          <div className="flex items-center gap-3 fm-book-in rounded-2xl bg-fm-canvas px-4 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center fm-check-pop rounded-full bg-fm-accent text-fm-canvas" aria-hidden><Check size={16} /></span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[15px] font-semibold text-fm-ink">Leaf will book it, free</span>
              <span className="text-[12px] text-fm-muted">As soon as the vote picks the place and time, Leaf calls and holds the table{partySize ? ` for ${partySize}` : ""}.</span>
            </span>
            <button type="button" disabled={busy !== null} onClick={() => onAct("leafunbook", () => run("cancelLeafBooking", auth, { cycleId: c.cycleId }))}
              className="shrink-0 text-xs text-fm-muted underline disabled:opacity-50">Undo</button>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => onAct("leafbook", () => run("requestLeafBooking", auth, { cycleId: c.cycleId }))}
            className="flex w-full items-center gap-3 rounded-2xl border border-fm-accent bg-fm-surface px-4 py-3 text-left transition hover:bg-fm-canvas disabled:opacity-50"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fm-accent text-fm-canvas" aria-hidden><Phone size={16} /></span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-fm-accent">Save time</span>
              <span className="text-[15px] font-semibold text-fm-ink">Have Leaf book the winner, free</span>
              <span className="text-[12px] text-fm-muted">Whichever place and time win the vote, Leaf calls and holds the table{partySize ? ` for ${partySize}` : ""}. Nothing to do on your end.</span>
            </span>
          </button>
        )
      )}

      {canSkip && (c.state === "polling" || c.state === "picking") && (
        confirmSkip ? (
          <div className="flex flex-col gap-2.5 rounded-[18px] border border-fm-line px-4 py-3.5">
            <p className="m-0 text-sm leading-snug text-fm-ink">{"Skip this round? Leaf tells the crew and picks it back up next time."}</p>
            <div className="flex flex-wrap gap-2">
              <Button small disabled={busy !== null} onClick={() => onAct("skip", () => run("skipCrewRound", auth, { calendarId: crewId }))}>
                {busy === "skip" ? "Skipping…" : "Yes, skip it"}
              </Button>
              <Button small kind="ghost" disabled={busy !== null} onClick={() => setConfirmSkip(false)}>Keep it</Button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmSkip(true)} className="min-h-11 w-fit text-sm text-fm-muted underline underline-offset-4 hover:text-fm-ink">
            Skip this one
          </button>
        )
      )}
      {settled && (
        <>
          <div className="flex items-center gap-2.5">
            {goingIds.length > 0 && (
              <div className="flex">
                {goingIds.slice(0, 5).map((id, i) => {
                  const m = members.find((x) => x.userId === id);
                  return (
                    <span key={id} className={i ? "-ml-2" : ""}>
                      <Avatar name={names[id] || "?"} src={m?.avatar} size={28} ring="ring-2 ring-fm-surface" />
                    </span>
                  );
                })}
                {goingIds.length > 5 && <span className="-ml-2"><MoreFaces count={goingIds.length - 5} size={28} ring="ring-2 ring-fm-surface" /></span>}
              </div>
            )}
            {/* Up to three names, then how many more: a big crew's list doesn't run on. */}
            <span className="min-w-0 text-sm text-fm-ink-2">
              {going.length === 0 ? "Nobody's said IN yet"
                : going.length <= 3 ? `${going.join(", ")} going`
                : `${going.slice(0, 2).join(", ")} and ${going.length - 2} more going`}
            </span>
          </div>

          {/* A vote on a new date is the thing to answer first. */}
          {settled && !started && c.redate && <RedateVote cycle={c} auth={auth} busy={busy} onAct={onAct} canDecide={Boolean(c.isHost || isOwner)} />}

          {!started && <div role="group" aria-label="Your RSVP" className="grid grid-cols-2 gap-1 rounded-full border border-fm-line-dim bg-fm-canvas p-1">
            {([["in", "I'm in", true],["out", c.myRsvp === "out" ? "You're out" : "Can't make it", false]] as const).map(([key, label, goingVal]) => {
              const on = c.myRsvp === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={on}
                  disabled={busy !== null}
                  onClick={() => onAct(key, () => run("crewRsvp", auth, { cycleId: c.cycleId, going: goingVal }))}
                  className={`flex h-11 items-center justify-center gap-1.5 rounded-full text-[15px] transition disabled:opacity-60 ${
                    on ? "bg-fm-ink font-semibold text-fm-canvas" : "font-medium text-fm-ink-2 hover:text-fm-ink"
                  }`}
                >
                  {on && key === "in" && <Check size={16} strokeWidth={2.4} aria-hidden />}
                  {label}
                </button>
              );
            })}
          </div>}

          {!started && c.isHost && c.state === "locked" && !c.venue?.fixed && !c.noBookingNeeded && c.leafBooking && (
            <div className="flex flex-col gap-3 rounded-[18px] bg-fm-card px-4 py-3.5">
              <LeafBookingProgress requestedAt={c.leafBooking.requestedAt} calling={Boolean(c.leafBooking.callingAt)} booked={false} />
              <p className="m-0 text-sm leading-snug text-fm-ink-2">Leaf is booking this one{partySize ? ` for ${partySize}` : ""}. You&rsquo;ll get a text as soon as the table&rsquo;s held, usually within a few hours.</p>
              <div className="flex flex-wrap gap-2">
                <Button kind="ghost" small disabled={busy !== null} onClick={() => onAct("leafunbook", () => run("cancelLeafBooking", auth, { cycleId: c.cycleId }))}>
                  I&rsquo;ll book it myself
                </Button>
              </div>
            </div>
          )}
          {gameTickets && (
            <GameTickets c={c} going={going.length} waiting={members.filter((m) => m.status === "in" && m.userId && !c.rsvps[m.userId]).length} who={names[c.hostId || ""] || ""} busy={busy} onAct={onAct} auth={auth} />
          )}
          {!gameTickets && !started && c.isHost && c.state === "locked" && !c.venue?.fixed && !c.noBookingNeeded && !c.leafBooking && (
            <div className="flex flex-col gap-3 rounded-[18px] bg-fm-card px-4 py-3.5">
              {c.leafBookingFailed && (
                <p className="m-0 text-sm leading-snug text-fm-ink">
                  Leaf couldn&rsquo;t book {c.leafBookingFailed.venue || "it"}. Move the night or change the place and ask Leaf again, or book it yourself.
                </p>
              )}
              <p className="m-0 text-sm leading-snug text-fm-ink-2">You&rsquo;re booking this one. Tap when it&rsquo;s done and Leaf tells everyone.</p>
              {c.venue?.name && (
                <a
                  href={c.venue.website || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([c.venue.name, c.venue.address].filter(Boolean).join(" "))}${c.venue.placeId ? `&query_place_id=${encodeURIComponent(c.venue.placeId)}` : ""}`}
                  target="_blank" rel="noreferrer"
                  className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-fm-ink underline underline-offset-4"
                >
                  Book at {c.venue.name}<ArrowUpRight size={14} aria-hidden />
                </a>
              )}
              {partySize !== undefined && <p className="m-0 text-[13px] leading-snug text-fm-muted">{bookingTips(partySize)}</p>}
              <div className="flex flex-wrap gap-2">
                <Button kind="ghost" small disabled={busy !== null} onClick={() => onAct("booked", () => run("markCrewBooked", auth, { cycleId: c.cycleId }))}>
                  Booked
                </Button>
                <Button kind="ghost" small disabled={busy !== null} onClick={() => onAct("nobook", () => run("markCrewNoBooking", auth, { cycleId: c.cycleId }))}>
                  No booking needed
                </Button>
              </div>
              {partySize !== undefined && (
                // Not another way to say it's done: Leaf's team does the booking. Its own row, in the accent.
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => onAct("leafbook", () => run("requestLeafBooking", auth, { cycleId: c.cycleId }))}
                  className="flex w-full items-center gap-3 rounded-2xl border border-fm-accent bg-fm-surface px-4 py-3 text-left transition hover:bg-fm-canvas disabled:opacity-50"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fm-accent text-fm-canvas" aria-hidden><Phone size={16} /></span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[15px] font-semibold text-fm-ink">Have Leaf book it</span>
                    <span className="text-[12px] text-fm-muted">Leaf calls {c.venue?.name || "the place"} and holds the table{partySize ? ` for ${partySize}` : ""}</span>
                  </span>
                </button>
              )}
            </div>
          )}
          {!started && c.isHost && c.state === "locked" && c.noBookingNeeded && (
            <p className="m-0 text-sm text-fm-muted">No booking needed. Leaf won&rsquo;t remind you about it.</p>
          )}
          {c.state === "booked" && c.isHost && c.leafBooking && (
            // Only the host asked Leaf, so only they see how it went.
            <div className="flex flex-col gap-2 rounded-[18px] bg-fm-card px-4 py-3.5">
              <LeafBookingProgress requestedAt={c.leafBooking.requestedAt} calling booked />
              <p className="m-0 text-sm leading-snug text-fm-ink-2">Leaf booked it{partySize ? ` for ${partySize}` : ""}. Everyone going got a text.</p>
            </div>
          )}
          {c.state === "booked" && !gameTickets && !(c.isHost && c.leafBooking) && (
            <p className="m-0 flex items-center gap-1.5 text-sm text-fm-ink-2"><Check size={16} aria-hidden /> Booked</p>
          )}
          {c.myInviteId && (
            // The plan's own chat, same link Leaf texts: the app opens it
            // natively; on the web it offers the app (or the web chat if signed in).
            <a
              href={`/c/${c.myInviteId}${inApp ? "?inapp=1" : ""}`}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-fm-line text-[15px] font-semibold text-fm-ink hover:bg-fm-card"
            >
              <MessageCircle size={17} aria-hidden /> Chat with the group
            </a>
          )}
          {hap && <HappeningAbout key={c.cycleId} h={hap} />}
        </>
      )}
      {/* A stop after the night's place: suggestions to upvote, the host adds one. */}
      {!started && ["polling", "locked", "booked"].includes(c.state) && c.venueLocationId && !c.venue?.custom && (
        <SecondStop auth={auth} cycleId={c.cycleId} inApp={inApp} />
      )}
      {/* Still offered once it's on: a crew that moves mid-night can say so (until Leaf closes it out).
          A crew's set place too (one place, or picked at setup): it changes this night only. */}
      {["polling", "locked", "booked"].includes(c.state) && (c.isHost || isOwner) && (
        <ChangePlace cycle={c} auth={auth} busy={busy} onAct={onAct} />
      )}
      {/* On now: the place can still be put right, quietly. */}
      {started && (c.isHost || isOwner) && (!c.venue?.fixed || c.venue?.custom) && (
        <ChangePlace cycle={c} auth={auth} busy={busy} onAct={onAct} actual />
      )}
      {/* Everyone else: "go here instead" lands in the group chat, where the host can swap it in. */}
      {!started && ["locked", "booked"].includes(c.state) && !(c.isHost || isOwner) && c.venueLocationId && !c.venue?.custom && (
        <ChangePlace cycle={c} auth={auth} busy={busy} onAct={onAct} suggest />
      )}
      {settled && !started && !c.redate && (c.isHost || isOwner) && <ChangeDate cycle={c} auth={auth} busy={busy} onAct={onAct} />}
      {/* Last in the card, under changing the place and the date: calling it off is the final resort. */}
      {settled && !started && (c.isHost || isOwner) && (
        confirmCancel ? (
          <div className="flex flex-col gap-2.5 rounded-[18px] border border-fm-line px-4 py-3.5">
            <p className="m-0 text-sm leading-snug text-fm-ink">
              {`Cancel ${chosen ? `${chosen.dow} ${chosen.month} ${chosen.day}` : "this plan"} for everyone? Leaf tells the people invited it\u2019s off.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button small disabled={busy !== null} onClick={() => onAct("cancelNight", () => run("cancelCrewNight", auth, { cycleId: c.cycleId }))}>
                {busy === "cancelNight" ? "Cancelling…" : "Yes, cancel it"}
              </Button>
              <Button small kind="ghost" disabled={busy !== null} onClick={() => setConfirmCancel(false)}>Keep it</Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmCancel(true)}
            className="min-h-11 w-fit text-sm text-fm-muted underline underline-offset-4 hover:text-fm-danger"
          >
            Cancel plan
          </button>
        )
      )}
    </Card>
  );
}

/**
 * Organizer or this round's host, while it's voting or once the night is set:
 * switch the place. Dates (or the set day and time) stay; Leaf tells the crew. When
 * someone added a place before anyone voted, it's offered first.
 */
/**
 * The night that just happened (a day and a half after it starts): where, who
 * went, How was it? and the bill. The RSVP, booking, cancel and chat
 * controls are gone; underneath, when the next round starts.
 */
export function LastNightCard({ night, meId, auth, split, onSplit, nextRoundAt, onChanged }: {
  night: LastNight; meId: string | null; auth: CrewAuth; split: CrewSplit | null; onSplit: (s: CrewSplit | null) => void; nextRoundAt: string | null;
  /** After "We ended up somewhere else": reload the page. */
  onChanged?: () => Promise<unknown> | void;
}) {
  const [fixBusy, setFixBusy] = useState<string | null>(null);
  const fixAct = async (key: string, fn: () => Promise<unknown>) => {
    setFixBusy(key);
    try { await fn(); await onChanged?.(); } catch { /* the card stays as it was */ } finally { setFixBusy(null); }
  };
  const [rating, setRating] = useState<"up" | "down" | null>(night.myRating);
  const [saving, setSaving] = useState(false);
  const [attendance, setAttendance] = useState<"yes" | "no" | null>(night.myAttendance ?? null);
  const [photos, setPhotos] = useState(night.photos ?? []);
  // Said they made it, or nothing yet and they'd said yes to the night.
  const wasThere = attendance === "yes" || (attendance === null && night.iWent);
  const answer = async (attended: boolean) => {
    const before = attendance;
    setAttendance(attended ? "yes" : "no");
    try { await run("setCrewNightAttendance", auth, { cycleId: night.cycleId, attended }); }
    catch { setAttendance(before); }
  };
  const start = toDate(night.startsAt);
  const evening = eveningAt(night.startsAt);
  const today = start && start.toDateString() === new Date().toDateString();
  const yesterday = start && start.toDateString() === new Date(Date.now() - 86_400_000).toDateString();
  const when = today ? (evening ? "Tonight" : "Today") : yesterday ? (evening ? "Last night" : "Yesterday") : start?.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) || "Last time";
  const first = (n: string) => n.split(/\s+/)[0];
  const wentLine = (() => {
    // "You and Gregory went": you first, when you were there.
    const names = [
      ...(night.went.some((p) => p.userId === meId) ? ["You"] : []),
      ...night.went.filter((p) => p.userId !== meId).map((p) => first(p.name)),
    ];
    if (!names.length) return null;
    const list = names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return `${list} went`;
  })();
  const rate = async (value: "up" | "down") => {
    const next = rating === value ? null : value;
    setRating(next);
    setSaving(true);
    try { await run("rateCrewNight", auth, { cycleId: night.cycleId, rating: next }); }
    catch { setRating(rating); }
    finally { setSaving(false); }
  };
  const ratingBtn = (value: "up" | "down", label: string, emoji: string) => (
    <button
      type="button"
      aria-pressed={rating === value}
      disabled={saving}
      onClick={() => void rate(value)}
      className={`flex h-12 flex-1 items-center justify-center gap-2 rounded-full border text-[15px] font-semibold transition ${
        rating === value ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink hover:border-fm-ink-2"
      }`}
    >
      <span aria-hidden>{emoji}</span> {label}
    </button>
  );
  return (
    <Card className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <Eyebrow>{when}</Eyebrow>
        <h3 className="m-0 font-fm-serif text-[34px] font-normal leading-[1.05] lg:text-[40px]">{night.venue?.name || "Your night out"}</h3>
        {wentLine && <p className="m-0 text-[15px] text-fm-ink-2">{wentLine}</p>}
      </div>

      {night.canFixPlace && (!night.venue?.fixed || night.venue?.custom) && (
        <ChangePlace cycle={{ cycleId: night.cycleId, venue: night.venue, state: "done" }} auth={auth} busy={fixBusy} onAct={fixAct} actual />
      )}

      {night.myInviteId && (
        <div className="flex flex-col gap-2.5">
          <p className="m-0 text-[15px] text-fm-ink">Did you make it?</p>
          {/* Side by side at any width, like "How was it?" below. */}
          <div className="flex gap-2">
            {([["yes", "I went", true], ["no", "Couldn't make it", false]] as const).map(([value, label, attended]) => (
              <button
                key={value}
                type="button"
                aria-pressed={attendance === value}
                onClick={() => void answer(attended)}
                className={`h-11 min-w-0 flex-1 whitespace-nowrap rounded-full border px-3 text-sm font-semibold transition ${
                  attendance === value ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink hover:border-fm-ink-2"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {wasThere && (
        <div className="flex flex-col gap-2.5">
          <p className="m-0 text-[15px] text-fm-ink">How was it?</p>
          <div className="flex gap-2">
            {ratingBtn("up", "Good one", "👍")}
            {ratingBtn("down", "Not again", "👎")}
          </div>
          {rating && <p className="m-0 text-xs text-fm-muted">{rating === "up" ? "Noted. Leaf keeps it in the mix." : "Noted. If most of the crew agrees, Leaf stops suggesting it."}</p>}
        </div>
      )}

      {(photos.length > 0 || (night.uploadsOpen && night.myInviteId && attendance !== "no")) && (
        <div className="flex flex-col gap-2.5">
          <p className="m-0 text-[15px] text-fm-ink">{photos.length ? `Photos · ${photos.length}` : "Got photos?"}</p>
          <PhotoStrip photos={photos} />
          {night.uploadsOpen && night.myInviteId && night.photoLimits && attendance !== "no" && (
            <AddPhotos
              inviteId={night.myInviteId}
              limits={night.photoLimits}
              mine={photos.filter((p) => p.uploaderId === meId).length}
              onUploaded={(p) => setPhotos((ps) => [p, ...ps])}
            />
          )}
        </div>
      )}

      {split && (split.receipt || split.went) && <CrewMoneyCard kind="after" split={split} auth={auth} onChange={onSplit} />}


      {nextRoundAt && (
        <p className="m-0 border-t border-fm-line-dim pt-4 text-sm text-fm-muted">
          What&rsquo;s next: Leaf starts the next round around {new Date(nextRoundAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}.
        </p>
      )}
    </Card>
  );
}

const MAX_POLL_DATES = 5;

/**
 * Add dates: anyone in the crew taps days on a calendar to put them on the
 * vote (5 dates in all), and taps one again to take it off (one they added,
 * or as organizer or host, while nobody else has voted for it). Each tap
 * saves by itself, in order, and the page refreshes once they're all in. A
 * dot: their calendar shows them free that day. New dates go on the end at
 * the vote's time (or the one they set), counted as theirs.
 */
function AddDates({ cycle: c, auth, meId, isOwner, onAct }: { cycle: CycleView; auth: CrewAuth; meId: string; isOwner: boolean; onAct: (key: string, fn: () => Promise<unknown>) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [time, setTime] = useState(c.options.find((o) => o.time)?.time || "19:00");
  const [freeDays, setFreeDays] = useState<string[] | null>(null);
  // Taps not on the page yet: date -> what it'll be.
  const [pending, setPending] = useState<Record<string, "add" | "remove">>({});
  const [error, setError] = useState("");
  const chain = useRef<Promise<void>>(Promise.resolve());
  const inFlight = useRef(0);
  // The vote's dates as the server has them, ahead of the page's next refresh.
  const serverDates = useRef<string[]>(c.options.map((o) => o.date));
  useEffect(() => {
    if (inFlight.current === 0) serverDates.current = c.options.map((o) => o.date);
  }, [c.options]);

  const onVote = (d: string) => c.options.some((o) => o.date === d);
  const isOn = (d: string) => (pending[d] ? pending[d] === "add" : onVote(d));
  const first = addDays(todayYmd(), 1);
  const latest = c.options.reduce((m, o) => (o.date > m ? o.date : m), "");
  const last = [addDays(first, 41), latest].sort().pop()!;
  const days = (() => { const out: string[] = []; for (let d = first; d <= last; d = addDays(d, 1)) out.push(d); return out; })();
  const count = days.filter(isOn).length + c.options.filter((o) => o.date < first || o.date > last).length;

  // Whoever added a date (one the round came with: whoever started it), or the
  // organizer or host, can take it off while nobody else has voted for it.
  // Null when they can, else why not.
  const whyNotOff = (d: string) => {
    if (pending[d] === "add") return null;
    const i = c.options.findIndex((o) => o.date === d);
    if (i < 0) return null;
    if (c.options.length <= 1) return "The vote needs at least one date.";
    const adder = c.options[i].addedBy || c.startedById || null;
    const othersFor = c.votes ? Object.entries(c.votes).filter(([id, v]) => id !== adder && v.includes(i)).length : 0;
    if (othersFor > 0) return "Others voted for that one, so it stays.";
    return adder === meId || isOwner || c.isHost ? null : "Only whoever added that one can take it off.";
  };

  const save = (d: string, kind: "add" | "remove") => {
    setError("");
    setPending((p) => ({ ...p, [d]: kind }));
    inFlight.current += 1;
    const at = time;
    chain.current = chain.current.then(async () => {
      try {
        if (kind === "add") {
          await run("addCrewPollDate", auth, { cycleId: c.cycleId, date: d, time: at });
          serverDates.current = [...serverDates.current, d];
        } else {
          const index = serverDates.current.indexOf(d);
          if (index >= 0) {
            await run("removeCrewPollDate", auth, { cycleId: c.cycleId, index });
            serverDates.current = serverDates.current.filter((_, i) => i !== index);
          }
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn\u2019t save that date");
      }
      inFlight.current -= 1;
      if (inFlight.current === 0) {
        await onAct("addDate", async () => {});
        setPending({});
      }
    });
  };

  const tap = (d: string) => {
    if (isOn(d)) {
      const why = whyNotOff(d);
      if (why) setError(why);
      else save(d, "remove");
    } else if (count < MAX_POLL_DATES) save(d, "add");
  };

  const show = async () => {
    setOpen(true);
    if (freeDays === null) {
      const r = await run<{ days?: string[] | null }>("getCrewFreeDates", auth, { cycleId: c.cycleId, days: 42 }).catch(() => ({ days: null }));
      setFreeDays(r.days || []);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => void show()} className="flex min-h-11 w-fit items-center gap-1.5 text-sm text-fm-ink-2 underline underline-offset-4 hover:text-fm-ink">
        <Plus size={15} aria-hidden /> Add dates
      </button>
    );
  }
  const free = new Set(freeDays || []);
  return (
    <div className="flex flex-col gap-2.5 rounded-[18px] border border-fm-line p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-fm-ink">Add dates</span>
        <label className="flex items-center gap-1.5 text-sm text-fm-muted">
          at
          <input type="time" value={time} onChange={(e) => setTime(e.target.value || time)} aria-label="Time for new dates"
            className="h-9 rounded-lg border border-fm-line bg-fm-canvas px-2 text-[15px] text-fm-ink [color-scheme:dark] focus:border-fm-accent focus:outline-none" />
        </label>
      </div>
      <DayCalendar
        first={first}
        last={last}
        label="Add dates"
        day={(d) => {
          const on = isOn(d);
          return { on, saving: Boolean(pending[d]), dot: free.has(d), disabled: !on && count >= MAX_POLL_DATES };
        }}
        onTap={tap}
      />
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-fm-muted">
        <span>{count >= MAX_POLL_DATES ? `${MAX_POLL_DATES} dates is the most. Tap one to take it off.` : `Tap days to add them. Up to ${MAX_POLL_DATES}.`}</span>
        {free.size > 0 && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-fm-accent" /> You look free</span>}
      </span>
      {error && <span className="text-[13px] text-fm-danger">{error}</span>}
      <button type="button" onClick={() => setOpen(false)} className="min-h-11 w-fit text-sm font-semibold text-fm-accent">Done</button>
    </div>
  );
}

/** Organizer: the crew's name, edited in place. Its page, texts and plans follow. */
function CrewNameRow({ name, busy, onSave }: { name: string; busy: string | null; onSave: (name: string) => Promise<void> }) {
  const [draft, setDraft] = useState(name);
  const clean = draft.replace(/\s+/g, " ").trim();
  const changed = clean.length >= 2 && clean !== name;
  return (
    <form className="py-4" onSubmit={(e) => { e.preventDefault(); if (changed) void onSave(clean); }}>
      <label htmlFor="crew-name" className="block text-[15px] font-semibold">Crew name</label>
      <div className="mt-2 flex gap-2">
        <input
          id="crew-name"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={60}
          className="h-11 min-w-0 flex-1 rounded-xl border px-3 text-[16px]"
        />
        <Button small type="submit" disabled={busy !== null || !changed}>{busy === "rename" ? "Saving…" : "Save"}</Button>
      </div>
      <p className="mb-0 mt-2 text-xs text-fm-muted">Everyone sees it: the crew page, Leaf&rsquo;s texts, and new plans.</p>
    </form>
  );
}

/** Another crew's plan around then: who (you, or a first name), which crew, what time. Older servers sent `true`. */
type MoveClash = { you: boolean; who: string | null; crew: string | null; time: string | null };
function clashLine(c: MoveClash | boolean): string {
  if (c === true) return "Someone here has another crew\u2019s plan around then";
  if (!c) return "";
  const what = `${c.crew || "another crew"}${c.time ? ` at ${timeLabel(c.time)}` : ""}`;
  return c.you ? `You have ${what}` : `${c.who || "Someone here"} has ${what}`;
}
type MoveOption = { date: string; time: string; free: number | null; known: number | null; clash: MoveClash | boolean | null; weather: { temp: string | null; text: string | null; icon: string | null; rain: number | null } | null };

/**
 * A set night's "Change the date" (host or organizer): the best dates in the
 * next two weeks at the night's time, by who's free, with the forecast at the
 * place. Tap one, confirm, and the plan moves; the crew hears about it.
 * "Or any date" moves it to a day and time of the host's own (moveCrewNight
 * takes any day that hasn't passed).
 */
function ChangeDate({ cycle: c, auth, busy, onAct }: { cycle: CycleView; auth: CrewAuth; busy: string | null; onAct: (key: string, fn: () => Promise<unknown>) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<MoveOption[] | null>(null);
  const [failed, setFailed] = useState("");
  const [picked, setPicked] = useState<MoveOption | null>(null);
  const [anyDate, setAnyDate] = useState("");
  const [anyTime, setAnyTime] = useState(c.chosenOption?.time || "19:00");
  const today = new Date().toLocaleDateString("en-CA");
  const show = async () => {
    setOpen(true);
    setFailed("");
    try {
      setOptions((await run<{ options: MoveOption[] }>("getCrewMoveOptions", auth, { cycleId: c.cycleId })).options);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : "Couldn't load dates.");
      setOptions([]);
    }
  };
  const close = () => { setOpen(false); setPicked(null); setOptions(null); setAnyDate(""); };
  const label = (o: MoveOption) => { const p = dayParts(o.date); return `${p.dow}, ${p.month} ${p.day} · ${timeLabel(o.time)}`; };
  if (!open) return <div><Button small kind="ghost" onClick={() => void show()}>Change the date</Button></div>;
  return (
    <div className="flex flex-col gap-2.5 rounded-[18px] border border-fm-line p-3">
      <Mono className="px-1 text-fm-muted">Same place and time · best dates for the crew</Mono>
      {options === null && <p className="m-0 px-1 text-sm text-fm-muted">Checking who&rsquo;s free…</p>}
      {failed && <p className="m-0 px-1 text-sm text-fm-danger">{failed}</p>}
      {picked ? (
        <div className="flex flex-col gap-2.5 px-1">
          <p className="m-0 text-sm leading-snug text-fm-ink">Move it to <b>{label(picked)}</b>? Leaf tells everyone invited, and who said yes stays yes.</p>
          <div className="flex flex-wrap gap-2">
            <Button small disabled={busy !== null} onClick={() => void onAct("moveNight", () => run("moveCrewNight", auth, { cycleId: c.cycleId, date: picked.date, time: picked.time })).then(close)}>
              {busy === "moveNight" ? "Moving…" : "Yes, move it"}
            </Button>
            <Button small kind="ghost" disabled={busy !== null} onClick={() => setPicked(null)}>Pick another</Button>
          </div>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {(options || []).map((o) => (
            <li key={o.date}>
              <button type="button" onClick={() => setPicked(o)} className="flex w-full flex-col items-start gap-0.5 rounded-2xl border border-fm-line bg-fm-canvas px-4 py-3 text-left hover:border-fm-ink-2">
                <span className="text-[15px] font-semibold text-fm-ink">{label(o)}</span>
                <span className="text-xs text-fm-muted">
                  {[o.known ? `${o.free} of ${o.known} free` : "No calendars to check", o.weather ? [o.weather.temp ? `${String(o.weather.temp).replace(/[^\d-]/g, "")}°` : null, o.weather.rain != null && o.weather.rain >= 40 ? `${o.weather.rain}% rain` : o.weather.text].filter(Boolean).join(" · ") : null].filter(Boolean).join(" · ")}
                </span>
                {o.clash && <span className="text-xs text-fm-danger">{clashLine(o.clash)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!picked && options !== null && (
        <div className="flex flex-col gap-2 px-1">
          <Mono className="text-fm-muted">Or any date</Mono>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (anyDate && anyTime) setPicked({ date: anyDate, time: anyTime, free: null, known: null, clash: null, weather: null });
            }}
          >
            <input type="date" min={today} value={anyDate} onChange={(e) => setAnyDate(e.target.value)} aria-label="New date"
              className="h-11 rounded-xl border border-fm-line bg-fm-canvas px-3 text-[16px] text-fm-ink [color-scheme:dark] focus:border-fm-accent focus:outline-none" />
            <input type="time" value={anyTime} onChange={(e) => setAnyTime(e.target.value)} aria-label="New time"
              className="h-11 rounded-xl border border-fm-line bg-fm-canvas px-3 text-[16px] text-fm-ink [color-scheme:dark] focus:border-fm-accent focus:outline-none" />
            <Button small type="submit" disabled={busy !== null || !anyDate || !anyTime}>Use it</Button>
          </form>
        </div>
      )}
      {!picked && (
        <div className="flex flex-col gap-1 border-t border-fm-line-dim px-1 pt-2.5">
          <Button small kind="ghost" disabled={busy !== null} onClick={() => void onAct("redate", () => run("startCrewRedate", auth, { cycleId: c.cycleId })).then(close)}>
            {busy === "redate" ? "Asking…" : "Let the crew vote instead"}
          </Button>
          <p className="m-0 text-xs text-fm-muted">Everyone invited votes on this date and the best others for a day. The night stays set meanwhile.</p>
        </div>
      )}
      <button type="button" onClick={close} className="min-h-11 w-fit text-sm text-fm-muted underline underline-offset-4">Never mind</button>
    </div>
  );
}

/**
 * A set night's date vote: tap the dates that work (saved as you tap), see
 * how many each has, and the forecast. It closes after a day, or once
 * everyone's voted; the host can decide early. A tie keeps the current date.
 */
function RedateVote({ cycle: c, auth, busy, onAct, canDecide }: { cycle: CycleView; auth: CrewAuth; busy: string | null; onAct: (key: string, fn: () => Promise<unknown>) => Promise<void>; canDecide: boolean }) {
  const r = c.redate!;
  const [mine, setMine] = useState<Set<number>>(new Set(r.myVotes || []));
  const save = (next: Set<number>) => {
    setMine(next);
    void onAct("redateVote", () => run("voteCrewRedate", auth, { cycleId: c.cycleId, picks: [...next] }));
  };
  const toggle = (i: number) => { const next = new Set(mine); if (next.has(i)) next.delete(i); else next.add(i); save(next); };
  const closes = new Date(r.closesAt);
  return (
    <div className="flex flex-col gap-2.5 rounded-[18px] border border-fm-accent p-3">
      <div className="px-1">
        <Mono className="text-fm-accent">New date?</Mono>
        <p className="mb-0 mt-1 text-sm text-fm-ink-2">
          {r.byName ? `${r.byName} asked the crew.` : "The crew is voting."} Tap the dates that work. Closes {closes.toLocaleDateString("en-US", { weekday: "short", hour: "numeric" })}.
        </p>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {/* The new dates first; the date it's set for last. */}
        {r.options.map((o, i) => ({ o, i })).sort((a, b) => Number(Boolean(a.o.current)) - Number(Boolean(b.o.current))).map(({ o, i }) => {
          const p = dayParts(o.date);
          const on = mine.has(i);
          const count = o.votes - (r.myVotes?.includes(i) ? 1 : 0) + (on ? 1 : 0);
          const w = o.weather;
          return (
            <li key={o.date}>
              <button
                type="button"
                aria-pressed={on}
                disabled={busy !== null && busy !== "redateVote"}
                onClick={() => toggle(i)}
                className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left ${on ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line bg-fm-canvas text-fm-ink hover:border-fm-ink-2"}`}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-semibold">{p.dow}, {p.month} {p.day} · {timeLabel(o.time)}{o.current ? " · now" : ""}</span>
                  <span className={`text-xs ${on ? "" : "text-fm-muted"}`}>
                    {[o.known ? `${o.free} of ${o.known} free` : null, w ? [w.temp ? `${String(w.temp).replace(/[^\d-]/g, "")}°` : null, w.rain != null && w.rain >= 40 ? `${w.rain}% rain` : w.text].filter(Boolean).join(" · ") : null].filter(Boolean).join(" · ") || (o.current ? "The date it's set for" : "")}
                  </span>
                </span>
                <span className={`shrink-0 text-xs font-semibold ${on ? "" : "text-fm-ink-2"}`}>{count} can</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-4 px-1">
        {mine.size === 0 && r.myVotes === null && (
          <button type="button" onClick={() => save(new Set())} className="min-h-11 text-sm text-fm-muted underline underline-offset-4 hover:text-fm-ink">None of these work</button>
        )}
        {canDecide && (
          <button type="button" disabled={busy !== null} onClick={() => void onAct("redateDecide", () => run("decideCrewRedate", auth, { cycleId: c.cycleId }))} className="min-h-11 text-sm font-semibold text-fm-ink-2 underline underline-offset-4 hover:text-fm-ink">
            {busy === "redateDecide" ? "Deciding…" : `Decide now · ${r.voters} voted`}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Change a round's place, or with `actual` (a night that's on now or just
 * happened): "We ended up somewhere else", which quietly puts the record
 * right (setCrewNightPlace) instead of telling the crew. With `suggest` (not
 * the host): the pick is only posted to the group chat (suggestCrewPlaceSwap).
 */
function ChangePlace({ cycle: c, auth, busy, onAct, actual = false, suggest = false }: {
  cycle: Pick<CycleView, "cycleId" | "venue" | "state" | "swapOffer">;
  auth: CrewAuth; busy: string | null; onAct: (key: string, fn: () => Promise<unknown>) => Promise<void>; actual?: boolean; suggest?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [book, setBook] = useState<BookSpot[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [elsewhere, setElsewhere] = useState(false);
  const [custom, setCustom] = useState({ name: "", address: "" });
  const [sent, setSent] = useState<string | null>(null);
  const fn = suggest ? "suggestCrewPlaceSwap" : actual ? "setCrewNightPlace" : "changeCrewPlace";
  const pending = suggest ? "Sending…" : "Switching…";
  const done = () => {
    // The card reloads with the new place; start fresh next time.
    setPicked(null);
    setOpen(false);
    setBook(null);
    setQuery("");
    setElsewhere(false);
    setCustom({ name: "", address: "" });
  };
  const change = async (key: string, params: Record<string, unknown>, name?: string) => {
    setPicked(key);
    await onAct("changePlace", async () => {
      await run(fn, auth, { cycleId: c.cycleId, ...params });
      if (suggest) setSent(name || "your pick");
    });
    done();
  };
  const show = async () => {
    setOpen(true);
    if (!book) {
      const r = await run<{ shared: BookSpot[] }>("getCrewBook", auth).catch(() => ({ shared: [] as BookSpot[] }));
      setBook(r.shared.filter((b) => !b.eventPassed));
    }
  };
  // Never offer the place it's already at.
  const choices = (book || []).filter((b) => b.name !== c.venue?.name);
  const field = "h-11 w-full rounded-xl border border-fm-line bg-fm-canvas px-3 text-[16px] text-fm-ink placeholder:text-fm-muted focus:border-fm-accent focus:outline-none";
  return (
    <div className="flex flex-col gap-2.5">
      {sent && <p className="m-0 text-sm text-fm-ink-2">Sent {sent} to the group chat. The host decides.</p>}
      {!actual && !suggest && c.swapOffer && (
        <div className="flex flex-wrap items-center gap-3 rounded-[18px] border border-fm-line px-4 py-3.5">
          <p className="m-0 min-w-0 flex-1 text-sm text-fm-ink">{c.swapOffer.name} was just added. Nobody has voted yet. Use it instead?</p>
          <Button small disabled={busy !== null} onClick={() => void change(c.swapOffer!.spotId, { spotId: c.swapOffer!.spotId })}>{busy === "changePlace" ? "Switching…" : `Use ${c.swapOffer.name}`}</Button>
        </div>
      )}
      {!open ? (
        actual || suggest
          ? <button type="button" onClick={() => { setSent(null); void show(); }} className="min-h-11 w-fit text-sm text-fm-muted underline underline-offset-4 hover:text-fm-ink">{suggest ? "Suggest another spot" : "We ended up somewhere else"}</button>
          : <div><Button small kind="ghost" onClick={() => void show()}>Change the place</Button></div>
      ) : (
        <div className="flex flex-col gap-2.5 rounded-[18px] border border-fm-line p-3">
          <Mono className="px-1 text-fm-muted">{suggest ? "Leaf posts it in the group chat · the host decides" : actual ? "Where you really went · nobody gets a message" : c.state === "polling" ? "Same dates · anywhere you like" : "Same day and time · anywhere you like"}</Mono>
          {!actual && !suggest && c.venue?.fixed && !c.venue?.custom && <p className="m-0 px-1 text-sm text-fm-ink-2">This night only. The crew&apos;s usual place stays as it is in Settings.</p>}
          {!actual && !suggest && c.state === "booked" && <p className="m-0 px-1 text-sm text-fm-ink-2">You booked {c.venue?.name || "the old place"}. Cancel that booking, then book the new place.</p>}
          <label className="relative block">
            <span className="sr-only">Search for a place</span>
            <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-fm-muted" />
            <VenueSearch
              value={query}
              onChange={setQuery}
              onSelect={(v) => void change(`search:${v.placeId || v.name}`, { venue: v }, v.name)}
              placeholder="Search any restaurant, bar, park…"
              className="h-11 w-full rounded-xl border pl-10 pr-3 text-[16px] outline-none"
            />
          </label>
          {picked?.startsWith("search:") && <p className="m-0 px-1 text-sm text-fm-muted">{pending}</p>}

          {!book ? (
            <p className="m-0 px-1 text-sm text-fm-muted">Loading the book…</p>
          ) : choices.length > 0 && (
            <>
              <Mono className="mt-1 px-1 text-fm-muted">From the book</Mono>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {choices.map((b) => (
                  <li key={b.spotId} className="flex items-center gap-3 rounded-xl border border-fm-line-dim px-3 py-2.5">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[15px] text-fm-ink">{b.name}</span>
                      {(b.neighborhood || b.category) && <span className="truncate text-xs text-fm-muted">{b.neighborhood || b.category}</span>}
                    </span>
                    <Button small disabled={busy !== null} onClick={() => void change(b.spotId, { spotId: b.spotId }, b.name)}>
                      {picked === b.spotId ? pending : suggest ? "Suggest this" : "Use this"}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {suggest ? null : !elsewhere ? (
            <button type="button" onClick={() => setElsewhere(true)} className="flex min-h-11 items-center gap-2 rounded-xl border border-dashed border-fm-line px-3 text-left text-[15px] text-fm-ink hover:border-fm-ink-2">
              <MapPin size={16} aria-hidden className="text-fm-muted" /> Somewhere else, like someone&rsquo;s place
            </button>
          ) : (
            <form
              className="flex flex-col gap-2 rounded-xl border border-fm-line-dim p-3"
              onSubmit={(e) => { e.preventDefault(); void change("custom", { custom }); }}
            >
              <span className="text-sm font-semibold text-fm-ink">Somewhere else, just for this one</span>
              <input className={field} placeholder="What to call it (Maya's place)" maxLength={80} value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} aria-label="Place name" />
              <input className={field} placeholder="Address (optional)" maxLength={200} value={custom.address} onChange={(e) => setCustom({ ...custom, address: e.target.value })} aria-label="Address, optional" />
              <p className="m-0 text-xs text-fm-muted">Only the crew sees it. It isn&rsquo;t added to the book.</p>
              <div className="flex gap-2">
                <Button small type="submit" disabled={busy !== null || custom.name.trim().length < 2}>{picked === "custom" ? "Switching…" : "Use this place"}</Button>
                <Button small kind="ghost" onClick={() => setElsewhere(false)}>Back</Button>
              </div>
            </form>
          )}
          <button type="button" onClick={() => done()} className="min-h-11 w-fit px-1 text-sm text-fm-muted underline underline-offset-4">Never mind</button>
        </div>
      )}
    </div>
  );
}

/**
 * The one text-message opt-in, with the number it applies to on the same
 * form (10DLC). Starts unticked; joining never requires it. The number on
 * file is shown only by its last 4 digits (this page's link can be shared);
 * typing one replaces it for this crew's texts.
 */
function SmsOptInBox({ checked, onChange, phone, onPhone, last4 }: {
  checked: boolean; onChange: (v: boolean) => void; phone: string; onPhone: (v: string) => void; last4: string | null;
}) {
  return (
    <div className="mt-3 rounded-2xl border border-fm-line p-3.5 text-[13px] leading-relaxed text-fm-ink-2">
      <label className="flex items-start gap-2.5">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 accent-fm-ink" />
        <span>
          <span className="block font-semibold text-fm-ink">Text me about this crew&rsquo;s plans</span>
          Date polls and the night&rsquo;s details, so you don&rsquo;t have to open the app. Up to 5 msgs/wk. Msg &amp; data rates may apply.
          Reply HELP for help, STOP to opt out.
        </span>
      </label>
      <label className="mt-2.5 block pl-6">
        <span className="block text-xs text-fm-muted">Mobile number</span>
        <input
          value={phone}
          onChange={(e) => onPhone(e.target.value)}
          inputMode="tel"
          autoComplete="tel"
          placeholder={last4 ? `Number on file ending in ${last4}` : "(555) 555-5555"}
          className="mt-1 h-11 w-full rounded-xl border px-3 text-[14px]"
        />
      </label>
    </div>
  );
}

/**
 * A watched event found a date (organizer only): "Apparently Kidding is Sat
 * 11/14 at Union Hall. You look free. It's a go?" Go starts the night and
 * sends the plan invites; Skip lets it pass. No answer in 2 days skips it.
 */
/**
 * Where, not just when: the vote's places. A tap shows at once; the server
 * keeps it (crewPlaceVote). Anyone in the crew can add a place (from the book
 * or anywhere) and their vote goes to it; a night with one place becomes a
 * vote. Nobody has to pick: the most-voted place wins at close, a tie keeps
 * the one on top.
 */
function PlaceVote({ c, auth, decidedBy = null, names, meId, book, canAdd, busy, onAct }: {
  c: CycleView;
  auth: CrewAuth;
  decidedBy?: string | null;
  names: Record<string, string>;
  meId: string;
  book: BookSpot[];
  canAdd: boolean;
  busy: string | null;
  onAct: (key: string, fn: () => Promise<unknown>) => Promise<void>;
}) {
  const inApp = useInApp();
  const [mine, setMine] = useState<number | null>(c.myPlaceVote ?? null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const opts = c.placeOptions || [];
  const onVote = new Set(opts.map((o) => o.locationId));
  const fromBook = book.filter((b) => b.locationId && !b.needsPlace && !b.eventPassed && !onVote.has(b.locationId) && b.name !== c.venue?.name).slice(0, 8);
  const add = (where: { locationId: string } | { placeId: string | null; venue: { name: string; address: string; placeId: string | null } }) =>
    onAct("addPlace", async () => {
      await run("addCrewPlaceOption", auth, { cycleId: c.cycleId, ...where });
      setAdding(false);
      setQuery("");
    });
  const addBox = canAdd && (adding ? (
    <div className="flex flex-col gap-2 rounded-[18px] border border-fm-line p-3">
      {fromBook.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {fromBook.map((b) => (
            <button key={b.spotId} type="button" disabled={busy !== null} onClick={() => void add({ locationId: b.locationId! })}
              className="max-w-full truncate rounded-full border border-fm-line px-3 py-1.5 text-sm text-fm-ink-2 hover:border-fm-ink-2 disabled:opacity-50">
              {b.name}
            </button>
          ))}
        </div>
      )}
      <VenueSearch
        value={query}
        onChange={setQuery}
        onSelect={(v) => void add({ placeId: v.placeId, venue: { name: v.name, address: v.address, placeId: v.placeId } })}
        placeholder={fromBook.length ? "Or search anywhere" : "Search for a place"}
        onlyPlaces
        autoFocus
        className="h-11 w-full rounded-xl border border-fm-line bg-transparent px-3 text-[15px] text-fm-ink placeholder:text-fm-muted"
      />
      <div className="flex items-center justify-between">
        <span className="text-xs text-fm-muted">{busy === "addPlace" ? "Adding…" : "Your vote goes to the place you add."}</span>
        <button type="button" onClick={() => setAdding(false)} className="text-xs font-semibold text-fm-muted hover:text-fm-ink">Cancel</button>
      </div>
    </div>
  ) : (
    <button type="button" onClick={() => setAdding(true)} className="flex w-fit items-center gap-1.5 text-sm font-semibold text-fm-ink hover:underline underline-offset-4">
      <Plus size={15} aria-hidden /> {opts.length > 1 ? "Add a place" : `Suggest somewhere other than ${c.venue?.name || "this"}`}
    </button>
  ));
  if (opts.length < 2) return addBox ? <div className="flex flex-col gap-2">{addBox}</div> : null;
  const pick = (i: number) => {
    const next = mine === i ? null : i;
    const before = mine;
    setMine(next);
    setError("");
    run("crewPlaceVote", auth, { cycleId: c.cycleId, index: next }).catch((e) => {
      setMine(before);
      setError(e instanceof Error ? e.message : "Couldn't save that.");
    });
  };
  return (
    <div className="flex flex-col gap-2">
      <Eyebrow>Where?</Eyebrow>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {opts.map((o, i) => {
          // Only a place you tapped is ticked: Leaf's pick counting for you
          // when you don't vote is said below, not shown as your choice.
          const on = mine === i;
          const count = o.votes - (c.myPlaceVote === i ? 1 : 0) + (mine === i ? 1 : 0);
          return (
            <li key={o.locationId}>
              <div className={`flex items-center gap-3 rounded-[18px] border p-2 pr-3 ${on ? "border-fm-ink bg-fm-card" : "border-fm-line"}`}>
                <a href={inApp ? `leaf://location/${o.locationId}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.name)}`} target={inApp ? undefined : "_blank"} rel="noreferrer" className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-fm-card" aria-label={`About ${o.name}`}>
                  <PlacePhoto src={o.photo} locationId={o.locationId} fallback={<span aria-hidden className="absolute inset-0 flex items-center justify-center font-fm-serif text-[22px] text-fm-knob">{o.name.charAt(0)}</span>} />
                </a>
                <button type="button" aria-pressed={on} onClick={() => pick(i)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[15px] font-semibold text-fm-ink">{o.name}</span>
                    {/* What it is ("Italian Restaurant", or the happening), then where (neighborhood, else the street). */}
                    {(() => {
                      // Where it came from: added to this vote by someone, the crew's book (whose pick), or new (Leaf found it nearby).
                      const first = (id: string) => (id === meId ? "Your" : `${(names[id] || "").split(" ")[0]}'s`);
                      const from = o.addedBy ? `Added by ${o.addedBy === meId ? "you" : (names[o.addedBy] || "a member").split(" ")[0]}`
                        : o.source === "book" ? (o.bookBy && (o.bookBy === meId || names[o.bookBy]) ? `${first(o.bookBy)} pick` : "From the book")
                        : null;
                      const what = o.event ? `${o.event.title || "Happening"} · ${ymdRange(o.event.start, o.event.end)}` : o.category;
                      const isNew = !o.addedBy && o.source === "new";
                      // What it is on one line; whose it is, then where, on the next (whose first, so a long neighborhood doesn't cut it).
                      const where = o.neighborhood || o.address?.split(",")[0] || null;
                      return (
                        <>
                          {(what || isNew) && (
                            <span className="flex min-w-0 items-center gap-1.5 text-xs text-fm-ink-2">
                              {isNew && <span className="shrink-0 rounded-full bg-fm-accent/15 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-fm-accent">New</span>}
                              {what && <span className="truncate">{what}</span>}
                            </span>
                          )}
                          {(where || from) && <span className="truncate text-xs text-fm-muted">{[from, where].filter(Boolean).join(" · ")}</span>}
                        </>
                      );
                    })()}
                  </span>
                  {count > 0 && <span className="shrink-0 text-xs text-fm-ink-2">{count} {count === 1 ? "vote" : "votes"}</span>}
                  <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${on ? "border-fm-accent bg-fm-accent text-fm-canvas" : "border-fm-line"}`}>{on && <Check size={14} strokeWidth={3} />}</span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="m-0 text-xs text-fm-muted">{mine === null ? "Tap where you'd go. " : ""}{decidedBy ? `${decidedBy} makes the final pick; your votes help.` : "The most votes wins when the vote closes; a tie keeps the one on top."}</p>
      {addBox}
      {error && <p className="m-0 text-xs text-fm-danger">{error}</p>}
      <Eyebrow>When?</Eyebrow>
    </div>
  );
}

/** Leaf's offer of one night with another crew that shares someone (crew-meetups.js). */
function MeetupOfferCard({ offer: o, crewName, busy, onAnswer }: { offer: MeetupOffer; crewName: string; busy: string | null; onAnswer: (yes: boolean) => void }) {
  const who = o.bridge.length ? `${o.bridge.slice(0, 2).join(" and ")} ${o.bridge.length === 1 ? "is" : "are"} in both crews` : "You share people";
  return (
    <Card className="flex flex-col gap-3">
      <Eyebrow>A night with another crew?</Eyebrow>
      <h2 className="m-0 font-fm-serif text-[28px] font-normal leading-[1.05]">{crewName} × {o.withCrew}</h2>
      <p className="m-0 text-sm text-fm-ink-2">
        {who}. Do your next night together: one place, both crews invited, everyone votes on the date.
        {o.hosting ? ` ${o.withCrew} joins your round.` : ` You join ${o.withCrew}'s round, and it counts as yours.`}
      </p>
      {o.mine === true ? (
        <p className="m-0 text-sm text-fm-accent">You said yes. Waiting on {o.withCrew}&rsquo;s organizer.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button small disabled={busy !== null} onClick={() => onAnswer(true)}>{busy === "meetup" ? "Saving…" : "Yes, together"}</Button>
          <Button small kind="ghost" disabled={busy !== null} onClick={() => onAnswer(false)}>Not this time</Button>
        </div>
      )}
      {o.theirs === true && o.mine !== true && <p className="m-0 text-xs text-fm-muted">{o.withCrew} already said yes.</p>}
    </Card>
  );
}

function EventMatchCard({ match: m, busy, onAnswer }: { match: EventMatch; busy: string | null; onAnswer: (go: boolean) => void }) {
  const d = dayParts(m.date);
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <Eyebrow>{m.query ? `Watching for ${m.query}` : "An event"} · It&rsquo;s on</Eyebrow>
        <span className="rounded-full bg-fm-card px-2 py-0.5 font-fm-mono text-[10px] tracking-[0.06em] text-fm-accent">BETA</span>
      </div>
      <div className="flex items-start gap-4">
        <div className="flex h-[72px] w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl border border-fm-line bg-fm-card">
          <Mono className="text-[10px] text-fm-muted">{d.month}</Mono>
          <span className="font-fm-serif text-[32px] leading-none">{d.day}</span>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="m-0 font-fm-serif text-[28px] font-normal leading-[1.05]">{m.title}</h2>
          <p className="m-0 text-sm text-fm-muted">
            {d.dow}{m.time ? ` · ${timeLabel(m.time)}` : ""} · {m.watchParty ? "Away game" : m.venueName}
          </p>
          {m.free && <p className="m-0 text-sm text-fm-accent">You look free.</p>}
        </div>
      </div>
      <p className="m-0 text-sm text-fm-ink-2">
        {m.watchParty
          ? "Watch it together? Leaf picks a spot from the book and the crew gets the invite for this date."
          : "It\u2019s a go? The crew gets the invite for this date, with the ticket link."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button small disabled={busy !== null} onClick={() => onAnswer(true)}>{busy === `ev-${m.spotId}` ? "Sending…" : "It\u2019s a go"}</Button>
        <Button small kind="ghost" disabled={busy !== null} onClick={() => onAnswer(false)}>Skip this one</Button>
        {m.url && <a href={m.url} target="_blank" rel="noreferrer" className="ml-1 text-sm text-fm-ink-2 underline underline-offset-4">{m.watchParty ? "Game details" : "See tickets"}</a>}
      </div>
    </Card>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Birthdays on, your birthday's coming up: where do you want to go? A place
 * from the book, any place, or Leaf picks. Leaf then finds a date that week.
 */
function BirthdayPick({ ask, auth, book, onDone }: { ask: { date: string }; auth: CrewAuth; book: BookSpot[]; onDone: () => void }) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const d = dayParts(ask.date);
  const pick = async (key: string, params: Record<string, unknown>) => {
    setBusy(key);
    setNote("");
    try {
      const r = await run<{ started: boolean; queued?: boolean }>("pickBirthdayPlace", auth, params);
      if (r.queued) setNote("Got it. The crew has a night in the works; Leaf starts yours right after.");
      onDone();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't save that.");
    } finally {
      setBusy(null);
    }
  };
  const places = book.filter((b) => b.locationId && !b.needsPlace).slice(0, 4);
  return (
    <Card className="flex flex-col gap-4">
      <Eyebrow>Your birthday · {d.dow}, {d.month} {d.day}</Eyebrow>
      <h2 className="m-0 font-fm-serif text-[30px] font-normal leading-tight">Where do you want to go?</h2>
      <p className="m-0 text-sm text-fm-ink-2">Pick a spot. Leaf finds a night that week that works for everyone, and you don&rsquo;t have to organize your own party.</p>
      {places.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {places.map((b) => (
            <li key={b.spotId} className="flex items-center gap-3 rounded-xl border border-fm-line-dim px-3 py-2.5">
              <span className="min-w-0 flex-1 truncate text-[15px]">{b.name}</span>
              <Button small disabled={busy !== null} onClick={() => void pick(b.spotId, { spotId: b.spotId })}>{busy === b.spotId ? "Saving…" : "This one"}</Button>
            </li>
          ))}
        </ul>
      )}
      <label className="relative block">
        <span className="sr-only">Search for a place</span>
        <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-fm-muted" />
        <VenueSearch
          value={query}
          onChange={setQuery}
          onSelect={(v) => void pick("search", { venue: v, placeId: v.placeId })}
          placeholder="Anywhere: a restaurant, a bar, a rooftop…"
          className="h-11 w-full rounded-xl border pl-10 pr-3 text-[16px] outline-none"
        />
      </label>
      <button type="button" disabled={busy !== null} onClick={() => void pick("leaf", { leafPicks: true })} className="w-fit text-sm text-fm-muted underline underline-offset-4 hover:text-fm-ink">
        {busy === "leaf" ? "Saving…" : "Surprise me: let Leaf pick"}
      </button>
      {note && <p className="m-0 text-sm text-fm-ink-2">{note}</p>}
    </Card>
  );
}

/** Birthdays on and Leaf doesn't know yours: month and day, no year. */
function AddBirthday({ auth, onDone }: { auth: CrewAuth; onDone: () => void }) {
  const [month, setMonth] = useState(0);
  const [day, setDay] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hidden, setHidden] = useState(false);
  // Its own consent, unticked: crew-text consent doesn't cover this.
  const [textMe, setTextMe] = useState(false);
  if (hidden) return null;
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await run("setMyBirthday", auth, { month, day, marketingOptIn: textMe });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that.");
    } finally {
      setBusy(false);
    }
  };
  const field = "h-11 rounded-xl border border-fm-line bg-fm-canvas px-3 text-[15px] text-fm-ink";
  return (
    <section className="rounded-[28px] border border-fm-line-dim bg-fm-surface p-5 lg:p-7">
      <h2 className="m-0 font-fm-serif text-[24px] font-normal leading-tight">When&rsquo;s your birthday?</h2>
      <p className="mb-0 mt-2 text-[14px] leading-relaxed text-fm-ink-2">When yours is near a night, the crew gets a birthday celebration idea. Month and day only, asked once.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="bday-month">Month</label>
        <select id="bday-month" className={field} value={month} onChange={(e) => setMonth(Number(e.target.value))}>
          <option value={0}>Month</option>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <label className="sr-only" htmlFor="bday-day">Day</label>
        <select id="bday-day" className={field} value={day} onChange={(e) => setDay(Number(e.target.value))}>
          <option value={0}>Day</option>
          {Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
        </select>
        <Button small disabled={busy || !month || !day} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button>
        {/* Not now: never asked again, in any crew. */}
        <Button small kind="ghost" onClick={() => { setHidden(true); void run("skipMyBirthday", auth).catch(() => {}); }}>Not now</Button>
      </div>
      <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[13px] leading-snug text-fm-ink-2">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-fm-accent" checked={textMe} onChange={(e) => setTextMe(e.target.checked)} />
        <span>Text me before my birthday so Leaf can help plan it. Msg &amp; data rates may apply. Reply STOP to opt out.</span>
      </label>
      {error && <p className="mb-0 mt-2 text-sm text-fm-danger">{error}</p>}
    </section>
  );
}

/** The forecast for a poll date: "72° · Sunny", or the rain chance when it's likely ("64° · 60% rain"). */
function WeatherLine({ w, on }: { w: { temp: string | null; text: string | null; icon: string | null; rain: number | null }; on: boolean }) {
  const temp = w.temp ? `${String(w.temp).replace(/[^\d-]/g, "")}°` : null;
  const sky = w.rain != null && w.rain >= 40 ? `${w.rain}% rain` : w.text;
  const line = [temp, sky].filter(Boolean).join(" · ");
  if (!line) return null;
  return <span className={`text-xs ${on ? "" : "text-fm-ink-2"}`}>{line}</span>;
}

/**
 * Party mode's address: /birthday/<token> while the crew is a birthday party,
 * /crew/<token> once it's a crew. Same token, same data; only the path moves.
 */
function usePartyPath(isParty: boolean) {
  const router = useRouter();
  useEffect(() => {
    const path = window.location.pathname;
    const m = path.match(/^\/(crew|birthday)\/([^/]+)$/);
    if (!m) return;
    const want = isParty ? "birthday" : "crew";
    if (m[1] !== want) router.replace(`/${want}/${m[2]}${window.location.search}`);
  }, [isParty, router]);
}

/** "Maya's Birthday": the day, a countdown to it (or to the set night), and Add to calendar once it's set. */
function PartyCountdown({ party, cycle: first, cycles = [], title }: { party: NonNullable<CrewPage["crew"]["party"]>; cycle: CycleView | null; cycles?: CycleView[]; title: string }) {
  const weekend = party.weekend || null;
  const [now, setNow] = useState<number | null>(null);
  // A weekend counts down to its first plan that's still ahead.
  const cycle = weekend ? cycles.find((c) => (c.state === "locked" || c.state === "booked") && (toDate(c.startsAt)?.getTime() ?? 0) > (now ?? 0)) || null : first;
  const set = cycles.filter((c) => (c.state === "locked" || c.state === "booked") && toDate(c.startsAt));
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t0 = setTimeout(tick, 0);
    const t = setInterval(tick, 30_000);
    return () => { clearTimeout(t0); clearInterval(t); };
  }, []);
  const lockedAt = cycle && (cycle.state === "locked" || cycle.state === "booked") ? toDate(cycle.startsAt) : null;
  const locked = Boolean(lockedAt);
  const target = (() => {
    if (lockedAt) return lockedAt;
    if (weekend) return new Date(`${weekend.plans[0]?.date || weekend.start}T${weekend.plans[0]?.time || "12:00"}:00`);
    if (!party.birthday || now === null) return null;
    const [mo, d] = party.birthday.split("-").map(Number);
    const n = new Date(now);
    let at = new Date(n.getFullYear(), mo - 1, d);
    if (at.getTime() < new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()) at = new Date(n.getFullYear() + 1, mo - 1, d);
    return at;
  })();
  const label = target ? target.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : null;
  const ics = () => {
    if (!locked && !set.length) return;
    const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const clean = (x: string) => x.replace(/[,;\n]/g, " ");
    // A weekend: every plan that's set, in one file.
    const events = (weekend ? set : cycle && target ? [cycle] : []).map((c) => {
      const at = weekend ? toDate(c.startsAt)! : target!;
      const name = weekend && c.weekendPlan ? `${title}: ${c.weekendPlan.label}` : title;
      return ["BEGIN:VEVENT", `UID:${c.cycleId}@leaf`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(at)}`, `DTEND:${stamp(new Date(at.getTime() + 3 * 3_600_000))}`,
        `SUMMARY:${clean(name)}`, c.venue?.name ? `LOCATION:${clean([c.venue.name, c.venue.address].filter(Boolean).join(" "))}` : "", `URL:${window.location.href}`, "END:VEVENT"];
    });
    const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Leaf//Birthday//EN", ...events.flat(), "END:VCALENDAR"].filter(Boolean).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/calendar" }));
    a.download = "birthday.ics";
    a.click();
  };
  return (
    <div className="flex flex-col gap-3">
      <span className="font-fm-mono text-[11px] uppercase tracking-[0.12em] text-[#f5c84b]">
        {weekend
          ? `Birthday weekend · ${new Date(`${weekend.start}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${new Date(`${weekend.end}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
          : locked ? `It's on · ${label}` : label ? `Birthday · ${label}` : "Birthday"}
        {party.partySize ? ` · about ${party.partySize} people` : ""}
      </span>
      {target && <CountdownPill target={target} today={locked || weekend ? "IT'S ON TODAY" : "IT'S TODAY"} className="self-start" />}
      {weekend && set.length > 0 && (
        <button type="button" onClick={ics} className="inline-flex items-center gap-2 self-start text-sm font-semibold text-fm-ink-2 underline-offset-4 hover:text-fm-ink hover:underline">
          <CalendarDays size={15} aria-hidden /> {weekend ? `Add the weekend to calendar (${set.length} ${set.length === 1 ? "plan" : "plans"})` : "Add to calendar"}
        </button>
      )}
    </div>
  );
}

/** A happening's days, short: "Sat, Jan 16", "Jan 14–16", "Jan 30 – Feb 2" (noon, so no zone moves a day). */
function ymdRange(start: string, end: string) {
  const d = (ymd: string) => new Date(`${ymd}T12:00:00`);
  if (start === end) return d(start).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const a = d(start), b = d(end);
  const from = a.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return a.getMonth() === b.getMonth() ? `${from}–${b.getDate()}` : `${from} – ${b.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

/** The birthday person decides ("I'll decide"): pick the night, and the place when there's a choice. */
function PickNightCard({ cycle: c, auth, onDone }: { cycle: CycleView; auth: CrewAuth; onDone: () => Promise<void> }) {
  const counts = c.options.map((_, i) => Object.values(c.votes || {}).filter((v) => v.includes(i)).length);
  const best = counts.reduce((b, n, i) => (n > counts[b] ? i : b), 0);
  const places = c.placeOptions || [];
  const bestPlace = places.reduce((b, p, i) => (p.votes > (places[b]?.votes ?? -1) ? i : b), 0);
  const [option, setOption] = useState(best);
  const [place, setPlace] = useState(bestPlace);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pick = async () => {
    setBusy(true); setError("");
    try {
      await run("pickPartyNight", auth, { cycleId: c.cycleId, option, ...(places.length > 1 ? { place } : {}) });
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't lock it in.");
      setBusy(false);
    }
  };
  const tile = (on: boolean) => `flex items-center justify-between gap-3 rounded-[18px] border px-4 py-3 text-left transition ${on ? "border-2 border-fm-accent bg-fm-card" : "border-fm-line hover:border-fm-ink-2"}`;
  return (
    <section className="flex flex-col gap-4 rounded-[28px] border-2 border-[#f5c84b] bg-fm-surface p-5 lg:p-7">
      <Eyebrow>Your call</Eyebrow>
      <h2 className="m-0 font-fm-serif text-[30px] font-normal leading-[1.05] lg:text-[36px]">{c.weekendPlan ? `Pick the spot for ${c.weekendPlan.label.toLowerCase()}` : "Pick the night"}</h2>
      <p className="m-0 text-[15px] leading-relaxed text-fm-ink-2">
        {c.weekendPlan ? "Your friends are voting. Pick one any time and it's set. " : c.hostAskedAt ? "The votes are in. " : "Lock it in any time. "}Leaf books it and tells everyone.
      </p>
      <div className={`flex flex-col gap-2 ${c.weekendPlan ? "hidden" : ""}`} role="radiogroup" aria-label="Night">
        {c.options.map((o, i) => (
          <button key={`${o.date}-${o.time}`} type="button" role="radio" aria-checked={option === i} onClick={() => setOption(i)} className={tile(option === i)}>
            <span className="text-[15px] font-semibold">{optionLabel(o)}</span>
            <span className="text-xs text-fm-ink-2">{counts[i]} can make it</span>
          </button>
        ))}
      </div>
      {places.length > 1 && (
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Place">
          <Eyebrow>Where</Eyebrow>
          {places.map((p, i) => (
            <button key={p.locationId} type="button" role="radio" aria-checked={place === i} onClick={() => setPlace(i)} className={tile(place === i)}>
              <span className="truncate text-[15px] font-semibold">{p.name}</span>
              <span className="shrink-0 text-xs text-fm-ink-2">{p.votes} {p.votes === 1 ? "vote" : "votes"}</span>
            </button>
          ))}
        </div>
      )}
      {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}
      <Button onClick={pick} disabled={busy || !c.options.length}>{busy ? "Locking it in…" : "Lock it in"}</Button>
    </section>
  );
}

/** After the party: keep the same people going, a night every four weeks. */
const KEEP_PACES = [{ days: 7, label: "Weekly" }, { days: 14, label: "Every 2 weeks" }, { days: 28, label: "Monthly" }];

/**
 * After the party, the birthday person can keep the group going: the
 * new-crew steps, prefilled from the party (keepBirthdayCrew). Nobody is
 * invited again; everyone who was in stays in.
 */
function KeepGoingCard({ auth, crewName, ownerName, kinds, onDone }: { auth: CrewAuth; crewName: string; ownerName: string; kinds: string[]; onDone: () => Promise<void> }) {
  const first = (ownerName || "").trim().split(/\s+/)[0];
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(first ? `${first}${/s$/i.test(first) ? "\u2019" : "\u2019s"} crew` : "Our crew");
  const [pace, setPace] = useState(28);
  const [samePlace, setSamePlace] = useState(false);
  const [onePlace, setOnePlace] = useState<{ placeId?: string | null; name: string; address?: string | null } | null>(null);
  const [oneQuery, setOneQuery] = useState("");
  const [takeTurns, setTakeTurns] = useState(false);
  const [placeKinds, setPlaceKinds] = useState<string[]>(kinds);
  const [starter, setStarter] = useState<StarterPlace[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keep = async () => {
    setBusy(true); setError("");
    try {
      await run("keepBirthdayCrew", auth, {
        name: name.trim(), rhythmDays: pace,
        ...(samePlace && onePlace ? { fixedPlace: { placeId: onePlace.placeId || null, label: onePlace.name, address: onePlace.address || null } } : {}),
        hostRotation: !samePlace && takeTurns,
        placeKinds,
        starterPlaces: samePlace ? [] : starter,
      });
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't do that just now.");
      setBusy(false);
    }
  };
  const pill = (on: boolean) => `flex h-11 items-center justify-center rounded-full border text-sm font-semibold transition ${on ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink hover:bg-fm-card"}`;
  const legend = "mb-2 text-sm font-semibold text-fm-ink-2";
  return (
    <section className="flex flex-col gap-4 rounded-[28px] border border-fm-accent bg-fm-surface p-5 lg:p-7">
      <Eyebrow>That was {crewName}</Eyebrow>
      <h2 className="m-0 font-fm-serif text-[30px] font-normal leading-[1.05] lg:text-[36px]">Keep this group going?</h2>
      <p className="m-0 text-[15px] leading-relaxed text-fm-ink-2">
        The same group, a night out on repeat. Leaf finds the date, picks the place, and asks who&rsquo;s in. Anyone can step out.
      </p>
      {!open ? (
        <div><Button onClick={() => setOpen(true)}>Keep it going</Button></div>
      ) : (
        <>
          <label className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-fm-ink-2">Name your crew</span>
            <input className="h-12 w-full rounded-2xl border border-fm-line bg-fm-canvas px-4 text-base text-fm-ink focus:border-fm-accent focus:outline-none" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />
          </label>
          <fieldset className="m-0 flex flex-col border-0 p-0">
            <legend className={legend}>How often?</legend>
            <div className="grid grid-cols-[1fr_1.4fr_1fr] gap-2">
              {KEEP_PACES.map((p) => <button key={p.days} type="button" aria-pressed={pace === p.days} onClick={() => setPace(p.days)} className={pill(pace === p.days)}>{p.label}</button>)}
            </div>
          </fieldset>
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className={legend}>Where do you meet?</legend>
            <div className="grid grid-cols-2 gap-2">
              {([[false, "Somewhere new"], [true, "Same place"]] as const).map(([same, label]) => (
                <button key={label} type="button" aria-pressed={samePlace === same} onClick={() => setSamePlace(same)} className={pill(samePlace === same)}>{label}</button>
              ))}
            </div>
            {samePlace && (onePlace ? (
              <div className="flex h-12 items-center gap-2.5 rounded-2xl border border-fm-accent bg-fm-canvas px-4 text-[15px]">
                <MapPin size={16} aria-hidden className="shrink-0 text-fm-accent" />
                <span className="min-w-0 flex-1 truncate">{onePlace.name}</span>
                <button type="button" aria-label="Change the place" onClick={() => { setOnePlace(null); setOneQuery(""); }} className="text-fm-muted hover:text-fm-ink"><X size={16} aria-hidden /></button>
              </div>
            ) : (
              <VenueSearch value={oneQuery} onChange={setOneQuery} onSelect={(v) => setOnePlace({ placeId: v.placeId, name: v.name, address: v.address })} placeholder="The party spot, the usual bar, an address…" className="h-12 w-full rounded-2xl border border-fm-line bg-fm-canvas px-4 text-base text-fm-ink placeholder:text-fm-muted focus:border-fm-accent focus:outline-none" />
            ))}
          </fieldset>
          {!samePlace && (
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className={legend}>Who books each night?</legend>
              <div className="grid grid-cols-2 gap-2">
                {([[false, "Me"], [true, "Take turns"]] as const).map(([turns, label]) => (
                  <button key={label} type="button" aria-pressed={takeTurns === turns} onClick={() => setTakeTurns(turns)} className={pill(takeTurns === turns)}>{label}</button>
                ))}
              </div>
            </fieldset>
          )}
          {!samePlace && (
            <>
              <p className="m-0 text-xs leading-relaxed text-fm-muted">The party&rsquo;s places are already in the crew&rsquo;s book. Tap more to add them.</p>
              <StarterPlaces crewName={name} picked={starter} onPicked={setStarter} onKinds={setPlaceKinds} onArea={() => {}} initialKinds={kinds} />
            </>
          )}
          {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}
          <div className="flex items-center gap-3">
            <Button onClick={keep} disabled={busy || !name.trim() || (samePlace && !onePlace)}>{busy ? "Starting\u2026" : samePlace && !onePlace ? "Pick the place first" : "Start the crew"}</Button>
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-semibold text-fm-muted hover:text-fm-ink">Not now</button>
          </div>
        </>
      )}
    </section>
  );
}

/** "Have Leaf book it", for the host: asked → Leaf's on it (then calling, from the admin page) → booked. */
function LeafBookingProgress({ requestedAt, calling, booked }: { requestedAt: string | { iso: string }; calling: boolean; booked: boolean }) {
  const at = new Date(typeof requestedAt === "string" ? requestedAt : requestedAt.iso);
  const asked = Number.isNaN(at.getTime()) ? "Asked" : `Asked ${at.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
  const steps = [asked, calling ? "Calling now" : "Leaf\u2019s on it", "Table held"];
  const done = booked ? 3 : calling ? 2 : 1; // steps finished; the next one is in progress
  return (
    <div className="flex flex-col gap-2" role="group" aria-label="Leaf booking progress">
      <div className="flex gap-1.5">
        {steps.map((_, i) => (
          <span key={i} className={`h-1.5 flex-1 overflow-hidden rounded-full ${i < done ? "bg-fm-accent" : "bg-fm-line"}`}>
            {i === done && <span className="block h-full w-1/2 animate-pulse rounded-full bg-fm-accent/60" />}
          </span>
        ))}
      </div>
      <div className="flex justify-between gap-2 text-[11px] font-semibold">
        {steps.map((label, i) => (
          <span key={label} className={`${i < done ? "text-fm-ink" : i === done ? "text-fm-accent" : "text-fm-muted"} ${i === 1 ? "text-center" : i === 2 ? "text-right" : ""} flex-1`}>{label}</span>
        ))}
      </div>
    </div>
  );
}

const PARTY_APP_KEY = "fm-party-app-row-hidden";
const LEAF_APP_URL = "https://apps.apple.com/us/app/leaf-build-your-community/id1040588046";

/** A party guest on the web: a soft nudge to the app (the plan, its chat and
 *  reminders live there). Never required; closing it hides it on this device. */
function PartyAppRow({ set }: { set: boolean }) {
  // The crew page renders after its data loads, on the client, so localStorage is there.
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(PARTY_APP_KEY) === "1"; } catch { return false; } });
  if (hidden) return null;
  const perks = set ? ["Group chat", "Reminders", "Photos"] : ["Updates", "Reminders", "Group chat"];
  return (
    <div className="relative flex items-center gap-3 overflow-hidden rounded-[24px] border border-fm-line bg-gradient-to-br from-fm-surface to-fm-card py-4 pl-4 pr-4">
      <button type="button" aria-label="Hide" onClick={() => { setHidden(true); try { localStorage.setItem(PARTY_APP_KEY, "1"); } catch {} }} className="absolute right-1.5 top-1.5 grid h-8 w-8 place-items-center rounded-full text-fm-muted hover:text-fm-ink">
        <X size={14} aria-hidden />
      </button>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center self-start rounded-xl bg-fm-card text-fm-accent" aria-hidden>
        <Smartphone size={17} />
      </span>
      <div className="min-w-0 flex-1 pr-5">
        <div className="text-[15px] font-semibold leading-tight">{set ? "It\u2019s set. Bring it with you" : "Follow the party in Leaf"}</div>
        <div className="mt-1 flex flex-wrap gap-x-1.5 gap-y-0.5 text-[12px] text-fm-muted">
          {perks.map((p) => <span key={p} className="inline-flex items-center gap-1"><Check size={11} aria-hidden className="text-fm-accent" />{p}</span>)}
        </div>
        <a href={LEAF_APP_URL} target="_blank" rel="noreferrer" className="mt-2.5 inline-flex h-9 items-center gap-1.5 rounded-full bg-fm-ink px-4 text-[13px] font-bold text-fm-canvas">
          <svg viewBox="0 0 384 512" width="12" height="12" aria-hidden fill="currentColor"><path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z"/></svg>
          Get the app
        </a>
      </div>
    </div>
  );
}

/** One night as an .ics download. */
function downloadIcs(title: string, at: Date, c: CycleView) {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const clean = (x: string) => x.replace(/[,;\n]/g, " ");
  const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Leaf//Birthday//EN", "BEGIN:VEVENT", `UID:${c.cycleId}@leaf`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(at)}`,
    `DTEND:${stamp(new Date(at.getTime() + 3 * 3_600_000))}`, `SUMMARY:${clean(title)}`, c.venue?.name ? `LOCATION:${clean([c.venue.name, c.venue.address].filter(Boolean).join(" "))}` : "",
    `URL:${window.location.href}`, "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type: "text/calendar" }));
  a.download = "birthday.ics";
  a.click();
}

const GoogleG = () => (
  <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden><path fill="#4285F4" d="M44 24.5c0-1.6-.1-2.8-.4-4H24v7.4h11.3c-.5 2.9-2.4 5.3-5 6.9l7.7 6C42.4 36.7 44 31 44 24.5z" /><path fill="#34A853" d="M24 46c6.1 0 11.2-2 14.9-5.4l-7.7-6c-2 1.4-4.6 2.3-7.2 2.3-5.6 0-10.4-3.8-12.1-8.9l-8 6.2C7.6 41.2 15.2 46 24 46z" /><path fill="#FBBC05" d="M11.9 28c-.4-1.3-.7-2.6-.7-4s.3-2.7.7-4l-8-6.2C2.3 17 1.5 20.4 1.5 24s.8 7 2.4 10.2l8-6.2z" /><path fill="#EA4335" d="M24 10.9c3.2 0 5.4 1.4 6.7 2.6l6.8-6.6C33.2 3 28.1 1 24 1 15.2 1 7.6 5.8 3.9 13.8l8 6.2C13.6 14.7 18.4 10.9 24 10.9z" /></svg>
);
const OutlookO = () => (
  <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden><path d="M30 14h14v20H30z" fill="#28A8EA" /><rect x="4" y="8" width="26" height="32" rx="3" fill="#0A64C9" /><ellipse cx="17" cy="24" rx="6.5" ry="8" fill="none" stroke="#fff" strokeWidth="3.5" /></svg>
);

/** "Connect your calendar": first the card that shows what it does; after one close, a slim row. */
function CalNudge({ slim, ev, busy, onConnect, onClose }: { slim: boolean; ev: boolean; busy: string | null; onConnect: (p: "google" | "outlook") => void; onClose: () => void }) {
  const close = (
    <button type="button" aria-label={slim ? "Hide" : "Not now"} onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-fm-muted hover:text-fm-ink">
      <X size={15} aria-hidden />
    </button>
  );
  if (slim) {
    return (
      <div className="flex items-center gap-2 rounded-full border border-fm-line bg-fm-surface py-2 pl-5 pr-1.5">
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">Sync your calendar</div>
          <div className="text-[12px] leading-snug text-fm-muted">Leaf skips {ev ? "nights" : "days"} you&rsquo;re busy</div>
        </div>
        <button type="button" aria-label="Connect Google Calendar" disabled={busy !== null} onClick={() => onConnect("google")} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#fff]"><GoogleG /></button>
        <button type="button" aria-label="Connect Outlook" disabled={busy !== null} onClick={() => onConnect("outlook")} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#fff]"><OutlookO /></button>
        {close}
      </div>
    );
  }
  const week = [["Thu", false], ["Fri", true], ["Sat", true], ["Sun", false], ["Mon", true]] as const;
  return (
    <section className="relative rounded-[28px] border border-fm-line-dim bg-fm-surface p-5 lg:p-7">
      <div className="absolute right-2.5 top-2.5">{close}</div>
      <p className="m-0 pr-8 font-fm-serif text-[26px] leading-tight lg:text-[30px]">Never get picked for a {ev ? "night" : "day"} you&rsquo;re busy</p>
      <div className="mt-4 flex max-w-[420px] gap-1.5" aria-hidden>
        {week.map(([d, free]) => (
          <div key={d} className={`flex flex-1 flex-col items-center gap-1 rounded-xl py-2 ${free ? "bg-fm-accent/15 text-fm-ink" : "bg-fm-card text-fm-muted"}`}>
            <span className={`font-fm-mono text-[10px] uppercase ${free ? "" : "line-through"}`}>{d}</span>
            {free ? <Check size={14} className="text-fm-accent" /> : <span className="text-[10px]">busy</span>}
          </div>
        ))}
      </div>
      <p className="m-0 mt-3 text-[13px] leading-snug text-fm-muted">Leaf ticks your free {ev ? "nights" : "days"} on every vote. The crew only sees which dates work, never your calendar.</p>
      <div className="mt-4 grid max-w-[420px] grid-cols-2 gap-2">
        <button type="button" disabled={busy !== null} onClick={() => onConnect("google")} className="flex h-11 items-center justify-center gap-2 rounded-full bg-[#fff] text-sm font-semibold text-[#18181b] disabled:opacity-60">
          <GoogleG /> {busy === "gcal" ? "Opening…" : "Google"}
        </button>
        <button type="button" disabled={busy !== null} onClick={() => onConnect("outlook")} className="flex h-11 items-center justify-center gap-2 rounded-full bg-[#fff] text-sm font-semibold text-[#18181b] disabled:opacity-60">
          <OutlookO /> Outlook
        </button>
      </div>
    </section>
  );
}

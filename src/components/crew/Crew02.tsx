"use client";

/**
 * The crew page's 02 layout pieces: one carousel of what's coming (the rounds
 * being planned, the weeks ahead), last time's rating under it, compact cards that open sheets with
 * the full card, the book as a row of what was added lately, a small Pulse
 * card, past nights as text, and the latest photos.
 */

import { Children, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, ChevronRight, Plus, X } from "lucide-react";
import { Avatar, Eyebrow, Mono, SectionTitle } from "@/components/crew/CrewShell";
import PlacePhoto from "@/components/crew/PlacePhoto";
import { PhotoStrip, type CrewNight } from "@/components/crew/CrewPhotos";
import {
  crewHref, cycleIsEvening, dayParts, optionLabel, run, spotHref, timeLabel, toDate,
  type BestPlan, type BookSpot, type CrewAuth, type CrewPage, type CrewPulse, type CycleView, type LastNight, type LineupSlot, type Member, type WeekMiss,
} from "@/lib/crew";

/** A pop-up sheet: bottom on phones, centered on wider screens. Only the body scrolls. */
export function Sheet02({ title, sub, onClose, children, label }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; label?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label || (typeof title === "string" ? title : undefined)}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-fm-line bg-fm-surface sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-fm-line-dim px-5 pb-3 pt-4">
          <div className="min-w-0">
            <div className="text-lg font-semibold">{title}</div>
            {sub && <div className="text-[13px] text-fm-muted">{sub}</div>}
          </div>
          <button type="button" aria-label="Close" className="-mr-1.5 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fm-card text-fm-ink hover:bg-fm-line" onClick={onClose}>
            <X size={20} strokeWidth={2.2} aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 pt-4">{children}</div>
      </div>
    </div>
  );
}

/** A row of cards that scrolls sideways. One card on its own fills the width. */
export function Carousel({ children, label }: { children: ReactNode; label: string }) {
  const items = Children.toArray(children).filter(Boolean);
  if (!items.length) return null;
  const one = items.length === 1;
  return (
    <ul aria-label={label} className={`no-scrollbar m-0 flex list-none gap-3 p-0 ${one ? "" : "-mx-5 -my-1 snap-x overflow-x-auto px-5 py-1 scroll-pl-5 lg:mx-0 lg:px-0 lg:scroll-pl-0"}`}>
      {items.map((it, i) => (
        <li key={i} className={`flex ${one ? "w-full" : "w-[82%] max-w-[340px] shrink-0 snap-start"}`}>{it}</li>
      ))}
    </ul>
  );
}

/** A compact card in the carousel: what it is, one line, and one button. The card itself opens the full one. */
export function MiniCard({ id, eyebrow, needsYou = false, tone = "open", photo, badge, title, sub, detail, action, footer, strip, onOpen }: {
  id?: string; eyebrow: string; needsYou?: boolean;
  /** confirmed: a set night (photo, check, solid); tentative: a week Leaf hasn't planned yet (dashed, quiet); open: in the works. */
  tone?: "open" | "confirmed" | "tentative";
  photo?: ReactNode; badge?: ReactNode; title: string; sub?: ReactNode;
  /** More under the line (a week ahead: what Leaf does next). */
  detail?: ReactNode; action?: string; footer?: ReactNode;
  /** Along the bottom edge, full width (a set night's deal); the card gets a gold frame. */
  strip?: ReactNode;
  onOpen: () => void;
}) {
  const frame = strip ? "border-[#f5c84c] bg-fm-card"
    : needsYou ? "border-fm-accent/60 bg-fm-card"
    : tone === "confirmed" ? "border-fm-line bg-fm-card"
    : tone === "tentative" ? "border-dashed border-fm-line bg-transparent"
    : "border-fm-line bg-fm-surface";
  return (
    <div
      id={id}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
      className={`flex w-full scroll-mt-6 cursor-pointer flex-col overflow-hidden rounded-[24px] border text-left transition hover:border-fm-ink-2 ${frame}`}
    >
      {photo && <span className="relative block h-[96px] shrink-0 overflow-hidden bg-fm-surface">{photo}</span>}
      <span className="flex flex-1 flex-col gap-2 p-4">
        <span className="flex items-center justify-between gap-2">
          <span className={`font-fm-mono text-[11px] uppercase tracking-[0.12em] ${needsYou || tone === "confirmed" ? "text-fm-accent" : "text-fm-muted"}`}>{eyebrow}</span>
          {badge}
        </span>
        <span className={`font-fm-serif leading-[1.08] ${tone === "tentative" ? "text-[20px] text-fm-ink-2" : "text-[24px]"}`}>{title}</span>
        {sub && <span className={`text-[13px] leading-snug ${tone === "tentative" ? "text-fm-muted" : "text-fm-ink-2"}`}>{sub}</span>}
        {detail}
        <span className="mt-auto flex flex-col gap-2 pt-1">
          {action && (tone === "tentative" && !needsYou ? (
            <span className="text-sm font-semibold text-fm-accent">{action} →</span>
          ) : (
            <span className={`flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-bold ${needsYou ? "bg-fm-accent text-fm-canvas" : "border border-fm-line text-fm-ink"}`}>{action}</span>
          ))}
          {footer}
        </span>
      </span>
      {strip}
    </div>
  );
}

const shortDate = (v: Parameters<typeof toDate>[0]) => {
  const d = toDate(v);
  return d ? d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "";
};

/** Last night, in the carousel: rate it and split the bill live in its sheet. */
/**
 * Last time, under the carousel (the carousel is only what's coming): "How was
 * it?" rated right on the card. It leads the asks until they rate it; the
 * sheet (photos, the bill, did you make it) opens from its links.
 */
export function LastNightAsk({ night, auth, hasBill, onOpen }: { night: LastNight; auth: CrewAuth; hasBill: boolean; onOpen: () => void }) {
  const [rating, setRating] = useState<"up" | "down" | null>(night.myRating);
  const [saving, setSaving] = useState(false);
  const place = night.venue?.name || "it";
  const rate = async (value: "up" | "down") => {
    const before = rating;
    const next = rating === value ? null : value;
    setRating(next);
    setSaving(true);
    try { await run("rateCrewNight", auth, { cycleId: night.cycleId, rating: next }); }
    catch { setRating(before); }
    finally { setSaving(false); }
  };
  const btn = (value: "up" | "down", label: string) => (
    <button
      type="button"
      aria-pressed={rating === value}
      disabled={saving}
      onClick={() => void rate(value)}
      className={`h-11 min-w-0 flex-1 rounded-full border text-[15px] font-semibold transition ${
        rating === value ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink hover:border-fm-ink-2"
      }`}
    >
      {label}
    </button>
  );
  const link = "flex min-h-11 items-center text-sm font-semibold text-fm-accent";
  return (
    <section id={`plan-${night.cycleId}`} className="flex flex-col gap-3 rounded-[28px] border border-fm-accent/60 bg-fm-card p-5 lg:p-7">
      <Mono className="block text-fm-accent">Last time · {shortDate(night.startsAt)}</Mono>
      <h3 className="m-0 font-fm-serif text-[26px] font-normal leading-tight">How was {place}?</h3>
      <div className="flex gap-2">
        {btn("up", "Good one")}
        {btn("down", "Not again")}
      </div>
      {rating && <p className="m-0 text-xs text-fm-muted">{rating === "up" ? "Noted. Leaf keeps it in the mix." : "Noted. If most of the crew agrees, Leaf stops suggesting it."}</p>}
      <div className="-my-2 flex flex-wrap gap-x-5">
        {hasBill && <button type="button" onClick={onOpen} className={link}>Split the bill</button>}
        <button type="button" onClick={onOpen} className={link}>{night.photos?.length ? `Photos · ${night.photos.length}` : "Add photos"}</button>
      </div>
    </section>
  );
}

/** A round in the works, in the carousel. Its sheet holds the full card (vote, RSVP, place, date). */
/**
 * The vote on the card itself: tap the nights that work and the spot you'd
 * like, saved as you tap (crewVote / crewPlaceVote, as in the sheet). More
 * (add a night, connect a calendar, none of these) stays in the sheet.
 */
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const firstName = (n: string) => n.split(/\s+/)[0] || n;

/** "Your week note: Mon daytime is before the vote closes · Tue, Wed daytime: Oscar Wilde opens at 4pm". */
export function weekMissLine(misses: WeekMiss[] | undefined): string | null {
  if (!misses?.length) return null;
  const groups = new Map<string, WeekMiss[]>();
  for (const m of misses) {
    const k = `${m.why}|${m.when}|${m.place || ""}|${m.opens || ""}`;
    groups.set(k, [...(groups.get(k) || []), m]);
  }
  const parts = [...groups.values()].map((g) => {
    const m = g[0];
    const days = g.map((x) => DOW[new Date(`${x.date}T12:00:00Z`).getUTCDay()]).join(", ");
    const when = m.when === "day" ? " daytime" : m.when === "evening" ? " evening" : "";
    const place = m.place || "The place";
    if (m.why === "before_close") return `${days}${when} is before the vote closes`;
    if (m.why === "opens") return `${days}${when}: ${place} opens at ${m.opens}`;
    if (m.why === "closed") return `${days}: ${place} is closed`;
    return `${days}${when}: other days suited more of the crew`;
  });
  return `Your week note: ${parts.join(" · ")}`;
}

function InlineVote({ c, members = [], meId = null, onVoteDates, onVotePlace, onSaved }: {
  c: CycleView;
  /** For names and faces on each date: who tapped it, who looks free. */
  members?: Member[];
  meId?: string | null;
  onVoteDates: (options: number[]) => Promise<unknown>;
  onVotePlace: (index: number | null) => Promise<unknown>;
  onSaved?: () => void;
}) {
  const [picked, setPicked] = useState<Set<number>>(() => new Set(c.myVotes || []));
  const [place, setPlace] = useState<number | null>(c.myPlaceVote ?? null);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // Each save sends the whole set, so only the latest goes out, one at a time.
  const queued = useRef<Set<number> | null>(null);
  const saving = useRef(false);
  const save = (next: Set<number>) => {
    queued.current = next;
    if (saving.current) return;
    saving.current = true;
    setState("saving");
    void (async () => {
      let failed = false;
      while (queued.current) {
        const sending = queued.current;
        queued.current = null;
        try { await onVoteDates([...sending]); } catch { failed = true; }
      }
      saving.current = false;
      setState(failed ? "error" : "saved");
      if (!failed) onSaved?.();
    })();
  };
  const toggle = (i: number) => {
    const n = new Set(picked);
    if (n.has(i)) n.delete(i); else n.add(i);
    setPicked(n);
    save(n);
  };
  const pickPlace = (i: number) => {
    const next = place === i ? null : i;
    const before = place;
    setPlace(next);
    setState("saving");
    onVotePlace(next).then(() => { setState("saved"); onSaved?.(); }).catch(() => { setPlace(before); setState("error"); });
  };
  const places = c.placeOptions || [];
  const ev = cycleIsEvening(c);
  const byId = new Map(members.filter((m) => m.userId).map((m) => [m.userId as string, m]));
  return (
    <div onClick={(e) => e.stopPropagation()} className="flex cursor-default flex-col gap-3 pt-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-semibold text-fm-ink">{c.options.length > 1 ? `Which ${ev ? "nights" : "days"} work? Tap any you'd go to.` : `Can you make it?`}</span>
        <span role="status" aria-live="polite" className={`shrink-0 text-[12px] ${state === "error" ? "text-fm-danger" : "text-fm-muted"}`}>
          {state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : state === "error" ? "Didn't save, tap again" : ""}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {c.options.map((o, i) => {
          const d = dayParts(o.date);
          const on = picked.has(i);
          // Who tapped it: everyone else's saved votes, and mine as it stands on screen.
          const voterIds = [...Object.entries(c.votes || {}).filter(([id, v]) => id !== meId && v.includes(i)).map(([id]) => id), ...(on && meId ? [meId] : [])];
          const voters = voterIds.map((id) => byId.get(id)).filter((m): m is Member => Boolean(m));
          const fit = c.fit?.[i];
          const free = (c.freeBy?.[i] || []).map((id) => (id === meId ? "You" : byId.get(id) ? firstName(byId.get(id)!.name) : null)).filter((n): n is string => Boolean(n));
          return (
            <button key={i} type="button" aria-pressed={on} onClick={() => toggle(i)}
              aria-label={`${d.dow} ${d.month} ${d.day}${voters.length ? `, ${voters.map((m) => firstName(m.name)).join(", ")} can go` : ""}${free.length ? `, free: ${free.join(", ")}` : ""}`}
              className={`flex min-w-0 flex-col items-start gap-0.5 rounded-2xl border px-3 py-2 text-left transition ${on ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line bg-fm-canvas text-fm-ink hover:border-fm-ink-2"}`}>
              <span className={`font-fm-mono text-[10px] uppercase tracking-[0.1em] ${on ? "" : "text-fm-muted"}`}>{d.dow}{o.time ? ` ${timeLabel(o.time)}` : ""}</span>
              <span className="font-fm-serif text-[24px] leading-none">{d.month} {d.day}</span>
              {voters.length > 0 ? (
                <span className="mt-1 flex items-center">
                  {voters.slice(0, 4).map((m, k) => (
                    <span key={m.membershipId} className={k ? "-ml-1.5" : ""}><Avatar name={m.name} src={m.avatar} size={18} ring={on ? "ring-2 ring-fm-ink" : "ring-2 ring-fm-canvas"} /></span>
                  ))}
                  {voters.length > 4 && <span className="ml-1 text-[11px]">+{voters.length - 4}</span>}
                </span>
              ) : on ? <Check size={13} strokeWidth={2.6} aria-hidden /> : null}
              {fit && fit.known > 0 && (
                // A count, not names: names cut off on a phone's narrow tile. Who is free stays in the label and in More on the vote.
                <span className={`mt-0.5 w-full text-[11px] leading-tight ${on ? "" : "text-fm-muted"}`}>
                  {fit.free} of {fit.known} free
                </span>
              )}
            </button>
          );
        })}
      </div>
      {weekMissLine(c.myWeekMisses) && <p className="m-0 text-[12px] leading-snug text-fm-muted">{weekMissLine(c.myWeekMisses)}</p>}
      {places.length > 1 && (
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-fm-ink">Where? Pick the spot you&rsquo;d like.</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {places.map((o, i) => {
              const on = place === i;
              return (
                <button key={o.locationId || i} type="button" aria-pressed={on} onClick={() => pickPlace(i)}
                  className={`flex min-w-0 items-center gap-3 rounded-2xl border py-2 pl-2 pr-3 text-left transition ${on ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line bg-fm-canvas text-fm-ink hover:border-fm-ink-2"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={o.photo || "/place-placeholder.jpg"} alt="" className="h-10 w-10 shrink-0 rounded-xl object-cover" />
                  <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="truncate text-[14px] font-semibold">{o.name}</span>
                    <span className={`truncate text-[12px] ${on ? "" : "text-fm-muted"}`}>{o.votes} {o.votes === 1 ? "vote" : "votes"}{o.neighborhood || o.category ? ` · ${o.neighborhood || o.category}` : ""}</span>
                  </span>
                  {on && <Check size={15} strokeWidth={2.6} aria-hidden />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** A party before its first guest: the nights and spots on the vote, right on the card. */
function WaitingVote({ c }: { c: CycleView }) {
  const spots = (c.proposedPlaces || []).map((p) => (typeof p === "string" ? { name: p, url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p)}`, photo: null, category: null } : p));
  return (
    <div className="flex flex-col gap-3 pt-1">
      {c.options.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="font-fm-mono text-[10px] uppercase tracking-[0.12em] text-fm-muted">{c.options.length > 1 ? "The nights on the vote" : "The night"}</span>
          <div className="flex flex-wrap gap-2">
            {c.options.map((o) => {
              const d = dayParts(o.date);
              return (
                <div key={o.date} className="flex w-[78px] flex-col items-center rounded-2xl border border-fm-line bg-fm-canvas py-2">
                  <span className="font-fm-mono text-[10px] uppercase text-fm-muted">{d.dow}</span>
                  <span className="font-fm-serif text-[26px] leading-none">{d.day}</span>
                  <span className="mt-0.5 text-[11px] text-fm-ink-2">{d.month}{o.time ? ` ${timeLabel(o.time)}` : ""}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {spots.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="font-fm-mono text-[10px] uppercase tracking-[0.12em] text-fm-muted">{c.spotsByLeaf ? (spots.length > 1 ? "Leaf\u2019s picks on the vote" : "Leaf\u2019s pick") : spots.length > 1 ? "The spots on the vote" : "The spot"}</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {spots.map((info) => (
              <a key={info.name} href={info.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                className="flex min-w-0 items-center gap-3 rounded-2xl border border-fm-line bg-fm-canvas py-2 pl-2 pr-3.5 text-fm-ink no-underline transition hover:border-fm-ink-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={info.photo || "/place-placeholder.jpg"} alt="" className="h-10 w-10 shrink-0 rounded-xl object-cover" />
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="truncate text-[14px] font-semibold">{info.name}</span>
                  <span className="truncate text-[12px] text-fm-muted">{info.category || "Open in Maps"}</span>
                </span>
              </a>
            ))}
          </div>
        </div>
      )}
      <span className="text-[13px] text-fm-ink-2">The vote opens as soon as the first guest joins. Guests pick from these on the invite.</span>
    </div>
  );
}

/**
 * A crew's picked games (it follows a team or a show): one card, every game
 * on it, a tap on each one you'll go to. Each game is its own round underneath
 * (its vote stays open until about a week before it, then it's set and invited).
 */
export function FollowGamesCard({ rounds, members = [], meId = null, onOpen, onVote, onSaved, onAddGame, calendarSynced = true, onConnectCalendar }: {
  rounds: CycleView[]; members?: Member[]; meId?: string | null;
  /** "+ Add a game": the team's other dates. */
  onAddGame?: () => void;
  calendarSynced?: boolean;
  /** Not synced yet: connect, and each tile says who's free. */
  onConnectCalendar?: (provider: "google" | "outlook") => void;
  onOpen: (cycleId: string) => void;
  /** Yes (or not) to a game: its round's one date. */
  onVote?: (cycleId: string, going: boolean) => Promise<unknown>;
  onSaved?: () => void;
}) {
  const [mine, setMine] = useState<Record<string, boolean>>(() => Object.fromEntries(rounds.map((c) => [c.cycleId, (c.myVotes || []).includes(0)])));
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const sorted = [...rounds].sort((a, b) => (a.options[0]?.date || "").localeCompare(b.options[0]?.date || ""));
  const unanswered = sorted.filter((c) => c.state === "polling" && !mine[c.cycleId]).length;
  const what = sorted.find((c) => c.followBatch?.query)?.followBatch?.query || "The games";
  const venue = sorted.find((c) => c.venue?.name)?.venue?.name || null;
  const byId = new Map(members.filter((m) => m.userId).map((m) => [m.userId as string, m]));
  const tap = (c: CycleView) => {
    if (!onVote || c.state !== "polling") return;
    const next = !mine[c.cycleId];
    setMine((m) => ({ ...m, [c.cycleId]: next }));
    setState("saving");
    onVote(c.cycleId, next)
      .then(() => { setState("saved"); onSaved?.(); })
      .catch(() => { setMine((m) => ({ ...m, [c.cycleId]: !next })); setState("error"); });
  };
  return (
    <MiniCard
      id={`plan-${sorted[0]?.cycleId}`}
      eyebrow={unanswered && onVote ? `Needs you · ${unanswered} ${unanswered === 1 ? "game" : "games"}` : `${sorted.length} games`}
      needsYou={Boolean(unanswered && onVote)}
      title={what.charAt(0).toUpperCase() + what.slice(1)}
      sub={venue || undefined}
      detail={
        <div onClick={(e) => e.stopPropagation()} className="flex cursor-default flex-col gap-3 pt-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] font-semibold text-fm-ink">{onVote ? "Which games work? Tap any you'd go to." : "The games"}</span>
            <span role="status" aria-live="polite" className={`shrink-0 text-[12px] ${state === "error" ? "text-fm-danger" : "text-fm-muted"}`}>
              {state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : state === "error" ? "Didn't save, tap again" : ""}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {sorted.map((c) => {
              const o = c.options[0];
              if (!o) return null;
              const d = dayParts(o.date);
              const on = Boolean(mine[c.cycleId]);
              const voterIds = [...Object.entries(c.votes || {}).filter(([id, v]) => id !== meId && v.includes(0)).map(([id]) => id), ...(on && meId ? [meId] : [])];
              const voters = voterIds.map((id) => byId.get(id)).filter((m): m is Member => Boolean(m));
              const ready = c.state === "polling" && Boolean(onVote);
              return (
                <button key={c.cycleId} type="button" aria-pressed={on}
                  onClick={() => (ready ? tap(c) : onOpen(c.cycleId))}
                  aria-label={`${o.label || ""} ${d.dow} ${d.month} ${d.day}${voters.length ? `, ${voters.map((m) => firstName(m.name)).join(", ")} going` : ""}`}
                  className={`flex min-w-0 flex-col items-start gap-0.5 rounded-2xl border px-3 py-2 text-left transition ${on ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line bg-fm-canvas text-fm-ink hover:border-fm-ink-2"}`}>
                  <span className={`font-fm-mono text-[10px] uppercase tracking-[0.1em] ${on ? "" : "text-fm-muted"}`}>{d.dow}{o.time ? ` ${timeLabel(o.time)}` : ""}</span>
                  <span className="whitespace-nowrap font-fm-serif text-[24px] leading-none">{d.month} {d.day}</span>
                  {o.label && <span className="w-full truncate text-[13px] font-semibold leading-tight">{o.label}</span>}
                  {voters.length > 0 ? (
                    <span className="mt-1 flex items-center">
                      {voters.slice(0, 4).map((m, k) => (
                        <span key={m.membershipId} className={k ? "-ml-1.5" : ""}><Avatar name={m.name} src={m.avatar} size={18} ring={on ? "ring-2 ring-fm-ink" : "ring-2 ring-fm-canvas"} /></span>
                      ))}
                      {voters.length > 4 && <span className="ml-1 text-[11px]">+{voters.length - 4}</span>}
                    </span>
                  ) : on ? <Check size={13} strokeWidth={2.6} aria-hidden /> : null}
                  {c.fit?.[0] && c.fit[0].known > 0 && (
                    <span className={`mt-0.5 w-full text-[11px] leading-tight ${on ? "" : "text-fm-muted"}`}>{c.fit[0].free} of {c.fit[0].known} free</span>
                  )}
                </button>
              );
            })}
            {onAddGame && (
              <button type="button" onClick={onAddGame}
                className="flex min-h-[88px] min-w-0 flex-col items-start justify-center gap-1 rounded-2xl border border-dashed border-fm-line px-3 py-2 text-left text-fm-ink-2 transition hover:border-fm-ink-2 hover:text-fm-ink">
                <Plus size={16} aria-hidden />
                <span className="text-[13px] font-semibold">Add a game</span>
              </button>
            )}
          </div>
          {!calendarSynced && onConnectCalendar && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-fm-line-dim px-3.5 py-2.5">
              <p className="m-0 basis-full text-[13px] leading-snug text-fm-ink-2">Connect your calendar so the crew sees which games you&rsquo;re free for.</p>
              {(["google", "outlook"] as const).map((p) => (
                <button key={p} type="button" onClick={() => onConnectCalendar(p)}
                  className="h-9 shrink-0 rounded-full border border-fm-line px-3.5 text-[13px] font-semibold text-fm-ink hover:bg-fm-card">
                  {p === "google" ? "Google" : "Outlook"}
                </button>
              ))}
            </div>
          )}
        </div>
      }
      onOpen={() => sorted[0] && onOpen(sorted[0].cycleId)}
    />
  );
}

export function RoundMini({ c, members, meId, partyTitle, bookPhoto, nightDeal = null, onOpen, onTellLeaf, onSkip, onSitOut, skipping = false, onRsvp, rsvping = null, onVoteDates, onVotePlace, onVoted }: { c: CycleView; partyTitle?: string | null; bookPhoto?: string | null; onOpen: () => void; onTellLeaf?: () => void; onSkip?: () => void; onSitOut?: (out: boolean) => void; skipping?: boolean; onRsvp?: (going: boolean) => void; rsvping?: "in" | "out" | null;
  /** The crew and me: names and faces on the vote's dates. */
  members?: Member[]; meId?: string | null;
  /** Vote right on the card (crewVote / crewPlaceVote); onVoted reloads the page once saved. */
  onVoteDates?: (options: number[]) => Promise<unknown>; onVotePlace?: (index: number | null) => Promise<unknown>; onVoted?: () => void;
  /** A set night: the place's deal that runs then (dealForNight), or one it misses ("Ends at 6pm…"). */
  nightDeal?: { text: string; source: string | null; missed: string | null } | null }) {
  // Skip this one, after a confirm: the organizer's calls the round off for
  // everyone (onSkip); a member's sits them out (onSitOut), and only calls it
  // off when fewer than 2 people are left.
  const [confirmSkip, setConfirmSkip] = useState(false);
  // Already voted when the page loaded: the vote folds to one line (Change opens it).
  // Voting here keeps it open, so you can tap more than one date.
  const [voteOpen, setVoteOpen] = useState(() => !((c.myVotes?.length ?? 0) > 0));
  const going = Object.values(c.rsvps || {}).filter((r) => r === "in").length;
  // Brunch is a plan, not a night.
  const evening = cycleIsEvening(c);
  const label = c.weekendPlan?.label || partyTitle || c.planName || null;
  if (c.state === "polling") {
    const satOut = Boolean(c.satOut);
    const voted = (c.myVotes?.length ?? 0) > 0 || satOut;
    const answered = c.votes ? Object.keys(c.votes).length : 0;
    const closes = c.pollClosesAt ? shortDate(c.pollClosesAt) : "";
    const places = c.placeOptions?.length ?? 0;
    const needsYou = !voted && c.invited !== false;
    const game = c.options.length === 1 && c.options[0].label ? c.options[0].label : null;
    return (
      <MiniCard
        id={`plan-${c.cycleId}`}
        eyebrow={needsYou ? "Needs you · the vote" : satOut ? "Voting · you're sitting out" : "Voting"}
        needsYou={needsYou}
        // One game or show date ("vs. Heat"): the card is that game, not a vote on dates.
        title={label || (game ? game : "Vote on the next night")}
        sub={[game ? c.venue?.name || null : `${c.options.length} ${c.options.length === 1 ? "date" : "dates"}${places > 1 ? ` · ${places} places` : ""}`, `${answered} answered`, closes ? `closes ${closes}` : null].filter(Boolean).join(" · ")}
        detail={!satOut && onVoteDates && onVotePlace && c.options.length > 0 && voted && !voteOpen ? (
          <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-2 rounded-full bg-fm-accent/10 py-1.5 pl-2 pr-3">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-fm-accent text-fm-canvas" aria-hidden><Check size={12} strokeWidth={3} /></span>
            <span className="min-w-0 flex-1 truncate text-[13px] text-fm-ink-2">
              <span className="font-semibold text-fm-ink">You picked </span>
              {[(c.myVotes || []).map((i) => c.options[i]).filter(Boolean).map(optionLabel).join(", "),
                c.myPlaceVote != null && places > 1 ? c.placeOptions?.[c.myPlaceVote]?.name : null].filter(Boolean).join(" · ")}
            </span>
            <button type="button" onClick={() => setVoteOpen(true)} className="shrink-0 text-[13px] font-bold text-fm-accent">Change</button>
          </div>
        ) : !satOut && onVoteDates && onVotePlace && c.options.length > 0 ? <InlineVote c={c} members={members} meId={meId} onVoteDates={onVoteDates} onVotePlace={onVotePlace} onSaved={onVoted} /> : undefined}
        // With the vote on the card, the sheet is for the rest (who's answered, add a night, none of these).
        action={satOut ? "See the vote" : onVoteDates && c.options.length > 0 ? "More on the vote" : voted ? "Change your vote" : "Vote now"}
        footer={satOut && onSitOut ? (
          <div onClick={(e) => e.stopPropagation()} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            <span className="text-fm-muted">You&apos;re sitting this one out.</span>
            <button type="button" disabled={skipping} onClick={() => onSitOut(false)} className="min-h-9 font-semibold text-fm-accent disabled:opacity-50">Undo</button>
          </div>
        ) : confirmSkip && (onSkip || onSitOut) ? (
          <div onClick={(e) => e.stopPropagation()} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            <span className="text-fm-ink">{onSkip ? "Skip this round? Leaf tells the crew." : "Sit this one out? With fewer than 2 left, the night's off."}</span>
            <button type="button" disabled={skipping} onClick={() => { setConfirmSkip(false); if (onSkip) onSkip(); else onSitOut?.(true); }} className="min-h-9 font-semibold text-fm-accent disabled:opacity-50">{skipping ? "Skipping…" : "Yes, skip it"}</button>
            <button type="button" disabled={skipping} onClick={() => setConfirmSkip(false)} className="min-h-9 text-fm-muted">Keep it</button>
          </div>
        ) : (onTellLeaf || onSkip || onSitOut) && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            {onTellLeaf && (
              <button type="button" onClick={(e) => { e.stopPropagation(); onTellLeaf(); }} className="min-h-9 text-[13px] text-fm-muted">
                Days never work? <span className="font-semibold text-fm-accent">Tell Leaf</span>
              </button>
            )}
            {(onSkip || onSitOut) && (
              <button type="button" onClick={(e) => { e.stopPropagation(); setConfirmSkip(true); }} className="min-h-9 text-[13px] text-fm-muted underline underline-offset-4">
                Skip this one
              </button>
            )}
          </div>
        )}
        onOpen={onOpen}
      />
    );
  }
  if (c.state === "locked" || c.state === "booked") {
    const needsYou = !c.myRsvp && c.invited !== false;
    // A happening's image, else the place's own photo (or its photo in the book).
    const img = c.happening?.imageUrl || c.venuePhoto || bookPhoto || null;
    return (
      <MiniCard
        id={`plan-${c.cycleId}`}
        tone="confirmed"
        needsYou={needsYou}
        photo={img ? <PlacePhoto src={img} locationId={c.venueLocationId || null} fallback={null} /> : undefined}
        eyebrow={c.chosenOption ? new Date(`${c.chosenOption.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "Date set"}
        badge={
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-fm-accent px-2 py-0.5 text-[11px] font-bold text-fm-canvas">
            <Check size={12} strokeWidth={3} aria-hidden /> {c.state === "booked" ? "Booked" : "Confirmed"}
          </span>
        }
        title={label || c.venue?.name || c.planTitle || (evening ? "The night" : "The plan")}
        sub={`${c.chosenOption?.time ? `${timeLabel(c.chosenOption.time)} · ` : ""}${label && c.venue?.name ? `${c.venue.name} · ` : ""}${going} going${c.myRsvp === "in" ? " · you're in" : c.myRsvp === "out" ? " · you're out" : ""}`}
        // A line about it: the happening's own words, else Google's summary of the place, else where it is.
        detail={(() => {
          const about = c.happening?.description || c.venueBlurb || (c.venue && !c.venue.fixed ? c.venue.address : null);
          const aboutLine = about ? <span className={`${nightDeal ? "line-clamp-2" : "line-clamp-3"} text-[13px] leading-snug text-fm-muted`}>{about}</span> : null;
          // The night misses the deal's hours: said quietly, so someone can move it.
          const miss = nightDeal?.missed ? (
            <span className="flex flex-col gap-0.5 rounded-[14px] border border-dashed border-[#6b5a2a] px-3 py-2">
              <span className="text-[13px] font-semibold text-fm-ink first-letter:uppercase">{nightDeal.text}</span>
              <span className="text-[12px] leading-snug text-[#d8caa0]">{nightDeal.missed}</span>
            </span>
          ) : null;
          return aboutLine || miss ? <>{aboutLine}{miss}</> : undefined;
        })()}
        // The deal runs that night: a gold strip along the bottom.
        strip={nightDeal && !nightDeal.missed ? (
          <span className="flex items-center gap-3 px-4 py-3" style={{ background: "#f5c84c", color: "#101a16" }}>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-fm-mono text-[10px] font-bold uppercase tracking-[0.12em]">Your deal that night</span>
              <span className="line-clamp-2 text-[14px] font-extrabold leading-snug first-letter:uppercase">{nightDeal.text}</span>
            </span>
            {nightDeal.source && /^https?:\/\//i.test(nightDeal.source) && (
              <a href={nightDeal.source} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="shrink-0 text-[13px] font-extrabold underline underline-offset-2">See it</a>
            )}
          </span>
        ) : undefined}
        // Not answered yet: answer right on the card (one tap), then See the night.
        action={needsYou && onRsvp ? undefined : needsYou ? "Are you in?" : evening ? "See the night" : "See the plan"}
        footer={needsYou && onRsvp ? (
          // Neither looks chosen (a filled I'm in read as already answered): an unanswered question.
          <div onClick={(e) => e.stopPropagation()} role="group" aria-label="Are you in?" className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-fm-accent">Are you in?</span>
            <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={rsvping !== null} onClick={() => onRsvp(true)} className="flex min-h-11 items-center justify-center rounded-full border border-fm-accent px-4 text-sm font-bold text-fm-accent hover:bg-fm-accent/10 disabled:opacity-60">
              {rsvping === "in" ? "Saving…" : "I'm in"}
            </button>
            <button type="button" disabled={rsvping !== null} onClick={() => onRsvp(false)} className="flex min-h-11 items-center justify-center rounded-full border border-fm-line px-4 text-sm font-bold text-fm-ink disabled:opacity-60">
              {rsvping === "out" ? "Saving…" : "Can't make it"}
            </button>
            </div>
          </div>
        ) : undefined}
        onOpen={onOpen}
      />
    );
  }
  return (
    <MiniCard
      id={`plan-${c.cycleId}`}
      eyebrow="Being planned"
      title={label || c.venue?.name || "Leaf is on it"}
      sub={c.waitingForQuorum ? "Waiting for more people to join" : c.venue ? "Leaf is finding dates" : "Leaf is picking a place"}
      // A party before its first guest: what's on the vote, here (no plan to see yet).
      detail={partyTitle && c.options.length > 0 ? <WaitingVote c={c} /> : undefined}
      action={partyTitle && c.options.length > 0 ? "Change spots or call it off" : "See the plan"}
      onOpen={onOpen}
    />
  );
}

/**
 * A week ahead on the crew's rhythm, in the carousel. Tapping it (or Update
 * preferences) opens the week's sheet: its place, and what you said about it.
 * Top right: the organizer's Skip this week (asks first), or a member's I'm
 * out this week; a skipped week's Undo.
 */
/** Leaf's idea leans out once per page load (the first open week that has one). */
let ideaLeaned = false;

export function WeekMini({ s, onOpen, mine = null, onPrefs, onUndoPrefs, undoing = false, onSkip, onUndoSkip, onOut, topBusy = false, ideas = null, onPlanIdea, ideaBusy = false, onAddPlan }: {
  s: LineupSlot; onOpen: () => void;
  /** The organizer, on a skipped week: Add a plan for that week instead. */
  onAddPlan?: () => void;
  /** What you said about this week (Update preferences), read back. */
  mine?: { summary: string } | null;
  /** Update preferences: what this one week looks like for you. Members only. */
  onPrefs?: () => void; onUndoPrefs?: () => void; undoing?: boolean;
  /** The organizer: skip the week for the crew, or undo a skip. */
  onSkip?: () => void; onUndoSkip?: () => void;
  /** A member: out all week (their note for it). */
  onOut?: () => void;
  topBusy?: boolean;
  /** Leaf's ideas for this week (nights of stops from the book): on the card's back. */
  ideas?: BestPlan[] | null;
  /** The organizer: plan the week as this idea (its first place, then its stops). */
  onPlanIdea?: (p: BestPlan) => void;
  ideaBusy?: boolean;
}) {
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [lean, setLean] = useState(false);
  const [ideaAt, setIdeaAt] = useState(0);
  const hasIdea = Boolean(ideas?.length) && !s.skipped;
  useEffect(() => {
    if (!hasIdea || ideaLeaned) return;
    ideaLeaned = true;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const a = window.setTimeout(() => setLean(true), 1200);
    const b = window.setTimeout(() => setLean(false), 1200 + 5500);
    return () => { window.clearTimeout(a); window.clearTimeout(b); };
  }, [hasIdea]);
  // Its week (Mon–Sun), not a day: Leaf picks the night with the crew later.
  const d = new Date(`${s.date}T12:00:00`);
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const md = (x: Date) => x.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const day = `Week of ${md(monday)}`;
  const place = s.place ? (s.place.title || s.place.name) : null;
  const top = (label: string, onClick: () => void) => (
    <button
      type="button"
      disabled={topBusy}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className="-my-1 shrink-0 rounded-full border border-fm-line px-3 py-1 text-[12px] font-bold text-fm-ink hover:border-fm-ink-2 disabled:opacity-60"
    >
      {topBusy ? "…" : label}
    </button>
  );
  if (s.skipped) {
    return (
      <MiniCard
        tone="tentative"
        eyebrow={day}
        badge={onUndoSkip ? top("Undo", onUndoSkip) : undefined}
        title="Skipped"
        sub="No night this week. Leaf picks up again the week after."
        // Its clay picture (public/friend-mode/weeks/skipped.webp) fills the
        // card to the height of the weeks beside it.
        detail={
          <span className="flex flex-1 items-center justify-center py-2" aria-hidden>
            <img src="/friend-mode/weeks/skipped.webp" alt="" width={160} height={160}
              className={`${onAddPlan ? "size-[120px]" : "size-[160px]"} object-contain`}
              onError={(e) => { e.currentTarget.style.display = "none"; }} />
          </span>
        }
        // The organizer can still put a different night on the week: their place, their dates.
        footer={onAddPlan ? (
          <button type="button" onClick={(e) => { e.stopPropagation(); onAddPlan(); }}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-fm-line px-4 text-sm font-bold text-fm-ink hover:border-fm-ink-2">
            <Plus size={15} strokeWidth={2.6} aria-hidden /> Add a plan instead
          </button>
        ) : undefined}
        onOpen={onOpen}
      />
    );
  }
  const outAllWeek = /^out all week$/i.test(mine?.summary || "");
  // What Leaf does next, so a week with nothing to do yet still says something:
  // the round starts (its place and a few nights to vote on), the vote runs
  // about two days (POLL_WINDOW_HOURS), then the night is set.
  const start = new Date(`${s.roundStartsOn}T12:00:00`);
  const closes = new Date(start);
  closes.setDate(start.getDate() + 2);
  const steps: [string, string][] = [
    [md(start), place ? `Leaf sends a vote on nights at ${s.place?.name || place}${s.place?.stops?.length ? `, then ${s.place.stops.map((x) => x.name).join(", then ")}` : ""}` : "Leaf picks a place and sends a vote on nights"],
    [md(closes), "The vote closes and the night is set"],
    ["That week", "You go"],
  ];
  const ideaLine = hasIdea ? (
    <button type="button" onClick={(e) => { e.stopPropagation(); setFlipped(true); }}
      className="flex items-center gap-1.5 self-center text-[12px] font-semibold text-fm-accent">
      <span aria-hidden>↻</span> Leaf has an idea for this week
    </button>
  ) : null;
  const front = (
    <MiniCard
      tone="tentative"
      eyebrow={day}
      badge={confirmSkip ? undefined : onSkip ? top("Skip this week", () => setConfirmSkip(true)) : onOut && !outAllWeek ? top("I’m out this week", onOut) : undefined}
      title={place || "Leaf plans this one"}
      sub={place ? "Picked from the book. Nothing to do yet:" : "Nothing to do yet. Here's how it goes:"}
      detail={confirmSkip ? (
        <div onClick={(e) => e.stopPropagation()} className="flex flex-col gap-2 rounded-2xl border border-fm-danger/50 bg-fm-danger/10 p-3">
          <span className="text-[14px] font-semibold text-fm-ink">Skip the {day.toLowerCase()} for everyone?</span>
          <span className="text-[12px] text-fm-ink-2">No vote goes out. Leaf picks up again the week after.</span>
          <div className="flex items-center gap-3">
            <button type="button" disabled={topBusy} onClick={() => { onSkip?.(); setConfirmSkip(false); }} className="min-h-9 rounded-full border border-fm-line px-4 text-[13px] font-bold text-fm-ink disabled:opacity-60">Skip it</button>
            <button type="button" onClick={() => setConfirmSkip(false)} className="min-h-9 text-[13px] text-fm-muted">Keep it</button>
          </div>
        </div>
      ) : (
        <ol className="m-0 flex list-none flex-col p-0 pt-1">
          {steps.map(([when, what], i) => (
            <li key={i} className="flex gap-2.5">
              <span className="flex w-3 flex-col items-center" aria-hidden>
                <span className="mt-[3px] h-2.5 w-2.5 shrink-0 rounded-full border-2 border-fm-line" />
                {i < steps.length - 1 && <span className="w-0.5 flex-1 bg-fm-line-dim" />}
              </span>
              <span className={`flex flex-col ${i < steps.length - 1 ? "pb-2.5" : ""}`}>
                <span className="font-fm-mono text-[10px] uppercase tracking-[0.12em] text-fm-muted">{when}</span>
                <span className="text-[13px] leading-snug text-fm-ink-2">{what}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      action={onPrefs ? undefined : place ? "Change the place, or skip" : "See the week"}
      footer={onPrefs ? (
        <div onClick={(e) => e.stopPropagation()} className="flex flex-col gap-2">
          {mine?.summary && (
            // One line: tap it to see or change all of it in the sheet.
            <div className="flex items-center gap-2 rounded-full bg-fm-accent/10 py-1.5 pl-2 pr-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-fm-accent text-fm-canvas" aria-hidden><Check size={12} strokeWidth={3} /></span>
              <button type="button" onClick={onPrefs} title={mine.summary} className="min-w-0 flex-1 truncate text-left text-[13px] font-semibold text-fm-ink">
                That week: <span className="font-normal text-fm-ink-2">{mine.summary}</span>
              </button>
              <button type="button" disabled={undoing} onClick={onUndoPrefs} className="shrink-0 text-[13px] font-bold text-fm-accent disabled:opacity-60">{undoing ? "…" : "Undo"}</button>
            </div>
          )}
          <button type="button" onClick={onPrefs} className={`flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-bold ${mine?.summary ? "border border-fm-line text-fm-ink" : "bg-fm-accent text-fm-canvas"}`}>
            Update preferences
          </button>
          {ideaLine}
        </div>
      ) : ideaLine ?? undefined}
      onOpen={onOpen}
    />
  );
  if (!hasIdea || !ideas) return front;
  const idea = ideas[ideaAt % ideas.length];
  const back = (
    // Tapped while the week card leans aside: the idea comes to the front.
    <div onClick={(e) => { e.stopPropagation(); if (lean && !flipped) { setLean(false); setFlipped(true); } }} className={`flex w-full flex-col gap-2 overflow-hidden rounded-[24px] border border-fm-accent/60 bg-fm-card p-4 ${lean && !flipped ? "cursor-pointer" : ""}`}>
      <span className="flex items-center justify-between gap-2">
        <span className="font-fm-mono text-[11px] uppercase tracking-[0.12em] text-fm-accent">Leaf&rsquo;s idea</span>
        <button type="button" onClick={() => setFlipped(false)} className="-my-1 shrink-0 rounded-full border border-fm-line px-3 py-1 text-[12px] font-bold text-fm-ink">↺ Back</button>
      </span>
      <span className="font-fm-serif text-[22px] leading-[1.08] text-fm-ink">{idea.title}</span>
      <span className="text-[12px] leading-snug text-fm-ink-2">{idea.blurb || `${idea.stops.length} places nobody’s been to yet, a short walk apart.`}</span>
      <ol className="m-0 flex list-none flex-col p-0">
        {idea.stops.map((st, i) => (
          <li key={st.locationId || st.placeId || st.name} className="flex flex-col">
            {i > 0 && st.walkMin != null && (
              <span className="ml-[17px] border-l border-fm-line-dim py-1 pl-3 font-fm-mono text-[10px] text-fm-muted">{st.walkMin} min walk</span>
            )}
            <span className="flex items-center gap-2.5">
              <span className="size-9 shrink-0 overflow-hidden rounded-lg bg-fm-surface">
                {st.photo && <img src={st.photo} alt="" className="size-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="font-fm-mono text-[10px] uppercase tracking-[0.12em] text-fm-accent">{i === 0 ? st.kindLabel : `Then ${st.kindLabel}`}</span>
                <span className="truncate text-[14px] font-bold text-fm-ink">{st.name}</span>
                {st.neighborhood && <span className="truncate text-[12px] text-fm-muted">{st.neighborhood}</span>}
              </span>
            </span>
          </li>
        ))}
      </ol>
      <span className="mt-auto flex items-center gap-2 pt-1">
        {onPlanIdea && (
          <button type="button" disabled={ideaBusy} onClick={() => onPlanIdea(idea)} className="flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-full bg-fm-accent px-4 text-sm font-bold text-fm-canvas disabled:opacity-60">
            {ideaBusy ? "…" : "Plan this one"}
          </button>
        )}
        {ideas.length > 1 && (
          <button type="button" onClick={() => setIdeaAt((n) => n + 1)} className={`flex min-h-11 items-center justify-center whitespace-nowrap rounded-full border border-fm-line px-4 text-sm font-bold text-fm-ink ${onPlanIdea ? "" : "flex-1"}`}>Another</button>
        )}
      </span>
      {!onPlanIdea && <span className="text-[12px] text-fm-muted">Or leave it: Leaf still plans this week on its own.</span>}
    </div>
  );
  // One cell for both faces, so the back is the front's height. Leaning out,
  // the back sits flat under the front so the idea shows; flipped, it turns.
  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] [perspective:1400px]">
      <div className={`grid w-full min-w-0 grid-cols-[minmax(0,1fr)] transition-transform duration-500 [grid-area:1/1] [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}>
        <div className={`flex w-full min-w-0 rounded-[24px] bg-fm-canvas [backface-visibility:hidden] [grid-area:1/1] ${lean ? "relative z-10 animate-[fmLean_5.5s_cubic-bezier(.3,.7,.3,1)_1] origin-bottom-left" : ""}`}>{front}</div>
        <div className={`flex w-full min-w-0 [backface-visibility:hidden] [grid-area:1/1] ${lean && !flipped ? "" : "[transform:rotateY(180deg)]"}`}>{back}</div>
      </div>
    </div>
  );
}

/** Pills that start a week note: when it works, and what kind of night. */
const WEEK_PILLS = ["Out Thursday", "Daytime works Tue/Wed", "Holiday vibes", "Only after 8", "Somewhere outside", "Keep it cheap", "Brunch", "Karaoke", "Out all week"];

/** Update preferences on a week ahead: say how that one week looks, in your own words (in the week's sheet). */
export function WeekPrefsForm({ initial = "", onSave }: { initial?: string; onSave: (text: string) => Promise<void> }) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const add = (p: string) => setText((t) => (t.trim() ? `${t.trim().replace(/[.,;]$/, "")}, ${p.toLowerCase()}` : p));
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text.trim() || saving) return;
        setSaving(true);
        setErr("");
        try { await onSave(text.trim()); } catch (x) { setErr(x instanceof Error ? x.message : "Something went wrong."); } finally { setSaving(false); }
      }}
    >
      <label htmlFor="week-prefs" className="sr-only">How that week looks for you</label>
      <textarea
        id="week-prefs"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={500}
        placeholder="I'm out Thursday, but I'm off Tue and Wed so lunch works. Something low-key."
        className="w-full resize-none rounded-2xl border border-fm-line bg-fm-canvas px-4 py-3 text-[16px] leading-snug text-fm-ink placeholder:text-fm-muted focus:border-fm-accent focus:outline-none"
      />
      <div className="flex flex-wrap gap-1.5">
        {WEEK_PILLS.map((p) => (
          <button key={p} type="button" onClick={() => add(p)} className="min-h-8 rounded-full border border-fm-line px-3 text-[13px] font-semibold text-fm-ink-2 hover:border-fm-ink-2">{p}</button>
        ))}
      </div>
      {err && <p className="m-0 text-[13px] text-red-400">{err}</p>}
      <button type="submit" disabled={!text.trim() || saving || text.trim() === initial.trim()} className="flex min-h-11 w-fit items-center justify-center rounded-full bg-fm-accent px-6 text-sm font-bold text-fm-canvas disabled:opacity-50">
        {saving ? "Telling Leaf…" : "Tell Leaf"}
      </button>
      <p className="m-0 text-[12px] text-fm-muted">Just this week: your usual stays the same. Leaf weighs this with everyone else&rsquo;s when it picks the times and spots for that week&rsquo;s vote.</p>
    </form>
  );
}

/** The end of the carousel: bring your own place and date. */
export function AddPlanTile({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full flex-col items-center justify-center gap-2 rounded-[24px] border border-dashed border-fm-line p-4 text-fm-ink hover:border-fm-ink-2">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-fm-card" aria-hidden><Plus size={18} strokeWidth={2.4} /></span>
      <span className="text-[15px] font-semibold">Add a plan</span>
    </button>
  );
}

/** The book: places and happenings in one row, newest first; the + by the title adds one. */
export function BookStrip({ book, happenings, total, auth, inApp, dragSource }: {
  book: BookSpot[]; happenings: BookSpot[]; total: number; auth: CrewAuth; inApp: boolean;
  /** The organizer: hold a place, then drag it onto an open week in Up next (usePlaceDrag). Left out: no dragging. */
  dragSource?: (s: BookSpot) => Record<string, unknown> | null;
}) {
  const when = (b: BookSpot) => toDate(b.addedAt ?? null)?.getTime() ?? 0;
  // You've been (older places, before Leaf kept track per person: the crew's mark).
  const been = (b: BookSpot) => b.beenByMe ?? Boolean(b.triedAt);
  const all = [...book, ...happenings.filter((h) => !book.some((b) => b.spotId === h.spotId))]
    .map((b, i) => ({ b, i }))
    // Places the crew hasn't been yet first (triedAt: half the crew has been), then ones you haven't, then the newest.
    .sort((x, y) => (Number(Boolean(x.b.triedAt)) - Number(Boolean(y.b.triedAt))) || (Number(been(x.b)) - Number(been(y.b))) || (when(y.b) - when(x.b)) || (x.i - y.i))
    .map((x) => x.b)
    .slice(0, 10);
  const isHappening = (b: BookSpot) => Boolean(b.kind && b.kind !== "place") || happenings.some((h) => h.spotId === b.spotId);
  return (
    <section className="flex flex-col gap-3 lg:gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <SectionTitle>The book</SectionTitle>
          <Link
            href={`${crewHref(auth, "book")}?add=1`}
            aria-label="Add to the book"
            title="Add a place"
            className="flex h-8 w-8 items-center justify-center rounded-full border-[1.5px] border-dashed border-fm-accent text-fm-accent hover:bg-fm-card"
          >
            <Plus size={15} strokeWidth={2.6} aria-hidden />
          </Link>
        </div>
        <Link href={crewHref(auth, "book")} className="flex min-h-11 items-center text-sm font-semibold text-fm-accent">
          See all{total > 0 ? ` ${total}` : ""}
        </Link>
      </div>
      <ul className="no-scrollbar -mx-5 m-0 flex list-none snap-x gap-2.5 overflow-x-auto px-5 scroll-pl-5 lg:mx-0 lg:px-0 lg:scroll-pl-0">
        {all.map((s) => (
          <li key={s.spotId} className="w-[132px] shrink-0 snap-start lg:w-[148px]">
            <a href={spotHref(s, inApp)} target={inApp ? undefined : "_blank"} rel="noreferrer" className="flex flex-col gap-2" {...(dragSource?.(s) || {})}>
              <div data-drag-photo className="relative h-[100px] overflow-hidden rounded-[18px] border border-fm-line bg-fm-card transition-opacity lg:h-[112px]">
                <PlacePhoto
                  src={s.photo || s.plan?.imageUrl}
                  locationId={s.locationId}
                  fallback={<span aria-hidden className="absolute bottom-2 left-3 font-fm-serif text-[40px] leading-[0.8] text-fm-line">{(s.plan?.title || s.name).charAt(0)}</span>}
                />
                {(been(s) || s.triedAt) && !isHappening(s) && (
                  <span className="absolute left-2 top-2 flex items-center gap-1 rounded-md bg-fm-canvas/85 px-1.5 py-0.5 font-fm-mono text-[9px] font-bold uppercase tracking-[0.06em] text-fm-ink-2"><Check size={10} strokeWidth={3} aria-hidden /> {been(s) ? "Been" : "Crew's been"}</span>
                )}
                {isHappening(s) && (
                  <span className="absolute left-2 top-2 rounded-md bg-[#FEF3C7] px-1.5 py-0.5 font-fm-mono text-[9px] font-bold uppercase tracking-[0.06em] text-[#92400E]">Happening</span>
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-semibold">{s.plan?.title || s.name}</div>
                {(() => {
                  // Where it is: the neighborhood; a whole borough or town says too little, so then
                  // the street ("1066 Bergen St, Brooklyn, NY" → 1066 Bergen St), else the town.
                  const parts = s.address?.split(",").map((x) => x.trim()).filter(Boolean) || [];
                  const street = parts.find((x) => /^\d/.test(x) && !/^\d{5}(-\d{4})?$/.test(x)) || null;
                  const town = parts.filter((x) => !/^\d/.test(x) && !/^[A-Z]{2}( \d{5})?$/.test(x) && !/^(USA|United States)$/i.test(x))[0] || null;
                  const hood = s.neighborhood?.trim() || null;
                  const broad = Boolean(hood) && (/^(manhattan|brooklyn|queens|(the )?bronx|staten island|new york( city)?|nyc)$/i.test(hood!) || parts.some((x) => x.toLowerCase() === hood!.toLowerCase()));
                  const area = (hood && !broad ? hood : null) || street || hood || town;
                  // A shared plan: its place (unless that's just a street address), then where.
                  const venue = s.plan?.title && !/^\d/.test(s.name) ? s.name : null;
                  return (
                    <>
                      {venue && <div className="truncate text-[12px] text-fm-ink-2">{venue}</div>}
                      <div className="truncate text-[12px] text-fm-muted">{area || (venue ? "" : s.category || "")}</div>
                    </>
                  );
                })()}
              </div>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Crew Pulse, small: the score and a bar. Tap for the full card. */
export function PulseMini({ pulse, onOpen }: { pulse: CrewPulse; onOpen: () => void }) {
  const pct = pulse.score != null ? Math.max(4, Math.min(100, pulse.score)) : 8;
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-4 rounded-[20px] border border-fm-line bg-fm-surface px-4 py-3.5 text-left hover:border-fm-ink-2">
      <span className="font-fm-serif text-[34px] leading-none">{pulse.score ?? "–"}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Eyebrow>Crew Pulse</Eyebrow>
        <span className="h-1.5 overflow-hidden rounded-full bg-fm-line-dim"><span className="block h-full rounded-full bg-fm-accent" style={{ width: `${pct}%` }} /></span>
        <span className="truncate text-[13px] text-fm-muted">{pulse.bandLabel} · {pulse.stats.nights} {pulse.stats.nights === 1 ? "night" : "nights"} in {pulse.windowDays} days</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-fm-muted" aria-hidden />
    </button>
  );
}

/** Past nights as text: date, place, who went, photos. */
export function PastNightsList({ past, nights, ev, limit, onSeeAll, openId, onOpenRow }: {
  past: CrewPage["past"]; nights: CrewNight[] | null; ev: boolean; limit?: number; onSeeAll?: () => void;
  /** The one night whose row opens its sheet (last time). */
  openId?: string | null; onOpenRow?: () => void;
}) {
  if (!past.length) return null;
  const photos = (id: string) => nights?.find((n) => n.cycleId === id)?.photos.length ?? 0;
  const shown = limit ? past.slice(0, limit) : past;
  return (
    <section className="flex flex-col gap-1">
      {onSeeAll !== undefined && (
        <div className="flex items-center justify-between">
          <SectionTitle>{ev ? "Past nights" : "Past get-togethers"}</SectionTitle>
          {limit && past.length > limit && (
            <button type="button" onClick={onSeeAll} className="flex min-h-11 items-center text-sm font-semibold text-fm-accent">See all</button>
          )}
        </div>
      )}
      <ul className="m-0 list-none divide-y divide-fm-line-dim p-0">
        {shown.map((p) => {
          const n = photos(p.cycleId);
          return (
            <li key={p.cycleId}>
              {(() => {
                const row = (
                  <>
                    <Mono className="w-[88px] shrink-0 text-[11px] uppercase text-fm-muted">{shortDate(p.startsAt)}</Mono>
                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{p.venue?.name || (ev ? "A night out" : "A get-together")}</span>
                    <span className="shrink-0 text-[13px] text-fm-muted">{p.headcount} went{nights ? ` · ${n ? `${n} ${n === 1 ? "photo" : "photos"}` : "no photos"}` : ""}</span>
                  </>
                );
                return onOpenRow && openId === p.cycleId ? (
                  <button type="button" onClick={onOpenRow} className="flex w-full items-center gap-3 py-3 text-left">
                    {row}
                    <ChevronRight size={16} aria-hidden className="shrink-0 text-fm-muted" />
                  </button>
                ) : <div className="flex items-center gap-3 py-3">{row}</div>;
              })()}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The latest 6 photos across nights. See all opens every night's photos. */
export function LatestPhotos({ nights, onSeeAll }: { nights: CrewNight[] | null; onSeeAll: () => void }) {
  const all = (nights || []).flatMap((n) => n.photos.filter((p) => p.url));
  if (!all.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <SectionTitle>Photos</SectionTitle>
        <button type="button" onClick={onSeeAll} className="flex min-h-11 items-center text-sm font-semibold text-fm-accent">See all</button>
      </div>
      <PhotoStrip photos={all.slice(0, 6)} grid />
    </section>
  );
}

/** Last on the page: another group you never see enough. */
export function StartCrewRow() {
  return (
    <a href="/friends#start" className="flex items-center gap-3 rounded-[20px] border border-dashed border-fm-line px-4 py-3.5 text-fm-ink no-underline hover:border-fm-ink-2">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-fm-card text-fm-accent" aria-hidden><Plus size={18} strokeWidth={2.4} /></span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] font-semibold">Start your own crew</span>
        <span className="text-[13px] text-fm-muted">Another group you want to see more?</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-fm-muted" aria-hidden />
    </a>
  );
}

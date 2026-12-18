"use client";

/**
 * Up next: the crew's next few nights on its rhythm (the server's lineup,
 * crew-lineup.js). A night that already has its own card on the page (a set
 * or booked one, a vote) isn't listed again. Each week shows the night in the works there, or what Leaf
 * will do: plan it (around when), at a place the organizer picked ahead, or
 * skip it. The organizer edits a week before its round starts; anyone in the
 * crew can add their own plan for a week. "Choose from the book" opens a
 * sheet listing what in the book fits that week, one row each with what's
 * known at a glance (photo, where, its days, the post or video) and Use.
 */

import { useState } from "react";
import { Check, Play, Search, X } from "lucide-react";
import { Button, Card, Eyebrow, Mono, useInApp } from "@/components/crew/CrewShell";
import PlacePhoto from "@/components/crew/PlacePhoto";
import { run, spotHref, type BookSpot, type CrewAuth, type LineupSlot } from "@/lib/crew";

const STATE_WORDS: Record<string, string> = {
  picking: "Leaf is picking the place",
  polling: "Voting on the date",
  locked: "Set",
  booked: "Booked",
};

/** A happening's days, 'YYYY-MM-DD', or null for a plain place. */
function daysOf(b: BookSpot): { start: string; end: string } | null {
  const ymd = (v: BookSpot["eventDate"]) => (v ? new Date(typeof v === "string" ? v : v.iso).toLocaleDateString("en-CA") : null);
  const start = b.eventStart || b.eventEnd || ymd(b.eventDate ?? null);
  if (!start) return null;
  const end = b.eventEnd && b.eventEnd >= start ? b.eventEnd : start;
  return { start, end };
}

/** Does a happening reach this week (half a rhythm either side)? Same rule as the server's. */
export function fitsWeek(b: BookSpot, date: string, rhythmDays: number) {
  const w = daysOf(b);
  if (!w) return true;
  const half = Math.floor(rhythmDays / 2);
  const shift = (d: number) => { const t = new Date(`${date}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
  return w.start <= shift(half) && w.end >= shift(-half);
}

export function dayOf(ymd: string) {
  const d = new Date(`${ymd}T12:00:00`);
  return {
    month: d.toLocaleDateString("en-US", { month: "short" }).toUpperCase(),
    day: d.getDate(),
    short: d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
  };
}

export default function CrewLineup({ slots: allSlots, hideCycleIds = [], auth, calendarId, isOwner, book, names, fixedPlace, rhythmDays, onAddPlan, onChanged }: {
  slots: LineupSlot[];
  /** Rounds already shown as their own cards on the page: not listed again. */
  hideCycleIds?: string[];
  auth: CrewAuth;
  calendarId: string;
  isOwner: boolean;
  book: BookSpot[];
  names: Record<string, string>;
  /** The crew always meets at one place: no place to pick ahead. */
  fixedPlace: boolean;
  rhythmDays: number;
  onAddPlan: (date: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [error, setError] = useState("");
  const slots = allSlots.filter((s) => !(s.cycle && hideCycleIds.includes(s.cycle.cycleId)));
  // Places and happenings from the book (a happening only on the week its days reach).
  const usable = book.filter((b) => b.locationId && !b.needsPlace && !b.eventPassed);
  const choicesFor = (date: string) => usable.filter((b) => fitsWeek(b, date, rhythmDays));

  const edit = async (date: string, action: "skip" | "unskip" | "place" | "clearPlace", pick?: BookSpot) => {
    setBusy(`${date}:${action}`);
    setError("");
    try {
      await run("editCrewLineup", auth, { calendarId, date, action, ...(pick ? { spotId: pick.spotId, locationId: pick.locationId } : {}) });
      setPicking(null);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that.");
    } finally {
      setBusy(null);
    }
  };

  if (!slots.length) return null;
  return (
    <Card className="flex flex-col gap-1">
      <Eyebrow>Up next</Eyebrow>
      <ul className="m-0 mt-2 flex list-none flex-col p-0">
        {slots.map((s, i) => {
          const d = dayOf(s.date);
          const c = s.cycle;
          const who = c?.mine ? `${(names[c.startedById || ""] || "A member").split(" ")[0]}’s plan` : null;
          const title = c
            ? c.title || c.venueName || "Being planned"
            : s.skipped ? "Skipped" : s.place ? (s.place.title ? `${s.place.title} · ${s.place.name}` : s.place.name) : "Leaf plans this one";
          const sub = c
            ? [who, STATE_WORDS[c.state] || null].filter(Boolean).join(" · ")
            : s.skipped ? "No night this week"
            : s.place?.title ? `Leaf polls the date around its days (planning starts ${dayOf(s.roundStartsOn).short})`
            : s.place ? `Leaf picks the date around then (planning starts ${dayOf(s.roundStartsOn).short})`
            : `Planning starts around ${dayOf(s.roundStartsOn).short}`;
          const open = !c;
          return (
            <li key={s.date} className={`flex flex-col gap-2.5 py-3.5 ${i ? "border-t border-fm-line-dim" : ""}`}>
              <div className="flex items-center gap-3.5">
                <div className={`flex h-12 w-11 shrink-0 flex-col items-center justify-center rounded-xl border ${s.skipped ? "border-dashed border-fm-line text-fm-muted" : "border-fm-line bg-fm-card"}`}>
                  <Mono className="text-[9px] text-fm-muted">{d.month}</Mono>
                  <span className="font-fm-serif text-[20px] leading-none">{d.day}</span>
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                  {c ? (
                    <a href={`#plan-${c.cycleId}`} className={`truncate text-[15px] font-semibold text-fm-ink hover:underline underline-offset-4`}>{title}</a>
                  ) : (
                    <span className={`truncate text-[15px] font-semibold ${s.skipped ? "text-fm-muted line-through decoration-fm-line" : "text-fm-ink"}`}>{title}</span>
                  )}
                  <span className="text-[13px] text-fm-muted">{c ? sub : `${open && !s.skipped ? "Around " : ""}${d.short} · ${sub}`}</span>
                </div>
              </div>
              {open && (
                <div className="flex flex-wrap gap-2 pl-[58px]">
                  {isOwner && s.skipped && (
                    <Button small kind="ghost" disabled={busy !== null} onClick={() => void edit(s.date, "unskip")}>{busy === `${s.date}:unskip` ? "Saving…" : "Undo skip"}</Button>
                  )}
                  {!s.skipped && (
                    <Button small kind="ghost" disabled={busy !== null} onClick={() => onAddPlan(s.date)}>Add a plan</Button>
                  )}
                  {isOwner && !s.skipped && !fixedPlace && (
                    <Button small kind="ghost" disabled={busy !== null} pressed={picking === s.date} onClick={() => setPicking(picking === s.date ? null : s.date)}>
                      {s.place ? "Change the place" : "Choose from the book"}
                    </Button>
                  )}
                  {isOwner && s.place && (
                    <Button small kind="ghost" disabled={busy !== null} onClick={() => void edit(s.date, "clearPlace")}>{busy === `${s.date}:clearPlace` ? "Saving…" : "Let Leaf pick"}</Button>
                  )}
                  {isOwner && !s.skipped && (
                    <Button small kind="ghost" disabled={busy !== null} onClick={() => void edit(s.date, "skip")}>{busy === `${s.date}:skip` ? "Skipping…" : "Skip this week"}</Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}
      {picking && (() => {
        const slot = slots.find((x) => x.date === picking);
        if (!slot) return null;
        return (
          <BookPickSheet
            choices={choicesFor(picking)}
            when={dayOf(picking).short}
            isChosen={(b) => (slot.place?.spotId ? slot.place.spotId === b.spotId : slot.place?.locationId === b.locationId)}
            busy={busy === `${picking}:place`}
            onUse={(b) => void edit(picking, "place", b)}
            onClose={() => setPicking(null)}
          />
        );
      })()}
    </Card>
  );
}

const isHappening = (b: BookSpot) => Boolean(daysOf(b) || b.planRepeats || (b.kind && b.kind !== "place"));

/** A place from Google's search (searchCrewPlaces), not in the book yet. */
export type FoundPlace = { placeId: string; name: string; address: string | null; shortAddress: string | null; category: string | null; rating: number | null; lat: number | null; lng: number | null };

/**
 * The book's places and happenings that fit a week, one quick-view row each,
 * and Use. With `search`, a box on top: typing narrows the book, and Search
 * looks up any place nearby on Google (Use adds it to the book first).
 */
export function BookPickSheet({ choices, when, isChosen, busy, onUse, onClose, search }: {
  choices: BookSpot[];
  when: string;
  isChosen: (b: BookSpot) => boolean;
  busy: boolean;
  onUse: (b: BookSpot) => void;
  onClose: () => void;
  search?: { find: (q: string) => Promise<{ results: FoundPlace[]; limited?: boolean }>; onUse: (p: FoundPlace) => void };
}) {
  const inApp = useInApp();
  const [filter, setFilter] = useState<string>("All");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<FoundPlace[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [findNote, setFindNote] = useState("");
  const find = async () => {
    if (!search || q.trim().length < 2 || finding) return;
    setFinding(true);
    setFindNote("");
    try {
      const r = await search.find(q.trim());
      const inBook = new Set(choices.map((b) => b.name.toLowerCase()));
      setFound(r.results.filter((p) => !inBook.has(p.name.toLowerCase())));
      if (r.limited) setFindNote("This crew has used today's searches. More tomorrow.");
    } catch (e) {
      setFound([]);
      setFindNote(e instanceof Error ? e.message : "Search isn't working right now.");
    } finally { setFinding(false); }
  };
  const happenings = choices.filter(isHappening).length;
  const places = choices.length - happenings;
  // The book's own tags, most used first: a few filters past All and Happenings.
  const tagCounts = new Map<string, number>();
  for (const b of choices) for (const t of b.tags || []) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
  const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t);
  const filters = ["All", ...(happenings ? ["Happenings"] : []), ...tags];
  const typed = q.trim().toLowerCase();
  const shown = choices
    .filter((b) => filter === "All" || (filter === "Happenings" ? isHappening(b) : (b.tags || []).includes(filter)))
    .filter((b) => !typed || [b.name, b.eventTitle, b.plan?.title, b.neighborhood, b.category].some((t) => (t || "").toLowerCase().includes(typed)));
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={search ? "Choose the place" : "From the book"}
        className="flex max-h-[80vh] w-full max-w-md flex-col rounded-t-3xl border border-fm-line bg-fm-surface sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col gap-3 px-5 pb-2 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-lg font-semibold">{search ? "Choose the place" : "From the book"}</div>
              <div className="text-[13px] text-fm-muted">
                For {when}{choices.length ? ` · ${[places && count(places, "place", "places"), happenings && count(happenings, "happening", "happenings")].filter(Boolean).join(", ")}` : ""}
              </div>
            </div>
            <button type="button" aria-label="Close" className="-mr-1.5 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fm-card text-fm-ink hover:bg-fm-line" onClick={onClose}><X size={20} strokeWidth={2.2} aria-hidden /></button>
          </div>
          {search && (
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void find(); }}>
              <label className="flex min-h-11 flex-1 items-center gap-2 rounded-full border border-fm-line bg-fm-canvas px-4 focus-within:border-fm-accent">
                <Search size={16} className="shrink-0 text-fm-muted" aria-hidden />
                <span className="sr-only">Search the book or any place</span>
                <input
                  value={q}
                  onChange={(e) => { setQ(e.target.value); setFound(null); setFindNote(""); }}
                  placeholder="Search the book or any place"
                  enterKeyHint="search"
                  className="min-w-0 flex-1 bg-transparent text-[16px] text-fm-ink placeholder:text-fm-muted focus:outline-none"
                />
              </label>
              {q.trim().length >= 2 && (
                <button type="submit" disabled={finding} className="min-h-11 shrink-0 rounded-full border border-fm-line px-4 text-[13px] font-bold text-fm-ink hover:border-fm-ink-2 disabled:opacity-50">
                  {finding ? "Looking…" : "Search"}
                </button>
              )}
            </form>
          )}
          {filters.length > 1 && (
            <div className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-1">
              {filters.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={`shrink-0 rounded-full border px-3 py-1 text-[13px] ${filter === f ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink-2 hover:border-fm-ink-2"}`}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
        </div>
        <ul className="m-0 flex list-none flex-col overflow-y-auto px-5 pb-6">
          {shown.map((b) => {
            const w = daysOf(b);
            const days = w ? `${dayOf(w.start).short}${w.end !== w.start ? ` – ${dayOf(w.end).short}` : ""}` : b.planRepeats || null;
            const who = b.addedBy ? `${b.addedByMe ? "you" : b.addedBy.split(" ")[0]} added` : null;
            const sub = [b.neighborhood, b.category, b.upvotes > 1 ? `${b.upvotes} want to go` : who].filter(Boolean).join(" · ");
            const href = b.locationId ? spotHref(b, inApp) : b.plan?.sourceUrl || null;
            const chosen = isChosen(b);
            return (
              <li key={b.spotId} className="flex items-center gap-3 border-t border-fm-line-dim py-2.5">
                <a href={href || undefined} target={inApp ? undefined : "_blank"} rel="noreferrer" className="relative h-[52px] w-[52px] shrink-0">
                  <span className="absolute inset-0 overflow-hidden rounded-[14px] border border-fm-line bg-fm-card">
                    <PlacePhoto
                      src={b.photo || b.plan?.imageUrl}
                      locationId={b.locationId}
                      fallback={<span aria-hidden className="absolute inset-0 flex items-center justify-center font-fm-serif text-[24px] text-fm-knob">{b.name.charAt(0)}</span>}
                    />
                  </span>
                  {b.plan?.videoUrl && (
                    <span aria-hidden className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-fm-surface bg-fm-ink">
                      <Play size={8} className="fill-fm-canvas text-fm-canvas" />
                    </span>
                  )}
                </a>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <a href={href || undefined} target={inApp ? undefined : "_blank"} rel="noreferrer" className="truncate text-[15px] font-semibold text-fm-ink hover:underline underline-offset-4">
                    {b.eventTitle ? `${b.eventTitle} · ${b.name}` : b.plan?.title && b.kind !== "place" ? `${b.plan.title} · ${b.name}` : b.name}
                  </a>
                  {sub && <span className="truncate text-xs text-fm-muted">{sub}</span>}
                  {days && <span className="mt-0.5 w-fit rounded-full border border-fm-line px-2 py-px text-[11px] text-fm-ink-2">{days}</span>}
                  {(b.plan?.videoUrl || b.plan?.sourceUrl) && (
                    <span className="flex gap-3 pt-0.5 text-xs font-semibold">
                      {b.plan.videoUrl && <a href={b.plan.videoUrl} target="_blank" rel="noreferrer" className="text-fm-ink underline underline-offset-2">Watch the video</a>}
                      {b.plan.sourceUrl && <a href={b.plan.sourceUrl} target="_blank" rel="noreferrer" className="text-fm-ink-2 underline underline-offset-2">See the post</a>}
                    </span>
                  )}
                </div>
                {chosen ? (
                  <span className="flex shrink-0 items-center gap-1 rounded-full bg-fm-ink px-3 py-1.5 text-[13px] font-bold text-fm-canvas"><Check size={12} strokeWidth={3} aria-hidden />Set</span>
                ) : (
                  <button type="button" disabled={busy} onClick={() => onUse(b)} className="shrink-0 rounded-full border border-fm-line px-3.5 py-1.5 text-[13px] font-bold text-fm-ink hover:border-fm-ink-2 disabled:opacity-50">
                    Use
                  </button>
                )}
              </li>
            );
          })}
          {!shown.length && !found && (
            <li className="py-3 text-sm text-fm-muted">
              {typed && search ? "Nothing in the book by that name. Tap Search to look for any place nearby."
                : search ? "Nothing in the book for this week yet. Search for any place above."
                : "Nothing in the book for this week yet. Add a place or a happening, then pick it here."}
            </li>
          )}
          {search && found && (
            <>
              <li className="pb-1 pt-4"><Mono className="text-[11px] text-fm-muted">Any place nearby</Mono></li>
              {found.map((p) => (
                <li key={p.placeId} className="flex items-center gap-3 border-t border-fm-line-dim py-2.5">
                  <span aria-hidden className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[14px] border border-fm-line bg-fm-card font-fm-serif text-[24px] text-fm-knob">{p.name.charAt(0)}</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[15px] font-semibold text-fm-ink">{p.name}</span>
                    <span className="truncate text-xs text-fm-muted">{[p.shortAddress || p.address, p.category, p.rating ? `${p.rating.toFixed(1)}★` : null].filter(Boolean).join(" · ")}</span>
                    <span className="text-[11px] text-fm-muted">Adds it to the book</span>
                  </div>
                  <button type="button" disabled={busy} onClick={() => search.onUse(p)} className="shrink-0 rounded-full border border-fm-line px-3.5 py-1.5 text-[13px] font-bold text-fm-ink hover:border-fm-ink-2 disabled:opacity-50">
                    Use
                  </button>
                </li>
              ))}
              {!found.length && <li className="py-3 text-sm text-fm-muted">{findNote || "Nothing nearby matched. Try other words."}</li>}
              {found.length > 0 && findNote && <li className="py-2 text-xs text-fm-muted">{findNote}</li>}
            </>
          )}
        </ul>
      </div>
    </div>
  );
}

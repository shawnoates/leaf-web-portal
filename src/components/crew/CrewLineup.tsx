"use client";

/**
 * Up next: the crew's next few nights on its rhythm (the server's lineup,
 * crew-lineup.js). A night that already has its own card on the page (a set
 * or booked one, a vote) isn't listed again. Each week shows the night in the works there, or what Leaf
 * will do: plan it (around when), at a place the organizer picked ahead, or
 * skip it. The organizer edits a week before its round starts; anyone in the
 * crew can add their own plan for a week. "Choose from the book" lists the
 * book's places; tapping one opens a sheet with what's known about it (photo,
 * where, the post or video it came from) and Use it.
 */

import { useState } from "react";
import { X } from "lucide-react";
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
function fitsWeek(b: BookSpot, date: string, rhythmDays: number) {
  const w = daysOf(b);
  if (!w) return true;
  const half = Math.floor(rhythmDays / 2);
  const shift = (d: number) => { const t = new Date(`${date}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
  return w.start <= shift(half) && w.end >= shift(-half);
}

function dayOf(ymd: string) {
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
  const [viewing, setViewing] = useState<{ date: string; spot: BookSpot } | null>(null);
  const slots = allSlots.filter((s) => !(s.cycle && hideCycleIds.includes(s.cycle.cycleId)));
  // Places and happenings from the book (a happening only on the week its days reach).
  const usable = book.filter((b) => b.locationId && !b.needsPlace && !b.eventPassed);
  const choicesFor = (date: string) => usable.filter((b) => fitsWeek(b, date, rhythmDays)).slice(0, 10);

  const edit = async (date: string, action: "skip" | "unskip" | "place" | "clearPlace", pick?: BookSpot) => {
    setBusy(`${date}:${action}`);
    setError("");
    try {
      await run("editCrewLineup", auth, { calendarId, date, action, ...(pick ? { spotId: pick.spotId, locationId: pick.locationId } : {}) });
      setPicking(null);
      setViewing(null);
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
              {picking === s.date && (() => {
                const choices = choicesFor(s.date);
                return (
                <div className="flex flex-col gap-2 pl-[58px]">
                  {choices.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {choices.map((b) => {
                        const on = s.place?.spotId ? s.place.spotId === b.spotId : s.place?.locationId === b.locationId;
                        const w = daysOf(b);
                        return (
                        <button
                          key={b.spotId}
                          type="button"
                          disabled={busy !== null}
                          aria-pressed={on}
                          onClick={() => setViewing({ date: s.date, spot: b })}
                          className={`max-w-full truncate rounded-full border px-3 py-1.5 text-sm disabled:opacity-50 ${on ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink-2 hover:border-fm-ink-2"}`}
                        >
                          {w ? `${b.eventTitle || b.name} · ${dayOf(w.start).short}${w.end !== w.start ? `–${dayOf(w.end).short}` : ""}` : b.name}
                        </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="m-0 text-sm text-fm-muted">Nothing in the book for this week yet. Add a place or a happening, then pick it here.</p>
                  )}
                </div>
                );
              })()}
            </li>
          );
        })}
      </ul>
      {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}
      {viewing && (() => {
        const slot = slots.find((x) => x.date === viewing.date);
        const b = viewing.spot;
        const on = slot?.place?.spotId ? slot.place.spotId === b.spotId : slot?.place?.locationId === b.locationId;
        return (
          <BookSpotSheet
            spot={b}
            when={dayOf(viewing.date).short}
            chosen={Boolean(on)}
            busy={busy === `${viewing.date}:place`}
            onUse={() => void edit(viewing.date, "place", b)}
            onClose={() => setViewing(null)}
          />
        );
      })()}
    </Card>
  );
}

/** One place or happening from the book: what's known about it, and Use it for the week. */
function BookSpotSheet({ spot: s, when, chosen, busy, onUse, onClose }: {
  spot: BookSpot;
  when: string;
  chosen: boolean;
  busy: boolean;
  onUse: () => void;
  onClose: () => void;
}) {
  const inApp = useInApp();
  const w = daysOf(s);
  const days = w ? `${dayOf(w.start).short}${w.end !== w.start ? `–${dayOf(w.end).short}` : ""}` : null;
  const href = s.locationId ? spotHref(s, inApp) : null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={s.name}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-fm-line bg-fm-surface pb-5 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative h-[200px] w-full overflow-hidden rounded-t-3xl bg-fm-card">
          <PlacePhoto
            src={s.photo || s.plan?.imageUrl}
            locationId={s.locationId}
            fallback={<span aria-hidden className="absolute bottom-3 left-4 font-fm-serif text-[72px] leading-[0.8] text-fm-line">{s.name.charAt(0)}</span>}
          />
          <button type="button" aria-label="Close" onClick={onClose} className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-fm-canvas/90 text-fm-ink hover:bg-fm-canvas">
            <X size={20} strokeWidth={2.2} aria-hidden />
          </button>
        </div>
        <div className="flex flex-col gap-3 px-5 pt-4">
          <div className="flex flex-col gap-1">
            {s.eventTitle && <span className="text-[13px] font-semibold text-fm-ink-2">{s.eventTitle}</span>}
            <span className="text-xl font-semibold text-fm-ink">{s.name}</span>
            {[s.neighborhood, s.category].some(Boolean) && <span className="text-[13px] text-fm-muted">{[s.neighborhood, s.category].filter(Boolean).join(" · ")}</span>}
            {s.address && (href
              ? <a href={href} target={inApp ? undefined : "_blank"} rel="noreferrer" className="text-[13px] text-fm-ink-2 underline underline-offset-2">{s.address}</a>
              : <span className="text-[13px] text-fm-ink-2">{s.address}</span>)}
          </div>
          {(days || s.planRepeats) && (
            <span className="w-fit rounded-full border border-fm-line px-2.5 py-1 text-xs text-fm-ink-2">{days || s.planRepeats}</span>
          )}
          {s.plan && (s.plan.title || s.plan.description || s.plan.videoUrl || s.plan.sourceUrl) && (
            <div className="flex flex-col gap-1.5 rounded-2xl border border-fm-line-dim bg-fm-canvas px-3.5 py-3">
              {s.plan.title && <span className="text-sm font-semibold text-fm-ink">{s.plan.title}</span>}
              {s.plan.description && <span className="whitespace-pre-line text-[13px] leading-snug text-fm-muted">{s.plan.description}</span>}
              {(s.plan.videoUrl || s.plan.sourceUrl) && (
                <span className="flex gap-4 pt-0.5 text-[13px] font-semibold">
                  {s.plan.videoUrl && <a href={s.plan.videoUrl} target="_blank" rel="noreferrer" className="text-fm-ink underline underline-offset-2">Watch the video</a>}
                  {s.plan.sourceUrl && <a href={s.plan.sourceUrl} target="_blank" rel="noreferrer" className="text-fm-ink-2 underline underline-offset-2">See the post</a>}
                </span>
              )}
            </div>
          )}
          {(s.addedBy || s.upvotes > 0) && (
            <span className="text-xs text-fm-muted">
              {[s.addedBy && `Added by ${s.addedByMe ? "you" : s.addedBy}`, s.upvotes > 0 && `${s.upvotes} want${s.upvotes === 1 ? "s" : ""} to go`].filter(Boolean).join(" · ")}
            </span>
          )}
          <div className="flex flex-col gap-2 pt-1">
            <Button block disabled={busy || chosen} onClick={onUse}>{chosen ? `Set for ${when}` : busy ? "Saving…" : `Use for ${when}`}</Button>
            {href && (
              <a href={href} target={inApp ? undefined : "_blank"} rel="noreferrer" className="flex h-12 items-center justify-center rounded-full border border-fm-line text-[15px] font-semibold text-fm-ink hover:border-fm-ink-2">
                {inApp ? "Open in Leaf" : "Open in Maps"}
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

/**
 * Coming up: the crew's next few nights on its rhythm (the server's lineup,
 * crew-lineup.js). Each week shows the night in the works there, or what Leaf
 * will do: plan it (around when), at a place the organizer picked ahead, or
 * skip it. The organizer edits a week before its round starts; anyone in the
 * crew can add their own plan for a week.
 */

import { useState } from "react";
import { Button, Card, Eyebrow, Mono } from "@/components/crew/CrewShell";
import { run, type BookSpot, type CrewAuth, type LineupSlot } from "@/lib/crew";

const STATE_WORDS: Record<string, string> = {
  picking: "Leaf is picking the place",
  polling: "Voting on the date",
  locked: "Set",
  booked: "Booked",
};

function dayOf(ymd: string) {
  const d = new Date(`${ymd}T12:00:00`);
  return {
    month: d.toLocaleDateString("en-US", { month: "short" }).toUpperCase(),
    day: d.getDate(),
    short: d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
  };
}

export default function CrewLineup({ slots, auth, calendarId, isOwner, book, names, fixedPlace, onAddPlan, onChanged }: {
  slots: LineupSlot[];
  auth: CrewAuth;
  calendarId: string;
  isOwner: boolean;
  book: BookSpot[];
  names: Record<string, string>;
  /** The crew always meets at one place: no place to pick ahead. */
  fixedPlace: boolean;
  onAddPlan: (date: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [error, setError] = useState("");
  const places = book.filter((b) => b.locationId && !b.needsPlace && !b.eventPassed).slice(0, 8);

  const edit = async (date: string, action: "skip" | "unskip" | "place" | "clearPlace", locationId?: string) => {
    setBusy(`${date}:${action}`);
    setError("");
    try {
      await run("editCrewLineup", auth, { calendarId, date, action, ...(locationId ? { locationId } : {}) });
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
      <Eyebrow>Coming up</Eyebrow>
      <ul className="m-0 mt-2 flex list-none flex-col p-0">
        {slots.map((s, i) => {
          const d = dayOf(s.date);
          const c = s.cycle;
          const who = c?.mine ? `${(names[c.startedById || ""] || "A member").split(" ")[0]}’s plan` : null;
          const title = c
            ? c.title || c.venueName || "Being planned"
            : s.skipped ? "Skipped" : s.place ? s.place.name : "Leaf plans this one";
          const sub = c
            ? [who, STATE_WORDS[c.state] || null].filter(Boolean).join(" · ")
            : s.skipped ? "No night this week"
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
                      {s.place ? "Change the place" : "Pick the place"}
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
              {picking === s.date && (
                <div className="flex flex-col gap-2 pl-[58px]">
                  {places.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {places.map((b) => (
                        <button
                          key={b.spotId}
                          type="button"
                          disabled={busy !== null}
                          aria-pressed={s.place?.locationId === b.locationId}
                          onClick={() => void edit(s.date, "place", b.locationId!)}
                          className={`max-w-full truncate rounded-full border px-3 py-1.5 text-sm disabled:opacity-50 ${s.place?.locationId === b.locationId ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink-2 hover:border-fm-ink-2"}`}
                        >
                          {b.name}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="m-0 text-sm text-fm-muted">Add places to the book first, then pick one here.</p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}
    </Card>
  );
}

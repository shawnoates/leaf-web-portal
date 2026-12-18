"use client";

/**
 * A week ahead, in one sheet (tap its card in Up next, or Update preferences):
 * the plan on top (the organizer picks the place: from the book, or any
 * place on Google, which joins the book), then your week (what you told Leaf
 * about it, and the Tell Leaf box). The organizer can skip the week at the
 * bottom (the card has Skip too).
 */

import { useState } from "react";
import { Check } from "lucide-react";
import { Mono } from "@/components/crew/CrewShell";
import { Sheet02, WeekPrefsForm } from "@/components/crew/Crew02";
import { BookPickSheet, dayOf, fitsWeek, type FoundPlace } from "@/components/crew/CrewLineup";
import { run, type BookSpot, type CrewAuth, type LineupSlot } from "@/lib/crew";

export default function WeekSheet({ slot, monday, auth, calendarId, isOwner, fixedPlace, book, rhythmDays, mine, canTell, onClose, onChanged }: {
  slot: LineupSlot;
  /** The week's Monday, 'YYYY-MM-DD' (what Update preferences is saved under). */
  monday: string;
  auth: CrewAuth;
  calendarId: string;
  isOwner: boolean;
  /** The crew always meets at one place: no place to pick. */
  fixedPlace: boolean;
  book: BookSpot[];
  rhythmDays: number;
  /** What you said about this week. */
  mine: { text: string; summary: string } | null;
  /** In the crew, not a party, the week not skipped. */
  canTell: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [confirmSkip, setConfirmSkip] = useState(false);

  const md = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const starts = dayOf(slot.roundStartsOn).short;
  const place = slot.place ? (slot.place.title ? `${slot.place.title} · ${slot.place.name}` : slot.place.name) : null;
  const canPick = isOwner && !fixedPlace && !slot.skipped;

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    try {
      await fn();
      await onChanged();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that.");
      return false;
    } finally {
      setBusy(null);
    }
  };
  const edit = (action: "skip" | "unskip" | "place" | "clearPlace", pick?: { spotId?: string | null; locationId?: string | null }) =>
    act(action, () => run("editCrewLineup", auth, { calendarId, date: slot.date, action, ...(pick || {}) }));

  // Book places (and happenings that reach this week) first; any place on Google joins the book, then becomes the week's.
  const usable = book.filter((b) => b.locationId && !b.needsPlace && !b.eventPassed && fitsWeek(b, slot.date, rhythmDays));
  // A failed pick closes the picker, so the sheet's error shows.
  const useFound = (p: FoundPlace) => void act("place", async () => {
    const r = await run<{ spotId: string | null }>("addToCrewBook", auth, { placeId: p.placeId, venue: { name: p.name, address: p.address, lat: p.lat, lng: p.lng, placeId: p.placeId } });
    if (!r.spotId) throw new Error("Couldn't add that place.");
    await run("editCrewLineup", auth, { calendarId, date: slot.date, action: "place", spotId: r.spotId });
    setPicking(false);
  }).then((ok) => { if (!ok) setPicking(false); });

  return (
    <>
      <Sheet02
        title={`Week of ${md(monday)}`}
        sub={slot.skipped ? "Skipped: no night this week" : `${place ? "Place set" : "Day not picked yet"} · planning starts ${starts}`}
        onClose={onClose}
      >
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-3">
            <Mono className="text-[11px] text-fm-muted">The plan</Mono>
            <div className="flex items-center gap-3">
              <div className={`flex h-[58px] w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[14px] border border-dashed ${slot.skipped ? "border-fm-line text-fm-muted" : "border-fm-line"}`}>
                <Mono className="text-[9px] text-fm-muted">Week of</Mono>
                <span className="font-fm-serif text-[19px] leading-none">{md(monday)}</span>
              </div>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className={`text-[15px] font-semibold ${slot.skipped ? "text-fm-muted line-through decoration-fm-line" : "text-fm-ink"}`}>
                  {slot.skipped ? "Skipped" : place || "Leaf plans this one"}
                </span>
                <span className="text-[13px] leading-snug text-fm-muted">
                  {slot.skipped ? "Leaf picks up again the week after."
                    : `The crew votes on the day and time from ${starts}.${place ? "" : fixedPlace ? "" : isOwner ? " Leaf picks the place unless you do." : " Leaf picks the place."}`}
                </span>
              </div>
            </div>
            {(canPick || (isOwner && slot.skipped)) && (
              <div className="flex flex-wrap gap-2">
                {canPick && (
                  <button type="button" disabled={busy !== null} onClick={() => setPicking(true)} className="min-h-10 rounded-full border border-fm-line px-4 text-[13.5px] font-bold text-fm-ink hover:border-fm-ink-2 disabled:opacity-60">
                    {slot.place ? "Change the place" : "Choose the place"}
                  </button>
                )}
                {canPick && slot.place && (
                  <button type="button" disabled={busy !== null} onClick={() => void edit("clearPlace")} className="min-h-10 rounded-full border border-fm-line px-4 text-[13.5px] font-bold text-fm-ink hover:border-fm-ink-2 disabled:opacity-60">
                    {busy === "clearPlace" ? "Saving…" : "Let Leaf pick"}
                  </button>
                )}
                {isOwner && slot.skipped && (
                  <button type="button" disabled={busy !== null} onClick={() => void edit("unskip")} className="min-h-10 rounded-full border border-fm-line px-4 text-[13.5px] font-bold text-fm-ink hover:border-fm-ink-2 disabled:opacity-60">
                    {busy === "unskip" ? "Saving…" : "Undo skip"}
                  </button>
                )}
              </div>
            )}
          </section>

          {canTell && (
            <section className="flex flex-col gap-3 border-t border-fm-line-dim pt-4">
              <Mono className="text-[11px] text-fm-muted">Your week</Mono>
              {mine?.summary && (
                <div className="flex items-center gap-2 rounded-full bg-fm-accent/10 py-1.5 pl-2 pr-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-fm-accent text-fm-canvas" aria-hidden><Check size={12} strokeWidth={3} /></span>
                  <span className="min-w-0 flex-1 text-[13px] font-semibold text-fm-ink">That week: <span className="font-normal text-fm-ink-2">{mine.summary}</span></span>
                  <button type="button" disabled={busy !== null} onClick={() => void act("undoPrefs", () => run("crewWeekPrefs", auth, { week: monday, text: "" }))} className="shrink-0 text-[13px] font-bold text-fm-accent disabled:opacity-60">
                    {busy === "undoPrefs" ? "…" : "Undo"}
                  </button>
                </div>
              )}
              <WeekPrefsForm
                key={mine?.text || ""}
                initial={mine?.text || ""}
                onSave={async (text) => {
                  await run("crewWeekPrefs", auth, { week: monday, text });
                  await onChanged();
                }}
              />
            </section>
          )}

          {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}

          {isOwner && !slot.skipped && (
            <div className="flex flex-col items-center gap-2 border-t border-fm-line-dim pt-4">
              {confirmSkip ? (
                <>
                  <span className="text-center text-[13px] text-fm-ink">Skip the week of {md(monday)} for everyone? No vote goes out.</span>
                  <div className="flex items-center gap-3">
                    <button type="button" disabled={busy !== null} onClick={async () => { if (await edit("skip")) onClose(); }} className="min-h-9 rounded-full border border-fm-line px-4 text-[13px] font-bold text-fm-ink disabled:opacity-60">
                      {busy === "skip" ? "Skipping…" : "Skip it"}
                    </button>
                    <button type="button" onClick={() => setConfirmSkip(false)} className="min-h-9 text-[13px] text-fm-muted">Keep it</button>
                  </div>
                </>
              ) : (
                <button type="button" onClick={() => setConfirmSkip(true)} className="min-h-9 text-[13px] text-fm-muted underline underline-offset-4">Skip this week for the crew</button>
              )}
            </div>
          )}
        </div>
      </Sheet02>
      {picking && (
        <BookPickSheet
          choices={usable}
          when={`the week of ${md(monday)}`}
          isChosen={(b) => (slot.place?.spotId ? slot.place.spotId === b.spotId : slot.place?.locationId === b.locationId)}
          busy={busy === "place"}
          onUse={(b) => void edit("place", { spotId: b.spotId, locationId: b.locationId }).then(() => setPicking(false))}
          onClose={() => setPicking(false)}
          search={{ find: (q) => run<{ results: FoundPlace[]; limited?: boolean }>("searchCrewPlaces", auth, { query: q }), onUse: useFound }}
        />
      )}
    </>
  );
}

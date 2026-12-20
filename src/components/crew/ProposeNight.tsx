"use client";

/**
 * "Add a plan": a member proposes their own place and 1–3 dates.
 * One date locks straight away; 2–3 become a normal poll. The crew's book
 * places are one tap; search finds anywhere else.
 */

import { useState } from "react";
import { X } from "lucide-react";
import VenueSearch from "@/components/VenueSearch";
import { Button } from "@/components/crew/CrewShell";
import { run, type BookSpot, type CrewAuth } from "@/lib/crew";
import { GamePicker } from "@/components/crew/ScheduleGames";

/** A searched place (Google placeId) or one from the crew's book (Leaf locationId). */
type Venue = { name: string; address: string; placeId: string | null; locationId?: string | null };

/** "4 look free, 1 can't", "No word yet". */
function freeLine({ free, known }: { free: number; known: number }) {
  if (!known) return "No word yet";
  const busy = known - free;
  return [free ? `${free} look${free === 1 ? "s" : ""} free` : null, busy ? `${busy} can\u2019t` : null].filter(Boolean).join(", ");
}

export default function ProposeNight({ auth, book = [], initialDate = "", initialDates, initialTime, initialVenue = null, deal = null, onDone }: {
  auth: CrewAuth;
  book?: BookSpot[];
  /** From the lineup: that week's date, ready to change. */
  initialDate?: string;
  /** From a deal's Plan it: the next days it runs (up to 3), and a time inside its hours. */
  initialDates?: string[];
  initialTime?: string | null;
  /** From a deal's Plan it or Make a plan here: that place, ready to change. */
  initialVenue?: { name: string; address: string; placeId: string | null; locationId?: string | null } | null;
  /** The deal it's planned around: shown on top; a date it doesn't run on gets a note. */
  deal?: { text: string; when: string | null; days: number[] | null; freeBy?: Record<string, { free: number; known: number }> | null; checking?: boolean; place?: string; name?: string | null } | null;
  onDone: () => Promise<void>;
}) {
  const [query, setQuery] = useState(initialVenue?.name || "");
  const [venue, setVenue] = useState<Venue | null>(initialVenue);
  const [dates, setDates] = useState<string[]>(initialDates?.length ? initialDates.slice(0, 3) : [initialDate]);
  // The crew's free days arrive after the sheet opens: they replace the dates
  // it opened on, unless the dates were changed by hand in the meantime.
  const [datesTouched, setDatesTouched] = useState(false);
  const [seeded, setSeeded] = useState(initialDates);
  if (seeded !== initialDates) {
    setSeeded(initialDates);
    if (!datesTouched && initialDates?.length) setDates(initialDates.slice(0, 3));
  }
  const changeDates = (next: string[]) => { setDatesTouched(true); setDates(next); };
  const [time, setTime] = useState(initialTime || "19:00");
  // The plan's name: filled in from a deal ("Happy hour: $5 Frizzante at Roey's"); optional.
  const [name, setName] = useState(deal?.name || "");
  const [named, setNamed] = useState(false);
  // Picking another place drops a name made for the deal's place (unless they wrote it).
  const pickVenue = (v: Venue) => {
    setVenue(v);
    setQuery(v.name);
    if (!named && deal?.place && v.name !== deal.place) setName("");
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Going to a game: the vote's options come from a team's schedule instead.
  const [games, setGames] = useState(false);

  // Places only (not a shared plan still waiting on one, not a passed event).
  // A deal is at its own place: the rest of the book isn't offered.
  const places = deal ? [] : book.filter((b) => b.locationId && !b.needsPlace && !b.eventPassed).slice(0, 8);
  const clean = dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  // Dates the deal doesn't run on (its days are known): said under the dates, not blocked.
  const offDays = deal?.days ? clean.filter((d) => !deal.days!.includes(new Date(`${d}T12:00:00`).getDay())) : [];
  const submit = async () => {
    if (!venue) { setError("Pick a place."); return; }
    if (!clean.length) { setError("Pick at least one date."); return; }
    setBusy(true);
    setError("");
    try {
      const where = venue.locationId
        ? { locationId: venue.locationId }
        : { placeId: venue.placeId, venue: { name: venue.name, address: venue.address, placeId: venue.placeId } };
      const r = await run<{ started: boolean; reason?: string }>("proposeCrewNight", auth, {
        ...where,
        options: clean.map((date) => ({ date, time })),
        ...(name.trim() ? { title: name.trim() } : {}),
      });
      if (!r.started) {
        setError(r.reason === "member_limit"
          ? "You already have a plan in the works around then (or three lined up). Pick a later date."
          : "There's already a plan in the works around then. Pick a later date, or jump in on that one.");
        return;
      }
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't propose that.");
    } finally {
      setBusy(false);
    }
  };

  if (games) return <GamePicker auth={auth} onDone={onDone} onBack={() => setGames(false)} />;

  return (
    <div>
      {deal ? (
        <div className="border-b border-fm-line-dim pb-3">
          <p className="m-0 text-[15px] font-semibold first-letter:uppercase">{deal.text}</p>
          <p className="m-0 mt-0.5 text-xs text-fm-muted">{[deal.when, "Filled in from the deal. Change anything."].filter(Boolean).join(" · ")}</p>
        </div>
      ) : (
        <>
          <p className="m-0 text-sm text-zinc-600">Pick a place and up to 3 dates. One date goes straight to IN/OUT; more become a vote.</p>
          {!initialVenue && (
            <button type="button" onClick={() => setGames(true)} className="mt-1 min-h-10 text-sm text-fm-ink-2 underline underline-offset-4 hover:text-fm-ink">
              Going to a game? Pick from a team&rsquo;s schedule
            </button>
          )}
        </>
      )}
      {places.length > 0 && (
        <div className="mt-3">
          <p className="m-0 text-xs text-zinc-500">From the book</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {places.map((b) => {
              const on = venue?.locationId === b.locationId;
              return (
                <button
                  key={b.spotId}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pickVenue({ name: b.name, address: b.address || "", placeId: b.placeId, locationId: b.locationId })}
                  className={`max-w-full truncate rounded-full border px-3 py-1.5 text-sm ${on ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-zinc-300 text-zinc-700 hover:border-zinc-500"}`}
                >
                  {b.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="mt-3">
        <VenueSearch
          value={query}
          onChange={(v) => { setQuery(v); if (venue && v !== venue.name) setVenue(null); }}
          onSelect={pickVenue}
          placeholder={places.length ? "Or search anywhere" : "Where?"}
          className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-[15px]"
        />
        {venue && <p className="mt-1 text-xs text-zinc-500">{venue.address}</p>}
      </div>
      <label className="mt-3 block">
        <span className="text-xs text-zinc-500">Name it (optional)</span>
        <input
          value={name}
          maxLength={80}
          onChange={(e) => { setName(e.target.value); setNamed(true); }}
          placeholder={venue ? `Drinks at ${venue.name}` : "Drinks after work"}
          className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-[16px]"
        />
      </label>
      <div className="mt-3 space-y-2">
        {dates.map((d, i) => (
          <div key={i} className="flex items-center gap-2 rounded-xl border border-zinc-300 pl-3 pr-1">
            <input
              type="date"
              value={d}
              aria-label={`Date ${i + 1}`}
              onChange={(e) => changeDates(dates.map((x, j) => (j === i ? e.target.value : x)))}
              className="min-w-0 flex-1 bg-transparent py-2 text-[15px] outline-none"
            />
            {deal?.freeBy?.[d] ? <span className="max-w-[45%] text-right text-xs text-fm-muted">{freeLine(deal.freeBy[d])}</span> : deal?.checking && d ? <span className="text-xs text-fm-muted">Checking who&rsquo;s free&hellip;</span> : null}
            {dates.length > 1 ? (
              <button type="button" aria-label="Remove this date" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-fm-muted hover:text-fm-ink" onClick={() => changeDates(dates.filter((_, j) => j !== i))}>
                <X size={16} strokeWidth={2.2} aria-hidden />
              </button>
            ) : <span className="w-2" />}
          </div>
        ))}
        {offDays.length > 0 && (
          <p className="m-0 text-xs text-amber-700">
            {offDays.map((d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })).join(", ")}: the deal doesn&rsquo;t run that day.
          </p>
        )}
        {clean.length > 1 && deal && <p className="m-0 text-xs text-zinc-500">{deal.freeBy ? "Leaf picked the days the most of the crew looks free while the deal runs. The crew votes on them." : "The crew votes on these days."}</p>}
        {dates.length < 3 && (
          <button type="button" className="text-sm text-leaf-700 hover:underline" onClick={() => changeDates([...dates, ""])}>+ another date</button>
        )}
        <div className="flex items-center gap-2 text-sm text-zinc-700">
          <label htmlFor="propose-time">Time</label>
          <input id="propose-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="rounded-xl border border-zinc-300 px-3 py-1.5" />
        </div>
      </div>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      <div className="mt-5">
        <Button block onClick={submit} disabled={busy}>{busy ? "Sending…" : clean.length > 1 ? "Ask everyone" : "Propose it"}</Button>
      </div>
    </div>
  );
}

"use client";

/*
 * Going to a game: a vote on games from a team's schedule ("Sixers home
 * games"). Leaf looks up the season (getCrewTeamSchedule); each game says who
 * it's against. The next few are ticked to start; tick any others, up to 8.
 * They become the vote's options at the arena (proposeCrewNight with
 * schedule). Once the vote is open, AddGame lets anyone add another game from
 * the same schedule.
 */

import { useState } from "react";
import { Button, Mono } from "@/components/crew/CrewShell";
import { dayLabel, run, timeLabel, type CrewAuth, type CycleView, type ScheduleGame } from "@/lib/crew";

/** Most games a vote holds (the server's MAX_SCHEDULE_DATES). */
export const MAX_GAMES = 8;
/** Ticked to start. */
const START_TICKED = 4;

const gameKey = (g: { date: string; time: string | null }) => `${g.date}|${g.time || ""}`;

async function lookUp(auth: CrewAuth, query: string): Promise<{ team: boolean; games: ScheduleGame[] }> {
  return run<{ team: boolean; games: ScheduleGame[] }>("getCrewTeamSchedule", auth, { query });
}

function GameRow({ g, on, disabled, onToggle }: { g: ScheduleGame; on: boolean; disabled?: boolean; onToggle: () => void }) {
  return (
    <label className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${on ? "border-fm-ink-2" : "border-fm-line"} ${disabled && !on ? "opacity-50" : ""}`}>
      <input type="checkbox" checked={on} disabled={disabled && !on} onChange={onToggle} className="h-4 w-4 shrink-0 accent-[var(--color-fm-accent,#c8f25a)]" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] text-fm-ink">{g.label || g.title}</span>
        <span className="truncate text-xs text-fm-muted">
          {dayLabel(g.date)}{g.time ? ` · ${timeLabel(g.time)}` : ""}{g.venueName ? ` · ${g.venueName}` : ""}
        </span>
      </span>
    </label>
  );
}

/** Add a plan → Going to a game: look up a team, tick games, ask everyone. */
export function GamePicker({ auth, onDone, onBack }: { auth: CrewAuth; onDone: () => Promise<void>; onBack: () => void }) {
  const [query, setQuery] = useState("");
  const [looked, setLooked] = useState("");
  const [games, setGames] = useState<ScheduleGame[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"find" | "send" | null>(null);
  const [error, setError] = useState("");

  const find = async () => {
    const q = query.trim();
    if (q.length < 3) return;
    setBusy("find");
    setError("");
    try {
      const r = await lookUp(auth, q);
      if (!r.team) { setGames(null); setError("Leaf couldn't find that team. Try its name, like \u201cSixers home games\u201d or \u201cKnicks vs. Celtics\u201d."); return; }
      // Games you'd go to: away games far off would need a place to watch them, which this doesn't pick.
      const near = r.games.filter((g) => !g.watchParty);
      const list = near.length ? near : r.games;
      setGames(list);
      setLooked(q);
      setPicked(new Set(list.slice(0, START_TICKED).map(gameKey)));
      if (!list.length) setError("No games coming up for that.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't look that up.");
    } finally {
      setBusy(null);
    }
  };

  const chosen = (games || []).filter((g) => picked.has(gameKey(g)));
  const venues = [...new Set(chosen.map((g) => g.venueName || ""))];
  const oneArena = venues.length === 1 && venues[0] !== "";
  const toggle = (g: ScheduleGame) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(gameKey(g))) n.delete(gameKey(g)); else if (n.size < MAX_GAMES) n.add(gameKey(g));
    return n;
  });

  const send = async () => {
    if (!chosen.length) { setError("Tick at least one game."); return; }
    if (!oneArena) { setError("Pick games at one arena, so everyone knows where to go."); return; }
    setBusy("send");
    setError("");
    const g0 = chosen[0];
    try {
      const r = await run<{ started: boolean; reason?: string }>("proposeCrewNight", auth, {
        venue: { name: g0.venueName, address: g0.address || "", lat: g0.lat, lng: g0.lng },
        options: chosen.map((g) => ({ date: g.date, time: g.time || "19:00", label: g.label })),
        schedule: looked,
      });
      if (!r.started) {
        setError(r.reason === "member_limit"
          ? "You already have a plan in the works around then (or three lined up). Pick later games."
          : "There's already a plan in the works around then. Pick later games, or jump in on that one.");
        return;
      }
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the vote.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-sm text-fm-muted">Look up a team. Tick the games you&rsquo;d go to, up to {MAX_GAMES}, and the crew votes on them.</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void find(); }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Sixers home games"
          aria-label="Team"
          maxLength={80}
          className="h-11 min-w-0 flex-1 rounded-xl border border-fm-line bg-fm-canvas px-3 text-[16px] text-fm-ink focus:border-fm-accent focus:outline-none"
        />
        <Button small type="submit" disabled={busy !== null || query.trim().length < 3}>{busy === "find" ? "Looking…" : "Find games"}</Button>
      </form>
      {games && games.length > 0 && (
        <>
          <div className="flex items-center justify-between">
            <Mono className="text-fm-muted">{games.length} game{games.length === 1 ? "" : "s"} · {picked.size} picked</Mono>
            {picked.size > 0 && <button type="button" className="text-xs text-fm-muted underline underline-offset-4" onClick={() => setPicked(new Set())}>Clear</button>}
          </div>
          <div className="flex max-h-[360px] flex-col gap-2 overflow-y-auto pr-1">
            {games.map((g) => (
              <GameRow key={gameKey(g)} g={g} on={picked.has(gameKey(g))} disabled={picked.size >= MAX_GAMES} onToggle={() => toggle(g)} />
            ))}
          </div>
          {chosen.length > 0 && !oneArena && <p className="m-0 text-xs text-fm-danger">These are at different arenas. Pick games at one.</p>}
        </>
      )}
      {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}
      {games && games.length > 0 && (
        <Button block onClick={() => void send()} disabled={busy !== null || !chosen.length || !oneArena}>
          {busy === "send" ? "Sending…" : chosen.length > 1 ? `Ask everyone · ${chosen.length} games` : "Propose it"}
        </Button>
      )}
      <button type="button" onClick={onBack} className="min-h-11 w-fit text-sm text-fm-muted underline underline-offset-4">Pick a place and dates instead</button>
    </div>
  );
}

/** An open game vote: add another game from the same schedule (up to 8). */
export function AddGame({ cycle: c, auth, busy, onAct }: { cycle: CycleView; auth: CrewAuth; busy: string | null; onAct: (key: string, fn: () => Promise<unknown>) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [games, setGames] = useState<ScheduleGame[] | null>(null);
  const [error, setError] = useState("");
  const onVote = new Set(c.options.map(gameKey));
  const venue = c.venue?.name || null;
  const show = async () => {
    setOpen(true);
    if (games !== null || !c.schedule) return;
    try {
      const r = await lookUp(auth, c.schedule.query);
      // Games at the vote's arena that aren't on it yet.
      setGames(r.games.filter((g) => !onVote.has(gameKey(g)) && (!venue || !g.venueName || g.venueName === venue)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the schedule.");
      setGames([]);
    }
  };
  if (!open) {
    return (
      <button type="button" onClick={() => void show()} className="flex min-h-11 w-fit items-center gap-1.5 text-sm text-fm-ink-2 underline underline-offset-4 hover:text-fm-ink">
        + Add another game
      </button>
    );
  }
  const left = (games || []).filter((g) => !onVote.has(gameKey(g)));
  return (
    <div className="flex flex-col gap-2.5 rounded-[18px] border border-fm-line p-3.5">
      <span className="text-sm font-semibold text-fm-ink">Add another game</span>
      {games === null && <p className="m-0 text-sm text-fm-muted">Loading the schedule…</p>}
      {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}
      {games !== null && !left.length && !error && <p className="m-0 text-sm text-fm-muted">No other games coming up there.</p>}
      <div className="flex max-h-[320px] flex-col gap-2 overflow-y-auto pr-1">
        {left.map((g) => (
          <button
            key={gameKey(g)}
            type="button"
            disabled={busy !== null}
            onClick={() => void onAct("addDate", () => run("addCrewPollDate", auth, { cycleId: c.cycleId, date: g.date, time: g.time || "19:00", label: g.label }))}
            className="flex min-h-12 flex-col items-start rounded-xl border border-fm-line px-3 py-2 text-left hover:border-fm-ink-2 disabled:opacity-60"
          >
            <span className="text-[15px] text-fm-ink">{g.label || g.title}</span>
            <span className="text-xs text-fm-muted">{dayLabel(g.date)}{g.time ? ` · ${timeLabel(g.time)}` : ""}</span>
          </button>
        ))}
      </div>
      <p className="m-0 text-xs text-fm-muted">It joins the vote for everyone, counted as yours. Votes on the other games stay.</p>
      <button type="button" onClick={() => setOpen(false)} className="min-h-11 w-fit text-sm text-fm-muted underline underline-offset-4">Never mind</button>
    </div>
  );
}

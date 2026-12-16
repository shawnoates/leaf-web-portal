"use client";

import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { run, type CrewAuth, type PartyDeal } from "@/lib/crew";

const GOLD = "#f5c84c";

/** "Sat, Jan 16" from "2027-01-16". */
function nightLabel(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** "8:30pm" from "20:30". */
function timeLabel(hm: string) {
  const [h, m] = hm.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}

/** "2d 4h" / "5h 12m" / "12m" until `iso`. */
function left(iso: string, now: number) {
  const ms = Math.max(0, new Date(iso).getTime() - now);
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor(ms / 3_600_000) % 24;
  const m = Math.floor(ms / 60_000) % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

/**
 * The planner's deal on a stalled party (set by hand in admin): one of their
 * spots and nights, unlocked when enough friends join before it ends. Gone
 * once it ends; unlocked, it says how to claim it. A deal Leaf books waits
 * on the planner: they take it and pick when they'll get there.
 */
export default function PartyDealCard({ deal, auth, onDone }: { deal: PartyDeal; auth: CrewAuth; onDone: () => void | Promise<void> }) {
  const [now, setNow] = useState(() => Date.now());
  const [time, setTime] = useState("20:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const take = async () => {
    setBusy(true); setError("");
    try { await run("takePartyDeal", auth, { time }); await onDone(); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't take the deal."); }
    finally { setBusy(false); }
  };
  const leafBooks = deal.claim === "leaf_books";
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const ended = deal.state === "expired" || (deal.state === "open" && new Date(deal.expiresAt).getTime() <= now);
  if (ended) return null;
  const unlocked = deal.state === "unlocked";
  const need = Math.max(0, deal.goal - deal.count);
  const ends = new Date(deal.expiresAt).toLocaleString("en-US", { weekday: "short", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(",", "").replace(":00", "").replace(" AM", "am").replace(" PM", "pm");
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-dashed px-4 py-4" style={{ borderColor: GOLD, background: "#1e1a0e" }} aria-label="Birthday deal">
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-fm-canvas" style={{ background: GOLD }}><Gift size={14} aria-hidden /></span>
        <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>
          {unlocked ? "Birthday deal · unlocked" : `Birthday deal · ends in ${left(deal.expiresAt, now)}`}
        </span>
      </div>
      <b className="font-fm-serif text-[26px] font-normal leading-[1.08] text-fm-ink">{deal.offer} at {deal.place}</b>
      {deal.terms && (
        <p className="m-0 rounded-xl border border-fm-line-dim px-3 py-2 text-[13px] leading-snug text-fm-ink-2"><span className="font-bold" style={{ color: GOLD }}>Fine print · </span>{deal.terms}</p>
      )}
      {unlocked ? (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">{deal.night ? `On ${nightLabel(deal.night)}. ` : ""}{leafBooks ? (deal.taken ? `Leaf is booking it for ${deal.arrival ? timeLabel(deal.arrival) : "your time"} and texts you the details.` : "Take it and pick a time, and Leaf books it.") : deal.claim === "code" && deal.code ? "Give them this code when you book:" : "Mention Leaf when you book."}</span>
          {deal.claim === "code" && deal.code && (
            <span className="self-start rounded-xl border px-4 py-2 font-mono text-[20px] font-bold tracking-[0.12em]" style={{ borderColor: GOLD, color: GOLD }}>{deal.code}</span>
          )}
        </>
      ) : (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">
            {deal.night ? `On ${nightLabel(deal.night)}, if` : "If"} {need} more {need === 1 ? "friend joins" : "friends join"} by {ends}.
          </span>
          <span className="flex gap-1.5" aria-label={`${deal.count} of ${deal.goal} friends in`}>
            {Array.from({ length: deal.goal }, (_, i) => (
              <span key={i} className={`h-7 w-7 rounded-full ${i < deal.count ? "" : "border-[1.5px] border-dashed border-fm-muted"}`} style={i < deal.count ? { background: GOLD } : undefined} />
            ))}
          </span>
          {leafBooks && deal.taken && (
            <span className="text-[13px] font-semibold" style={{ color: GOLD }}>You took it · arriving {deal.arrival ? timeLabel(deal.arrival) : "—"}. Leaf books it once they&rsquo;re in.</span>
          )}
        </>
      )}
      {leafBooks && !deal.taken && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-fm-line bg-fm-canvas px-4 py-2 text-[14px] text-fm-ink-2">
              Arriving
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="min-w-0 flex-1 bg-transparent text-[16px] font-semibold text-fm-ink focus:outline-none" />
            </label>
            <button type="button" disabled={busy || !time} onClick={() => void take()} className="h-11 w-full shrink-0 rounded-full px-5 sm:w-auto text-[14px] font-extrabold text-fm-canvas disabled:opacity-60" style={{ background: GOLD }}>
              {busy ? "Taking it…" : "Take this deal"}
            </button>
          </div>
          {error && <span className="text-[13px] text-[#ff8a8a]">{error}</span>}
        </div>
      )}
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { run, type CrewAuth, type PartyDeal } from "@/lib/crew";

const GOLD = "#f5c84c";
const cta = "flex h-11 w-full items-center justify-center rounded-full px-5 text-[14px] font-extrabold text-fm-canvas disabled:opacity-60 sm:w-auto sm:self-start";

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
 * The planner's deal at one of their spots (set by hand in admin › Venue
 * Deals). The spot's name leads, then the offer. How they get it, as on a
 * crew's venue deal: Book this (the spot's own page, or an email to them),
 * Book this for us (Leaf books it: they pick when they'll get there), a code,
 * or mention Leaf. No friends have to join first (Dec 17, 2026). A deal with
 * nothing to book (a code, mention Leaf, or just go) still gets a button, as
 * a crew's deals do: See the place (`placeUrl`, its Google Maps page).
 */
export default function PartyDealCard({ deal, auth, crewName = "Our party", placeUrl, onDone }: { deal: PartyDeal; auth: CrewAuth; crewName?: string; placeUrl?: string | null; onDone: () => void | Promise<void> }) {
  const [now, setNow] = useState(() => Date.now());
  const [time, setTime] = useState("20:00");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const take = async () => {
    setBusy(true); setError("");
    try { await run("takePartyDeal", auth, { time, dealId: deal.id || null }); await onDone(); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't take the deal."); }
    finally { setBusy(false); }
  };
  const leafBooks = deal.claim === "leaf_books";
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const ended = deal.state === "expired" || (deal.state === "open" && new Date(deal.expiresAt).getTime() <= now);
  if (ended) return null;
  const night = deal.night ? nightLabel(deal.night) : null;
  const mailto = deal.claim === "email" && deal.email
    ? `mailto:${deal.email}?subject=${encodeURIComponent(`${crewName}: ${deal.offer} (Leaf group)`)}&body=${encodeURIComponent(`Hi ${deal.place} team,\n\nWe're planning ${crewName} with Leaf and we'd like to book: ${deal.offer}.\n\nDate and time:${night ? ` ${night}, ` : " "}\nHow many of us:\n\nThanks!`)}`
    : null;
  return (
    <section className="flex w-full flex-col gap-3 rounded-[20px] border border-dashed px-4 py-4" style={{ borderColor: GOLD, background: "#1e1a0e" }} aria-label="Birthday deal">
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-fm-canvas" style={{ background: GOLD }}><Gift size={14} aria-hidden /></span>
        <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>
          Birthday deal{night ? ` · ${night}` : ""}{deal.state === "unlocked" ? "" : ` · ends in ${left(deal.expiresAt, now)}`}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <b className="font-fm-serif text-[30px] font-normal leading-[1.05] text-fm-ink">{deal.place}</b>
        <span className="text-[15px] leading-snug text-fm-ink">{deal.offer.charAt(0).toUpperCase() + deal.offer.slice(1)}</span>
      </div>
      {deal.terms && (
        <p className="m-0 rounded-xl border border-fm-line-dim px-3 py-2 text-[13px] leading-snug text-fm-ink-2"><span className="font-bold" style={{ color: GOLD }}>Fine print · </span>{deal.terms}</p>
      )}
      {deal.claim === "link" && deal.url ? (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">Book it on {deal.place}&rsquo;s site, and mention you&rsquo;re a Leaf group.</span>
          <a href={deal.url} target="_blank" rel="noreferrer" className={cta} style={{ background: GOLD }}>Book this</a>
        </>
      ) : mailto ? (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">Email {deal.place} to book it. We&rsquo;ve started the message for you.</span>
          <a href={mailto} className={cta} style={{ background: GOLD }}>Book this</a>
          <span className="break-all text-[13px] text-fm-ink-2">{deal.email}</span>
        </>
      ) : leafBooks ? (
        deal.taken ? (
          <span className="text-[14px] font-semibold leading-snug" style={{ color: GOLD }}>Leaf is booking it for {deal.arrival ? timeLabel(deal.arrival) : "your time"}{night ? ` on ${night}` : ""} and texts you the details.</span>
        ) : !open ? (
          <>
            <span className="text-[14px] leading-snug text-fm-ink-2">Tell Leaf when you&rsquo;ll get there, and our team books it with {deal.place} for you.</span>
            <button type="button" onClick={() => setOpen(true)} className={cta} style={{ background: GOLD }}>Book this for us</button>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-fm-line bg-fm-canvas px-4 py-2 text-[14px] text-fm-ink-2">
                Arriving
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="min-w-0 flex-1 bg-transparent text-[16px] font-semibold text-fm-ink focus:outline-none" />
              </label>
              <button type="button" disabled={busy || !time} onClick={() => void take()} className="h-11 w-full shrink-0 rounded-full px-5 text-[14px] font-extrabold text-fm-canvas disabled:opacity-60 sm:w-auto" style={{ background: GOLD }}>
                {busy ? "Sending…" : "Ask Leaf to book it"}
              </button>
            </div>
            <button type="button" className="self-start text-[13px] font-semibold text-fm-ink-2 underline" onClick={() => setOpen(false)}>Not now</button>
            {error && <span className="text-[13px] text-[#ff8a8a]">{error}</span>}
          </div>
        )
      ) : (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">{deal.claim === "code" && deal.code ? "Give them this code when you book:" : deal.claim === "none" ? "Nothing to do. Just go." : "Mention Leaf when you book."}</span>
          {deal.claim === "code" && deal.code && (
            <span className="self-start rounded-xl border px-4 py-2 font-mono text-[20px] font-bold tracking-[0.12em]" style={{ borderColor: GOLD, color: GOLD }}>{deal.code}</span>
          )}
          <a href={placeUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(deal.place)}`} target="_blank" rel="noreferrer" className={cta} style={{ background: GOLD }}>See the place</a>
        </>
      )}
    </section>
  );
}

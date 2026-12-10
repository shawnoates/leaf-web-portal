"use client";

import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import type { PartyDeal } from "@/lib/crew";

const GOLD = "#f5c84c";

/** "Sat, Jan 16" from "2027-01-16". */
function nightLabel(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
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
 * once it ends; unlocked, it says how to claim it.
 */
export default function PartyDealCard({ deal }: { deal: PartyDeal }) {
  const [now, setNow] = useState(() => Date.now());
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
      {unlocked ? (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">On {nightLabel(deal.night)}. {deal.claim === "leaf_books" ? "Leaf books it and texts you the details." : deal.claim === "code" && deal.code ? "Give them this code when you book:" : "Mention Leaf when you book."}</span>
          {deal.claim === "code" && deal.code && (
            <span className="self-start rounded-xl border px-4 py-2 font-mono text-[20px] font-bold tracking-[0.12em]" style={{ borderColor: GOLD, color: GOLD }}>{deal.code}</span>
          )}
        </>
      ) : (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">
            On {nightLabel(deal.night)}, if {need} more {need === 1 ? "friend joins" : "friends join"} by {ends}.
          </span>
          <span className="flex gap-1.5" aria-label={`${deal.count} of ${deal.goal} friends in`}>
            {Array.from({ length: deal.goal }, (_, i) => (
              <span key={i} className={`h-7 w-7 rounded-full ${i < deal.count ? "" : "border-[1.5px] border-dashed border-fm-muted"}`} style={i < deal.count ? { background: GOLD } : undefined} />
            ))}
          </span>
        </>
      )}
    </section>
  );
}

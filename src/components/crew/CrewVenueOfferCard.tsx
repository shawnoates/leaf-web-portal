import { Gift } from "lucide-react";
import type { CrewVenueOffer } from "@/lib/crew";

const GOLD = "#f5c84c";

/**
 * A venue's offer for this crew (sent by hand from admin › Venue Deals): one of
 * the places in their book agreed to give them something. Everyone who's in
 * sees it until it ends; nothing has to be unlocked.
 */
export default function CrewVenueOfferCard({ offer }: { offer: CrewVenueOffer }) {
  const until = offer.validUntil
    ? new Date(offer.validUntil).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
    : null;
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-dashed px-4 py-4" style={{ borderColor: GOLD, background: "#1e1a0e" }} aria-label="Deal for your crew">
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-fm-canvas" style={{ background: GOLD }}><Gift size={14} aria-hidden /></span>
        <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>
          Deal for your crew{until ? ` · until ${until}` : ""}
        </span>
      </div>
      <b className="font-fm-serif text-[26px] font-normal leading-[1.08] text-fm-ink">{offer.offer} at {offer.place}</b>
      {offer.terms && (
        <p className="m-0 rounded-xl border border-fm-line-dim px-3 py-2 text-[13px] leading-snug text-fm-ink-2"><span className="font-bold" style={{ color: GOLD }}>Fine print · </span>{offer.terms}</p>
      )}
      <span className="text-[14px] leading-snug text-fm-ink-2">
        {offer.claim === "code" && offer.code ? "Give them this code when you go:" : "Mention Leaf when you go."}
      </span>
      {offer.claim === "code" && offer.code && (
        <span className="self-start rounded-xl border px-4 py-2 font-mono text-[20px] font-bold tracking-[0.12em]" style={{ borderColor: GOLD, color: GOLD }}>{offer.code}</span>
      )}
    </section>
  );
}

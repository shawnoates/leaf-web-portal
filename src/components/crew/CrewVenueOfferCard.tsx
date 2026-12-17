"use client";

import { useState } from "react";
import { Gift } from "lucide-react";
import { run, type CrewAuth, type CrewVenueOffer } from "@/lib/crew";

const GOLD = "#f5c84c";
const cta = "flex h-11 w-full items-center justify-center rounded-full px-5 text-[14px] font-extrabold text-fm-canvas disabled:opacity-60 sm:w-auto sm:self-start";

/**
 * A venue's offer for this crew (sent by hand from admin › Venue Deals): one of
 * the places in their book agreed to give them something. Everyone who's in
 * sees it until it ends or the place leaves the book; nothing has to be
 * unlocked. How they get it depends on the offer: mention Leaf, a code, the
 * place's own page, an email to the place, or Leaf sets it up (I want this).
 */
export default function CrewVenueOfferCard({ offer, crewName, auth, onDone }: { offer: CrewVenueOffer; crewName: string; auth: CrewAuth; onDone: () => void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const until = offer.validUntil
    ? new Date(offer.validUntil).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
    : null;
  const want = async () => {
    setBusy(true); setError("");
    try { await run("wantCrewOffer", auth); await onDone(); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't send that. Try again."); }
    finally { setBusy(false); }
  };
  const mailto = offer.email
    ? `mailto:${offer.email}?subject=${encodeURIComponent(`${crewName}: ${offer.offer} (Leaf group)`)}&body=${encodeURIComponent(`Hi ${offer.place} team,\n\nWe're ${crewName}, a group planning with Leaf, and we'd like to book: ${offer.offer}.\n\nDate and time:\nHow many of us:\n\nThanks!`)}`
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
      {offer.claim === "link" && offer.url ? (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">Book it on {offer.place}&rsquo;s site, and mention you&rsquo;re a Leaf group.</span>
          <a href={offer.url} target="_blank" rel="noreferrer" className={cta} style={{ background: GOLD }}>Book on their site</a>
        </>
      ) : offer.claim === "email" && mailto ? (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">Email {offer.place} to book it. We&rsquo;ve started the message for you.</span>
          <a href={mailto} className={cta} style={{ background: GOLD }}>Email {offer.place}</a>
          <span className="break-all text-[13px] text-fm-ink-2">{offer.email}</span>
        </>
      ) : offer.claim === "leaf" ? (
        offer.wantedAt ? (
          <span className="text-[14px] font-semibold leading-snug" style={{ color: GOLD }}>Leaf is setting this up with {offer.place} and will text your crew the details.</span>
        ) : (
          <>
            <span className="text-[14px] leading-snug text-fm-ink-2">Want it? Tell Leaf and our team sets it up with {offer.place} for you.</span>
            <button type="button" disabled={busy} onClick={() => void want()} className={cta} style={{ background: GOLD }}>{busy ? "Sending…" : "I want this"}</button>
            {error && <span className="text-[13px] text-[#ff8a8a]">{error}</span>}
          </>
        )
      ) : (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">
            {offer.claim === "code" && offer.code ? "Give them this code when you go:" : "Mention Leaf when you go."}
          </span>
          {offer.claim === "code" && offer.code && (
            <span className="self-start rounded-xl border px-4 py-2 font-mono text-[20px] font-bold tracking-[0.12em]" style={{ borderColor: GOLD, color: GOLD }}>{offer.code}</span>
          )}
        </>
      )}
    </section>
  );
}

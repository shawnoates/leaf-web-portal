"use client";

import { useRef, useState } from "react";
import { Gift, Tag } from "lucide-react";
import { Sheet02 } from "@/components/crew/Crew02";
import { run, type CrewAuth, type CrewPlaceDeal, type CrewVenueOffer } from "@/lib/crew";

const GOLD = "#f5c84c";
/** Places with standard deals the row shows before See all deals. */
const MAX_PLACES = 6;
const cta = "flex h-11 w-full items-center justify-center rounded-full px-5 text-[14px] font-extrabold text-fm-canvas disabled:opacity-60 sm:w-auto sm:self-start";

/**
 * A venue's offer for this crew (sent by hand from admin › Venue Deals): one of
 * the places in their book agreed to give them something. Everyone who's in
 * sees it until it ends or the place leaves the book; nothing has to be
 * unlocked. How they get it depends on the offer: mention Leaf, a code, the
 * place's own page, an email to the place, or Leaf books it (Book this for
 * us): they give the night, how many, and an email and phone when Leaf has
 * none; Leaf confirms with the place, then this card shows what was confirmed
 * and the place's own page to pay on. Leaf never takes card details.
 */
const field = "box-border block h-11 w-full min-w-0 max-w-full appearance-none rounded-xl border border-fm-line-dim bg-transparent px-3 text-[15px] text-fm-ink placeholder:text-fm-ink-2/60";
const lbl = "flex min-w-0 flex-col gap-1 text-[12px] font-semibold text-fm-ink-2";
const nightOf = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export default function CrewVenueOfferCard({ offer, crewName, auth, meId, needEmail, needPhone, onDone }: {
  offer: CrewVenueOffer; crewName: string; auth: CrewAuth; meId: string | null;
  /** Leaf has no email / phone for this member, so the booking asks for one. */
  needEmail: boolean; needPhone: boolean;
  onDone: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState("");
  const [size, setSize] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const until = offer.validUntil
    ? new Date(offer.validUntil).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
    : null;
  const want = async () => {
    setBusy(true); setError("");
    try { await run("wantCrewOffer", auth, { entryId: offer.id || null, when, size: Number(size), note: note.trim() || null, email: email.trim() || null, phone: phone.trim() || null }); await onDone(); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't send that. Try again."); }
    finally { setBusy(false); }
  };
  const ready = Boolean(when) && Number(size) >= 1
    && (!needEmail || /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email.trim()))
    && (!needPhone || phone.replace(/\D/g, "").length >= 10);
  const asked = offer.request;
  const who = asked ? (asked.by === meId ? "you" : asked.name || "your crew") : "";
  const mailto = offer.email
    ? `mailto:${offer.email}?subject=${encodeURIComponent(`${crewName}: ${offer.offer} (Leaf group)`)}&body=${encodeURIComponent(`Hi ${offer.place} team,\n\nWe're ${crewName}, a group planning with Leaf, and we'd like to book: ${offer.offer}.\n\nDate and time:\nHow many of us:\n\nThanks!`)}`
    : null;
  return (
    <section className="flex h-full flex-col gap-3 rounded-[20px] border border-dashed px-4 py-4" style={{ borderColor: GOLD, background: "#1e1a0e" }} aria-label={`Deal for your crew at ${offer.place}`}>
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-fm-canvas" style={{ background: GOLD }}><Gift size={14} aria-hidden /></span>
        <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>
          Deal for your crew{until ? ` · until ${until}` : ""}
        </span>
      </div>
      {/* The place first, as on a party's deal card, then what they're giving. */}
      <b className="font-fm-serif text-[30px] font-normal leading-[1.05] text-fm-ink">{offer.place}</b>
      <span className="text-[16px] leading-snug text-fm-ink first-letter:uppercase">{offer.offer}</span>
      {offer.terms && (
        <p className="m-0 rounded-xl border border-fm-line-dim px-3 py-2 text-[13px] leading-snug text-fm-ink-2"><span className="font-bold" style={{ color: GOLD }}>Fine print · </span>{offer.terms}</p>
      )}
      {offer.claim === "link" && offer.url ? (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">Book it on {offer.place}&rsquo;s site, and mention you&rsquo;re a Leaf group.</span>
          <a href={offer.url} target="_blank" rel="noreferrer" className={cta} style={{ background: GOLD }}>Book this</a>
        </>
      ) : offer.claim === "email" && mailto ? (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">Email {offer.place} to book it. We&rsquo;ve started the message for you.</span>
          <a href={mailto} className={cta} style={{ background: GOLD }}>Email {offer.place}</a>
          <span className="break-all text-[13px] text-fm-ink-2">{offer.email}</span>
        </>
      ) : offer.claim === "leaf" ? (
        offer.handoff ? (
          <>
            <span className="text-[14px] font-semibold leading-snug" style={{ color: GOLD }}>{offer.handoff.bookedAt ? `Booked with ${offer.place}. You're all set.` : `Confirmed with ${offer.place}`}</span>
            <span className="text-[15px] leading-snug text-fm-ink">{offer.handoff.note}</span>
            {offer.handoff.payUrl && !offer.handoff.bookedAt && (
              <>
                <a href={offer.handoff.payUrl} target="_blank" rel="noreferrer" className={cta} style={{ background: GOLD }}>Pay {offer.place}</a>
                <span className="text-[12.5px] leading-snug text-fm-ink-2">You pay {offer.place} on their own page. Leaf never takes your card.</span>
              </>
            )}
            {offer.handoff.contact && (
              <span className="text-[13px] leading-snug text-fm-ink-2">Questions for them? <a className="underline" href={`mailto:${offer.handoff.contact}`}>{offer.handoff.contact}</a></span>
            )}
          </>
        ) : asked ? (
          <span className="text-[14px] font-semibold leading-snug" style={{ color: GOLD }}>
            Leaf is confirming {nightOf(asked.when)} for {asked.size} with {offer.place} and will text {who} once it&rsquo;s set.
          </span>
        ) : !open ? (
          <>
            <span className="text-[14px] leading-snug text-fm-ink-2">Tell Leaf the night and how many, and our team books it with {offer.place} for you.</span>
            <button type="button" onClick={() => setOpen(true)} className={cta} style={{ background: GOLD }}>Book this for us</button>
          </>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void want(); }}>
            <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
              <label className={lbl}>Which night
                <input type="date" required className={field} value={when} min={new Date().toLocaleDateString("en-CA")} onChange={(e) => setWhen(e.target.value)} />
              </label>
              <label className={lbl}>How many of you
                <input type="number" required inputMode="numeric" min={1} max={500} className={field} value={size} onChange={(e) => setSize(e.target.value)} placeholder="10" />
              </label>
            </div>
            {needEmail && (
              <label className={lbl}>Your email
                <input type="email" required autoComplete="email" className={field} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" />
              </label>
            )}
            {needPhone && (
              <label className={lbl}>Your phone
                <input type="tel" required autoComplete="tel" inputMode="tel" className={field} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 555-0100" />
              </label>
            )}
            <label className={lbl}>Anything they should know (optional)
              <input className={field} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="A time, a birthday, kids coming" />
            </label>
            {(needEmail || needPhone) && <span className="text-[12.5px] leading-snug text-fm-ink-2">Leaf and {offer.place} use {needEmail && needPhone ? "these" : "this"} only to set up this booking.</span>}
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={busy || !ready} className={cta} style={{ background: GOLD }}>{busy ? "Sending…" : "Ask Leaf to book it"}</button>
              <button type="button" className="text-[13px] font-semibold text-fm-ink-2 underline" onClick={() => setOpen(false)}>Not now</button>
            </div>
            <span className="text-[12.5px] leading-snug text-fm-ink-2">Nothing is charged here. Leaf confirms the night and price with {offer.place}, then texts you how to pay them.</span>
            {error && <span className="text-[13px] text-[#ff8a8a]">{error}</span>}
          </form>
        )
      ) : (
        <>
          <span className="text-[14px] leading-snug text-fm-ink-2">
            {offer.claim === "code" && offer.code ? "Give them this code when you go:" : offer.claim === "none" ? "Nothing to do. Just go." : "Mention Leaf when you go."}
          </span>
          {offer.claim === "code" && offer.code && (
            <span className="self-start rounded-xl border px-4 py-2 font-mono text-[20px] font-bold tracking-[0.12em]" style={{ borderColor: GOLD, color: GOLD }}>{offer.code}</span>
          )}
        </>
      )}
    </section>
  );
}

/**
 * A place's standard deals: what it publishes for anyone (Leaf found them on
 * the web; nobody at the place agreed them with Leaf). One card per place, its
 * deals as a stacked deck: one showing, the rest peeking out behind; swipe
 * inside the card (or tap its dots) for the next. Plan this deal opens Add a
 * plan filled in from it (the place, days the crew looks free while it runs,
 * a time inside its hours); See the deal opens where Leaf found it.
 */
function CrewPlaceDealsCard({ place, deals, label = "In your book", onPlanHere }: {
  place: string; deals: CrewPlaceDeal[]; label?: string;
  onPlanHere?: (place: string, deal?: CrewPlaceDeal) => void;
}) {
  const [at, setAt] = useState(0);
  // The card's turn about its upright axis (degrees), and whether it eases there.
  const [rot, setRot] = useState(0);
  const [easing, setEasing] = useState(false);
  const swipe = useRef<{ x: number; y: number; id: number; side: boolean } | null>(null);
  const turning = useRef(false);
  const md = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const many = deals.length > 1;
  const d = deals[Math.min(at, deals.length - 1)];
  const site = d.source && /^https?:\/\//i.test(d.source) ? d.source : null;
  // Flip the card over to deal `next`: it turns edge-on, the next deal is put
  // on it, and it turns the rest of the way flat (dir 1 = forward, to the left).
  const flip = (next: number, dir: 1 | -1) => {
    const n = ((next % deals.length) + deals.length) % deals.length;
    if (n === at || turning.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setAt(n); setRot(0); return; }
    turning.current = true;
    setEasing(true);
    setRot(dir * -90);
    setTimeout(() => {
      setAt(n);
      setEasing(false);
      setRot(dir * 90);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        setEasing(true);
        setRot(0);
        setTimeout(() => { setEasing(false); turning.current = false; }, 200);
      }));
    }, 170);
  };
  // Swipe the deal sideways: the card tilts with the finger, then flips (or settles back).
  const swipeProps = many ? {
    onPointerDown: (e: React.PointerEvent) => { if (!turning.current) swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId, side: false }; },
    onPointerMove: (e: React.PointerEvent) => {
      const s = swipe.current;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x;
      if (!s.side && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - s.y)) s.side = true;
      if (s.side) { setEasing(false); setRot(Math.max(-35, Math.min(35, dx * 0.22))); }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const s = swipe.current;
      swipe.current = null;
      if (!s?.side) return;
      const dx = e.clientX - s.x;
      if (dx < -45) flip(at + 1, 1);
      else if (dx > 45) flip(at - 1, -1);
      else { setEasing(true); setRot(0); setTimeout(() => setEasing(false), 200); }
    },
    onPointerCancel: () => { swipe.current = null; setEasing(true); setRot(0); },
    style: { touchAction: "pan-y" } as React.CSSProperties,
  } : {};
  return (
    <div className={`relative h-full ${many ? "pt-3" : ""}`} style={many ? { perspective: 1100 } : undefined}>
      {/* The rest of the deck, peeking out above. */}
      {many && <span aria-hidden className="absolute inset-x-5 top-0 h-10 rounded-t-[20px] border border-b-0 border-fm-line-dim bg-fm-canvas" />}
      {deals.length > 2 && <span aria-hidden className="absolute inset-x-2.5 top-1.5 h-10 rounded-t-[20px] border border-b-0 border-fm-line-dim bg-fm-canvas" />}
      <section
        className="relative flex h-full flex-col gap-3 rounded-[20px] border border-fm-line-dim bg-fm-canvas px-4 py-4"
        style={many ? { transform: `rotateY(${rot}deg)`, transition: easing ? "transform 180ms cubic-bezier(.3,.7,.4,1)" : "none", willChange: "transform" } : undefined}
        aria-label={`Deals at ${place}`}
        aria-roledescription={many ? "carousel" : undefined}
      >
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-fm-line-dim" style={{ color: GOLD }}><Tag size={14} aria-hidden /></span>
          <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-fm-ink-2" aria-live="polite">
            {label}{many ? ` · ${at + 1} of ${deals.length}` : ""}{d.expiresAt ? ` · until ${md(d.expiresAt)}` : ""}
          </span>
        </div>
        <b className="truncate font-fm-serif text-[30px] font-normal leading-[1.1] text-fm-ink">{place}</b>
        {/* Every deal in the same spot (only the current one shows), so the card keeps the tallest one's height as it flips. */}
        <div className="grid select-none" {...swipeProps}>
          {deals.map((x, i) => (
            <div key={x.id} className={`col-start-1 row-start-1 flex flex-col gap-1.5 ${i === at ? "" : "invisible"}`} aria-hidden={i !== at}>
              <span className="line-clamp-2 text-[16px] leading-snug text-fm-ink first-letter:uppercase">{x.text}</span>
              {x.detail && <span className="line-clamp-3 text-[14px] leading-snug text-fm-ink-2">{x.detail}</span>}
            </div>
          ))}
        </div>
        {(onPlanHere || site) && (
          <div className="mt-auto flex flex-col gap-2 pt-1">
            {onPlanHere && <button type="button" onClick={() => onPlanHere(place, d)} className={cta} style={{ background: GOLD }}>Plan this deal</button>}
            {site && (onPlanHere
              ? <a href={site} target="_blank" rel="noreferrer" className="flex h-11 w-full items-center justify-center rounded-full border border-fm-line-dim text-[15px] font-semibold text-fm-ink">See the deal</a>
              : <a href={site} target="_blank" rel="noreferrer" className={cta} style={{ background: GOLD }}>See the deal</a>)}
          </div>
        )}
        {many && (
          <div className="-mb-1 flex items-center justify-center gap-1">
            {deals.map((x, i) => (
              <button key={x.id} type="button" onClick={() => flip(i, i > at ? 1 : -1)} aria-label={`Deal ${i + 1} of ${deals.length}`} aria-current={i === at} className="flex h-5 w-5 items-center justify-center">
                <span className="block h-1 rounded-full transition-all" style={{ width: i === at ? 14 : 5, background: i === at ? GOLD : "rgba(245,200,76,0.35)" }} />
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

type CardProps = Omit<Parameters<typeof CrewVenueOfferCard>[0], "offer">;

/**
 * The crew's deals: the offers a place agreed with Leaf first (newest first),
 * then the standard deals at places in the book. One shows as a single card;
 * several sit side by side to swipe through, with dots for where you are.
 * Each leaves when it ends or its place leaves the book (the server drops it).
 */
export function CrewVenueOffers({ offers, deals = [], dealLabel, onPlanHere, ...card }: {
  offers: CrewVenueOffer[]; deals?: CrewPlaceDeal[];
  /** Over a standard deal's card (a party says "one of your spots"). */
  dealLabel?: string;
  /** Plan this deal: Add a plan filled in from it. Left out where a plan can't be added. */
  onPlanHere?: (place: string, deal?: CrewPlaceDeal) => void;
} & CardProps) {
  const row = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [all, setAll] = useState(false);
  const plan = onPlanHere && ((place: string, deal?: CrewPlaceDeal) => { setAll(false); onPlanHere(place, deal); });
  // One card per place, its deals inside (in the order they came). The places
  // come in a random order each time the page loads, so every place gets its turn
  // in the first six (the offers sent to the crew stay first).
  const [seed] = useState(() => Math.random());
  const rank = (place: string) => {
    let h = Math.floor(seed * 2 ** 31);
    for (let i = 0; i < place.length; i += 1) h = Math.imul(h ^ place.charCodeAt(i), 2654435761) >>> 0;
    return h;
  };
  const places = [...deals.reduce((m, d) => m.set(d.place, [...(m.get(d.place) || []), d]), new Map<string, CrewPlaceDeal[]>())]
    .sort(([a], [b]) => rank(a) - rank(b));
  const dealSlides = places.map(([place, list]) => ({
    key: `d:${place}`, place, node: <CrewPlaceDealsCard place={place} deals={list} label={dealLabel} onPlanHere={plan} />,
  }));
  // The row holds 6 places at most; See all deals lists every one.
  const slides = [
    ...offers.map((o, i) => ({ key: `o:${o.id || `${o.place}:${i}`}`, place: o.place, node: <CrewVenueOfferCard offer={o} {...card} /> })),
    ...dealSlides.slice(0, MAX_PLACES),
  ];
  const more = dealSlides.length > MAX_PLACES;
  const allSheet = all && (
    <Sheet02 title="All deals" sub={`At ${places.length} places in your book`} onClose={() => setAll(false)}>
      <div className="flex flex-col gap-3">{dealSlides.map((s) => <div key={s.key}>{s.node}</div>)}</div>
    </Sheet02>
  );
  const seeAll = more && (
    <button type="button" onClick={() => setAll(true)} className="self-center text-[13px] font-semibold underline underline-offset-2" style={{ color: GOLD }}>
      See all deals ({places.length} places)
    </button>
  );
  if (!slides.length) return null;
  if (slides.length === 1) return <>{slides[0].node}{seeAll}{allSheet}</>;
  const onScroll = () => {
    const el = row.current;
    if (!el) return;
    // The card whose middle is nearest the row's middle.
    const mid = el.scrollLeft + el.clientWidth / 2;
    let best = 0;
    for (let i = 0; i < el.children.length; i += 1) {
      const c = el.children[i] as HTMLElement;
      const b = el.children[best] as HTMLElement;
      if (Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid) < Math.abs(b.offsetLeft + b.offsetWidth / 2 - mid)) best = i;
    }
    setAt(best);
  };
  const go = (i: number) => {
    const el = row.current;
    const c = el?.children[i] as HTMLElement | undefined;
    if (el && c) el.scrollTo({ left: c.offsetLeft - (el.clientWidth - c.offsetWidth) / 2, behavior: "smooth" });
  };
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={`Deals for your crew at ${slides.length} places`} aria-roledescription="carousel">
      <div ref={row} onScroll={onScroll} className="relative flex snap-x snap-mandatory items-stretch gap-3 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {slides.map((s, i) => (
          <div key={s.key} className="w-[88%] shrink-0 snap-center sm:w-[70%]" role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${slides.length}`}>
            {s.node}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-center gap-1.5">
        {slides.map((s, i) => (
          <button key={s.key} type="button" onClick={() => go(i)} aria-label={`${i + 1} of ${slides.length}: ${s.place}`} aria-current={i === at} className="flex h-6 w-6 items-center justify-center">
            <span className="block h-1.5 rounded-full transition-all" style={{ width: i === at ? 18 : 6, background: i === at ? GOLD : "rgba(245,200,76,0.35)" }} />
          </button>
        ))}
      </div>
      {seeAll}
      {allSheet}
    </section>
  );
}

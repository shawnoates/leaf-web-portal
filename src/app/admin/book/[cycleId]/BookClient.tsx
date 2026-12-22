"use client";

import { useEffect, useState } from "react";
import Parse from "@/lib/parse-client";
import { confirmDialog } from "@/lib/confirm-dialog";

type Booking = {
  cycleId: string;
  crewName: string;
  state: string;
  partySize: number | null;
  venue: { name: string; address: string | null; bookingLink: string | null } | null;
  when: string | null;
  date: string | null;
  time: string | null;
  host: { name: string | null; phone: string | null } | null;
  requestedAt: string | { iso: string } | null;
  callingAt: string | { iso: string } | null;
  bookedAt: string | { iso: string } | null;
  bookedUnder: string | null;
  failed: { note: string | null; venue: string | null } | null;
  cancelReason: string | null;
  moments?: Moment[];
};

/** Make it a moment: extras guests paid Leaf for (crew-moments.js). */
type Moment = {
  id: string; label: string; emoji: string; atLabel: string | null; cents: number; costCents: number;
  status: "paid" | "setup" | "failed" | "cancelled"; surprise: boolean;
  orderedBy: { name: string | null; phone: string | null } | null;
  setupNote: string | null; failedNote: string | null;
  gift?: boolean; giftNote?: string | null;
  // How a gift was priced at checkout: the shop Leaf quoted from, and the parts (never shown to guests).
  giftPricing?: { itemCents: number; courierCents: number; feeCents: number; live: boolean; shop: { name: string | null; address: string; phone: string | null; miles: number } | null } | null;
  giftCard?: { amountCents: number; link: string | null; sentAt: string | { iso: string } | null } | null;
};

const usd = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;

/** One ordered extra: set it up with the place (or book the photographer), or refund it. */
function MomentRow({ m, busy, act, cycleId, s }: { m: Moment; busy: boolean; act: (fn: string, params: Record<string, unknown>, message: string) => Promise<void>; cycleId: string; s: string }) {
  const [note, setNote] = useState("");
  // A gift: DoorDash Drive's live price from the shop to the party.
  const [shop, setShop] = useState(m.giftPricing?.shop?.address || "");
  const [quote, setQuote] = useState<string | null>(null);
  const [cardLink, setCardLink] = useState("");
  const getQuote = async () => {
    setQuote("Asking DoorDash…");
    try {
      const q = (await Parse.Cloud.run("adminCourierQuote", { cycleId, s, id: m.id, pickupAddress: shop.trim() })) as { feeCents: number; pickupAt: string | null; dropoffAt: string | null };
      const t = (v: string | null) => (v ? new Date(v).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "?");
      setQuote(`DoorDash: ${usd(q.feeCents)} · pickup ~${t(q.pickupAt)}, drop-off ~${t(q.dropoffAt)}. Good for about 5 minutes.`);
    } catch (e) {
      setQuote((e as Error).message);
    }
  };
  const photo = m.label.startsWith("Photographer");
  const giftLabel = m.gift ? "Bought, wrapped and sent" : null;
  const done = m.status === "setup" ? `Set up${m.setupNote ? `: ${m.setupNote}` : ""}` : m.status === "failed" ? `Refunded${m.failedNote ? `: ${m.failedNote}` : ""}` : m.status === "cancelled" ? "Cancelled by the guest, refunded" : null;
  return (
    <div className="rounded-xl border border-white/10 p-3 text-sm">
      <div className="flex items-start gap-3">
        <span className="text-xl" aria-hidden>{m.emoji}</span>
        <div className="flex-1">
          <p className="font-semibold">{m.label}{m.atLabel ? ` · ${m.atLabel}` : ""}{m.surprise ? " · surprise" : ""}</p>
          <p className="text-white/60">
            {usd(m.cents)} paid · pay the place ~{usd(m.costCents)} · by {m.orderedBy?.name || "a guest"}
            {m.orderedBy?.phone && <> · <a className="underline" href={`tel:${m.orderedBy.phone}`}>{m.orderedBy.phone}</a></>}
          </p>
        </div>
      </div>
      {m.giftPricing && (
        <p className="mt-2 text-white/60">
          Priced from {m.giftPricing.shop ? <><b className="text-white">{m.giftPricing.shop.name || "a shop"}</b>, {m.giftPricing.shop.address} ({m.giftPricing.shop.miles} mi){m.giftPricing.shop.phone && <> · <a className="underline" href={`tel:${m.giftPricing.shop.phone}`}>{m.giftPricing.shop.phone}</a></>}</> : "no shop nearby in Leaf's places"}
          {" · "}gift {usd(m.giftPricing.itemCents)} + courier {usd(m.giftPricing.courierCents)}{m.giftPricing.live ? "" : " (estimate, no live quote)"} + Leaf {usd(m.giftPricing.feeCents)}
        </p>
      )}
      {m.giftCard && (
        <div className="mt-2 flex flex-col gap-1">
          {m.giftCard.sentAt ? (
            <p className="text-emerald-300">Texted to the birthday person: <a className="underline break-all" href={m.giftCard.link || "#"} target="_blank" rel="noreferrer">{m.giftCard.link}</a></p>
          ) : (
            <>
              <p className="text-white/60">Make a {usd(m.giftCard.amountCents)} card in Giftbit, paste its claim link, and press send when the party starts.</p>
              <div className="flex gap-2">
                <input value={cardLink} onChange={(e) => setCardLink(e.target.value)} placeholder="https://… (the gift card link)"
                  className="flex-1 rounded-xl bg-white/10 px-3 py-2 text-white outline-none focus:ring-2 focus:ring-emerald-400" />
                <button disabled={busy || !/^https:\/\//.test(cardLink.trim())} onClick={() => act("adminMomentSendGiftCard", { id: m.id, link: cardLink.trim() }, "Texted the gift card to the birthday person.")}
                  className="rounded-full bg-emerald-400 px-3 font-semibold text-black disabled:opacity-50">Text it to them</button>
              </div>
            </>
          )}
        </div>
      )}
      {m.gift && m.giftNote && <p className="mt-2 rounded-lg bg-white/5 px-3 py-2 italic">Tag: &ldquo;{m.giftNote}&rdquo;</p>}
      {m.gift && !done && (
        <div className="mt-2 flex flex-col gap-1">
          <div className="flex gap-2">
            <input value={shop} onChange={(e) => setShop(e.target.value)} maxLength={200} placeholder="Shop's address (for a courier price)"
              className="flex-1 rounded-xl bg-white/10 px-3 py-2 text-white outline-none focus:ring-2 focus:ring-emerald-400" />
            <button disabled={shop.trim().length < 6} onClick={getQuote} className="rounded-full border border-white/20 px-3 text-white/80 disabled:opacity-50">Get DoorDash price</button>
          </div>
          {quote && <p className="text-white/70">{quote}</p>}
        </div>
      )}
      {done ? <p className={`mt-2 ${m.status === "setup" ? "text-emerald-300" : "text-white/60"}`}>{done}</p> : (
        <div className="mt-3 flex flex-col gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200}
            className="w-full rounded-xl bg-white/10 px-3 py-2 text-white outline-none focus:ring-2 focus:ring-emerald-400"
            placeholder={photo ? "Photographer's name and phone (or why it can't happen)" : "Note (optional; for a refund, the guest sees it)"} />
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => act("adminMomentSetUp", { id: m.id, note: note.trim() }, `${m.label}: set up.`)} className="flex-1 rounded-full bg-emerald-400 py-2 font-semibold text-black disabled:opacity-50">
              {giftLabel || (photo ? "Photographer booked" : "Set up with the place")}
            </button>
            <button disabled={busy} onClick={async () => { if (await confirmDialog(`Refund ${usd(m.cents)} for ${m.label}?`, { yes: "Refund", danger: true })) void act("adminMomentFailed", { id: m.id, note: note.trim() }, `${m.label}: refunded, and they were told.`); }} className="flex-1 rounded-full border border-white/20 py-2 text-white/80 disabled:opacity-50">
              Couldn&rsquo;t do it (refund)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}


/** Where this party's booking stands, for Leaf's team. */
function status(b: Booking): { text: string; tone: "todo" | "done" | "off" } {
  if (b.state === "cancelled") return { text: "Called off. Cancel the reservation if you made one.", tone: "off" };
  if (b.state === "booked") return { text: `Booked${b.bookedUnder ? ` under ${b.bookedUnder}` : ""}.`, tone: "done" };
  if (b.state === "done") return { text: "The night's over.", tone: "off" };
  if (b.state === "locked" && b.requestedAt && b.callingAt) return { text: "You're calling. Mark it booked, or say you couldn't.", tone: "todo" };
  if (b.state === "locked" && b.requestedAt) return { text: "Waiting on you to book it.", tone: "todo" };
  if (b.failed) return { text: `You said you couldn't book it${b.failed.note ? `: ${b.failed.note}` : "."} The host has it now.`, tone: "off" };
  return { text: "The host took the booking back. Nothing to do.", tone: "off" };
}

export default function BookClient({ cycleId, s }: { cycleId: string; s: string }) {
  const [b, setB] = useState<Booking | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [under, setUnder] = useState("");
  const [failing, setFailing] = useState(false);
  const [note, setNote] = useState("");

  const load = () =>
    Parse.Cloud.run("adminCrewBooking", { cycleId, s })
      .then((r: unknown) => {
        const x = r as Booking;
        setB(x);
        setUnder((u) => u || (x.host?.name || "").split(" ")[0]);
      })
      .catch((e: Error) => setErr(e.message));

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycleId, s]);

  async function act(fn: string, params: Record<string, unknown>, message: string) {
    setBusy(true);
    setErr(null);
    try {
      const r = (await Parse.Cloud.run(fn, { cycleId, s, ...params })) as { already?: boolean };
      setDone(r.already ? "That was already done." : message);
      setFailing(false);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const row = (k: string, v: React.ReactNode) =>
    v ? (
      <div className="flex gap-3 py-2 border-b border-white/10">
        <span className="w-24 shrink-0 text-white/50">{k}</span>
        <span className="text-white">{v}</span>
      </div>
    ) : null;

  const st = b ? status(b) : null;
  const open = b?.state === "locked" && !!b.requestedAt;

  return (
    <main className="min-h-screen bg-[#0f1411] text-white px-5 py-10">
      <div className="mx-auto max-w-md">
        <h1 className="text-2xl font-semibold mb-6">Book this party</h1>
        {err && <p className="text-red-400 mb-4">{err}</p>}
        {!b && !err && <p className="text-white/60">Loading…</p>}
        {b && st && (
          <>
            <p className={`mb-4 rounded-xl px-4 py-3 text-sm ${st.tone === "todo" ? "bg-amber-400/15 text-amber-200" : st.tone === "done" ? "bg-emerald-400/15 text-emerald-200" : "bg-white/10 text-white/70"}`}>
              {st.text}
            </p>
            <div className="mb-6 text-sm">
              {row("Party", b.crewName)}
              {row("Size", b.partySize ? `${b.partySize} people` : null)}
              {row("When", b.when ?? [b.date, b.time].filter(Boolean).join(" "))}
              {row("Place", b.venue?.name)}
              {row("Address", b.venue?.address)}
              {row("Book at", b.venue?.bookingLink ? <a className="underline break-all" href={b.venue.bookingLink} target="_blank" rel="noreferrer">{b.venue.bookingLink}</a> : null)}
              {row("Host", b.host?.name)}
              {row("Phone", b.host?.phone ? <a className="underline" href={`tel:${b.host.phone}`}>{b.host.phone}</a> : null)}
            </div>
            {done && <p className="text-emerald-400 mb-4">{done}</p>}
            {open && !failing && (
              <div className="flex flex-col gap-3">
                {!b.callingAt && (
                  // The host's progress bar moves to "Calling" (only they see it).
                  <button
                    onClick={() => act("adminLeafBookingCalling", {}, "The host's page now shows Leaf is calling.")}
                    disabled={busy}
                    className="w-full rounded-full border border-emerald-400 py-3 font-semibold text-emerald-300 disabled:opacity-50"
                  >
                    Calling now
                  </button>
                )}
                <label className="text-sm text-white/60">
                  Booked under
                  <input
                    value={under}
                    onChange={(e) => setUnder(e.target.value)}
                    maxLength={40}
                    className="mt-1 w-full rounded-xl bg-white/10 px-3 py-2.5 text-white outline-none focus:ring-2 focus:ring-emerald-400"
                    placeholder="The name on the reservation"
                  />
                </label>
                <button
                  onClick={() => act("adminMarkCrewBooked", { under: under.trim() }, "Marked booked. The host and everyone going heard it's on.")}
                  disabled={busy || !under.trim()}
                  className="w-full rounded-full bg-emerald-400 text-black font-semibold py-3 disabled:opacity-50"
                >
                  {busy ? "Saving…" : "Mark booked"}
                </button>
                <button onClick={() => setFailing(true)} disabled={busy} className="w-full rounded-full border border-white/20 py-3 text-white/80 disabled:opacity-50">
                  Couldn&rsquo;t book it
                </button>
              </div>
            )}
            {(b.moments || []).length > 0 && (
              <div className="mt-8 flex flex-col gap-2">
                <h2 className="text-lg font-semibold">Moments</h2>
                <p className="text-sm text-white/60">Paid extras for this night. Set each one up with the place, or refund it.</p>
                {b.moments!.map((m) => <MomentRow key={m.id} m={m} busy={busy} act={act} cycleId={cycleId} s={s} />)}
              </div>
            )}
            {open && failing && (
              <div className="flex flex-col gap-3">
                <label className="text-sm text-white/60">
                  What happened? The host gets this in a text.
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={200}
                    rows={3}
                    className="mt-1 w-full rounded-xl bg-white/10 px-3 py-2.5 text-white outline-none focus:ring-2 focus:ring-emerald-400"
                    placeholder="Full at 7. They can do 9pm, or 8 people max."
                  />
                </label>
                <button
                  onClick={() => act("adminLeafBookingFailed", { note: note.trim() }, "Sent. The host knows, and the booking is theirs again.")}
                  disabled={busy}
                  className="w-full rounded-full bg-amber-400 text-black font-semibold py-3 disabled:opacity-50"
                >
                  {busy ? "Sending…" : "Tell the host"}
                </button>
                <button onClick={() => setFailing(false)} disabled={busy} className="w-full py-2 text-sm text-white/60">
                  Back
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}

"use client";

import { useEffect, useState } from "react";
import Parse from "@/lib/parse-client";
import LeafSignIn from "@/components/LeafSignIn";

type Order = {
  id: string; key: string; label: string; emoji: string; status: "paid" | "setup" | "failed" | "cancelled";
  cents: number; costCents: number; gift: boolean; giftCard: boolean; at: string | null; paidAt: string | null;
  setupNote: string | null; failedNote: string | null;
  giftPricing: { itemCents: number; courierCents: number; feeCents: number; live: boolean; shop: { name: string | null; address: string; miles: number } | null } | null;
  orderedBy: { name: string | null; phone: string | null } | null;
  crewName: string | null;
  party: { cycleId: string; venue: string | null; startsAt: string | null; state: string } | null;
  bookPath: string | null;
};

const usd = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "No date");
const STATUS: Record<Order["status"], string> = { paid: "To set up", setup: "Set up", failed: "Refunded", cancelled: "Cancelled" };

function Row({ o }: { o: Order }) {
  const days = o.party?.startsAt ? Math.ceil((new Date(o.party.startsAt).getTime() - Date.now()) / 86400000) : null;
  const urgent = o.status === "paid" && days !== null && days <= 2;
  return (
    <a href={o.bookPath || "#"} className="block rounded-xl border border-white/10 p-3 text-sm hover:bg-white/5">
      <div className="flex items-start gap-3">
        <span className="text-xl" aria-hidden>{o.emoji}</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{o.label}{o.at ? ` · ${o.at}` : ""} <span className="font-normal text-white/60">· {usd(o.cents)}</span></p>
          <p className="text-white/60">
            {o.party?.venue || "No place"} · {when(o.party?.startsAt ?? null)}
            {days !== null && o.status === "paid" && <span className={urgent ? "text-amber-300" : ""}> ({days <= 0 ? "today or past" : `in ${days} day${days === 1 ? "" : "s"}`})</span>}
          </p>
          <p className="text-white/60">{o.crewName || "A crew"} · by {o.orderedBy?.name || "a guest"}{o.orderedBy?.phone ? ` · ${o.orderedBy.phone}` : ""}</p>
          {o.giftPricing && (
            <p className="text-white/50">
              {o.giftPricing.shop ? `${o.giftPricing.shop.name || "Shop"}, ${o.giftPricing.shop.miles} mi` : "No shop found"} · gift {usd(o.giftPricing.itemCents)} + courier {usd(o.giftPricing.courierCents)}{o.giftPricing.live ? "" : " (est.)"} + Leaf {usd(o.giftPricing.feeCents)}
            </p>
          )}
          {(o.setupNote || o.failedNote) && <p className="text-white/50">{o.setupNote || o.failedNote}</p>}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${o.status === "paid" ? "bg-emerald-400 text-black" : "bg-white/10 text-white/70"}`}>{STATUS[o.status]}</span>
      </div>
    </a>
  );
}

export default function OrdersClient() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [data, setData] = useState<{ todo: Order[]; done: Order[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setErr(null);
    Parse.Cloud.run("adminMomentOrders", {})
      .then((r: unknown) => setData(r as { todo: Order[]; done: Order[] }))
      .catch((e: Error) => setErr(e.message));
  };
  useEffect(() => {
    const on = Boolean(Parse.User.current());
    setSignedIn(on);
    if (on) load();
  }, []);

  return (
    <main className="min-h-screen bg-black px-4 py-8 text-white">
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <div className="flex items-baseline justify-between">
          <h1 className="text-2xl font-semibold">Orders</h1>
          {signedIn && <button onClick={load} className="text-sm text-white/60 underline">Refresh</button>}
        </div>
        {signedIn === false && (
          <div className="rounded-2xl bg-white p-4">
            <LeafSignIn firstMethod="phone" ignoreExistingSession={false} onSignedIn={() => { setSignedIn(true); load(); }} />
          </div>
        )}
        {err && <p className="text-red-400">{err}</p>}
        {data && (
          <>
            <h2 className="mt-2 text-sm font-semibold uppercase tracking-wide text-white/60">To set up ({data.todo.length}), soonest party first</h2>
            {data.todo.length ? data.todo.map((o) => <Row key={o.id} o={o} />) : <p className="text-white/50">Nothing waiting.</p>}
            <h2 className="mt-4 text-sm font-semibold uppercase tracking-wide text-white/60">Last 30 days</h2>
            {data.done.length ? data.done.map((o) => <Row key={o.id} o={o} />) : <p className="text-white/50">None yet.</p>}
          </>
        )}
        {signedIn && !data && !err && <p className="text-white/50">Loading…</p>}
      </div>
    </main>
  );
}

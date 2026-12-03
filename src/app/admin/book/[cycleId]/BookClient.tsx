"use client";

import { useEffect, useState } from "react";
import Parse from "@/lib/parse-client";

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
  requestedAt: string | null;
  bookedAt: string | null;
};

export default function BookClient({ cycleId, s }: { cycleId: string; s: string }) {
  const [b, setB] = useState<Booking | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    Parse.Cloud.run("adminCrewBooking", { cycleId, s })
      .then((r: unknown) => setB(r as Booking))
      .catch((e: Error) => setErr(e.message));
  }, [cycleId, s]);

  async function markBooked() {
    setBusy(true);
    try {
      const r = (await Parse.Cloud.run("adminMarkCrewBooked", { cycleId, s })) as { booked: boolean; already?: boolean };
      setDone(r.already ? "It was already marked booked." : "Marked booked. The party heard it's on.");
      setB((x) => (x ? { ...x, state: "booked", bookedAt: new Date().toISOString() } : x));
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

  return (
    <main className="min-h-screen bg-[#0f1411] text-white px-5 py-10">
      <div className="mx-auto max-w-md">
        <h1 className="text-2xl font-semibold mb-6">Book this party</h1>
        {err && <p className="text-red-400 mb-4">{err}</p>}
        {!b && !err && <p className="text-white/60">Loading…</p>}
        {b && (
          <>
            <div className="mb-6 text-sm">
              {row("Party", b.crewName)}
              {row("Size", b.partySize ? `${b.partySize} people` : null)}
              {row("When", b.when ?? [b.date, b.time].filter(Boolean).join(" "))}
              {row("Place", b.venue?.name)}
              {row("Address", b.venue?.address)}
              {row("Book at", b.venue?.bookingLink ? <a className="underline" href={b.venue.bookingLink} target="_blank" rel="noreferrer">{b.venue.bookingLink}</a> : null)}
              {row("Host", b.host?.name)}
              {row("Phone", b.host?.phone ? <a className="underline" href={`tel:${b.host.phone}`}>{b.host.phone}</a> : null)}
              {row("State", b.state)}
            </div>
            {done && <p className="text-emerald-400 mb-4">{done}</p>}
            {b.bookedAt || b.state === "booked" ? (
              <p className="text-white/60">Booked.</p>
            ) : (
              <button
                onClick={markBooked}
                disabled={busy}
                className="w-full rounded-full bg-emerald-400 text-black font-semibold py-3 disabled:opacity-50"
              >
                {busy ? "Marking…" : "Mark booked"}
              </button>
            )}
          </>
        )}
      </div>
    </main>
  );
}

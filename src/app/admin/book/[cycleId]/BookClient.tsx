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
  requestedAt: string | { iso: string } | null;
  callingAt: string | { iso: string } | null;
  bookedAt: string | { iso: string } | null;
  bookedUnder: string | null;
  failed: { note: string | null; venue: string | null } | null;
  cancelReason: string | null;
};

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

"use client";

/**
 * "An idea for you" on the host board.
 *
 * Leaf pitched this host a plan built around what they are good at (a Plan
 * Kit, sent at the top of their board email). The plan is already written, so
 * saying yes is only picking a night. That goes in as an ordinary pitch
 * (submitHostPitch with the kit's id): Leaf finds the venue and sends the
 * usual offer, which the host accepts or declines.
 */

import { useEffect, useRef, useState } from "react";
import Parse from "@/lib/parse-client";
import type { Pitch, PitchOption } from "./PitchSection";

export type KitPitch = {
  kitId: string;
  title: string;
  hook: string;
  description: string;
  /** The pitch as Leaf wrote it for this host. */
  text: string;
  durationMinutes: number | null;
  /** Where it can run. Empty when no calendar is open to this host. */
  options: PitchOption[];
};

const btnPrimary =
  "rounded-lg bg-leaf-800 px-4 py-2.5 text-[15px] font-medium text-white " +
  "transition-colors hover:bg-leaf-900 disabled:opacity-50";
const inputClass =
  "w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-[16px] " +
  "text-leaf-900 placeholder:text-zinc-400 outline-none " +
  "focus:border-leaf-600 focus:ring-2 focus:ring-leaf-600/20";
const labelClass = "block text-[14px] font-medium text-leaf-900";

/** YYYY-MM-DD for today + n days, in the host's own timezone (for the date picker's bounds). */
function dayFromNow(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function lengthLabel(minutes: number | null) {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} ${h === 1 ? "hour" : "hours"}` : null, m ? `${m} minutes` : null].filter(Boolean).join(" ");
}

function KitCard({
  kit,
  token,
  busyHosting,
  focused,
  onChanged,
}: {
  kit: KitPitch;
  token: string;
  busyHosting: boolean;
  focused: boolean;
  onChanged: () => Promise<void>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [calendarId, setCalendarId] = useState(kit.options[0]?.calendarId ?? "");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("19:00");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The email's link names this kit: bring it into view once the board is in.
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focused]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      (await Parse.Cloud.run("submitHostPitch", {
        token,
        kitId: kit.kitId,
        calendarId,
        title: kit.title,
        description: kit.description,
        date,
        time,
        note,
      })) as { pitch: Pitch };
      // The kit leaves this list and shows under "Your pitches".
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send that. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const length = lengthLabel(kit.durationMinutes);

  return (
    <div ref={ref} className="scroll-mt-6 rounded-2xl border-2 border-leaf-700 bg-leaf-50/60 p-5">
      <p className="text-[13px] font-semibold uppercase tracking-wide text-leaf-800">An idea for you</p>
      <h2 className="mt-1 text-xl font-semibold text-leaf-900">{kit.title}</h2>
      <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-zinc-800">{kit.text || kit.description}</p>
      {length && <p className="mt-2 text-[14px] text-zinc-600">About {length}.</p>}

      {busyHosting ? (
        <p className="mt-4 text-[15px] text-zinc-700">
          You can pick a night for this once the plan you are hosting is over.
        </p>
      ) : kit.options.length === 0 ? (
        <p className="mt-4 text-[15px] text-zinc-700">
          Interested? Reply to the email this came in and we&apos;ll sort out where and when.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
          <p className="text-[15px] text-zinc-700 sm:col-span-2">
            If you&apos;re up for it, pick a night. We find the venue and email you an offer at our usual
            rate, which you can still say no to.
          </p>
          {kit.options.length > 1 && (
            <label className="sm:col-span-2">
              <span className={labelClass}>Neighborhood</span>
              <select className={`${inputClass} mt-1`} value={calendarId} onChange={(e) => setCalendarId(e.target.value)}>
                {kit.options.map((o) => (
                  <option key={o.calendarId} value={o.calendarId}>
                    {o.neighborhoodName}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span className={labelClass}>Date</span>
            <input
              type="date"
              className={`${inputClass} mt-1`}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              min={dayFromNow(10)}
              max={dayFromNow(60)}
              required
            />
            <span className="mt-1 block text-[13px] text-zinc-500">
              10 to 60 days from now
              {kit.options.length === 1 ? `, in ${kit.options[0].neighborhoodName}` : ""}
            </span>
          </label>
          <label>
            <span className={labelClass}>Start time</span>
            <input type="time" className={`${inputClass} mt-1`} value={time} onChange={(e) => setTime(e.target.value)} required />
          </label>
          <label className="sm:col-span-2">
            <span className={labelClass}>
              Anything you&apos;d change, or we should know <span className="font-normal text-zinc-500">(optional)</span>
            </span>
            <textarea className={`${inputClass} mt-1`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </label>
          {error && <p className="text-[14px] text-red-700 sm:col-span-2">{error}</p>}
          <div className="sm:col-span-2">
            <button type="submit" className={btnPrimary} disabled={busy}>
              {busy ? "Sending…" : "I'm in for this night"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function KitPitches({
  token,
  kits,
  busyHosting,
  focusKitId,
  onChanged,
}: {
  token: string;
  kits: KitPitch[];
  busyHosting: boolean;
  /** The kit the email's link named, if any. */
  focusKitId: string | null;
  onChanged: () => Promise<void>;
}) {
  if (kits.length === 0) return null;
  return (
    <section className="mb-8 grid gap-4">
      {kits.map((kit) => (
        <KitCard
          key={kit.kitId}
          kit={kit}
          token={token}
          busyHosting={busyHosting}
          focused={kit.kitId === focusKitId}
          onChanged={onChanged}
        />
      ))}
    </section>
  );
}

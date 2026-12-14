"use client";

/**
 * A far-off party (first night more than FAR_PARTY_DAYS out): instead of
 * "send the link now", the planner leaves their friends' numbers and Leaf
 * texts the invites four weeks before (holdPartyInvites on the server).
 * Dec 13, 2026: most ad parties were 2–12 months out and the link never went
 * anywhere.
 */
import { useState } from "react";
import { Check, Plus, X } from "lucide-react";
import Parse from "@/lib/parse-client";
import { prettyPhone } from "@/lib/birthday";

export const FAR_PARTY_DAYS = 42;
const HELD_INVITE_DAYS_BEFORE = 28;

/** The day Leaf sends held invites: four weeks before the first night ('YYYY-MM-DD'). */
export function heldSendOn(firstNight: string): Date {
  const d = new Date(`${firstNight}T12:00:00`);
  d.setDate(d.getDate() - HELD_INVITE_DAYS_BEFORE);
  return d;
}

export const sendOnLabel = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

const digitsOf = (v: string) => v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

export default function HoldInvites({ crewId, firstNight, onHeld }: { crewId: string; firstNight: string; onHeld: (count: number) => void }) {
  const [phones, setPhones] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [held, setHeld] = useState<number | null>(null);
  const when = sendOnLabel(heldSendOn(firstNight));
  const typed = digitsOf(draft);
  const count = phones.length + (typed.length === 10 && !phones.includes(typed) ? 1 : 0);

  const add = () => {
    const d = digitsOf(draft);
    if (d.length !== 10) { setError("Enter a 10-digit number."); return; }
    if (!phones.includes(d)) setPhones([...phones, d]);
    setDraft("");
    setError("");
  };

  const save = async () => {
    // A number typed but not added yet counts too.
    const d = digitsOf(draft);
    const list = d.length === 10 && !phones.includes(d) ? [...phones, d] : phones;
    if (!list.length) { setError("Add at least one number."); return; }
    setBusy(true); setError("");
    try {
      const r = (await Parse.Cloud.run("holdPartyInvites", { crewId, phones: list.map((p) => `+1${p}`) })) as { held: number };
      setHeld(r.held);
      setPhones(list);
      setDraft("");
      onHeld(r.held);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save those numbers.");
    } finally { setBusy(false); }
  };

  if (held !== null) {
    return (
      <p className="m-0 flex items-start gap-2 text-[14px] leading-snug text-fm-ink">
        <Check size={16} className="mt-0.5 shrink-0 text-fm-accent" aria-hidden />
        <span>Leaf texts {held} {held === 1 ? "friend" : "friends"} on {when}, and texts you when they&apos;re out. Nothing goes out before then.</span>
      </p>
    );
  }

  return (
    <form className="flex flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <span className="text-[14px] leading-snug text-fm-ink-2">
        It&apos;s a while off, so you don&apos;t have to send anything today. Add your people&apos;s numbers and Leaf texts them the invite on <b className="text-fm-ink">{when}</b>, four weeks before, when people plan their weekends.
      </span>
      {phones.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {phones.map((p) => (
            <li key={p} className="flex items-center gap-1 rounded-full border border-fm-line bg-fm-canvas py-1 pl-3 pr-1 text-[13px] font-semibold">
              {prettyPhone(p)}
              <button type="button" aria-label={`Remove ${prettyPhone(p)}`} onClick={() => setPhones(phones.filter((x) => x !== p))} className="flex h-6 w-6 items-center justify-center rounded-full text-fm-muted hover:text-fm-ink">
                <X size={13} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          className="h-11 min-w-0 flex-1 rounded-full border border-fm-line bg-fm-canvas px-4 text-[15px] text-fm-ink outline-none placeholder:text-fm-muted focus:border-fm-accent"
          value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) { e.preventDefault(); add(); } }}
          placeholder="Friend's phone number" inputMode="tel" autoComplete="off" aria-label="Friend's phone number"
        />
        <button type="button" onClick={add} disabled={!draft.trim()} className="flex h-11 shrink-0 items-center gap-1 rounded-full border border-fm-line px-4 text-[14px] font-bold text-fm-ink transition hover:bg-fm-surface disabled:opacity-50">
          <Plus size={15} aria-hidden /> Add
        </button>
      </div>
      {error && <p className="m-0 text-[13px] text-red-400">{error}</p>}
      <button type="submit" disabled={busy || !count} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-fm-accent px-6 text-[15px] font-extrabold text-fm-canvas transition hover:brightness-105 disabled:opacity-50">
        {busy ? "Saving…" : `Have Leaf invite ${count > 1 ? `these ${count}` : "them"} on ${heldSendOn(firstNight).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
      </button>
    </form>
  );
}

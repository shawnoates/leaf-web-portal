"use client";

/**
 * /birthday's last screen, "Have Leaf text them": the planner types friends'
 * numbers and Leaf texts each one the invite now (inviteCrewContacts, the same
 * call as the crew page's contact picker). For a planner who'd rather not ask
 * people themself. Numbers Leaf couldn't reach come back to send by hand.
 */
import { useState } from "react";
import { Check, Plus, X } from "lucide-react";
import Parse from "@/lib/parse-client";
import { prettyPhone } from "@/lib/birthday";

const digitsOf = (v: string) => v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

export default function InviteByLeaf({ crewId, onSent }: { crewId: string; onSent: (count: number) => void }) {
  const [phones, setPhones] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ invited: number; unreached: string[] } | null>(null);
  const typed = digitsOf(draft);
  const count = phones.length + (typed.length === 10 && !phones.includes(typed) ? 1 : 0);

  const add = () => {
    if (typed.length !== 10) { setError("Enter a 10-digit number."); return; }
    if (!phones.includes(typed)) setPhones([...phones, typed]);
    setDraft("");
    setError("");
  };

  const send = async () => {
    // A number typed but not added yet counts too.
    const list = typed.length === 10 && !phones.includes(typed) ? [...phones, typed] : phones;
    if (!list.length) { setError("Add at least one number."); return; }
    setBusy(true); setError("");
    try {
      const r = (await Parse.Cloud.run("inviteCrewContacts", { crewId, phones: list.map((p) => `+1${p}`) })) as { invited: number; unreached?: { phone: string }[] };
      const unreached = (r.unreached || []).map((u) => prettyPhone(digitsOf(u.phone)));
      setDone({ invited: r.invited || 0, unreached });
      onSent(r.invited || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send those invites.");
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <p className="m-0 flex items-start gap-2 text-[14px] leading-snug text-fm-ink">
        <Check size={16} className="mt-0.5 shrink-0 text-fm-accent" aria-hidden />
        <span>
          {done.invited ? `Leaf texted ${done.invited} ${done.invited === 1 ? "friend" : "friends"} the invite. You'll hear when they answer.` : "Nobody new to invite there."}
          {done.unreached.length > 0 && <> Leaf couldn&apos;t reach {done.unreached.join(", ")}: send them the link yourself.</>}
        </span>
      </p>
    );
  }

  return (
    <form className="flex flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {phones.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {phones.map((p) => (
            <li key={p} className="flex items-center gap-1 rounded-full bg-fm-canvas py-1 pl-3 pr-1.5 text-[13px] font-semibold">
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
          aria-label="A friend's number" inputMode="tel" autoComplete="off" placeholder="Friend's number"
          className="h-11 min-w-0 flex-1 rounded-full border border-fm-line bg-fm-canvas px-4 text-[15px] text-fm-ink outline-none placeholder:text-fm-muted focus:border-fm-accent"
          value={draft} onChange={(e) => { setDraft(e.target.value); setError(""); }}
        />
        <button type="button" onClick={add} aria-label="Add another number" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-fm-line text-fm-ink transition hover:bg-fm-canvas">
          <Plus size={16} aria-hidden />
        </button>
      </div>
      {error && <p className="m-0 text-[13px] text-fm-danger" role="alert">{error}</p>}
      <button type="submit" disabled={busy || !count} className="flex h-11 items-center justify-center rounded-full bg-fm-ink text-[14px] font-bold text-fm-canvas disabled:opacity-50">
        {busy ? "Sending…" : count ? `Leaf, text ${count === 1 ? "them" : `these ${count}`}` : "Add a number"}
      </button>
      <span className="text-[12px] leading-snug text-fm-muted">Leaf texts each one the invite from Leaf&apos;s number, once. They can reply STOP.</span>
    </form>
  );
}

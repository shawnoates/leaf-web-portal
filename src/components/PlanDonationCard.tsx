"use client";

/**
 * A plan's donation item (server: cloud/plan-donation.js).
 *
 * The host added one thing people can chip in toward, with a few suggested
 * amounts. Anyone looking at the plan can give, going or not, signed in or
 * not: pick an amount, send it straight to the host on Venmo / Cash App /
 * PayPal / Zelle with the gift's LEAF code in the note, then tap "I sent it".
 * The host confirms from their donations page. Leaf never touches the money.
 *
 * A giver with no account is remembered by the gift's key, kept in this
 * browser. Renders nothing when the plan has no donation item, except a
 * one-line way in for the host.
 */

import { useCallback, useEffect, useState } from "react";
import Parse from "@/lib/parse-client";
import { openPayApp, p2pMoney as money } from "@/lib/p2p";

type Method = "venmo" | "cashapp" | "paypal" | "zelle" | "applecash";

interface PayOption {
  method: Method;
  label: string;
  handle: string;
  url: string | null;
  appUrl?: string | null;
  notePrefilled: boolean;
  hint?: string;
  recipientName?: string | null;
}

interface Gift {
  giftId: string;
  status: "unpaid" | "claimed" | "paid";
  amountCents: number;
  ref: string;
  note: string;
  method: Method | null;
  options: PayOption[];
}

interface Donation {
  title: string;
  note: string;
  presetCents: number[];
  minCents: number;
  maxCents: number;
  payeeName: string;
  raisedCents: number;
  givers: number;
  closed: string | null;
}

interface Payload {
  donation: Donation | null;
  mine: Gift[];
  canSetUp: boolean;
  manageUrl: string | null;
}

type Held = { giftId: string; giftKey: string };

const LABELS: Record<Method, string> = { venmo: "Venmo", cashapp: "Cash App", paypal: "PayPal", zelle: "Zelle", applecash: "Apple Cash" };
const storeKey = (planId: string) => `leaf.gifts.${planId}`;

function readHeld(planId: string): Held[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(storeKey(planId)) || "[]");
    return Array.isArray(v) ? v.filter((g) => g && typeof g.giftId === "string" && typeof g.giftKey === "string") : [];
  } catch {
    return [];
  }
}

function writeHeld(planId: string, held: Held[]) {
  try {
    if (held.length) window.localStorage.setItem(storeKey(planId), JSON.stringify(held.slice(-20)));
    else window.localStorage.removeItem(storeKey(planId));
  } catch { /* private mode: the gift still works for this visit */ }
}

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** "12.50" → 1250; anything that isn't a dollar amount → null. */
function centsOf(input: string): number | null {
  const t = input.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(parseFloat(t) * 100);
}

export default function PlanDonationCard({ eventGroupId, name, variant = "give", className = "" }: {
  eventGroupId: string;
  /** The viewer's name when the page already knows it (their RSVP). */
  name?: string;
  /** "host": the dashboard's one line (what's come in, and the way to manage it) instead of the give card. */
  variant?: "give" | "host";
  className?: string;
}) {
  const [data, setData] = useState<Payload | null>(null);
  const [held, setHeld] = useState<Held[]>([]);
  const [pick, setPick] = useState<number | null>(null);
  const [other, setOther] = useState("");
  const [otherOpen, setOtherOpen] = useState(false);
  const [giver, setGiver] = useState(name || "");
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async (keys?: Held[]) => {
    const gifts = keys ?? readHeld(eventGroupId);
    try {
      const r = (await Parse.Cloud.run("getPlanDonation", { eventGroupId, gifts })) as Payload;
      setData(r);
      // Forget keys for gifts that are gone (cancelled, or the item came down).
      const live = new Set((r.mine || []).map((g) => g.giftId));
      const kept = gifts.filter((g) => live.has(g.giftId));
      if (r.donation && kept.length !== gifts.length) writeHeld(eventGroupId, kept);
      setHeld(r.donation ? kept : gifts);
    } catch {
      setData(null);
    }
  }, [eventGroupId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (name) setGiver((g) => g || name); }, [name]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const keyOf = (giftId: string) => held.find((h) => h.giftId === giftId)?.giftKey;

  const run = async (fn: string, params: Record<string, unknown>, done?: string) => {
    setBusy(true);
    setError(null);
    try {
      await Parse.Cloud.run(fn, params);
      if (done) setToast(done);
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!data) return null;
  const d = data.donation;
  if (!d) {
    // Only the host sees anything here: the way to add one.
    return data.canSetUp && data.manageUrl ? (
      <p className={`text-sm text-zinc-500 ${className}`}>
        Raising money for this? <a href={data.manageUrl} className="font-medium text-zinc-900 underline">Add a donation item</a>
      </p>
    ) : null;
  }

  if (variant === "host") {
    return data.manageUrl ? (
      <p className={`text-sm text-zinc-500 ${className}`}>
        <span className="text-zinc-900">{d.title}</span>
        {d.givers > 0 ? ` · ${money(d.raisedCents)} from ${d.givers} ${d.givers === 1 ? "person" : "people"}` : " · no gifts yet"}
        {" · "}<a href={data.manageUrl} className="font-medium text-zinc-900 underline">See who gave</a>
      </p>
    ) : null;
  }

  const host = d.payeeName.charAt(0).toUpperCase() + d.payeeName.slice(1);
  const amount = otherOpen ? centsOf(other) : pick;
  const amountOk = amount != null && amount >= d.minCents && amount <= d.maxCents;
  const unpaid = data.mine.filter((g) => g.status === "unpaid");
  const given = data.mine.filter((g) => g.status !== "unpaid");
  const showPicker = !d.closed && unpaid.length === 0 && (given.length === 0 || again);

  const give = async () => {
    if (!amountOk) return;
    setBusy(true);
    setError(null);
    try {
      const r = (await Parse.Cloud.run("startPlanGift", { eventGroupId, amountCents: amount, name: giver.trim() || undefined })) as {
        gift: Gift & { giftKey: string };
      };
      const next = [...held, { giftId: r.gift.giftId, giftKey: r.gift.giftKey }];
      writeHeld(eventGroupId, next);
      setHeld(next);
      setPick(null);
      setOther("");
      setOtherOpen(false);
      setAgain(false);
      await load(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="give" aria-label={d.title} className={`rounded-xl border border-zinc-200 p-4 flex flex-col gap-[14px] text-left ${className}`}>
      <div className="flex flex-col gap-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.05em] text-zinc-400">Chip in</p>
        <p className="text-[15px] leading-5 font-medium text-zinc-900">{d.title}</p>
        {d.note && <p className="text-[13px] leading-[19px] text-zinc-500 whitespace-pre-wrap">{d.note}</p>}
        {d.givers > 0 && (
          <p className="text-[13px] leading-[19px] text-zinc-900">
            {money(d.raisedCents)} from {d.givers} {d.givers === 1 ? "person" : "people"} so far
          </p>
        )}
      </div>

      {given.map((g) => (
        g.status === "paid" ? (
          <div key={g.giftId} className="rounded-xl bg-emerald-50 px-4 py-3">
            <p className="text-sm font-medium text-emerald-900">Thank you ✓</p>
            <p className="text-xs text-emerald-800">{host} got your {money(g.amountCents)}.</p>
          </div>
        ) : (
          <div key={g.giftId} className="rounded-xl bg-zinc-50 px-4 py-3">
            <p className="text-sm font-medium text-zinc-900">Thank you. Waiting on {host} to confirm.</p>
            <p className="text-xs text-zinc-500">
              {money(g.amountCents)}{g.method ? ` on ${LABELS[g.method]}` : ""} · {g.ref}
            </p>
          </div>
        )
      ))}

      {unpaid.map((g) => (
        <GiftPayCard key={g.giftId} gift={g} host={host} busy={busy}
          onSent={(m) => run("markPlanGiftSent", { giftId: g.giftId, giftKey: keyOf(g.giftId), method: m }, `We told ${host}.`)}
          onCancel={() => run("cancelPlanGift", { giftId: g.giftId, giftKey: keyOf(g.giftId) })}
          onCopied={(what) => setToast(what)} />
      ))}

      {showPicker && (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Amount">
            {d.presetCents.map((c) => {
              const on = !otherOpen && pick === c;
              return (
                <button key={c} type="button" aria-pressed={on}
                  onClick={() => { setOtherOpen(false); setPick(c); }}
                  className={`min-w-[64px] rounded-lg px-3 py-2.5 text-sm font-semibold ${on ? "border-2 border-zinc-900 text-zinc-900 px-[11px] py-[9px]" : "border border-zinc-200 text-zinc-700"}`}>
                  {money(c)}
                </button>
              );
            })}
            <button type="button" aria-pressed={otherOpen}
              onClick={() => { setOtherOpen(true); setPick(null); }}
              className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${otherOpen ? "border-2 border-zinc-900 text-zinc-900 px-[11px] py-[9px]" : "border border-zinc-200 text-zinc-700"}`}>
              Other
            </button>
          </div>
          {otherOpen && (
            <label className="flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 focus-within:border-zinc-900">
              <span className="text-zinc-500">$</span>
              <input
                inputMode="decimal"
                autoFocus
                value={other}
                onChange={(e) => setOther(e.target.value)}
                placeholder={`${d.minCents / 100} or more`}
                aria-label="Amount in dollars"
                className="w-full min-w-0 bg-transparent text-[16px] sm:text-sm focus:outline-none"
              />
            </label>
          )}
          {!name && (
            <input
              type="text"
              value={giver}
              maxLength={60}
              autoComplete="given-name"
              onChange={(e) => setGiver(e.target.value)}
              placeholder="Your name (optional)"
              aria-label="Your name (optional)"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-[16px] sm:text-sm focus:border-zinc-900 focus:outline-none"
            />
          )}
          <button type="button" disabled={busy || !amountOk} onClick={give}
            className="w-full bg-zinc-900 text-white rounded-lg py-3 text-sm font-semibold disabled:opacity-50">
            {busy ? "One moment…" : amountOk ? `Give ${money(amount!)}` : "Give"}
          </button>
          <p className="text-[11px] leading-4 text-zinc-400">
            {`You send it to ${host} directly. Leaf doesn't handle the money or take a cut. No RSVP needed.`}
          </p>
        </>
      )}

      {!d.closed && unpaid.length === 0 && given.length > 0 && !again && (
        <button type="button" onClick={() => setAgain(true)} className="self-start text-xs font-semibold text-zinc-600 underline">
          Give again
        </button>
      )}
      {d.closed && given.length === 0 && unpaid.length === 0 && (
        <p className="text-xs text-zinc-400">Giving is closed. {d.closed}</p>
      )}

      {data.manageUrl && (
        <a href={data.manageUrl} className="self-start text-xs font-semibold text-zinc-600 underline">
          You&apos;re the host: see who gave
        </a>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
      {toast && <p className="text-xs text-emerald-800" role="status">{toast}</p>}
    </section>
  );
}

function GiftPayCard({ gift, host, busy, onSent, onCancel, onCopied }: {
  gift: Gift;
  host: string;
  busy: boolean;
  onSent: (m: Method) => void;
  onCancel: () => void;
  onCopied: (what: string) => void;
}) {
  const [last, setLast] = useState<Method | null>(null);
  const [picking, setPicking] = useState(false);
  const chosen = gift.options.find((o) => o.method === last) || null;
  const zelle = last === "zelle" ? chosen : null;

  return (
    <div className="rounded-xl border-2 border-zinc-900 p-[15px] flex flex-col gap-3">
      <p className="text-[15px] font-semibold text-zinc-900">Send {host} {money(gift.amountCents)}</p>
      <button type="button" className="flex justify-between items-center rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-500"
        onClick={async () => { if (await copy(gift.note)) onCopied("Note copied"); }}>
        <span>Put this in the note</span>
        <span><b className="font-mono text-zinc-900 tracking-wide">{gift.ref}</b> <u>Copy</u></span>
      </button>
      <div className="grid grid-cols-2 gap-2">
        {gift.options.map((o) => o.url ? (
          <a key={o.method} href={o.url} target="_blank" rel="noopener noreferrer"
            onClick={(e) => { setLast(o.method); openPayApp(e, o); if (!o.notePrefilled) void copy(gift.note).then((ok) => ok && onCopied("Note copied — paste it in the note")); }}
            className={`rounded-lg border px-3 py-2 text-left hover:border-zinc-900 ${last === o.method ? "border-zinc-900" : "border-zinc-200"}`}>
            <span className="block text-sm font-semibold text-zinc-900">{o.label}</span>
            <span className="block text-[11px] text-zinc-500 truncate">{o.handle}</span>
          </a>
        ) : (
          <button key={o.method} type="button" onClick={() => setLast(o.method)}
            className={`rounded-lg border px-3 py-2 text-left ${last === o.method ? "border-zinc-900" : "border-zinc-200"}`}>
            <span className="block text-sm font-semibold text-zinc-900">{o.label}</span>
            <span className="block text-[11px] text-zinc-500 truncate">{o.handle}</span>
          </button>
        ))}
      </div>
      {zelle && (
        <p className="text-xs text-zinc-600 bg-zinc-50 rounded-lg px-3 py-2">
          {`Send ${money(gift.amountCents)} to ${zelle.handle} from your bank's app with ${gift.ref} in the memo.`}
          {zelle.recipientName ? <> Your bank should show <b>{zelle.recipientName}</b>.</> : null}
        </p>
      )}
      {chosen?.hint && !zelle && <p className="text-xs text-zinc-500">{chosen.hint}</p>}
      {picking ? (
        <div className="flex flex-wrap gap-2 items-center text-xs text-zinc-500">
          Which app did you use?
          {gift.options.map((o) => (
            <button key={o.method} type="button" disabled={busy} onClick={() => onSent(o.method)}
              className="rounded-md border border-zinc-300 px-2.5 py-1 text-zinc-900">{o.label}</button>
          ))}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <button type="button" disabled={busy} onClick={() => (last ? onSent(last) : setPicking(true))}
            className="flex-1 bg-zinc-900 text-white rounded-lg py-2.5 text-sm font-semibold disabled:opacity-50">
            {last ? `I sent it on ${LABELS[last]}` : "I sent it"}
          </button>
          <button type="button" disabled={busy} onClick={onCancel} className="text-xs text-zinc-400 underline">Cancel</button>
        </div>
      )}
    </div>
  );
}

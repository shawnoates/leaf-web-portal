"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Parse from "@/lib/parse-client";
import { confirmDialog } from "@/lib/confirm-dialog";
import { p2pMoney as money } from "@/lib/p2p";
import PayHandlesForm, { describeHandles, type PayHandles } from "@/components/p2p/PayHandlesForm";

type Method = "venmo" | "cashapp" | "paypal" | "zelle" | "applecash";

type HostGift = {
  giftId: string;
  name: string;
  status: "unpaid" | "claimed" | "paid";
  amountCents: number;
  ref: string;
  method: Method | null;
  claimedAt: string | null;
  startedAt?: string | null;
};

type Config = { title: string; note: string; presetCents: number[] };

type Payload = {
  title: string;
  canSetUp: boolean;
  setByCalendar?: boolean;
  host: {
    config: Config | null;
    handles: PayHandles | null;
    /** The details shown are the viewer's own to change. */
    handlesMine: boolean;
    paidTo: string | null;
    confirmedCents: number;
    claimedCents: number;
    gifts: HostGift[];
    /** Picked an amount and got the pay links, but never said "I sent it". */
    started?: HostGift[];
  } | null;
};

const LABELS: Record<Method, string> = { venmo: "Venmo", cashapp: "Cash App", paypal: "PayPal", zelle: "Zelle", applecash: "Apple Cash" };
const DEFAULT_AMOUNTS = ["5", "10", "25", ""];

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const dollars = (cents: number) => String(cents / 100);

const card = "rounded-2xl border border-zinc-200 bg-white p-5";
const btnPrimary = "rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50";
const btnGhost = "rounded-lg border border-zinc-300 px-4 py-2.5 text-sm font-semibold text-zinc-700 disabled:opacity-50";
const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-[16px] sm:text-sm focus:border-zinc-900 focus:outline-none";
const label = "text-[11px] font-bold uppercase tracking-[0.05em] text-zinc-400";

export default function GiveHostClient({ planId, token, viewer }: {
  planId: string;
  token: string | null;
  /** Signed viewer pair from the app's link: sign in as them first. */
  viewer: { userId: string; token: string } | null;
}) {
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editingHandles, setEditingHandles] = useState(false);

  const params = useCallback((extra: Record<string, unknown> = {}) => ({
    ...(token ? { token } : {}),
    ...extra,
  }), [token]);

  const load = useCallback(async () => {
    try {
      setData((await Parse.Cloud.run("getPlanDonation", params({ eventGroupId: planId }))) as Payload);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "We couldn't load this page.");
    }
  }, [params, planId]);

  useEffect(() => {
    (async () => {
      // Same trade /pay makes for the app's web view. A failure just leaves
      // the page on the plan token: the list yes, setup no.
      if (viewer && Parse.User.current()?.id !== viewer.userId) {
        try {
          const r = (await Parse.Cloud.run("getDashboardSession", viewer)) as { sessionToken?: string } | null;
          if (r?.sessionToken?.startsWith("r:")) await Parse.User.become(r.sessionToken);
        } catch { /* fall through to the token */ }
      }
      if (viewer) {
        // Don't leave a sign-in link sitting in the address bar or history.
        const url = new URL(window.location.href);
        url.searchParams.delete("u");
        url.searchParams.delete("vt");
        window.history.replaceState(null, "", url.toString());
      }
      await load();
    })();
  }, [load, viewer]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const act = async (fn: "confirmPlanGift" | "markPlanGiftNotReceived", g: HostGift, amountCents?: number) => {
    setBusyId(g.giftId);
    setError(null);
    try {
      await Parse.Cloud.run(fn, params({ giftId: g.giftId, ...(amountCents ? { amountCents } : {}) }));
      setToast(fn === "confirmPlanGift" ? `${g.name}'s ${money(amountCents ?? g.amountCents)} is confirmed.` : `Taken out of the total. ${g.name} can send it again from the plan.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  const takeDown = async () => {
    if (!(await confirmDialog("Take the donation item off this plan? Gifts already sent stay on this page.", { yes: "Take it off", danger: true }))) return;
    setBusyId("off");
    setError(null);
    try {
      await Parse.Cloud.run("setPlanDonation", { eventGroupId: planId, off: true });
      setEditing(false);
      setToast("The donation item is off the plan.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't take it down.");
    } finally {
      setBusyId(null);
    }
  };

  let body: React.ReactNode;
  if (loadError) {
    body = <div className={card}><p className="text-sm text-zinc-700">{loadError}</p></div>;
  } else if (!data) {
    body = <div className={card} aria-busy="true"><p className="text-sm text-zinc-500">Loading…</p></div>;
  } else if (!data.host) {
    body = (
      <div className={card}>
        <p className="text-sm text-zinc-900">Only the host can open this page.</p>
        <p className="mt-1 text-sm text-zinc-500">Open the link from your text, or <Link href={`/sign-in?next=/give/${planId}`} className="underline">sign in to Leaf</Link>.</p>
      </div>
    );
  } else {
    const h = data.host;
    const waiting = h.gifts.filter((g) => g.status === "claimed");
    const confirmed = h.gifts.filter((g) => g.status === "paid");
    const showForm = data.canSetUp && (!h.config || editing);

    body = (
      <>
        {!h.config && !data.canSetUp && (
          <div className={card}>
            <p className="text-sm text-zinc-900">This plan has no donation item.</p>
            <p className="mt-1 text-sm text-zinc-500">
              {data.setByCalendar
                ? "On this calendar, only whoever runs the calendar can add one. Ask them to add it."
                : "Sign in to Leaf as the host to add one."}
            </p>
          </div>
        )}

        {h.config && !editing && (
          <div className={card}>
            <p className={label}>On the plan now</p>
            <p className="mt-1 text-[17px] font-semibold text-zinc-900">{h.config.title}</p>
            {h.config.note && <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-500">{h.config.note}</p>}
            <p className="mt-2 text-sm text-zinc-500">Suggested: {h.config.presetCents.map(money).join(" · ")}, or any amount</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-emerald-50 px-4 py-3">
                <p className="text-xl font-semibold text-emerald-900">{money(h.confirmedCents)}</p>
                <p className="text-xs text-emerald-800">confirmed · {confirmed.length} {confirmed.length === 1 ? "gift" : "gifts"}</p>
              </div>
              <div className="rounded-xl bg-zinc-50 px-4 py-3">
                <p className="text-xl font-semibold text-zinc-900">{money(h.claimedCents)}</p>
                <p className="text-xs text-zinc-500">waiting on you · {waiting.length}</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Link href={`/p/${planId}`} className="text-sm font-semibold text-zinc-900 underline">See it on the plan</Link>
              {data.canSetUp && (
                <button type="button" className="text-sm font-semibold text-zinc-600 underline" onClick={() => setEditing(true)}>Change it</button>
              )}
            </div>
          </div>
        )}

        {showForm && (
          h.handles
            ? (
              <DonationForm
                planId={planId}
                existing={h.config}
                busyOff={busyId === "off"}
                onCancel={h.config ? () => setEditing(false) : undefined}
                onTakeDown={h.config ? takeDown : undefined}
                onDone={(msg) => { setEditing(false); setToast(msg); void load(); }}
              />
            )
            : (
              <div className={card}>
                <p className="text-[17px] font-semibold text-zinc-900">First, where should people send it?</p>
                <p className="mt-1 mb-3 text-sm text-zinc-500">
                  Gifts go straight to you. Leaf doesn&apos;t handle the money or take a cut.
                </p>
                <PayHandlesForm saveLabel="Save and continue" onSaved={() => void load()} />
              </div>
            )
        )}

        {h.config && h.handles && !editing && (
          <div className={card}>
            <p className={label}>Where gifts go</p>
            {editingHandles ? (
              <div className="mt-2">
                <PayHandlesForm
                  initial={h.handles}
                  onSaved={() => undefined}
                  onCancel={() => setEditingHandles(false)}
                  onSubmit={async (values) => {
                    setError(null);
                    try {
                      await Parse.Cloud.run("setPlanDonationHandles", { eventGroupId: planId, handles: values });
                      setEditingHandles(false);
                      setToast("Saved. New gifts go there.");
                      await load();
                    } catch (e) {
                      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
                    }
                  }}
                />
              </div>
            ) : (
              <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-zinc-700">
                  {h.paidTo ? `${h.paidTo} · ` : ""}{describeHandles(h.handles)}
                </p>
                {h.handlesMine && (
                  <button type="button" className="text-sm font-semibold text-zinc-600 underline" onClick={() => setEditingHandles(true)}>Change</button>
                )}
              </div>
            )}
          </div>
        )}

        {h.gifts.length > 0 && !editing && (
          <div className={card}>
            <p className={label}>Gifts</p>
            <ul className="mt-2 divide-y divide-zinc-100">
              {[...waiting, ...confirmed].map((g) => (
                <li key={g.giftId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-900">{g.name} · {money(g.amountCents)}</p>
                    <p className="text-xs text-zinc-500">
                      {g.status === "paid" ? "Confirmed" : "Says they sent it"}
                      {g.method ? ` on ${LABELS[g.method]}` : ""}
                      {g.claimedAt ? ` · ${when(g.claimedAt)}` : ""}
                      {" · look for "}<b className="font-mono text-zinc-900">{g.ref}</b>
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {g.status === "claimed" && (
                      <button type="button" className={btnPrimary} disabled={busyId === g.giftId} onClick={() => act("confirmPlanGift", g)}>Got it</button>
                    )}
                    <button type="button" className={btnGhost} disabled={busyId === g.giftId} onClick={() => act("markPlanGiftNotReceived", g)}>Not received</button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {(h.started?.length ?? 0) > 0 && !editing && (
          <div className={card}>
            <p className={label}>Started, not marked sent</p>
            <p className="mt-1 text-sm text-zinc-500">
              These people picked an amount and opened your pay details, but never tapped &quot;I sent it&quot;. If the money reached you, look for the code in its note and confirm it here.
            </p>
            <ul className="mt-2 divide-y divide-zinc-100">
              {h.started!.map((g) => (
                <StartedGift key={g.giftId} g={g} busy={busyId === g.giftId} onConfirm={(cents) => act("confirmPlanGift", g, cents)} />
              ))}
            </ul>
          </div>
        )}

        {h.config && h.gifts.length === 0 && (h.started?.length ?? 0) === 0 && !editing && (
          <div className={card}>
            <p className="text-sm text-zinc-900">No gifts yet.</p>
            <p className="mt-1 text-sm text-zinc-500">Share the plan: anyone with the link can chip in, whether or not they&apos;re coming.</p>
          </div>
        )}
      </>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-50 px-4 py-8">
      <div className="mx-auto flex max-w-lg flex-col gap-4">
        <header>
          <p className={label}>Donations</p>
          <h1 className="text-2xl font-light text-zinc-900">{data?.title || "Your plan"}</h1>
        </header>
        {body}
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        {toast && <p className="text-sm text-emerald-800" role="status">{toast}</p>}
      </div>
    </main>
  );
}

/** A gift its giver never marked sent: the host confirms what arrived. */
function StartedGift({ g, busy, onConfirm }: { g: HostGift; busy: boolean; onConfirm: (amountCents: number) => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(dollars(g.amountCents));
  const cents = /^\d+(\.\d{1,2})?$/.test(amount.trim()) ? Math.round(parseFloat(amount) * 100) : 0;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-zinc-900">{g.name} · {money(g.amountCents)}</p>
        <p className="text-xs text-zinc-500">
          {g.startedAt ? `Started ${when(g.startedAt)} · ` : ""}look for <b className="font-mono text-zinc-900">{g.ref}</b>
        </p>
      </div>
      {open ? (
        <div className="flex items-center gap-2">
          <label className="flex w-24 items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 focus-within:border-zinc-900">
            <span className="text-zinc-500">$</span>
            <input inputMode="decimal" value={amount} aria-label={`Amount that arrived from ${g.name}`}
              className="w-full min-w-0 bg-transparent text-[16px] sm:text-sm focus:outline-none"
              onChange={(e) => setAmount(e.target.value)} />
          </label>
          <button type="button" className={btnPrimary} disabled={busy || cents < 100} onClick={() => onConfirm(cents)}>Confirm</button>
          <button type="button" className={btnGhost} disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
        </div>
      ) : (
        <button type="button" className={btnGhost} disabled={busy} onClick={() => setOpen(true)}>It arrived</button>
      )}
    </li>
  );
}

function DonationForm({ planId, existing, busyOff, onCancel, onTakeDown, onDone }: {
  planId: string;
  existing: Config | null;
  busyOff: boolean;
  onCancel?: () => void;
  onTakeDown?: () => void;
  onDone: (msg: string) => void;
}) {
  const [title, setTitle] = useState(existing?.title || "");
  const [note, setNote] = useState(existing?.note || "");
  const [amounts, setAmounts] = useState<string[]>(() => {
    const a = existing ? existing.presetCents.map(dollars) : DEFAULT_AMOUNTS.slice();
    while (a.length < 4) a.push("");
    return a;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const filled = amounts.map((a) => a.trim().replace(/^\$/, "")).filter(Boolean);
    if (filled.some((a) => !/^\d+(\.\d{1,2})?$/.test(a))) { setError("Suggested amounts are dollar amounts, like 5 or 12.50."); return; }
    setBusy(true);
    setError(null);
    try {
      await Parse.Cloud.run("setPlanDonation", {
        eventGroupId: planId,
        title,
        note,
        presetCents: filled.map((a) => Math.round(parseFloat(a) * 100)),
      });
      onDone(existing ? "Saved." : "It's on the plan. Share the plan and people can chip in.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${card} flex flex-col gap-4`}>
      <div>
        <p className="text-[17px] font-semibold text-zinc-900">{existing ? "Change the donation item" : "Add a donation item"}</p>
        <p className="mt-1 text-sm text-zinc-500">
          Anyone who sees the plan can chip in, coming or not. They send it straight to you.
        </p>
      </div>
      <label className="flex flex-col gap-1">
        <span className={label}>What it&apos;s for</span>
        <input className={field} value={title} maxLength={60} placeholder="Supplies, a cause, a group gift" onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={label}>A line about it (optional)</span>
        <textarea className={field} rows={3} value={note} maxLength={280}
          placeholder="What the money covers, and how far a gift goes."
          onChange={(e) => setNote(e.target.value)} />
      </label>
      <fieldset className="flex flex-col gap-1">
        <legend className={label}>Suggested amounts (up to 4)</legend>
        <div className="mt-1 grid grid-cols-4 gap-2">
          {amounts.map((a, i) => (
            <label key={i} className="flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 focus-within:border-zinc-900">
              <span className="text-zinc-500">$</span>
              <input inputMode="decimal" value={a} aria-label={`Suggested amount ${i + 1}`}
                className="w-full min-w-0 bg-transparent text-[16px] sm:text-sm focus:outline-none"
                onChange={(e) => setAmounts((p) => p.map((x, j) => (j === i ? e.target.value : x)))} />
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-zinc-400">People can always type their own amount.</p>
      </fieldset>
      <p className="rounded-lg bg-zinc-50 px-3 py-2 text-xs leading-[18px] text-zinc-500">
        These are gifts sent to you directly. Leaf doesn&apos;t issue tax receipts, so only call them tax-deductible if your organization sends its own.
      </p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button type="button" className={btnPrimary} disabled={busy || !title.trim()} onClick={save}>
            {busy ? "Saving…" : existing ? "Save" : "Add to the plan"}
          </button>
          {onCancel && <button type="button" className={btnGhost} disabled={busy} onClick={onCancel}>Cancel</button>}
        </div>
        {onTakeDown && (
          <button type="button" className="text-sm font-semibold text-red-700 underline" disabled={busy || busyOff} onClick={onTakeDown}>
            Take it off the plan
          </button>
        )}
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Parse from "@/lib/parse-client";
import { confirmDialog } from "@/lib/confirm-dialog";
import { openPayApp } from "@/lib/p2p";
import type { PayOption } from "@/lib/crew";
import { photoToBase64 } from "@/components/crew/CrewMoneyCard";
import { foreignMoney, parseRate, rateLine, type ForeignBill } from "@/lib/foreign-bill";
import PayHandlesForm, { handleLines, type PayHandles } from "@/components/p2p/PayHandlesForm";

type Paid = { at: string; method: string | null; confirmed: boolean };
type Via = "push" | "sms" | "quiet" | "unreachable" | "recent" | "paid" | "nothing";
/** `notAsked`: whoever paid left them out of the asking (server: setPlanBillAsk). Absent from older server builds. */
type Person = { userId: string; name: string; share: number; paid: Paid | null; requested: { at: string; via: Via } | null; notAsked?: boolean };

/** A plan's bill for one person (server: billView in cloud/plan-bill.js). Dollars, not cents. */
type Bill = {
  planId: string;
  title: string;
  startsAt: string | null;
  me: { userId: string; name: string };
  seats: { userId: string; name: string }[];
  tipRates: number[];
  canStart?: boolean;
  receipt: null | {
    receiptId: string;
    photo: string | null;
    itemized: boolean;
    items: { index: number; name: string; quantity: number; totalPrice: number; mine: boolean; userIds: string[]; people: string[]; percents?: Record<string, number>; quantities?: Record<string, number> }[];
    /** Absent from older server builds. */
    foreignBill?: ForeignBill | null;
    /** The prices already have the tax in them, so none is added. */
    taxIncluded?: boolean;
    subtotal: number;
    tax: number;
    tip: number;
    total: number;
    unclaimed: number;
    /** Added by hand, in the app or by whoever paid here. Negative takes off. `creditTo` null means everyone, by share. */
    adjustments?: { label: string; amount: number; creditTo: { userId: string; name: string } | null }[];
    tipIndex: number;
    customTip: boolean;
    /** The part of the tip that isn't the picked rate: printed on the receipt, or typed. */
    fixedTip?: number;
    payer: { userId: string; name: string } | null;
    isPayer: boolean;
    canEdit: boolean;
    myShare: number;
    myPaid: Paid | null;
    payOptions: PayOption[];
    payerHasHandles: boolean;
    myHandles: PayHandles | null;
    people: Person[];
  };
};

type Result = { userId: string; name: string; via: Via };

const money = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, "")}`;
const cents = (v: string) => Math.round(parseFloat(v.replace(/[^0-9.]/g, "")) * 100) || 0;
const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const pctOf = (v: string | undefined) => Math.max(parseFloat((v || "").replace(",", ".")) || 0, 0);
const pctText = (n: number) => String(Math.round(n * 100) / 100);

/** Gives what's left of 100% to the people with nothing yet, evenly; the last takes the rounding. */
function restEvenly(percents: Record<string, number>, order: string[]): Record<string, number> {
  const rest = 100 - order.reduce((sum, id) => sum + (percents[id] || 0), 0);
  const empty = order.filter((id) => !(percents[id] > 0));
  if (rest <= 0.005 || !empty.length) return percents;
  const each = Math.floor((rest / empty.length) * 100) / 100;
  const filled = { ...percents };
  for (const id of empty) filled[id] = each;
  filled[empty[empty.length - 1]] = Math.round((rest - each * (empty.length - 1)) * 100) / 100;
  return filled;
}

const ADJUSTMENT_KINDS = ["Discount", "Deposit", "Fee", "Other"];

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Apple Cash is sent in Messages: only offer it where Messages exists. */
function useAppleDevice() {
  return useSyncExternalStore(
    () => () => {},
    () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent),
    () => true,
  );
}

/** What sending did, in a sentence the payer can act on. */
function sentSummary(results: Result[]): string {
  const n = (v: Via) => results.filter((r) => r.via === v).length;
  const sent = n("push") + n("sms");
  const parts: string[] = [];
  if (sent) parts.push(`Asked ${sent} ${sent === 1 ? "person" : "people"}.`);
  if (n("quiet")) parts.push(`${n("quiet")} get a text, and it's too late to text now. Send again after 8 AM ET.`);
  if (n("unreachable")) parts.push(`Couldn't reach ${results.filter((r) => r.via === "unreachable").map((r) => first(r.name)).join(", ")}: no app and no number for texts.`);
  if (n("recent")) parts.push(`${n("recent")} were asked in the last hour.`);
  if (n("nothing")) parts.push(`${n("nothing")} owe nothing yet.`);
  return parts.join(" ") || "Nobody left to ask.";
}

const METHOD_LABELS: Record<string, string> = { venmo: "Venmo", cashapp: "Cash App", paypal: "PayPal", zelle: "Zelle", applecash: "Apple Cash" };

function requestedLine(p: Person, leftOut: boolean): string {
  if (p.paid?.confirmed) return "Paid";
  if (p.paid) return `Says they paid${p.paid.method && METHOD_LABELS[p.paid.method] ? ` on ${METHOD_LABELS[p.paid.method]}` : ""}`;
  if (leftOut) return "Not asking";
  if (p.requested) return `Asked by ${p.requested.via === "push" ? "notification" : "text"}`;
  return p.share > 0 ? "Not asked yet" : "Nothing picked yet";
}

const INVALID_SESSION_TOKEN = 209;

// A sign-in left over in this browser can have expired, and the server turns
// the whole call away for it before it reads the signed link. Drop the stale
// sign-in and ask again: the link (or nothing) is what stands for the seat.
async function runBillFunction(name: string, params: Record<string, unknown>): Promise<unknown> {
  try {
    return await Parse.Cloud.run(name, params);
  } catch (e) {
    if ((e as { code?: number } | null)?.code !== INVALID_SESSION_TOKEN) throw e;
    await Parse.User.logOut().catch(() => {});
    return Parse.Cloud.run(name, params);
  }
}

export default function BillClient({ notificationId, token }: { notificationId: string; token: string | null }) {
  const [bill, setBill] = useState<Bill | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const apple = useAppleDevice();

  // Setup (no bill yet)
  const [total, setTotal] = useState("");
  const [tip, setTip] = useState("");
  const [left, setLeft] = useState<string[]>([]); // people left out of an even split
  // A bill
  const [pickFor, setPickFor] = useState<string | null>(null); // payer picking for someone
  const [customTip, setCustomTip] = useState("");
  const [method, setMethod] = useState<string | null>(null);
  const [zelleOpen, setZelleOpen] = useState(false);
  const [editHandles, setEditHandles] = useState(false);
  // People the payer has ticked or unticked on this visit (true = not asking).
  // The bill remembers it (`notAsked`); this covers the moment before it
  // answers, and a server that doesn't keep it yet.
  const [skip, setSkip] = useState<Record<string, boolean>>({});
  // Whoever paid: one line split by percent, and a discount / deposit / fee being added
  const [pctItem, setPctItem] = useState<number | null>(null);
  const [pct, setPct] = useState<Record<string, string>>({});
  const [adjOpen, setAdjOpen] = useState(false);
  const [editing, setEditing] = useState<"tax" | "tip" | "rate" | null>(null); // the summary row that's open
  const [taxText, setTaxText] = useState("");
  const [rateInput, setRateInput] = useState("");
  const [adj, setAdj] = useState({ kind: "Discount", label: "", off: true, amount: "", creditTo: "" });

  const run = useCallback(async <T extends { bill: Bill }>(key: string, name: string, params: Record<string, unknown> = {}): Promise<T | null> => {
    setBusy(key);
    setError(null);
    try {
      const r = (await runBillFunction(name, { notificationId, ...(token ? { token } : {}), ...params })) as T;
      setBill(r.bill);
      return r;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
      return null;
    } finally {
      setBusy(null);
    }
  }, [notificationId, token]);

  useEffect(() => {
    (async () => {
      try {
        const r = (await runBillFunction("getPlanBill", { notificationId, ...(token ? { token } : {}) })) as { bill: Bill };
        setBill(r.bill);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : "We couldn't load this bill.");
      }
    })();
  }, [notificationId, token]);

  // The app's "See who has paid" opens this page at #paid: once the bill is
  // in, go to who's paid (it sits under the items), once.
  const jumped = useRef(false);
  useEffect(() => {
    if (!bill || jumped.current || typeof window === "undefined" || window.location.hash !== "#paid") return;
    jumped.current = true;
    requestAnimationFrame(() => document.getElementById("paid")?.scrollIntoView({ block: "start" }));
  }, [bill]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const upload = async (file: File) => {
    setBusy("upload");
    setError(null);
    try {
      const { b64, type } = await photoToBase64(file);
      const r = (await runBillFunction("startPlanBill", { notificationId, ...(token ? { token } : {}), imageBase64: b64, mimeType: type })) as { bill: Bill };
      setBill(r.bill);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that receipt. Type the total instead.");
    } finally {
      setBusy(null);
    }
  };

  const r = bill?.receipt ?? null;
  let body: React.ReactNode;

  if (loadError) {
    body = <div className="bl-card"><p>{loadError}</p></div>;
  } else if (!bill) {
    body = <div className="bl-card"><p className="bl-muted">Loading…</p></div>;
  } else if (!r) {
    // ── No bill yet: whoever paid puts it in ──
    const inSplit = bill.seats.filter((s) => !left.includes(s.userId));
    const each = inSplit.length ? (cents(total) + cents(tip)) / 100 / inSplit.length : 0;
    body = !bill.canStart ? (
      <div className="bl-card"><p>No bill to split yet. Once the plan has started, whoever paid can add it here.</p></div>
    ) : (
      <>
        <div className="bl-card">
          <p className="bl-h">Did you pay the bill?</p>
          <p className="bl-muted">Add it and Leaf works out who owes what. Everyone pays you back directly.</p>
          <label className="bl-btn primary wide bl-file">
            {busy === "upload" ? "Reading the receipt…" : "Upload the receipt"}
            <input type="file" accept="image/*" disabled={busy !== null} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
          </label>
          <p className="bl-muted bl-small">With a receipt, each person picks what they had (or you pick for them).</p>
        </div>
        <div className="bl-card">
          <p className="bl-h">Or split a total evenly</p>
          <div className="bl-fields">
            <label><span>Bill total</span><input inputMode="decimal" placeholder="$0" value={total} onChange={(e) => setTotal(e.target.value)} /></label>
            <label><span>Tip on top (optional)</span><input inputMode="decimal" placeholder="$0" value={tip} onChange={(e) => setTip(e.target.value)} /></label>
          </div>
          <p className="bl-label">Between</p>
          <div className="bl-chips">
            {bill.seats.map((s) => {
              const on = !left.includes(s.userId);
              return (
                <button key={s.userId} type="button" className={`bl-chip${on ? " on" : ""}`} aria-pressed={on}
                  onClick={() => setLeft((p) => (on ? [...p, s.userId] : p.filter((id) => id !== s.userId)))}>
                  {s.userId === bill.me.userId ? "You" : first(s.name)}
                </button>
              );
            })}
          </div>
          <button type="button" className="bl-btn primary wide" disabled={busy !== null || cents(total) < 100 || inSplit.length < 1}
            onClick={() => void run("start", "startPlanBill", { totalCents: cents(total), tipCents: cents(tip), userIds: inSplit.map((s) => s.userId) })}>
            {busy === "start" ? "Splitting…" : each > 0 ? `Split it: ${money(each)} each` : "Split it evenly"}
          </button>
        </div>
      </>
    );
  } else {
    const payer = r.payer ? first(r.payer.name) : "them";
    const owing = r.people.filter((p) => p.share > 0);
    const paidCount = owing.filter((p) => p.paid).length;
    const anyPaid = r.people.some((p) => p.paid);
    const who = pickFor || bill.me.userId;
    const options = r.payOptions.filter((o) => apple || o.method !== "applecash");
    const zelle = options.find((o) => o.method === "zelle");
    const hint = options.find((o) => o.method === method)?.hint;
    const leftOut = (p: Person) => skip[p.userId] ?? p.notAsked === true;
    const toAsk = r.people.filter((p) => !p.paid && !leftOut(p) && (p.share > 0 || r.unclaimed > 0));

    body = (
      <>
        <div className="bl-card">
          <div className="bl-top">
            <div>
              <p className="bl-big">{money(r.total)}</p>
              <p className="bl-muted">{r.isPayer ? "You paid" : `${payer} paid`}{r.foreignBill ? ` · ${foreignMoney(r.foreignBill.total, r.foreignBill.currency)} on the receipt` : ""}</p>
            </div>
            {r.photo && <a className="bl-link" href={r.photo} target="_blank" rel="noreferrer">Receipt</a>}
          </div>

          {r.itemized && (
            <>
              <div className="bl-row">
                <p className="bl-label">{who === bill.me.userId ? "Tap what you had" : `Tap what ${first(bill.seats.find((s) => s.userId === who)?.name || "they")} had`}</p>
                {r.canEdit && (
                  <select className="bl-select" value={who} onChange={(e) => setPickFor(e.target.value === bill.me.userId ? null : e.target.value)} aria-label="Who you're picking for">
                    {bill.seats.map((s) => <option key={s.userId} value={s.userId}>{s.userId === bill.me.userId ? "Picking for me" : `Picking for ${first(s.name)}`}</option>)}
                  </select>
                )}
              </div>
              <ul className="bl-items">
                {r.items.map((it) => {
                  const on = it.userIds.includes(who);
                  const forWho = who !== bill.me.userId ? { forUserId: who } : {};
                  // A row with several: a tap takes one, and the stepper says how many, in halves (as the app does).
                  const several = it.quantity > 1;
                  const had = it.quantities?.[who] ?? 0;
                  const take = (quantity: number) => void run(`i${it.index}`, "claimPlanBillItems", { index: it.index, quantity, ...forWho });
                  const splitting = pctItem === it.index;
                  return (
                    <li key={it.index}>
                      <div className="bl-line">
                      <button type="button" disabled={busy !== null} aria-pressed={on} className={`bl-pick${on ? " on" : ""}`}
                        onClick={() => (several ? take(on ? 0 : 1) : void run(`i${it.index}`, "claimPlanBillItems", { index: it.index, on: !on, ...forWho }))}>
                        <span className="bl-check" aria-hidden="true">{on ? "✓" : ""}</span>
                        <span className="bl-item">
                          <span>{it.quantity > 1 ? `${it.quantity}× ` : ""}{it.name}</span>
                          {it.people.length > 0 && <small>{it.people.map(first).join(", ")}</small>}
                        </span>
                        <span className="bl-price">{money(it.totalPrice)}</span>
                      </button>
                      {r.canEdit && (
                        <button type="button" className={`bl-pctbtn${splitting ? " on" : ""}`} disabled={busy !== null} aria-pressed={splitting}
                          aria-label={`Split ${it.name} by percent`}
                          onClick={() => {
                            setPctItem(splitting ? null : it.index);
                            setPct(Object.fromEntries(Object.entries(it.percents ?? {}).map(([id, v]) => [id, pctText(v)])));
                          }}>%</button>
                      )}
                      </div>
                      {splitting && (() => {
                        const order = bill.seats.map((s) => s.userId);
                        const values = Object.fromEntries(order.map((id) => [id, pctOf(pct[id])]));
                        const rest = 100 - order.reduce((sum, id) => sum + values[id], 0);
                        return (
                          <div className="bl-pct">
                            {bill.seats.map((s) => (
                              <label key={s.userId}>
                                <span>{s.userId === bill.me.userId ? "You" : s.name}{values[s.userId] > 0 && <small> · {money(it.totalPrice * values[s.userId] / 100)}</small>}</span>
                                <span className="bl-pctbox"><input inputMode="decimal" placeholder="0" value={pct[s.userId] ?? ""} onChange={(e) => setPct({ ...pct, [s.userId]: e.target.value })} aria-label={`${s.name}'s percent`} />%</span>
                              </label>
                            ))}
                            <div className="bl-row">
                              <p className={rest < -0.005 ? "bl-err" : "bl-muted bl-small"}>
                                {rest < -0.005 ? `Over by ${pctText(-rest)}%. Take some off before saving.`
                                  : rest > 0.005 ? `${pctText(rest)}% left · ${money(it.totalPrice * rest / 100)} not assigned`
                                  : "All of it is assigned."}
                              </p>
                              {rest > 0.005 && order.some((id) => !(values[id] > 0)) && (
                                <button type="button" className="bl-link" onClick={() => {
                                  const filled = restEvenly(values, order);
                                  setPct(Object.fromEntries(order.filter((id) => filled[id] > 0).map((id) => [id, pctText(filled[id])])));
                                }}>Split the rest</button>
                              )}
                            </div>
                            <div className="bl-row">
                              <button type="button" className="bl-btn sm ghost" disabled={busy !== null} onClick={() => setPctItem(null)}>Cancel</button>
                              <button type="button" className="bl-btn sm primary" disabled={busy !== null || rest < -0.005}
                                onClick={async () => { if (await run("pct", "setPlanBillItemShares", { index: it.index, percents: values })) setPctItem(null); }}>
                                {busy === "pct" ? "Saving…" : "Save split"}
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                      {several && on && (
                        <div className="bl-qty">
                          <span>{who === bill.me.userId ? "You had" : "They had"}</span>
                          <button type="button" disabled={busy !== null} aria-label="Half fewer" onClick={() => take(Math.max(Math.ceil(had * 2) - 1, 0) / 2)}>−</button>
                          <b>{pctText(had)}</b>
                          <button type="button" disabled={busy !== null || had >= it.quantity} aria-label="Half more" onClick={() => take(Math.min(Math.floor(had * 2) + 1, it.quantity * 2) / 2)}>+</button>
                          <span>of {it.quantity} · {money(it.totalPrice * had / it.quantity)}</span>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {r.unclaimed > 0 && <p className="bl-muted bl-small">{money(r.unclaimed)} not picked yet.</p>}
              {r.canEdit && (
                <div className="bl-picks">
                  <button type="button" className="bl-link" disabled={busy !== null}
                    onClick={async () => {
                      const picked = r.items.some((it) => it.userIds.length > 0);
                      if (picked && !(await confirmDialog("Split every item evenly between everyone? This replaces what people have picked.", { yes: "Split evenly" }))) return;
                      void run("even", "claimPlanBillItems", { evenly: true });
                    }}>
                    Split all evenly
                  </button>
                  {r.items.some((it) => it.userIds.length > 0) && (
                    <button type="button" className="bl-link" disabled={busy !== null}
                      onClick={async () => {
                        if (!(await confirmDialog("Clear everyone's picks? People who have already paid keep theirs.", { yes: "Clear picks", danger: true }))) return;
                        void run("clear", "claimPlanBillItems", { clear: true });
                      }}>
                      Clear picks
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* The bill, line by line. Whoever paid can correct the tax and tip and add a discount, deposit or fee. */}
          <div className="bl-sum">
            <p className="bl-label">The bill</p>
            {r.foreignBill && (
              <div className="bl-sumrow">
                <span>In US dollars<small className="bl-sumwho">{rateLine(r.foreignBill)}</small></span>
                {r.canEdit && !anyPaid && (
                  <button type="button" className="bl-link" disabled={busy !== null}
                    onClick={() => { setEditing(editing === "rate" ? null : "rate"); setRateInput(String(r.foreignBill?.rate ?? "")); }}>
                    {editing === "rate" ? "Done" : "Edit"}
                  </button>
                )}
              </div>
            )}
            {r.foreignBill && r.canEdit && !anyPaid && editing === "rate" && (
              <div className="bl-pct">
                <div className="bl-sumedit">
                  <input inputMode="decimal" value={rateInput} onChange={(e) => setRateInput(e.target.value)} aria-label={`${r.foreignBill.currency} for one US dollar`} />
                  <button type="button" className="bl-btn sm primary" disabled={busy !== null || !parseRate(rateInput)}
                    onClick={async () => { if (await run("rate", "setPlanBillRate", { rate: parseRate(rateInput) })) setEditing(null); }}>
                    {busy === "rate" ? "Saving…" : "Save"}
                  </button>
                </div>
                <p className="bl-muted bl-small">How many {r.foreignBill.currency} your card counted as $1. Every amount changes with it.</p>
              </div>
            )}
            <div className="bl-sumrow"><span>Subtotal</span><span className="bl-amt">{money(r.subtotal)}{r.canEdit && <span className="bl-act" />}</span></div>

            <div className="bl-sumrow">
              <span>Tax{r.taxIncluded && r.tax === 0 && <small> · already in the prices</small>}</span>
              <span className="bl-amt">
                {money(r.tax)}
                {r.canEdit && (
                  <button type="button" className="bl-link" disabled={busy !== null}
                    onClick={() => { setEditing(editing === "tax" ? null : "tax"); setTaxText(r.tax ? String(r.tax) : ""); }}>
                    {editing === "tax" ? "Done" : "Edit"}
                  </button>
                )}
              </span>
            </div>
            {r.canEdit && editing === "tax" && (
              <div className="bl-pct">
                <div className="bl-sumedit">
                  <input inputMode="decimal" placeholder="$0" value={taxText} onChange={(e) => setTaxText(e.target.value)} aria-label="Tax in dollars" />
                  <button type="button" className="bl-btn sm primary" disabled={busy !== null || !taxText.trim()}
                    onClick={async () => { if (await run("tax", "setPlanBillTax", { taxCents: cents(taxText) })) setEditing(null); }}>
                    {busy === "tax" ? "Saving…" : "Save"}
                  </button>
                </div>
                <p className="bl-muted bl-small">Change it if the receipt was misread.</p>
              </div>
            )}

            <div className="bl-sumrow">
              <span>Tip <small>{r.customTip ? "· typed"
                : [bill.tipRates[r.tipIndex] > 0 ? `${Math.round(bill.tipRates[r.tipIndex] * 100)}%` : "", (r.fixedTip ?? 0) > 0 ? "on the receipt" : ""].filter(Boolean).map((part) => `· ${part}`).join(" ")}</small></span>
              <span className="bl-amt">
                {money(r.tip)}
                {r.canEdit && (
                  <button type="button" className="bl-link" disabled={busy !== null} onClick={() => setEditing(editing === "tip" ? null : "tip")}>
                    {editing === "tip" ? "Done" : "Edit"}
                  </button>
                )}
              </span>
            </div>
            {r.canEdit && editing === "tip" && (
              <div className="bl-pct">
                <div className="bl-chips">
                  {bill.tipRates.map((rate, i) => (
                    <button key={rate} type="button" className={`bl-chip${!r.customTip && r.tipIndex === i ? " on" : ""}`} disabled={busy !== null}
                      aria-pressed={!r.customTip && r.tipIndex === i} onClick={() => void run("tip", "setPlanBillTip", { tipIndex: i })}>
                      {Math.round(rate * 100)}%
                    </button>
                  ))}
                </div>
                <div className="bl-sumedit">
                  <input inputMode="decimal" placeholder={r.customTip ? money(r.tip) : "or a $ amount"} value={customTip} onChange={(e) => setCustomTip(e.target.value)} aria-label="Tip amount in dollars" />
                  <button type="button" className="bl-btn sm ghost" disabled={busy !== null || !customTip.trim()}
                    onClick={async () => { if (await run("tip", "setPlanBillTip", { tipCents: cents(customTip) })) setCustomTip(""); }}>Set</button>
                </div>
              </div>
            )}

            {(r.adjustments ?? []).map((a, i) => (
              <div key={i} className="bl-sumrow">
                <span>{a.label}
                  <small className="bl-sumwho">{a.creditTo
                    ? `${a.amount < 0 ? "Off" : "On"} ${a.creditTo.userId === bill.me.userId ? "your" : `${first(a.creditTo.name)}'s`} share`
                    : "Shared by everyone"}</small>
                </span>
                <span className="bl-amt">
                  {a.amount < 0 ? "−" : "+"}{money(Math.abs(a.amount))}
                  {r.canEdit && (
                    <button type="button" className="bl-link bl-x" disabled={busy !== null} aria-label={`Remove ${a.label}`}
                      onClick={() => void run(`adj${i}`, "removePlanBillAdjustment", { index: i })}>✕</button>
                  )}
                </span>
              </div>
            ))}

            {r.canEdit && (!adjOpen ? (
              <div className="bl-sumrow">
                <button type="button" className="bl-link" disabled={busy !== null} onClick={() => setAdjOpen(true)}>+ Add a discount, deposit or fee</button>
              </div>
            ) : (
              <div className="bl-pct">
                <div className="bl-chips">
                  {ADJUSTMENT_KINDS.map((kind) => (
                    <button key={kind} type="button" className={`bl-chip${adj.kind === kind ? " on" : ""}`} aria-pressed={adj.kind === kind}
                      onClick={() => setAdj({ ...adj, kind, off: kind !== "Fee" })}>{kind}</button>
                  ))}
                </div>
                <div className="bl-fields">
                  {adj.kind === "Other" && <label><span>What is it?</span><input value={adj.label} maxLength={40} onChange={(e) => setAdj({ ...adj, label: e.target.value })} /></label>}
                  <label><span>Amount</span><input inputMode="decimal" placeholder="$0" value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} /></label>
                </div>
                <select className="bl-select" value={adj.off ? "off" : "on"} onChange={(e) => setAdj({ ...adj, off: e.target.value === "off" })} aria-label="Takes off or adds on">
                  <option value="off">Takes off the bill</option>
                  <option value="on">Adds on to the bill</option>
                </select>
                <select className="bl-select" value={adj.creditTo} onChange={(e) => setAdj({ ...adj, creditTo: e.target.value })} aria-label="Who gets it">
                  <option value="">Everyone, by share</option>
                  {bill.seats.map((s) => <option key={s.userId} value={s.userId}>{s.userId === bill.me.userId ? "Just me" : `Just ${s.name}`}</option>)}
                </select>
                <p className="bl-muted bl-small">
                  {adj.creditTo
                    ? `${adj.creditTo === bill.me.userId ? "Your" : `${first(bill.seats.find((s) => s.userId === adj.creditTo)?.name || "Their")}'s`} share ${adj.off ? "drops" : "goes up"} by ${money(cents(adj.amount) / 100)}. Nobody else changes.`
                    : `Everyone's share ${adj.off ? "drops" : "goes up"} in proportion to what they had, the way tax is shared.`}
                </p>
                <div className="bl-row">
                  <button type="button" className="bl-btn sm ghost" disabled={busy !== null} onClick={() => setAdjOpen(false)}>Cancel</button>
                  <button type="button" className="bl-btn sm primary"
                    disabled={busy !== null || cents(adj.amount) <= 0 || (adj.kind === "Other" && !adj.label.trim())}
                    onClick={async () => {
                      const added = await run("adj", "addPlanBillAdjustment", {
                        label: adj.kind === "Other" ? adj.label.trim() : adj.kind,
                        amountCents: (adj.off ? -1 : 1) * cents(adj.amount),
                        ...(adj.creditTo ? { creditTo: adj.creditTo } : {}),
                      });
                      if (added) { setAdjOpen(false); setAdj({ kind: "Discount", label: "", off: true, amount: "", creditTo: "" }); }
                    }}>
                    {busy === "adj" ? "Adding…" : "Add"}
                  </button>
                </div>
              </div>
            ))}

            <div className="bl-sumrow bl-sumtotal"><span>Total</span><span className="bl-amt">{money(r.total)}{r.canEdit && <span className="bl-act" />}</span></div>
          </div>
        </div>

        {/* What I owe, and how to pay it */}
        {!r.isPayer && (
          <div className="bl-card">
            <p className="bl-label">Your share</p>
            <p className="bl-big">{money(r.myShare)}</p>
            {r.myPaid ? (
              <>
                <p className="bl-ok">✓ {r.myPaid.confirmed ? `${payer} got it. You're settled.` : `Marked paid. ${payer} will confirm.`}</p>
                {!r.myPaid.confirmed && <button type="button" className="bl-link" disabled={busy !== null} onClick={() => void run("unpaid", "markPlanBillPaid", { paid: false })}>I haven&apos;t paid yet</button>}
              </>
            ) : r.myShare > 0 ? (
              <>
                {options.length > 0 ? (
                  <>
                    <p className="bl-muted">Pay {payer} back with:</p>
                    <div className="bl-opts">
                      {options.filter((o) => o.url).map((o) => (
                        <a key={o.method} className={`bl-opt${method === o.method ? " on" : ""}`} href={o.url!}
                          target={o.method === "applecash" ? undefined : "_blank"} rel="noopener noreferrer"
                          onClick={(e) => { setMethod(o.method); setZelleOpen(false); openPayApp(e, o); }}>
                          <b>{o.label}</b><span>{o.handle}</span>
                        </a>
                      ))}
                      {zelle && (
                        <button type="button" className={`bl-opt${zelleOpen ? " on" : ""}`} aria-expanded={zelleOpen} onClick={() => { setZelleOpen((v) => !v); setMethod("zelle"); }}>
                          <b>Zelle</b><span>{zelle.handle}</span>
                        </button>
                      )}
                    </div>
                    {zelle && zelleOpen && (
                      <div className="bl-zelle">
                        <p>Zelle has no link. Send it from your bank&apos;s app:</p>
                        {[["To", zelle.handle], ["Amount", money(r.myShare)]].map(([k, v]) => (
                          <button key={k} type="button" onClick={async () => { if (await copy(v)) setToast(`${k} copied`); }}>
                            <span>{k}</span><b>{v}</b><i>Copy</i>
                          </button>
                        ))}
                        {zelle.recipientName && <p>Your bank should show <b>{zelle.recipientName}</b> before you send. If it shows anyone else, stop.</p>}
                      </div>
                    )}
                    {hint && <p className="bl-muted bl-small">{hint}</p>}
                  </>
                ) : (
                  <p className="bl-muted">{payer} hasn&apos;t added how they get paid yet. Pay them however you usually do.</p>
                )}
                <button type="button" className="bl-btn primary wide" disabled={busy !== null} onClick={() => void run("paid", "markPlanBillPaid", { method })}>
                  {busy === "paid" ? "Saving…" : "I paid"}
                </button>
              </>
            ) : (
              <p className="bl-muted">{r.itemized ? "Tap what you had above to see your share." : `${payer} didn't put you on this bill.`}</p>
            )}
          </div>
        )}

        {/* Whoever paid: how they get paid, who owes, ask them */}
        {r.isPayer && (
          <>
            <div className="bl-card">
              <p className="bl-h">How you get paid back</p>
              {r.payerHasHandles && !editHandles ? (
                <>
                  {/* In full, so details meant for another plan are caught before anyone is asked. */}
                  <dl className="bl-handles">
                    {handleLines(r.myHandles).map((l) => (
                      <div key={l.label}><dt>{l.label}</dt><dd>{l.value}</dd></div>
                    ))}
                  </dl>
                  <div className="bl-row">
                    <p className="bl-muted bl-small">Check these are yours. They&apos;re for this bill only.</p>
                    <button type="button" className="bl-link" onClick={() => setEditHandles(true)}>Change</button>
                  </div>
                </>
              ) : (
                <PayHandlesForm
                  initial={r.myHandles}
                  onSaved={() => {}}
                  onCancel={r.payerHasHandles ? () => setEditHandles(false) : undefined}
                  onSubmit={async (handles) => { if (await run("handles", "setPlanBillHandles", { handles })) setEditHandles(false); }}
                />
              )}
            </div>
            <div className="bl-card" id="paid" style={{ scrollMarginTop: 12 }}>
              <div className="bl-row">
                <p className="bl-h">{paidCount} of {owing.length} paid</p>
                {!anyPaid && <button type="button" className="bl-link" disabled={busy !== null} onClick={async () => { if (await confirmDialog("Remove this bill and start over?", { yes: "Start over", danger: true })) void run("remove", "removePlanBill"); }}>Start over</button>}
              </div>
              <ul className="bl-people">
                {r.people.map((p) => {
                  const asking = toAsk.some((x) => x.userId === p.userId);
                  return (
                    <li key={p.userId}>
                      {!p.paid && (p.share > 0 || r.unclaimed > 0) ? (
                        <input type="checkbox" checked={asking} aria-label={`Ask ${p.name}`}
                          onChange={() => {
                            // Unticked stays unticked: someone who didn't come isn't asked next time either.
                            setSkip((s) => ({ ...s, [p.userId]: asking }));
                            runBillFunction("setPlanBillAsk", { notificationId, ...(token ? { token } : {}), userId: p.userId, ask: !asking })
                              .then((res) => { const b = (res as { bill?: Bill } | null)?.bill; if (b) setBill(b); })
                              .catch(() => {});
                          }} />
                      ) : <span className="bl-nobox" />}
                      <span className="bl-who"><span>{p.name}</span><small className={p.paid?.confirmed ? "ok" : p.paid ? "warn" : ""}>{requestedLine(p, leftOut(p))}</small></span>
                      <span className="bl-price">{money(p.share)}</span>
                      {p.paid?.confirmed ? (
                        <button type="button" className="bl-link" disabled={busy !== null} onClick={() => void run(`c${p.userId}`, "confirmPlanBillPaid", { userId: p.userId, confirmed: false })}>Undo</button>
                      ) : p.share > 0 ? (
                        <button type="button" className={`bl-btn sm ${p.paid ? "primary" : "ghost"}`} disabled={busy !== null} onClick={() => void run(`c${p.userId}`, "confirmPlanBillPaid", { userId: p.userId })}>
                          {p.paid ? "Confirm" : "Mark paid"}
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="bl-btn primary wide" disabled={busy !== null || toAsk.length === 0 || !r.payerHasHandles}
                onClick={async () => {
                  const res = await run<{ bill: Bill; results: Result[] }>("send", "sendPlanBillRequests", { userIds: toAsk.map((p) => p.userId) });
                  if (res) setToast(sentSummary(res.results));
                }}>
                {busy === "send" ? "Sending…" : toAsk.length ? `Send ${toAsk.length} ${toAsk.length === 1 ? "request" : "requests"}` : "Nobody left to ask"}
              </button>
              <p className="bl-muted bl-small">
                {r.payerHasHandles
                  ? "People with the app get a notification, everyone else a text. Each opens their own page with what they owe and how to pay you."
                  : "Add how you get paid back first."}
              </p>
            </div>
          </>
        )}

        {!r.isPayer && !anyPaid && (
          <button type="button" className="bl-link bl-center" disabled={busy !== null}
            onClick={async () => { if (await confirmDialog(`Everyone will pay you back instead of ${payer}. Continue?`, { yes: "Continue" })) void run("payer", "setPlanBillPayer"); }}>
            I paid the bill, not {payer}
          </button>
        )}
      </>
    );
  }

  return (
    <main className="bl">
      <style>{CSS}</style>
      <div className="bl-in">
        <p className="bl-eyebrow">Split the bill</p>
        <h1 className="bl-title">{bill?.title || "Your plan"}</h1>
        {bill?.startsAt && <p className="bl-muted">{new Date(bill.startsAt).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</p>}
        {error && <p className="bl-err" role="alert">{error}</p>}
        {toast && <p className="bl-toast" role="status">{toast}</p>}
        <div className="bl-body">{body}</div>
        <p className="bl-foot">Money goes person to person. Leaf never touches it; it just keeps track.</p>
      </div>
    </main>
  );
}

const CSS = `
.bl{min-height:100vh;background:#faf9f7;color:#17150f;font-family:var(--font-geist-sans,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);-webkit-font-smoothing:antialiased}
.bl-in{max-width:560px;margin:0 auto;padding:32px 16px 48px}
.bl p{margin:0}
.bl-eyebrow,.bl-label{font-family:var(--font-geist-mono,ui-monospace,monospace);font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#8b8578}
.bl-title{font-size:26px;line-height:1.2;font-weight:500;margin:6px 0 2px;overflow-wrap:anywhere}
.bl-muted{color:#6f6a5f;font-size:13px;line-height:1.45}
.bl-small{font-size:12px}
.bl-body{display:grid;gap:14px;margin-top:20px}
.bl-card{background:#fff;border:1px solid rgba(0,0,0,.09);border-radius:14px;padding:16px;display:grid;gap:10px;min-width:0}
.bl-h{font-size:16px;font-weight:600}
.bl-big{font-size:32px;font-weight:600;line-height:1.1;font-variant-numeric:tabular-nums}
.bl-top,.bl-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.bl-top{align-items:flex-start}
.bl-link{border:0;background:none;color:#6f6a5f;font:inherit;font-size:12.5px;text-decoration:underline;text-underline-offset:3px;cursor:pointer;padding:6px 0}
.bl-link:disabled{opacity:.5;cursor:default}
.bl-center{justify-self:center}
.bl-select{font:inherit;font-size:13px;border:1px solid rgba(0,0,0,.18);border-radius:8px;padding:7px 9px;background:#fff;color:#17150f;max-width:100%}
.bl-items,.bl-people{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.bl-pick{display:flex;align-items:center;gap:12px;width:100%;text-align:left;font:inherit;font-size:14px;color:#17150f;background:#fff;border:1px solid rgba(0,0,0,.1);border-radius:10px;padding:10px 12px;cursor:pointer;min-height:44px}
.bl-pick.on{border-color:#253a33;background:#f3f7f5}
.bl-pick:disabled{cursor:default}
.bl-check{width:20px;height:20px;border-radius:999px;border:1px solid rgba(0,0,0,.25);display:grid;place-items:center;flex:none;font-size:12px}
.bl-pick.on .bl-check{background:#253a33;border-color:#253a33;color:#fff}
.bl-item,.bl-who{flex:1;min-width:0;display:grid}
.bl-item span,.bl-who span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bl-item small,.bl-who small{color:#8b8578;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bl-who small.ok{color:#253a33}
.bl-who small.warn{color:#9a3412}
.bl-price{flex:none;font-variant-numeric:tabular-nums;color:#3d3a33}
.bl-chips{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.bl-chip{font:inherit;font-size:13px;font-weight:600;border:1px solid rgba(0,0,0,.18);border-radius:999px;padding:8px 13px;background:#fff;color:#17150f;cursor:pointer;min-height:36px}
.bl-chip.on{background:#17150f;border-color:#17150f;color:#fff}
.bl-chip:disabled{cursor:default;opacity:.6}
.bl-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.bl-fields label{display:grid;gap:4px;min-width:0}
.bl-fields span{font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#8b8578}
.bl-fields input{border:1px solid rgba(0,0,0,.15);border-radius:8px;padding:10px 11px;font:inherit;font-size:16px;color:#17150f;background:#fff;min-width:0;width:100%}
.bl-fields input:focus{outline:none;border-color:#17150f}
.bl-btn{border-radius:10px;padding:12px 16px;font:inherit;font-size:14px;font-weight:600;cursor:pointer;border:1px solid #17150f;text-align:center}
.bl-btn.primary{background:#17150f;color:#fff}
.bl-btn.ghost{background:#fff;color:#17150f;border-color:rgba(0,0,0,.18)}
.bl-btn.sm{padding:7px 12px;font-size:12px;border-radius:8px;flex:none}
.bl-btn.wide{width:100%}
.bl-btn:disabled{opacity:.5;cursor:default}
.bl-file{display:block;position:relative;box-sizing:border-box}
.bl-file input{position:absolute;inset:0;opacity:0;cursor:pointer}
.bl-opts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.bl-opt{display:grid;gap:2px;text-align:left;text-decoration:none;font:inherit;color:#17150f;background:#fff;border:1px solid rgba(0,0,0,.18);border-radius:10px;padding:10px 12px;cursor:pointer;min-width:0}
.bl-opt.on{border-color:#17150f;box-shadow:inset 0 0 0 1px #17150f}
.bl-opt b{font-size:14px;font-weight:600}
.bl-opt span{font-size:12px;color:#6f6a5f;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bl-zelle{display:grid;gap:6px;background:#f6f4ef;border-radius:10px;padding:12px;font-size:13px}
.bl-zelle button{display:flex;gap:10px;align-items:center;border:0;background:#fff;border-radius:8px;padding:9px 11px;font:inherit;font-size:14px;cursor:pointer;color:#17150f;text-align:left}
.bl-zelle button span{color:#8b8578;font-size:12px;width:56px;flex:none}
.bl-zelle button b{flex:1;font-weight:500;min-width:0;overflow-wrap:anywhere}
.bl-zelle button i{font-style:normal;font-size:12px;color:#6f6a5f;text-decoration:underline}
.bl-ok{color:#253a33;font-size:14px;font-weight:500}
.bl-handles{margin:0;display:grid;gap:4px;font-size:14px}
.bl-handles div{display:flex;gap:10px;min-width:0}
.bl-handles dt{color:#8b8578;width:84px;flex:none}
.bl-handles dd{margin:0;min-width:0;overflow-wrap:anywhere;font-weight:500}
.bl-people li{display:flex;align-items:center;gap:10px;border-top:1px solid rgba(0,0,0,.06);padding:8px 0;font-size:14px;min-height:44px}
.bl-people li:first-child{border-top:0}
.bl-people input[type=checkbox]{width:18px;height:18px;flex:none;accent-color:#17150f}
.bl-nobox{width:18px;flex:none}
.bl-err{margin-top:12px!important;color:#b91c1c;font-size:13px}
.bl-qty{display:flex;align-items:center;gap:8px;padding:6px 4px 2px 44px;font-size:13px;color:#6f6a5f;flex-wrap:wrap}
.bl-qty b{min-width:20px;text-align:center;color:#17150f;font-variant-numeric:tabular-nums}
.bl-qty button{display:grid;place-items:center;width:32px;height:32px;padding:0;border-radius:999px;flex:none;font:inherit;font-size:16px;border:1px solid rgba(0,0,0,.18);background:#fff;color:#17150f;cursor:pointer}
.bl-qty button:disabled{opacity:.4;cursor:default}
.bl-line{display:flex;gap:6px;align-items:stretch;min-width:0}
.bl-line .bl-pick{flex:1;min-width:0;width:auto}
.bl-pctbtn{flex:none;width:40px;border:1px solid rgba(0,0,0,.1);border-radius:10px;background:#fff;color:#6f6a5f;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.bl-pctbtn.on{background:#17150f;border-color:#17150f;color:#fff}
.bl-pctbtn:disabled{cursor:default;opacity:.6}
.bl-items .bl-pct{margin-top:6px}
.bl-picks{display:flex;gap:18px;flex-wrap:wrap}
.bl-picks .bl-link{white-space:nowrap}
.bl-sum{display:grid;border-top:1px solid rgba(0,0,0,.07);padding-top:10px}
.bl-sum .bl-pct{margin:2px 0 8px}
.bl-sumrow{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:40px;border-top:1px solid rgba(0,0,0,.06);font-size:14px;color:#3d3a33}
.bl-sum>.bl-label+.bl-sumrow{border-top:0}
.bl-sumrow small{color:#8b8578;font-size:12px}
.bl-sumwho{display:block}
.bl-amt{display:inline-flex;align-items:center;gap:12px;flex:none;font-variant-numeric:tabular-nums;color:#17150f}
.bl-amt .bl-link,.bl-act{width:32px;flex:none;text-align:right}
.bl-x{text-decoration:none;font-size:13px;padding:6px 0}
.bl-sumrow{padding:4px 0}
.bl-sum .bl-chips{gap:5px;flex-wrap:nowrap}
.bl-sum .bl-chip{padding:7px 0;flex:1;min-width:0;font-size:12.5px}
.bl-sumtotal{border-top-color:rgba(0,0,0,.25);font-weight:600;color:#17150f}
.bl-sumtotal .bl-amt{font-size:16px}
.bl-sumedit{display:flex;gap:8px;align-items:center}
.bl-sumedit input{flex:1;min-width:0;border:1px solid rgba(0,0,0,.15);border-radius:8px;padding:9px 11px;font:inherit;font-size:16px;color:#17150f;background:#fff}
.bl-sumedit input:focus{outline:none;border-color:#17150f}
.bl-pct{display:grid;gap:8px;background:#f6f4ef;border-radius:10px;padding:12px;font-size:14px;min-width:0}
.bl-pct>label{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}
.bl-pct>label small{color:#8b8578;font-size:12px}
.bl-pct .bl-err{margin-top:0!important}
.bl-pctbox{display:inline-flex;align-items:center;gap:4px;flex:none;color:#8b8578}
.bl-pctbox input{width:64px;border:1px solid rgba(0,0,0,.15);border-radius:8px;padding:8px 9px;font:inherit;font-size:16px;text-align:right;color:#17150f;background:#fff}
.bl-pctbox input:focus{outline:none;border-color:#17150f}
.bl-toast{margin-top:12px!important;background:#17150f;color:#fff;border-radius:10px;padding:10px 12px;font-size:13px;line-height:1.45}
.bl-foot{margin-top:22px!important;color:#8b8578;font-size:12px;text-align:center}
@media (max-width:380px){.bl-fields{grid-template-columns:1fr}}
`;

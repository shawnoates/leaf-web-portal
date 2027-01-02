"use client";

/**
 * The past-plan recap's money rows: who has paid, linking to where it's
 * managed. A plan can have either, both or neither of:
 *   - a bill split afterwards (getPlanBill, server: cloud/plan-bill.js) → /bill
 *   - money collected on the plan itself (getP2pRoster) → /pay/[planId]
 * Renders nothing when there's neither. The server only shows a bill to
 * people on the plan, so an owner who wasn't on it gets no bill row.
 * Mount with `key={planId}`: state belongs to one plan.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Receipt } from "lucide-react";
import Parse from "@/lib/parse-client";
import { p2pMoney } from "@/lib/p2p";
import PlanPaymentsProgress, { PaidNames, type P2pRosterSummary } from "./PlanPaymentsProgress";

const FOCUS_RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2";

/** The parts of getPlanBill's bill this row reads. Amounts in dollars. */
type BillSummary = {
  url: string;
  receipt: {
    total: number;
    isPayer: boolean;
    payer: { name: string } | null;
    people: { name: string; share: number; paid: { confirmed: boolean } | null }[];
  } | null;
};

/** Not this person's to see, or not there: no row, rather than an error. */
function hidden(e: unknown): null {
  const code = (e as { code?: number } | null)?.code;
  if (code === 403 || code === 404) return null;
  throw e;
}

export default function PastPlanPayments({ planId }: { planId: string }) {
  const [bill, setBill] = useState<BillSummary | null>(null);
  const [roster, setRoster] = useState<P2pRosterSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const fail = () => { if (!cancelled) setFailed(true); };
    Parse.Cloud.run("getPlanBill", { eventGroupId: planId })
      .then((r: { bill: BillSummary }) => r.bill, hidden)
      .then((b: BillSummary | null) => { if (!cancelled) setBill(b?.receipt ? b : null); })
      .catch(fail);
    Parse.Cloud.run("getP2pRoster", { eventGroupId: planId })
      .then((r: P2pRosterSummary) => r, hidden)
      .then((r: P2pRosterSummary | null) => { if (!cancelled) setRoster(r?.p2pPayment ? r : null); })
      .catch(fail);
    return () => { cancelled = true; };
  }, [planId, attempt]);

  if (!bill && !roster && !failed) return null;

  return (
    <section>
      <h4 className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-3">Payments</h4>
      <div className="space-y-2">
        {bill && <BillRow bill={bill} />}
        {roster && <PlanPaymentsProgress planId={planId} roster={roster} focusRing={FOCUS_RING} showNames />}
        {failed && (
          <p className="text-sm text-zinc-500">
            Couldn&apos;t load all payments.{" "}
            <button
              type="button"
              onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}
              className={`underline underline-offset-2 text-zinc-900 ${FOCUS_RING}`}
            >
              Try again
            </button>
          </p>
        )}
      </div>
    </section>
  );
}

function BillRow({ bill }: { bill: BillSummary }) {
  const receipt = bill.receipt;
  if (!receipt) return null;
  // Counted as the bill page counts it: saying you paid is paid, until whoever paid says otherwise.
  const owing = receipt.people.filter((p) => p.share > 0);
  const paid = owing.filter((p) => p.paid).length;
  const pct = owing.length ? Math.round((paid / owing.length) * 100) : 0;
  // The signed link's path, so it opens on whichever host the dashboard is on.
  const { pathname, search } = new URL(bill.url);
  // Only whoever paid has the who's-paid list on the page to jump to.
  const href = `${pathname}${search}${receipt.isPayer ? "#paid" : ""}`;

  return (
    <Link
      href={href}
      prefetch={false}
      className={`block rounded-xl border border-zinc-200 bg-white px-4 py-3 no-underline hover:border-zinc-300 transition-colors ${FOCUS_RING}`}
    >
      <div className="flex items-center gap-2">
        <Receipt className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden />
        <p className="flex-1 min-w-0 text-sm text-zinc-900">
          <span className="font-semibold">{p2pMoney(Math.round(receipt.total * 100))}</span>
          <span className="text-zinc-500">
            {" "}bill · {receipt.isPayer ? "you paid" : `${receipt.payer?.name || "someone"} paid`}
          </span>
        </p>
        <span className="shrink-0 inline-flex items-center text-xs font-medium text-zinc-600">
          See the bill
          <ChevronRight className="w-3.5 h-3.5" aria-hidden />
        </span>
      </div>
      {owing.length > 0 && (
        <div
          className="mt-2 h-1.5 rounded-full bg-zinc-100 overflow-hidden"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Paid back so far"
        >
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="mt-1.5 text-xs text-zinc-500">
        {owing.length ? `${paid} of ${owing.length} paid back` : "No one owes anything yet"}
      </p>
      <PaidNames
        people={owing.map((p) => ({ name: p.name, state: p.paid ? (p.paid.confirmed ? "paid" : "claimed") : "waiting" }))}
      />
    </Link>
  );
}

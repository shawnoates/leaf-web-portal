"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Lock, Unlock, X } from "lucide-react";
import { run, dayLabel, timeLabel, type CrewAuth } from "@/lib/crew";
import { Mono } from "@/components/crew/CrewShell";
import { photoToBase64 } from "@/components/crew/CrewMoneyCard";

// Leaf perks (CREW_OFFERS_SPEC.md §1): paid by Leaf. The first unlocks when
// a friend joins; the rest from goals the crew reaches. Use it on a night,
// then after the night send the receipt and Leaf pays it back.

type PerkNight = { cycleId: string; date: string | null; time: string | null; state: string; place: string | null; going: number; perkId?: string | null };
type PerkCard = {
  id: string | null;
  goal: string;
  label: string;
  perk: string;
  why?: string | null;
  capCents: number;
  /** The most it pays, all told (5 people's worth); older servers don't send it. */
  maxCents?: number;
  state: null | "unlocked" | "attached" | "approved" | "flagged" | "paid";
  night?: PerkNight | null;
  nightDate?: string | null;
  claim?: { receiptCents: number; checkedIn: number; payCents: number; paidAt: string | null } | null;
  have?: number;
  need?: number;
  left?: string;
};
type PayTo = { venmo: string | null; zelle: string | null; zelleName: string | null };
type PerksData = { perks: PerkCard[]; nights: PerkNight[]; usedMonths?: string[]; off?: string; payTo?: PayTo };

const money = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
/** The most a perk pays, all told: 5 people's worth. */
const total = (p: { capCents: number; maxCents?: number }) => money(p.maxCents ?? p.capCents * 5);
/** "$5 each, $25 total": a perk pays per person who checks in, up to a total. */
const upTo = (p: { capCents: number; maxCents?: number }) => `${money(p.capCents)} each, ${total(p)} total`;
/** Goals with a clay icon in public/friend-mode/perks/<goal>.webp. */
const ICONS = new Set(["first", "nights", "checkins", "new_spots", "new_people", "streak"]);
const nightLabel = (n: { date: string | null; time: string | null }) => (n.date ? `${dayLabel(n.date)}${n.time ? `, ${timeLabel(n.time)}` : ""}` : "Date being picked");
const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const pill = "inline-flex h-8 items-center self-start rounded-full px-3 text-[12.5px] font-extrabold transition disabled:opacity-50";
const field = "h-11 w-full rounded-xl border border-fm-line bg-fm-canvas px-3 text-[16px] text-fm-ink placeholder:text-fm-muted focus:border-fm-accent focus:outline-none";

export function LeafPerks({ auth, onInvite }: { auth: CrewAuth; onInvite?: () => void }) {
  const [data, setData] = useState<PerksData | null>(null);
  const [useFor, setUseFor] = useState<PerkCard | null>(null);
  const [claimFor, setClaimFor] = useState<PerkCard | null>(null);

  const load = useCallback(async () => {
    try { setData(await run<PerksData>("getCrewPerks", auth)); } catch { /* the section just doesn't show */ }
  }, [auth]);
  // Deferred a tick, as in TextedFriendsCard (react-hooks/set-state-in-effect).
  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  if (!data || data.off || !data.perks.length) return null;
  const ready = data.perks.filter((p) => p.state).length;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <Mono className="text-fm-accent">Leaf perks · on us</Mono>
        {ready > 0 && <span className="text-xs text-fm-muted">{ready} ready</span>}
      </div>
      <ul className="no-scrollbar -mx-5 -my-1 flex snap-x gap-2.5 overflow-x-auto px-5 py-1 scroll-pl-5 lg:mx-0 lg:px-0">
        {data.perks.map((p) => (
          <li key={p.id || p.goal} className="flex w-[220px] shrink-0 snap-start">
            <Card p={p} onUse={() => setUseFor(p)} onClaim={() => setClaimFor(p)} onInvite={onInvite} onDrop={async () => { await run("dropLeafPerk", auth, { perkId: p.id }); load(); }} />
          </li>
        ))}
      </ul>
      <p className="m-0 text-xs text-fm-muted">Meet up, check in, try new spots, bring new people: each goal unlocks a perk, then starts again. One Leaf perk a month, paid back after the night for everyone who checks in.</p>
      {useFor && <UseSheet auth={auth} perk={useFor} nights={data.nights} onClose={() => setUseFor(null)} onDone={() => { setUseFor(null); load(); }} />}
      {claimFor && <ClaimSheet auth={auth} perk={claimFor} payTo={data.payTo} onClose={() => setClaimFor(null)} onDone={() => { setClaimFor(null); load(); }} />}
    </section>
  );
}

function Card({ p, onUse, onClaim, onInvite, onDrop }: { p: PerkCard; onUse: () => void; onClaim: () => void; onInvite?: () => void; onDrop: () => void }) {
  const [busy, setBusy] = useState(false);
  if (p.state === "unlocked") {
    return (
      <div className="flex w-full flex-col gap-2 rounded-[18px] bg-fm-accent p-3.5 text-fm-canvas">
        <div className="flex items-center justify-between"><Mono className="text-[10px]">{p.label} · ready</Mono><Unlock size={14} /></div>
        <b className="text-[16px] leading-tight">{p.perk}</b>
        <span className="text-xs">Up to {upTo(p)}{p.why ? `, ${p.why}` : ""}, at any place you pick</span>
        <button type="button" onClick={onUse} className={`${pill} mt-auto bg-fm-canvas text-fm-accent`}>Use it</button>
      </div>
    );
  }
  if (p.state) {
    const n = p.night;
    const past = n ? (n.state === "done" || (!!n.date && n.date < todayYmd())) : !!p.nightDate && p.nightDate < todayYmd();
    return (
      <div className="flex w-full flex-col gap-2 rounded-[18px] border border-fm-accent/50 bg-fm-surface p-3.5">
        <Mono className="text-[10px] text-fm-accent">
          {p.state === "attached" ? (past ? "Get it back" : "Leaf perk · on a night") : p.state === "paid" ? "Paid" : p.state === "flagged" ? "Leaf is checking" : "On its way"}
        </Mono>
        <b className="text-[15.5px] leading-tight">{p.perk}{n?.place ? ` at ${n.place}` : ""}</b>
        {p.state === "attached" && !past && (
          <>
            <span className="text-xs text-fm-ink-2">{n ? nightLabel(n) : ""}. Up to {upTo(p)}. Check in when you get there: Leaf pays back the people who do.</span>
            <div className="mt-auto flex gap-3 text-xs">
              <button type="button" onClick={onUse} className="text-fm-muted underline">Move it</button>
              <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await onDrop(); } finally { setBusy(false); } }} className="text-fm-muted underline">Take it off</button>
            </div>
          </>
        )}
        {p.state === "attached" && past && (
          <>
            <span className="text-xs text-fm-ink-2">Send the receipt and Leaf pays back up to {money(p.capCents)} for each person who checked in, {total(p)} at most.</span>
            <button type="button" onClick={onClaim} className={`${pill} mt-auto bg-fm-accent text-fm-canvas`}>Send the receipt</button>
          </>
        )}
        {p.claim && p.state !== "attached" && (
          <span className="text-xs text-fm-ink-2">
            {p.state === "paid" ? `Leaf sent ${money(p.claim.payCents)}.`
              : p.state === "flagged" ? "Leaf is taking a look at the receipt and will text you."
              : `${money(p.claim.payCents)} for ${p.claim.checkedIn} checked in. Leaf is sending it, usually within 2 days.`}
          </span>
        )}
      </div>
    );
  }
  const pct = p.need ? Math.round(((p.have || 0) / p.need) * 100) : 0;
  return (
    <div className="flex w-full flex-col gap-2 rounded-[18px] border border-fm-line bg-fm-surface p-3.5">
      <div className="flex items-center justify-between">
        <Mono className="text-[10px] text-fm-muted">{p.label}{p.goal !== "first" && p.need ? ` · ${p.have} of ${p.need}` : ""}</Mono>
        {ICONS.has(p.goal)
          // eslint-disable-next-line @next/next/no-img-element -- 160px clay icons, already sized
          ? <img src={`/friend-mode/perks/${p.goal}.webp`} alt="" width={22} height={22} className="-my-1 size-[22px] shrink-0 object-contain" />
          : <Lock size={14} aria-hidden />}
      </div>
      <b className="text-[16px] leading-tight text-fm-ink/80">{p.perk}</b>
      <div className="h-[5px] overflow-hidden rounded bg-fm-line"><div className="h-full bg-[#f5c84b]" style={{ width: `${pct}%` }} /></div>
      <span className="text-xs font-bold text-[#f5c84b]">{p.left}</span>
      {p.goal === "first" && onInvite && (
        <button type="button" onClick={onInvite} className={`${pill} mt-auto border border-fm-line text-fm-ink`}>Invite friends</button>
      )}
    </div>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-t-3xl border border-fm-line bg-fm-surface px-5 pb-5 pt-4 sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <b className="text-[17px]">{title}</b>
          <button type="button" onClick={onClose} aria-label="Close" className="text-fm-muted"><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function UseSheet({ auth, perk, nights, onClose, onDone }: { auth: CrewAuth; perk: PerkCard; nights: PerkNight[]; onClose: () => void; onDone: () => void }) {
  const choices = nights.filter((n) => !n.perkId || n.perkId === perk.id);
  const [pick, setPick] = useState<string | null>(perk.night?.cycleId || choices.find((n) => !n.perkId)?.cycleId || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const chosen = nights.find((n) => n.cycleId === pick);
  const go = async () => {
    if (!pick) return;
    setBusy(true); setError("");
    try { await run("useLeafPerk", auth, { perkId: perk.id, cycleId: pick }); onDone(); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't add it."); }
    finally { setBusy(false); }
  };
  return (
    <Sheet title={`Use your ${perk.perk.toLowerCase()} on…`} onClose={onClose}>
      {!nights.length && <p className="m-0 text-sm text-fm-ink-2">No night planned yet. Plan one and use it there: your perk waits until then.</p>}
      {nights.map((n) => {
        const taken = !!n.perkId && n.perkId !== perk.id;
        const on = pick === n.cycleId;
        return (
          <button key={n.cycleId} type="button" disabled={taken} onClick={() => setPick(n.cycleId)}
            className={`flex items-center justify-between rounded-2xl border px-3 py-2.5 text-left ${on ? "border-2 border-fm-accent" : "border-fm-line"} ${taken ? "opacity-50" : ""}`}>
            <span className="flex flex-col">
              <b className="text-[14px]">{nightLabel(n)}</b>
              <span className="text-xs text-fm-muted">{n.place || "Place being picked"}{n.going ? ` · ${n.going} going` : ""}</span>
            </span>
            {taken ? <span className="text-xs text-fm-muted">Has a perk already</span>
              : <span className={`h-5 w-5 rounded-full border-2 ${on ? "border-fm-accent bg-fm-accent" : "border-fm-line"}`} />}
          </button>
        );
      })}
      {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}
      {nights.length > 0 && (
        <button type="button" disabled={!pick || busy} onClick={go} className="h-12 rounded-full bg-fm-accent font-extrabold text-fm-canvas disabled:opacity-50">
          {busy ? "Adding…" : chosen?.date ? `Use it ${dayLabel(chosen.date)}` : "Use it"}
        </button>
      )}
    </Sheet>
  );
}

// Leaf sends by hand: Venmo or Zelle only (fewer accounts than the bill split's four).
const METHODS = [["venmo", "Venmo", "@username"], ["zelle", "Zelle", "phone or email"]] as const;

function ClaimSheet({ auth, perk, payTo, onClose, onDone }: { auth: CrewAuth; perk: PerkCard; payTo?: PayTo; onClose: () => void; onDone: () => void }) {
  // Filled in from what they saved for the bill split; whatever they send is saved back.
  const first = payTo?.venmo ? "venmo" : payTo?.zelle ? "zelle" : "venmo";
  const [method, setMethod] = useState<string>(first);
  const [venmo, setVenmo] = useState(payTo?.venmo ? `@${payTo.venmo}` : "");
  const [zelle, setZelle] = useState(payTo?.zelle || "");
  const [zelleName, setZelleName] = useState(payTo?.zelleName || "");
  const handle = method === "venmo" ? venmo : zelle;
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const send = async () => {
    setBusy(true); setError("");
    try {
      if (photo && perk.night) {
        const { b64, type } = await photoToBase64(photo);
        try { await run("uploadCrewReceipt", auth, { cycleId: perk.night.cycleId, imageBase64: b64, mimeType: type }); }
        catch (e) { if (!/already has a receipt/i.test(e instanceof Error ? e.message : "")) throw e; }
      }
      await run("claimLeafPerk", auth, { perkId: perk.id, payoutMethod: method, payoutHandle: handle, zelleName: method === "zelle" ? zelleName : "" });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send it.");
    } finally { setBusy(false); }
  };
  const m = METHODS.find((x) => x[0] === method)!;
  return (
    <Sheet title={`Get your ${perk.perk.toLowerCase()} back`} onClose={onClose}>
      <p className="m-0 text-sm text-fm-ink-2">Leaf pays back the receipt, up to {money(perk.capCents)} for each person who checked in{perk.night?.place ? ` at ${perk.night.place}` : ""}, {total(perk)} at most.</p>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
      <button type="button" onClick={() => fileRef.current?.click()} className="flex h-12 items-center justify-center rounded-xl border border-dashed border-fm-line text-sm text-fm-ink-2">
        {photo ? `🧾 ${photo.name}` : "📷 Add the receipt"}
      </button>
      <p className="m-0 -mt-1 text-xs text-fm-muted">Already added it for the bill split? Skip this.</p>
      <div className="flex flex-wrap gap-2">
        {METHODS.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setMethod(id)}
            className={`h-9 rounded-full border px-3 text-[13px] font-semibold ${method === id ? "border-fm-accent bg-fm-accent text-fm-canvas" : "border-fm-line"}`}>{label}</button>
        ))}
      </div>
      <p className="m-0 -mb-1 text-xs text-fm-muted">Where should Leaf send it?</p>
      {method === "venmo"
        ? <input className={field} placeholder="Your Venmo @username" value={venmo} onChange={(e) => setVenmo(e.target.value)} aria-label={`${m[1]} username`} />
        : (
          <>
            <input className={field} placeholder="Zelle phone or email" value={zelle} onChange={(e) => setZelle(e.target.value)} aria-label="Zelle phone or email" />
            <input className={field} placeholder="Name on your bank account" value={zelleName} onChange={(e) => setZelleName(e.target.value)} aria-label="Name on your bank account" />
          </>
        )}
      {error && <p className="m-0 text-sm text-fm-danger">{error}</p>}
      <button type="button" disabled={busy || !handle.trim() || (method === "zelle" && zelleName.trim().length < 2)} onClick={send} className="h-12 rounded-full bg-fm-accent font-extrabold text-fm-canvas disabled:opacity-50">
        {busy ? "Sending…" : "Send to Leaf"}
      </button>
    </Sheet>
  );
}

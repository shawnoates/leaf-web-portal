"use client";

/**
 * Make it a moment (server: crew-moments.js). On a booked birthday party,
 * everyone going can order extras Leaf sets up at the place: a cake at 9pm, a
 * bottle on arrival, balloons, a photographer. Whoever orders pays Leaf the
 * full price by card; if they split it, the people they picked pay them back
 * on Venmo / Cash App / PayPal / Zelle (like Split something). The birthday
 * person can be left out of the split, and surprises are hidden from them.
 * The host can turn guests' ordering off, or take items off the menu.
 */

import { useState } from "react";
import { Check, X } from "lucide-react";
import { openPayApp } from "@/lib/p2p";
import { run, type CrewAuth, type CrewMoments, type CrewMomentOrder } from "@/lib/crew";
import { Button, Eyebrow, Mono } from "@/components/crew/CrewShell";
import { HandlesForm } from "@/components/crew/CrewMoneyCard";
import { track } from "@/lib/track";

const money = (cents: number) => `$${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;
const first = (name?: string | null) => (name || "").split(/\s+/)[0] || "them";

/**
 * The moment's claymation picture (public/friend-mode/addons/<file>.jpg, the
 * same set as Split something), or its emoji until that picture exists.
 */
const ART: Record<string, string> = {
  custom: "custom", cake: "cake", bottle: "champagne", balloons: "balloons", photo1: "photographer", photo2: "photographer",
  giftFlowers: "gift-flowers", giftWine: "gift-wine", giftChocolates: "gift-chocolates", giftCandle: "gift-candle",
};
function MomentArt({ keyName, emoji, small = false }: { keyName: string; emoji: string; small?: boolean }) {
  const [failed, setFailed] = useState(false);
  const box = small ? "h-11 w-11 rounded-2xl text-[22px]" : "aspect-[4/3] w-full text-[56px]";
  return (
    <span className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-fm-canvas ${box}`} aria-hidden>
      {failed || !ART[keyName] ? emoji : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/friend-mode/addons/${ART[keyName]}.jpg`} alt="" className="h-full w-full object-cover"
          onError={() => setFailed(true)}
          ref={(el) => { if (el?.complete && el.naturalWidth === 0) setFailed(true); }}
        />
      )}
    </span>
  );
}

/** One card in the moments carousel. */
function MomentTile({ artKey, emoji, label, price, note, on, blocked, teaser, action, extra = null, hostX }: {
  artKey: string; emoji: string; label: string; price: React.ReactNode; note: string | null;
  on: boolean; blocked: boolean; teaser?: boolean; action: React.ReactNode; extra?: React.ReactNode;
  hostX: { hidden: boolean; label: string; onClick: () => void } | null;
}) {
  return (
    <li className={`relative flex w-[78%] max-w-[300px] shrink-0 lg:w-[240px] snap-start flex-col overflow-hidden rounded-3xl border bg-fm-card transition ${on ? "border-fm-accent" : "border-transparent"} ${blocked ? "opacity-50" : ""}`}>
      <MomentArt keyName={artKey} emoji={emoji} />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="m-0 text-[15px] font-semibold leading-snug text-fm-ink">{label}</p>
        <p className="m-0 text-sm text-fm-ink-2">{price}</p>
        {extra}
        {note && <p className="m-0 text-xs leading-relaxed text-fm-muted">{note}</p>}
        {!teaser && <div className="mt-auto pt-1">{action}</div>}
      </div>
      {hostX && (
        <button type="button" aria-label={hostX.hidden ? `Put ${hostX.label} back` : `Take ${hostX.label} off`} onClick={hostX.onClick}
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-fm-canvas/90 text-fm-ink">
          {hostX.hidden ? "+" : <X size={16} />}
        </button>
      )}
    </li>
  );
}

export default function CrewMomentsCard({
  moments: m,
  auth,
  meId,
  onChange,
}: {
  moments: CrewMoments;
  auth: CrewAuth;
  meId: string;
  onChange: (next: CrewMoments | null) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [split, setSplit] = useState(false);
  const iAmBirthday = m.birthdayOfId === meId;
  // Everyone going splits by default; one tap leaves the birthday person out.
  const [splitIds, setSplitIds] = useState<string[]>(() => m.going.map((g) => g.userId));
  const [surprise, setSurprise] = useState(true);
  // Each gift's tag: the note to the birthday person.
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [needsHandles, setNeedsHandles] = useState(false);
  const [settings, setSettings] = useState(false);

  const call = async (key: string, name: string, params: Record<string, unknown> = {}) => {
    setBusy(key); setError("");
    try {
      const res = await run<{ moments: CrewMoments | null; checkoutUrl?: string }>(name, auth, { cycleId: m.cycleId, ...params });
      if (res.checkoutUrl) { window.location.href = res.checkoutUrl; return true; }
      onChange(res.moments);
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Something went wrong.";
      if (/how you get paid/i.test(msg)) setNeedsHandles(true);
      setError(msg);
      return false;
    } finally { setBusy((b) => (b === key ? null : b)); }
  };

  // Something already ordered shows as its order above, not on the menu.
  // Gifts are for the birthday person, so they don't see them (the host might not be them).
  const menu = m.menu.filter((i) => !i.taken && (!i.hidden || m.isHost) && !(iAmBirthday && (i.gift || i.giftCard)));
  // The carousel: one card each, one Photographer card (1 or 2 hours on it), and one Send a gift card.
  const photos = menu.filter((i) => i.key.startsWith("photo"));
  const giftItems = menu.filter((i) => i.gift);
  const singles = menu.filter((i) => !i.key.startsWith("photo") && !i.gift);
  const [photoKey, setPhotoKey] = useState("photo1");
  const [giftOpen, setGiftOpen] = useState(false);
  // A gift card from everyone: the value picked.
  const cardItem = m.menu.find((i) => i.giftCard);
  const [cardAmount, setCardAmount] = useState(cardItem?.amounts?.[2]?.amountCents ?? cardItem?.amounts?.[0]?.amountCents ?? 0);
  const cardPrice = cardItem?.amounts?.find((a) => a.amountCents === cardAmount)?.cents ?? cardItem?.cents ?? 0;
  const priceOf = (k: string) => (k === cardItem?.key ? cardPrice : m.menu.find((i) => i.key === k)?.cents || 0);
  const hideKeys = (keys: string[], hide: boolean) =>
    void call(`hide-${keys[0]}`, "setCrewMomentsSettings", { hidden: hide ? [...new Set([...m.hidden, ...keys])] : m.hidden.filter((k) => !keys.includes(k)) });
  const orderable = (key: string) => {
    const i = m.menu.find((x) => x.key === key);
    return Boolean(i && !i.tooLate && !i.taken && !i.hidden);
  };
  const toggle = (key: string) => {
    if (!orderable(key)) return;
    // One photographer a night: the two lengths swap.
    const slot = (k: string) => (k.startsWith("photo") ? "photo" : k);
    setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p.filter((k) => slot(k) !== slot(key)), key]));
  };
  const total = picked.reduce((s, k) => s + priceOf(k), 0);
  const isGift = (k: string) => Boolean(m.menu.find((i) => i.key === k)?.gift);
  // Everything can be split, gifts too (a split gift is from all of you).
  const shared = picked;
  const gifts = picked.filter(isGift);
  const sharedTotal = shared.reduce((s, k) => s + priceOf(k), 0);
  const splitting = split && shared.length > 0;
  const splitters = splitting ? [...new Set([...splitIds, meId])] : [];
  const each = splitters.length ? Math.ceil(sharedTotal / splitters.length) : sharedTotal;
  const notesMissing = gifts.some((k) => (notes[k] || "").trim().length < 2);
  const birthday = m.going.find((g) => g.userId === m.birthdayOfId);

  const order = () => {
    track("crew_moment_order", { keys: picked.join(","), split: split ? splitters.length : 0 });
    void call("order", "orderCrewMoments", {
      items: picked.map((key) => (isGift(key) ? { key, note: (notes[key] || "").trim() } : key === cardItem?.key ? { key, amountCents: cardAmount } : { key })),
      split: splitting ? splitters : null,
      surprise: iAmBirthday ? false : surprise,
      returnUrl: window.location.href,
    });
  };

  return (
    <section className="flex flex-col gap-4 rounded-[28px] border border-fm-line-dim bg-fm-surface p-5 lg:p-7">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Eyebrow>Make it a moment</Eyebrow>
          <p className="m-0 mt-1 font-fm-serif text-[24px] leading-tight">
            {m.teaser ? "Leaf can set these up once the night’s picked" : m.open ? `Leaf sets it up at ${m.venue}` : `At ${m.venue}`}
          </p>
        </div>
        {m.isHost && (m.open || m.teaser) && (
          <button type="button" className="shrink-0 text-xs text-fm-muted underline" onClick={() => setSettings((s) => !s)}>
            {settings ? "Done" : "Settings"}
          </button>
        )}
      </div>

      {m.isHost && settings && (
        <div className="flex flex-col gap-2 rounded-2xl bg-fm-canvas p-4 text-sm">
          <label className="flex items-center justify-between gap-3">
            <span>Let guests add moments</span>
            <input
              type="checkbox" className="h-5 w-5 accent-[var(--fm-accent)]" checked={!m.off} disabled={busy !== null}
              onChange={(e) => void call("off", "setCrewMomentsSettings", { off: !e.target.checked })}
            />
          </label>
          <p className="m-0 text-xs text-fm-muted">
            {m.off ? "Guests only see gifts now. Orders already paid still happen." : <>Tap <span aria-hidden className="mx-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-fm-canvas/90 align-middle text-fm-ink"><X size={11} /></span><span className="sr-only">×</span> on anything you don’t want offered. Gifts always stay.</>}
          </p>
        </div>
      )}

      {iAmBirthday && m.secret > 0 && (
        <p className="m-0 rounded-2xl bg-fm-canvas px-4 py-3 text-[15px]">Something&rsquo;s planned 🤫</p>
      )}

      {m.orders.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {m.orders.map((o) => (
            <OrderRow key={o.id} o={o} busy={busy} auth={auth} call={call} />
          ))}
        </ul>
      )}

      {(m.canOrder || m.teaser) && (
        <>
          {m.suggested && !m.teaser && (
            <button
              type="button"
              className="flex items-center justify-between gap-3 rounded-2xl border border-fm-accent/60 bg-fm-accent/10 px-4 py-3 text-left"
              onClick={() => { track("crew_moment_suggested", { keys: m.suggested!.keys.join(",") }); setPicked(m.suggested!.keys.filter(orderable)); }}
            >
              <span className="min-w-0">
                <span className="block text-xs font-semibold uppercase tracking-wide text-fm-accent">Leaf suggests</span>
                <span className="block text-[15px] text-fm-ink">
                  {m.suggested.keys.map((k) => m.menu.find((i) => i.key === k)?.label).filter(Boolean).join(" + ")}
                </span>
              </span>
              <span className="shrink-0 text-right text-sm">
                <b className="block text-fm-ink">{money(m.suggested.cents)}</b>
                <span className="text-xs text-fm-muted">~{money(Math.ceil(m.suggested.cents / Math.max(1, m.suggested.people)))} each</span>
              </span>
            </button>
          )}

          <ul className="-mx-5 m-0 flex list-none snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-5 px-5 pb-1 [scrollbar-width:none] lg:-mx-7 lg:scroll-px-7 lg:px-7" aria-label="Moments to add">
            {singles.map((i) => {
              const on = picked.includes(i.key);
              if (i.giftCard) {
                const blocked = i.taken || i.hidden;
                return (
                  <MomentTile key={i.key} artKey={i.key} emoji={i.emoji} label={i.label} on={on} blocked={blocked}
                    price={i.hidden ? "Off the menu" : i.taken ? "Already started" : <><b className="font-semibold text-fm-ink">{money(cardAmount)}</b><span className="text-fm-muted"> card · {money(cardPrice)} with Leaf&rsquo;s fee</span></>}
                    note={blocked ? null : i.note} teaser={m.teaser}
                    extra={!blocked ? (
                      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Card value">
                        {(i.amounts || []).map((a) => (
                          <button key={a.amountCents} type="button" role="radio" aria-checked={a.amountCents === cardAmount} onClick={() => setCardAmount(a.amountCents)}
                            className={`h-8 rounded-full border px-3 text-xs font-semibold ${a.amountCents === cardAmount ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink-2"}`}>
                            {money(a.amountCents)}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    action={<Button small disabled={blocked} onClick={() => {
                      // Everyone chips in by default, the birthday person left out.
                      if (!on) { setSplit(true); if (m.birthdayOfId) setSplitIds((ids) => ids.filter((x) => x !== m.birthdayOfId)); }
                      toggle(i.key);
                    }}>{on ? <span className="inline-flex items-center gap-1.5"><Check size={16} aria-hidden /> Added</span> : "Chip in together"}</Button>}
                    hostX={null}
                  />
                );
              }
              const blocked = i.taken || i.tooLate || i.hidden;
              return (
                <MomentTile key={i.key} artKey={i.key} emoji={i.emoji} label={i.label} on={on} blocked={blocked}
                  price={i.hidden ? "Off the menu" : i.tooLate ? "Too close to the night" : <><b className="font-semibold text-fm-ink">{money(i.cents)}</b>{i.atLabel && i.key === "cake" ? <span className="text-fm-muted"> · at {i.atLabel}</span> : null}</>}
                  note={blocked ? null : i.note} teaser={m.teaser}
                  action={<Button small disabled={blocked} onClick={() => toggle(i.key)}>{on ? <span className="inline-flex items-center gap-1.5"><Check size={16} aria-hidden /> Added</span> : "Add"}</Button>}
                  hostX={m.isHost && settings ? { hidden: i.hidden, label: i.label, onClick: () => hideKeys([i.key], !i.hidden) } : null}
                />
              );
            })}

            {/* One photographer card; how long is a choice on it. */}
            {photos.length > 0 && (() => {
              const cur = photos.find((p) => p.key === photoKey) || photos[0];
              const on = photos.some((p) => picked.includes(p.key));
              const blocked = cur.taken || cur.tooLate || cur.hidden;
              return (
                <MomentTile key="photo" artKey="photo1" emoji="📸" label="Photographer" on={on} blocked={blocked}
                  price={cur.hidden ? "Off the menu" : cur.tooLate ? "Too close to the night" : <b className="font-semibold text-fm-ink">{money(cur.cents)}</b>}
                  note={blocked ? null : cur.note} teaser={m.teaser}
                  extra={photos.length > 1 && !blocked ? (
                    <div className="flex gap-1.5" role="radiogroup" aria-label="How long">
                      {photos.map((p) => (
                        <button key={p.key} type="button" role="radio" aria-checked={p.key === cur.key}
                          onClick={() => { setPhotoKey(p.key); if (on) setPicked((ks) => [...ks.filter((k) => !k.startsWith("photo")), p.key]); }}
                          className={`h-8 rounded-full border px-3 text-xs font-semibold ${p.key === cur.key ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink-2"}`}>
                          {p.key === "photo2" ? "2 hours" : "1 hour"}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  action={<Button small disabled={blocked} onClick={() => toggle(cur.key)}>{on ? <span className="inline-flex items-center gap-1.5"><Check size={16} aria-hidden /> Added</span> : "Add"}</Button>}
                  hostX={m.isHost && settings ? { hidden: photos.every((p) => p.hidden), label: "the photographer", onClick: () => hideKeys(photos.map((p) => p.key), !photos.every((p) => p.hidden)) } : null}
                />
              );
            })()}

            {/* One gift card: tap in to choose which gift. */}
            {giftItems.length > 0 && (() => {
              const chosen = giftItems.filter((g) => picked.includes(g.key));
              const from = Math.min(...giftItems.map((g) => g.cents));
              return (
                <MomentTile key="gift" artKey="custom" emoji="🎁" label="Send a gift" on={chosen.length > 0 || giftOpen} blocked={false}
                  price={<>From <b className="font-semibold text-fm-ink">{money(from)}</b></>}
                  note={chosen.length ? `${chosen.map((g) => g.label.replace(/, wrapped$/, "")).join(", ")} picked` : `Wrapped with your note and delivered to ${m.teaser ? "the place" : m.venue} ahead of time, so it’s waiting at the table. Just from you.`}
                  teaser={m.teaser}
                  action={<Button small onClick={() => setGiftOpen((o) => !o)}>{giftOpen ? "Close" : chosen.length ? "Change gift" : "Choose a gift"}</Button>}
                  hostX={null}
                />
              );
            })()}
          </ul>

          {giftOpen && giftItems.length > 0 && (
            <div className="flex flex-col gap-2 rounded-2xl bg-fm-canvas p-3">
              <p className="m-0 px-1 text-sm font-semibold">Choose a gift{m.birthdayName ? ` for ${m.birthdayName}` : ""}</p>
              {giftItems.map((g) => {
                const on = picked.includes(g.key);
                const blocked = g.tooLate || g.hidden;
                return (
                  <div key={g.key} className={`flex items-center gap-3 rounded-2xl border p-2 pr-3 ${on ? "border-fm-accent" : "border-fm-line-dim"} ${blocked ? "opacity-50" : ""}`}>
                    <MomentArt keyName={g.key} emoji={g.emoji} small />
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-[15px] font-semibold text-fm-ink">{g.label}</p>
                      <p className="m-0 text-xs text-fm-muted">{g.hidden ? "Off the menu" : g.tooLate ? "Too close to the night" : <>From {money(g.cents)}</>}</p>
                    </div>
                    {m.isHost && settings ? (
                      <button type="button" className="text-xs text-fm-muted underline" onClick={() => hideKeys([g.key], !g.hidden)}>{g.hidden ? "Put back" : "Take off"}</button>
                    ) : !m.teaser && (
                      <Button small disabled={blocked} onClick={() => toggle(g.key)}>{on ? <span className="inline-flex items-center gap-1.5"><Check size={16} aria-hidden /> Added</span> : "Add"}</Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {picked.length > 0 && (
            <div className="flex flex-col gap-3 rounded-2xl bg-fm-canvas p-4">
              {gifts.map((k) => {
                const g = m.menu.find((i) => i.key === k)!;
                return (
                  <label key={k} className="flex flex-col gap-1 text-sm">
                    <span className="font-semibold">{g.emoji} Note for the tag{m.birthdayName ? ` to ${m.birthdayName}` : ""}</span>
                    <textarea
                      rows={4} maxLength={200} value={notes[k] || ""} onChange={(e) => setNotes((n) => ({ ...n, [k]: e.target.value }))}
                      placeholder={splitting ? "Happy birthday! Love, Jo, Sam and Priya" : "Happy birthday! Love, Jo"}
                      className="w-full rounded-xl border border-fm-line bg-fm-card px-3 py-2 text-[16px] text-fm-ink placeholder:text-fm-muted focus:border-fm-accent focus:outline-none"
                    />
                  </label>
                );
              })}
              {gifts.length > 0 && <p className="m-0 text-xs text-fm-muted">{splitting ? "Split it and the gift is from all of you." : "Cover it yourself, or split it and it’s from all of you."} Leaf has it wrapped and delivered to {m.venue} ahead of time, so it’s waiting at the table.</p>}
              {shared.length > 0 && <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setSplit(false)} className={`h-11 rounded-full border text-sm font-semibold ${!split ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink"}`}>I&rsquo;ll cover it</button>
                <button type="button" onClick={() => setSplit(true)} className={`h-11 rounded-full border text-sm font-semibold ${split ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink"}`}>Split it</button>
              </div>}
              {splitting && (
                <div className="flex flex-col gap-1">
                  <p className="m-0 text-xs text-fm-muted">Who&rsquo;s splitting? They pay you back.</p>
                  {m.going.filter((g) => g.userId !== meId).map((g) => {
                    const on = splitIds.includes(g.userId);
                    return (
                      <label key={g.userId} className="flex items-center gap-3 rounded-xl px-1 py-1.5 text-sm">
                        <input type="checkbox" className="h-4 w-4 accent-[var(--fm-accent)]" checked={on}
                          onChange={() => setSplitIds((ids) => (on ? ids.filter((x) => x !== g.userId) : [...ids, g.userId]))} />
                        <span className="flex-1">{g.name}{g.userId === m.birthdayOfId ? " 🎂" : ""}</span>
                      </label>
                    );
                  })}
                  {birthday && birthday.userId !== meId && splitIds.includes(birthday.userId) && (
                    <button type="button" className="self-start text-xs font-semibold text-fm-ink-2 underline" onClick={() => setSplitIds((ids) => ids.filter((x) => x !== birthday.userId))}>
                      {`Leave ${first(birthday.name)} out, it’s their birthday`}
                    </button>
                  )}
                </div>
              )}
              {!iAmBirthday && m.birthdayName && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--fm-accent)]" checked={surprise} onChange={(e) => setSurprise(e.target.checked)} />
                  Keep it a surprise from {m.birthdayName}
                </label>
              )}
              {needsHandles && <HandlesForm auth={auth} onSaved={() => { setNeedsHandles(false); setError(""); order(); }} />}
              <Button disabled={busy !== null || notesMissing} onClick={order}>
                {busy === "order" ? "Opening checkout…" : `${gifts.length ? "Continue to checkout · from" : "Pay"} ${money(total)}${splitting && splitters.length > 1 ? ` · ${gifts.length ? "about " : ""}${money(each)} each` : ""}`}
              </Button>
              <p className="m-0 text-xs text-fm-muted">{gifts.length ? "Gifts include delivery to the table. The final price shows at checkout. " : ""}You pay Leaf now. If the place can&rsquo;t do it, you get it all back.</p>
            </div>
          )}
        </>
      )}
      {error && !needsHandles && <p role="alert" className="m-0 text-sm text-fm-danger">{error}</p>}
    </section>
  );
}

function OrderRow({ o, busy, auth, call }: {
  o: CrewMomentOrder;
  busy: string | null;
  auth: CrewAuth;
  call: (key: string, name: string, params?: Record<string, unknown>) => Promise<boolean>;
}) {
  const who = o.mine ? "You" : first(o.orderedBy.name);
  const status = o.status === "setup" ? "Set up ✓" : "Leaf is setting it up";
  const people = o.people || [];
  // Cancel asks right here: window.confirm is always false in the app's web view.
  const [confirmCancel, setConfirmCancel] = useState(false);
  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-fm-line-dim bg-fm-card p-3">
      <div className="flex items-start gap-3">
        <MomentArt keyName={o.key} emoji={o.emoji} small />
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[15px] font-semibold text-fm-ink">{o.label}{o.atLabel && o.key === "cake" ? ` · ${o.atLabel}` : ""}</p>
          <p className="m-0 text-xs text-fm-muted">
            {o.gift ? `${who === "You" ? "Your" : `${who}’s`} gift · ` : ""}{who} ordered{o.splitting > 1 ? ` · ${o.splitting} splitting` : ""} · {status}{o.surprise ? " · 🤫 surprise" : ""}
          </p>
        </div>
        <span className="text-sm text-fm-ink-2">{money(o.cents)}</span>
      </div>

      {o.gift && o.giftNote && <p className="m-0 rounded-xl bg-fm-canvas px-3 py-2 text-sm italic text-fm-ink-2">&ldquo;{o.giftNote}&rdquo;</p>}

      {o.canChipIn && (
        <div><Button small disabled={busy !== null} onClick={() => call(`chip-${o.id}`, "chipInCrewMoment", { id: o.id })}>
          {busy === `chip-${o.id}` ? "Saving…" : `Chip in ~${money(Math.ceil(o.cents / Math.max(2, o.splitting + 1)))}`}
        </Button></div>
      )}

      {o.myShareCents > 0 && (
        <div className="rounded-xl bg-fm-canvas p-3">
          <p className="m-0 text-sm">Your share: <b>{money(o.myShareCents)}</b> to {first(o.orderedBy.name)}</p>
          {o.myPaid ? (
            <p className="m-0 mt-1 flex items-center gap-1.5 text-sm"><Check size={16} className="text-fm-accent" aria-hidden /> {o.myPaid.confirmed ? `${first(o.orderedBy.name)} got it` : "Marked paid"}</p>
          ) : (
            <>
              {o.payOptions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {o.payOptions.map((p) => p.url ? (
                    <a key={p.method} href={p.url} target="_blank" rel="noreferrer" onClick={(e) => openPayApp(e, p)} className="flex h-9 items-center rounded-full border border-fm-line px-3 text-sm font-semibold text-fm-ink">{p.label}</a>
                  ) : (
                    <span key={p.method} className="flex h-9 items-center rounded-full border border-fm-line px-3 text-sm text-fm-ink-2">{p.label}: {p.handle}</span>
                  ))}
                </div>
              )}
              <div className="mt-2 flex gap-3">
                <Button small disabled={busy !== null} onClick={() => call(`paid-${o.id}`, "markCrewMomentPaid", { id: o.id, method: o.payOptions[0]?.method || null })}>I paid</Button>
                <button type="button" className="text-xs text-fm-muted underline" disabled={busy !== null} onClick={() => call(`out-${o.id}`, "chipInCrewMoment", { id: o.id, on: false })}>Step out</button>
              </div>
            </>
          )}
        </div>
      )}

      {o.mine && people.length > 0 && (
        <div className="flex flex-col gap-1">
          <Mono className="text-fm-muted">{people.filter((p) => p.paid?.confirmed).length} of {people.length} paid you back</Mono>
          {people.map((p) => (
            <div key={p.userId} className="flex items-center gap-3 rounded-xl border border-fm-line-dim px-3 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <span className="text-fm-ink-2">{money(p.shareCents)}</span>
              {p.paid?.confirmed ? <span className="text-xs text-fm-accent">Got it</span>
                : p.paid ? <button type="button" className="rounded-full bg-fm-ink px-3 py-1 text-xs font-semibold text-fm-canvas" disabled={busy !== null} onClick={() => call(`c-${p.userId}`, "confirmCrewMomentPaid", { id: o.id, userId: p.userId })}>Confirm</button>
                : <span className="text-xs text-fm-muted">Not yet</span>}
            </div>
          ))}
          <HandlesHint auth={auth} />
        </div>
      )}

      {o.canCancel && (confirmCancel ? (
        <div className="flex flex-col gap-2 rounded-xl border border-fm-line-dim p-3">
          <span className="text-sm">{`Cancel ${o.label}? You get ${money(o.cents)} back.`}</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => { setConfirmCancel(false); void call(`x-${o.id}`, "cancelCrewMoment", { id: o.id }); }}
              className="h-10 rounded-full bg-fm-danger px-4 text-sm font-semibold text-fm-canvas disabled:opacity-60"
            >
              {busy === `x-${o.id}` ? "Cancelling\u2026" : "Yes, cancel it"}
            </button>
            <button type="button" onClick={() => setConfirmCancel(false)} className="h-10 rounded-full px-3 text-sm font-medium text-fm-ink-2">Keep it</button>
          </div>
        </div>
      ) : (
        <button type="button" className="self-start text-xs text-fm-muted underline" disabled={busy !== null} onClick={() => setConfirmCancel(true)}>
          Cancel and refund
        </button>
      ))}
    </li>
  );
}

/** A quiet link to change how the orderer gets paid back. */
function HandlesHint({ auth }: { auth: CrewAuth }) {
  const [open, setOpen] = useState(false);
  if (open) return <HandlesForm auth={auth} onSaved={() => setOpen(false)} />;
  return <button type="button" className="self-start text-xs text-fm-muted underline" onClick={() => setOpen(true)}>How you get paid back</button>;
}

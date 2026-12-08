"use client";

/**
 * Leaf Wrapped: the year as a story of full-screen cards, on /me from Dec 8
 * through Jan 15 (the server decides: leaflets-server cloud/leaf-wrapped.js).
 *
 * Tap the right side to go on, the left to go back, hold to pause. Cards move
 * on by themselves, except the opening guess (waits for an answer) and the
 * last card. The stat cards can be shared as an image.
 *
 * Photos from the year's nights get a card of their own and sit dimmed behind
 * the first and last cards. They are other people's photos as much as the
 * viewer's, so they never go into a shared image.
 *
 * With reduce-motion on, nothing animates: each card shows its final state
 * and waits for a tap.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Compass, PartyPopper, Repeat, Share, Sparkles, Users, X, type LucideIcon } from "lucide-react";
import { track } from "@/lib/track";
import {
  cardsFor, MONTHS, percentileLine, plural, TONES, TYPE_NAMES, typeLine,
  type CardKey, type Tone, type WrappedData, type WrappedType,
} from "./wrappedData";
import { shareWrappedCard } from "./wrappedShare";

/** How long a card stays up before the next one, in seconds. */
const SECONDS: Record<CardKey, number> = { intro: 4, guess: 0, nights: 8, people: 10, places: 7, photos: 9, type: 8, summary: 0 };
const HOLD_MS = 220;
const LOGO_MASK = "url(/leaf-logo-black.png) center / contain no-repeat";

const TYPE_ICONS: Record<WrappedType, LucideIcon> = {
  host: PartyPopper,
  regular: Repeat,
  explorer: Compass,
  connector: Users,
  newFace: Sparkles,
};

const CSS = `
.lw-serif{font-family:var(--font-fm-serif)}
@keyframes lw-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes lw-wipe{from{clip-path:inset(100% 0 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes lw-up{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes lw-slide{from{opacity:0;transform:translateX(36px)}to{opacity:1;transform:none}}
@keyframes lw-grow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
@keyframes lw-bounce{0%{transform:scaleY(0)}60%{transform:scaleY(1.14)}80%{transform:scaleY(.95)}100%{transform:scaleY(1)}}
@keyframes lw-pop{0%{transform:scale(.7);opacity:0}60%{transform:scale(1.08);opacity:1}100%{transform:scale(1)}}
@keyframes lw-land{0%{opacity:0;transform:scale(1.5) rotate(var(--lw-from))}70%{opacity:1;transform:scale(.97) rotate(var(--lw-tilt))}100%{opacity:1;transform:rotate(var(--lw-tilt))}}
@keyframes lw-drift{from{transform:scale(1.08) translate3d(-2%,-1%,0)}to{transform:scale(1.2) translate3d(2%,2%,0)}}
@keyframes lw-fade{from{opacity:0}to{opacity:1}}
@keyframes lw-fall{0%{transform:translateY(-12vh) rotate(0deg);opacity:0}10%{opacity:1}100%{transform:translateY(112vh) rotate(540deg);opacity:.9}}
.lw-card{animation:lw-wipe .5s cubic-bezier(.7,0,.2,1) both}
.lw-up{animation:lw-up .5s ease-out both}
.lw-slide{animation:lw-slide .5s cubic-bezier(.2,.8,.2,1) both}
.lw-pop{animation:lw-pop .55s cubic-bezier(.2,.8,.2,1) both}
.lw-bar{transform-origin:bottom;animation:lw-grow .45s ease-out both}
.lw-bar.top{animation-name:lw-bounce;animation-duration:.7s}
.lw-photo{transform:rotate(var(--lw-tilt));animation:lw-land .6s cubic-bezier(.2,.8,.2,1) both}
.lw-backdrop{animation:lw-fade 1.2s ease-out both}
.lw-backdrop img{animation:lw-drift 16s ease-in-out infinite alternate}
.lw-leaf{position:absolute;top:0;width:14px;height:14px;border-radius:0 100% 0 100%;animation:lw-fall linear both;pointer-events:none}
.lw-paused *{animation-play-state:paused!important}
@media (prefers-reduced-motion:reduce){
  .lw-card,.lw-up,.lw-slide,.lw-pop,.lw-bar,.lw-photo,.lw-backdrop,.lw-backdrop img{animation:none!important}
  .lw-leaf{display:none}
}
`;

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/** Counts from 0 up to `target`, easing out. Jumps straight there when `still`. */
function useCountUp(target: number, still: boolean, ms = 1400, delay = 350): number {
  const [value, setValue] = useState(still ? target : 0);
  useEffect(() => {
    if (still) return;
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, still, ms, delay]);
  return still ? target : value;
}

const delay = (s: number): CSSProperties => ({ animationDelay: `${s}s` });

function Kicker({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <p className="text-[13px] font-semibold tracking-wide" style={{ color: tone.dim }}>{children}</p>;
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

function IntroCard({ d, tone }: { d: WrappedData; tone: Tone }) {
  return (
    <div className="mt-auto pb-10">
      <p className="lw-up text-[13px] font-semibold tracking-wide" style={{ color: tone.accent }}>Leaf wrapped</p>
      <p className="lw-serif lw-pop text-[136px] leading-[0.85]" style={{ color: tone.accent, ...delay(0.25), transformOrigin: "left bottom" }}>{d.year}</p>
      <p className="lw-serif lw-up mt-4 text-[40px] leading-[1.05]" style={delay(0.7)}>
        Your year of being social{d.firstName ? `, ${d.firstName}` : ""}.
      </p>
      <p className="lw-up mt-4 text-sm" style={{ color: tone.dim, ...delay(1.1) }}>Tap to see it</p>
    </div>
  );
}

function GuessCard({ d, tone, guess, onGuess }: { d: WrappedData; tone: Tone; guess: number | null; onGuess: (n: number) => void }) {
  return (
    <div className="my-auto">
      <Kicker tone={tone}>Before we start</Kicker>
      <p className="lw-serif lw-up mt-2 text-[40px] leading-[1.05]">How many plans do you think you were part of this year?</p>
      <div className="pointer-events-auto mt-8 flex flex-col gap-3">
        {d.guess.map((n, i) => {
          const picked = guess === n;
          return (
            <button
              key={n}
              type="button"
              className="lw-up rounded-full border-2 px-6 py-4 text-left text-lg font-semibold transition-colors"
              style={{
                ...delay(0.25 + i * 0.12),
                borderColor: picked ? tone.accent : tone.track,
                background: picked ? tone.accent : "transparent",
                color: picked ? tone.bg : tone.fg,
              }}
              onClick={() => onGuess(n)}
            >
              {i === 0 ? `Around ${n}` : i === 1 ? `More like ${n}` : `${n} or more`}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function NightsCard({ d, tone, guess, still }: { d: WrappedData; tone: Tone; guess: number | null; still: boolean }) {
  const n = useCountUp(d.nightsOut, still);
  const max = Math.max(1, ...d.months);
  const verdict = guess == null ? null
    : guess === d.nightsOut ? "You called it."
      : guess < d.nightsOut ? `You guessed ${guess}. More than you thought.`
        : `You guessed ${guess}. Close.`;
  const rank = percentileLine(d);
  return (
    <>
      <Kicker tone={tone}>You showed up</Kicker>
      <p className="lw-serif text-[150px] leading-[0.9] tabular-nums" aria-label={`${d.nightsOut} plans`}>{n}</p>
      <p className="lw-serif text-[44px] leading-none">plans</p>
      {verdict && <p className="lw-up mt-4 text-[15px] font-semibold" style={delay(1.8)}>{verdict}</p>}
      {rank && <p className="lw-up mt-1 text-[15px]" style={{ color: tone.dim, ...delay(2.1) }}>{rank}</p>}
      <div className="mt-auto">
        <div className="flex h-28 items-end gap-1.5" aria-hidden="true">
          {d.months.map((count, i) => {
            const top = i === d.topMonth;
            return (
              <span
                key={i}
                className={`lw-bar flex-1 rounded-t-sm ${top ? "top" : ""}`}
                style={{
                  height: `${Math.max(4, (count / max) * 100)}%`,
                  background: top ? tone.fg : tone.track,
                  // The busiest month lands last, after the other eleven.
                  animationDelay: `${top ? 2.4 + 12 * 0.07 : 2.4 + i * 0.07}s`,
                }}
              />
            );
          })}
        </div>
        <div className="mt-1 flex gap-1.5 text-[10px] font-semibold" style={{ color: tone.dim }} aria-hidden="true">
          {MONTHS.map((m) => <span key={m} className="flex-1 text-center">{m[0]}</span>)}
        </div>
        {d.topMonth != null && (
          <p className="lw-up mt-3 pb-2 text-[15px] font-semibold" style={delay(3.9)}>
            {MONTHS[d.topMonth]} was your month: {plural(d.topMonthPlans, "plan")}.
          </p>
        )}
      </div>
    </>
  );
}

function PeopleCard({ d, tone }: { d: WrappedData; tone: Tone }) {
  const n = d.topPeople.length;
  const avatars = [
    { background: "#253a33", color: "#c8f25a" },
    { background: "#c8f25a", color: "#1a2924" },
    { background: "#c2d6cf", color: "#1a2924" },
    { background: "#426c5e", color: "#f2f1ec" },
    { background: "#e0ebe7", color: "#1a2924" },
  ];
  const lead = ["", "One most of all:", "These two most of all:", "These three most of all:", "These four most of all:", "These five most of all:"][n];
  // Five rows need to sit closer than three.
  const tight = n > 3;
  return (
    <>
      <Kicker tone={tone}>Your people</Kicker>
      <p className="lw-serif lw-up mt-2 text-[40px] leading-[1.05]">You made plans with {plural(d.peopleCount, "person", "people")}.</p>
      <p className="lw-up mt-3 text-[15px]" style={{ color: tone.dim, ...delay(0.5) }}>
        {lead}
      </p>
      <ol className={`mt-6 flex flex-col ${tight ? "gap-3.5" : "gap-5"}`}>
        {d.topPeople.map((p, i) => (
          // Counted down: last place slides in first, first place last.
          <li key={`${p.name}-${i}`} className="lw-slide flex items-center gap-4" style={delay(1 + (n - 1 - i) * (tight ? 0.7 : 0.9))}>
            <span className="lw-serif w-5 text-3xl" style={{ color: tone.dim }}>{i + 1}</span>
            <span
              className={`flex shrink-0 items-center justify-center rounded-full font-bold ${i === 0 ? "h-16 w-16 text-xl" : "h-12 w-12 text-base"}`}
              style={avatars[i]}
            >
              {p.initials}
            </span>
            <span className={`min-w-0 flex-1 truncate font-semibold ${i === 0 ? "text-2xl" : "text-lg"}`}>{p.name}</span>
            <span className="shrink-0 text-sm" style={{ color: tone.dim }}>{plural(p.plans, "plan")}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function PlacesCard({ d, tone }: { d: WrappedData; tone: Tone }) {
  const top = d.topPlaces[0];
  const others = d.placesCount - d.topPlaces.length;
  return (
    <>
      <Kicker tone={tone}>Your spots</Kicker>
      <p className="lw-serif lw-up mt-2 text-[40px] leading-[1.05]">
        {top.plans >= 3 ? `You kept going back to ${top.name}.` : `${plural(d.placesCount, "place")} this year.`}
      </p>
      <ol className="mt-8 flex flex-col gap-5">
        {d.topPlaces.map((p, i) => (
          <li key={`${p.name}-${i}`} className="lw-slide flex items-baseline gap-4" style={delay(0.7 + i * 0.35)}>
            <span className="lw-serif w-5 text-4xl" style={{ color: tone.accent }}>{i + 1}</span>
            <span className="min-w-0 flex-1 truncate text-xl font-semibold">{p.name}</span>
            <span className="shrink-0 text-sm" style={{ color: tone.dim }}>{plural(p.plans, "plan")}</span>
          </li>
        ))}
      </ol>
      {others > 0 && top.plans >= 3 && (
        <p className="lw-up mt-auto pb-2 text-[15px]" style={{ color: tone.dim, ...delay(2) }}>
          {plural(d.placesCount, "different place")} in all.
        </p>
      )}
    </>
  );
}

/**
 * One of their photos behind a card, slowly drifting. On the dark card it is
 * dimmed under a fade to the card's color; on the lime card it is printed in
 * the card's own green, so the text keeps its contrast either way.
 */
function Backdrop({ url, tone, light }: { url: string; tone: Tone; light?: boolean }) {
  const [ok, setOk] = useState(false);
  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${ok ? "lw-backdrop" : "opacity-0"}`} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt=""
        className="h-full w-full object-cover"
        style={light ? { filter: "grayscale(1) contrast(1.1)", mixBlendMode: "multiply", opacity: 0.18 } : { opacity: 0.42 }}
        onLoad={() => setOk(true)}
      />
      {!light && <div className="absolute inset-0" style={{ background: `linear-gradient(to bottom, ${tone.bg}99 0%, ${tone.bg}40 35%, ${tone.bg}f2 78%)` }} />}
    </div>
  );
}

const TILTS = [-3, 2.5, 2, -2.5, -1.5, 3];

/** Their photos, landing one at a time like prints dropped on a table. */
function PhotosCard({ d, tone }: { d: WrappedData; tone: Tone }) {
  const photos = (d.photos || []).slice(0, 6);
  const nights = new Set(photos.map((p) => `${p.title}|${p.month}`)).size;
  return (
    <>
      <Kicker tone={tone}>Your year in photos</Kicker>
      <p className="lw-serif lw-up mt-2 text-[36px] leading-[1.05]">
        {nights > 1 ? "A few moments worth keeping." : "A moment worth keeping."}
      </p>
      <div className={`mt-6 grid grid-cols-2 gap-x-3 ${photos.length > 4 ? "gap-y-3" : "gap-y-5"}`}>
        {photos.map((p, i) => (
          <figure
            key={p.url}
            className="lw-photo rounded-[3px] bg-white p-1.5 pb-1 shadow-[0_6px_18px_rgba(26,41,36,0.18)]"
            style={{ "--lw-tilt": `${TILTS[i % TILTS.length]}deg`, "--lw-from": `${TILTS[i % TILTS.length] * -3}deg`, animationDelay: `${0.6 + i * 0.55}s` } as CSSProperties}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="" className={`w-full object-cover ${photos.length > 4 ? "aspect-[4/3]" : "aspect-square"}`} />
            <figcaption className="mt-1 truncate text-[11px] font-semibold" style={{ color: tone.dim }}>
              {[p.title, p.month != null ? MONTHS[p.month].slice(0, 3) : null].filter(Boolean).join(" · ") || "\u00a0"}
            </figcaption>
          </figure>
        ))}
      </div>
    </>
  );
}

/** Spins through the five types, slowing down, and lands on theirs. */
function TypeCard({ d, tone, still }: { d: WrappedData; tone: Tone; still: boolean }) {
  const names = Object.values(TYPE_NAMES);
  const [spin, setSpin] = useState(still ? -1 : 0);
  useEffect(() => {
    if (still) return;
    const timers: number[] = [];
    let at = 500;
    for (let i = 1; i <= 16; i += 1) {
      at += 70 + i * i * 1.6;
      timers.push(window.setTimeout(() => setSpin(i), at));
    }
    timers.push(window.setTimeout(() => setSpin(-1), at + 320));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [still]);
  const landed = still || spin === -1;
  const Icon = TYPE_ICONS[d.type];
  return (
    <>
      <Kicker tone={tone}>Your Leaf type</Kicker>
      <div className="my-auto text-center">
        {landed ? (
          <div key="landed" className="lw-pop">
            <Icon className="mx-auto" size={44} strokeWidth={1.5} style={{ color: tone.accent }} aria-hidden="true" />
            <p className="lw-serif mt-3 text-[60px] leading-none" style={{ color: tone.accent }}>{TYPE_NAMES[d.type]}</p>
          </div>
        ) : (
          <p className="lw-serif pt-14 text-[60px] leading-none" style={{ color: tone.dim }} aria-hidden="true">
            {names[spin % names.length]}
          </p>
        )}
        {landed && <p className="lw-up mx-auto mt-5 max-w-[19rem] text-base" style={delay(0.5)}>{typeLine(d)}</p>}
      </div>
    </>
  );
}

function SummaryCard({ d, tone, onShare, onPlan, sharing }: { d: WrappedData; tone: Tone; onShare: () => void; onPlan: () => void; sharing: boolean }) {
  const stats: [number, string][] = [
    [d.nightsOut, d.nightsOut === 1 ? "plan" : "plans"],
    [d.peopleCount, "people"],
    [d.placesCount, d.placesCount === 1 ? "place" : "places"],
  ];
  if (d.hosted > 0) stats.push([d.hosted, "hosted"]);
  const topPlace = d.topPlaces[0];
  return (
    <>
      <Kicker tone={tone}>{d.firstName ? `${d.firstName}'s` : "Your"} {d.year} on Leaf</Kicker>
      <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-6">
        {stats.map(([value, label], i) => (
          <div key={label} className="lw-up" style={delay(0.2 + i * 0.12)}>
            <p className="lw-serif text-[68px] leading-[0.9] tabular-nums">{value}</p>
            <p className="text-[13px] font-semibold" style={{ color: tone.dim }}>{label}</p>
          </div>
        ))}
      </div>
      <p className="lw-up mt-7 text-base font-semibold" style={delay(0.8)}>
        {TYPE_NAMES[d.type]}{topPlace && topPlace.plans >= 3 ? ` · ${topPlace.name} regular` : ""}
      </p>
      <div className="pointer-events-auto mt-auto flex flex-col gap-2.5 pb-2">
        <button
          type="button"
          className="lw-up rounded-full px-6 py-3.5 text-base font-semibold disabled:opacity-60"
          style={{ background: tone.fg, color: tone.bg, ...delay(1) }}
          onClick={onShare}
          disabled={sharing}
        >
          {sharing ? "Making your image…" : "Share your year"}
        </button>
        <button
          type="button"
          className="lw-up rounded-full border-2 px-6 py-3 text-base font-semibold"
          style={{ borderColor: tone.fg, ...delay(1.1) }}
          onClick={onPlan}
        >
          Make your first plan of {d.year + 1}
        </button>
      </div>
    </>
  );
}

/** Leaves falling once across the last card. Positions are fixed, not random, so renders agree. */
function Leaves() {
  const colors = ["#1a2924", "#f2f1ec", "#426c5e"];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {Array.from({ length: 18 }, (_, i) => (
        <span
          key={i}
          className="lw-leaf"
          style={{
            left: `${(i * 37 + 11) % 100}%`,
            background: colors[i % colors.length],
            animationDuration: `${2.6 + ((i * 13) % 10) / 5}s`,
            animationDelay: `${((i * 7) % 12) / 8}s`,
            scale: String(0.8 + ((i * 5) % 7) / 6),
          }}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The story
// ---------------------------------------------------------------------------

export default function LeafWrapped({
  data: d,
  onClose,
  onPlan,
  source,
}: {
  data: WrappedData;
  onClose: () => void;
  /** "Make your first plan of next year": the story closes first. */
  onPlan: () => void;
  /** How it opened, for the shown event. */
  source: "auto" | "push" | "banner" | "preview";
}) {
  const cards = useMemo(() => cardsFor(d), [d]);
  const still = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [prevTone, setPrevTone] = useState<Tone>(TONES.intro);
  const [guess, setGuess] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [note, setNote] = useState("");
  // The newest photo opens the story; a different one closes it.
  const backdrops = useMemo(() => {
    const urls = (d.photos || []).map((p) => p.url);
    return [urls[0], urls[urls.length > 1 ? urls.length - 1 : 0]];
  }, [d.photos]);
  const card = cards[index];
  const tone = TONES[card];
  const last = index === cards.length - 1;
  // The guess card waits for an answer; the last card stays up.
  const seconds = card === "guess" && guess == null ? 0 : SECONDS[card];
  const timed = seconds > 0 && !still;

  const go = useCallback((to: number) => {
    const next = Math.max(0, Math.min(cards.length - 1, to));
    if (next === index) return;
    // The card being left stays as the backdrop the next one wipes over.
    setPrevTone(TONES[cards[index]]);
    setIndex(next);
    setNote("");
  }, [cards, index]);
  const forward = useCallback(() => {
    // No skipping the guess: the answer is what the next card plays off.
    if (card === "guess" && guess == null) return;
    if (!last) go(index + 1);
  }, [card, guess, last, go, index]);
  const back = useCallback(() => go(index - 1), [go, index]);

  useEffect(() => {
    track("wrapped_shown", { year: d.year, auto: source === "auto", push: source === "push" });
  }, [d.year, source]);
  useEffect(() => {
    if (last) track("wrapped_finished", { year: d.year });
  }, [last, d.year]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === " ") forward();
      else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose, forward, back]);

  // Hold to pause; a quick tap moves. Left third goes back.
  const hold = useRef<{ timer: number; held: boolean } | null>(null);
  const onDown = () => {
    const h = { timer: 0, held: false };
    h.timer = window.setTimeout(() => { h.held = true; setPaused(true); }, HOLD_MS);
    hold.current = h;
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const h = hold.current;
    hold.current = null;
    if (!h) return;
    window.clearTimeout(h.timer);
    if (h.held) { setPaused(false); return; }
    const box = e.currentTarget.getBoundingClientRect();
    if (e.clientX - box.left < box.width / 3) back(); else forward();
  };
  const onCancel = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
    setPaused(false);
  };

  const pickGuess = (n: number) => {
    if (guess != null) return;
    setGuess(n);
    window.setTimeout(() => go(index + 1), still ? 0 : 550);
  };

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    setPaused(true);
    try {
      const via = await shareWrappedCard(card, d);
      if (via) track("wrapped_share", { year: d.year, card, via });
      if (via === "download") setNote("Saved to your downloads.");
    } catch {
      setNote("Couldn't make the image. Try again.");
    } finally {
      setSharing(false);
      setPaused(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 font-fm-sans" role="dialog" aria-modal="true" aria-label={`Your ${d.year} on Leaf`}>
      <style>{CSS}</style>
      <div
        className={`relative h-[100dvh] w-full overflow-hidden sm:h-[min(100dvh,860px)] sm:w-[430px] sm:rounded-[28px] ${paused ? "lw-paused" : ""}`}
        style={{ background: prevTone.bg }}
      >
        <div
          key={index}
          className="lw-card absolute inset-0 flex touch-none select-none flex-col px-7 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[calc(env(safe-area-inset-top)+4.25rem)]"
          style={{ background: tone.bg, color: tone.fg }}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          onPointerLeave={onCancel}
        >
          {/* Only buttons take taps; everything else falls through to the card. */}
          <div className="pointer-events-none relative z-10 flex min-h-0 flex-1 flex-col" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            {card === "intro" && <IntroCard d={d} tone={tone} />}
            {card === "guess" && <GuessCard d={d} tone={tone} guess={guess} onGuess={pickGuess} />}
            {card === "nights" && <NightsCard d={d} tone={tone} guess={guess} still={still} />}
            {card === "people" && <PeopleCard d={d} tone={tone} />}
            {card === "places" && <PlacesCard d={d} tone={tone} />}
            {card === "photos" && <PhotosCard d={d} tone={tone} />}
            {card === "type" && <TypeCard d={d} tone={tone} still={still} />}
            {card === "summary" && <SummaryCard d={d} tone={tone} sharing={sharing} onShare={share} onPlan={() => { onClose(); onPlan(); }} />}
          </div>
          {card === "intro" && backdrops[0] && <Backdrop url={backdrops[0]} tone={tone} />}
          {card === "summary" && backdrops[1] && <Backdrop url={backdrops[1]} tone={tone} light />}
          {card === "summary" && <Leaves />}
        </div>

        {/* Progress, close and share sit above the card and keep their own taps. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
          <div className="flex gap-1" aria-hidden="true">
            {cards.map((key, i) => (
              <span key={key} className="h-[3px] flex-1 overflow-hidden rounded-full" style={{ background: tone.track }}>
                <span
                  key={i === index ? `${index}-${seconds}` : "idle"}
                  className="block h-full origin-left rounded-full"
                  style={{
                    background: tone.accent,
                    transform: i < index || (i === index && !timed) ? "none" : "scaleX(0)",
                    animation: i === index && timed ? `lw-fill ${seconds}s linear forwards` : undefined,
                  }}
                  onAnimationEnd={i === index && timed ? forward : undefined}
                />
              </span>
            ))}
          </div>
          <div className="pointer-events-auto relative mt-2 flex min-h-10 items-center justify-between" style={{ color: tone.fg }}>
            <button type="button" className="-ml-2 rounded-full p-2" onClick={onClose} aria-label="Close">
              <X size={24} aria-hidden="true" />
            </button>
            {/* The Leaf logo, in the card's own ink: the black logo used as a mask. */}
            <span
              role="img"
              aria-label="Leaf"
              className="pointer-events-none absolute left-1/2 h-[22px] w-[52px] -translate-x-1/2"
              style={{ background: tone.fg, mask: LOGO_MASK, WebkitMask: LOGO_MASK }}
            />
            {card !== "intro" && card !== "guess" && card !== "photos" && card !== "summary" && (
              <button type="button" className="-mr-2 flex items-center gap-1.5 rounded-full p-2 text-sm font-semibold disabled:opacity-60" onClick={share} disabled={sharing}>
                <Share size={18} aria-hidden="true" />
                {sharing ? "Making image…" : "Share"}
              </button>
            )}
          </div>
        </div>

        {note && (
          <p className="pointer-events-none absolute inset-x-0 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-20 text-center text-xs font-semibold" style={{ color: tone.dim }} role="status">
            {note}
          </p>
        )}
      </div>
    </div>
  );
}

/** The strip on /me that opens the story (again). */
export function WrappedBanner({ year, seen, onOpen }: { year: number; seen: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="mb-4 flex w-full items-center gap-3 rounded-2xl bg-fm-canvas px-5 py-3.5 text-left font-fm-sans"
    >
      <span className="font-fm-serif text-[32px] leading-none text-fm-accent">{year}</span>
      <span className="flex-1 text-[15px] font-semibold text-fm-ink">Your Leaf wrapped</span>
      <span className="text-sm font-semibold text-fm-accent">{seen ? "Watch again" : "Watch"}</span>
    </button>
  );
}

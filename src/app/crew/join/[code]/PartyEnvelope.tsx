"use client";

/**
 * The top of a birthday party's invite: a sealed envelope that opens. The
 * seal (the host's initial) pops off, the flap opens and the card slides up
 * with the party's name, then `children` (the rest of the invite) rises in.
 * The link preview (birthday/join/[code]/opengraph-image) is the same
 * envelope, still sealed. A tap finishes it; reduce motion shows it open.
 */

import { useState, type ReactNode } from "react";
import s from "./envelope.module.css";

const CONFETTI = ["#c8f25a", "#f472b6", "#fb923c", "#60a5fa", "#a78bfa", "#f5c84b"];

export default function PartyEnvelope({ name, initial, eyebrow, line, children }: {
  name: string; initial: string; eyebrow: string; line: string; children: ReactNode;
}) {
  const [done, setDone] = useState(false);
  const size = name.length <= 16 ? 30 : name.length <= 24 ? 25 : 21;
  return (
    <div className={`flex w-full flex-col items-center ${done ? s.done : ""}`} onClick={() => setDone(true)}>
      <div className={s.envelope}>
        <div className={s.card}>
          <div className="flex gap-1" aria-hidden>
            {CONFETTI.map((c) => <span key={c} className="h-1 w-4 rounded-full" style={{ background: c }} />)}
          </div>
          <span className="mt-1.5 font-fm-mono text-[9px] uppercase tracking-[0.18em] text-[#8a6d1f]">{eyebrow}</span>
          <h1 className="m-0 text-center font-fm-serif font-normal leading-none" style={{ fontSize: `${size}px` }}>{name}</h1>
          <span className="text-[12px]" style={{ color: "#52525b" }}>{line}</span>
        </div>
        <div className={s.front} aria-hidden />
        <div className={s.flap} aria-hidden><span /></div>
        <div className={s.seal} aria-hidden><span className="font-fm-serif text-[28px] leading-none">{initial}</span></div>
      </div>
      <div className={`flex w-full flex-col items-center ${s.rest}`}>{children}</div>
    </div>
  );
}

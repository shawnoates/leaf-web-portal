"use client";

/**
 * The top of a crew's invite page: a gig poster for the crew, the same one
 * its link unfurls as (opengraph-image). Color shapes in the crew's own
 * palette bloom in, the name drops in a word at a time, and a dot per
 * get-together ticks on, the next one lit. Plays once; a tap finishes it.
 */

import { useState } from "react";
import { POSTER_SHAPES, crewPalette } from "./poster";
import s from "./poster.module.css";

export default function CrewPoster({ name, inviter, pace, when, joined, oneTime, evening }: {
  name: string; inviter: string; pace: string; when: string | null; joined: number; oneTime?: boolean; evening: boolean;
}) {
  const [done, setDone] = useState(false);
  const palette = crewPalette(name);
  const words = name.split(/\s+/).filter(Boolean);
  const nameAt = 0.75;
  const after = nameAt + words.length * 0.12 + 0.2;
  const longest = Math.max(...words.map((w) => w.length));
  // One word a line, as big as the longest word allows in a phone's width.
  const size = words.length > 3 ? 40 : Math.max(40, Math.min(68, Math.floor(560 / Math.max(longest, 1))));
  const at = (sec: number) => ({ animationDelay: `${sec}s` });

  return (
    <div
      onClick={() => setDone(true)}
      className={`relative -mx-5 overflow-hidden pb-2 ${done ? s.done : ""}`}
      aria-label={`${inviter} invited you to ${name}`}
    >
      <div className="relative h-[250px] overflow-hidden" aria-hidden>
        {POSTER_SHAPES.map(([x, y, d, c], i) => (
          <span
            key={i}
            className={`absolute rounded-full ${s.shape}`}
            style={{
              left: `${x * 100}%`,
              top: `${y * 100}%`,
              width: `${d * 100}%`,
              aspectRatio: "1",
              translate: "-50% -50%",
              background: palette[c],
              ...at(0.1 + i * 0.1),
            }}
          />
        ))}
        <span className="absolute inset-0 bg-gradient-to-b from-transparent from-55% to-fm-canvas" />
      </div>
      <div className="relative -mt-14 flex flex-col gap-3 px-5">
        <span className={`font-fm-mono text-[11px] uppercase tracking-[0.2em] text-fm-accent ${s.rise}`} style={at(0.55)}>
          {inviter} invited you to
        </span>
        <h1 className="m-0 font-fm-serif font-normal leading-[0.9]" style={{ fontSize: `${size}px` }}>
          {words.map((w, i) => (
            <span key={i} className={words.length > 3 ? "" : "block"}>
              <span className={s.word} style={at(nameAt + i * 0.12)}>{w}</span>{words.length > 3 ? " " : ""}
            </span>
          ))}
        </h1>
        <span className={`mt-1 font-fm-mono text-[11px] uppercase tracking-[0.16em] text-fm-ink-2 ${s.rise}`} style={at(after)}>
          {pace}{when ? ` · ${when}` : ""}
        </span>
        {!oneTime && (
          <div className="flex items-center gap-3" aria-hidden>
            {Array.from({ length: 8 }, (_, i) => (
              <span
                key={i}
                className={`h-3.5 w-3.5 rounded-full ${i === 0 ? `bg-fm-accent ${s.next}` : s.dot}`}
                style={{ ...(i === 0 ? {} : { background: i < 4 ? "rgba(242,241,236,.9)" : "rgba(242,241,236,.4)" }), ...at(after + 0.15 + i * 0.08) }}
              />
            ))}
          </div>
        )}
        <span className={`text-[14px] text-fm-muted ${s.rise}`} style={at(after + 0.9)}>
          {joined > 1 ? `${joined} friends are in. ` : ""}Leaf finds a {evening ? "night" : "time"} that works for everyone and plans it.
        </span>
      </div>
    </div>
  );
}

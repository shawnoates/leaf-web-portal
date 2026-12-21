"use client";

/*
 * A tap-the-days calendar (Sunday-first weeks) for adding nights: the
 * birthday sheet's "Add nights" and the vote's "Add dates". Each day is a
 * toggle; the caller says which are on, still saving, off-limits, marked
 * with a dot (you look free), ringed, or badged.
 */

import type { ReactNode } from "react";
import { dayLabel } from "@/lib/crew";

/** Today, 'YYYY-MM-DD' in the viewer's own time. */
export function todayYmd() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
export const addDays = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const weekdayOf = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getUTCDay();
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** first..last as weeks of 7 (Sunday first); null pads the first week. */
function weeksOf(first: string, last: string) {
  const days: (string | null)[] = Array(weekdayOf(first)).fill(null);
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return weeks;
}

export type DayState = { on?: boolean; saving?: boolean; disabled?: boolean; dot?: boolean; ring?: boolean; badge?: ReactNode };

export default function DayCalendar({ first, last, day, onTap, label = "Pick days" }: {
  first: string;
  last: string;
  day: (date: string) => DayState;
  onTap: (date: string) => void;
  label?: string;
}) {
  const weeks = weeksOf(first, last);
  return (
    <div className="flex flex-col gap-1.5" role="group" aria-label={label}>
      <div className="grid grid-cols-7 gap-1 text-center font-fm-mono text-[10px] uppercase tracking-[0.1em] text-fm-muted">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i}>{d}</span>)}
      </div>
      {weeks.map((week, w) => (
        <div key={w} className="grid grid-cols-7 gap-1">
          {week.map((d, i) => {
            if (!d) return <span key={i} />;
            const s = day(d);
            const dayNum = Number(d.slice(8));
            const monthStart = dayNum === 1 || (w === 0 && week.findIndex(Boolean) === i);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={Boolean(s.on)}
                aria-label={dayLabel(d)}
                disabled={s.disabled}
                onClick={() => onTap(d)}
                className={`relative flex h-11 flex-col items-center justify-center rounded-xl text-[14px] transition disabled:opacity-40 ${s.on ? "bg-fm-accent font-bold text-fm-canvas" : "bg-fm-card text-fm-ink"} ${s.saving ? "animate-pulse" : ""} ${s.ring && !s.on ? "ring-1 ring-fm-accent" : ""}`}
              >
                {monthStart && <span className={`text-[9px] leading-none ${s.on ? "" : "text-fm-muted"}`}>{MONTHS[Number(d.slice(5, 7)) - 1]}</span>}
                <span className="leading-none">{dayNum}</span>
                {s.dot && <span aria-hidden className={`absolute bottom-1 h-1 w-1 rounded-full ${s.on ? "bg-fm-canvas" : "bg-fm-accent"}`} />}
                {s.badge && <span aria-hidden className="absolute -right-1 -top-1.5 text-[11px]">{s.badge}</span>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

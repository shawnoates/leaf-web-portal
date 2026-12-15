"use client";

/**
 * A countdown as one line of text, seconds ticking. It gets louder as the day
 * nears: gold, then pink (3 weeks out), then bigger orange with a beat (this
 * week), then red with a faster beat (tomorrow, today). Used on /birthday and
 * the party page, in place of the Days / Hrs / Min tiles.
 */

import { useEffect, useState } from "react";
import { Cake } from "lucide-react";
import s from "./CountdownPill.module.css";

const GOLD = "#f5c84b";

/** Calendar days from now to `at` (today = 0), in the viewer's time zone. */
function calendarDays(at: Date, now: Date) {
  const a = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((a - b) / 86_400_000);
}

export default function CountdownPill({ target, today = "IT'S TODAY", big = false, center = false, className = "" }: {
  target: Date;
  /** What it says once the day has come. */
  today?: string;
  /** Larger type, for a desktop column. */
  big?: boolean;
  center?: boolean;
  className?: string;
}) {
  // Nothing until mounted, so the server's clock never disagrees with the browser's.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const t0 = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => { clearTimeout(t0); clearInterval(t); };
  }, []);
  if (!now) return <span className={`inline-block ${big ? "h-9" : "h-7"} ${className}`} aria-hidden />;
  const ms = Math.max(0, target.getTime() - now.getTime());
  const days = calendarDays(target, now);
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(ms / 3_600_000) % 24;
  const m = Math.floor(ms / 60_000) % 60;
  const sec = Math.floor(ms / 1000) % 60;
  const [color, text, loud, beat] =
    days <= 0 ? ["#ff5a4a", today, true, "0.9s"]
    // Hours left, not a clock time: "TOMORROW · 27h 02m 16s".
    : days === 1 ? ["#ff5a4a", `TOMORROW · ${Math.floor(ms / 3_600_000)}h ${two(m)}m ${two(sec)}s`, true, "0.9s"]
    : days <= 7 ? ["#ff9f4a", `${days} DAYS · ${two(h)}:${two(m)}:${two(sec)}`, true, "1.4s"]
    : [days <= 21 ? "#ff7ab6" : GOLD, `${Math.floor(ms / 86_400_000)}d ${two(h)}h ${two(m)}m ${two(sec)}s`, false, ""];
  const size = loud ? (big ? "text-[30px]" : "text-[20px]") : (big ? "text-[20px]" : "text-[14px]");
  return (
    <span
      className={`inline-flex items-center gap-2 font-bold ${beat ? s.thump : ""} ${center ? s.center : ""} ${className}`}
      style={{ color, animationDuration: beat || undefined }}
      role="timer"
      aria-label={`Countdown: ${text}`}
    >
      <Cake size={loud ? (big ? 26 : 20) : (big ? 20 : 17)} aria-hidden />
      <span className={`font-fm-mono tabular-nums ${size}`}>{text}</span>
      {!loud && <span className={`${big ? "text-[18px]" : "text-[14px]"} opacity-80`}>to go</span>}
    </span>
  );
}

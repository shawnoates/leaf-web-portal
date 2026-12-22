"use client";

import { ArrowUpRight, Check } from "lucide-react";
import { Button } from "@/components/crew/CrewShell";
import { run, type CrewAuth, type CycleView } from "@/lib/crew";

const firstNameOf = (name?: string | null) => (name || "").trim().split(/\s+/)[0] || "The host";

/**
 * A game that's set: one person gets everyone's tickets, so the crew sits
 * together. Money is separate (CrewMoneyCard) and only if they want it.
 */
export default function GameTickets({ c, going, waiting, who: host, busy, onAct, auth }: {
  c: CycleView; going: number; waiting: number; who: string; busy: string | null;
  onAct: (key: string, fn: () => Promise<unknown>) => Promise<void>; auth: CrewAuth;
}) {
  const o = c.chosenOption!;
  const who = firstNameOf(host);
  const from = o.priceFrom ? ` From $${o.priceFrom} each.` : "";
  if (c.state === "booked") {
    return (
      <p className="m-0 flex items-start gap-1.5 text-sm text-fm-ink-2">
        <Check size={16} className="mt-0.5 shrink-0" aria-hidden /> {c.isHost ? "You have the tickets. Everyone going got a note." : `${who} has the tickets.`}
      </p>
    );
  }
  if (!c.isHost) return <p className="m-0 text-sm leading-snug text-fm-ink-2">{who} is getting the tickets, so you all sit together. Say if you&rsquo;re going so they get enough.{from}</p>;
  return (
    <div className="flex flex-col gap-3 rounded-[18px] bg-fm-card px-4 py-3.5">
      <p className="m-0 text-sm leading-snug text-fm-ink-2">
        <span className="font-semibold text-fm-ink">You&rsquo;re getting the tickets.</span> {going} going{waiting ? `, ${waiting} still to answer` : ""}. Get them in one order so you sit together.{from}
      </p>
      <a href={o.ticketUrl!} target="_blank" rel="noreferrer" className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full bg-fm-ink text-[15px] font-semibold text-fm-canvas">
        See tickets<ArrowUpRight size={16} aria-hidden />
      </a>
      <Button kind="ghost" small disabled={busy !== null} onClick={() => onAct("booked", () => run("markCrewBooked", auth, { cycleId: c.cycleId }))}>
        {busy === "booked" ? "Saving…" : "I have the tickets"}
      </Button>
    </div>
  );
}

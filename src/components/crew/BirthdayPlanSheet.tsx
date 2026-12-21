"use client";

/*
 * "Plan Micah's birthday" on a crew page (Home's birthday card opens it with
 * ?birthday=<their id>, and so does the crew page's own birthday card): the
 * nights around it most of the crew looks free, not only the birthday
 * (crewBirthdayIdeas), and the crew's dinner spot. Start the vote asks
 * everyone in the crew which nights work (planCrewBirthday).
 */

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { Sheet02 } from "@/components/crew/Crew02";
import { Spinner } from "@/components/crew/CrewShell";
import { dayLabel, run, timeLabel, type CrewAuth } from "@/lib/crew";
import { trackMarketingEvent } from "@/components/marketing/analytics";

type Night = { date: string; time: string; free: number | null; known: number | null; birthday: boolean };
type Ideas = {
  honoreeId: string;
  name: string;
  birthday: string;
  time: string;
  options: Night[];
  place: { locationId: string; name: string | null } | null;
  busy: boolean;
  started: boolean;
};

export default function BirthdayPlanSheet({ auth, birthdayOf, onClose, onStarted }: {
  auth: CrewAuth;
  birthdayOf: string;
  onClose: () => void;
  onStarted: () => Promise<void>;
}) {
  const [ideas, setIdeas] = useState<Ideas | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [withPlace, setWithPlace] = useState(true);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let live = true;
    run<Ideas>("crewBirthdayIdeas", auth, { birthdayOf })
      .then((r) => {
        if (!live) return;
        setIdeas(r);
        setPicked(r.options.map((o) => o.date));
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "Couldn\u2019t load the nights."));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [birthdayOf]);

  const start = async () => {
    if (!ideas || !picked.length) return;
    setSending(true);
    setError("");
    try {
      await run("planCrewBirthday", auth, {
        birthdayOf,
        options: ideas.options.filter((o) => picked.includes(o.date)).map((o) => ({ date: o.date, time: o.time })),
        locationId: withPlace && ideas.place ? ideas.place.locationId : null,
      });
      trackMarketingEvent("friend_mode_birthday_planned", { nights: picked.length, withPlace: Boolean(withPlace && ideas.place) });
      await onStarted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setSending(false);
    }
  };

  const title = ideas ? `${ideas.name}\u2019s birthday` : "Plan the birthday";
  const sub = ideas ? `${dayLabel(ideas.birthday)} \u00b7 the nights most of you are free` : undefined;
  const toggle = (d: string) => setPicked((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]));

  return (
    <Sheet02 title={title} sub={sub} onClose={onClose}>
      {!ideas && !error && (
        <div className="flex items-center gap-3 py-6 text-sm text-fm-muted"><Spinner /> Checking who&rsquo;s free&hellip;</div>
      )}
      {ideas?.started && <p className="m-0 py-2 text-[15px] text-fm-ink-2">The crew is already planning it.</p>}
      {ideas && !ideas.started && (
        <div className="flex flex-col gap-4">
          {ideas.options.length === 0 ? (
            <p className="m-0 text-[15px] text-fm-ink-2">It&rsquo;s too close to plan a night for it.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {ideas.options.map((o) => {
                const on = picked.includes(o.date);
                return (
                  <button
                    key={o.date}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(o.date)}
                    className={`relative flex flex-col items-start gap-0.5 rounded-2xl border p-3 text-left transition ${on ? "border-fm-accent bg-fm-card" : "border-fm-line bg-transparent opacity-70"}`}
                  >
                    <span className="text-[15px] font-semibold">{dayLabel(o.date)}{o.birthday ? " \ud83c\udf82" : ""}</span>
                    <span className="text-[13px] text-fm-muted">
                      {timeLabel(o.time)}{o.known ? ` \u00b7 ${o.free} of ${o.known} free` : ""}
                    </span>
                    {on && <Check aria-hidden className="absolute right-3 top-3 h-4 w-4 text-fm-accent" />}
                  </button>
                );
              })}
            </div>
          )}
          {ideas.place?.name && (
            <label className="flex items-center gap-3 text-[15px]">
              <input type="checkbox" checked={withPlace} onChange={(e) => setWithPlace(e.target.checked)} className="h-5 w-5 accent-[var(--color-fm-accent)]" />
              Dinner at {ideas.place.name}
            </label>
          )}
          {ideas.busy && <p className="m-0 text-sm text-fm-muted">The crew is planning a night right now. Start this once it&rsquo;s set.</p>}
          <button
            type="button"
            disabled={sending || ideas.busy || !picked.length}
            onClick={start}
            className="flex h-12 items-center justify-center rounded-full bg-fm-accent px-6 text-[15px] font-bold text-fm-canvas transition hover:brightness-105 disabled:opacity-50"
          >
            {sending ? "Starting\u2026" : "Start the vote"}
          </button>
          <p className="m-0 -mt-2 text-center text-[13px] text-fm-muted">Everyone in the crew picks the nights that work.</p>
        </div>
      )}
      {error && <p className="m-0 mt-3 text-sm text-fm-danger">{error}</p>}
    </Sheet02>
  );
}

"use client";

/*
 * "Plan Micah's birthday" on a crew page (Home's birthday card opens it with
 * ?birthday=<their id>, and so does the crew page's own birthday card): the
 * nights around it most of the crew looks free, not only the birthday
 * (crewBirthdayIdeas), plus any night you add (crewNightsFree). Where: the
 * crew's one place, or the book's places; two or more go to the vote too,
 * and Leaf's pick (the first) wins with no votes. Start the vote asks
 * everyone in the crew (planCrewBirthday).
 */

import { useEffect, useState } from "react";
import { Check, Loader2, MapPin, Plus } from "lucide-react";
import { Sheet02 } from "@/components/crew/Crew02";
import { dayLabel, run, timeLabel, type CrewAuth } from "@/lib/crew";
import { trackMarketingEvent } from "@/components/marketing/analytics";

type Night = { date: string; time: string; free: number | null; known: number | null; birthday?: boolean; added?: boolean; checking?: boolean };
type Place = { locationId: string; name: string; kind: string | null };
type Ideas = {
  honoreeId: string;
  name: string;
  birthday: string;
  time: string;
  options: Night[];
  fixedPlace: { name: string; locationId: string | null } | null;
  places: Place[];
  busy: boolean;
  started: boolean;
};

const MAX_NIGHTS = 6;
const MAX_PLACES = 4;

/** Today, 'YYYY-MM-DD' in the viewer's own time. */
function todayYmd() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
const addDays = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const weekdayOf = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getUTCDay();
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The days to add from, as calendar weeks (Sunday first): tomorrow through
 * three weeks past the birthday, at least four weeks. Null pads the first week.
 */
function calendarWeeks(birthday: string) {
  const first = addDays(todayYmd(), 1);
  const lastByBirthday = addDays(birthday, 21);
  const lastByLength = addDays(first, 27);
  const last = lastByBirthday > lastByLength ? lastByBirthday : lastByLength;
  const days: (string | null)[] = Array(weekdayOf(first)).fill(null);
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return weeks;
}

export default function BirthdayPlanSheet({ auth, birthdayOf, name = null, onClose, onStarted }: {
  auth: CrewAuth;
  birthdayOf: string;
  /** Their first name, from the crew page, so the title is right while it loads. */
  name?: string | null;
  onClose: () => void;
  onStarted: () => Promise<void>;
}) {
  const [ideas, setIdeas] = useState<Ideas | null>(null);
  const [nights, setNights] = useState<Night[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [placesPicked, setPlacesPicked] = useState<string[]>([]);
  // The calendar under the nights: tap days to add them (any number), tap again to take them off.
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let live = true;
    run<Ideas>("crewBirthdayIdeas", auth, { birthdayOf })
      .then((r) => {
        if (!live) return;
        setIdeas(r);
        setNights(r.options);
        setPicked(r.options.map((o) => o.date));
        // Leaf's top three from the book go to the vote; the first is Leaf's pick.
        setPlacesPicked((r.places || []).slice(0, 3).map((p) => p.locationId));
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "Couldn\u2019t load the nights."));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [birthdayOf]);

  const toggleNight = (d: string) => setPicked((p) => (p.includes(d) ? p.filter((x) => x !== d) : p.length >= MAX_NIGHTS ? p : [...p, d]));
  const togglePlace = (id: string) => setPlacesPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_PLACES ? p : [...p, id]));

  // A day tapped on the calendar: on the vote (it shows at once; who's free
  // fills in when Leaf has checked), or off it again.
  const tapDay = (date: string) => {
    if (!ideas) return;
    if (picked.includes(date)) {
      setPicked((p) => p.filter((x) => x !== date));
      // One added by hand goes away again; Leaf's own stay as tiles to tap back on.
      setNights((ns) => ns.filter((n) => n.date !== date || !n.added));
      return;
    }
    if (picked.length >= MAX_NIGHTS) return;
    setPicked((p) => [...p, date]);
    if (nights.some((n) => n.date === date)) return;
    setNights((ns) => [...ns, { date, time: ideas.time, free: null, known: null, birthday: date === ideas.birthday, added: true, checking: true }]
      .sort((a, b) => a.date.localeCompare(b.date)));
    run<{ nights: Night[] }>("crewNightsFree", auth, { dates: [date] })
      .then((r) => {
        const n = r.nights[0];
        setNights((ns) => ns.map((x) => (x.date === date ? { ...x, ...(n ? { time: n.time, free: n.free, known: n.known } : {}), checking: false } : x)));
      })
      .catch(() => setNights((ns) => ns.map((x) => (x.date === date ? { ...x, checking: false } : x))));
  };

  const start = async () => {
    if (!ideas || !picked.length) return;
    setSending(true);
    setError("");
    try {
      const placeIds = (ideas.places || []).filter((p) => placesPicked.includes(p.locationId)).map((p) => p.locationId);
      await run("planCrewBirthday", auth, {
        birthdayOf,
        options: nights.filter((o) => picked.includes(o.date)).map((o) => ({ date: o.date, time: o.time })),
        placeIds,
      });
      trackMarketingEvent("friend_mode_birthday_planned", { nights: picked.length, places: placeIds.length });
      await onStarted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setSending(false);
    }
  };

  const who = ideas?.name || name;
  const title = who ? `${who}\u2019s birthday` : "Plan the birthday";
  const sub = ideas ? `${dayLabel(ideas.birthday)} \u00b7 the nights most of you are free` : undefined;
  const places = ideas?.places || [];
  const chosen = places.filter((p) => placesPicked.includes(p.locationId));
  const placeLine = chosen.length === 0 ? "Leaf picks the place."
    : chosen.length === 1 ? `At ${chosen[0].name}.`
    : "The crew votes on these too. No votes: Leaf picks.";

  return (
    <Sheet02 title={title} sub={sub} onClose={onClose}>
      {!ideas && !error && (
        <div className="flex flex-col gap-3" aria-busy="true">
          <div className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-[68px] animate-pulse rounded-2xl border border-fm-line bg-fm-card motion-reduce:animate-none" />)}
          </div>
          <p className="m-0 flex items-center gap-2 text-sm text-fm-muted">
            <Loader2 size={15} aria-hidden className="animate-spin motion-reduce:animate-none" /> Checking who&rsquo;s free&hellip;
          </p>
        </div>
      )}
      {ideas?.started && <p className="m-0 py-2 text-[15px] text-fm-ink-2">The crew is already planning it.</p>}
      {ideas && !ideas.started && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-2">
            {nights.map((o) => {
              const on = picked.includes(o.date);
              return (
                <button
                  key={o.date}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleNight(o.date)}
                  className={`relative flex flex-col items-start gap-0.5 rounded-2xl border p-3 text-left transition ${on ? "border-fm-accent bg-fm-card" : "border-fm-line bg-transparent opacity-70"}`}
                >
                  <span className="text-[15px] font-semibold">{dayLabel(o.date)}{o.birthday ? " \ud83c\udf82" : ""}</span>
                  <span className="text-[13px] text-fm-muted">
                    {timeLabel(o.time)}{o.checking ? " \u00b7 checking\u2026" : o.known ? ` \u00b7 ${o.free} of ${o.known} free` : ""}
                  </span>
                  {on && <Check aria-hidden className="absolute right-3 top-3 h-4 w-4 text-fm-accent" />}
                </button>
              );
            })}
            <button
              type="button"
              aria-expanded={calendarOpen}
              onClick={() => setCalendarOpen((v) => !v)}
              className="flex min-h-[68px] items-center justify-center gap-1.5 rounded-2xl border border-dashed border-fm-line p-3 text-sm font-semibold text-fm-accent"
            >
              {calendarOpen ? "Done adding" : <><Plus size={15} strokeWidth={2.6} aria-hidden /> Add nights</>}
            </button>
          </div>

          {calendarOpen && (
            <div className="flex flex-col gap-1.5" role="group" aria-label="Add nights">
              <div className="grid grid-cols-7 gap-1 text-center font-fm-mono text-[10px] uppercase tracking-[0.1em] text-fm-muted">
                {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i}>{d}</span>)}
              </div>
              {calendarWeeks(ideas.birthday).map((week, w) => (
                <div key={w} className="grid grid-cols-7 gap-1">
                  {week.map((d, i) => {
                    if (!d) return <span key={i} />;
                    const on = picked.includes(d);
                    const day = Number(d.slice(8));
                    const monthStart = day === 1 || (w === 0 && week.findIndex(Boolean) === i);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        aria-label={dayLabel(d)}
                        disabled={!on && picked.length >= MAX_NIGHTS}
                        onClick={() => tapDay(d)}
                        className={`relative flex h-11 flex-col items-center justify-center rounded-xl text-[14px] transition disabled:opacity-40 ${on ? "bg-fm-accent font-bold text-fm-canvas" : "bg-fm-card text-fm-ink"} ${d === ideas.birthday && !on ? "ring-1 ring-fm-accent" : ""}`}
                      >
                        {monthStart && <span className={`text-[9px] leading-none ${on ? "" : "text-fm-muted"}`}>{MONTHS[Number(d.slice(5, 7)) - 1]}</span>}
                        <span className="leading-none">{day}</span>
                        {d === ideas.birthday && <span aria-hidden className="absolute -right-1 -top-1.5 text-[11px]">{"\ud83c\udf82"}</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
              <span className="text-[13px] text-fm-muted">{`Tap any days to add them. Up to ${MAX_NIGHTS} nights.`}</span>
            </div>
          )}

          {ideas.fixedPlace ? (
            <p className="m-0 flex items-center gap-2 text-[15px] text-fm-ink-2">
              <MapPin size={16} aria-hidden className="shrink-0 text-fm-muted" /> At {ideas.fixedPlace.name}
            </p>
          ) : places.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="font-fm-mono text-[11px] uppercase tracking-[0.12em] text-fm-muted">Where</span>
              <div className="flex flex-wrap gap-2">
                {places.map((p) => {
                  const on = placesPicked.includes(p.locationId);
                  return (
                    <button
                      key={p.locationId}
                      type="button"
                      aria-pressed={on}
                      onClick={() => togglePlace(p.locationId)}
                      className={`flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition ${on ? "border-fm-accent bg-fm-card text-fm-ink" : "border-fm-line text-fm-ink-2"}`}
                    >
                      {on && <Check size={14} aria-hidden className="text-fm-accent" />}
                      {p.name}
                    </button>
                  );
                })}
              </div>
              <span className="text-[13px] text-fm-muted">{placeLine}</span>
            </div>
          )}

          {ideas.busy && <p className="m-0 text-sm text-fm-muted">The crew is planning a night right now. Start this once it&rsquo;s set.</p>}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={sending || ideas.busy || !picked.length}
              onClick={start}
              className="flex h-12 items-center justify-center rounded-full bg-fm-accent px-6 text-[15px] font-bold text-fm-canvas transition hover:brightness-105 disabled:opacity-50"
            >
              {sending ? "Starting\u2026" : "Start the vote"}
            </button>
            <p className="m-0 text-center text-[13px] text-fm-muted">Everyone in the crew picks the nights that work.</p>
          </div>
        </div>
      )}
      {error && <p className="m-0 mt-3 text-sm text-fm-danger">{error}</p>}
    </Sheet02>
  );
}

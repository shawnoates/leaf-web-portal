"use client";

import { useState } from "react";
import { ArrowUpRight, CalendarPlus, Check, Share2 } from "lucide-react";
import Parse from "@/lib/parse-client";
import { longDay, shortDay, timeRange } from "@/lib/pick-dates";
import type { CalendarPick, CalendarPicksData } from "@/lib/audience-calendars";

// The week's picks on an audience calendar (AFFINITY_CALENDARS_SPEC.md §8a).
// These are other organizers' events: Details goes to their page, and nobody
// RSVPs here. Rendered on the server too, so search engines read the list.

const checkedLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric" });

function icsHref(pick: CalendarPick): string | null {
  if (!pick.startTime) return null;
  const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
  const sp = new URLSearchParams({
    uid: `pick-${pick.id}`,
    title: pick.title,
    dateISO: `${pick.days[0]}T12:00:00`,
    time: pick.startTime,
    durationHours: String(pick.endTime ? (mins(pick.endTime) - mins(pick.startTime)) / 60 : 1),
    description: `${pick.ageLabel}. ${pick.priceLabel}. Check the organizer's page before you go.`,
    locationName: pick.place,
    locationAddress: pick.address,
    url: pick.link,
  });
  return `/api/ics?${sp.toString()}`;
}

function Pick({ pick }: { pick: CalendarPick }) {
  const time = timeRange(pick.startTime, pick.endTime);
  const more = pick.days.slice(1);
  const ics = pick.cancelled ? null : icsHref(pick);
  const facts = [pick.ageLabel, pick.priceLabel];

  return (
    <article className={`py-7 md:grid md:gap-8 ${pick.imageURL ? "md:grid-cols-[240px_1fr_auto]" : "md:grid-cols-[1fr_auto]"} ${pick.cancelled ? "text-zinc-400" : ""}`}>
      {pick.imageURL && (
        <figure className="mb-4 md:mb-0">
          <img
            src={pick.imageURL}
            alt={pick.place}
            loading="lazy"
            className={`aspect-[16/10] w-full bg-zinc-100 object-cover ${pick.cancelled ? "opacity-50 grayscale" : ""}`}
          />
          <figcaption className="mt-1.5 text-xs text-zinc-500">
            Photo: {pick.imageCredit ? `${pick.imageCredit}, Google` : "Google"}
          </figcaption>
        </figure>
      )}
      <div className="max-w-2xl">
        {pick.cancelled && (
          <p className="mb-1.5 text-sm font-semibold text-red-700">Cancelled by the organizer</p>
        )}
        <h4 className={`text-xl leading-snug tracking-tight ${pick.cancelled ? "line-through" : "text-zinc-900"}`}>
          {pick.title}
        </h4>
        <p className="mt-1 text-[15px] text-zinc-600">
          {[time, pick.timeNote].filter(Boolean).join(". ")}
        </p>
        <p className="text-[15px] text-zinc-600">
          {[pick.place === pick.title ? null : pick.place, pick.address, pick.neighborhood].filter(Boolean).join(", ")}
        </p>
        <p className="mt-2 text-[15px] font-medium text-leaf-700">{facts.join(" · ")}</p>
        {pick.blurb && <p className="mt-2 text-[15px] leading-relaxed text-zinc-700">{pick.blurb}</p>}
        {pick.goodToKnow && (
          <p className="mt-1 text-[15px] leading-relaxed text-zinc-700">
            <span className="font-semibold">Good to know:</span> {pick.goodToKnow}
          </p>
        )}
        {more.length > 0 && (
          <p className="mt-2 text-sm text-zinc-500">Also {more.map(shortDay).join("; ")}</p>
        )}
      </div>
      <div className="mt-4 flex items-start gap-5 md:mt-1 md:flex-col md:items-end md:gap-3">
        <a
          href={pick.link}
          target="_blank"
          rel="noopener"
          onClick={() => { Parse.Cloud.run("recordCalendarPickClick", { pickId: pick.id }).catch(() => {}); }}
          className="inline-flex items-center gap-1 whitespace-nowrap py-1 text-sm font-semibold text-leaf-700 underline underline-offset-4 hover:text-leaf-900"
          aria-label={`Details for ${pick.title}, on the organizer's page`}
        >
          Details <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </a>
        {ics && (
          <a
            href={ics}
            className="inline-flex items-center gap-1.5 whitespace-nowrap py-1 text-sm text-zinc-600 hover:text-zinc-900"
            aria-label={`Add ${pick.title} to your calendar`}
          >
            <CalendarPlus className="h-4 w-4" aria-hidden="true" /> Add to calendar
          </a>
        )}
      </div>
    </article>
  );
}

export default function CalendarPicks({
  data,
  heading,
  shareLabel = "Send to a friend",
  shareAsk = "Know someone who'd like it?",
  onFollow,
}: {
  data: CalendarPicksData;
  heading: string;
  shareLabel?: string;
  shareAsk?: string;
  /** Opens the follow sheet. Absent while the page loads, and for people already following. */
  onFollow?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    // Tagged so a follow from a forwarded link is counted as one (§13).
    const url = `${window.location.origin}${window.location.pathname}?src=aud-fwd`;
    try {
      if (navigator.share) { await navigator.share({ title: data.name, url }); return; }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* closed the share sheet, or the clipboard is blocked */ }
  };

  const groups: { key: string; label: string; picks: CalendarPick[] }[] = [];
  for (const pick of data.picks) {
    const key = pick.days[0];
    const group = groups.find((g) => g.key === key);
    if (group) group.picks.push(pick);
    else groups.push({ key, label: longDay(key), picks: [pick] });
  }

  return (
    <section className="mx-auto max-w-6xl px-6 pb-10 pt-10 md:pt-14" aria-labelledby="calendar-picks">
      <h2 id="calendar-picks" className="max-w-3xl text-balance text-3xl font-light leading-tight tracking-tight text-zinc-900 md:text-[42px]">
        {heading}
      </h2>
      {data.description && <p className="mt-3 max-w-2xl text-base leading-relaxed text-zinc-600">{data.description}</p>}

      {groups.length === 0 ? (
        <p className="mt-10 border-t border-zinc-200 pt-8 text-lg text-zinc-700">New picks every Thursday.</p>
      ) : (
        <>
          <p className="mt-3 max-w-2xl text-sm text-zinc-500">
            Other organizers run these. We check each one on their page before listing it
            {data.checkedAt ? `, last on ${checkedLabel(data.checkedAt)}` : ""}.
          </p>
          <div className="mt-10">
            {groups.map((group) => (
              <div key={group.key} className="border-t border-zinc-900 pt-4 md:grid md:grid-cols-[220px_1fr] md:gap-10">
                <h3 className="text-base font-semibold text-zinc-900 md:sticky md:top-24 md:self-start md:pt-6">{group.label}</h3>
                <div className="divide-y divide-zinc-200 pb-3">
                  {group.picks.map((pick) => <Pick key={pick.id} pick={pick} />)}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="mt-6 flex flex-col gap-4 bg-leaf-50 p-6 md:flex-row md:items-center md:justify-between md:px-8">
        <p className="text-lg text-leaf-900">
          {onFollow ? "New picks go up every Thursday. Follow to keep this list." : `New picks go up every Thursday. ${shareAsk}`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {onFollow && (
            <button type="button" onClick={onFollow} className="bg-leaf-700 px-6 py-3 text-sm font-semibold text-white hover:bg-leaf-800">
              Follow
            </button>
          )}
          <button
            type="button"
            onClick={share}
            className="inline-flex items-center gap-2 border border-leaf-600 px-5 py-3 text-sm font-semibold text-leaf-700 hover:bg-leaf-100"
          >
            {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Share2 className="h-4 w-4" aria-hidden="true" />}
            {copied ? "Link copied" : shareLabel}
          </button>
        </div>
      </div>
    </section>
  );
}

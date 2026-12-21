"use client";

/**
 * The Crew Book — /crew/[token]/book
 *
 * The crew's shared book in rows: Discover (one-tap ideas: members' saves,
 * places like the book's, popular nearby), Happenings (shared plans, events,
 * movies, and events the crew watches for) and Places (who added each,
 * upvotes, tried). Beside it, "Find places". Members' own saves come up in
 * Discover, so there's no separate saves list.
 *
 * Phone: one column, the book as rows. Desktop (lg+): the book as a 3-column
 * card grid with Find places in a sidebar.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, Check, ChevronLeft, ChevronUp, ClipboardPaste, Eye, Link2, Plus, Search, Sun, X } from "lucide-react";
import VenueSearch from "@/components/VenueSearch";
import PlacePhoto from "@/components/crew/PlacePhoto";
import ShareFromInstagramHint from "@/components/crew/ShareFromInstagramHint";
import { importLink, isLink, linkHost } from "@/components/crew/PasteLinkToBook";
import WatchingStrip from "@/components/crew/WatchingStrip";
import { DiscoverRow } from "@/components/crew/BookRows";
import { useCrewAuth } from "@/components/crew/useCrewAuth";
import { Button, CrewShell, CrewTopBar, DeadState, DisplayTitle, Eyebrow, Spinner, useInApp } from "@/components/crew/CrewShell";
import { spotHref, crewHref, run, toDate, type BookSpot, type CrewAuth, type DiscoverItem, type SavedPlace, type WatchItem } from "@/lib/crew";

/** A real place from Google Places (server: crew-places.js). */
type Suggested = {
  placeId: string; name: string; address: string | null; shortAddress: string | null; category: string | null;
  rating: number | null; lat: number | null; lng: number | null; saves: number; isNew?: boolean;
  /** Why it fits the ask (from the prompt search), or the place's own line. */
  blurb?: string | null;
};
type Book = {
  crew: { id: string; name: string }; shared: BookSpot[]; mine: SavedPlace[]; popular?: Suggested[]; watching?: WatchItem[];
  /** The book in rows (newer servers): Places, Happenings, and Discover. */
  places?: BookSpot[]; happenings?: BookSpot[]; discover?: DiscoverItem[];
};

const BOOK_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export default function CrewBookClient({ token }: { token: string }) {
  const load = useCrewAuth(token);
  if (load.status === "loading") return <Spinner label="Opening the book…" />;
  if (load.status === "expired") return <DeadState title="This link has expired." body="Text PLAN to the number Leaf wrote from and you'll get a fresh one." />;
  if (load.status === "error") return <DeadState title="Couldn't open the book." body={load.message} />;
  // Invitees answer on the crew page first; the book stays closed until then.
  if (load.data.me.status === "invited" || load.data.me.status === "declined") return <GoTo href={crewHref(load.auth)} />;
  return <BookView auth={load.auth} crewName={load.data.crew.name} canAdd={load.data.me.status === "in"} isOwner={load.data.me.isOwner} hiddenTips={load.data.me.hiddenTips} />;
}

function GoTo({ href }: { href: string }) {
  useEffect(() => { window.location.replace(href); }, [href]);
  return <Spinner label="Opening your invite…" />;
}

function BookView({ auth, crewName, canAdd, isOwner, hiddenTips }: { auth: CrewAuth; crewName: string; canAdd: boolean; isOwner: boolean; hiddenTips?: string[] }) {
  const [book, setBook] = useState<Book | null>(null);
  const [sort, setSort] = useState<"wanted" | "new">("wanted");
  // A filter pill ("Happy hours", "Rooftops"): only entries with that tag.
  const [tag, setTag] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // What Leaf finds for what's typed (a team's next game, a show's next date),
  // so the search's "Watch for" row can show it and move to the top.
  const [eventLookup, setEventLookup] = useState<{ q: string; matches: Found[] } | null>(null);
  const typed = query.trim();
  useEffect(() => {
    if (!canAdd || typed.length < 4) return;
    let live = true;
    const t = setTimeout(() => {
      run<{ matches: Found[] }>("previewCrewEvent", auth, { query: typed })
        .then((r) => { if (live) setEventLookup({ q: typed, matches: r.matches }); })
        .catch(() => {});
    }, 600);
    return () => { live = false; clearTimeout(t); };
  }, [typed, canAdd, auth]);
  const [addingEvent, setAddingEvent] = useState(false);
  // From the crew page's "+ Add": the search starts focused.
  // From the crew page's empty book: "Watch for an event" opens Add an event on "No, Leaf finds it".
  const [focusSearch, setFocusSearch] = useState(false);
  // The link icon in the search box opens a sheet to paste a post or event page into.
  const [linkSheet, setLinkSheet] = useState(false);
  const [linkText, setLinkText] = useState("");
  const [watchFirst, setWatchFirst] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setFocusSearch(q.has("add"));
    if (q.has("watch")) { setWatchFirst(true); setAddingEvent(true); }
    // From the crew page's Find places box: search for what was typed there.
    const find = (q.get("find") || "").trim();
    if (find.length >= 3) setAutoFind(find);
  }, []);
  const [autoFind, setAutoFind] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // A pasted link being imported on the server: lands in the book in a minute.
  const [linkNote, setLinkNote] = useState("");
  const [error, setError] = useState("");
  // "Added Caffe Reggio to the book" after a search add; hides itself.
  const [toast, setToast] = useState("");
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(t);
  }, [toast]);
  const addedToast = (r: { alreadyInBook?: boolean; name?: string | null } | null, name: string) => {
    const n = r?.name || name;
    setToast(r?.alreadyInBook ? `${n} is already in the book. You +1\u2019d it.` : `Added ${n} to the book`);
  };
  // "What are you in the mood for?" — real places for a vibe (searchCrewPlaces).
  const [vibe, setVibe] = useState("");
  const [found, setFound] = useState<Suggested[] | null>(null);
  // Why a search came back empty: the crew's daily limit, or an error —
  // both used to read as "Nothing matched", which hid the real cause.
  const [findNote, setFindNote] = useState("");
  const [finding, setFinding] = useState(false);
  const inApp = useInApp();
  const findPlaces = async (text = vibe) => {
    if (text.trim().length < 3) return;
    setFinding(true);
    setFindNote("");
    try {
      const r = await run<{ results: Suggested[]; limited?: boolean }>("searchCrewPlaces", auth, { query: text.trim() });
      setFound(r.results);
      if (r.limited) setFindNote("This crew has used today's searches. More tomorrow.");
    } catch (e) {
      setFound([]);
      setFindNote(e instanceof Error ? e.message : "Search isn't working right now.");
    } finally { setFinding(false); }
  };

  useEffect(() => {
    if (!autoFind) return;
    setVibe(autoFind);
    setAutoFind(null);
    void findPlaces(autoFind);
    // Once the book has drawn, bring the Find places panel into view.
    setTimeout(() => document.getElementById("find-places")?.scrollIntoView({ behavior: "smooth", block: "start" }), 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFind]);

  // The last book this device saw shows at once; the fetch below replaces it.
  const cacheKey = `crewBook:${JSON.stringify(auth)}`;
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(cacheKey);
      const cached = raw ? (JSON.parse(raw) as { book: Book; at: number }) : null;
      if (cached?.book && Date.now() - cached.at < BOOK_CACHE_MAX_AGE_MS) setBook((b) => b ?? cached.book);
    } catch { /* no cache: wait for the fetch */ }
  }, [cacheKey]);
  const refresh = useCallback(async () => {
    const fresh = await run<Book>("getCrewBook", auth);
    setBook(fresh);
    try { window.localStorage.setItem(cacheKey, JSON.stringify({ book: fresh, at: Date.now() })); } catch { /* storage full */ }
  }, [auth, cacheKey]);
  useEffect(() => { refresh().catch((e) => setError(e.message)); }, [refresh]);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    try { await fn(); await refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); } finally { setBusy(null); }
  };

  // Paste a link (a post, an event page): the server reads it and files it in
  // the book — Places with a venue, Happenings without. It takes a minute, so
  // the book refreshes a couple of times while it lands.
  const addLink = (url: string) => act("link", async () => {
    const note = await importLink(auth, url, refresh);
    setQuery("");
    setLinkSheet(false);
    setLinkText("");
    if (note) {
      setLinkNote(note);
      setTimeout(() => setLinkNote(""), 60000);
    }
  });

  if (!book) return <Spinner label="Opening the book…" />;
  // Rows when the server sends them: Places on their own, Happenings above.
  const rows = Boolean(book.places);
  // Most wanted, the way Leaf picks: places the crew hasn't been yet first, then most 👍.
  const allShared = [...(rows ? book.places! : book.shared)].sort((a, b) => (sort === "wanted" ? (a.triedAt ? 1 : 0) - (b.triedAt ? 1 : 0) || b.upvotes - a.upvotes : 0));
  const allHappenings = (book.happenings || []).filter((h) => h.kind !== "watch");
  // Pills: tags two or more entries share, most common first, six at most.
  const tagCounts = new Map<string, number>();
  for (const s of [...allShared, ...allHappenings]) for (const t of s.tags || []) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
  const pills = [...tagCounts].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t]) => t);
  const activeTag = tag && pills.includes(tag) ? tag : null;
  const tagged = (s: BookSpot) => !activeTag || (s.tags || []).includes(activeTag);
  const shared = allShared.filter(tagged);
  const happenings = allHappenings.filter(tagged);
  // Watched events count as events.
  const watching = !activeTag || activeTag === "Events" ? book.watching || [] : [];

  const suggestionRow = (p: Suggested) => (
    <li key={p.placeId} className="flex items-center gap-3 py-3.5">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-base font-semibold lg:text-[15px]">{p.name}</span>
          {p.isNew && <span className="shrink-0 rounded-full bg-fm-accent px-1.5 py-0.5 text-[10px] font-semibold uppercase text-fm-canvas">New</span>}
        </div>
        {p.blurb && <div className="text-[13px] leading-snug text-fm-ink-2">{p.blurb}</div>}
        <div className="truncate text-[13px] text-fm-muted">
          {[p.category, p.shortAddress, p.rating ? `★ ${p.rating.toFixed(1)}` : null, p.saves ? `saved by ${p.saves} on Leaf` : null].filter(Boolean).join(" · ")}
        </div>
      </div>
      <Button small disabled={busy !== null || !canAdd} onClick={() => act(`p-${p.placeId}`, async () => {
        const r = await run<{ alreadyInBook?: boolean; name?: string | null }>("addToCrewBook", auth, { placeId: p.placeId, venue: { name: p.name, address: p.address, lat: p.lat, lng: p.lng, placeId: p.placeId } });
        addedToast(r, p.name);
        setFound((f) => f && f.filter((x) => x.placeId !== p.placeId));
      })}>
        <Plus size={14} strokeWidth={2.4} aria-hidden /> Add<span className="sr-only"> {p.name} to {crewName}</span>
      </Button>
    </li>
  );

  return (
    <CrewShell wide topBar={<CrewTopBar auth={auth} active="book" />}>
      {!inApp && (
        <Link href={crewHref(auth)} className="-ml-2 mb-2 flex min-h-11 w-fit items-center gap-0.5 px-2 text-sm font-semibold text-fm-ink-2 hover:text-fm-ink lg:hidden">
          <ChevronLeft size={20} aria-hidden /> {crewName}
        </Link>
      )}

      {/* Title, then the search right under it (it floated at the far right on desktop). */}
      <div className="flex flex-col gap-6 lg:gap-7">
        <div className="flex flex-col gap-2.5 lg:gap-3">
          <span className="hidden text-sm text-fm-muted lg:block">{crewName}</span>
          <DisplayTitle italic="book">The</DisplayTitle>
          <p className="m-0 text-[15px] leading-relaxed text-fm-ink-2">Places the crew wants to go. Leaf plans nights from here first.</p>
        </div>
        {canAdd && (
          <div className="lg:mr-[428px]" /* same width as the book column: page minus the 380px side panel + 48px gap */>
            <label className="relative block">
              <span className="sr-only">Add a place</span>
              <Search size={18} aria-hidden className="pointer-events-none absolute left-[18px] top-1/2 z-10 -translate-y-1/2 text-fm-muted" />
              <VenueSearch
                value={query}
                onChange={setQuery}
                onSelect={(v) => act("search", async () => {
                  const r = await run<{ alreadyInBook?: boolean; name?: string | null }>("addToCrewBook", auth, { placeId: v.placeId, venue: v });
                  addedToast(r, v.name);
                  setQuery("");
                })}
                placeholder="Add a place, or something to watch for"
                className="h-14 w-full rounded-full border pl-12 pr-14 text-[15px] outline-none"
                autoFocus={focusSearch}
                key={focusSearch ? "focus" : "plain"}
                // A pasted link: add the post or page. Otherwise a team, a
                // comedian, a tour: watch for it (BETA).
                extraOption={(q) => {
                  if (isLink(q)) {
                    return {
                      first: true,
                      onSelect: () => void addLink(q),
                      content: (
                        <div className="flex items-center gap-3 px-4 py-3">
                          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-fm-accent text-fm-canvas"><Link2 size={18} strokeWidth={2.2} /></span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold">Add this link to the book</span>
                            <span className="block truncate text-xs text-fm-muted">{linkHost(q)} · Leaf reads it and finds the place or plan</span>
                          </span>
                        </div>
                      ),
                    };
                  }
                  const next = eventLookup?.q === q ? eventLookup.matches[0] : undefined;
                  return {
                    first: Boolean(next) || looksLikeEvent(q),
                    onSelect: () => void act("watch", async () => { await run("addCrewEventWatch", auth, { query: q }); setQuery(""); }),
                    content: (
                      <div className="flex items-center gap-3 px-4 py-3">
                        <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-fm-accent text-fm-canvas"><Eye size={18} strokeWidth={2.2} /></span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">Watch for {next ? next.title : <>&ldquo;{q}&rdquo;</>} <span className="font-fm-mono text-[9px] text-fm-accent">BETA</span></span>
                          <span className="block truncate text-xs text-fm-muted">
                            {next
                              ? `Next: ${shortDate(next.date)}${next.time ? ` · ${clock12(next.time)}` : ""} · ${next.watchParty ? "watch together" : next.venueName}`
                              : "Leaf finds the dates and asks when one fits"}
                          </span>
                        </span>
                      </div>
                    ),
                  };
                }}
              />
              <button
                type="button"
                onClick={() => setLinkSheet(true)}
                aria-label="Add a link: a post or an event page"
                title="Add a link"
                className="absolute right-2 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-fm-muted hover:bg-fm-card hover:text-fm-ink"
              >
                <Link2 size={19} strokeWidth={2.2} aria-hidden />
              </button>
            </label>
            <p className="mb-0 ml-5 mt-2 text-xs text-fm-muted">
              Goes into the book. Got a post or an event page? Tap the link icon.{" "}
              {!addingEvent && <button type="button" className="font-semibold text-fm-ink-2 underline" onClick={() => setAddingEvent(true)}>Add an event</button>}
            </p>
            {addingEvent && (
              <EventForm
                key={watchFirst ? "find" : "dated"}
                find={watchFirst}
                auth={auth}
                busy={busy === "event"}
                onCancel={() => setAddingEvent(false)}
                onAdd={(p) => act("event", async () => { await run("addCrewEvent", auth, p); setAddingEvent(false); })}
                onWatch={(q) => act("event", async () => { await run("addCrewEventWatch", auth, { query: q }); setAddingEvent(false); })}
              />
            )}
          </div>
        )}
      </div>

      {toast && (
        <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          <span className="flex max-w-md items-center gap-2 rounded-full bg-fm-ink px-4 py-2.5 text-sm font-semibold text-fm-canvas shadow-lg">
            <Check size={16} strokeWidth={2.6} aria-hidden /> {toast}
          </span>
        </div>
      )}
      {linkNote && <p role="status" className="mt-4 rounded-2xl bg-fm-surface px-4 py-3 text-sm text-fm-ink-2">{linkNote}</p>}
      {error && <p className="mt-4 rounded-2xl bg-[#3A2321] px-4 py-3 text-sm text-fm-danger">{error}</p>}

      {!rows && (book.watching?.length ?? 0) > 0 && (
        <div className="mt-6 lg:mr-[428px]">
          <WatchingStrip items={book.watching!} auth={auth} isOwner={isOwner} onChange={refresh} />
        </div>
      )}

      {canAdd && (
        <div className="mt-6 lg:mr-[428px]">
          <ShareFromInstagramHint crewName={crewName} inApp={inApp} auth={auth} hiddenTips={hiddenTips} />
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 gap-10 lg:mt-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-12">
        <div className="flex min-w-0 flex-col gap-10">
        {pills.length > 0 && (
          <div role="group" aria-label="Filter the book" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0">
            {pills.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={activeTag === t}
                onClick={() => setTag(activeTag === t ? null : t)}
                className={`h-9 shrink-0 rounded-full border px-3.5 text-[13px] ${activeTag === t ? "border-fm-ink bg-fm-ink font-semibold text-fm-canvas" : "border-fm-line bg-fm-surface font-medium text-fm-ink-2 hover:text-fm-ink"}`}
              >
                {t} <span className={activeTag === t ? "text-fm-canvas/70" : "text-fm-muted"}>{tagCounts.get(t)}</span>
              </button>
            ))}
          </div>
        )}
        {rows && (happenings.length > 0 || watching.length > 0) && (
          <section id="happenings" className="flex min-w-0 scroll-mt-6 flex-col gap-3">
            <Eyebrow>Happenings · {happenings.length + watching.length}</Eyebrow>
            {watching.length > 0 && <WatchingStrip items={watching} auth={auth} isOwner={isOwner} onChange={refresh} />}
            {happenings.length > 0 && (
              <ul className="flex flex-col gap-2 lg:grid lg:grid-cols-2">
                {happenings.map((s) => <HappeningItem key={s.spotId} s={s} busy={busy} act={act} auth={auth} isOwner={isOwner} />)}
              </ul>
            )}
          </section>
        )}
        {!(activeTag && shared.length === 0) && (
        <section className="min-w-0">
          <div className="mb-2 flex items-center justify-between lg:mb-5">
            <Eyebrow>{rows ? "Places" : "In the book"} · {shared.length}</Eyebrow>
            <div role="group" aria-label="Sort" className="flex rounded-full border border-fm-line-dim bg-fm-surface p-[3px]">
              {([["wanted", "Most wanted"], ["new", "New"]] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={sort === key}
                  onClick={() => setSort(key)}
                  className={`h-8 rounded-full px-3 text-[13px] lg:h-9 lg:px-3.5 ${sort === key ? "bg-fm-ink font-semibold text-fm-canvas" : "font-medium text-fm-ink-2 hover:text-fm-ink"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {shared.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-[28px] border border-dashed border-fm-line px-6 py-12 text-center lg:min-h-[320px] lg:justify-center">
              <p className="m-0 font-fm-serif text-[28px] leading-tight lg:text-[32px]">{rows && happenings.length ? "No places yet." : "Empty so far."}</p>
              <p className="m-0 max-w-[36ch] text-[15px] leading-relaxed text-fm-ink-2">
                {canAdd ? `Search for a place${book.discover?.length ? ", or tap + on one below" : ""}. Leaf plans nights from here first.` : "Join the crew to add places."}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-fm-line-dim lg:grid lg:grid-cols-3 lg:gap-4 lg:divide-y-0">
              {shared.map((s) => <SpotItem key={s.spotId} s={s} busy={busy} act={act} auth={auth} isOwner={isOwner} />)}
            </ul>
          )}
        </section>
        )}
        {/* Ideas for the book, at its bottom: the crew's saves, places like
            where it's been, events nearby, popular. */}
        {(book.discover?.length ?? 0) > 0 && (
          <DiscoverRow items={book.discover!} auth={auth} canAdd={canAdd} onAdded={refresh} />
        )}
        </div>

        {/* Find places: on desktop it sticks beside the book in its own panel. */}
        <aside id="find-places" className="min-w-0 scroll-mt-6 rounded-[28px] border border-fm-line-dim bg-fm-surface px-5 pb-2 pt-5 lg:sticky lg:top-6 lg:max-h-[calc(100vh-48px)] lg:overflow-y-auto lg:px-6 lg:pt-6">
          <div>
            <h2 className="m-0 font-fm-serif text-[28px] font-normal lg:text-[30px]">Find places</h2>
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void findPlaces(); }}>
              <input
                value={vibe}
                onChange={(e) => setVibe(e.target.value)}
                placeholder="What are you in the mood for?"
                className="min-w-0 flex-1 rounded-full border border-fm-line bg-fm-card px-4 py-2.5 text-[15px] text-fm-ink placeholder:text-fm-muted"
              />
              <Button small disabled={finding || vibe.trim().length < 3} type="submit">{finding ? "Looking…" : "Find"}</Button>
            </form>
            <p className="mb-1 mt-2 text-[13px] text-fm-muted">Try &ldquo;coffee shops in Boerum Hill&rdquo; or &ldquo;cheap Thai near Atlantic Ave&rdquo;.</p>
            {found && (found.length ? (
              <ul className="divide-y divide-fm-line-dim">{found.map((p) => suggestionRow(p))}</ul>
            ) : <p className="mt-2 text-[15px] text-fm-ink-2">{findNote || "Nothing matched. Try different words."}</p>)}
          </div>

          {!book.discover && (book.popular?.length ?? 0) > 0 && (
            <>
              <div className="mt-4 flex items-center justify-between border-t border-fm-line-dim pt-5">
                <h2 className="m-0 font-fm-serif text-[28px] font-normal lg:text-[30px]">Popular nearby</h2>
              </div>
              <ul className="divide-y divide-fm-line-dim">{book.popular!.map((p) => suggestionRow(p))}</ul>
            </>
          )}
        </aside>
      </div>
      {linkSheet && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={() => setLinkSheet(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Add a link"
            className="w-full max-w-md rounded-t-3xl border border-fm-line bg-fm-surface px-5 pb-6 pt-4 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-semibold">Add a link</div>
                <div className="text-[13px] text-fm-muted">A post (Instagram, TikTok) or an event page. Leaf reads it and adds the place or plan.</div>
              </div>
              <button type="button" aria-label="Close" className="-mr-1.5 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fm-card text-fm-ink hover:bg-fm-line" onClick={() => setLinkSheet(false)}><X size={20} strokeWidth={2.2} aria-hidden /></button>
            </div>
            <form
              className="mt-4 flex flex-col gap-3"
              onSubmit={(e) => { e.preventDefault(); if (isLink(linkText.trim())) void addLink(linkText.trim()); }}
            >
              <div className="relative">
                <Link2 size={18} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fm-muted" />
                <input
                  autoFocus
                  type="url"
                  inputMode="url"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                  placeholder="Paste the link here"
                  aria-label="Link"
                  className="h-14 w-full rounded-full border border-fm-line bg-fm-canvas pl-11 pr-24 text-[16px] text-fm-ink placeholder:text-fm-muted focus:border-fm-accent focus:outline-none"
                />
                {/* Paste from the clipboard in one tap (iOS asks first). */}
                <button
                  type="button"
                  onClick={async () => { try { const t = await navigator.clipboard?.readText(); if (t) setLinkText(t.trim()); } catch { /* paste by hand */ } }}
                  className="absolute right-2 top-1/2 flex h-10 -translate-y-1/2 items-center gap-1.5 rounded-full bg-fm-card px-3 text-sm font-semibold text-fm-ink hover:bg-fm-line"
                >
                  <ClipboardPaste size={15} aria-hidden /> Paste
                </button>
              </div>
              {linkText.trim() && !isLink(linkText.trim()) && <p className="m-0 px-1 text-xs text-fm-danger">That doesn&rsquo;t look like a link.</p>}
              <Button disabled={busy !== null || !isLink(linkText.trim())} type="submit">
                {busy === "link" ? "Adding…" : "Add to the book"}
              </Button>
            </form>
          </div>
        </div>
      )}
    </CrewShell>
  );
}

/**
 * A happening (a shared plan, an event, a movie) as a compact row, like the
 * Watching for cards: picture, what it is, where and when, and its links on
 * one line. Places keep the bigger SpotItem.
 */
function HappeningItem({ s, busy, act, auth, isOwner }: {
  s: BookSpot; busy: string | null; act: (key: string, fn: () => Promise<unknown>) => Promise<void>; auth: CrewAuth; isOwner: boolean;
}) {
  const inApp = useInApp();
  const title = s.plan?.title || s.eventTitle || s.name;
  const when = s.eventPassed
    ? `${s.eventKind === "movie" ? "Movie" : "Event"} passed`
    : s.eventStart ? windowLabel(s.eventStart, s.eventEnd || s.eventStart) : null;
  const where = s.needsPlace ? null : s.name !== title ? s.name : s.neighborhood || s.category;
  const on = s.upvotedByMe;
  const canRemove = s.addedByMe || isOwner;
  const link = "underline underline-offset-2 hover:text-fm-ink";
  // Fixing a date Leaf read off a shared post: one day, or a run.
  const [fixing, setFixing] = useState(false);
  const [start, setStart] = useState(s.eventStart || "");
  const [end, setEnd] = useState(s.eventEnd && s.eventEnd !== s.eventStart ? s.eventEnd : "");
  const dated = Boolean(s.eventStart) && !s.eventPassed;
  const postUrl = s.plan?.sourceUrl || null;
  const isVideoPost = Boolean(postUrl && /tiktok\.com|instagram\.com\/(reels?|tv)\/|facebook\.com\/.*(videos?|watch|reel)|fb\.watch/i.test(postUrl));
  return (
    <li className={`flex flex-col gap-2 rounded-2xl border border-fm-line bg-fm-surface p-2.5 pr-3${s.eventPassed ? " opacity-60" : ""}`}>
      <div className="flex items-center gap-3">
        {/* A shared post's picture opens the post itself (its video isn't copied into Leaf). */}
        <a href={postUrl || spotHref(s, inApp)} target={inApp && !postUrl ? undefined : "_blank"} rel="noreferrer" className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-fm-card">
          <PlacePhoto
            src={s.photo || s.plan?.imageUrl}
            locationId={s.locationId}
            fallback={<span aria-hidden className="absolute inset-0 flex items-center justify-center font-fm-serif text-[22px] text-fm-knob">{title.charAt(0)}</span>}
          />
          {isVideoPost && (
            <span aria-label="Watch on the post" className="absolute inset-0 flex items-center justify-center bg-black/25">
              <svg viewBox="0 0 24 24" className="h-5 w-5 fill-white drop-shadow" aria-hidden><path d="M8 5.5v13l11-6.5z" /></svg>
            </span>
          )}
        </a>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{title}</div>
          <div className="truncate text-[13px] text-fm-muted">
            {[where, when, !when && s.plan ? "Shared plan" : null].filter(Boolean).join(" · ")}
          </div>
          {dated && (s.eventDateCheck || s.eventDateFrom === "image") && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
              {/* Where the date came from: read off the post's flyer, or the caption and flyer disagreed. */}
              <span className={s.eventDateCheck ? "text-fm-danger" : "text-fm-accent"}>
                {s.eventDateCheck ? "The caption and the flyer disagree. Check the date" : "Date from the flyer"}
              </span>
              {!fixing && <button type="button" onClick={() => setFixing(true)} className="text-fm-muted underline underline-offset-2 hover:text-fm-ink">Fix</button>}
            </div>
          )}
          {!dated && s.planRepeats && <div className="mt-0.5 truncate text-xs text-fm-accent">{s.planRepeats}</div>}
          {(s.plan?.videoUrl || s.plan?.sourceUrl || canRemove) && (
            <div className="mt-0.5 flex gap-3 text-xs text-fm-muted">
              {s.plan?.videoUrl && <a href={s.plan.videoUrl} target="_blank" rel="noreferrer" className={link}>Video</a>}
              {s.plan?.sourceUrl && <a href={s.plan.sourceUrl} target="_blank" rel="noreferrer" className={link}>Post</a>}
              {canRemove && (
                <button type="button" className="hover:text-fm-danger" disabled={busy !== null}
                  onClick={() => act(`rm-${s.spotId}`, () => run("removeFromCrewBook", auth, { spotId: s.spotId }))}>
                  Remove
                </button>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          aria-pressed={on}
          aria-label={`Want to go to ${title}, ${s.upvotes} ${s.upvotes === 1 ? "vote" : "votes"}`}
          disabled={busy !== null}
          onClick={() => act(s.spotId, () => run("toggleCrewSpotUpvote", auth, { spotId: s.spotId }))}
          className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-[14px] border transition disabled:opacity-60 ${
            on ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink hover:border-fm-ink-2"
          }`}
        >
          <ChevronUp size={14} strokeWidth={2.4} aria-hidden />
          <span className={`text-xs leading-none ${on ? "font-bold" : "font-semibold"}`}>{s.upvotes}</span>
        </button>
      </div>
      {fixing && (
        <form
          className="flex flex-wrap items-end gap-2 pl-[60px]"
          onSubmit={(e) => {
            e.preventDefault();
            if (!start) return;
            void act(`date-${s.spotId}`, () => run("setCrewSpotDates", auth, { spotId: s.spotId, start, end: end || null })).then(() => setFixing(false));
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-fm-muted">
            Date
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-10 rounded-xl border border-fm-line bg-fm-canvas px-2 text-sm text-fm-ink" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-fm-muted">
            Through (optional)
            <input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} className="h-10 rounded-xl border border-fm-line bg-fm-canvas px-2 text-sm text-fm-ink" />
          </label>
          <Button small type="submit" disabled={busy !== null || !start}>Save</Button>
          <button type="button" onClick={() => setFixing(false)} className="h-10 text-sm text-fm-muted underline underline-offset-2">Cancel</button>
        </form>
      )}
      {s.needsPlace && <PlaceForPlan s={s} act={act} auth={auth} />}
      {/* A shared post Leaf matched to the wrong place ("Aldy's" → ALDI): fix it once, for every crew it's in. */}
      {!s.needsPlace && s.plan && s.locationId && s.importedEventId && <PlaceForPlan s={s} act={act} auth={auth} fix />}
    </li>
  );
}

function SpotItem({ s, busy, act, auth, isOwner }: {
  s: BookSpot; busy: string | null; act: (key: string, fn: () => Promise<unknown>) => Promise<void>; auth: CrewAuth;
  /** The organizer can take anything out of the book, not only their own adds. */
  isOwner: boolean;
}) {
  const inApp = useInApp();
  const tried = toDate(s.triedAt);
  // The crew's mark (half of it has been) with its date; or just you.
  const triedLabel = tried
    ? `${s.beenByMe === false ? "Crew tried" : "Tried"} ${tried.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
    : s.beenByMe ? "You've been" : null;
  // A dated event: its name and day while it's ahead; once passed, a tag and
  // a dimmed row (the server has already moved it to the bottom).
  const eventLabel = s.eventPassed
    ? `${s.eventKind === "movie" ? "Movie" : "Event"} passed${s.eventTitle ? ` · ${s.eventTitle}` : ""}`
    : s.eventStart
      ? `${s.eventTitle || (s.eventKind === "movie" ? "Movie" : "Event")} · ${windowLabel(s.eventStart, s.eventEnd || s.eventStart)}`
      : null;
  const on = s.upvotedByMe;
  return (
    <li className={`flex items-center gap-3.5 py-3.5 lg:flex-col${s.eventPassed ? " opacity-60" : ""} lg:items-stretch lg:gap-3.5 lg:rounded-3xl lg:border lg:border-fm-line-dim lg:bg-fm-surface lg:p-3 lg:pb-4`}>
      <a href={spotHref(s, inApp)} target={inApp ? undefined : "_blank"} rel="noreferrer" className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-fm-line bg-fm-card lg:h-[180px] lg:w-full lg:border-0">
        <PlacePhoto
          src={s.photo || s.plan?.imageUrl}
          locationId={s.locationId}
          fallback={
            <span aria-hidden className="absolute inset-0 flex items-center justify-center font-fm-serif text-[28px] text-fm-knob lg:inset-auto lg:bottom-3 lg:left-3 lg:text-[64px] lg:leading-[0.8] lg:text-fm-line">
              {s.name.charAt(0)}
            </span>
          }
        />
        {triedLabel && (
          <span className="absolute bottom-3 right-3 hidden h-[26px] items-center gap-1 rounded-full bg-fm-canvas px-2.5 text-xs text-fm-ink-2 lg:flex">
            <Check size={12} strokeWidth={2.6} aria-hidden /> {triedLabel}
          </span>
        )}
      </a>
      <div className="flex min-w-0 flex-1 items-center gap-3 lg:px-1">
        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <a href={spotHref(s, inApp)} target={inApp ? undefined : "_blank"} rel="noreferrer" className="truncate text-base font-semibold hover:underline lg:text-[17px]">{s.name}</a>
          <div className="truncate text-[13px] text-fm-muted">
            {[s.neighborhood, s.category].filter(Boolean).join(" · ")}
            <span className="lg:hidden">{s.addedBy && ` · added by ${s.addedByMe ? "you" : s.addedBy}`}</span>
          </div>
          {s.addedBy && <div className="hidden truncate text-xs text-fm-muted lg:block">Added by {s.addedByMe ? "you" : s.addedBy}</div>}
          {s.plan && (s.plan.title || s.plan.description) && (
            <div className="mt-1 flex flex-col gap-1 rounded-xl border border-fm-line-dim bg-fm-canvas px-3 py-2">
              {s.plan.title && <span className="line-clamp-2 text-[13px] font-semibold text-fm-ink">{s.plan.title}</span>}
              {s.plan.description && <span className="line-clamp-3 text-xs leading-snug text-fm-muted">{s.plan.description}</span>}
              {(s.plan.videoUrl || s.plan.sourceUrl) && (
                <span className="flex gap-3 text-xs font-semibold">
                  {s.plan.videoUrl && <a href={s.plan.videoUrl} target="_blank" rel="noreferrer" className="text-fm-ink underline underline-offset-2">Watch the video</a>}
                  {s.plan.sourceUrl && <a href={s.plan.sourceUrl} target="_blank" rel="noreferrer" className="text-fm-ink-2 underline underline-offset-2">See the post</a>}
                </span>
              )}
            </div>
          )}
          {s.needsPlace && <PlaceForPlan s={s} act={act} auth={auth} />}
          {!s.needsPlace && s.plan && s.locationId && s.importedEventId && <PlaceForPlan s={s} act={act} auth={auth} fix />}
          {eventLabel && (
            <span className={`mt-0.5 flex h-[22px] w-fit max-w-full items-center gap-1 rounded-full border px-2 text-[11px] ${s.eventPassed ? "border-fm-line-dim text-fm-muted" : "border-fm-line text-fm-ink-2"}`}>
              <CalendarDays size={12} aria-hidden className="shrink-0" /> <span className="truncate">{eventLabel}</span>
            </span>
          )}
          {triedLabel && (
            <span className="mt-0.5 flex h-[22px] w-fit items-center gap-1 rounded-full border border-fm-line px-2 text-[11px] text-fm-ink-2 lg:hidden">
              <Check size={12} strokeWidth={2.6} aria-hidden /> {triedLabel}
            </span>
          )}
          {/* Only a rule already set shows (and can be edited). No "Go when it's nice" pill on
              every place: weather is set when starting a crew. */}
          {s.triggerLabel && (
            <WeatherRule s={s} act={act} auth={auth} canEdit={Boolean(s.addedByMe || isOwner)} />
          )}
          {(s.addedByMe || isOwner) && (
            <button
              className="w-fit text-xs text-fm-muted hover:text-fm-danger"
              disabled={busy !== null}
              onClick={() => act(`rm-${s.spotId}`, () => run("removeFromCrewBook", auth, { spotId: s.spotId }))}
            >
              Remove
            </button>
          )}
        </div>
        <button
          type="button"
          aria-pressed={on}
          aria-label={`Want to go to ${s.name}, ${s.upvotes} ${s.upvotes === 1 ? "vote" : "votes"}`}
          disabled={busy !== null}
          onClick={() => act(s.spotId, () => run("toggleCrewSpotUpvote", auth, { spotId: s.spotId }))}
          className={`flex h-14 w-[52px] shrink-0 flex-col items-center justify-center gap-px rounded-[18px] border transition disabled:opacity-60 ${
            on ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink hover:border-fm-ink-2"
          }`}
        >
          <ChevronUp size={16} strokeWidth={2.4} aria-hidden />
          <span className={`text-sm ${on ? "font-bold" : "font-semibold"}`}>{s.upvotes}</span>
        </button>
      </div>
    </li>
  );
}

const fmtYmd = (ymd: string, weekday = false) =>
  new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { ...(weekday ? { weekday: "short" as const } : {}), month: "short", day: "numeric" });

/** "Sat, Oct 18" · "Until Nov 5" · "Oct 10 – Nov 5" */
function windowLabel(start: string, end: string) {
  if (start === end) return fmtYmd(start, true);
  const today = new Date().toLocaleDateString("en-CA");
  return start <= today ? `Until ${fmtYmd(end)}` : `${fmtYmd(start)} – ${fmtYmd(end)}`;
}

type PickedVenue = { placeId?: string | null; name: string; address?: string | null; lat?: number | null; lng?: number | null };

/** Reads like a team, a show or a tour, not a place: the search's Watch for row goes first. */
function looksLikeEvent(q: string) {
  return /\b(vs\.?|versus|game|games|tour|tickets?|concert|comedy|comedian|show|live|festival|plays?|playing|season)\b/i.test(q);
}

type Found = { title: string; date: string; time: string | null; venueName: string; image: string | null; watchParty?: boolean };

/** "Sat, Nov 15" for a 'YYYY-MM-DD'. */
function shortDate(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** "19:30" → "7:30". */
function clock12(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")}`;
}

/**
 * Add an event: what it is, then "Do you know the date?"
 *   - One date / Date range: where and when (one night, or a run like a movie
 *     in theaters). Leaf only polls dates inside them; for a movie, at real
 *     showtimes when it has them.
 *   - No, Leaf finds it: a watch (BETA), with a preview of what Leaf finds.
 */
function EventForm({ auth, onAdd, onWatch, onCancel, busy, find = false }: { auth: CrewAuth; onAdd: (p: Record<string, unknown>) => void; onWatch: (query: string) => void; onCancel: () => void; busy: boolean; find?: boolean }) {
  const today = new Date().toLocaleDateString("en-CA");
  const [kind, setKind] = useState<"event" | "movie">("event");
  const [title, setTitle] = useState("");
  const [placeQuery, setPlaceQuery] = useState("");
  const [place, setPlace] = useState<PickedVenue | null>(null);
  const [when, setWhen] = useState<"one" | "range" | "find">(find ? "find" : "one");
  const run2 = when === "range";
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  // "No, Leaf finds it": what Leaf would find, looked up as they type.
  const [lookup, setLookup] = useState<{ q: string; matches: Found[] } | null>(null);
  const q = title.trim();
  const found = when === "find" && lookup?.q === q ? lookup.matches : null;
  useEffect(() => {
    if (when !== "find" || q.length < 3) return;
    let live = true;
    const t = setTimeout(() => {
      run<{ matches: Found[] }>("previewCrewEvent", auth, { query: q })
        .then((r) => { if (live) setLookup({ q, matches: r.matches }); })
        .catch(() => { if (live) setLookup({ q, matches: [] }); });
    }, 700);
    return () => { live = false; clearTimeout(t); };
  }, [q, when, auth]);
  const field = "h-11 w-full rounded-xl border border-fm-line bg-fm-canvas px-3 text-[16px] text-fm-ink placeholder:text-fm-muted focus:border-fm-accent focus:outline-none";
  const chip = (on: boolean) => `flex h-10 items-center rounded-full border px-4 text-sm font-semibold ${on ? "border-fm-accent bg-fm-accent text-fm-canvas" : "border-fm-line text-fm-ink hover:bg-fm-card"}`;
  const ready = title.trim() && place && start && (!run2 || (end && end >= start));
  return (
    <div className="mt-3 flex flex-col gap-3 rounded-[24px] border border-fm-line-dim bg-fm-surface p-4 lg:p-5">
      {when !== "find" && (
        <div className="flex gap-2">
          <button type="button" className={chip(kind === "event")} aria-pressed={kind === "event"} onClick={() => setKind("event")}>Event</button>
          <button type="button" className={chip(kind === "movie")} aria-pressed={kind === "movie"} onClick={() => { setKind("movie"); setWhen("range"); }}>Movie</button>
        </div>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-fm-ink-2">{kind === "movie" && when !== "find" ? "Which movie?" : "What is it?"}</span>
        <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "movie" && when !== "find" ? "The movie's title" : "A show, exhibit, game: Nets vs. Rockets"} maxLength={when === "find" ? 80 : 120} />
      </label>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-fm-ink-2">Do you know the date?</span>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(when === "one")} aria-pressed={when === "one"} onClick={() => setWhen("one")}>One date</button>
          <button type="button" className={chip(when === "range")} aria-pressed={when === "range"} onClick={() => setWhen("range")}>{kind === "movie" ? "In theaters" : "Date range"}</button>
          <button type="button" className={chip(when === "find")} aria-pressed={when === "find"} onClick={() => { setWhen("find"); setKind("event"); }}>No, Leaf finds it</button>
        </div>
      </div>
      {when === "find" ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-fm-line bg-fm-canvas p-3.5">
          <span className="font-fm-mono text-[10px] uppercase tracking-[0.1em] text-fm-accent">{found?.length ? "Leaf found" : "Leaf looks every week"} · BETA</span>
          {found?.map((f) => (
            <div key={`${f.date}-${f.venueName}`} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{f.title}{f.watchParty ? " · watch together" : ` · ${f.venueName}`}</span>
              <span className="shrink-0 text-fm-muted">{shortDate(f.date)}{f.time ? ` · ${clock12(f.time)}` : ""}</span>
            </div>
          ))}
          {found && !found.length && title.trim().length >= 3 && <span className="text-sm text-fm-muted">No dates near you yet.</span>}
          <span className="text-xs leading-relaxed text-fm-muted">Leaf keeps looking every week. When a date fits, the organizer gets &ldquo;It&rsquo;s a go?&rdquo; and one tap sends the invites.</span>
        </div>
      ) : (
      <>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-fm-ink-2">{kind === "movie" ? "Which theater?" : "Where?"}</span>
        {place ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-fm-line px-3 py-2.5 text-sm">
            <span className="truncate">{place.name}</span>
            <button type="button" className="text-xs text-fm-muted underline" onClick={() => setPlace(null)}>Change</button>
          </div>
        ) : (
          <VenueSearch value={placeQuery} onChange={setPlaceQuery} onSelect={(v) => setPlace(v as PickedVenue)} placeholder="Search for the place" className="h-11 w-full rounded-xl border px-3 text-[16px] outline-none" />
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" className={`${field} max-w-[180px]`} min={today} value={start} onChange={(e) => setStart(e.target.value)} aria-label={run2 ? "From" : "Date"} />
          {run2 && (
            <>
              <span className="text-sm text-fm-muted">to</span>
              <input type="date" className={`${field} max-w-[180px]`} min={start || today} value={end} onChange={(e) => setEnd(e.target.value)} aria-label="Until" />
            </>
          )}
        </div>
        <p className="m-0 text-xs text-fm-muted">Leaf only suggests nights {run2 ? "between these dates" : "on this date"}{kind === "movie" ? ", at real showtimes when it has them" : ""}.</p>
      </div>
      </>
      )}
      <div className="flex gap-2">
        {when === "find" ? (
          <Button small disabled={title.trim().length < 2 || busy} onClick={() => onWatch(title.trim())}>{busy ? "Adding…" : "Watch for it"}</Button>
        ) : (
          <Button small disabled={!ready || busy} onClick={() => onAdd({ title: title.trim(), kind, start, end: run2 ? end : start, placeId: place?.placeId || null, venue: place })}>
            {busy ? "Adding…" : "Add to the book"}
          </Button>
        )}
        <Button small kind="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

/**
 * A shared plan with no place yet (an Instagram post that named none): ask
 * where it is, so Leaf can plan a night for it.
 */
const WEEK = ["S", "M", "T", "W", "T", "F", "S"];
const WEEK_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * "Go when it's nice" (BETA): a weather rule on this place. Leaf watches the
 * forecast here, gives the crew a heads-up when a day clears it, and asks
 * who's in 3 days before. Shown as a chip; whoever added the place (or the
 * organizer) sets or clears it.
 */
function WeatherRule({ s, act, auth, canEdit }: { s: BookSpot; act: (key: string, fn: () => Promise<unknown>) => Promise<void>; auth: CrewAuth; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const wx = s.trigger?.kind === "weather" ? s.trigger : null;
  const [minF, setMinF] = useState(wx?.minF ?? 80);
  const [noRain, setNoRain] = useState(wx?.noRain ?? true);
  const [days, setDays] = useState<number[]>(wx?.days ?? [6, 0]);
  const [time, setTime] = useState(wx?.time ?? "14:00");
  // A watched event: Leaf searches for it weekly; nothing to edit here (Remove drops it).
  if (s.trigger?.kind === "event") {
    return (
      <span className="mt-0.5 flex h-[24px] w-fit max-w-full items-center gap-1 rounded-full border border-fm-accent px-2 text-[11px] text-fm-accent">
        <Search size={12} aria-hidden className="shrink-0" /> <span className="truncate">{s.triggerLabel}</span>
      </span>
    );
  }
  const save = (trigger: Record<string, unknown> | null) =>
    act(`wx-${s.spotId}`, async () => { await run("setCrewSpotTrigger", auth, { spotId: s.spotId, trigger }); setOpen(false); });

  if (!open) {
    return s.triggerLabel ? (
      <button type="button" disabled={!canEdit} onClick={() => setOpen(true)}
        className="mt-0.5 flex h-[24px] w-fit max-w-full items-center gap-1 rounded-full border border-fm-accent px-2 text-[11px] text-fm-accent disabled:cursor-default">
        <Sun size={12} aria-hidden className="shrink-0" /> <span className="truncate">Goes when it&rsquo;s nice · {s.triggerLabel}</span>
      </button>
    ) : (
      <button type="button" onClick={() => setOpen(true)} className="mt-0.5 flex h-8 w-fit items-center gap-1.5 rounded-full border border-fm-line px-3 text-xs font-semibold text-fm-ink-2 hover:bg-fm-card">
        <Sun size={13} aria-hidden /> Go when it&rsquo;s nice <span className="font-fm-mono text-[9px] text-fm-accent">BETA</span>
      </button>
    );
  }
  return (
    <div className="mt-1 flex flex-col gap-2.5 rounded-xl border border-fm-line bg-fm-canvas p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-fm-ink-2">At least</span>
        <span className="flex items-center gap-2">
          <button type="button" aria-label="Cooler" onClick={() => setMinF(Math.max(50, minF - 5))} className="h-8 w-8 rounded-full border border-fm-line">&minus;</button>
          <span className="w-10 text-center font-fm-serif text-[19px]">{minF}&deg;</span>
          <button type="button" aria-label="Warmer" onClick={() => setMinF(Math.min(100, minF + 5))} className="h-8 w-8 rounded-full border border-fm-line">+</button>
        </span>
      </div>
      <label className="flex items-center justify-between font-semibold text-fm-ink-2">No rain
        <input type="checkbox" checked={noRain} onChange={(e) => setNoRain(e.target.checked)} className="h-5 w-5 accent-[var(--color-fm-accent)]" />
      </label>
      <div className="flex gap-1">
        {WEEK.map((d, i) => {
          const on = days.includes(i);
          return (
            <button key={i} type="button" aria-label={WEEK_NAMES[i]} aria-pressed={on} onClick={() => setDays(on ? days.filter((x) => x !== i) : [...days, i])}
              className={`h-9 flex-1 rounded-lg border text-xs font-semibold ${on ? "border-fm-accent bg-fm-accent text-fm-canvas" : "border-fm-line text-fm-ink-2"}`}>{d}</button>
          );
        })}
      </div>
      <div className="flex gap-2">
        {[{ t: "14:00", l: "Afternoon" }, { t: "18:00", l: "Evening" }].map((o) => (
          <button key={o.t} type="button" aria-pressed={time === o.t} onClick={() => setTime(o.t)}
            className={`h-8 flex-1 rounded-full border text-xs font-semibold ${time === o.t ? "border-fm-ink bg-fm-ink text-fm-canvas" : "border-fm-line text-fm-ink-2"}`}>{o.l}</button>
        ))}
      </div>
      <p className="m-0 text-xs text-fm-muted">Leaf watches the 10-day forecast here. When a day looks good, the crew gets a heads-up, then a &ldquo;who&rsquo;s in?&rdquo; 3 days before.</p>
      <div className="flex flex-wrap gap-2">
        <Button small disabled={days.length === 0} onClick={() => void save({ kind: "weather", minF, noRain, days, time })}>{s.triggerLabel ? "Save" : "Turn on"}</Button>
        {s.triggerLabel && <Button small kind="ghost" onClick={() => void save(null)}>Turn off</Button>}
        <Button small kind="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  );
}

function PlaceForPlan({ s, act, auth, fix = false }: { s: BookSpot; act: (key: string, fn: () => Promise<unknown>) => Promise<void>; auth: CrewAuth; fix?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  if (!open && fix) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="w-fit pl-[60px] text-xs text-fm-muted underline underline-offset-2 hover:text-fm-ink">
        Wrong place?
      </button>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1 flex h-9 w-fit items-center gap-1.5 rounded-full border border-fm-line px-3 text-xs font-semibold text-fm-ink hover:bg-fm-card">
        <Search size={13} aria-hidden /> Where is this? Add the place
      </button>
    );
  }
  return (
    <div className="mt-1 flex flex-col gap-1.5">
      <VenueSearch
        value={q}
        onChange={setQ}
        onSelect={(v) => act(`place:${s.spotId}`, async () => { await run("setCrewSpotPlace", auth, { spotId: s.spotId, placeId: v.placeId, venue: v }); setOpen(false); })}
        placeholder={fix ? `Where is it, if not ${s.name}?` : "Search for the place"}
        className="h-10 w-full rounded-xl border px-3 text-[15px] outline-none"
      />
      <span className="text-[11px] text-fm-muted">
        {fix ? "The post moves to that place in every crew's book it's in." : "Leaf plans a night for it once it has a place."}
        {fix && <button type="button" onClick={() => setOpen(false)} className="ml-2 underline underline-offset-2">Cancel</button>}
      </span>
    </div>
  );
}

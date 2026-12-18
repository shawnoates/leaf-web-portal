"use client";

/**
 * Works out how the viewer is identified on a /crew/[token] page.
 *
 * SMS members arrive with an HMAC token. Signed-in members arrive from /me
 * with the crew id in the same URL slot. We try the token first (it needs no
 * session); if the server says the link is unknown and there's a session, we
 * retry as {crewId}. Callers get `auth` to pass to every cloud call.
 *
 * The last page this device saw for the link is kept locally and shown at
 * once on the next visit, then replaced by the fresh one (a crew opened from
 * the app's Home no longer sits on "Loading your crew…" every time).
 *
 * A link with ?night=<cycleId> (the "How was it?" push) also asks for just
 * that night's card when the saved copy doesn't have it, and shows it as soon
 * as it comes back: the whole page can take a few seconds to build, and the
 * card is why they opened it.
 */

import { useCallback, useEffect, useState } from "react";
import Parse from "@/lib/parse-client";
import { fetchCrew, fetchCrewLastNight, type CrewAuth, type CrewPage } from "@/lib/crew";

export type CrewLoad =
  | { status: "loading" }
  | { status: "ready"; auth: CrewAuth; data: CrewPage; reload: () => Promise<void> }
  | { status: "expired" }
  | { status: "error"; message: string };

const NOT_FOUND = 101;
const CACHE_PREFIX = "crewPage:";
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type Cached = { auth: CrewAuth; data: CrewPage; at: number };

/**
 * The request the page's HTML started before this code had loaded (see
 * preloadScript in crew/[token]/page.tsx): the server's raw answer, or null if
 * it couldn't be reached. Used once, for the member-link token it was made for.
 */
type Preload = { slug: string; p: Promise<{ result?: unknown; code?: number; error?: string } | null> };
function takePreload(slug: string): Preload["p"] | null {
  const w = window as unknown as { __crewPreload?: Preload };
  const pre = w.__crewPreload;
  if (!pre || pre.slug !== slug) return null;
  delete w.__crewPreload;
  return pre.p;
}
/** A raw REST answer as Parse.Cloud.run would hand it back (dates as Dates). */
function decoded(result: unknown): CrewPage {
  const decode = (Parse as unknown as { _decode?: (key: unknown, value: unknown) => unknown })._decode;
  return (decode ? decode(null, result) : result) as CrewPage;
}

function readCache(slug: string): Cached | null {
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + slug);
    if (!raw) return null;
    const c = JSON.parse(raw) as Cached;
    if (!c?.auth || !c?.data || Date.now() - c.at > CACHE_MAX_AGE_MS) return null;
    return c;
  } catch {
    return null;
  }
}
function writeCache(slug: string, auth: CrewAuth, data: CrewPage) {
  try {
    window.localStorage.setItem(CACHE_PREFIX + slug, JSON.stringify({ auth, data, at: Date.now() }));
  } catch {
    // Storage full or blocked: the page just loads the slow way next time.
  }
}
function clearCache(slug: string) {
  try { window.localStorage.removeItem(CACHE_PREFIX + slug); } catch { /* ignore */ }
}

export function useCrewAuth(slug: string): CrewLoad {
  const [auth, setAuth] = useState<CrewAuth | null>(null);
  const [data, setData] = useState<CrewPage | null>(null);
  const [failure, setFailure] = useState<"expired" | string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cached = readCache(slug);
    (async () => {
      // Paint the last copy first; the fetch below replaces it.
      let fullLanded = false;
      if (cached) {
        setAuth(cached.auth);
        setData(cached.data);
        const night = new URLSearchParams(window.location.search).get("night");
        if (night && cached.data.lastNight?.cycleId !== night) {
          fetchCrewLastNight(cached.auth, night)
            .then((lastNight) => {
              if (cancelled || fullLanded || !lastNight) return;
              setData((prev) => (prev ? { ...prev, lastNight } : prev));
            })
            // An older server, or a hiccup: the full page brings the card.
            .catch(() => {});
        }
      }
      // The link that worked last time goes first.
      const attempts: CrewAuth[] = cached ? [cached.auth] : [{ token: slug }];
      if (!cached && Parse.User.current()) attempts.push({ crewId: slug });
      if (cached && !("token" in cached.auth && cached.auth.token === slug)) attempts.push({ token: slug });
      if (cached && "token" in cached.auth && Parse.User.current()) attempts.push({ crewId: slug });
      let lastCode: number | undefined;
      let lastMessage = "";
      // The first try may already be on its way (asked for from the HTML). An
      // answer is used as it is; "no such link" moves on to the next way in;
      // anything else (offline, an odd reply) is asked again the usual way.
      const first = attempts[0];
      const early = first && "token" in first && first.token === slug ? takePreload(slug) : null;
      let pre = early ? await early : null;
      if (pre && pre.result === undefined && pre.code !== NOT_FOUND) pre = null;
      for (const candidate of attempts) {
        try {
          let page: CrewPage;
          if (pre && candidate === first) {
            const got = pre;
            pre = null;
            if (got.result === undefined) throw Object.assign(new Error(got.error || "This link has expired."), { code: got.code });
            page = decoded(got.result);
          } else {
            page = await fetchCrew(candidate);
          }
          if (cancelled) return;
          fullLanded = true;
          // Same link as the cached one: keep the object, so pages keyed on
          // `auth` (the book) don't fetch everything a second time.
          setAuth((prev) => (prev && JSON.stringify(prev) === JSON.stringify(candidate) ? prev : candidate));
          setData(page);
          writeCache(slug, candidate, page);
          return;
        } catch (err) {
          lastCode = (err as { code?: number })?.code;
          lastMessage = (err as Error)?.message || "Something went wrong.";
        }
      }
      if (cancelled) return;
      // A dead link shows as dead even if an old copy was on screen. A
      // network hiccup keeps the old copy up instead of an error page.
      if (lastCode === NOT_FOUND) { clearCache(slug); setFailure("expired"); return; }
      if (!cached) setFailure(lastMessage);
    })();
    return () => { cancelled = true; };
  }, [slug]);

  const reload = useCallback(async () => {
    if (!auth) return;
    const page = await fetchCrew(auth);
    setData(page);
    writeCache(slug, auth, page);
  }, [auth, slug]);

  if (failure === "expired") return { status: "expired" };
  if (failure) return { status: "error", message: failure };
  if (auth && data) return { status: "ready", auth, data, reload };
  return { status: "loading" };
}

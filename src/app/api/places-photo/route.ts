import { NextRequest, NextResponse } from "next/server";

// The website's Maps key only works in a browser (Google refuses it here), so
// Leaf's server looks the photo up with its own key (placePhotoForQuery) and
// returns Google's image link, with no key in it.
const PARSE_URL = process.env.NEXT_PUBLIC_PARSE_SERVER_URL || "";
const APP_ID = process.env.NEXT_PUBLIC_PARSE_APP_ID || "";
const JS_KEY = process.env.NEXT_PUBLIC_PARSE_JS_KEY || "";

// In-memory cache to avoid repeated lookups for the same venue
const photoCache = new Map<string, { url: string | null; ts: number }>();
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("query");
  if (!query || !PARSE_URL || !APP_ID) {
    return NextResponse.json({ url: null });
  }

  const cacheKey = query.toLowerCase().trim();
  const cached = photoCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    return NextResponse.json({ url: cached.url });
  }

  try {
    const res = await fetch(`${PARSE_URL.replace(/\/$/, "")}/functions/placePhotoForQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Parse-Application-Id": APP_ID, ...(JS_KEY ? { "X-Parse-Javascript-Key": JS_KEY } : {}) },
      body: JSON.stringify({ query }),
    });
    const data = res.ok ? ((await res.json()) as { result?: { url?: string | null } }) : null;
    const url = data?.result?.url || null;
    // A failed call is not cached, so the next one tries again.
    if (res.ok) photoCache.set(cacheKey, { url, ts: Date.now() });
    return NextResponse.json({ url });
  } catch (err) {
    console.error("[/api/places-photo] error:", err);
    return NextResponse.json({ url: null });
  }
}

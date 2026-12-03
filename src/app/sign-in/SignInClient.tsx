"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Parse from "@/lib/parse-client";
import LeafSignIn from "@/components/LeafSignIn";

/** Only paths on this site ("/me", "/crew/abc"), never "//evil.com" or a full URL. */
function safeNext(raw: string | null): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return null;
  return raw;
}

type Home = {
  person?: { ownsCalendars?: boolean };
  plans?: { id: string }[];
  crews?: { crewId: string; status: string; nextPlanId: string | null; party?: unknown | null }[];
};

/**
 * Where someone lands without a `next`:
 * - runs a calendar and has no crews or plans of their own → /dashboard;
 * - in exactly one crew or party, nothing else going on → that crew's page
 *   (it's their home);
 * - otherwise → /me, Home: every plan and crew in one place.
 */
async function landingFor(): Promise<string> {
  try {
    const d = (await Parse.Cloud.run("getMeDashboard", {})) as Home;
    const crews = (d.crews || []).filter((c) => c.status !== "off" && c.status !== "invited");
    const crewPlans = new Set(crews.map((c) => c.nextPlanId).filter(Boolean));
    const otherPlans = (d.plans || []).filter((p) => !crewPlans.has(p.id));
    // An owner with nothing of their own goes to their calendars; one who also
    // has crews or plans goes Home (it links to the dashboard).
    if (d.person?.ownsCalendars) return crews.length || otherPlans.length ? "/me" : "/dashboard";
    if (crews.length === 1 && otherPlans.length === 0) return `/${crews[0].party ? "birthday" : "crew"}/${crews[0].crewId}`;
  } catch { /* Home works for everyone */ }
  return "/me";
}

export default function SignInClient() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [checking, setChecking] = useState(true);
  const [going, setGoing] = useState(false);
  const went = useRef(false);

  const go = useCallback(async () => {
    if (went.current) return;
    went.current = true;
    setGoing(true);
    router.replace(next || (await landingFor()));
  }, [next, router]);

  // Already signed in: straight through.
  useEffect(() => {
    // The session lives in the browser only, so this check waits for mount.
    const signedIn = Boolean(Parse.User.current());
    queueMicrotask(() => (signedIn ? void go() : setChecking(false)));
  }, [go]);

  return (
    <main className="fm flex min-h-dvh flex-col bg-fm-canvas font-fm-sans text-fm-ink">
      <nav className="mx-auto flex h-16 w-full max-w-[1100px] items-center px-5">
        <Link href="/" aria-label="Leaf home" className="flex items-center no-underline">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/leaf-logo-white.svg" alt="Leaf" className="h-7 w-auto" />
        </Link>
      </nav>
      <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center px-5 pb-16">
        {checking || going ? (
          <p className="text-center text-sm text-fm-muted">{going ? "Signing you in…" : "Loading…"}</p>
        ) : (
          <>
            <h1 className="m-0 font-fm-serif text-[44px] font-normal leading-none">Sign in</h1>
            <p className="mb-7 mt-3 text-[15px] leading-relaxed text-fm-ink-2">Your plans, crews and birthday parties, all in one place.</p>
            <LeafSignIn tone="dark" firstMethod="phone" askName ignoreExistingSession={false} onSignedIn={() => go()} />
            <p className="mt-8 text-center text-[13px] text-fm-muted">
              Run a business? <Link href="/partners/login" className="font-semibold text-fm-ink-2 underline underline-offset-4">Partner sign-in</Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}

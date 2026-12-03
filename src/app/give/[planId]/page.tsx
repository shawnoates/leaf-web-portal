import type { Metadata } from "next";
import { hideAppBannerInApp } from "@/lib/in-app";
import GiveHostClient from "./GiveHostClient";

// The host's side of a plan's donation item (server: cloud/plan-donation.js):
// add it, change its words, and see who gave — confirm / not received.
//
// Reached from the plan itself (a signed-in host) and from host texts
// ("Dana says they sent $15… Confirm: <link>"), which carry the plan-scoped
// HMAC as `?t=` so a host without the app can confirm without signing in.
// Everything loads client-side: a signed-in host's session lives in the
// browser, and the token works the same either way.

type PageProps = {
  params: Promise<{ planId: string }>;
  // `u`/`vt`: the signed viewer pair the app adds (getPlanDonationHostLink),
  // traded for a web session — so setup works in the app's web view.
  searchParams: Promise<{ t?: string; u?: string; vt?: string }>;
};

const metadata: Metadata = {
  title: "Donations · Leaf",
  description: "Who has chipped in on this plan.",
  // Private to one host, token or not.
  robots: { index: false, follow: false },
};

export async function generateMetadata({ searchParams }: { searchParams: Promise<object> }): Promise<Metadata> {
  return hideAppBannerInApp(metadata, searchParams);
}

export default async function GiveHostPage({ params, searchParams }: PageProps) {
  const { planId } = await params;
  const { t, u, vt } = await searchParams;
  return <GiveHostClient planId={planId} token={t || null} viewer={u && vt ? { userId: u, token: vt } : null} />;
}

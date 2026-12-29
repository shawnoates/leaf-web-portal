import type { Metadata } from "next";
import RecapClient from "./RecapClient";

type PageProps = { params: Promise<{ token: string }> };

export const metadata: Metadata = {
  title: "Send your party recap · Leaf",
  description: "Send Leaf a 30–60 second video of the party. If we use it, we'll send you $25.",
  // Each link is one person's.
  robots: { index: false, follow: false },
};

/**
 * /v/<token> — a party recap video ask (the server's askPartyVideos): three
 * days after a birthday party 4+ went to, the planner and each guest who went
 * get a text with their own link here. No sign-in: the token is theirs.
 */
export default async function RecapPage({ params }: PageProps) {
  const token = String((await params).token || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  return <RecapClient token={token} />;
}

import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site";
import JoinCrewClient from "../../../crew/join/[code]/JoinCrewClient";
import InviteSeen from "./InviteSeen";
import { cleanInviteCode, fetchCrewInvite, firstName } from "../../../crew/join/[code]/fetch-invite";

type PageProps = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const code = cleanInviteCode((await params).code);
  const invite = await fetchCrewInvite(code);
  const title = invite ? `${invite.name} · Leaf` : "A birthday · Leaf";
  const description = invite
    ? `${firstName(invite.ownerName)}'s birthday is coming up and Leaf is planning it. Tap to say which nights and places work.`
    : "A birthday, planned by Leaf.";
  return {
    title,
    description,
    // An invite link is for the people it was sent to.
    robots: { index: false, follow: false },
    openGraph: { title, description, type: "website", url: `${SITE_URL}/birthday/join/${code}`, siteName: "Leaf", images: [{ url: "/birthday-cake-og.jpg", width: 1200, height: 1200, alt: "A birthday cake" }] },
    twitter: { card: "summary_large_image", title, description, images: ["/birthday-cake-og.jpg"] },
  };
}

/**
 * /birthday/join/<code>: a birthday party's invite. The same invite code and
 * join flow as /crew/join, shown as the party; after the party becomes a
 * crew, the page moves people to /crew/join.
 */
export default async function BirthdayJoinPage({ params }: PageProps) {
  const code = cleanInviteCode((await params).code);
  return <><InviteSeen code={code} /><JoinCrewClient code={code} /></>;
}

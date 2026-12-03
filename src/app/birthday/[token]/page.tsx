import type { Metadata } from "next";
import { hideAppBannerInApp } from "@/lib/in-app";
import CrewClient from "../../crew/[token]/CrewClient";

const metadata: Metadata = {
  title: "Birthday · Leaf",
  // The URL is a bearer credential for one member; never indexed.
  robots: { index: false, follow: false, nocache: true },
  openGraph: { title: "A birthday, planned by Leaf", siteName: "Leaf", images: [{ url: "/birthday-cake-og.jpg", width: 1200, height: 1200, alt: "A birthday cake" }] },
  twitter: { card: "summary_large_image", images: ["/birthday-cake-og.jpg"] },
};

export async function generateMetadata({ searchParams }: { searchParams: Promise<object> }): Promise<Metadata> {
  return hideAppBannerInApp(metadata, searchParams);
}

/**
 * /birthday/[token]: a birthday party's page. The same crew page and token as
 * /crew/[token], shown in party mode (CrewClient switches on crew.party).
 * Once the party becomes a crew, CrewClient moves the person to /crew/[token].
 */
export default async function BirthdayPartyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CrewClient token={token} />;
}

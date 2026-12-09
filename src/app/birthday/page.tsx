import type { Metadata } from "next";
import BirthdayClient from "./BirthdayClient";
import MetaPixel from "./MetaPixel";

const TITLE = "Your birthday, planned · Leaf";
const DESCRIPTION =
  "Pick a few spots you love and a few nights that work. Leaf gets your friends to vote, books the table, and keeps everyone posted. Free, works over text.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  // The image is ./opengraph-image.tsx.
  openGraph: { title: "Your birthday, planned.", description: DESCRIPTION, url: "/birthday", siteName: "Leaf", type: "website" },
  twitter: { card: "summary_large_image", title: "Your birthday, planned.", description: DESCRIPTION },
};

/**
 * /birthday: where the birthday ads land. `utm_content` (the ad someone
 * clicked) picks the headline, so the page says what the ad said.
 * `plan=weekend` starts it on "A whole weekend" (for the weekend ads).
 */
export default async function BirthdayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { utm_content: raw, plan } = await searchParams;
  const variant = typeof raw === "string" ? raw : "default";
  const weekend = plan === "weekend";
  return (
    <>
      <MetaPixel />
      <BirthdayClient variant={variant} weekend={weekend} />
    </>
  );
}

import type { Metadata } from "next";
import MeClient from "./MeClient";

// Static on purpose: nothing here reads the request, so the HTML is prerendered
// and served from the CDN. Reading searchParams (as this page once did, to drop
// the smart app banner for ?inapp=1) made every open wait on a server render,
// seconds when the server was cold. The app shows /me in a web view, where the
// banner never appears anyway.
export const metadata: Metadata = {
  title: "Home · Leaf",
  robots: { index: false, follow: false },
};

// The page's first data call goes to the Parse server on another host. Opening
// that connection while the scripts download takes its handshake off the wait.
const PARSE_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_PARSE_SERVER_URL || "https://ali.joinleaf.com/parse").origin;
  } catch {
    return null;
  }
})();

export default function MePage() {
  return (
    <>
      {PARSE_ORIGIN && <link rel="preconnect" href={PARSE_ORIGIN} crossOrigin="anonymous" />}
      <MeClient />
    </>
  );
}

import type { Metadata } from "next";
import { hideAppBannerInApp } from "@/lib/in-app";
import CrewClient from "./CrewClient";

const metadata: Metadata = {
  title: "Your crew · Leaf",
  // The URL is a bearer credential for one member; never indexed.
  robots: { index: false, follow: false, nocache: true },
};

/**
 * /crew/[token] — the member page for Friend Mode.
 *
 * `token` is either an HMAC member-link token (from a text) or, for someone
 * signed in on /me, the crew id. The client tries the token first and falls
 * back to the session + crewId, so both kinds of link render the same page.
 */
export async function generateMetadata({ searchParams }: { searchParams: Promise<object> }): Promise<Metadata> {
  return hideAppBannerInApp(metadata, searchParams);
}

const PARSE_APP_ID = process.env.NEXT_PUBLIC_PARSE_APP_ID || "";
const PARSE_JS_KEY = process.env.NEXT_PUBLIC_PARSE_JS_KEY || "";
const PARSE_SERVER_URL = process.env.NEXT_PUBLIC_PARSE_SERVER_URL || "https://ali.joinleaf.com/parse";

/**
 * Asks for the crew as soon as the HTML arrives, while the page's code is
 * still downloading (useCrewAuth picks the answer up from window.__crewPreload).
 * Without it a first open waits for the code, then for the crew: a few seconds
 * in the app's web view after tapping a push. Only for a member-link token (a
 * crew id needs the session, which the page's own code handles). Sent the way
 * the Parse SDK sends it (a text/plain POST, the keys in the body), so the
 * browser doesn't spend a round trip asking permission first.
 */
function preloadScript(token: string) {
  if (!PARSE_APP_ID || token.length <= 12) return null;
  const cfg = JSON.stringify({ s: token, a: PARSE_APP_ID, k: PARSE_JS_KEY, u: PARSE_SERVER_URL }).replace(/</g, "\\u003c");
  return `(function(){try{var c=${cfg};var b={token:c.s,_ApplicationId:c.a};if(c.k)b._JavaScriptKey=c.k;`
    + `try{var u=JSON.parse(localStorage.getItem("Parse/"+c.a+"/currentUser")||"null");if(u&&u.sessionToken)b._SessionToken=u.sessionToken}catch(e){}`
    + `window.__crewPreload={slug:c.s,p:fetch(c.u+"/functions/getCrewForMember",{method:"POST",headers:{"Content-Type":"text/plain"},body:JSON.stringify(b)})`
    + `.then(function(r){return r.json()}).catch(function(){return null})}}catch(e){}})();`;
}

export default async function CrewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const preload = preloadScript(token);
  return (
    <>
      {preload && <script dangerouslySetInnerHTML={{ __html: preload }} />}
      <CrewClient token={token} />
    </>
  );
}

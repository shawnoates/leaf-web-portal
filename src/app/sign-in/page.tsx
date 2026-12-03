import type { Metadata } from "next";
import { Suspense } from "react";
import SignInClient from "./SignInClient";

export const metadata: Metadata = {
  title: "Sign in · Leaf",
  robots: { index: false, follow: false },
};

/**
 * /sign-in?next=/somewhere : one front door for people (businesses use
 * /partners/login). Signs in, then goes to `next`, or wherever fits them.
 */
export default function SignInPage() {
  return (
    <Suspense>
      <SignInClient />
    </Suspense>
  );
}

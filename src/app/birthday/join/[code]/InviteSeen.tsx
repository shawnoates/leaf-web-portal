"use client";

import { useEffect } from "react";
import { track } from "@/lib/track";

/**
 * A birthday invite link was opened: one birthday_funnel "guest_view" per page
 * load, with the invite code, so Analytics › Ads can say per party whether
 * the link went anywhere. Not a funnel step (the planner's steps are).
 */
export default function InviteSeen({ code }: { code: string }) {
  useEffect(() => {
    track("birthday_funnel", { step: "guest_view", code });
  }, [code]);
  return null;
}

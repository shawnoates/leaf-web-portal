import type { Metadata } from "next";
import { hideAppBannerInApp } from "@/lib/in-app";
import { fetchCalendarPicks } from "@/lib/calendar-picks-server";
import OrgCalendarClient from "./OrgCalendarClient";

export async function generateMetadata({ searchParams }: { searchParams: Promise<object> }): Promise<Metadata> {
  return hideAppBannerInApp({}, searchParams);
}

export default async function OrgCalendarPage({ params }: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await params;
  // An audience calendar's picks go in the HTML, so search engines can read
  // them. Null at once, with no request, for every other calendar.
  return <OrgCalendarClient picks={await fetchCalendarPicks(shareId)} />;
}

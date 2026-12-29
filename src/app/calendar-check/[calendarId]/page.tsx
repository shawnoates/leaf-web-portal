import type { Metadata } from "next";
import CalendarCheckClient from "./CalendarCheckClient";

// "Still want this calendar?" — where the Keep it and Delete it links in the
// day-30 email land (server: cloud/empty-calendars.js). `t` is signed for this
// calendar and its owner, so nobody signs in; `a` is the button they tapped.

type PageProps = {
  params: Promise<{ calendarId: string }>;
  searchParams: Promise<{ t?: string; a?: string }>;
};

export const metadata: Metadata = {
  title: "Still want this calendar? · Leaf",
  robots: { index: false, follow: false },
};

export default async function CalendarCheckPage({ params, searchParams }: PageProps) {
  const { calendarId } = await params;
  const { t, a } = await searchParams;
  return (
    <CalendarCheckClient
      calendarId={calendarId}
      token={t || ""}
      wantsDelete={a === "delete"}
    />
  );
}

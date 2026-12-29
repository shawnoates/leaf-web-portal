import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { AUDIENCE_CALENDARS } from "@/lib/audience-calendars";
import { fetchCalendarPicks } from "@/lib/calendar-picks-server";

// Only audience calendars, and only while one has picks up: an empty page isn't
// worth a search engine's visit. Plan links stay out (AFFINITY_CALENDARS_SPEC.md §8b).
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries = await Promise.all(
    Object.keys(AUDIENCE_CALENDARS).map(async (shareId) => {
      const data = await fetchCalendarPicks(shareId);
      if (!data?.picks.length) return null;
      return {
        url: `${SITE_URL}/org/${shareId}`,
        ...(data.checkedAt ? { lastModified: data.checkedAt } : {}),
        changeFrequency: "weekly" as const,
      };
    }),
  );
  return entries.filter((e) => e !== null);
}

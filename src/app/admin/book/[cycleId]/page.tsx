import type { Metadata } from "next";
import BookClient from "./BookClient";

export const metadata: Metadata = {
  title: "Book a party · Leaf",
  robots: { index: false, follow: false, nocache: true },
};

/**
 * /admin/book/[cycleId]?s=… : the link in the "Have Leaf book it" ops alert.
 * The signature `s` is the only key; the server checks it.
 */
export default async function AdminBookPage({
  params,
  searchParams,
}: {
  params: Promise<{ cycleId: string }>;
  searchParams: Promise<{ s?: string }>;
}) {
  const { cycleId } = await params;
  const { s } = await searchParams;
  return <BookClient cycleId={cycleId} s={s ?? ""} />;
}

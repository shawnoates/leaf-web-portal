import { notFound } from "next/navigation";
import WrappedPreview from "./WrappedPreview";

// Leaf Wrapped with sample numbers, for working on the story without an
// account that has a year behind it. Development only.
export default function WrappedPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <WrappedPreview />;
}

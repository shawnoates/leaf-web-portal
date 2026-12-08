"use client";

import { useState } from "react";
import LeafWrapped, { WrappedBanner } from "@/components/wrapped/LeafWrapped";
import { SAMPLE_WRAPPED } from "@/components/wrapped/wrappedData";

export default function WrappedPreview() {
  const [open, setOpen] = useState(true);
  return (
    <main className="mx-auto max-w-lg p-6">
      <WrappedBanner year={SAMPLE_WRAPPED.year} seen onOpen={() => setOpen(true)} />
      {open && <LeafWrapped data={SAMPLE_WRAPPED} source="preview" onClose={() => setOpen(false)} onPlan={() => {}} />}
    </main>
  );
}

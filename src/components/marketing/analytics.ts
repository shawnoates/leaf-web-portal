// Marketing-page analytics. Every "Generate" surface on /personal and
// /organizations funnels through one handler, so the funnel dashboard can
// attribute a submit to the surface that produced it.

export type GenerateSource =
  | "hero"
  | "chip"
  | "closing"
  | "sticky"
  | "slot"
  | "pricing_free";

// /birthday's funnel, for the Meta Pixel (src/app/birthday/MetaPixel.tsx): a
// party made is a standard Lead (what the ads can optimize for); the steps
// before it are custom events. PageView comes from the Pixel itself.
const META_EVENTS: Record<string, { name: string; standard?: boolean }> = {
  homepage_birthday_cta_click: { name: "BirthdayStart" },
  homepage_birthday_step: { name: "BirthdayStep" },
  // Switched between "It's my birthday" and "Someone else's" ({ whose, variant }).
  homepage_birthday_whose: { name: "BirthdayWhose" },
  homepage_birthday_party_created: { name: "Lead", standard: true },
  homepage_birthday_invite_sms: { name: "BirthdayInviteSms" },
};

function push(event: string, detail?: Record<string, unknown>) {
  if (typeof window === "undefined") return;
  const w = window as unknown as { dataLayer?: Array<Record<string, unknown>>; fbq?: (...args: unknown[]) => void };
  if (!Array.isArray(w.dataLayer)) w.dataLayer = [];
  w.dataLayer.push({ event, ...(detail || {}) });
  const meta = META_EVENTS[event];
  if (meta && typeof w.fbq === "function") w.fbq(meta.standard ? "track" : "trackCustom", meta.name, detail || {});
}

export function trackGenerateSubmit(
  source: GenerateSource,
  prompt: string,
  extra?: Record<string, unknown>
) {
  push("homepage_generate_submit", {
    source,
    prompt_length: prompt.trim().length,
    ...(extra || {}),
  });
}

export function trackMarketingEvent(
  event: string,
  detail?: Record<string, unknown>
) {
  push(`homepage_${event}`, detail);
}

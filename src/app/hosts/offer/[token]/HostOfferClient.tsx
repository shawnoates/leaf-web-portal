"use client";

/**
 * The offer page — /hosts/offer/[token]
 *
 * The entire job of this screen is to give someone enough to answer, and
 * nothing else. It is read on a phone, probably standing up, by someone
 * deciding whether to spend a Thursday evening on this.
 *
 * Six things they need: when, where, how many people, what it pays, what
 * hosting actually means, and how long they have to answer. Deliberately NOT
 * here: the attendee list, other hosts' names, or anything about who else was
 * offered this night.
 *
 * Every dead-offer state renders a human sentence rather than an error. A 404
 * or a red box tells a person who did nothing wrong that they broke something.
 */

import { useCallback, useEffect, useState } from "react";
import Parse from "@/lib/parse-client";
import { SIGN_IN_EVENT, isSignInError, linkAuth, linkEmailHint, linkRun, saveLinkSession, signInFromEmailLink } from "@/lib/link-session";
import LinkSignInGate from "@/components/LinkSignInGate";
import PayHandlesForm, { describeHandles, type PayHandles } from "@/components/p2p/PayHandlesForm";
import { IMAGE_ACCEPT, processImageFile } from "@/lib/image-utils";
import { readPhotoMeta, type PhotoMeta } from "@/lib/photo-meta";
import HostIntroVideoCard, { type IntroVideoInfo } from "@/components/HostIntroVideoCard";
import HostedNightReport from "./HostedNightReport";
import HostShareCard, { type HostShareInfo } from "./HostShareCard";

type OfferState =
  | "offered"
  | "accepted"
  | "declined"
  | "expired"
  | "withdrawn"
  | "cancelled_by_host"
  | "plan_cancelled"
  | "filled"
  | "unavailable";

type PlanFacts = {
  planId: string;
  title: string;
  calendarName: string | null;
  startsAt: string | null;
  endsAt: string | null;
  timeZone: string;
  whenLabel: string;
  durationMinutes: number | null;
  venueName: string | null;
  venueAddress: string | null;
  /** The venue is shown to attendees only after they RSVP (most calendars). */
  venueHidden?: boolean;
  /** The host's exact meeting spot on the plan, null until set. */
  meetingSpot?: string | null;
  mapUrl: string | null;
  neighborhoods: string[];
  planUrl: string;
};

type Completion = {
  completedAt: string | null;
  note: string | null;
  photoCount: number;
  photoUrls: string[];
  payoutStatus: "pending" | "paid" | "held" | "rejected" | null;
  paidAt: string | null;
  /** Set while rejected: why Leaf isn't paying for this plan. Older servers: absent. */
  rejectReason?: string | null;
};

type Offer = {
  state: OfferState;
  hostFirstName: string | null;
  hasPaymentDetails: boolean;
  phoneLast4: string | null;
  smsConsent: boolean;
  rateLabel: string;
  expiresAt: string | null;
  jobDescription: string;
  instructions: string | null;
  agreement: string;
  agreementVersion: string;
  agreedAt: string | null;
  contactEmail: string;
  plan: PlanFacts | null;
  counts: { interested: number; rsvpYes: number };
  checklistUrl: string | null;
  /** Image + caption + link before the night; the host's own photos after. Optional. */
  shareKitUrl?: string | null;
  chatUrl: string | null;
  planStarted: boolean;
  planEnded: boolean;
  completion: Completion | null;
  /** Bonus for a 30-second intro video, frozen on the offer. 0 = none. */
  videoBonusCents?: number;
  videoBonusLabel?: string | null;
  videoDeadlineHours?: number;
  /** The video card's state + script; only on an accepted offer. */
  video?: IntroVideoInfo | null;
  /** Suggested add-ons the host picks from, priced within each band. */
  addons?: OfferAddon[];
  /** Where guests pay the host for add-ons: saved, or prefilled from payout details. */
  payHandles?: { handles: PayHandles | null; saved: boolean };
  /** A paid host's network link and its bonus so far; until the night ends. */
  share?: HostShareInfo | null;
};

type OfferAddon = {
  slug: string;
  title: string;
  description: string;
  taskLine: string | null;
  imageUrl: string | null;
  minCents: number;
  maxCents: number;
  suggestedCents: number;
  chosen: boolean;
  // Leaf's pick for this plan (pre-ticked); the rest are optional. Absent from older offers.
  suggested?: boolean;
  // Turned off after guests had ordered: no new orders, still to hand out.
  closed?: boolean;
  priceCents: number | null;
};

const dollars = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;

/** Ticks and prices as typed: Leaf's picks ticked on a live offer, what the host chose once accepted. */
const seedAddonPick = (o: { state: string; addons?: OfferAddon[] }) => Object.fromEntries((o.addons || []).map((a) => [
  a.slug, { on: o.state === "accepted" ? a.chosen : a.suggested ?? true, price: String(((a.priceCents ?? a.suggestedCents) / 100)) },
]));

const card =
  "rounded-2xl border border-zinc-200 bg-white p-6";
const btnPrimary =
  "w-full rounded-lg bg-leaf-800 px-5 py-3.5 text-[16px] font-medium text-white " +
  "transition-colors hover:bg-leaf-900 disabled:opacity-50";
const btnQuiet =
  "w-full rounded-lg border border-zinc-300 bg-white px-5 py-3.5 text-[16px] " +
  "font-medium text-leaf-900 transition-colors hover:border-zinc-400 disabled:opacity-50";
const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-[16px] " +
  "text-leaf-900 placeholder:text-zinc-400 outline-none " +
  "focus:border-leaf-600 focus:ring-2 focus:ring-leaf-600/20";

// One method per host. Paying is manual, so a host offering three
// destinations just makes whoever sends it choose every time.
type PayoutMethodKey = "paypal" | "venmo" | "zelle";

const PAYOUT_METHODS: {
  key: PayoutMethodKey;
  label: string;
  placeholder: string;
  hint: string;
  inputType: "text" | "email";
  inputMode: "text" | "email";
}[] = [
  {
    key: "paypal",
    label: "PayPal",
    placeholder: "PayPal email or PayPal.me handle",
    hint: "Whichever you have. A paypal.me link works too.",
    inputType: "text",
    inputMode: "text",
  },
  {
    key: "venmo",
    label: "Venmo",
    placeholder: "@your-venmo",
    hint: "The @name on your Venmo profile, not your legal name.",
    inputType: "text",
    inputMode: "text",
  },
  {
    key: "zelle",
    label: "Zelle",
    placeholder: "Email or mobile number",
    hint: "Whichever your bank has enrolled with Zelle.",
    inputType: "text",
    inputMode: "text",
  },
];

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-lg px-5 py-10 pb-24">{children}</main>;
}

/** Terminal states. Plain sentence, no error styling, no blame. */
function Closed({ title, body }: { title: string; body: string }) {
  return (
    <Shell>
      <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-6">
        <h1 className="text-xl font-semibold text-leaf-900">{title}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-zinc-700">{body}</p>
      </div>
    </Shell>
  );
}

function fmtCountdown(iso: string | null) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return null;
  const hours = Math.round(ms / 3600000);
  if (hours < 24) return `about ${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `about ${days} day${days === 1 ? "" : "s"}`;
}

export default function HostOfferClient({ token }: { token: string }) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  // Accepted, and this device isn't signed in: the code screen (lib/link-session).
  const [signIn, setSignIn] = useState<{ hint: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Local view state once they've answered on this device.
  const [view, setView] = useState<"offer" | "declining" | "done" | "cancelling">("offer");
  const [declineReason, setDeclineReason] = useState("");
  const [cancelReason, setCancelReason] = useState("");

  const [payMethod, setPayMethod] = useState<PayoutMethodKey>("paypal");
  const [payHandle, setPayHandle] = useState("");
  const [payLegalName, setPayLegalName] = useState("");
  const activeMethod =
    PAYOUT_METHODS.find((m) => m.key === payMethod) ?? PAYOUT_METHODS[0];
  const [paymentSaved, setPaymentSaved] = useState(false);

  const [agreed, setAgreed] = useState(false);
  const [showAgreement, setShowAgreement] = useState(false);

  // Add-ons: which suggestions to sell and at what price (dollars, as typed),
  // plus where guests pay. Seeded from the offer once it loads.
  const [addonPick, setAddonPick] = useState<Record<string, { on: boolean; price: string }>>({});
  const [addonHandles, setAddonHandles] = useState<PayHandles | null>(null);
  const [handlesTouched, setHandlesTouched] = useState(false);
  const [editingHandles, setEditingHandles] = useState(false);
  const [addonSaving, setAddonSaving] = useState(false);
  const [addonNote, setAddonNote] = useState<{ ok: boolean; text: string } | null>(null);

  // Phone: required to accept. Missing → typed here; present → shown by its
  // last four and confirmable, with a Change link.
  const [phone, setPhone] = useState("");
  const [changingPhone, setChangingPhone] = useState(false);
  const [smsConsentTick, setSmsConsentTick] = useState(false);

  const [photos, setPhotos] = useState<{ preview: string; base64: string; meta: PhotoMeta }[]>([]);
  const [photoNote, setPhotoNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const load = useCallback(async (): Promise<Offer | null> => {
    setLoading(true);
    try {
      await signInFromEmailLink("host", token);
      const r = (await Parse.Cloud.run("getHostOffer", { token, ...linkAuth(token) })) as Offer;
      setSignIn(null);
      setOffer(r);
      setAddonPick((prev) => Object.keys(prev).length ? prev : seedAddonPick(r));
      setAddonHandles((prev) => prev ?? r.payHandles?.handles ?? null);
      setPaymentSaved(r.hasPaymentDetails);
      return r;
    } catch (e) {
      if (isSignInError(e)) setSignIn({ hint: await linkEmailHint("host", token) });
      else setNotFound(true);
      return null;
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  // A call that finds this device signed out brings the code screen back.
  useEffect(() => {
    const ask = () => setSignIn((cur) => cur || { hint: "" });
    window.addEventListener(SIGN_IN_EVENT, ask);
    return () => window.removeEventListener(SIGN_IN_EVENT, ask);
  }, []);

  const pickedAddons = () => (offer?.addons || []).filter((a) => addonPick[a.slug]?.on).map((a) => ({
    slug: a.slug,
    priceCents: Math.round(parseFloat(addonPick[a.slug].price || "0") * 100),
  }));

  // After accepting: change which add-ons are sold, and at what price.
  const saveAddons = async () => {
    const chosen = pickedAddons();
    if (chosen.length && !addonHandles) {
      setAddonNote({ ok: false, text: "Add how guests pay you for add-ons — or untick them." });
      return;
    }
    setAddonSaving(true);
    setAddonNote(null);
    try {
      const r = (await linkRun("setHostOfferAddons", {
        token,
        addons: chosen,
        payHandles: chosen.length && (handlesTouched || !offer?.payHandles?.saved) ? addonHandles : undefined,
      })) as { addons: OfferAddon[]; payHandles: Offer["payHandles"] };
      setOffer((o) => (o ? { ...o, addons: r.addons, payHandles: r.payHandles } : o));
      setAddonPick(seedAddonPick({ state: "accepted", addons: r.addons }));
      setHandlesTouched(false);
      setAddonNote({ ok: true, text: "Saved. New prices apply to orders from now on." });
    } catch (e) {
      setAddonNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't save that." });
    } finally {
      setAddonSaving(false);
    }
  };

  const accept = async () => {
    if (!agreed) {
      setError("Please read the hosting agreement and tick the box first.");
      return;
    }
    const needsPhone = !offer?.phoneLast4 || changingPhone;
    const digits = phone.replace(/\D/g, "");
    if (needsPhone && digits.length < 10) {
      setError("Add a mobile number so we can reach you on the day.");
      return;
    }
    const chosenAddons = pickedAddons();
    if (chosenAddons.length && !addonHandles) {
      setError("Add how guests pay you for add-ons — or untick them.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await linkRun<{
        ok?: boolean;
        state?: string;
        message?: string;
        hasPaymentDetails?: boolean;
        session?: string | null;
      }>("acceptHostOffer", {
        token,
        agreed: true,
        agreementVersion: offer?.agreementVersion,
        phone: needsPhone ? phone.trim() : undefined,
        smsConsent: smsConsentTick || undefined,
        // Always sent when the offer has suggestions, so unticked ones stay off.
        addons: offer?.addons?.length ? chosenAddons : undefined,
        payHandles: chosenAddons.length && (handlesTouched || !offer?.payHandles?.saved) ? addonHandles : undefined,
      });
      // One plan at a time: nothing was claimed, so stay on the offer and say why.
      if (r.ok === false && r.state === "has_open_job") {
        setError(r.message || "You're already hosting another plan. You can take this one once that's over.");
        return;
      }
      // Accepting signs this device in, so the page still opens once it's locked.
      saveLinkSession(token, r.session);
      setPaymentSaved(Boolean(r.hasPaymentDetails));
      setView("done");
      await load();
    } catch (e) {
      // A double-tap loses the atomic claim, but the first tap already did the
      // work. Re-read: if the offer is no longer live, the answer landed and
      // showing an error would be a lie.
      const fresh = await load();
      if (fresh && fresh.state === "offered") {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    setBusy(true);
    setError(null);
    try {
      await linkRun("declineHostOffer", { token, reason: declineReason.trim() || undefined });
      await load();
      setView("done");
    } catch (e) {
      const fresh = await load();
      if (fresh && fresh.state === "offered") {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      await linkRun("cancelHostAssignment", { token, reason: cancelReason.trim() || undefined });
      await load();
      setView("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const savePayment = async () => {
    setBusy(true);
    setError(null);
    try {
      await linkRun("submitHostPaymentDetails", {
        token,
        method: payMethod,
        handle: payHandle.trim(),
        legalName: payMethod === "zelle" ? payLegalName.trim() : undefined,
      });
      setPaymentSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that.");
    } finally {
      setBusy(false);
    }
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    setError(null);
    const room = 5 - photos.length;
    const picked = Array.from(files).slice(0, Math.max(0, room));
    try {
      // The original file's own data (camera, capture time) is read before
      // processing strips it; it rides along so Leaf can see the photo is
      // from the plan.
      const processed = await Promise.all(
        picked.map(async (f) => {
          const [img, meta] = await Promise.all([processImageFile(f), readPhotoMeta(f)]);
          return { ...img, meta };
        })
      );
      setPhotos((prev) => [...prev, ...processed].slice(0, 5));
    } catch {
      setError("Couldn't read one of those photos.");
    }
  };

  const confirmAttendance = async () => {
    if (photos.length === 0) {
      setError("Add at least one photo you took at the plan.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await linkRun("submitHostAttendance", {
        token,
        photosBase64: photos.map((p) => p.base64),
        photoMeta: photos.map((p) => p.meta),
        note: photoNote.trim() || undefined,
      });
      setConfirmed(true);
      setPhotos([]);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send that.");
    } finally {
      setBusy(false);
    }
  };

  if (signIn) return <LinkSignInGate page="host" token={token} hint={signIn.hint} onSignedIn={() => load()} />;
  if (loading) {
    return (
      <Shell>
        <p className="text-[15px] text-zinc-500">Loading…</p>
      </Shell>
    );
  }

  if (notFound || !offer) {
    return (
      <Closed
        title="We couldn't find this one."
        body="The link may have been mistyped. If you got it in an email, try tapping it again from there."
      />
    );
  }

  const p = offer.plan;

  // ── Terminal states ──────────────────────────────────────────────────────
  if (offer.state === "declined") {
    return (
      <Closed
        title="You passed on this one."
        body="No problem at all. You're still on the list, and we'll be in touch when the next one near you comes up."
      />
    );
  }
  if (offer.state === "expired" || offer.state === "withdrawn") {
    return (
      <Closed
        title="This one's been filled."
        body="Thanks for looking. You're still on the list, and we'll come back to you when there's another plan near you."
      />
    );
  }
  if (offer.state === "filled") {
    return (
      <Closed
        title="This one's been filled."
        body="Someone else picked it up. You're still on the list for the next one."
      />
    );
  }
  if (offer.state === "plan_cancelled") {
    return (
      <Closed
        title="This plan was called off."
        body="Nothing you need to do. We'll be in touch when the next one comes up."
      />
    );
  }
  if (offer.state === "unavailable") {
    // Never explain a block to the person blocked. True, sufficient, and it
    // does not hand someone a reason to argue with.
    return (
      <Closed
        title="This one's no longer available."
        body="Thanks for looking."
      />
    );
  }
  if (offer.state === "cancelled_by_host") {
    return (
      <Closed
        title="You're off this one."
        body="Thanks for telling us early. You're still on the list for future plans."
      />
    );
  }


  // The add-on picker: on the offer before accepting, and on the accepted page
  // to change it afterwards.
  const addonPicker = (
    <>
      <p className="text-[14px] font-medium text-leaf-900">Add-ons guests can buy</p>
          <p className="mt-1 text-[13px] leading-snug text-zinc-600">
            Optional. Pick any you&rsquo;d like to handle and set your price within the range. Guests order when they RSVP, pay you directly on Venmo, Cash App, PayPal or Zelle, and you keep all of it. They can add a note, like their coffee order.
          </p>
          <div className="mt-3 space-y-3">
            {offer.addons!.map((a) => {
              const pick = addonPick[a.slug] || { on: false, price: "" };
              const set = (patch: Partial<typeof pick>) => setAddonPick((p) => ({ ...p, [a.slug]: { ...pick, ...patch } }));
              return (
                <div key={a.slug} className={`rounded-lg border p-3 ${pick.on ? "border-leaf-800" : "border-zinc-200"}`}>
                  <label className="flex cursor-pointer items-start gap-3">
                    <input type="checkbox" checked={pick.on} onChange={(e) => set({ on: e.target.checked })} className="mt-1 h-4 w-4" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-medium text-zinc-900">{a.title}</span>
                      {a.description && <span className="block text-[13px] text-zinc-600">{a.description}</span>}
                      {a.taskLine && <span className="mt-1 block text-[12px] text-zinc-500">You&rsquo;ll: {a.taskLine}</span>}
                      {a.closed && !pick.on && (
                        <span className="mt-1 block text-[12px] text-amber-700">
                          Off for new orders. Guests who already paid are still on your checklist.
                        </span>
                      )}
                    </span>
                  </label>
                  {pick.on && (
                    <div className="mt-2 flex items-center gap-2 pl-7">
                      <span className="text-[13px] text-zinc-500">$</span>
                      <input
                        className={`${inputClass} w-24`}
                        inputMode="decimal"
                        aria-label={`Price for ${a.title}`}
                        value={pick.price}
                        onChange={(e) => set({ price: e.target.value.replace(/[^\d.]/g, "").slice(0, 6) })}
                        onBlur={() => {
                          const c = Math.round(parseFloat(pick.price || "0") * 100);
                          const clamped = Math.min(Math.max(Math.round(c / 50) * 50 || a.suggestedCents, a.minCents), a.maxCents);
                          set({ price: String(clamped / 100) });
                        }}
                      />
                      <span className="text-[12px] text-zinc-500">each · {dollars(a.minCents)}–{dollars(a.maxCents)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {Object.values(addonPick).some((p) => p.on) && (
            <div className="mt-4">
              <p className="text-[13px] font-medium text-leaf-900">How guests pay you</p>
              {addonHandles && !editingHandles ? (
                <div className="mt-1.5 flex items-center justify-between gap-3 rounded-lg bg-zinc-50 px-3 py-2 text-[13px] text-zinc-700">
                  <span>{describeHandles(addonHandles)}</span>
                  <button type="button" className="underline text-leaf-800" onClick={() => setEditingHandles(true)}>Edit</button>
                </div>
              ) : (
                <div className="mt-2">
                  <PayHandlesForm
                    initial={addonHandles}
                    saveLabel="Use these"
                    onCancel={addonHandles ? () => setEditingHandles(false) : undefined}
                    onSaved={() => {}}
                    onSubmit={(h) => { setAddonHandles(h); setHandlesTouched(true); setEditingHandles(false); }}
                  />
                </div>
              )}
            </div>
          )}
    </>
  );

  // ── Accepted ─────────────────────────────────────────────────────────────
  if (offer.state === "accepted") {
    if (view === "cancelling") {
      return (
        <Shell>
          <h1 className="text-[22px] font-semibold text-leaf-900">
            Can&rsquo;t make it any more?
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-zinc-600">
            That&rsquo;s fine, and telling us early genuinely helps. We&rsquo;ll
            find someone else.
          </p>
          <div className="mt-5 space-y-3">
            <textarea
              className={inputClass}
              rows={3}
              placeholder="Anything we should know? (optional)"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
            {error && <p className="text-[14px] text-red-700">{error}</p>}
            <button onClick={cancel} disabled={busy} className={btnPrimary}>
              {busy ? "Sending…" : "I can't make this one"}
            </button>
            <button onClick={() => setView("done")} className={btnQuiet}>
              Never mind, I&rsquo;m still on
            </button>
          </div>
        </Shell>
      );
    }

    return (
      <Shell>
        <div className="rounded-2xl border border-leaf-200 bg-leaf-50 p-6">
          <h1 className="text-xl font-semibold text-leaf-900">
            You&rsquo;re hosting {p?.title}.
          </h1>
          {p && (
            <p className="mt-3 text-[15px] leading-relaxed text-leaf-800">
              {p.whenLabel}
              {p.venueName ? <><br />{p.venueName}</> : null}
              {p.venueAddress ? <><br />{p.venueAddress}</> : null}
              <br />
              {offer.rateLabel}, paid within a day of the plan.
            </p>
          )}
          <p className="mt-3 text-[15px] leading-relaxed text-leaf-800">
            Your photo and description are on the plan page now, so people know
            who to look for.
          </p>
          {p?.venueName && (
            <p className="mt-3 text-[15px] leading-relaxed text-leaf-800">
              <strong>What attendees see:</strong>{" "}
              {[p.venueName, p.venueAddress].filter(Boolean).join(", ")}
              {p.venueHidden !== false ? ", and only once they RSVP" : ""}. Nothing
              else &mdash; Leaf doesn&rsquo;t add a meeting point.{" "}
              {p.meetingSpot
                ? <>The meeting spot on the plan right now: &ldquo;{p.meetingSpot}&rdquo;.</>
                : <>First thing on your checklist is to set the exact spot (an entrance, a landmark, what you&rsquo;ll be wearing); it goes on the plan page and in every RSVP confirmation.</>}
            </p>
          )}
          {offer.checklistUrl && !offer.planStarted && (
            <a href={offer.checklistUrl} className={`${btnPrimary} mt-4 block text-center`}>
              Open your host checklist
            </a>
          )}
          {offer.shareKitUrl && !offer.planStarted && (
            <a
              href={offer.shareKitUrl}
              className="mt-3 inline-block text-[15px] font-medium text-leaf-800 underline"
            >
              Post about it — optional, image and caption ready
            </a>
          )}
          {p && (
            <a
              href={p.planUrl}
              className="mt-3 inline-block text-[15px] font-medium text-leaf-800 underline"
            >
              See the plan page
            </a>
          )}
        </div>

        {/* The 30-second intro. Before the checklist link on purpose: the
            bonus clock is running from the moment they accepted. */}
        {offer.video && (
          <HostIntroVideoCard
            source={{ kind: "offer", token }}
            video={offer.video}
            timeZone={p?.timeZone ?? null}
            planStarted={offer.planStarted}
            onChanged={load}
          />
        )}

        {offer.share && <HostShareCard share={offer.share} />}

        {/* After the night: confirm you were there. This is what releases pay. */}
        {offer.planStarted && (
          <div className={`${card} mt-6`}>
            {offer.completion?.payoutStatus === "rejected" ? (
              <>
                <h2 className="text-[17px] font-semibold text-leaf-900">
                  We couldn&apos;t confirm this plan.
                </h2>
                <p className="mt-1.5 text-[15px] leading-relaxed text-zinc-700">
                  {offer.rateLabel} won&apos;t be sent for it.
                  {offer.completion.rejectReason ? ` ${offer.completion.rejectReason}` : ""}
                </p>
                <p className="mt-2 text-[14px] text-zinc-600">
                  If we&apos;ve got this wrong, tell us what happened:{" "}
                  <a href={`mailto:${offer.contactEmail}`} className="underline">
                    {offer.contactEmail}
                  </a>
                </p>
              </>
            ) : offer.completion?.completedAt || confirmed ? (
              <>
                <h2 className="text-[17px] font-semibold text-leaf-900">
                  Thanks for hosting.
                </h2>
                <p className="mt-1.5 text-[15px] leading-relaxed text-zinc-700">
                  {offer.completion?.payoutStatus === "paid"
                    ? `${offer.rateLabel} has been sent${offer.completion?.paidAt ? ` (${new Date(offer.completion.paidAt).toLocaleDateString()})` : ""}.`
                    : `You confirmed the plan${offer.completion?.photoCount ? ` with ${offer.completion.photoCount} photo${offer.completion.photoCount === 1 ? "" : "s"}` : ""}. ${offer.rateLabel} goes out once we've looked it over, usually within a day.`}
                </p>
                {offer.completion?.payoutStatus !== "paid" && !paymentSaved && (
                  <p className="mt-2 text-[14px] text-amber-800">
                    We still need somewhere to send it — add your details below.
                  </p>
                )}
                {/* Optional, and after the ask for photos, never before it. The
                    photos they just uploaded are the obvious thing to post. */}
                {offer.shareKitUrl && ((offer.completion?.photoCount ?? 0) > 0 || confirmed) && (
                  <a
                    href={offer.shareKitUrl}
                    className="mt-3 inline-flex items-center gap-1.5 text-[14px] font-medium text-leaf-800 underline"
                  >
                    Share a photo from the night (optional) →
                  </a>
                )}
              </>
            ) : (
              <>
                <h2 className="text-[17px] font-semibold text-leaf-900">
                  {offer.planEnded ? "How did it go?" : "There now?"}
                </h2>
                <p className="mt-1.5 text-[14px] leading-snug text-zinc-600">
                  Add a photo or two from the plan to confirm you hosted. That
                  is what releases your {offer.rateLabel.replace(/ for the (night|plan)$/, "")}.
                </p>
                <p className="mt-1.5 text-[14px] leading-snug text-zinc-600">
                  <strong className="font-semibold text-zinc-800">
                    It has to be a photo you took there, during the plan.
                  </strong>{" "}
                  A screenshot, or a photo from another day or from the
                  internet, can&rsquo;t confirm it.
                </p>
                <div className="mt-4 space-y-3">
                  {photos.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {photos.map((ph, i) => (
                        <div key={i} className="relative">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={ph.preview}
                            alt=""
                            className="h-20 w-20 rounded-lg object-cover border border-zinc-200"
                          />
                          <button
                            type="button"
                            onClick={() => setPhotos((prev) => prev.filter((_, j) => j !== i))}
                            className="absolute -right-1.5 -top-1.5 h-6 w-6 rounded-full bg-zinc-800 text-white text-[12px] leading-6"
                            aria-label="Remove photo"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {photos.length < 5 && (
                    <label className={`${btnQuiet} block text-center cursor-pointer`}>
                      {photos.length === 0 ? "Add a photo" : "Add another"}
                      <input
                        type="file"
                        accept={IMAGE_ACCEPT}
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          addPhotos(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                  <textarea
                    className={inputClass}
                    rows={2}
                    placeholder="Anything we should know? (optional)"
                    value={photoNote}
                    onChange={(e) => setPhotoNote(e.target.value)}
                  />
                  {error && <p className="text-[14px] text-red-700">{error}</p>}
                  <button
                    onClick={confirmAttendance}
                    disabled={busy || photos.length === 0}
                    className={btnPrimary}
                  >
                    {busy ? "Sending…" : "I hosted this"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Offer Pipeline Hosted nights only: the report for the merchant. */}
        {offer.planStarted && <HostedNightReport token={token} />}

        {offer.chatUrl && !offer.completion?.completedAt && (
          <div className={`${card} mt-6`}>
            <h2 className="text-[17px] font-semibold text-leaf-900">
              The group chat
            </h2>
            <p className="mt-1.5 text-[15px] leading-relaxed text-zinc-700">
              People will ask you things there. We&rsquo;ll text or email you
              when someone writes, at most once every couple of hours.
            </p>
            <a href={offer.chatUrl} className={`${btnQuiet} mt-4 block text-center`}>
              Open the group chat
            </a>
            <p className="mt-2 text-[13px] text-zinc-500">
              It may ask you to sign in with your phone number the first time.
            </p>
          </div>
        )}

        {!offer.planStarted && (
          <div className={`${card} mt-6`}>
            <h2 className="text-[17px] font-semibold text-leaf-900">
              Before the plan
            </h2>
            {offer.checklistUrl && (
              <p className="mt-1.5 text-[15px] leading-relaxed text-zinc-700">
                Your{" "}
                <a href={offer.checklistUrl} className="font-medium text-leaf-800 underline">
                  host checklist
                </a>{" "}
                has what to do before and during, and an assistant to help you
                write to the group. We&rsquo;ll text you if something there is
                about to be late.
              </p>
            )}
            {offer.instructions && (
              <>
                <p className="mt-3 text-[14px] font-medium text-leaf-900">
                  For this plan
                </p>
                <p className="mt-1 whitespace-pre-line text-[14px] leading-relaxed text-zinc-700">
                  {offer.instructions}
                </p>
              </>
            )}
            <p className="mt-3 text-[14px] text-zinc-500">
              A couple of hours after it ends we&rsquo;ll send you a link back
              here to confirm you hosted and add a photo. That releases your pay.{" "}
              <strong className="font-semibold text-zinc-700">
                Take the photo at the plan, while it&rsquo;s happening:
              </strong>{" "}
              a screenshot or a photo from another day doesn&rsquo;t count.
            </p>
          </div>
        )}

        {(offer.addons?.length ?? 0) > 0 && (
          <div className={`${card} mt-6`}>
            {addonPicker}
            <button
              type="button"
              onClick={saveAddons}
              disabled={addonSaving}
              className={`${btnPrimary} mt-4`}
            >
              {addonSaving ? "Saving…" : "Save add-ons"}
            </button>
            {addonNote && (
              <p className={`mt-2 text-[13px] ${addonNote.ok ? "text-leaf-800" : "text-red-600"}`}>{addonNote.text}</p>
            )}
          </div>
        )}

        {/* Payment comes AFTER acceptance, never as a gate in front of it. */}
        {!paymentSaved ? (
          <div className={`${card} mt-6`}>
            <h2 className="text-[17px] font-semibold text-leaf-900">
              Where should we send the money?
            </h2>
            <p className="mt-1.5 text-[14px] leading-snug text-zinc-500">
              Pick one. You only have to do this once.
            </p>
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {PAYOUT_METHODS.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => {
                      setPayMethod(m.key);
                      setPayHandle("");
                      setPayLegalName("");
                    }}
                    className={`rounded-lg border px-3 py-2.5 text-[15px] font-medium ${
                      payMethod === m.key
                        ? "border-leaf-600 bg-leaf-50 text-leaf-900"
                        : "border-zinc-300 bg-white text-zinc-600"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <input
                className={inputClass}
                type={activeMethod.inputType}
                inputMode={activeMethod.inputMode}
                placeholder={activeMethod.placeholder}
                value={payHandle}
                onChange={(e) => setPayHandle(e.target.value)}
              />
              {/* Zelle only. The bank shows the payer a name at confirmation and
                  nothing else, so this is the last checkable thing before an
                  irreversible transfer. */}
              {payMethod === "zelle" && (
                <input
                  className={inputClass}
                  placeholder="Full name on your bank account"
                  value={payLegalName}
                  onChange={(e) => setPayLegalName(e.target.value)}
                />
              )}
              <p className="text-[13px] leading-snug text-zinc-500">
                {activeMethod.hint}
              </p>
              {error && <p className="text-[14px] text-red-700">{error}</p>}
              <button onClick={savePayment} disabled={busy} className={btnPrimary}>
                {busy ? "Saving…" : "Save"}
              </button>
              <p className="text-[13px] text-zinc-500">
                You can do this later if you&rsquo;d rather. It won&rsquo;t
                affect the plan.
              </p>
            </div>
          </div>
        ) : (
          <p className="mt-6 text-[15px] text-zinc-600">
            We&rsquo;ve got your payment details. Nothing else to do.
          </p>
        )}

        <div className="mt-8 border-t border-zinc-200 pt-5 text-[14px] text-zinc-500">
          <p>
            Questions? Email{" "}
            <a href={`mailto:${offer.contactEmail}`} className="underline">
              {offer.contactEmail}
            </a>
            .
          </p>
          <button
            onClick={() => setView("cancelling")}
            className="mt-2 underline hover:text-zinc-800"
          >
            Something come up?
          </button>
        </div>
      </Shell>
    );
  }

  // ── Declining ────────────────────────────────────────────────────────────
  if (view === "declining") {
    return (
      <Shell>
        <h1 className="text-[22px] font-semibold text-leaf-900">
          No problem.
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-zinc-600">
          You&rsquo;ll stay on the list either way.
        </p>
        <div className="mt-5 space-y-3">
          {/* Optional and freeform on purpose. A required dropdown produces
              garbage; a blank box that half of them fill produces sentences
              worth reading. */}
          <textarea
            className={inputClass}
            rows={3}
            placeholder="Anything we should know? (optional)"
            value={declineReason}
            onChange={(e) => setDeclineReason(e.target.value)}
          />
          {error && <p className="text-[14px] text-red-700">{error}</p>}
          <button onClick={decline} disabled={busy} className={btnPrimary}>
            {busy ? "Sending…" : "Send"}
          </button>
          <button onClick={() => setView("offer")} className={btnQuiet}>
            Back
          </button>
        </div>
      </Shell>
    );
  }

  // ── The live offer ───────────────────────────────────────────────────────
  const countdown = fmtCountdown(offer.expiresAt);

  return (
    <Shell>
      <p className="text-[13px] font-medium uppercase tracking-wide text-leaf-700">
        Leaf{offer.plan?.calendarName ? ` · ${offer.plan.calendarName}` : ""}
      </p>
      <h1 className="mt-2 text-[26px] font-semibold leading-tight text-leaf-900">
        {offer.hostFirstName ? `${offer.hostFirstName}, can you ` : "Can you "}
        host {p?.title}?
      </h1>

      {p && (
        <dl className={`${card} mt-6 space-y-4`}>
          <div>
            <dt className="text-[12px] font-semibold uppercase tracking-wide text-zinc-500">
              When
            </dt>
            <dd className="mt-0.5 text-[16px] text-leaf-900">
              {p.whenLabel}
              {p.durationMinutes ? (
                <span className="text-zinc-500">
                  {" "}
                  · about {Math.round(p.durationMinutes / 60)} hours
                </span>
              ) : null}
            </dd>
          </div>

          <div>
            <dt className="text-[12px] font-semibold uppercase tracking-wide text-zinc-500">
              Where
            </dt>
            <dd className="mt-0.5 text-[16px] text-leaf-900">
              {p.venueName || "Venue TBC"}
              {p.venueAddress ? (
                <span className="block text-[15px] text-zinc-600">
                  {p.venueAddress}
                </span>
              ) : null}
              {p.neighborhoods.length > 0 && (
                <span className="block text-[14px] text-zinc-500">
                  {p.neighborhoods.join(", ")}
                </span>
              )}
              {p.mapUrl && (
                <a
                  href={p.mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-block text-[14px] text-leaf-700 underline"
                >
                  Open in Maps
                </a>
              )}
            </dd>
          </div>

          <div>
            <dt className="text-[12px] font-semibold uppercase tracking-wide text-zinc-500">
              Who
            </dt>
            {/* Two numbers, not one. "12 interested / 4 going" is a different
                night from "12 / 11", and hosts know it. */}
            <dd className="mt-0.5 text-[16px] text-leaf-900">
              {offer.counts.rsvpYes} going
              {offer.counts.interested > 0 && (
                <span className="text-zinc-500">
                  {" "}
                  · {offer.counts.interested} interested
                </span>
              )}
            </dd>
          </div>

          <div>
            <dt className="text-[12px] font-semibold uppercase tracking-wide text-zinc-500">
              Pay
            </dt>
            <dd className="mt-0.5 text-[16px] font-medium text-leaf-900">
              {offer.rateLabel}
              <span className="block text-[15px] font-normal text-zinc-600">
                Paid within a day of the plan.
              </span>
              {(offer.videoBonusCents ?? 0) > 0 && (
                <span className="mt-1 block text-[15px] font-normal text-zinc-600">
                  {offer.videoBonusLabel}{" "}
                  for a 30-second intro video, optional,
                  if it&rsquo;s up within {offer.videoDeadlineHours === 24 || !offer.videoDeadlineHours ? "a day" : `${offer.videoDeadlineHours} hours`} of accepting.
                  We give you the script.
                </span>
              )}
            </dd>
          </div>
        </dl>
      )}

      <div className="mt-6 rounded-xl bg-zinc-50 p-4">
        <p className="text-[14px] font-medium text-leaf-900">
          What hosting means
        </p>
        <p className="mt-1.5 text-[14px] leading-relaxed text-zinc-700">
          {offer.jobDescription}
        </p>
      </div>

      {offer.instructions && (
        <div className="mt-4 rounded-xl bg-zinc-50 p-4">
          <p className="text-[14px] font-medium text-leaf-900">
            For this plan
          </p>
          <p className="mt-1.5 whitespace-pre-line text-[14px] leading-relaxed text-zinc-700">
            {offer.instructions}
          </p>
        </div>
      )}

      {(offer.addons?.length ?? 0) > 0 && (
        <div className="mt-4 rounded-xl border border-zinc-200 p-4">{addonPicker}</div>
      )}

      <div className="mt-4 rounded-xl border border-zinc-200 p-4">
        <p className="text-[14px] font-medium text-leaf-900">Your mobile number</p>
        {offer.phoneLast4 && !changingPhone ? (
          <p className="mt-1.5 text-[14px] leading-snug text-zinc-700">
            We&rsquo;ll text you about this plan at the number ending in{" "}
            <span className="font-medium">{offer.phoneLast4}</span>, and
            you&rsquo;ll sign in to the group chat with it.{" "}
            <button
              type="button"
              onClick={() => setChangingPhone(true)}
              className="underline text-leaf-800"
            >
              Change
            </button>
          </p>
        ) : (
          <>
            <p className="mt-1.5 text-[14px] leading-snug text-zinc-600">
              It&rsquo;s how you sign in to the group chat and how we reach you
              on the day.
            </p>
            <input
              className={`${inputClass} mt-3`}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="(347) 555-0110"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            {offer.phoneLast4 && (
              <button
                type="button"
                onClick={() => {
                  setChangingPhone(false);
                  setPhone("");
                }}
                className="mt-2 text-[13px] underline text-zinc-500"
              >
                Keep the number ending in {offer.phoneLast4}
              </button>
            )}
          </>
        )}
        {!offer.smsConsent && (
          <label className="mt-3 flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={smsConsentTick}
              onChange={(e) => setSmsConsentTick(e.target.checked)}
              className="mt-1 h-4 w-4"
            />
            <span className="text-[14px] leading-snug text-zinc-700">
              Text me about this plan — reminders and when someone writes in
              the chat. Standard rates apply, reply STOP to stop. Otherwise
              we&rsquo;ll email.
            </span>
          </label>
        )}
      </div>

      <div className="mt-4 rounded-xl border border-zinc-200 p-4">
        <button
          type="button"
          onClick={() => setShowAgreement((v) => !v)}
          className="flex w-full items-center justify-between text-left"
        >
          <span className="text-[14px] font-medium text-leaf-900">
            Hosting agreement
          </span>
          <span className="text-[13px] text-zinc-500">
            {showAgreement ? "Hide" : "Read"}
          </span>
        </button>
        {showAgreement && (
          <p className="mt-3 max-h-72 overflow-y-auto whitespace-pre-line text-[13px] leading-relaxed text-zinc-700">
            {offer.agreement}
          </p>
        )}
        <label className="mt-3 flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => {
              setAgreed(e.target.checked);
              if (e.target.checked) setError(null);
            }}
            className="mt-1 h-4 w-4"
          />
          <span className="text-[14px] leading-snug text-zinc-700">
            I&rsquo;ve read the hosting agreement, including the venue rules,
            conduct and liability terms, and I agree to them.
          </span>
        </label>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[14px] text-red-700"
        >
          {error}
        </div>
      )}

      <div className="mt-7 space-y-3">
        <button onClick={accept} disabled={busy || !agreed} className={btnPrimary}>
          {busy ? "One moment…" : "Yes, I can host this"}
        </button>
        <button
          onClick={() => setView("declining")}
          disabled={busy}
          className={btnQuiet}
        >
          Can&rsquo;t make this one
        </button>
      </div>

      <div className="mt-6 space-y-1 text-[14px] text-zinc-500">
        {countdown && <p>This offer holds for {countdown}.</p>}
        <p>
          Questions? Email{" "}
          <a href={`mailto:${offer.contactEmail}`} className="underline">
            {offer.contactEmail}
          </a>
          .
        </p>
      </div>
    </Shell>
  );
}

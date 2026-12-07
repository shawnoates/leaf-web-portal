"use client";

import { useState } from "react";
import CrewNudgeCard from "@/components/crew/CrewNudgeCard";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Parse from "@/lib/parse-client";
import { MapPin, Calendar, X, Check, ShieldCheck, UserCheck, Star } from "lucide-react";
import HostTheNextOne from "@/components/HostTheNextOne";
import SurveyCard from "@/components/recap/SurveyCard";
import PhotoUpload from "@/components/recap/PhotoUpload";
import RecapSubmitBar, { useRecapSubmit } from "@/components/recap/RecapSubmitBar";
import CalendarPromoBanner from "@/components/CalendarPromoBanner";
import type { Photo, SurveyState, SurveyResult, PublicComment } from "@/components/recap/types";

type Attendee = {
  notificationId: string;
  name: string;
  checkedInViaMobile: boolean;
  checkedInAt: string | null;
  attendedAt: string | null;
  attendedSource: string | null;
};

type AttendeeMemoryInfo = {
  event: {
    objectId: string;
    title: string;
    description: string;
    image: string | null;
    expiryDate: string | null;
    location: { name: string; address: string } | null;
    host: { name: string } | null;
    calendarName: string | null;
  };
  calendar?: {
    objectId: string;
    shareId: string | null;
    name: string | null;
    hidePlanIdeas?: boolean;
    hideCustomPlans?: boolean;
  } | null;
  // staff_host = the assigned roster host's seat: attendance + photos,
  // no rating card (server sends survey: null), no "host the next one".
  viewerRole?: "owner" | "host" | "attendee" | "staff_host";
  // This link's seat is one /t/<id>/share will serve (Owned or StaffHost).
  // Absent from older server builds.
  hostSeat?: boolean;
  /** The roster host's seat, once the plan has started: where "I hosted this"
      (the step that releases their pay) lives, and whether it's done. Absent
      from older server builds. */
  hostConfirm?: { url: string; confirmed: boolean } | null;
  /** This seat's signed Split the Bill page. Absent from older server builds. */
  billUrl?: string;
  canMarkAttendance?: boolean;
  attendanceClosed?: boolean;
  nextPlanIdea?: {
    objectId: string;
    title: string;
    description: string;
    image: string | null;
    date: string | null;
    location: { name: string; address: string } | null;
  } | null;
  nextSeriesInstance?: {
    objectId: string;
    title: string;
    expiryDate: string | null;
  } | null;
  recap?: {
    rsvpCount: number;
    photoCount: number;
    dayOfWeek: string | null;
    timeOfDay: string | null;
    venueName: string | null;
    weeksSinceLastPlan: number | null;
  };
  attendee: { name: string };
  attendees?: Attendee[];
  photos: Photo[];
  photoCount: number;
  uploadsClosed?: boolean;
  limits: { maxBytes: number; maxPerAttendee: number; maxPerEvent: number };
  // null for anyone who ran the plan (staff seat, plan host, linked twins):
  // the server hides the card and refuses the write.
  survey?: SurveyState | null;
  // Public plan comments from everyone who rated. Absent from older builds.
  comments?: PublicComment[];
};

function formatEventDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function MemoryClient({
  notificationId,
  initialInfo,
  initialError,
}: {
  notificationId: string;
  initialInfo: AttendeeMemoryInfo | null;
  initialError?: string | null;
}) {
  const [info, setInfo] = useState<AttendeeMemoryInfo | null>(initialInfo);
  const [error, setError] = useState<string | null>(null);
  const [showHostOtp, setShowHostOtp] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const submission = useRecapSubmit();
  const router = useRouter();
  const [openingKit, setOpeningKit] = useState(false);

  // The kit only offers photos that are on the server. Photos upload as they
  // are picked, so the door to the kit waits for any still in flight (and
  // retries one that failed) before it opens. A failed upload stays here,
  // where PhotoUpload shows why.
  async function openShareKit(e: React.MouseEvent<HTMLAnchorElement>) {
    if (submission.pendingPhotos === 0) return;
    e.preventDefault();
    if (openingKit) return;
    setOpeningKit(true);
    const ok = (await submission.photosRef.current?.submit()) ?? true;
    setOpeningKit(false);
    if (ok) router.push(`/t/${notificationId}/share?from=recap`);
  }

  // A saved survey lands in the public list at once. The private host half
  // is deliberately not mirrored anywhere on the page.
  function mergeOwnComment(prev: AttendeeMemoryInfo, result: SurveyResult): PublicComment[] {
    const others = (prev.comments || []).filter((c) => !c.mine);
    if (!result.comment) return others;
    return [
      {
        objectId: result.objectId,
        name: prev.attendee.name,
        rating: result.rating,
        comment: result.comment,
        createdAt: result.updatedAt || result.submittedAt,
        mine: true,
      },
      ...others,
    ];
  }

  async function refreshInfo() {
    try {
      const fresh = (await Parse.Cloud.run("getAttendeeMemoryInfo", {
        notificationId,
      })) as AttendeeMemoryInfo;
      setInfo(fresh);
    } catch (err) {
      console.error("[MemoryClient] refresh failed:", err);
    }
  }

  async function toggleAttendance(attendee: Attendee) {
    if (attendee.checkedInViaMobile) return; // mobile check-ins are read-only
    setMarkingId(attendee.notificationId);
    setError(null);
    const nextAttended = !attendee.attendedAt;
    try {
      await Parse.Cloud.run("markAttendance", {
        notificationId,
        attendeeNotificationId: attendee.notificationId,
        attended: nextAttended,
      });
      setInfo((prev) =>
        prev && prev.attendees
          ? {
              ...prev,
              attendees: prev.attendees.map((a) =>
                a.notificationId === attendee.notificationId
                  ? {
                      ...a,
                      attendedAt: nextAttended ? new Date().toISOString() : null,
                      attendedSource: nextAttended ? "host" : null,
                    }
                  : a
              ),
            }
          : prev
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Couldn't update attendance.");
    } finally {
      setMarkingId(null);
    }
  }

  if (!info) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-8 text-center">
        <div className="max-w-sm">
          <p className="text-sm text-zinc-700 mb-2">
            We couldn&apos;t open this invitation.
          </p>
          {initialError && (
            <p className="text-xs text-zinc-500 font-mono break-words">
              {initialError}
            </p>
          )}
          <p className="text-[11px] text-zinc-400 mt-3">
            Link id: <span className="font-mono">{notificationId}</span>
          </p>
        </div>
      </div>
    );
  }

  // The bar's Submit saves a rating, or waits for / retries photos. Whoever
  // ran the plan has no rating card, and photos save on their own, so for
  // them the bar only appears while there is a photo for it to act on.
  // Otherwise it sat there disabled, asking them to rate a plan they can't.
  const showSubmitBar =
    !!info.survey?.acceptingResponses ||
    (!info.uploadsClosed &&
      (submission.pendingPhotos > 0 || submission.submitting || submission.status !== "idle"));
  // Your own photos are already in the box at the top, with their delete
  // buttons. The gallery is everyone else's, so the same pictures don't show
  // twice — when every photo is yours, there is no gallery to draw.
  const othersPhotos = info.photos.filter((p) => !p.mine);

  return (
    <div className={`max-w-2xl mx-auto px-4 py-8 sm:py-12 ${showSubmitBar ? "pb-28 sm:pb-28" : ""}`}>
      {/* Event header */}
      <div className="mb-8">
        {info.event.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={info.event.image}
            alt={info.event.title}
            className="w-full h-48 sm:h-56 object-cover rounded-xl mb-5"
          />
        )}
        <p className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-2">
          You attended
        </p>
        <h1 className="text-2xl sm:text-3xl font-light text-zinc-900 mb-3">
          {info.event.title}
        </h1>
        <div className="flex flex-col gap-1.5 text-sm text-zinc-500">
          {info.event.expiryDate && (
            <div className="flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5" />
              {formatEventDate(info.event.expiryDate)}
            </div>
          )}
          {info.event.location?.name && (
            <div className="flex items-center gap-2">
              <MapPin className="w-3.5 h-3.5" />
              {info.event.location.name}
            </div>
          )}
        </div>
      </div>

      {/* The roster host's pay is released on their offer page, not here.
          Say so first, before they add photos and mark attendance and look
          for a button that finishes it. */}
      {info.hostConfirm &&
        (info.hostConfirm.confirmed ? (
          <div className="border border-zinc-200 rounded-xl p-5 mb-6">
            <p className="text-xs font-bold uppercase tracking-widest text-zinc-500 mb-1">
              You confirmed you hosted
            </p>
            <p className="text-sm text-zinc-500">
              Nothing else to submit here. Photos and attendance save as you go.{" "}
              <a href={info.hostConfirm.url} className="underline text-zinc-700">
                See your payout
              </a>
            </p>
          </div>
        ) : (
          <div className="border border-zinc-900 rounded-xl p-5 mb-6">
            <p className="text-xs font-bold uppercase tracking-widest text-zinc-900 mb-1">
              One step left to get paid
            </p>
            <p className="text-sm text-zinc-600 mb-4">
              Photos and attendance on this page save as you go, but they
              don&apos;t confirm the plan. Add a photo on your host page and tap
              &ldquo;I hosted this&rdquo;.
            </p>
            <a
              href={info.hostConfirm.url}
              className="inline-flex items-center gap-2 bg-zinc-900 text-white px-5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest hover:bg-zinc-800 transition-colors"
            >
              Confirm you hosted
            </a>
          </div>
        ))}

      {/* Upload area — hidden once the 7-day upload window closes. Shared with
          the /me recap popup so both surfaces enforce the same limits. */}
      <PhotoUpload
        notificationId={notificationId}
        limits={info.limits}
        myPhotos={info.photos.filter((p) => p.mine)}
        uploadsClosed={!!info.uploadsClosed}
        ref={submission.photosRef}
        onPendingChange={submission.onPendingPhotosChange}
        onUploaded={(photo) =>
          setInfo((prev) =>
            prev
              ? { ...prev, photos: [photo, ...prev.photos], photoCount: prev.photoCount + 1 }
              : prev
          )
        }
        onRemoved={(photoId) =>
          setInfo((prev) =>
            prev && prev.photos.some((p) => p.objectId === photoId)
              ? {
                  ...prev,
                  photos: prev.photos.filter((p) => p.objectId !== photoId),
                  photoCount: Math.max(0, prev.photoCount - 1),
                }
              : prev
          )
        }
      />

      {/* Post-event rating — 1-5 stars + public comment on the plan, plus the
          staff-host half (stars + private note to the Leaf team) on plans
          that had one. Only shown once the event has actually ended (server
          gates with acceptingResponses) and never to whoever ran it. */}
      {info.survey?.acceptingResponses && (
        <SurveyCard
          notificationId={notificationId}
          survey={info.survey}
          attendeeName={info.attendee.name}
          ref={submission.surveyRef}
          onDirtyChange={submission.onSurveyDirtyChange}
          onSaved={(result) =>
            setInfo((prev) =>
              prev && prev.survey
                ? {
                    ...prev,
                    survey: { ...prev.survey, existing: result },
                    comments: mergeOwnComment(prev, result),
                  }
                : prev
            )
          }
        />
      )}

      {/* Split the bill (/bill/<seat>): whoever paid adds it and asks everyone
          else; a guest sees what they owe. Absent on older server builds. */}
      {info.billUrl && (
        <a
          href={info.billUrl}
          className="flex items-center justify-between gap-3 border border-zinc-200 rounded-xl p-5 mb-6 text-zinc-900 no-underline hover:border-zinc-400"
        >
          <span>
            <span className="block text-sm font-semibold">Split the bill</span>
            <span className="block text-sm text-zinc-500">Paid for the group, or owe someone? See who owes what and pay it back.</span>
          </span>
          <span aria-hidden="true" className="text-zinc-400">→</span>
        </a>
      )}

      {/* What people said — the public half of every survey on this plan.
          Rendered for every link holder, including the host and staff seat,
          since that's the whole point of a public comment. */}
      {info.comments && info.comments.length > 0 && (
        <div className="border border-zinc-200 rounded-xl p-5 mb-6">
          <h2 className="text-xs font-bold uppercase tracking-widest text-zinc-500 mb-3">
            What people said ({info.comments.length})
          </h2>
          <ul className="divide-y divide-zinc-100">
            {info.comments.map((c) => (
              <li key={c.objectId} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-sm font-medium text-zinc-900">
                    {c.name}
                    {c.mine && <span className="text-zinc-400 font-normal"> (you)</span>}
                  </span>
                  {c.rating != null && (
                    <span className="inline-flex items-center gap-0.5 text-xs text-zinc-500">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      {c.rating}
                    </span>
                  )}
                </div>
                <p className="text-sm text-zinc-700 whitespace-pre-wrap">{c.comment}</p>
              </li>
            ))}
          </ul>
        </div>
      )}


      {/* Mark Attendance — host-only. Visible when the link belongs to the host
          (viewerRole === host|owner); writes require host-phone OTP verification. */}
      {(info.viewerRole === "host" ||
        info.viewerRole === "owner" ||
        info.viewerRole === "staff_host") &&
        info.attendees && info.attendees.length > 0 && (
        <div className="border border-zinc-200 rounded-xl p-5 mb-6">
          <div className="flex items-center justify-between mb-1">
            <h2 className="text-xs font-bold uppercase tracking-widest text-zinc-500">
              Mark Attendance
            </h2>
            {(() => {
              const attended = info.attendees.filter(
                (a) => a.attendedAt || a.checkedInViaMobile
              ).length;
              return (
                <span className="text-[11px] text-zinc-400">
                  {attended}/{info.attendees.length}
                </span>
              );
            })()}
          </div>
          <p className="text-xs text-zinc-500 mb-4">
            {info.attendanceClosed
              ? "Attendance editing closed 7 days after the event. Existing marks are still counted."
              : "Check off who actually showed up. People who checked in on the Leaf app are already counted."}
          </p>

          {error && <p className="text-xs text-red-600 mb-3">{error}</p>}

          {info.attendanceClosed ? (
            <ul className="divide-y divide-zinc-100">
              {info.attendees.map((a) => {
                const isMarked = !!a.attendedAt || a.checkedInViaMobile;
                return (
                  <li
                    key={a.notificationId}
                    className="flex items-center justify-between py-2.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <UserCheck
                        className={`w-3.5 h-3.5 flex-shrink-0 ${
                          isMarked ? "text-emerald-600" : "text-zinc-300"
                        }`}
                      />
                      <span className="text-sm text-zinc-800 truncate">
                        {a.name}
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                        a.checkedInViaMobile
                          ? "text-emerald-700 bg-emerald-50"
                          : a.attendedAt
                          ? "text-emerald-700 bg-emerald-50"
                          : "text-zinc-500 bg-zinc-100"
                      }`}
                    >
                      {a.checkedInViaMobile
                        ? "Checked in"
                        : a.attendedAt
                        ? "Attended"
                        : "No-show"}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : !info.canMarkAttendance ? (
            <div className="bg-zinc-50 border border-zinc-200 rounded-lg p-4 text-center">
              <ShieldCheck className="w-5 h-5 text-zinc-400 mx-auto mb-2" />
              <p className="text-xs text-zinc-600 mb-3">
                Verify your phone to mark attendance.
              </p>
              <button
                type="button"
                onClick={() => setShowHostOtp(true)}
                className="inline-flex items-center gap-2 bg-zinc-900 text-white px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-widest hover:bg-zinc-800 transition-colors"
              >
                Verify as host
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {info.attendees.map((a) => {
                const isMarked = !!a.attendedAt || a.checkedInViaMobile;
                const isBusy = markingId === a.notificationId;
                return (
                  <li
                    key={a.notificationId}
                    className="flex items-center justify-between py-2.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <UserCheck
                        className={`w-3.5 h-3.5 flex-shrink-0 ${
                          isMarked ? "text-emerald-600" : "text-zinc-300"
                        }`}
                      />
                      <span className="text-sm text-zinc-800 truncate">
                        {a.name}
                      </span>
                      {a.checkedInViaMobile && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                          Checked in
                        </span>
                      )}
                    </div>
                    {a.checkedInViaMobile ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleAttendance(a)}
                        disabled={isBusy}
                        aria-pressed={!!a.attendedAt}
                        className={`relative w-10 h-5 rounded-full transition-colors disabled:opacity-50 ${
                          a.attendedAt ? "bg-emerald-600" : "bg-zinc-200"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 w-4 h-4 bg-white rounded-full transition-transform ${
                            a.attendedAt ? "translate-x-5" : "translate-x-0.5"
                          }`}
                        />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {showHostOtp && (
        <HostOtpModal
          onClose={() => setShowHostOtp(false)}
          onVerified={async () => {
            setShowHostOtp(false);
            await refreshInfo();
          }}
        />
      )}

      {/* Gallery: other people's photos. */}
      {othersPhotos.length > 0 ? (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-bold uppercase tracking-widest text-zinc-400">
              From everyone else ({othersPhotos.length})
            </h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {othersPhotos.map((photo) =>
              photo.url ? (
                <a
                  key={photo.objectId}
                  href={photo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block aspect-square rounded-lg overflow-hidden bg-zinc-100"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.url}
                    alt={photo.caption || `Photo by ${photo.uploaderName}`}
                    className="w-full h-full object-cover hover:opacity-90 transition-opacity"
                  />
                </a>
              ) : null
            )}
          </div>
        </div>
      ) : info.photos.length === 0 ? (
        <p className="text-center text-sm text-zinc-400 py-8">
          No photos yet. Be the first to share one.
        </p>
      ) : null}

      {/* The after-night share kit. This is the page the host already lands on
          from the recap SMS, and the kit's "pick a photo" reads the photos
          uploaded here — so this is where the door to it belongs. The kit
          itself stays on /t/<id>/share. Gated on the SEAT, not the role: an
          owner who merely attended would get a 403 from the kit. */}
      {(info.hostSeat ?? (info.viewerRole === "staff_host" || info.viewerRole === "host")) && (
        <div className="border-t border-zinc-100 mt-10 pt-8">
          <div className="rounded-2xl border border-zinc-200 p-6">
            <p className="text-xs font-bold uppercase tracking-widest text-zinc-500 mb-2">
              Show them how it went
            </p>
            <p className="text-sm text-zinc-500 mb-5 font-light">
              A photo from the night, or the card, with a caption and the link
              to your calendar, ready to post. Optional, as always.
            </p>
            <Link
              href={`/t/${notificationId}/share?from=recap`}
              onClick={openShareKit}
              aria-busy={openingKit}
              className={`inline-flex items-center gap-2 bg-zinc-900 text-white px-5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-widest hover:bg-zinc-800 transition-colors ${
                openingKit ? "opacity-60 pointer-events-none" : ""
              }`}
            >
              {openingKit ? "Uploading your photos…" : "Open the share kit"}
            </Link>
          </div>
        </div>
      )}

      {info.calendar?.objectId && (
        <CalendarPromoBanner calendarId={info.calendar.objectId} className="pt-8" />
      )}

      {/* Do this again with the people you went with: a crew. */}
      {info.viewerRole !== "staff_host" && (
        <div className="pt-8">
          <CrewNudgeCard calendarId={info.calendar?.objectId || null} calendarName={info.calendar?.name || null} notificationId={notificationId} source="recap" />
        </div>
      )}

      {/* Host the next one — prefers a real plan idea, falls back to a
          repeat of this plan when custom plans are enabled. */}
      {info.recap && info.calendar && info.viewerRole !== "staff_host" && (
        <HostTheNextOne
          viewerRole={info.viewerRole || "attendee"}
          calendar={info.calendar}
          recap={info.recap}
          event={{
            title: info.event.title,
            description: info.event.description,
            image: info.event.image,
            location: info.event.location,
          }}
          nextPlanIdea={info.nextPlanIdea || null}
          nextSeriesInstance={info.nextSeriesInstance || null}
          returnTo={`/m/${notificationId}`}
        />
      )}

      {showSubmitBar && (
        <RecapSubmitBar
          submission={submission}
          alreadyAnswered={!!info.survey?.existing}
          position="fixed"
        />
      )}
    </div>
  );
}

export function HostOtpModal({
  onClose,
  onVerified,
  title = "Verify as host",
}: {
  /** The chat's sign-in is for guests too, so it names itself differently. */
  title?: string;
  onClose: () => void;
  onVerified: () => void | Promise<void>;
}) {
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  function formatPhone(value: string) {
    // Autofill and paste hand over "+1 (555) 123-4567": drop the country
    // code first, or the first ten digits are the wrong number.
    let digits = value.replace(/\D/g, "");
    if (digits.length > 10 && digits.startsWith("1")) digits = digits.slice(1);
    digits = digits.slice(0, 10);
    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }

  async function sendCode() {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10) {
      setErr("Enter a valid 10-digit phone number.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await Parse.Cloud.run("requestOTP", { phone: `+1${digits}` });
      setStep("code");
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Couldn't send code.");
    } finally {
      setBusy(false);
    }
  }

  async function submitCode() {
    const digits = phone.replace(/\D/g, "");
    if (code.length < 4) {
      setErr("Enter the full code.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const result = (await Parse.Cloud.run("verifyOTP", {
        phone: `+1${digits}`,
        code,
      })) as { sessionToken?: string } | string;
      const sessionToken =
        typeof result === "string" ? result : result?.sessionToken;
      if (!sessionToken || !sessionToken.startsWith("r:")) {
        throw new Error(
          typeof result === "string" && result
            ? result
            : "Verification failed. Try again."
        );
      }
      await Parse.User.become(sessionToken);
      await onVerified();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Verification failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-6 relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-600"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-zinc-100 rounded-full flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-zinc-600" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
            <p className="text-xs text-zinc-500">
              {step === "phone"
                ? "Confirm the phone on your Leaf account."
                : `Sent to +1 ${phone}`}
            </p>
          </div>
        </div>

        {step === "phone" ? (
          <>
            <div className="flex items-center gap-2 mb-3">
              <span className="text-sm text-zinc-400">+1</span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(formatPhone(e.target.value))}
                placeholder="(555) 123-4567"
                className="flex-1 px-3 py-2 text-sm border border-zinc-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-zinc-300"
                autoComplete="tel-national"
                autoFocus
              />
            </div>
            {err && <p className="text-xs text-red-500 mb-2">{err}</p>}
            <button
              onClick={sendCode}
              disabled={busy}
              className="w-full py-2.5 text-sm font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-700 disabled:opacity-50 transition-colors"
            >
              {busy ? "Sending…" : "Send code"}
            </button>
          </>
        ) : (
          <>
            <input
              type="text"
              inputMode="numeric"
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="Enter code"
              className="w-full px-3 py-2 text-sm text-center tracking-widest border border-zinc-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-zinc-300 mb-3"
              autoComplete="one-time-code"
              autoFocus
            />
            {err && <p className="text-xs text-red-500 mb-2">{err}</p>}
            <button
              onClick={submitCode}
              disabled={busy}
              className="w-full py-2.5 text-sm font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-700 disabled:opacity-50 transition-colors mb-2"
            >
              {busy ? "Verifying…" : "Verify"}
            </button>
            <button
              onClick={() => {
                setStep("phone");
                setCode("");
                setErr("");
              }}
              className="w-full text-xs text-zinc-400 hover:text-zinc-600"
            >
              Use a different number
            </button>
          </>
        )}
      </div>
    </div>
  );
}

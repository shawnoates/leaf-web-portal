"use client";

/**
 * Keep or delete a calendar nobody has used, from the owner's email.
 *
 * Nothing happens on load: mail scanners open every link in a message, so both
 * answers take a tap here. The server deletes only a calendar that is still
 * empty; one with followers or plans is sent to its dashboard instead.
 */

import { useEffect, useState } from "react";
import Parse from "@/lib/parse-client";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

type Status = "loading" | "empty" | "active" | "gone" | "kept" | "deleted" | "error";

export default function CalendarCheckClient({
  calendarId,
  token,
  wantsDelete,
}: {
  calendarId: string;
  token: string;
  wantsDelete: boolean;
}) {
  const [status, setStatus] = useState<Status>(token ? "loading" : "error");
  const [name, setName] = useState("your calendar");
  const [busy, setBusy] = useState<"keep" | "delete" | null>(null);
  const [error, setError] = useState(
    token ? "" : "That link is incomplete. Try tapping it again from the original email.",
  );

  useEffect(() => {
    if (!token) return;
    let live = true;
    Parse.Cloud.run("getEmptyCalendarChoice", { calendarId, token })
      .then((r: { status: "empty" | "active" | "gone"; name?: string }) => {
        if (!live) return;
        if (r.name) setName(r.name);
        setStatus(r.status);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setError(e instanceof Error ? e.message : "Something went wrong.");
        setStatus("error");
      });
    return () => {
      live = false;
    };
  }, [calendarId, token]);

  const answer = async (choice: "keep" | "delete") => {
    setBusy(choice);
    setError("");
    try {
      const r: { status: Status } = await Parse.Cloud.run("answerEmptyCalendar", {
        calendarId,
        token,
        choice,
      });
      setStatus(r.status);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const dashboard = (label: string) => (
    <a
      href={`/dashboard/${encodeURIComponent(calendarId)}`}
      className="mt-6 block w-full rounded-lg bg-zinc-900 px-4 py-2.5 text-center text-[15px] font-medium text-white"
    >
      {label}
    </a>
  );

  if (status === "loading") {
    return (
      <Frame>
        <Loader2 className="h-6 w-6 animate-spin text-zinc-400" aria-label="Loading" />
      </Frame>
    );
  }

  if (status === "error") {
    return (
      <Frame>
        <AlertCircle className="h-6 w-6 text-red-600" />
        <Title>We couldn&rsquo;t open that link</Title>
        <Body>{error}</Body>
      </Frame>
    );
  }

  if (status === "gone" || status === "deleted") {
    return (
      <Frame>
        <CheckCircle2 className="h-6 w-6 text-emerald-600" />
        <Title>{status === "deleted" ? `${name} is deleted.` : "This calendar is already deleted."}</Title>
        <Body>You can make a new one whenever you like.</Body>
      </Frame>
    );
  }

  if (status === "kept") {
    return (
      <Frame>
        <CheckCircle2 className="h-6 w-6 text-emerald-600" />
        <Title>{name} is staying.</Title>
        <Body>We won&rsquo;t ask again. Your dashboard has plan ideas and a kit for getting your first followers.</Body>
        {dashboard("Open your dashboard")}
      </Frame>
    );
  }

  if (status === "active") {
    return (
      <Frame>
        <CheckCircle2 className="h-6 w-6 text-emerald-600" />
        <Title>{name} is in use now</Title>
        <Body>
          So we&rsquo;re leaving it as it is. If you still want to delete it, you can do that from
          your dashboard.
        </Body>
        {dashboard("Open your dashboard")}
      </Frame>
    );
  }

  const primary = "bg-zinc-900 text-white";
  const secondary = "border border-zinc-300 text-zinc-800";
  const base = "w-full rounded-lg px-4 py-2.5 text-[15px] font-medium disabled:opacity-50";
  const keep = (
    <button
      key="keep"
      onClick={() => answer("keep")}
      disabled={busy !== null}
      className={`${base} ${wantsDelete ? secondary : primary}`}
    >
      {busy === "keep" ? "One moment…" : "Keep it"}
    </button>
  );
  const remove = (
    <button
      key="delete"
      onClick={() => answer("delete")}
      disabled={busy !== null}
      className={`${base} ${wantsDelete ? "bg-red-700 text-white" : secondary}`}
    >
      {busy === "delete" ? "Deleting…" : "Delete it"}
    </button>
  );

  return (
    <Frame>
      <h1 className="text-xl font-semibold text-zinc-900">
        {wantsDelete ? `Delete ${name}?` : `Keep ${name}?`}
      </h1>
      <Body>
        {wantsDelete
          ? "This removes the calendar, its page and its plan ideas for good. It can't be undone."
          : "Nothing changes, and we won't ask again."}
      </Body>
      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[14px] text-red-700">
          {error}
        </div>
      )}
      <div className="mt-6 space-y-3">{wantsDelete ? [remove, keep] : [keep, remove]}</div>
      {!wantsDelete && (
        <p className="mt-3 text-[13px] text-zinc-500">Deleting can&rsquo;t be undone.</p>
      )}
    </Frame>
  );
}

function Title({ children }: { children: React.ReactNode }) {
  return <h1 className="mt-3 text-xl font-semibold text-zinc-900">{children}</h1>;
}

function Body({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 text-[15px] leading-relaxed text-zinc-600">{children}</p>;
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-md px-5 py-16">
      <div className="rounded-2xl border border-zinc-200 bg-white p-6">{children}</div>
    </main>
  );
}

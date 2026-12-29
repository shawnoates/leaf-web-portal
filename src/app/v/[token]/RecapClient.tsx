"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import Parse from "@/lib/parse-client";
import { CrewShell, Card, Button } from "@/components/crew/CrewShell";

type PayMethod = "venmo" | "cashapp" | "gift_card";

interface Recap {
  crew: string;
  first: string | null;
  role: "planner" | "guest";
  payCents: number;
  video: { status: string; playbackId: string | null; posterUrl: string | null; durationSec: number | null; aspectRatio: string | null };
  payMethod: PayMethod | null;
  payHandle: string | null;
  submittedAt: string | null;
  used: boolean;
  paidAt: string | null;
  locked: boolean;
  expired: boolean;
}

const CONFETTI = ["#c8f25a", "#ff7ab6", "#ff9f4a", "#7cc8ff", "#b69cff", "#f5c84b"];
const METHODS: { key: PayMethod; label: string; placeholder: string }[] = [
  { key: "venmo", label: "Venmo", placeholder: "@username" },
  { key: "cashapp", label: "Cash App", placeholder: "$cashtag" },
  { key: "gift_card", label: "Gift card", placeholder: "Email for the gift card" },
];
const METHOD_LABEL: Record<PayMethod, string> = { venmo: "Venmo", cashapp: "Cash App", gift_card: "a gift card" };

function putWithProgress(url: string, file: File, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status}).`)));
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    xhr.send(file);
  });
}

const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const clock = (s: number | null) => (s == null ? "" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

function Strip() {
  return (
    <div className="flex gap-1.5" aria-hidden>
      {CONFETTI.map((c) => (
        <span key={c} className="h-[5px] w-[22px] rounded-full" style={{ background: c }} />
      ))}
    </div>
  );
}

function Check({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-[14px] leading-snug text-fm-ink">
      <input type="checkbox" className="peer sr-only" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span
        className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[13px] font-black peer-focus-visible:ring-2 peer-focus-visible:ring-fm-accent ${
          on ? "bg-fm-accent text-fm-canvas" : "border-2 border-fm-knob"
        }`}
        aria-hidden
      >
        {on ? "✓" : ""}
      </span>
      <span>{children}</span>
    </label>
  );
}

export default function RecapClient({ token }: { token: string }) {
  const [recap, setRecap] = useState<Recap | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "uploading" | "finalizing" | "sending">("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<PayMethod>("venmo");
  const [handle, setHandle] = useState("");
  const [consentSocial, setConsentSocial] = useState(false);
  const [consentPeople, setConsentPeople] = useState(false);
  const [editing, setEditing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const filled = useRef(false);

  const load = useCallback(async () => {
    try {
      const r = (await Parse.Cloud.run("getPartyRecap", { token })) as Recap;
      setRecap(r);
      if (!filled.current && r.payMethod) {
        filled.current = true;
        setMethod(r.payMethod);
        setHandle(r.payHandle || "");
        setConsentSocial(true);
        setConsentPeople(true);
      }
    } catch (e) {
      setLoadError(errText(e, "That link is not right."));
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  // Mux takes a little while to make it playable.
  useEffect(() => {
    if (recap?.video.status !== "processing") return;
    const id = setInterval(() => void load(), 4000);
    return () => clearInterval(id);
  }, [recap?.video.status, load]);

  const onPick = async (files: FileList | null) => {
    const file = files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setError("Pick a video.");
      return;
    }
    setError(null);
    try {
      const origin = window.location.origin;
      const up = (await Parse.Cloud.run("createPartyRecapUpload", { token, origin })) as { uploadUrl: string; uploadId: string };
      setPhase("uploading");
      setProgress(0);
      await putWithProgress(up.uploadUrl, file, setProgress);
      setPhase("finalizing");
      for (let attempt = 0; ; attempt++) {
        const r = (await Parse.Cloud.run("finalizePartyRecapUpload", { token, uploadId: up.uploadId })) as { status: string; view?: Recap };
        if (r.view) {
          setRecap(r.view);
          break;
        }
        if (attempt >= 10) throw new Error("The upload is taking longer than usual. Reload this page in a minute.");
        await new Promise((res) => setTimeout(res, 1500));
      }
    } catch (e) {
      setError(errText(e, "Couldn't upload that. Try again."));
    } finally {
      setPhase("idle");
    }
  };

  const send = async () => {
    setError(null);
    setPhase("sending");
    try {
      const r = (await Parse.Cloud.run("submitPartyRecap", { token, payMethod: method, payHandle: handle, consentSocial, consentPeople })) as Recap;
      setRecap(r);
      setEditing(false);
    } catch (e) {
      setError(errText(e, "Couldn't send it. Try again."));
    } finally {
      setPhase("idle");
    }
  };

  const busy = phase !== "idle";
  const picker = (
    <input ref={fileRef} type="file" accept="video/*" className="hidden" onChange={(e) => void onPick(e.target.files)} />
  );

  if (loadError) {
    return (
      <CrewShell>
        <Card className="mt-10 text-center">
          <p className="m-0 font-fm-serif text-[30px] leading-tight">This link isn&rsquo;t working</p>
          <p className="mt-2 text-[14px] text-fm-ink-2">{loadError} Check the text Leaf sent you.</p>
        </Card>
      </CrewShell>
    );
  }
  if (!recap) {
    return (
      <CrewShell>
        <div className="flex items-center justify-center gap-2 pt-24 text-sm text-fm-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      </CrewShell>
    );
  }

  const v = recap.video;
  const hasVideo = Boolean(v.status && v.status !== "asked" && v.status !== "errored");
  const dollars = `$${Math.round(recap.payCents / 100)}`;
  const m = METHODS.find((x) => x.key === method) || METHODS[0];
  const sent = Boolean(recap.submittedAt) && !editing;

  // Leaf used it: done, nothing to change.
  if (recap.locked) {
    return (
      <CrewShell>
        <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 text-center">
          <Strip />
          <p className="m-0 font-fm-serif text-[40px] leading-none">Leaf is using your video!</p>
          <p className="m-0 max-w-[300px] text-[15px] leading-relaxed text-fm-ink-2">
            {recap.paidAt
              ? `Your ${dollars} was sent to ${recap.payHandle}${recap.payMethod === "gift_card" ? " as a gift card" : ""}. Thank you!`
              : `Your ${dollars} is on its way to ${recap.payHandle}. We'll text you when it's sent.`}
          </p>
        </div>
      </CrewShell>
    );
  }

  if (sent) {
    return (
      <CrewShell>
        <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 text-center">
          <Strip />
          <p className="m-0 font-fm-serif text-[42px] leading-none">Got it, thank you!</p>
          <p className="m-0 max-w-[300px] text-[15px] leading-relaxed text-fm-ink-2">
            We&rsquo;ll watch it this week. If we use it, the {dollars} goes to {recap.payHandle}
            {recap.payMethod ? ` on ${METHOD_LABEL[recap.payMethod]}` : ""}{" "}and we&rsquo;ll text you when it&rsquo;s sent.
          </p>
          {v.posterUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={v.posterUrl} alt="" className="mt-2 h-40 w-[107px] rounded-xl object-cover" />
          )}
          <div className="mt-2 w-full max-w-[300px]">
            <Button kind="ghost" block onClick={() => setEditing(true)}>Change my video or payout</Button>
          </div>
        </div>
      </CrewShell>
    );
  }

  if (recap.expired) {
    return (
      <CrewShell>
        <Card className="mt-10 text-center">
          <p className="m-0 font-fm-serif text-[30px] leading-tight">This link has closed</p>
          <p className="mt-2 text-[14px] text-fm-ink-2">Recap videos for {recap.crew} were due a while ago. Thanks for going!</p>
        </Card>
      </CrewShell>
    );
  }

  return (
    <CrewShell>
      {picker}
      <div className="flex flex-col gap-4">
        <Strip />
        <span className="font-fm-mono text-[11px] uppercase tracking-[0.18em]" style={{ color: "#f5c84b" }}>
          {recap.crew}
        </span>
        <h1 className="m-0 font-fm-serif text-[40px] font-normal leading-[0.98]">Send us your recap, get {dollars}</h1>
        <p className="m-0 text-[15px] leading-relaxed text-fm-ink-2">
          A 30&ndash;60 second video of the night: the toast, the cake, the dance floor. If Leaf uses it, we send you {dollars}.
        </p>

        {phase === "uploading" || phase === "finalizing" ? (
          <div className="flex h-[210px] flex-col items-center justify-center gap-3 rounded-[20px] border border-fm-line bg-fm-surface px-8">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-fm-line-dim">
              <div className="h-full bg-fm-accent transition-all" style={{ width: `${phase === "finalizing" ? 100 : progress}%` }} />
            </div>
            <span className="text-[13px] text-fm-muted">{phase === "finalizing" ? "Almost done…" : `Uploading… ${progress}%`}</span>
          </div>
        ) : !hasVideo ? (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex h-[210px] flex-col items-center justify-center gap-2 rounded-[20px] border-[1.5px] border-dashed border-fm-line bg-fm-surface"
          >
            <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-fm-accent text-fm-canvas">
              <Plus className="h-6 w-6" strokeWidth={3} />
            </span>
            <span className="text-[15px] font-bold">Choose a video</span>
            <span className="text-[12px] text-fm-muted">From your camera roll · about 60 sec</span>
          </button>
        ) : (
          <div className="flex items-center gap-3 rounded-2xl bg-fm-surface p-2.5">
            <div className="relative h-24 w-16 shrink-0 overflow-hidden rounded-[10px] bg-fm-card">
              {v.posterUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={v.posterUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center"><Loader2 className="h-4 w-4 animate-spin text-fm-muted" /></div>
              )}
              {v.durationSec != null && (
                <span className="absolute bottom-1 right-1 rounded bg-black/55 px-1 font-fm-mono text-[9px]">{clock(v.durationSec)}</span>
              )}
            </div>
            <div className="flex flex-col gap-0.5">
              <b className="text-[14px]">Your video</b>
              <span className="text-[12px] text-fm-accent">{v.status === "processing" ? "Uploaded, getting it ready" : "Uploaded"}</span>
              <button type="button" onClick={() => fileRef.current?.click()} className="text-left text-[12px] text-fm-muted underline">
                Pick a different one
              </button>
            </div>
          </div>
        )}
        {v.status === "errored" && !busy && <p className="m-0 text-[13px] text-fm-danger">That video didn&rsquo;t work. Try another one.</p>}

        {hasVideo && (
          <>
            <span className="mt-1 text-[13px] font-bold text-fm-muted">Where should we send the {dollars}?</span>
            <div className="flex gap-1 rounded-[14px] bg-[#0b1310] p-[3px]" role="radiogroup" aria-label="How to pay you">
              {METHODS.map((x) => (
                <button
                  key={x.key}
                  type="button"
                  role="radio"
                  aria-checked={method === x.key}
                  onClick={() => setMethod(x.key)}
                  className={`h-10 flex-1 rounded-[11px] text-[13px] ${method === x.key ? "bg-fm-accent font-extrabold text-fm-canvas" : "font-semibold text-fm-muted"}`}
                >
                  {x.label}
                </button>
              ))}
            </div>
            <input
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder={m.placeholder}
              type={method === "gift_card" ? "email" : "text"}
              autoCapitalize="none"
              autoCorrect="off"
              className="h-12 rounded-[14px] border-2 border-fm-line bg-fm-surface px-3.5 text-[16px] text-fm-ink outline-none placeholder:text-fm-knob focus:border-fm-accent"
            />
            <Check on={consentSocial} onChange={setConsentSocial}>Leaf can post this video on its social media and in ads.</Check>
            <Check on={consentPeople} onChange={setConsentPeople}>Everyone in it is OK with that.</Check>
          </>
        )}

        {error && <p className="m-0 text-[13px] text-fm-danger">{error}</p>}

        {hasVideo && (
          <div className="mt-2">
            <Button block disabled={busy || !handle.trim() || !consentSocial || !consentPeople} onClick={() => void send()}>
              {phase === "sending" ? "Sending…" : recap.submittedAt ? "Save changes" : "Send my recap"}
            </Button>
          </div>
        )}
        <p className="m-0 text-center text-[12px] text-fm-muted">
          One video each. Leaf picks which ones to use. Your payout details are only seen by Leaf&rsquo;s team.
        </p>
      </div>
    </CrewShell>
  );
}

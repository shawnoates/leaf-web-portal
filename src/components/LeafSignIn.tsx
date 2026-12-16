"use client";

/**
 * One way into a Leaf account, wherever someone starts: Google, an email
 * code, or a phone code. Every path ends in the same Parse session for the
 * same user, so a crew started on /friends, a calendar on the dashboard and
 * plans in the app all belong to one person.
 *
 * Google leads (one tap, and it sets up calendar availability); email and
 * phone sit underneath. `firstMethod="phone"` leads with the phone instead,
 * for flows that run on texts (a crew invite).
 */

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Mail, Phone } from "lucide-react";
import Parse from "@/lib/parse-client";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import { useEmailCodeSignIn } from "@/lib/email-code";
import { setVerifiedUserCookie } from "@/lib/verified-user";

export type SignInMethod = "google" | "email" | "phone";

/** What happened on the way in, for flows that count where people get stuck. */
export type SignInEvent =
  | "code_sent" | "code_resent" | "error"
  | `switch_${SignInMethod}` // tapped another way in
  | `with_${SignInMethod}` // got in this way
  | "phone_added" | "phone_skipped" // after email or Google, when `askPhone` asked
  | "typed_phone" // started typing a number (once)
  | "tapped_phone" // tapped the button under the number (once), sent or not
  | "bad_phone"; // tapped it with a number too short to send

/** After an email or Google sign-in with no phone on the account: ask for one. No `skip`: the phone is required. */
export type AskPhone = { title: string; note?: string; button?: string; skip?: string };

type Tone = "light" | "dark";

const STYLES: Record<Tone, { field: string; primary: string; secondary: string; link: string; label: string; muted: string; error: string; divider: string }> = {
  dark: {
    field: "h-12 w-full rounded-2xl border border-fm-line bg-fm-canvas px-4 text-base text-fm-ink placeholder:text-fm-muted focus:border-fm-accent focus:outline-none",
    primary: "flex h-12 w-full items-center justify-center gap-2 rounded-full bg-fm-accent px-6 text-[15px] font-bold text-fm-canvas transition hover:brightness-105 disabled:opacity-60",
    secondary: "flex h-12 w-full items-center justify-center gap-2 rounded-full border border-fm-line px-6 text-[15px] font-bold text-fm-ink transition hover:border-fm-ink-2 disabled:opacity-60",
    link: "inline-flex items-center gap-1.5 text-sm font-semibold text-fm-ink-2 underline-offset-4 hover:text-fm-ink hover:underline",
    label: "text-sm font-semibold text-fm-ink-2",
    muted: "text-xs leading-relaxed text-fm-muted",
    error: "text-sm text-fm-danger",
    divider: "border-fm-line-dim text-fm-muted",
  },
  light: {
    field: "h-12 w-full rounded-xl border border-zinc-300 bg-white px-4 text-base text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none",
    primary: "flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-6 text-[15px] font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60",
    secondary: "flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-zinc-300 px-6 text-[15px] font-semibold text-zinc-900 transition hover:border-zinc-900 disabled:opacity-60",
    link: "inline-flex items-center gap-1.5 text-sm font-medium text-zinc-600 underline-offset-4 hover:text-zinc-900 hover:underline",
    label: "text-sm font-medium text-zinc-700",
    muted: "text-xs leading-relaxed text-zinc-500",
    error: "text-sm text-red-600",
    divider: "border-zinc-200 text-zinc-400",
  },
};

export default function LeafSignIn({
  onSignedIn,
  tone = "light",
  firstMethod = "google",
  askName = false,
  ignoreExistingSession = true,
  phoneNote,
  phoneLead,
  knownName,
  onEvent,
  phoneButton,
  emailButton = false,
  phoneAutoFocus = false,
  phoneLabel = "Your phone",
  askPhone,
}: {
  /** Fires once there's a session, with how they got in. */
  onSignedIn: (user: Parse.User, how: SignInMethod) => void | Promise<void>;
  tone?: Tone;
  firstMethod?: SignInMethod;
  /** Ask for a name on the phone and email paths (a new account has none). */
  askName?: boolean;
  /** false: an existing session signs straight in (sign-in pages). */
  ignoreExistingSession?: boolean;
  /** Small print under the phone form (what Leaf will text them about). */
  phoneNote?: string;
  /** A line between "Your phone" and the box (e.g. why a number, not an account). */
  phoneLead?: string;
  /** The name the flow already asked for: used instead of asking again. */
  knownName?: string;
  /** Where people get stuck: a code was sent, or something failed (with the message shown). */
  onEvent?: (event: SignInEvent, message?: string) => void;
  /** The phone form's button, when "Text me a code" undersells the step (e.g. "Save my party"). */
  phoneButton?: string;
  /** Phone first: "Use email instead" as a full button under it, not a small link. */
  emailButton?: boolean;
  /** The phone box gets the cursor when the form opens (the page already asked the question). */
  phoneAutoFocus?: boolean;
  /** The phone box's label; null leaves it out (the page's heading asks for the number). */
  phoneLabel?: string | null;
  /** Ask for a phone after an email or Google sign-in (instead of the app-account check). */
  askPhone?: AskPhone;
}) {
  const st = STYLES[tone];
  const [method, setMethod] = useState<SignInMethod>(firstMethod);
  const [name, setName] = useState(knownName?.trim() || "");
  const askForName = askName && !knownName?.trim();
  const [phone, setPhone] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [phoneStep, setPhoneStep] = useState<"phone" | "code">("phone");
  // phoneAutoFocus: focus without scrolling (a page wider than the screen, e.g. Maps' font probe, would slide sideways).
  const phoneRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (phoneAutoFocus && method === "phone" && phoneStep === "phone") phoneRef.current?.focus({ preventScroll: true });
  }, [phoneAutoFocus, method, phoneStep]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const digits = phone.replace(/\D/g, "");
  const e164 = `+1${digits.slice(-10)}`;

  const nameIt = async () => {
    const me = Parse.User.current();
    if (askName && name.trim() && me && !me.get("full_name")) {
      me.set("full_name", name.trim());
      me.set("name", name.trim());
      await me.save().catch(() => {});
    }
    return me;
  };

  // How they got in before the phone step (email, or Google when `askPhone` is set).
  const [via, setVia] = useState<"email" | "google">("email");
  const finishEmail = async (how: "email" | "google" = via) => {
    const me = await nameIt();
    if (me) await onSignedIn(me, how);
  };

  // Signed in by email with no phone on the account: they may already be an
  // app user (phone sign-up), and a bare email account would be a second
  // Leaf account for the same person. Offer the phone step before finishing.
  const [linking, setLinking] = useState(false);
  const email = useEmailCodeSignIn(async (who) => {
    onEvent?.("with_email");
    setVia("email");
    if (!who.hasPhone) { setLinking(true); setPhoneStep("phone"); setPhoneCode(""); setError(""); return; }
    await finishEmail("email");
  });
  const googleIn = (u: Parse.User) => {
    onEvent?.("with_google");
    if (askPhone && !u.get("phone")) { setVia("google"); setLinking(true); setPhoneStep("phone"); setPhoneCode(""); setError(""); return; }
    void onSignedIn(u, "google");
  };

  const fail = (message: string) => { setError(message); onEvent?.("error", message); };
  // Once each: started typing a number, tapped the button under it.
  const told = useRef<Set<SignInEvent>>(new Set());
  const once = (e: SignInEvent) => { if (told.current.has(e)) return; told.current.add(e); onEvent?.(e); };

  // "Text it again" opens after a short wait, in case the first text is slow.
  const [resendIn, setResendIn] = useState(0);
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const sendPhoneCode = async (again = false) => {
    // (Not on the phone step after email or Google: they're signed in already.)
    if (!again && !linking) once("tapped_phone");
    if (askName && !linking && !name.trim()) { setError("Your name, so people know who it is."); return; }
    if (digits.length < 10) { setError("Enter a 10-digit phone number."); if (!linking) once("bad_phone"); return; }
    setBusy(true); setError("");
    try {
      await Parse.Cloud.run("requestOTP", { phone: e164 });
      setPhoneStep("code");
      setResendIn(20);
      onEvent?.(again ? "code_resent" : "code_sent");
    } catch (e) {
      fail(e instanceof Error ? e.message : "Couldn't send the code.");
    } finally { setBusy(false); }
  };

  const verifying = useRef(false);
  const verifyPhone = async (code = phoneCode) => {
    if (verifying.current) return;
    verifying.current = true;
    setBusy(true); setError("");
    try {
      const r = (await Parse.Cloud.run("verifyOTP", { phone: e164, code, name: name.trim() })) as { sessionToken?: string } | string;
      const token = typeof r === "object" && r?.sessionToken ? r.sessionToken : null;
      if (!token) { fail("That code didn't work. Check the text, or have Leaf send a new one."); return; }
      await Parse.User.become(token);
      if (name.trim()) setVerifiedUserCookie(name.trim(), phone);
      onEvent?.(linking ? "phone_added" : "with_phone");
      const me = await nameIt();
      if (me) await onSignedIn(me, "phone");
    } catch (e) {
      fail(e instanceof Error ? e.message : "Couldn't verify that code.");
    } finally { setBusy(false); verifying.current = false; }
  };
  // The whole code typed or filled in from the text: check it, no extra tap.
  const typeCode = (value: string) => {
    const code = value.replace(/\D/g, "").slice(0, 6);
    setPhoneCode(code);
    if (code.length === 6) void verifyPhone(code);
  };

  const switchTo = (m: SignInMethod) => { setMethod(m); setError(""); email.restart(); setPhoneStep("phone"); setPhoneCode(""); onEvent?.(`switch_${m}`); };
  // "Use email instead" as its own button (phone form only): the "Or" row leaves it out.
  const emailBig = emailButton && method === "phone" && phoneStep === "phone";
  const others = (["google", "email", "phone"] as SignInMethod[]).filter((m) => m !== method && !(emailBig && m === "email"));
  const otherLabel: Record<SignInMethod, React.ReactNode> = {
    google: "Continue with Google",
    email: <><Mail size={15} aria-hidden /> Use email</>,
    phone: <><Phone size={15} aria-hidden /> Use phone</>,
  };
  const nameField = askForName && (
    <div className="flex flex-col gap-2">
      <label htmlFor="signin-name" className={st.label}>Your name</label>
      <input id="signin-name" className={st.field} value={name} onChange={(e) => setName(e.target.value)} placeholder="First and last" autoComplete="name" />
    </div>
  );

  if (linking) {
    return (
      <div className="flex flex-col gap-4">
        {phoneStep === "phone" ? (
          <>
            {askPhone ? (
              <div className="flex flex-col gap-1">
                <p className={`m-0 text-[17px] font-bold ${tone === "dark" ? "text-fm-ink" : "text-zinc-900"}`}>{askPhone.title}</p>
                {askPhone.note && <p className={`m-0 ${st.label} font-normal`}>{askPhone.note}</p>}
              </div>
            ) : (
              <p className={`m-0 ${st.label}`}>Do you use the Leaf app? Confirm your phone and we&rsquo;ll bring your account together.</p>
            )}
            <div className="flex flex-col gap-2">
              <label htmlFor="signin-link-phone" className={st.label}>Your phone</label>
              <input id="signin-link-phone" className={st.field} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 123-4567" inputMode="tel" autoComplete="tel-national" />
            </div>
            <button type="button" className={st.primary} onClick={() => void sendPhoneCode()} disabled={busy}>{busy ? "Sending…" : askPhone?.button || "Text me a code"}</button>
          </>
        ) : (
          <>
            <p className={`m-0 ${st.label}`}>Enter the code we texted to ({digits.slice(-10, -7)}) {digits.slice(-7, -4)}-{digits.slice(-4)}.</p>
            <input className={`${st.field} text-center font-mono tracking-[0.4em]`} value={phoneCode} onChange={(e) => typeCode(e.target.value)} autoFocus placeholder="••••••" inputMode="numeric" autoComplete="one-time-code" aria-label="Code" />
            <button type="button" className={st.primary} onClick={() => void verifyPhone()} disabled={busy || phoneCode.length < 4}>{busy ? "Checking…" : "Continue"}</button>
            <span className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <button type="button" className={st.link} onClick={() => { setPhoneStep("phone"); setPhoneCode(""); setError(""); }}><ArrowLeft size={15} aria-hidden /> Different number</button>
              <button type="button" className={st.link} disabled={busy || resendIn > 0} onClick={() => { setPhoneCode(""); void sendPhoneCode(true); }}>
                {resendIn > 0 ? `Text it again in ${resendIn}s` : "Text it again"}
              </button>
            </span>
          </>
        )}
        {error && <p role="alert" className={`m-0 ${st.error}`}>{error}</p>}
        {!(askPhone && !askPhone.skip) && (
          <button type="button" className={`self-start ${st.link}`} disabled={busy} onClick={() => { setError(""); if (askPhone) onEvent?.("phone_skipped"); void finishEmail(); }}>{askPhone ? askPhone.skip : <>I don&rsquo;t use the app</>}</button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {method === "google" && (
        <GoogleSignInButton
          fullWidth
          ignoreExistingSession={ignoreExistingSession}
          theme={tone === "dark" ? "filled_black" : "outline"}
          onSignIn={(u) => googleIn(u as unknown as Parse.User)}
          onError={(e) => setError(e)}
        />
      )}

      {method === "email" && (
        email.step === "email" ? (
          <>
            {nameField}
            <div className="flex flex-col gap-2">
              <label htmlFor="signin-email" className={st.label}>Your email</label>
              <input id="signin-email" className={st.field} value={email.email} onChange={(e) => email.setEmail(e.target.value)} placeholder="you@example.com" inputMode="email" autoComplete="email" />
            </div>
            <button
              type="button"
              className={st.primary}
              disabled={email.busy}
              onClick={() => { if (askName && !name.trim()) { setError("Your name, so people know who it is."); return; } setError(""); void email.sendCode(); }}
            >
              {email.busy ? "Sending…" : "Email me a code"}
            </button>
          </>
        ) : (
          <>
            <p className={`m-0 ${st.label}`}>Enter the 6-digit code we sent to {email.email.trim()}.</p>
            <input className={`${st.field} text-center font-mono tracking-[0.4em]`} value={email.code} onChange={(e) => email.setCode(e.target.value)} placeholder="••••••" inputMode="numeric" autoComplete="one-time-code" aria-label="Code" />
            <button type="button" className={st.primary} disabled={email.busy} onClick={() => void email.verify()}>{email.busy ? "Checking…" : "Continue"}</button>
            <button type="button" className={`self-start ${st.link}`} onClick={email.restart}><ArrowLeft size={15} aria-hidden /> Different email</button>
          </>
        )
      )}

      {method === "phone" && (
        phoneStep === "phone" ? (
          <>
            {nameField}
            <div className="flex flex-col gap-2">
              {phoneLabel !== null ? <label htmlFor="signin-phone" className={st.label}>{phoneLabel}</label> : null}
              {phoneLead && <p id="signin-phone-lead" className={`m-0 ${st.muted}`}>{phoneLead}</p>}
              <input ref={phoneRef} id="signin-phone" aria-label={phoneLabel === null ? "Your phone" : undefined} aria-describedby={phoneLead ? "signin-phone-lead" : undefined} className={st.field} value={phone} onChange={(e) => { setPhone(e.target.value); if (e.target.value.trim()) once("typed_phone"); }} placeholder="(555) 123-4567" inputMode="tel" autoComplete="tel-national" />
            </div>
            <button type="button" className={st.primary} onClick={() => void sendPhoneCode()} disabled={busy}>{busy ? "Sending…" : phoneButton || "Text me a code"}</button>
            {phoneNote && <p className={`m-0 ${st.muted}`}>{phoneNote}</p>}
            {emailBig && <button type="button" className={st.secondary} onClick={() => switchTo("email")}><Mail size={16} aria-hidden /> Use email instead</button>}
          </>
        ) : (
          <>
            <p className={`m-0 ${st.label}`}>Enter the code we texted to ({digits.slice(-10, -7)}) {digits.slice(-7, -4)}-{digits.slice(-4)}.</p>
            <input className={`${st.field} text-center font-mono tracking-[0.4em]`} value={phoneCode} onChange={(e) => typeCode(e.target.value)} autoFocus placeholder="••••••" inputMode="numeric" autoComplete="one-time-code" aria-label="Code" />
            <button type="button" className={st.primary} onClick={() => void verifyPhone()} disabled={busy || phoneCode.length < 4}>{busy ? "Checking…" : "Continue"}</button>
            <span className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <button type="button" className={st.link} onClick={() => { setPhoneStep("phone"); setPhoneCode(""); setError(""); }}><ArrowLeft size={15} aria-hidden /> Different number</button>
              <button type="button" className={st.link} disabled={busy || resendIn > 0} onClick={() => { setPhoneCode(""); void sendPhoneCode(true); }}>
                {resendIn > 0 ? `Text it again in ${resendIn}s` : "Text it again"}
              </button>
            </span>
          </>
        )
      )}

      {(error || email.error) && <p role="alert" className={`m-0 ${st.error}`}>{error || email.error}</p>}

      <div className={`flex items-center gap-3 border-t pt-4 text-xs ${st.divider}`}>
        <span>Or</span>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {others.map((m) => (
            <button key={m} type="button" className={st.link} onClick={() => switchTo(m)}>{otherLabel[m]}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

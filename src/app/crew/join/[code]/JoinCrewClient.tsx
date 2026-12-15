"use client";

/**
 * Join a crew from its invite link. Shows the crew, signs the person in with
 * a one-time code if needed (the code they ask for is a sign-in message, not
 * a Friend Mode text), then Join — with the optional, unticked text opt-in
 * and its number on the same form (10DLC). Joining makes them a follower of
 * the crew's calendar.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import Parse from "@/lib/parse-client";
import { setVerifiedUserCookie, getVerifiedUserCookie } from "@/lib/verified-user";
import { CrewShell, Card, Button } from "@/components/crew/CrewShell";
import { FriendModeIcon } from "@/components/crew/FriendModeGlyphs";
import SeedPlaces from "@/components/crew/SeedPlaces";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import { cadenceLabel, isEvening } from "@/lib/crew";
import { track } from "@/lib/track";

type Invite = {
  name: string; ownerName: string; image: string | null; rhythmDays: number; oneTime?: boolean; usualTime?: string | null; joined: number; full: boolean;
  mine: { status: string | null; crewId: string } | null;
  // A birthday party (still a party, not yet a crew): its invite reads as the party.
  party?: PartyInvite | null;
};
type PartyInvite = {
  birthday: string | null; partySize: number | null; decider: "host" | "vote"; weekend: boolean;
  rounds: { places: string[]; placeInfo?: { name: string; url: string; photo?: string | null; category?: string | null }[]; nights: { date: string; time: string | null }[]; set: boolean; startsAt: string | { iso: string } | null; label: string | null }[];
};

const dayFmt = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const timeFmt = (t: string | null) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h)) return t;
  return ` ${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
};
const bdayFmt = (mmdd: string) => new Date(`2000-${mmdd}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" });
const firstOf = (name: string) => name.trim().split(/\s+/)[0] || name;
const iso = (v: string | { iso: string } | null) => (v ? (typeof v === "string" ? v : v.iso) : null);
// This browser's id (lib/track sets the cookie on the page's first event): keys a guest's picks before they sign in.
const browserId = () => (typeof document === "undefined" ? "" : document.cookie.match(/leaf_anon_id=([^;]+)/)?.[1] || "");

const CONFETTI = ["#c8f25a", "#f472b6", "#fb923c", "#60a5fa", "#a78bfa", "#f5c84b"];
const fullDay = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

/** The top of a party's invite, set like a printed invitation. */
type Picks = { dates: string[]; place: string | null };

/** What a guest must choose before I'm in: a night when there's more than one, a spot when there's more than one. */
export function picksNeeded(party: PartyInvite | null, picks: Picks): string | null {
  const one = party && party.rounds.length === 1 && !party.rounds[0].set ? party.rounds[0] : null;
  if (!one) return null;
  const needNight = one.nights.length > 1 && !picks.dates.length;
  const needSpot = one.places.length > 1 && !picks.place;
  return needNight && needSpot ? "Pick the nights and the spot that work for you" : needNight ? "Pick the nights that work for you" : needSpot ? "Pick the spot you'd like" : null;
}

function Invitation({ invite, party, picks, onPicks }: { invite: Invite; party: PartyInvite; picks: Picks; onPicks: (p: Picks) => void }) {
  const host = firstOf(invite.ownerName);
  const one = party.rounds.length === 1 ? party.rounds[0] : null;
  const at = one?.set ? iso(one.startsAt) : null;
  const nights = one && !one.set ? one.nights : [];
  const on = (d: string) => picks.dates.includes(d);
  // Two stages: an invite to help plan (nights/places still open), then the real invitation once it's set.
  // One night and one spot ("It's set") is settled too: Leaf locks it as soon as someone's in.
  const settled = party.rounds.length > 0 && party.rounds.every((r) => r.set || (r.nights.length === 1 && r.places.length <= 1));
  return (
    <div className="flex flex-col items-center text-center">
      <div className="mb-5 flex gap-1.5" aria-hidden>
        {CONFETTI.map((c) => <span key={c} className="h-1.5 w-6 rounded-full" style={{ background: c }} />)}
      </div>
      <span className="font-fm-mono text-[11px] uppercase tracking-[0.2em]" style={{ color: "#f5c84b" }}>{settled ? "You’re invited" : `Help plan ${host}’s birthday`}</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/birthday-cake.jpg" alt="" className="mt-5 h-24 w-24 rounded-full object-cover ring-4 ring-fm-canvas" />
      <h1 className="m-0 mt-4 font-fm-serif text-[44px] font-normal leading-[0.95]">{invite.name}</h1>
      <p className="m-0 mt-2 text-[14px] text-fm-muted">
        {settled
          ? <>Hosted by {invite.ownerName}{invite.joined > 1 ? ` · ${invite.joined} going` : ""}</>
          : <>{invite.ownerName} invited you{party.birthday ? ` · birthday ${bdayFmt(party.birthday)}` : ""}</>}
      </p>
      <div className="my-6 h-px w-16 bg-fm-line" aria-hidden />
      {at ? (
        <>
          <p className="m-0 font-fm-serif text-[26px] leading-tight">{new Date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</p>
          <p className="m-0 mt-1 text-[15px] text-fm-ink-2">{new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}{one?.places[0] ? ` · ${one.places[0]}` : ""}</p>
        </>
      ) : !settled && one ? (
        <div className="flex w-full flex-col gap-4">
          <div>
            <p className="m-0 mb-2 font-fm-mono text-[10px] uppercase tracking-[0.14em] text-fm-muted">{nights.length > 1 ? "Which nights work for you?" : "The night"}</p>
            <div className="flex justify-center gap-2">
              {nights.map((n) => {
                const d = new Date(`${n.date}T12:00:00`);
                return (
                  <button key={n.date} type="button" aria-pressed={on(n.date)} disabled={nights.length < 2}
                    onClick={() => onPicks({ ...picks, dates: on(n.date) ? picks.dates.filter((x) => x !== n.date) : [...picks.dates, n.date] })}
                    className={`relative flex w-[84px] flex-col items-center rounded-2xl py-2.5 transition ${on(n.date) ? "border-2 border-fm-accent bg-fm-card" : "border border-fm-line bg-fm-canvas"}`}>
                    {on(n.date) && <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-fm-accent text-[11px] font-bold text-fm-canvas" aria-hidden>✓</span>}
                    <span className="font-fm-mono text-[10px] uppercase tracking-[0.12em] text-fm-muted">{d.toLocaleDateString("en-US", { weekday: "short" })}</span>
                    <span className="font-fm-serif text-[30px] leading-none">{d.getDate()}</span>
                    <span className="mt-0.5 text-[11px] text-fm-ink-2">{d.toLocaleDateString("en-US", { month: "short" })}{timeFmt(n.time)}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {one.places.length > 0 && (
            <div>
              <p className="m-0 mb-2 font-fm-mono text-[10px] uppercase tracking-[0.14em] text-fm-muted">{one.places.length > 1 ? "Where would you like to go?" : "The spot"}</p>
              <div className="mx-auto flex w-full max-w-[320px] flex-col gap-2">
                {one.places.map((pl) => {
                  const info = one.placeInfo?.find((x) => x.name === pl) || { name: pl, url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pl)}`, photo: null, category: null };
                  const on = picks.place === pl;
                  return (
                    <span key={pl} className={`flex w-full items-center rounded-full transition ${on ? "border-2 border-fm-accent bg-fm-card" : "border border-fm-line bg-fm-canvas"}`}>
                      <button type="button" aria-pressed={on} disabled={one.places.length < 2}
                        onClick={() => onPicks({ ...picks, place: on ? null : pl })}
                        className={`flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-1.5 pr-2 text-left text-[14px] font-semibold ${on ? "text-fm-accent" : "text-fm-ink"}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {info.photo ? <img src={info.photo} alt="" className="h-7 w-7 rounded-full object-cover" /> : <span className="w-1.5" aria-hidden />}
                        <span className="flex min-w-0 flex-col leading-tight"><span className="truncate">{on ? "✓ " : ""}{pl}</span>{info.category && <span className="text-[11px] font-normal text-fm-muted">{info.category}</span>}</span>
                      </button>
                      {/* More about the place, without picking it. */}
                      <a href={info.url} target="_blank" rel="noreferrer" aria-label={`More about ${pl}`} className="mr-1.5 flex h-7 w-7 items-center justify-center rounded-full text-fm-muted hover:bg-fm-line-dim hover:text-fm-ink">
                        <ArrowUpRight size={14} aria-hidden />
                      </a>
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : nights.length === 1 ? (
        <>
          <p className="m-0 font-fm-serif text-[26px] leading-tight">{fullDay(nights[0].date)}</p>
          <p className="m-0 mt-1 text-[15px] text-fm-ink-2">{timeFmt(nights[0].time).trim()}{one && one.places.length ? ` · ${one.places.length > 1 ? `${one.places.length} spots to pick from` : one.places[0]}` : ""}</p>
        </>
      ) : one ? (
        <>
          <p className="m-0 font-fm-serif text-[22px] leading-snug">{nights.map((n) => dayFmt(n.date)).join("  ·  ")}</p>
          <p className="m-0 mt-1 text-[14px] text-fm-ink-2">{one.places.length > 1 ? `${one.places.length} spots to pick from` : one.places[0] || ""}</p>
        </>
      ) : (
        <div className="w-full space-y-3">
          {party.rounds.map((r, i) => (
            <div key={i}>
              {r.label && <p className="m-0 font-fm-mono text-[10px] uppercase tracking-[0.14em] text-fm-muted">{r.label}</p>}
              <p className="m-0 font-fm-serif text-[20px]">{r.nights.map((n) => dayFmt(n.date) + timeFmt(n.time)).join(" · ")}</p>
              {r.places.length > 0 && <p className="m-0 text-[13px] text-fm-ink-2">{r.places.join(" · ")}</p>}
            </div>
          ))}
        </div>
      )}
      <p className="m-0 mt-6 max-w-[320px] text-[14px] leading-relaxed text-fm-ink-2">
        {settled
          ? "Tap I’m in so you get the details and a reminder the day of."
          : party.decider === "vote" ? "Say what works for you; the most votes wins. Once it’s set, you’ll get the invitation." : `Say what works for you, and ${host} makes the final call. Once it’s set, you’ll get the invitation.`}
      </p>
    </div>
  );
}

export default function JoinCrewClient({ code }: { code: string }) {
  const router = useRouter();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [loadError, setLoadError] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [name, setName] = useState(() => getVerifiedUserCookie()?.name || "");
  const [phone, setPhone] = useState(() => getVerifiedUserCookie()?.phone || "");
  const [codeSent, setCodeSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [smsPhone, setSmsPhone] = useState("");
  // Signed in with a number on file: no need to ask for one.
  const [hasPhone, setHasPhone] = useState(false);
  const [passed, setPassed] = useState(false);
  // Signed out and tapped Join: now ask who they are (name, phone, code),
  // then join straight away. The choice comes first, sign-in second.
  const [joining, setJoining] = useState(false);
  // A party guest's choices on the invite: their first votes when they join.
  const [picks, setPicks] = useState<Picks>({ dates: [], place: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Set once they're in: the optional tap-to-add step runs before the crew
  // page so it's asked while they're still here, not buried on a later visit.
  const [joinedCrewId, setJoinedCrewId] = useState<string | null>(null);
  // A party invite: how far each guest gets, once per step per page load
  // (birthday_funnel guest_*, with the code; Analytics › Ads shows it per party).
  // Dec 13, 2026: links were opened and nobody joined, and nothing said where they stopped.
  const logged = useRef(new Set<string>());
  const guestStep = (step: string, extra: Record<string, unknown> = {}) => {
    if (!invite?.party || logged.current.has(step)) return;
    logged.current.add(step);
    track("birthday_funnel", { step, code, ...extra });
  };
  const pickParty = (p: Picks) => { guestStep("guest_pick"); setPicks(p); };
  // I'm in, before signing in: the party keeps their picks now, so the planner
  // sees what they want even if they leave at the phone step. Best effort.
  const keepPicks = () => {
    const id = browserId();
    if (!invite?.party || !id || (!picks.dates.length && !picks.place)) return;
    void Parse.Cloud.run("notePartyInterest", { code, anonId: id, picks }).catch(() => {});
  };

  const load = useCallback(async () => {
    try {
      const r = (await Parse.Cloud.run("getCrewInvite", { code })) as Invite;
      setInvite(r);
      if (r.mine?.status === "in") { router.replace(`/${r.party ? "birthday" : "crew"}/${r.mine.crewId}`); return; }
      // A party's invite lives at /birthday/join (old /crew/join links still land here).
      if (r.party && window.location.pathname.startsWith("/crew/join/")) router.replace(`/birthday/join/${code}`);
      else if (!r.party && window.location.pathname.startsWith("/birthday/join/")) router.replace(`/crew/join/${code}`);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "This invite link has expired.");
    }
  }, [code, router]);

  useEffect(() => {
    const u = Parse.User.current();
    setSignedIn(Boolean(u));
    setHasPhone(Boolean(u?.get("phone")));
    void load();
  }, [load]);

  const digits = phone.replace(/\D/g, "");
  const sendCode = async () => {
    if (digits.length < 10) { setError("Enter a 10-digit phone number."); return; }
    setBusy(true); setError("");
    try {
      await Parse.Cloud.run("requestOTP", { phone: `+1${digits.slice(-10)}` });
      setCodeSent(true);
      guestStep("guest_code_sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the code.");
      guestStep("guest_code_failed", { message: err instanceof Error ? err.message.slice(0, 120) : "otp" });
    } finally { setBusy(false); }
  };
  const verify = async () => {
    // Asked with the code, not before it: one field fewer before Leaf texts them.
    if (!name.trim()) { setError("Your name, so the group knows who joined."); return; }
    setBusy(true); setError("");
    try {
      const r = (await Parse.Cloud.run("verifyOTP", { phone: `+1${digits.slice(-10)}`, code: otp, name: name.trim() })) as { sessionToken?: string } | string;
      const token = typeof r === "object" && r?.sessionToken ? r.sessionToken : null;
      if (!token) { setError("That code didn't work. Try again."); guestStep("guest_code_bad"); return; }
      await Parse.User.become(token);
      setVerifiedUserCookie(name.trim(), phone);
      const me = Parse.User.current();
      if (me && !me.get("full_name")) { me.set("full_name", name.trim()); me.set("name", name.trim()); await me.save().catch(() => {}); }
      setSignedIn(true);
      setHasPhone(true);
      setSmsPhone(phone);
      // They already chose Join — finish it, with the number they just verified.
      if (joining) { setBusy(false); await join({ verified: true }); return; }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't verify that code.");
    } finally { setBusy(false); }
  };
  const join = async ({ verified = false }: { verified?: boolean } = {}) => {
    setBusy(true); setError("");
    try {
      // Joining turns on texts about the crew (the terms sit under the
      // button), same as the crew page's invite screen.
      const r = (await Parse.Cloud.run("joinCrewByCode", { code, sms: true, phone: verified || hasPhone ? null : smsPhone || null, anonId: browserId() || null, ...(invite?.party && (picks.dates.length || picks.place) ? { picks } : {}) })) as { crewId: string };
      // A party: straight to its page (it asks for their birthday there).
      if (invite?.party) { guestStep("guest_joined"); router.push(`/birthday/${r.crewId}`); return; }
      setJoinedCrewId(r.crewId);
      setBusy(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't join.");
      guestStep("guest_error", { message: err instanceof Error ? err.message.slice(0, 120) : "join" });
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <CrewShell>
        <Card><p className="text-[15px] text-zinc-700">{loadError}</p></Card>
      </CrewShell>
    );
  }
  if (!invite) return <CrewShell><p className="text-sm text-zinc-500">Loading…</p></CrewShell>;

  if (joinedCrewId) {
    return (
      <CrewShell>
        <Card>
          <p className="m-0 mb-4 text-[15px] text-zinc-700">You&rsquo;re in {invite.name}.</p>
          <SeedPlaces
            auth={{ crewId: joinedCrewId }}
            crewName={invite.name}
            onDone={() => router.push(`/crew/${joinedCrewId}`)}
          />
        </Card>
      </CrewShell>
    );
  }

  const party = invite.party || null;
  const smsOk = hasPhone || smsPhone.replace(/\D/g, "").length >= 10;
  const needPick = picksNeeded(party, picks);

  if (passed) {
    return (
      <CrewShell>
        <Card>
          <p className="m-0 text-[15px] text-zinc-700">No problem. Nothing&rsquo;s changed, and this link still works if you change your mind.</p>
        </Card>
      </CrewShell>
    );
  }
  return (
    <CrewShell>
      {!party && <div className="mb-5 flex items-center gap-3">
        {invite.image
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={invite.image} alt="" className="h-12 w-12 rounded-xl object-cover" />
            : <FriendModeIcon size={48} />}
        <div>
          <h1 className="text-2xl font-semibold text-leaf-900">{invite.name}</h1>
          <p className="text-[14px] text-zinc-600">
            {invite.ownerName} invited you · {cadenceLabel(invite)} · {invite.joined} in
          </p>
        </div>
      </div>}

      <Card className={party ? "relative overflow-hidden px-6 pt-7" : ""}>
        {party ? (
          <Invitation invite={invite} party={party} picks={picks} onPicks={pickParty} />
        ) : (
          <p className="text-[15px] text-zinc-700">
            Recurring plans with your crew, on your schedule. Leaf picks a place, asks everyone which dates work, and locks {isEvening(invite.usualTime ?? null) ? "the night" : "it in"}.
          </p>
        )}

        {invite.full ? (
          <p className="mt-4 text-[15px] text-zinc-700">This crew is full.</p>
        ) : !signedIn && !joining ? (
          <div className="mt-2">
            {needPick && <p className="m-0 mt-4 text-center text-[13px] font-semibold text-fm-accent">{needPick} first.</p>}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button onClick={() => { guestStep("guest_in"); setJoining(true); keepPicks(); }} disabled={Boolean(needPick)}>{party ? "I'm in" : "Join"}</Button>
              <Button kind="ghost" onClick={() => { guestStep("guest_pass"); setPassed(true); }}>{party ? "Can't make it" : "No thanks"}</Button>
            </div>
            <p className="mb-0 mt-3 text-[11px] leading-snug text-zinc-500">
              By joining, you agree to get texts about {party ? "this party" : "this crew"}&rsquo;s plans (date polls and the night&rsquo;s details). Up to 5 msgs/wk. Msg &amp; data rates may apply. Reply HELP for help, STOP to opt out.
            </p>
          </div>
        ) : !signedIn ? (
          <div className="mt-4 space-y-2">
            <p className="text-[14px] text-zinc-600">{codeSent ? "Last step: the code we just texted you, and your name." : party ? "One more step to be in: your number. Leaf texts you a code to confirm it, then the party plans." : "One more step: your number. We\u2019ll text a code to confirm it."}</p>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Your phone" inputMode="tel" autoComplete="tel" className="h-11 w-full rounded-xl border border-zinc-300 px-3 text-[16px]" disabled={codeSent} autoFocus={!codeSent} />
            {codeSent && <input value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="6-digit code" inputMode="numeric" autoComplete="one-time-code" className="h-11 w-full rounded-xl border border-zinc-300 px-3 text-[16px]" autoFocus />}
            {codeSent && <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="name" className="h-11 w-full rounded-xl border border-zinc-300 px-3 text-[16px]" />}
            <div className="flex items-center gap-3 pt-2">
              {codeSent
                ? <Button onClick={verify} disabled={busy || otp.length < 4}>{busy ? "Joining…" : party ? "I'm in" : "Join"}</Button>
                : <Button onClick={sendCode} disabled={busy}>{busy ? "Sending…" : "Text me a code"}</Button>}
              <button type="button" className="text-sm text-zinc-500 underline underline-offset-4" onClick={() => { setJoining(false); setError(""); }} disabled={busy}>Back</button>
            </div>
            <p className="mb-0 pt-1 text-[11px] leading-snug text-zinc-500">
              By joining, you agree to get texts about {party ? "this party" : "this crew"}&rsquo;s plans. Up to 5 msgs/wk. Msg &amp; data rates may apply. Reply HELP for help, STOP to opt out.
            </p>
            {!codeSent && (
              <div className="border-t border-zinc-200 pt-3">
                <p className="mb-2 mt-0 text-xs text-zinc-500">Already on Leaf? Sign in with Google instead.</p>
                {/* Same Leaf account as the app and calendars. Joining then asks for a number only if the account has none. */}
                <GoogleSignInButton
                  fullWidth
                  ignoreExistingSession
                  onSignIn={(u) => {
                    const user = u as unknown as Parse.User;
                    guestStep("guest_google");
                    setSignedIn(true);
                    setHasPhone(Boolean(user?.get?.("phone")));
                    setError("");
                    void load();
                  }}
                  onError={(e) => setError(e)}
                />
              </div>
            )}
          </div>
        ) : (
          <div className="mt-2">
            {!hasPhone && (
              <label className="mt-3 block">
                <span className="block text-xs text-zinc-500">Your mobile number. We&rsquo;ll text you {party ? "the party plans" : "the crew’s plans"}.</span>
                <input value={smsPhone} onChange={(e) => setSmsPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="(555) 555-5555" className="mt-1 h-11 w-full rounded-xl border border-zinc-300 px-3 text-[16px]" />
              </label>
            )}
            {needPick && <p className="m-0 mt-4 text-center text-[13px] font-semibold text-fm-accent">{needPick} first.</p>}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button onClick={() => { guestStep("guest_in"); void join(); }} disabled={busy || !smsOk || Boolean(needPick)}>{busy ? "Joining…" : party ? "I'm in" : "Join"}</Button>
              <Button kind="ghost" onClick={() => { guestStep("guest_pass"); setPassed(true); }} disabled={busy}>{party ? "Can't make it" : "No thanks"}</Button>
            </div>
            <p className="mb-0 mt-3 text-[11px] leading-snug text-zinc-500">
              By joining, you agree to get texts about {party ? "this party" : "this crew"}&rsquo;s plans (date polls and the night&rsquo;s details). Up to 5 msgs/wk. Msg &amp; data rates may apply. Reply HELP for help, STOP to opt out.
            </p>
          </div>
        )}
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      </Card>
    </CrewShell>
  );
}

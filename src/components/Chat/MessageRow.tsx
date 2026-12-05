"use client";

import { useState } from "react";
import { MapPin, CheckCircle2, ExternalLink, Smartphone, Loader2, CalendarDays, SmilePlus } from "lucide-react";
import { DOUBLE_CLICK_REACTION, QUICK_REACTIONS, parseReactions, reactionCounts } from "./reactions";
import type { FirMessage, UserLite } from "./types";

const APP_STORE_URL = "https://apps.apple.com/us/app/leaf-build-your-community/id1040588046";

interface Props {
  message: FirMessage;
  user?: UserLite;
  isFromCurrentUser: boolean;
  hideAvatar: boolean;
  currentUserId?: string | null;
  /** Text and photo bubbles only. Absent when this person can't post (closed chat, viewer). */
  onReact?: (emoji: string) => void;
  /** Interest groups: a confirmed member takes the booking the admin asked for. */
  onClaimBooking?: () => void;
  /** Interest groups: Going / Can't make it under the ask, for a viewer. */
  answer?: InterestAnswerProps;
  /** Interest groups: the night the ask / on / off cards are about. */
  night?: NightInfo;
  /** This person's own Split the Bill page (/bill/<their seat>), for the "ready to split" card. */
  billHref?: string | null;
}

export interface NightInfo {
  title: string | null;
  nightLabel: string | null;
  deadlineLabel: string | null;
  minConfirmed: number;
  confirmed: number;
  youreGoing: boolean;
}

export interface InterestAnswerProps {
  onAnswer: (answer: "going" | "cant_make_it") => void;
  answering: "going" | "cant_make_it" | null;
  error: string | null;
}

export default function MessageRow({
  message,
  user,
  isFromCurrentUser,
  hideAvatar,
  currentUserId,
  onReact,
  onClaimBooking,
  answer,
  night,
  billHref,
}: Props) {
  const type = message.type;

  // Interest groups (leaflets-server cloud/interest-group.js): the ask, the
  // decision, and the admin's "can one of you book it?". The Going / Snooze
  // answers live in the bar under the messages, so these are just Leaf cards.
  if ((type === "occurrenceAsk" || type === "occurrenceOn" || type === "occurrenceOff") && night?.title && night.nightLabel) {
    return <NightCardRow type={type} night={night} answer={answer} />;
  }
  if (type === "occurrenceAsk" || type === "occurrenceOn" || type === "occurrenceOff") {
    return <LeafCardRow text={message.text || ""} answer={answer} />;
  }
  if (type === "bookingAsk") {
    return <LeafCardRow text={message.text || ""} cta={onClaimBooking ? { label: "I’ll book it", onClick: onClaimBooking } : undefined} />;
  }

  if (type === "response") return <ResponseRow text={message.text || ""} />;
  if (type === "checkIn" || type === "reservation") {
    return message.text && message.text.trim()
      ? <ResponseRow text={message.text} />
      : <CheckInRow message={message} type={type} />;
  }
  if (type === "locationSuggestion") {
    return (
      <LocationSuggestionRow
        message={message}
        user={user}
        isFromCurrentUser={isFromCurrentUser}
      />
    );
  }
  if (type === "readyToSplit") return <ReadyToSplitRow billHref={billHref} />;
  // Plan-change notices ("Shawn changed the date to …") are posted by the
  // server with type "system" and carry nothing but text — iOS renders them
  // inline as a system line, so the generic "open in the app" card here was
  // hiding a message that's already fully readable on web.
  if (type === "system" && message.text && message.text.trim()) {
    return <SystemNoticeRow text={message.text} />;
  }
  if (type === "leafAddOn") return <LeafAddOnRow message={message} />;
  if (type && !["leafMessage"].includes(type)) {
    return <OpenInAppRow message={message} />;
  }
  return (
    <TextBubbleRow
      message={message}
      user={user}
      isFromCurrentUser={isFromCurrentUser}
      hideAvatar={hideAvatar}
      currentUserId={currentUserId}
      onReact={message.message_id ? onReact : undefined}
    />
  );
}

// Leaf's own mark, not an "L" initial — the initial read as a person whose
// name starts with L, which is exactly the confusion Leaf messages must avoid.
// Same asset and treatment as iOS plan chat (`leaf-icon`, 35pt, .fill, circle).
function LeafAvatar() {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/leaf-mark.png"
      alt="Leaf"
      className="w-8 h-8 rounded-full object-cover shrink-0"
    />
  );
}

// --- Default text bubble (covers leafMessage and untyped messages) ---

function TextBubbleRow({
  message,
  user,
  isFromCurrentUser,
  hideAvatar,
  currentUserId,
  onReact,
}: {
  message: FirMessage;
  user?: UserLite;
  isFromCurrentUser: boolean;
  hideAvatar: boolean;
  currentUserId?: string | null;
  onReact?: (emoji: string) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const reactions = parseReactions(message.reactions);
  const myReaction = currentUserId ? reactions[currentUserId] : undefined;
  const counts = reactionCounts(reactions);
  const isLeafAI = message.from === "leaf_ai";
  // Server-posted messages are attributed to Leaf, openly. A persona name
  // used to override this; removed 2026-09-02.
  const senderName = isLeafAI ? "Leaf" : user?.name || "";
  const text = (message.text || "").trim();

  // Server-posted messages wear Leaf's mark. This used to swap in a persona's
  // photograph, which is what made an assistant read as a person.
  const avatar = isLeafAI ? (
    <LeafAvatar />
  ) : user?.profilePictureUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={user.profilePictureUrl}
      alt={user.name}
      className="w-8 h-8 rounded-full object-cover shrink-0"
    />
  ) : (
    <div className="w-8 h-8 rounded-full bg-zinc-200 flex items-center justify-center text-zinc-600 text-xs font-bold shrink-0">
      {senderName.charAt(0).toUpperCase() || "?"}
    </div>
  );

  return (
    <div
      className={`flex items-start gap-2 ${isFromCurrentUser && !isLeafAI ? "flex-row-reverse" : "flex-row"}`}
    >
      <div className="w-8 shrink-0">{hideAvatar ? null : avatar}</div>
      <div
        className={`max-w-[75%] flex flex-col ${isFromCurrentUser && !isLeafAI ? "items-end" : "items-start"}`}
      >
        {!hideAvatar && senderName && (
          <span className="text-[11px] mb-0.5 px-1 inline-flex items-center gap-1.5">
            <span className={isLeafAI ? "text-zinc-900" : "text-zinc-400"}>{senderName}</span>
          </span>
        )}
        <div
          className={`group flex items-center gap-1 ${isFromCurrentUser && !isLeafAI ? "flex-row-reverse" : "flex-row"}`}
        >
          <div
            onDoubleClick={onReact ? () => onReact(DOUBLE_CLICK_REACTION) : undefined}
            className={`min-w-0 rounded-2xl px-3.5 py-2 text-sm ${
              isFromCurrentUser && !isLeafAI
                ? "bg-zinc-900 text-white"
                : "bg-white border border-zinc-200 text-zinc-900"
            }`}
          >
            {message.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={message.imageUrl}
                alt=""
                className="rounded-lg mb-2 max-w-full max-h-80 object-cover cursor-pointer"
                onClick={() =>
                  message.imageUrl && window.open(message.imageUrl, "_blank")
                }
              />
            )}
            {text && <Linkified text={text} />}
          </div>
          {onReact && (
            <button
              type="button"
              aria-label="Add a reaction"
              aria-expanded={pickerOpen}
              onClick={() => setPickerOpen((open) => !open)}
              className={`shrink-0 p-1 rounded-full text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${
                pickerOpen ? "opacity-100" : "opacity-0"
              }`}
            >
              <SmilePlus className="w-4 h-4" />
            </button>
          )}
        </div>
        {onReact && pickerOpen && (
          <div className="mt-1 flex gap-0.5 rounded-full border border-zinc-200 bg-white px-1.5 py-1 shadow-sm">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`React with ${emoji}`}
                aria-pressed={myReaction === emoji}
                onClick={() => {
                  onReact(emoji);
                  setPickerOpen(false);
                }}
                className={`w-8 h-8 rounded-full text-lg leading-none hover:bg-zinc-100 ${
                  myReaction === emoji ? "bg-zinc-100" : ""
                }`}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
        {counts.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {counts.map(({ emoji, count }) => (
              <button
                key={emoji}
                type="button"
                disabled={!onReact}
                aria-pressed={myReaction === emoji}
                onClick={() => onReact?.(emoji)}
                className={`rounded-full border bg-white px-2 py-0.5 text-xs text-zinc-700 ${
                  myReaction === emoji ? "border-zinc-900" : "border-zinc-200"
                } ${onReact ? "hover:bg-zinc-50" : ""}`}
              >
                {emoji}
                {count > 1 ? ` ${count}` : ""}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// --- leafAddOn: Leaf's "split something for the night" (server: crew-addons-chat.js) ---
// The item's picture, the text without its link, and a button to the crew
// page, where Add it, the picker and paying back live.

function LeafAddOnRow({ message }: { message: FirMessage }) {
  const raw = (message.text || "").trim();
  const link = raw.match(/https?:\/\/\S+$/)?.[0] || null;
  const text = (link ? raw.slice(0, -link.length) : raw).replace(/\s*(Pick one|Pay \S+ back here):?\s*$/i, "").trim();
  const href = link ? link.replace(/^https?:\/\/[^/]+/, "") || link : null;
  const cta = message.addOnState === "bought" ? "Pay back" : message.addOnState === "suggested" ? "Pick one" : "See it";
  return (
    <div className="flex items-start gap-2">
      <div className="w-8 shrink-0"><LeafAvatar /></div>
      <div className="max-w-[80%] flex flex-col items-start">
        <span className="text-[11px] mb-0.5 px-1 text-zinc-900">Leaf</span>
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white text-sm text-zinc-900">
          {message.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={message.imageUrl} alt="" className="block aspect-[4/3] w-full max-w-[320px] object-cover" />
          )}
          <div className="flex flex-col gap-2.5 px-3.5 py-3">
            <p className="m-0 leading-relaxed">{text}</p>
            {href && (
              <a href={href} className="self-start rounded-full bg-zinc-900 px-4 py-2 text-[13px] font-semibold text-white">
                {cta}
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// --- Interest-group cards: Leaf's text, optionally one action ---

function LeafCardRow({
  text,
  cta,
  answer,
}: {
  text: string;
  cta?: { label: string; onClick: () => void };
  answer?: InterestAnswerProps;
}) {
  return (
    <div className="flex items-start gap-2">
      <div className="w-8 shrink-0"><LeafAvatar /></div>
      <div className="max-w-[80%] flex flex-col items-stretch">
        <span className="text-[11px] mb-0.5 px-1 text-zinc-900">Leaf</span>
        {/* One card: Leaf's text, then (for a viewer) the answer buttons
            under a hairline. */}
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white text-sm text-zinc-900">
          <div className="flex flex-col gap-2.5 px-3.5 py-3">
            <p className="m-0 leading-relaxed whitespace-pre-wrap">{text.trim()}</p>
            {cta && (
              <button type="button" onClick={cta.onClick} className="self-start rounded-full bg-zinc-900 px-4 py-2 text-[13px] font-semibold text-white">
                {cta.label}
              </button>
            )}
          </div>
          {answer && (
            <div className="flex flex-col items-center gap-2 border-t border-zinc-100 px-3.5 py-3">
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => answer.onAnswer("going")}
                  disabled={answer.answering !== null}
                  className="min-w-[132px] rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                >
                  {answer.answering === "going" ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Going"}
                </button>
                <button
                  type="button"
                  onClick={() => answer.onAnswer("cant_make_it")}
                  disabled={answer.answering !== null}
                  className="min-w-[132px] rounded-full border border-zinc-200 bg-white px-5 py-2.5 text-sm font-medium text-zinc-900 disabled:opacity-50"
                >
                  {answer.answering === "cant_make_it" ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Can’t make it"}
                </button>
              </div>
              {answer.error && <p className="text-xs text-rose-600">{answer.error}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// --- Interest-group night card: the plan as an invitation, answer below ---

function NightCardRow({ type, night, answer }: { type: string; night: NightInfo; answer?: InterestAnswerProps }) {
  const eyebrow =
    type === "occurrenceOn" ? "It’s on" : type === "occurrenceOff" ? "Called off" : "Are you going?";
  const fine =
    type === "occurrenceOn"
      ? `${night.confirmed} going · you can still say Going until it starts`
      : type === "occurrenceOff"
        ? "Not enough people said they were going"
        : `Needs ${night.minConfirmed}${night.deadlineLabel ? ` · RSVP by ${night.deadlineLabel}` : ""}`;
  return (
    <div className="flex items-start gap-2">
      <div className="w-8 shrink-0"><LeafAvatar /></div>
      <div className="w-full max-w-[360px] flex flex-col items-stretch">
        <span className="text-[11px] mb-0.5 px-1 text-zinc-900">Leaf</span>
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
          <div className="px-4 pt-4 pb-3.5">
            <p className={`m-0 text-[11px] font-semibold uppercase tracking-wider ${type === "occurrenceOff" ? "text-zinc-400" : "text-emerald-700"}`}>
              {eyebrow}
            </p>
            <p className="m-0 mt-1 text-base font-semibold leading-snug text-zinc-900">{night.title}</p>
            <p className="m-0 mt-1.5 flex items-center gap-1.5 text-sm text-zinc-600">
              <CalendarDays className="w-4 h-4 text-zinc-400" />
              {night.nightLabel}
            </p>
            <p className="m-0 mt-2 text-xs text-zinc-500">{fine}</p>
          </div>
          {answer ? (
            <div className="border-t border-zinc-100 bg-zinc-50/60 px-3 py-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => answer.onAnswer("going")}
                  disabled={answer.answering !== null}
                  className="h-10 rounded-xl bg-zinc-900 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {answer.answering === "going" ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Going"}
                </button>
                <button
                  type="button"
                  onClick={() => answer.onAnswer("cant_make_it")}
                  disabled={answer.answering !== null}
                  className="h-10 rounded-xl border border-zinc-200 bg-white text-sm font-medium text-zinc-900 transition-colors hover:bg-zinc-50 disabled:opacity-50"
                >
                  {answer.answering === "cant_make_it" ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Can’t make it"}
                </button>
              </div>
              {answer.error && <p className="m-0 mt-2 text-center text-xs text-rose-600">{answer.error}</p>}
            </div>
          ) : night.youreGoing && type !== "occurrenceOff" ? (
            <div className="flex items-center gap-1.5 border-t border-zinc-100 bg-emerald-50/60 px-4 py-2.5 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="w-4 h-4" /> You&rsquo;re going
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// --- response: short RSVP-style colored text (no bubble) ---

function ResponseRow({ text }: { text: string }) {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  const positive =
    lower.includes("going") ||
    lower.includes("yes") ||
    lower.includes("in") ||
    lower.includes("checked in");
  const negative =
    lower.includes("not going") || lower.includes("no") || lower.includes("out");

  const color = negative
    ? "text-rose-600"
    : positive
      ? "text-emerald-600"
      : "text-zinc-500";

  return (
    <div className="flex justify-center py-1">
      <span className={`text-xs font-medium ${color}`}>{trimmed}</span>
    </div>
  );
}

// --- system: plan-change notices, centered and muted ---

function SystemNoticeRow({ text }: { text: string }) {
  return (
    <div className="flex justify-center py-1.5">
      <span className="max-w-[80%] text-center text-xs text-zinc-500 whitespace-pre-wrap break-words">
        {text.trim()}
      </span>
    </div>
  );
}

// --- checkIn / reservation: icon + location name ---

function CheckInRow({
  message,
  type,
}: {
  message: FirMessage;
  type: "checkIn" | "reservation";
}) {
  const label = type === "reservation" ? "Reservation" : "Check In";
  return (
    <div className="flex justify-center py-2">
      <div className="inline-flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-700 px-3 py-1.5 rounded-full text-xs">
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span className="font-medium">{label}</span>
        {message.locationId && (
          <span className="text-emerald-600/70">·</span>
        )}
      </div>
    </div>
  );
}

// --- locationSuggestion: image card with name and address ---

function LocationSuggestionRow({
  message,
  user,
  isFromCurrentUser,
}: {
  message: FirMessage;
  user?: UserLite;
  isFromCurrentUser: boolean;
}) {
  const isLeafAI = message.from === "leaf_ai";
  return (
    <div
      className={`flex items-start gap-2 ${isFromCurrentUser && !isLeafAI ? "flex-row-reverse" : "flex-row"}`}
    >
      <div className="w-8 shrink-0">
        {isLeafAI ? (
          <LeafAvatar />
        ) : user?.profilePictureUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={user.profilePictureUrl}
            alt={user.name}
            className="w-8 h-8 rounded-full object-cover"
          />
        ) : (
          <div className="w-8 h-8 rounded-full bg-zinc-200 flex items-center justify-center text-zinc-600 text-xs font-bold">
            {user?.name?.charAt(0).toUpperCase() || "?"}
          </div>
        )}
      </div>
      <div className="max-w-[75%] bg-white border border-zinc-200 rounded-2xl overflow-hidden">
        {message.suggestedLocationImageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={message.suggestedLocationImageUrl}
            alt={message.suggestedLocationName || ""}
            className="w-full h-32 object-cover"
          />
        )}
        <div className="p-3 space-y-1.5">
          <div className="flex items-start gap-2">
            <MapPin className="w-4 h-4 mt-0.5 text-zinc-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">
                {message.suggestedLocationName || "Location"}
              </p>
              {message.suggestedLocationAddress && (
                <p className="text-xs text-zinc-500 truncate">
                  {message.suggestedLocationAddress}
                </p>
              )}
            </div>
          </div>
          {message.text && message.text.trim() && (
            <p className="text-xs text-zinc-700 pt-1.5 border-t border-zinc-100">
              {message.text.trim()}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

// --- readyToSplit: the bill is in (posted by the app, or by the server when
// it's started on the web). Opens this person's own bill page, which shows
// what they owe and how to pay it back; without a seat to open, the app. ---

function ReadyToSplitRow({ billHref }: { billHref?: string | null }) {
  return (
    <div className="flex justify-center py-2">
      <div className="max-w-md w-full bg-gradient-to-br from-emerald-50 to-emerald-100/50 border border-emerald-200 rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center text-lg">
            $
          </div>
          <div>
            <p className="text-sm font-medium text-zinc-900">
              The bill is ready to split
            </p>
            <p className="text-xs text-zinc-600">
              {billHref ? "See your share and settle up" : "Settle up in the Leaf app"}
            </p>
          </div>
        </div>
        <a
          href={billHref || APP_STORE_URL}
          className="flex items-center justify-center gap-2 w-full bg-zinc-900 text-white py-2.5 text-xs uppercase tracking-wider font-bold rounded-lg hover:opacity-90"
        >
          {!billHref && <Smartphone className="w-4 h-4" />}
          {billHref ? "See the bill" : "Split the bill in the app"}
        </a>
      </div>
    </div>
  );
}

// --- Generic "Open in app" fallback for unsupported message types ---

function OpenInAppRow({ message }: { message: FirMessage }) {
  const copy = fallbackCopyForType(message.type);
  const preview = (message.text || "").trim().slice(0, 120);
  return (
    <div className="flex justify-center py-2">
      <div className="max-w-md w-full bg-white border border-zinc-200 rounded-2xl p-4 space-y-3">
        <div className="flex items-start gap-3">
          <ExternalLink className="w-4 h-4 mt-0.5 text-zinc-400 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-zinc-900">{copy.title}</p>
            {preview && (
              <p className="text-xs text-zinc-500 mt-1 line-clamp-2">{preview}</p>
            )}
          </div>
        </div>
        <a
          href={APP_STORE_URL}
          className="flex items-center justify-center gap-2 w-full border border-zinc-200 py-2 text-xs uppercase tracking-wider font-bold rounded-lg hover:bg-zinc-50"
        >
          <Smartphone className="w-3.5 h-3.5" />
          {copy.cta}
        </a>
      </div>
    </div>
  );
}

function fallbackCopyForType(type?: string): { title: string; cta: string } {
  switch (type) {
    case "poll":
      return { title: "There's a poll to vote on", cta: "Vote in the app" };
    case "hangoutSuggestion":
      return {
        title: "Vote on the next hangout",
        cta: "Open in the app",
      };
    case "note":
      return { title: "Someone shared a location note", cta: "Open in the app" };
    case "weeklySuggestionCarousel":
      return { title: "This week's picks", cta: "See picks in the app" };
    case "importedPlanShare":
      return { title: "A plan was shared", cta: "Watch in the app" };
    case "bountyShare":
    case "bounty":
      return { title: "A new plan idea — host it", cta: "Host in the app" };
    case "recommendationShare":
      return { title: "A recommendation was shared", cta: "Open in the app" };
    case "planShared":
    case "planConfirmation":
      return { title: "A plan was shared", cta: "Open in the app" };
    case "leafAIResponse":
      return { title: "Leaf AI sent a message", cta: "Open in the app" };
    default:
      return { title: "Message available in the app", cta: "Open in the app" };
  }
}

// --- Linkify URLs in text content ---

function Linkified({ text }: { text: string }) {
  const parts: Array<string | { url: string }> = [];
  const urlPattern = /(https?:\/\/[^\s]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = urlPattern.exec(text)) !== null) {
    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
    parts.push({ url: match[0] });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));

  return (
    <span className="whitespace-pre-wrap break-words">
      {parts.map((p, i) =>
        typeof p === "string" ? (
          <span key={i}>{p}</span>
        ) : (
          <a
            key={i}
            href={p.url}
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:opacity-80"
          >
            {p.url}
          </a>
        )
      )}
    </span>
  );
}

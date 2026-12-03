"use client";

/**
 * The Club Neighbor price on a merchant-hosted ("Only on Leaf") ticketed
 * night, on the calendar page: its plan card and its detail popup.
 *
 * Shown only when the server sends `clubNeighbor` for the calendar, which an
 * admin switches on per calendar and which is off until members' tickets
 * really are free (leaflets-server cloud/deals-offer.js). A member sees the
 * ticket price crossed out; everyone else sees it beside "Free with Club
 * Neighbor", with a line saying what they'd save tonight and a "Learn more" link
 * that opens the Club Neighbor popup.
 */

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Tag, Ticket, Wallet } from "lucide-react";
import Parse from "@/lib/parse-client";
import PaidRsvp from "@/components/PaidRsvp";

const GREEN = "#253a33";

// `total` is what everyone else pays (ticket plus booking fee). A member's
// ticket is free but the booking fee is still theirs, so what membership saves
// is `ticket` (the price alone) and what a member pays is `fee`.
type MemberPrice = { ticket?: string | null; fee?: string | null };
function SaveLine({ total, ticket, fee, member, poolSpent, onJoin, className = "" }: { total: string; member: boolean; poolSpent?: boolean; onJoin: () => void; className?: string } & MemberPrice) {
  const saves = ticket || total;
  // A member the month's budget can't cover, whether it is used up or this
  // ticket simply costs more than what's left: the ticket is the normal
  // price, and the page says so instead of promising a free one.
  if (poolSpent) {
    return (
      <p className={`m-0 text-sm leading-snug text-zinc-600 ${className}`}>
        <span className="font-semibold text-zinc-900">Not covered this month.</span> Club Neighbor&rsquo;s free spots for the month can&rsquo;t cover this one, so it&rsquo;s the normal price.
      </p>
    );
  }
  if (member) {
    return (
      <p className={`m-0 text-sm leading-snug text-zinc-600 ${className}`}>
        <span className="font-semibold text-zinc-900">You save {saves} on this night.</span> Your ticket is included with Club Neighbor{fee ? <>; you pay only the {fee} booking fee</> : null}.
      </p>
    );
  }
  return (
    <p className={`m-0 text-sm leading-snug text-zinc-600 ${className}`}>
      <span className="font-semibold text-zinc-900">Save {saves} on this night</span> with Club Neighbor, $8.25 a month{fee ? <>: members pay only the {fee} booking fee</> : null}. 30-day money-back guarantee.{" "}
      <button
        type="button"
        onClick={onJoin}
        className="inline cursor-pointer border-0 bg-transparent p-0 text-sm font-semibold underline underline-offset-4 hover:opacity-80"
        style={{ color: GREEN }}
      >
        Learn more
      </button>
    </p>
  );
}

/** The plan card: the price row, the Club Neighbor row under it, then the save line. */
export function ClubNeighborCardPrice({ total, ticket, fee, member, poolSpent, onJoin }: { total: string; member: boolean; poolSpent?: boolean; onJoin: () => void } & MemberPrice) {
  return (
    <div className="-mt-3 flex flex-col gap-2.5">
      <p className={`m-0 flex items-center gap-3 text-xs font-bold uppercase tracking-widest ${member ? "text-zinc-500" : "text-zinc-900"}`}>
        <span className="flex w-8 justify-center"><Wallet className="h-3.5 w-3.5" aria-hidden /></span>
        {member ? <s>{total} a ticket</s> : <>{total} a ticket</>}
      </p>
      {!poolSpent && (
        <p className="m-0 flex items-center gap-3 text-xs font-bold uppercase tracking-widest" style={{ color: GREEN }}>
          <span className="flex w-8 justify-center"><Tag className="h-3.5 w-3.5" aria-hidden /></span>
          Free with Club Neighbor
        </p>
      )}
      <SaveLine total={total} ticket={ticket} fee={fee} member={member} poolSpent={poolSpent} onJoin={onJoin} className="mt-1.5 border-t border-zinc-200 pt-3.5" />
    </div>
  );
}

/** The detail popup's date row: the price item and the Club Neighbor item beside it. */
export function ClubNeighborModalPrice({ total, member, poolSpent }: { total: string; member: boolean; poolSpent?: boolean }) {
  return (
    <>
      <span className={`flex items-center gap-2 whitespace-nowrap font-normal ${member ? "text-zinc-500" : "text-zinc-900"}`}>
        <Wallet className="h-4 w-4 flex-shrink-0" aria-hidden />
        {member ? <s>{total} a ticket</s> : <>{total} a ticket</>}
      </span>
      {!poolSpent && (
        <span className="flex items-center gap-2 whitespace-nowrap font-semibold" style={{ color: GREEN }}>
          <Tag className="h-4 w-4 flex-shrink-0" aria-hidden />
          Free with Club Neighbor
        </span>
      )}
    </>
  );
}

/** The detail popup's pinned footer: what they'd save, above the ticket button. */
export function ClubNeighborModalSaveLine({ total, ticket, fee, member, poolSpent, onJoin }: { total: string; member: boolean; poolSpent?: boolean; onJoin: () => void } & MemberPrice) {
  return <SaveLine total={total} ticket={ticket} fee={fee} member={member} poolSpent={poolSpent} onJoin={onJoin} className="mb-3.5" />;
}

type OutingInfo = {
  isFree: boolean;
  priceCents: number | null;
  url: string | null;
  sourceLabel: string;
  seats: number;
  seatsLeft: number;
  seatsBought: boolean;
  claimed: boolean;
  // Sold through Leaf: the page's own ticket button does the buying.
  soldViaLeaf?: boolean;
  leafPriceCents?: number | null;
  bookingFeeCents?: number | null;
  salesCloseAt?: string | null;
  salesClosedWhy?: "closed" | "sold_out" | null;
  // Leaf's tickets are for members only (free); everyone else pays the organizer.
  membersOnly?: boolean;
  /** 'visit': a museum or cinema, which sells its own tickets; there is no organizer. */
  kind?: "event" | "visit";
  /** The viewer already holds their member ticket. */
  hasTicket?: boolean;
};
type OutingAnswer = { outing?: OutingInfo | null; isMember?: boolean; member?: boolean; poolSpent?: boolean; memberFeeCents?: number; join?: { priceText?: string | null } | null };
// memberFeeCents: the booking fee a covered member pays; their ticket is free.
type OutingState = { outing: OutingInfo; isMember: boolean; covered: boolean; poolSpent: boolean; memberFeeCents: number; joinPrice: string | null };
const outingState = (r: OutingAnswer | null | undefined): OutingState | null =>
  r?.outing ? { outing: r.outing, isMember: r.isMember === true, covered: r.member === true, poolSpent: r.poolSpent === true, memberFeeCents: r.memberFeeCents || 0, joinPrice: r.join?.priceText || null } : null;
/**
 * An outing's description without the "A Club Neighbor outing. Tickets are
 * sold…" line the server writes into it: the outing's box says all of that.
 * The "Details: <link>" that ends the line stays.
 */
export function outingAbout(description: string): string {
  return description.replace(/A Club Neighbor outing\.[^\n]*?(?=Details: |\n|$)/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

/**
 * A Club Neighbor outing: an outside event Leaf found for members and an
 * admin approved (leaflets-server cloud/club-neighbor-outings.js). Asks the
 * server what this viewer can do and shows it:
 *   - a free event: anyone RSVPs as usual;
 *   - a paid one Leaf bought seats for: a member claims a seat free until
 *     they run out; everyone else gets the price and the link to buy;
 *   - a members-only one: a member checks out here for the booking fee;
 *     everyone else joins the plan (`joined`), then buys from the seller.
 * Renders nothing for any other plan, so a page can mount it for every plan.
 * `hideLink`: the plan already shows its own event link, so the box doesn't repeat it.
 */
export function ClubNeighborOutingBox({ planId, onClaimed, joined = false, buyHref, onJoinClub, hideLink = false, className = "" }: { planId: string; onClaimed?: () => void; /** The viewer has said they're coming: a non-member's next step is buying their ticket. */ joined?: boolean; /** Where "Buy tickets" goes, when not straight to the seller's page. */ buyHref?: string | null; /** Opens the page's Club Neighbor popup. */ onJoinClub?: () => void; hideLink?: boolean; className?: string }) {
  // Sign in, then back here to claim the seat.
  const pathname = usePathname();
  const signInHref = `/sign-in?next=${encodeURIComponent(pathname || "/me")}`;
  const [info, setInfo] = useState<OutingState | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setInfo(outingState((await Parse.Cloud.run("getClubNeighborForPlan", { planId })) as OutingAnswer));
    } catch {
      setInfo(null);
    }
  }, [planId]);
  useEffect(() => {
    let cancelled = false;
    Parse.Cloud.run("getClubNeighborForPlan", { planId })
      .then((r: OutingAnswer) => {
        if (!cancelled) setInfo(outingState(r));
      })
      .catch(() => { /* not an outing, as far as this page knows */ });
    return () => { cancelled = true; };
  }, [planId]);

  if (!info) return null;
  const { outing, isMember, covered, poolSpent, memberFeeCents, joinPrice } = info;
  const memberFee = memberFeeCents > 0 ? dollars(memberFeeCents) : null;
  const me = Parse.User.current();
  const price = outing.priceCents != null ? `$${(outing.priceCents / 100).toFixed(outing.priceCents % 100 ? 2 : 0)}` : null;
  const signedIn = !!Parse.User.current();
  // Who sells everyone else's tickets: a venue itself, or an event's organizer.
  const visit = outing.kind === "visit";
  const fromSeller = visit ? "at the venue" : "from the organizer";

  async function claim() {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const r = (await Parse.Cloud.run("claimClubNeighborSeat", { planId })) as { claimed: boolean; reason?: string };
      if (!r.claimed) setNote("The last free seat was just taken.");
      await load();
      if (r.claimed) onClaimed?.();
    } catch (e) {
      setNote(e instanceof Error && e.message ? e.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // Kept for a server that still hands a covered member their ticket outright.
  async function getFreeTicket() {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const r = (await Parse.Cloud.run("createPlanTicketOrder", { planId })) as { state?: string; covered?: boolean };
      if (r.state === "sold_out") setNote("Every seat is taken.");
      else if (r.state !== "attending") setNote("That didn't go through. Try again.");
      await load();
      if (r.state === "attending") onClaimed?.();
    } catch (e) {
      setNote(e instanceof Error && e.message ? e.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const link = outing.url ? (
    <a href={outing.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium underline underline-offset-4 sm:min-h-0" style={{ color: GREEN }}>
      {outing.isFree ? `Details on ${outing.sourceLabel}` : `Tickets on ${outing.sourceLabel}`} <ArrowUpRight className="h-4 w-4" aria-hidden />
    </a>
  ) : null;

  const heading = (
    <p className="m-0 flex items-center gap-2 text-sm font-semibold text-zinc-900">
      <Ticket className="h-4 w-4" style={{ color: GREEN }} aria-hidden /> Club Neighbor outing
    </p>
  );
  // A members-only outing with tickets still open draws its own card.
  let card: React.ReactNode = null;
  let body: React.ReactNode = null;
  if (outing.soldViaLeaf && outing.membersOnly) {
    // Everyone else pays the organizer; a member checks out here for nothing.
    const cost = dollars(outing.leafPriceCents || 0);
    const closes = outing.salesCloseAt
      ? new Date(outing.salesCloseAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
      : null;
    if (outing.hasTicket) {
      body = <p className="m-0 text-sm text-zinc-600"><span className="font-semibold text-zinc-900">You have a ticket.</span> Leaf buys your seat, and your host will get it to you before the day.</p>;
    } else if (outing.salesClosedWhy) {
      body = (
        <p className="m-0 text-sm text-zinc-600">
          <span className="font-semibold text-zinc-900">{outing.salesClosedWhy === "sold_out" ? "This event has sold out." : "Members\u2019 free tickets have closed."}</span>{" "}
          {outing.salesClosedWhy === "sold_out" ? "" : `Tickets are ${cost} each ${fromSeller}.`}
        </p>
      );
    } else if (covered) {
      // A member: what they pay, large; the ticket's price crossed out beside it.
      card = (
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-3">
            {heading}
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium" style={{ color: GREEN }}>Member</span>
          </div>
          {/* Going from a plain RSVP, with no ticket behind it: say so, since the page already calls them attending. */}
          {joined && <p className="m-0 text-sm text-zinc-600"><span className="font-semibold text-zinc-900">You&rsquo;re in, but you don&rsquo;t have your ticket yet.</span> Get it here so Leaf buys your seat.</p>}
          <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-3xl font-semibold leading-none text-zinc-900">{memberFee || "Free"}</span>
            <s className="text-sm text-zinc-500">{cost}</s>
            <span className="text-sm text-zinc-600">Your ticket is free.{memberFee ? " Booking fee only." : ""}</span>
          </p>
          {memberFee && me ? (
            // The fee is a card charge, so this is the same checkout any ticket uses.
            <PaidRsvp
              planId={planId}
              sessionToken={me.getSessionToken()}
              name={me.get("name") || "Club Neighbor member"}
              priceCents={outing.leafPriceCents || 0}
              feeCents={memberFeeCents}
              brandColor={GREEN}
              free
              label={joined ? "Get my ticket" : "Get my spot"}
              onPaid={() => { void load(); onClaimed?.(); }}
            />
          ) : (
            <button
              type="button"
              onClick={getFreeTicket}
              disabled={busy}
              className="w-full rounded-xl py-3.5 text-[15px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: GREEN }}
            >
              {busy ? "One moment…" : joined ? "Get my ticket" : "Get my spot"}
            </button>
          )}
          {closes && <p className="m-0 text-center text-xs text-zinc-500">Member tickets close {closes}</p>}
          {note && <p role="status" className="m-0 text-sm text-zinc-700">{note}</p>}
        </div>
      );
    } else {
      // Everyone else joins the plan first, then buys their ticket from the
      // seller. Membership is the offer underneath.
      const href = buyHref || outing.url;
      card = (
        <>
          <div className="flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between gap-3">
              {heading}
              {joined && <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium" style={{ color: GREEN }}>You&rsquo;re in</span>}
            </div>
            <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-3xl font-semibold leading-none text-zinc-900">{cost}</span>
              <span className="text-sm text-zinc-600">{joined ? `Next, buy your ticket ${fromSeller}.` : `Tickets are sold ${fromSeller}.`}</span>
            </p>
            {isMember && <p className="m-0 text-sm text-zinc-600"><span className="font-semibold text-zinc-900">Not covered by Club Neighbor this month,</span> so this one is the normal price.</p>}
            {joined && href ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-[15px] font-semibold text-white transition-opacity hover:opacity-90"
                style={{ backgroundColor: GREEN }}
              >
                Buy tickets on {outing.sourceLabel} <ArrowUpRight className="h-4 w-4" aria-hidden />
              </a>
            ) : !joined ? (
              <p className="m-0 text-xs text-zinc-500">Join the plan first, then buy your ticket.</p>
            ) : null}
          </div>
          {!isMember && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 bg-emerald-50/70 px-5 py-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-semibold" style={{ color: GREEN }}>Free with Club Neighbor</span>
                <span className="text-sm text-zinc-600">
                  Members pay {memberFee ? `only a ${memberFee} booking fee` : "nothing"}.{joinPrice ? ` ${joinPrice.replace(/^./, (c) => c.toUpperCase())}.` : ""}
                  {!signedIn && <> Already a member? <a href={signInHref} className="underline underline-offset-4" style={{ color: GREEN }}>Sign in</a>.</>}
                </span>
              </div>
              {onJoinClub && (
                <button
                  type="button"
                  onClick={onJoinClub}
                  className="min-h-11 whitespace-nowrap rounded-xl border bg-transparent px-4 text-sm font-semibold transition-colors hover:bg-white"
                  style={{ color: GREEN, borderColor: GREEN }}
                >
                  Join Club Neighbor
                </button>
              )}
            </div>
          )}
        </>
      );
    }
  } else if (outing.soldViaLeaf) {
    // Sold through Leaf: the ticket button on the page does the buying, so
    // this only says what it costs this person and when sales stop.
    const cost = dollars(outing.leafPriceCents || 0);
    const fee = outing.bookingFeeCents ? `, plus a ${dollars(outing.bookingFeeCents)} booking fee` : "";
    const closes = outing.salesCloseAt
      ? new Date(outing.salesCloseAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
      : null;
    if (outing.salesClosedWhy === "sold_out") {
      body = <p className="m-0 text-sm text-zinc-600"><span className="font-semibold text-zinc-900">This event has sold out,</span> so tickets here are closed. If you have one, your host will get it to you before the day.</p>;
    } else if (outing.salesClosedWhy) {
      body = <p className="m-0 text-sm text-zinc-600"><span className="font-semibold text-zinc-900">Ticket sales have closed.</span> If you have one, your host will get it to you before the day.</p>;
    } else {
      body = (
        <p className="m-0 text-sm text-zinc-600">
          <span className="font-semibold text-zinc-900">
            {covered ? `Your ticket is free with Club Neighbor${memberFee ? `; you pay only the ${memberFee} booking fee` : ""}.` : poolSpent ? "Not covered by Club Neighbor this month." : `${cost} a ticket${fee}.`}
          </span>{" "}
          {poolSpent && <>This one is {cost}{fee}. </>}
          Get your ticket here and Leaf {outing.isFree ? "books" : "buys"} the group&rsquo;s seats together{closes ? <> when sales close on {closes}</> : null}.
          {!isMember && <> Free for Club Neighbor members.</>}
        </p>
      );
    }
  } else if (outing.isFree) {
    body = <p className="m-0 text-sm text-zinc-600"><span className="font-semibold text-zinc-900">Free for everyone.</span> RSVP so the group knows you&rsquo;re coming.</p>;
  } else if (outing.claimed) {
    body = <p className="m-0 text-sm text-zinc-600"><span className="font-semibold text-zinc-900">You have a seat.</span> Leaf bought your ticket, and your host will get it to you before the day.</p>;
  } else if (isMember && outing.seatsBought && outing.seatsLeft > 0) {
    body = (
      <>
        <p className="m-0 text-sm text-zinc-600">
          <span className="font-semibold text-zinc-900">Free with Club Neighbor.</span>{" "}
          {price ? <><s>{price}</s> · </> : null}{outing.seatsLeft} of {outing.seats} {outing.seats === 1 ? "seat" : "seats"} left, first come first served.
        </p>
        <button
          type="button"
          onClick={claim}
          disabled={busy}
          className="h-11 w-full rounded-full px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60 sm:w-auto"
          style={{ backgroundColor: GREEN }}
        >
          {busy ? "One moment…" : "Claim my free seat"}
        </button>
      </>
    );
  } else {
    const gone = isMember && outing.seatsBought && outing.seatsLeft === 0;
    body = (
      <>
        <p className="m-0 text-sm text-zinc-600">
          {gone && <><span className="font-semibold text-zinc-900">Members&rsquo; free seats are gone.</span>{" "}</>}
          {price ? `Tickets are ${price} each ${fromSeller}.` : visit ? "Tickets are sold at the venue." : "Tickets are sold by the organizer."}
          {!isMember && outing.seatsBought && outing.seatsLeft > 0 && <> Free for Club Neighbor members while {outing.seatsLeft} {outing.seatsLeft === 1 ? "seat lasts" : "seats last"}.</>}
        </p>
        {!signedIn && outing.seatsBought && outing.seatsLeft > 0 && (
          <p className="m-0 text-sm text-zinc-600">A member? <a href={signInHref} className="underline underline-offset-4" style={{ color: GREEN }}>Sign in</a>, then come back to claim your seat.</p>
        )}
      </>
    );
  }

  if (card) return <div className={`overflow-hidden rounded-2xl border border-zinc-200 bg-white ${className}`}>{card}</div>;

  return (
    <div className={`flex flex-col items-start gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-4 ${className}`}>
      <p className="m-0 flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest" style={{ color: GREEN }}>
        <Tag className="h-3.5 w-3.5" aria-hidden /> Club Neighbor outing
      </p>
      {body}
      {note && <p role="status" className="m-0 text-sm text-zinc-700">{note}</p>}
      {!outing.claimed && !outing.hasTicket && !hideLink && (!outing.soldViaLeaf || outing.membersOnly) && link}
    </div>
  );
}

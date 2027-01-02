/**
 * Friend Mode ("crew") types and helpers shared by the /crew pages and /me.
 * Mirrors the payloads of getCrewForMember / getCrewBook on the server
 * (leaflets-server cloud/friend-mode/friend-mode-functions.js).
 *
 * Every function here accepts either a member link token (SMS members) or
 * the signed-in session plus a crewId. `auth` carries whichever we have.
 */

import Parse from "@/lib/parse-client";
import type { ForeignBill } from "@/lib/foreign-bill";

export type CrewAuth = { token: string } | { crewId: string };

/** A birthday party's settings (crew-party.js on the server). `birthday`: 'MM-DD'. */
/** A party's place with where to read more (its Google Maps page). */
export type PartyPlaceInfo = { name: string; url: string; address?: string | null; photo?: string | null; category?: string | null; neighborhood?: string | null };

export type PartyInfo = {
  birthdayOfId: string | null;
  birthday: string | null;
  partySize: number | null;
  decider: "host" | "vote";
  keepGoing: boolean;
  /** A far-off party's invites Leaf holds and sends 4 weeks before (the planner only). */
  held?: { count: number; sendOn: string | null; pending: boolean; invited: number | null } | null;
  /** Guests who tapped I'm in but haven't finished signing in: what they picked (the planner only). */
  interest?: { dates: string[]; place: string | null }[] | null;
  /** Keeping it going: the kinds of place the party went for (crew starter kinds). */
  kinds?: string[];
  /** A birthday weekend: its span and plans (each plan is a round in `open`, with `weekendPlan`). */
  weekend?: { start: string; end: string; plans: { kind: string | null; label: string; date: string; time: string }[] } | null;
  /** A stalled party's deal (the planner only; admin sets it). */
  deal?: PartyDeal | null;
  /** Every deal still running, newest first (servers from Dec 17, 2026); `deal` is the newest. */
  deals?: PartyDeal[] | null;
};

/** A venue's offer for a regular crew: nothing to unlock, shown until `validUntil` (null: no end). */
export type CrewVenueOffer = {
  /** Which of the crew's offers (servers from Dec 18, 2026, when a crew could have several). */
  id?: string;
  place: string;
  offer: string;
  terms: string | null;
  /** How they redeem it: mention Leaf, a code, the place's own page (`url`), an email to the place (`email`), or tell Leaf, who sets it up. */
  claim: "none" | "mention" | "code" | "link" | "email" | "leaf";
  code: string | null;
  url?: string | null;
  email?: string | null;
  validUntil: string | null;
  /** A "leaf" offer someone in the crew asked for (wantCrewOffer). */
  wantedAt?: string | null;
  /** Who asked Leaf to book it, for which night (YYYY-MM-DD) and how many. */
  request?: { when: string; size: number; note: string | null; by: string | null; name: string | null; at: string | null } | null;
  /** The place confirmed: what they agreed, their own page to pay on, and who to write to there. */
  handoff?: { note: string; payUrl: string | null; contact: string | null; at: string | null; /** The place has their booking and payment. */ bookedAt?: string | null } | null;
};

/**
 * A deal a place in the book publishes for anyone (a happy hour, a weekly special), found on the web
 * and saved by Leaf's team. Nobody at the place agreed to it with Leaf, so the card says to check with them.
 */
export type CrewPlaceDeal = { id: string; place: string; text: string; detail: string | null; source: string | null; expiresAt: string | null };

/** A deal on one of the party's spots and nights, unlocked when `goal` friends are in before `expiresAt`. */
export type PartyDeal = {
  place: string;
  /** Which of the party's deals (servers from Dec 17, 2026). */
  id?: string;
  /** null for a deal the spot always has: good whichever night they go. */
  night: string | null;
  offer: string;
  expiresAt: string;
  /** The fine print (a minimum, a deposit), shown under the offer. */
  terms?: string | null;
  goal: number;
  count: number;
  /** link: book on the spot's page (`url`); email: email the spot (`email`). */
  claim: "code" | "mention" | "leaf_books" | "link" | "email" | "none";
  /** Only once it's unlocked. */
  code: string | null;
  url?: string | null;
  email?: string | null;
  state: "open" | "unlocked" | "expired";
  /** A deal Leaf books: the planner took it (takePartyDeal), and when they'll get there ("20:30"). */
  taken?: boolean;
  arrival?: string | null;
};

/** One date on a vote. A game from a team's schedule says who it's against ("vs. Heat"); `addedBy` is who put it there. */
export type DateOption = {
  date: string; time: string | null; label?: string | null; addedBy?: string | null;
  /** A game the crew goes to: its ticket page, and the lowest price in dollars. */
  ticketUrl?: string | null; priceFrom?: number | null;
};

/** A game from a team's schedule (getCrewTeamSchedule). */
export type ScheduleGame = {
  date: string;
  time: string | null;
  title: string;
  label: string | null;
  opponent: string | null;
  home: boolean | null;
  venueName: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  image: string | null;
  /** Too far to go: an away game. */
  watchParty: boolean;
};

export type Venue = {
  name: string;
  address?: string | null;
  placeId?: string | null;
  lat?: number | null;
  lng?: number | null;
  website?: string | null;
  phone?: string | null;
  /** The crew's own place (venue rotation off): a name like "Mom's", maybe an address. */
  fixed?: boolean;
  /** Somewhere just for this round ("Somewhere else"): it can change again. */
  custom?: boolean;
};

/** A crew's one place: a name, maybe a real place or one of the organizer's own (custom: Home). */
export type FixedPlace = { label: string; address: string | null; locationId?: string | null; custom?: boolean; photo?: string | null };

/** A place's weather rule, or an event the crew watches for (crew-triggers.js on the server). */
export type WeatherTrigger =
  | { kind: "weather"; minF: number; noRain: boolean; days: number[]; time: string; everyDays?: number }
  | { kind: "event"; query: string };

/** Leaf's offer of one night with another crew that shares someone. */
export type MeetupOffer = {
  id: string;
  withCrew: string;
  /** First names of the people in both crews. */
  bridge: string[];
  /** This crew's answer, and the other crew's (null: not yet). */
  mine: boolean | null;
  theirs: boolean | null;
  /** This crew's round is the one the other joins. */
  hosting: boolean;
  expiresAt: string | { iso: string } | null;
};

export type EventMatch = {
  spotId: string; query: string | null; title: string; date: string; time: string | null;
  venueName: string; address: string | null; url: string | null; image: string | null; free: boolean;
  /** An away game: the crew watches it at a place from the book. */
  watchParty?: boolean;
};

export type CycleState = "picking" | "polling" | "locked" | "booked" | "done" | "skipped" | "cancelled";

/** One week of the lineup: the night in the works there, else the organizer's edit ahead of time. */
export type LineupSlot = {
  /** The night's date, 'YYYY-MM-DD' (a night in the works: its own date). */
  date: string;
  /** About when Leaf starts that week's round. */
  roundStartsOn: string;
  cycle: { cycleId: string; state: string; mine: boolean; startedById: string | null; venueName: string | null; title: string | null } | null;
  skipped: boolean;
  /** Picked ahead from the book; a happening (spotId) keeps its title. */
  place: { locationId: string; name: string; spotId?: string | null; title?: string | null; stops?: { locationId: string; name: string }[] } | null;
};

/** Leaf's idea for an open week: a night of stops from the book's places nobody's been to yet. */
export type BestPlan = {
  title: string;
  /** The line under the title (an idea for after a crew's one place); else "N places nobody's been to yet". */
  blurb?: string | null;
  /** Somewhere for after the crew's one place (its first stop is that place, as usual). */
  after?: boolean;
  /** locationId is null for a place close by that isn't in the book yet (placeId instead). */
  stops: { locationId: string | null; placeId?: string | null; name: string; kind: string; kindLabel: string; time: string; walkMin: number | null; photo: string | null; neighborhood: string | null }[];
};

export type CycleView = {
  /** A party started without a spot ("Not sure yet" on /birthday): the planner adds it (setPartyPlaces). */
  placesLater?: boolean;
  /** Its spots are Leaf's picks ("Not sure yet" on /birthday): the planner may swap them (setPartyPlaces) until the vote opens. */
  spotsByLeaf?: boolean;
  /** A party round before its vote opens: the places on the table (names). */
  proposedPlaces?: (string | PartyPlaceInfo)[] | null;
  /** A set night at a time its place is closed (its opening hours). */
  closedThen?: boolean;
  /** A party the birthday person decides ('host'): they pick the night (pickPartyNight). */
  decider?: "host" | "vote" | null;
  canPickNight?: boolean;
  /** One plan of a birthday weekend. */
  weekendPlan?: { index: number; kind: string | null; label: string } | null;
  /** When the vote closed and the birthday person was asked to pick. */
  hostAskedAt?: string | { iso: string } | null;
  /** "Have Leaf book it": Leaf's team is booking a party's table. */
  /** The host asked Leaf to book the winner while the vote's going. */
  leafBookAhead?: boolean;
  leafBooking?: { requestedAt: string | { iso: string }; callingAt?: string | { iso: string } | null } | null;
  /** Leaf's team couldn't book it: why, and the place it was for. */
  leafBookingFailed?: { note: string | null; venue: string | null } | null;
  /** The happening behind the night, when it came from one shared into the book. */
  happening?: { title: string | null; description: string | null; imageUrl: string | null; videoUrl: string | null; sourceUrl: string | null } | null;
  cycleId: string;
  state: CycleState;
  trigger: "rhythm" | "member_ask" | "member_proposal" | "opportunity" | "weather" | "event" | "birthday" | "free";
  /** A birthday round: whose birthday. */
  birthdayOfId?: string | null;
  /** A "when we're free" round: how many were free that date. */
  freeCount?: number | null;
  venue: Venue | null;
  /** The place's Leaf id: opens its place page (the app's location detail). */
  venueLocationId?: string | null;
  /** The place's photo (newer servers), for a set night's card. */
  venuePhoto?: string | null;
  /** A set night's one line about its place (Google's summary; newer servers). */
  venueBlurb?: string | null;
  /** The name the member gave the plan they proposed (Add a plan), for its card. */
  planName?: string | null;
  /** A movie or event from the book: its days ('YYYY-MM-DD'), so the dates stay inside them. */
  eventWindow?: { start: string; end: string; kind: "movie" | "event"; title: string | null } | null;
  /** A movie night's real showtime and booking link, by date. */
  showtimes?: Record<string, { time: string; bookingUrl: string | null }> | null;
  /** Waiting on a place: where Leaf suggests (been there together, or fits the crew's name). */
  placeSuggestion?: { name: string; address: string | null; locationId?: string; placeId?: string | null; lat?: number; lng?: number; why: "history" | "name" } | null;
  /** A set night: this person's invite on its plan, for the plan chat link (/c/<id>). */
  myInviteId?: string | null;
  /** Voting, nobody has voted, and a place was added since: offer it instead. */
  swapOffer?: { spotId: string; name: string } | null;
  options: DateOption[];
  /** A vote on games from a team's schedule: what was looked up, so members can add more games from it. */
  schedule?: { query: string; /** The games a crew that follows a team picked. */ picked?: boolean } | null;
  chosenOption: DateOption | null;
  startsAt: string | { iso: string } | null;
  pollClosesAt: string | { iso: string } | null;
  planId: string | null;
  /** The plan's name ("Meet up with Shawn at Apapacho"): a set night's headline. */
  planTitle?: string | null;
  sessionId: string | null;
  hostId: string | null;
  isHost: boolean;
  /** Who started the round: the dates it came with are theirs to take off. */
  startedById?: string | null;
  waitingForQuorum: boolean;
  /** false when this member sat the cycle out (their own pace); they can still answer from the page */
  invited?: boolean;
  /** While voting: members who are in but sitting this round out on their own pace, by name. */
  sittingOut?: string[];
  /** A theme night: the theme that picked this night's place ("Drinks under $10"). */
  theme?: { label: string; special?: string | null } | null;
  /** A shared night with another crew: its name ("Date Night"). */
  withCrew?: string | null;
  /** The place came from a member's adds: their first name, or "you". */
  /** Who chose the night's place: "you" or a first name ("Gregory's pick"). */
  pickedBy?: string | null;
  /** The crew's vote moved the place off Leaf's pick. */
  crewPicked?: boolean;
  /** Leaf chose the place from someone's adds to the book: "you" or a first name. */
  addedBy?: string | null;
  /** A set night's date vote ("Let the crew vote instead"): the current date first, then the others. */
  redate?: {
    options: { date: string; time: string; current: boolean; votes: number; free?: number | null; known?: number | null; weather?: { temp: string | null; text: string | null; icon: string | null; rain: number | null } | null }[];
    myVotes: number[] | null;
    voters: number;
    byName: string | null;
    closesAt: string;
  } | null;
  /** While voting: the forecast at the place for each date option (within ~10 days), by 'YYYY-MM-DD'. */
  weather?: Record<string, { temp: string | null; text: string | null; icon: string | null; rain: number | null }>;
  votes: Record<string, number[]> | null;
  myVotes: number[] | null;
  /** I tapped "Skip this one" (sitOutCrewRound): sitting this round out. */
  satOut?: boolean;
  /** While voting: the places on the vote, Leaf's pick first (it counts for anyone who doesn't pick), with counts. */
  /** `addedBy`: the member who added it to the vote (userId); none for Leaf's. */
  placeOptions?: {
    spotId: string | null; locationId: string; name: string; neighborhood: string | null; category: string | null; photo: string | null; votes: number; addedBy?: string | null;
    /** Street address (votes from 2026-12-15 on): shown when there's no neighborhood. */
    address?: string | null;
    /** From the crew's book, or new (found nearby; it joins the book if it wins). Votes from 2026-12-15 on. */
    source?: "book" | "new";
    /** Who added it to the book (a user id; not Leaf's own picks). */
    bookBy?: string | null;
    /** A happening from the book: its title and dates (YYYY-MM-DD). */
    event?: { title: string | null; start: string; end: string } | null;
  }[];
  /** This member's place pick (index), or null for Leaf's pick by default. */
  myPlaceVote?: number | null;
  /** Dates this person looks free for (synced calendar / Leaf plans); pre-selected, never auto-voted. */
  myFree?: number[] | null;
  /** The counts and Free: leave this viewer out (a birthday they planned); their own nights are in myFree. */
  meLeftOut?: boolean;
  /** Per option: members Leaf knows about that night, and how many look free. */
  fit?: { free: number; known: number }[] | null;
  /** While voting, per option: who looks free (user ids), from calendars and what they told Leaf. */
  freeBy?: string[][] | null;
  /** While voting: days this member's week note said they're free that didn't make the vote, and why. */
  myWeekMisses?: WeekMiss[];
  /** The host said this night's place takes no bookings. */
  noBookingNeeded?: boolean;
  /** Dates (by index) another crew with some of the same people already has a night. */
  clashes?: Record<string, { crewName: string; venue: string | null }>;
  /** Same place and time as another crew's night: the organizer can combine them. */
  combineOffer?: { crewName: string; venue: string | null; optionIndex: number } | null;
  rsvps: Record<string, "in" | "out">;
  myRsvp: "in" | "out" | null;
};

export type ThemeVote = { label: string; votes: number; myVote: boolean; byName: string | null };

export type WeekMiss = {
  date: string;
  when: "day" | "evening" | "any";
  /** before_close: the vote's still open then. opens/closed: the place's hours. crew: other days suited more of the crew. */
  why: "before_close" | "opens" | "closed" | "crew";
  place?: string | null;
  opens?: string;
};

export type Member = {
  membershipId: string;
  userId: string | null;
  name: string;
  avatar: string | null;
  status: "invited" | "in" | "declined" | "left";
  /** Their own pace when it's slower than the crew's (days), else null. */
  paceDays?: number | null;
};

export type BookSpot = {
  spotId: string;
  /** Null for a shared plan that has no place yet (needsPlace). */
  locationId: string | null;
  needsPlace?: boolean;
  /** A rule on this place ("when it's 80°+"), BETA. */
  trigger?: WeatherTrigger | null;
  triggerLabel?: string | null;
  name: string;
  address: string | null;
  neighborhood: string | null;
  category: string | null;
  photo: string | null;
  placeId: string | null;
  addedBy: string | null;
  addedByMe: boolean;
  upvotes: number;
  upvotedByMe: boolean;
  triedAt: string | { iso: string } | null;
  /** You've been (a crew night there, or a check-in). triedAt is the crew's: half its members have been. */
  beenByMe?: boolean;
  /** How many people have been; null before Leaf kept track per person. */
  beenCount?: number | null;
  /** Set when the entry came from a dated event (an Eventbrite link, a post with a real date). */
  eventTitle?: string | null;
  eventDate?: string | { iso: string } | null;
  /** The event's day is over: the entry sits at the bottom and Leaf won't pick it for a night. */
  eventPassed?: boolean;
  /** A movie or event's days, 'YYYY-MM-DD' (start = end for one night). */
  eventStart?: string | null;
  eventEnd?: string | null;
  eventKind?: "movie" | "event" | null;
  /** A shared post's date: read off its flyer ('image'), its caption, both, or set by a member; and whether caption and flyer disagreed. */
  eventDateFrom?: "image" | "caption" | "both" | "member" | null;
  eventDateCheck?: boolean;
  /** A plan someone shared into the book: its own title, description, video, cover and link. */
  /** A shared post that repeats weekly: "Every Tue · 9 PM–close" (no date to ask for). */
  planRepeats?: string | null;
  /** Filter tags for the book's pills ("Happy hours", "Drinks", "Rooftops"…). */
  tags?: string[];
  plan?: { title: string | null; description: string | null; videoUrl: string | null; imageUrl: string | null; sourceUrl: string | null } | null;
  /** Which row it belongs in: Places ("place") or Happenings (the rest). */
  kind?: BookKind;
  /** The shared import it came from: one object for every crew and calendar it went to. */
  importedEventId?: string | null;
  /** A watched event (kind "watch"): what Leaf looks for, and the next date it found. */
  query?: string | null;
  next?: WatchItem["next"];
  addedAt?: string | { iso: string } | null;
};

export type BookKind = "place" | "plan" | "event" | "movie" | "watch";

/** One-tap ideas for the book (server: discoverForCrew). */
export type DiscoverItem = {
  placeId: string | null;
  /** A Leaf place (a member's save); null for one only Google knows yet. */
  locationId?: string | null;
  name: string;
  address: string | null;
  shortAddress: string | null;
  category: string | null;
  photo?: string | null;
  lat: number | null;
  lng: number | null;
  /** Why it's here: a member saved it, it's like a place the crew has been, it's popular nearby, or it's an event nearby. */
  why: "saved" | "like" | "popular" | "event";
  reason: string;
  /** For an event nearby: when and where, and its ticket page. */
  event?: { date: string; time: string | null; venueName: string | null; url: string | null } | null;
  isNew?: boolean;
  rating?: number | null;
};

export type SavedPlace = {
  bookmarkId: string;
  locationId: string;
  name: string;
  address: string | null;
  neighborhood: string | null;
  category: string | null;
  photo: string | null;
  inBook: boolean;
};

export type CrewPage = {
  crew: {
    id: string;
    name: string;
    rhythmDays: number;
    /** "Just once": one night, then Friend Mode switches itself off. */
    oneTime?: boolean;
    status: "active" | "paused";
    /** false once the owner turned Friend Mode off */
    enabled?: boolean;
    quorum: number;
    joinedCount: number;
    ownerId: string | null;
    /** 'friends': started with Start a crew (its calendar is hidden). 'calendar': Friend Mode on a real calendar. */
    origin?: "friends" | "calendar";
    /** 'fixed': venue rotation off, the crew always meets at `fixedPlace`. */
    /** On a trigger (BETA): no rhythm rounds; places with a rule start them. */
    triggerOnly?: boolean;
    /** It picks which of a team's games to vote on: with none up, "Add a game" starts a vote (newer servers). */
    picksGames?: boolean;
    /** Birthdays (BETA): the round nearest a member's birthday is theirs. */
    birthdays?: boolean;
    /** When the crew meets before a round sets it ("09:00" for a morning crew). */
    usualTime?: string | null;
    placeMode?: "book" | "fixed";
    fixedPlace?: FixedPlace | null;
    /** Each round Leaf starts goes to the next member to host. */
    hostRotation?: boolean;
    /** A shared link is still being read into this new crew's book. */
    importing?: { startedAt: string } | null;
    /** Leaf suggests shared nights with crews that share someone. */
    meetups?: boolean;
    /** Theme nights: the leading theme for the next night, the themes with upvotes, and Leaf's ideas (from the crew's name and history). */
    nextTheme?: { label: string } | null;
    themeVotes?: ThemeVote[];
    themeIdeas?: string[];
    /** Themes the book itself can fill, with how many of its places fit ("Sushi night · 3 places"). */
    bookThemes?: { label: string; count: number }[];
    /** A member's birthday around the next night, as a theme idea ("Shawn's Birthday Celebration", "Sat, Nov 8"). */
    birthdayThemes?: { userId: string; label: string; date: string }[];
    /** Someone else's birthday in the next four weeks the crew isn't planning yet: "Plan Micah's birthday" (BirthdayPlanSheet). */
    birthdaysSoon?: { userId: string; name: string; date: string }[];
    /** When Leaf starts the next round on its own (recurring crews that are on). */
    nextRoundAt?: string | null;
    /** The next few nights on the crew's rhythm (server crew-lineup.js); null for one-time, trigger-only and party crews. */
    lineup?: LineupSlot[] | null;
    /** Leaf's ideas for the next open week (its date), on the back of its card. */
    bestPlans?: { date: string; plans: BestPlan[] } | null;
    /** A one-time crew after its night: offer "What's next?". */
    lastOneTime?: { happened: boolean; venue: string | null; at: string | { iso: string } | null } | null;
    /** Someone else picked what's next (repurposeCrew): shown until Stay in (seenCrewDirection), for two weeks. */
    newDirection?: { by: string | null; label: string; renamedFrom: string | null; organizing?: boolean; at: string } | null;
    /** A venue's offer for this crew (admin sends it), while it lasts: everyone who's in sees it. */
    venueOffer?: CrewVenueOffer | null;
    /** Every venue offer still running, newest first (servers from Dec 18, 2026); `venueOffer` is the newest. */
    venueOffers?: CrewVenueOffer[] | null;
    /** Standard deals at places in the book, while they last (servers from Dec 18, 2026). */
    placeDeals?: CrewPlaceDeal[] | null;
    /**
     * A birthday party (/birthday): the page shows the party, not a crew.
     * `keepGoing`: the night happened and the birthday person can make it a
     * crew that keeps meeting (keepBirthdayCrew). Null once it's a crew.
     */
    party?: PartyInfo | null;
  };
  me: Member & { isOwner: boolean; token: string; rhythmDays?: number | null; smsOptIn?: boolean; hasPhone?: boolean; hasEmail?: boolean; /** A phone for a booking: their own or one given before. Absent on an older server. */ hasBookingPhone?: boolean; phoneLast4?: string | null; calendarSynced?: boolean; inviteLink?: string | null; needsSeed?: boolean; needsPace?: boolean; tellLeafAsk?: "member" | "organizer" | null; /** What you said about weeks ahead (Update preferences), by Monday. Absent on an older server. */ weekPrefs?: { week: string; text: string; summary: string }[]; question?: QuickQuestion | null; hostTurn?: { kind: "now"; cycleId: string; canPass: boolean } | { kind: "next" } | { kind: "skipped" } | null; hiddenTips?: string[]; bookNudges?: boolean;
    /** Birthdays on: their own "where do you want to go?" (pickBirthdayPlace), and whether Leaf knows their birthday. */
    birthdayAsk?: { date: string } | null; needsBirthday?: boolean };
  members: Member[];
  names: Record<string, string>;
  /** Tell Leaf pills: what the crew has said so far, with counts (never who). */
  prefPills?: PrefPill[];
  crewAnswers?: CrewAnswer[] | null;
  pillsFromOtherCrews?: CarryPill[];
  open: CycleView[];
  /** `stops`: a night with more than one place, the ones after the first, in order. */
  past: { cycleId: string; venue: Venue | null; startsAt: string | { iso: string } | null; headcount: number; planId: string | null; stops?: string[] }[];
  /** The newest few in the book (the crew page's row). */
  book: BookSpot[];
  /** The book's rows for the crew page: Places, Happenings, and Discover (one tap adds). */
  bookPlaces?: BookSpot[];
  bookHappenings?: BookSpot[];
  bookHappeningsTotal?: number;
  discover?: DiscoverItem[];
  /** How many places the whole book holds. */
  bookTotal?: number;
  /** Crew Pulse: rings, score and stats from the last 90 days (null if it couldn't be worked out). */
  pulse?: CrewPulse | null;
  /** Split the bill for the latest night that ended this week (null when there's none). */
  split?: CrewSplit | null;
  /** A set night's cost to collect, by cycle id. */
  costs?: Record<string, CrewSplit | null>;
  /** Something to split for a night: each set night's, plus a past one this person still has to settle. */
  addOns?: CrewAddOn[];
  /** Make it a moment: each booked party night's card (server: crewMomentsView). */
  moments?: CrewMoments[];
  /** The night that just happened, for a day and a half: the crew page's Last night card. */
  lastNight?: LastNight | null;
  /** Events the crew watches for (BETA), above the places. */
  watching?: WatchItem[];
  /** Watched events that found a date, waiting on the organizer's "It's a go?". */
  eventMatches?: EventMatch[];
  /** A shared night offered with another crew, for the organizer to answer. */
  meetupOffer?: MeetupOffer | null;
};

export type LastNight = {
  cycleId: string;
  venue: Venue | null;
  startsAt: string | { iso: string } | null;
  chosenOption: DateOption | null;
  planId: string | null;
  myInviteId: string | null;
  went: { userId: string; name: string }[];
  iWent: boolean;
  myRating: "up" | "down" | null;
  ratings: { up: number; down: number };
  /** The organizer or its host can still say where it really was ("We ended up somewhere else"). */
  canFixPlace?: boolean;
  /** "Did you make it?": their answer, or null before they say. */
  myAttendance?: "yes" | "no" | null;
  /** The night's photos (same store as the recap page), newest first. */
  photos?: import("@/components/recap/types").Photo[];
  /** Within 7 days of the night: members can still add photos. */
  uploadsOpen?: boolean;
  photoLimits?: { maxPerAttendee: number; maxPerEvent: number; maxBytes: number };
};

type Paid = { at: string; method: string | null; confirmed: boolean };

/** Split something for the night (server: crew-addons.js, crewAddOnView). Cents. */
export type CrewAddOn = {
  cycleId: string;
  venue: string;
  startsAt: string | { iso: string } | null;
  /** The night hasn't happened yet. */
  upcoming: boolean;
  state: "suggested" | "on" | "bought";
  key: string;
  label: string;
  emoji: string;
  going: number;
  /** Suggested: Leaf's options, best fit first (the carousel). */
  options?: { key: string; label: string; emoji: string; why: string; estimate?: { totalCents: number; eachCents: number } }[];
  /** Suggested or on: roughly what it costs for this many people. */
  estimate?: { totalCents: number; eachCents: number };
  why?: string;
  id?: string;
  item?: string;
  picker?: { userId: string; name: string } | null;
  isPicker?: boolean;
  goingPeople?: { userId: string; name: string }[];
  totalCents?: number;
  eachCents?: number;
  myShareCents?: number;
  myPaid?: Paid | null;
  payOptions?: PayOption[];
  pickerHasHandles?: boolean;
  people?: { userId: string; name: string; shareCents: number; paid: Paid | null }[];
  settled?: boolean;
};

/** Make it a moment (server: crew-moments.js, crewMomentsView). Cents. */
export type CrewMomentItem = {
  key: string; label: string; emoji: string; cents: number; note: string | null;
  at: string | null; atLabel: string | null; eachCents: number;
  /** Too close to the night to set up (a photographer needs 5 days). */
  tooLate: boolean;
  /** Someone already ordered it. */
  taken: boolean;
  /** The host took it off the menu (only the host sees hidden ones). */
  hidden: boolean;
  /** A gift: one guest's own, with a note for the tag; never split. */
  gift?: boolean;
  /** A gift card from everyone: its values, each with its price (value plus Leaf's fee). */
  giftCard?: boolean;
  amounts?: { amountCents: number; cents: number }[];
};
export type CrewMomentOrder = {
  gift?: boolean;
  /** A gift's tag (only the sender sees it). */
  giftNote?: string | null;
  id: string; key: string; label: string; emoji: string; cents: number; at: string | null; atLabel: string | null;
  status: "paid" | "setup"; surprise: boolean;
  orderedBy: { userId: string; name: string }; mine: boolean;
  /** How many split it (0 = the orderer covers it). */
  splitting: number; eachCents: number;
  inSplit: boolean; myShareCents: number; myPaid: Paid | null;
  canChipIn: boolean; canCancel: boolean;
  payOptions: PayOption[];
  /** For the orderer: who owes them. */
  people?: { userId: string; name: string; shareCents: number; paid: Paid | null }[];
};
export type CrewMoments = {
  cycleId: string; venue: string; startsAt: string | { iso: string } | null;
  /** Moments can be ordered now (the night's picked, before it happens). */
  open: boolean;
  /** The party's still voting: the menu shows, nothing to order yet. */
  teaser?: boolean;
  isHost: boolean;
  /** The host turned guests' ordering off. */
  off: boolean;
  hidden: string[];
  canOrder: boolean;
  birthdayOfId: string | null;
  birthdayName: string | null;
  going: { userId: string; name: string }[];
  menu: CrewMomentItem[];
  suggested: { keys: string[]; cents: number; people: number } | null;
  orders: CrewMomentOrder[];
  /** Surprises hidden from the birthday person. */
  secret: number;
};

export type PayOption = { method: string; label: string; handle: string; url: string | null; appUrl?: string | null; hint?: string; recipientName?: string | null };

/** A night's bill (server: crewSplitView in friend-mode-functions.js). Dollars, not cents. */
export type CrewSplit = {
  cycleId: string;
  /** The night's plan (EventGroup); the app opens its Split the Bill from it. */
  planId?: string;
  venue: string;
  startsAt: string | { iso: string } | null;
  went: boolean;
  canAddCost?: boolean;
  receipt: null | {
    receiptId: string;
    cost: { mode: "total" | "each"; cents: number; label: string | null } | null;
    photo: string | null;
    items: { index: number; name: string; quantity: number; totalPrice: number; mine: boolean; people: string[] }[];
    /** Absent from older server builds. */
    foreignBill?: ForeignBill | null;
    taxIncluded?: boolean;
    subtotal: number;
    tax: number;
    tip: number;
    total: number;
    unclaimed: number;
    tipIndex: number;
    tipRates: number[];
    payer: { userId: string; name: string } | null;
    isPayer: boolean;
    /** Someone says they paid instead; the payer has to OK it. */
    payerClaim?: { userId: string; name: string; mine: boolean } | null;
    /** Once anyone has paid back, who paid can't change. */
    payerLocked?: boolean;
    payerChange?: { byName: string; okByName: string | null } | null;
    canClaimPayer?: boolean;
    canEdit: boolean;
    myShare: number;
    myPaid: { at: string; method: string | null; confirmed: boolean } | null;
    payOptions: PayOption[];
    payerHasHandles: boolean;
    people: { userId: string; name: string; share: number; paid: { at: string; method: string | null; confirmed: boolean } | null }[];
  };
};

/** Crew Pulse (server: crew-pulse.js). Rings are 0–1; a null ring doesn't apply (a one-time crew has no rhythm). */
export type CrewPulse = {
  windowDays: number;
  /** Null until the crew's second night. */
  score: number | null;
  band: "on-fire" | "solid" | "drifting" | "warming-up" | "getting-going";
  bandLabel: string;
  /** Points since 30 days ago. */
  trend: number | null;
  rings: { showUp: number | null; keepItGoing: number | null; shareLoad: number | null };
  ringDetail: { nightsInWindow: number; expectedNights: number | null; contributors: number; members: number };
  stats: { nights: number; places: number; streak: number; mostAtOnce: number };
  shoutOuts: { kind: "never-missed" | "most-spots" | "fastest-vote"; label: string; userId: string; name: string }[];
  nudge: string | null;
};

export const RHYTHM_LABELS: Record<number, string> = {
  7: "Every week",
  14: "Every 2 weeks",
  21: "Every 3 weeks",
  28: "Every month",
  42: "Every 6 weeks",
  56: "Every 2 months",
};

/**
 * Where tapping a book entry goes. Inside the app the link is a leaf://
 * deep link the crew web view turns into the native place screen; on the
 * web it opens the place on Google Maps.
 */
export function spotHref(s: { locationId: string | null; placeId: string | null; name: string; address: string | null; plan?: { sourceUrl: string | null } | null }, inApp: boolean) {
  // A shared plan with no place yet: the post it came from.
  if (!s.locationId) return s.plan?.sourceUrl || "#";
  if (inApp) return `leaf://location/${s.locationId}`;
  if (s.placeId) return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(s.placeId)}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([s.name, s.address].filter(Boolean).join(" "))}`;
}

export function rhythmLabel(days: number) {
  return RHYTHM_LABELS[days] || `Every ${days} days`;
}

/** "Just once" for a one-time crew, "On a trigger" for a trigger-only one, else its rhythm ("Every month"). */
export function cadenceLabel(crew: { rhythmDays: number; oneTime?: boolean; triggerOnly?: boolean }) {
  if (crew.triggerOnly) return "On a trigger";
  return crew.oneTime ? "Just once" : rhythmLabel(crew.rhythmDays);
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Thu, Oct 9" from a 'YYYY-MM-DD' calendar day (no time zone shift). */
export function dayLabel(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAY[dt.getUTCDay()]}, ${MONTH[m - 1]} ${d}`;
}

/** "7pm" / "7:30pm" from 'HH:mm'. */
export function timeLabel(hhmm: string | null | undefined) {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  const ap = h >= 12 ? "pm" : "am";
  const hh = h % 12 || 12;
  return m ? `${hh}:${String(m).padStart(2, "0")}${ap}` : `${hh}${ap}`;
}

/** The pieces of a 'YYYY-MM-DD' day for date tiles: { dow: "Thu", month: "Oct", day: 9 }. */
export function dayParts(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return { dow: WEEKDAY[dt.getUTCDay()], month: MONTH[m - 1], day: d };
}

export function optionLabel(o: DateOption) {
  return `${dayLabel(o.date)}${o.time ? ` · ${timeLabel(o.time)}` : ""}`;
}

/** A vote's options are games ("vs. Heat", "at Celtics"), not a show's dates (labelled by venue): which words to use. Same rule as the server's. */
export function areGames(options: DateOption[] | null | undefined): boolean {
  return (options || []).some((o) => /^(vs\.?|at|@)\s/i.test(o.label || ""));
}

/** Evening plans (5pm–4am) are "nights"; daytime ones (coffee, brunch, a hike) aren't. Unknown time: night. Same rule as the server's texts. */
export function isEvening(hhmm: string | null | undefined): boolean {
  if (!hhmm) return true;
  const h = Number(hhmm.split(":")[0]);
  return !Number.isFinite(h) || h >= 17 || h < 4;
}

/** A round's time: the chosen date's, else the first option's. */
export function cycleIsEvening(c: Pick<CycleView, "chosenOption" | "options">): boolean {
  return isEvening(c.chosenOption?.time ?? c.options?.[0]?.time ?? null);
}

/** From a start time, in this browser's zone. */
export function eveningAt(v: Date | string | { iso: string } | null | undefined): boolean {
  const d = toDate(v);
  if (!d) return true;
  const h = d.getHours();
  return h >= 17 || h < 4;
}

/** A daytime crew (coffee, brunch) isn't "nights": go by the latest round's time, else the crew's usual time. */
export function crewIsEvening(page: Pick<CrewPage, "open" | "past"> & { crew?: { usualTime?: string | null } }): boolean {
  const open = page.open ?? [];
  const past = page.past ?? [];
  // The first thing that knows a time: a round still picking has no dates yet.
  const openTime = open[0] ? open[0].chosenOption?.time ?? open[0].options?.[0]?.time ?? null : null;
  if (openTime) return isEvening(openTime);
  if (past[0] && toDate(past[0].startsAt)) return eveningAt(past[0].startsAt);
  return isEvening(page.crew?.usualTime ?? null);
}

/** A date as the server sends it: Parse.Cloud.run hands back a Date; cached pages and REST give strings or { iso }. */
export function toDate(v: Date | string | { iso: string } | null | undefined): Date | null {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  const iso = typeof v === "string" ? v : v.iso;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function authParams(auth: CrewAuth) {
  return "token" in auth ? { token: auth.token } : { crewId: auth.crewId };
}

export function crewHref(auth: CrewAuth, sub = "") {
  const base = "token" in auth ? `/crew/${auth.token}` : `/crew/${auth.crewId}`;
  return sub ? `${base}/${sub}` : base;
}

export async function fetchCrew(auth: CrewAuth): Promise<CrewPage> {
  return (await Parse.Cloud.run("getCrewForMember", authParams(auth))) as CrewPage;
}

/** Just the "Last night" card (getCrewLastNight): quick, for the How was it? push. */
export async function fetchCrewLastNight(auth: CrewAuth, cycleId: string): Promise<LastNight | null> {
  const r = (await Parse.Cloud.run("getCrewLastNight", { ...authParams(auth), cycleId })) as { lastNight?: LastNight | null };
  return r?.lastNight ?? null;
}

/**
 * Crew actions that settle something the iOS app's Home asks of this person
 * (a vote, the booking, a place for the book, an RSVP). Inside the app's crew
 * web view, which says so with "LeafCrewSync/1" in its user agent, each one is
 * reported as leaf://crew-changed/<action> so Home's cards keep up while the
 * page is still open. The app cancels the navigation; the page stays put.
 */
const APP_SYNCED_ACTIONS = new Set(["crewVote", "crewRsvp", "markCrewBooked", "addToCrewBook"]);

function tellApp(name: string) {
  if (!APP_SYNCED_ACTIONS.has(name) || typeof navigator === "undefined") return;
  if (!/LeafCrewSync\//.test(navigator.userAgent)) return;
  window.location.href = `leaf://crew-changed/${name}`;
}

export async function run<T = unknown>(name: string, auth: CrewAuth, params: Record<string, unknown> = {}): Promise<T> {
  const result = (await Parse.Cloud.run(name, { ...authParams(auth), ...params })) as T;
  tellApp(name);
  return result;
}

/** Plain-English status for a cycle, used on the crew page and the /me rail. */
export function cycleStatusLine(c: CycleView, names: Record<string, string>): string {
  if (c.state === "picking" && c.schedule?.picked) return "Opening for votes shortly";
  if (c.state === "picking") return c.waitingForQuorum ? "Waiting for more people to join" : "Leaf is picking a place";
  if (c.state === "polling") {
    const answered = c.votes ? Object.keys(c.votes).length : 0;
    return `Voting on ${areGames(c.options) ? "games" : "dates"} · ${answered} answered`;
  }
  const going = Object.values(c.rsvps).filter((r) => r === "in").length;
  const when = c.chosenOption ? optionLabel(c.chosenOption) : "";
  const who = names[c.hostId || ""] || "the host";
  const tickets = Boolean(c.chosenOption?.ticketUrl);
  if (c.state === "locked") return `${when} · ${going} going · ${who} is ${tickets ? "getting tickets" : "booking"}`;
  if (c.state === "booked") return `${when} · ${going} going · ${tickets ? "tickets are in" : "booked"} ✓`;
  return c.state;
}

/** What `crewTellLeaf` gives back: what Leaf managed to take from the note. */
/** A quick question on the crew page (crew-questions.js on the server). */
export type QuickQuestion = { id: string; prompt: string; options: { key: string; label: string }[]; number: number; total: number };
/** The organizer's "What the crew said": per question, counts only. */
export type CrewAnswer = { id: string; label: string; answered: number; total: number; counts: { key: string; label: string; count: number }[] };

export type PrefPill = { id: string; label: string; count: number; mine: boolean; kind: "pref" | "theme" };
/** "From your other crews": a pill this member said or +1'd in another crew (`from`), one tap to add here. */
export type CarryPill = { id: string; label: string; kind: "pref" | "theme"; from: string };

export type TellLeafResult = {
  received: boolean;
  understood?: boolean;
  preferDays?: number[];
  avoidDays?: number[];
  /** "HH:mm" the member wants nights to start ("daytime" reads as 12:00). */
  preferTime?: string | null;
  /** Asked for good weather ("on a nice day"): Leaf checks the forecast. */
  weather?: "nice" | null;
  /** When a start can fall, "HH:mm" each end; either may be missing. */
  timeWindow?: { earliest: string | null; latest: string | null } | null;
  dislikedAdded?: number;
  /** A stretch of dates they want ("early December, before the 23rd"), and how Leaf reads it back ("Dec 1–22"). */
  dateWindow?: { from: string; to: string } | null;
  dateWindowLabel?: string | null;
  /** What happened to this round's open poll: new dates, or left alone because people already voted. */
  pollDates?: "refreshed" | "others_voted" | "unchanged" | null;
  /** An area the note asked for ("somewhere in Brooklyn"): Leaf steers the crew's picks there. */
  area?: { label: string } | null;
  /** "Let us know when the Nets play the Rockets": a watch Leaf added to the book. */
  watch?: { query: string; title: string; venueName: string | null; date: string | null } | null;
  /**
   * A place the note named ("let's do Lightscape"), found in the book or near
   * the crew, and what the page may offer: make it this round's place
   * (organizer or host), suggest it to the crew (a member, set night), or put
   * it in the book. Nothing has changed yet.
   */
  place?: TellLeafPlace | null;
};

export type TellLeafPlace = {
  name: string;
  address: string | null;
  spotId?: string;
  locationId?: string;
  venue?: { placeId: string; name: string; address: string | null };
  action: "change" | "suggest" | "book" | null;
  cycleId: string | null;
  /** This round's place now, if it has one. */
  current: string | null;
  alreadyThere?: boolean;
  /** Offered for an area the note named ("Brooklyn"), not a place. */
  area?: string;
};


/** An event the crew watches for (BETA): the book's "Watching for" list. */
export type WatchItem = {
  spotId: string;
  query: string | null;
  title: string;
  next: { venueName: string; date: string; time: string | null; image: string | null; url: string | null; watchParty?: boolean } | null;
  addedBy: string | null;
  addedByMe: boolean;
};

const DAY_NAMES = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

function listDays(days: number[]): string {
  if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) return "weekdays";
  const names = days.map((d) => DAY_NAMES[d]).filter(Boolean);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "12:00" → "noon", "18:30" → "6:30 PM". */
/** "Fri 11/14" for a 'YYYY-MM-DD'. */
function shortDayLabel(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${m}/${d}`;
}

function clockLabel(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  if (h === 12 && m === 0) return "noon";
  const hour = h % 12 || 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

/**
 * The line shown after a note is sent. When Leaf took something concrete from
 * it, say so in the member's own terms — a silent "Got it" gives them no way
 * to notice it was read backwards.
 */
export function tellLeafReceipt(r: TellLeafResult): string {
  const w = r.timeWindow;
  const at = w && w.earliest && w.latest
    ? `starting between ${clockLabel(w.earliest)} and ${clockLabel(w.latest)}`
    : w?.earliest ? `starting no earlier than ${clockLabel(w.earliest)}`
      : w?.latest ? `starting by ${clockLabel(w.latest)}`
        : r.preferTime ? `around ${clockLabel(r.preferTime)}` : "";
  const prefer = r.preferDays?.length
    ? `I'll aim for ${listDays(r.preferDays)}${at ? `, ${at}` : ""}`
    // "Nights" only for an evening time: noon is a daytime plan.
    : at ? `I'll aim for ${isEvening(r.preferTime || w?.earliest || w?.latest || null) ? "nights" : "plans"} ${at}` : "";
  const avoid = r.avoidDays?.length ? `I'll steer clear of ${listDays(r.avoidDays)}` : "";
  const sky = r.weather === "nice" ? "I'll check the forecast and go for a dry, nice day" : "";
  // "Early December" reads "I'll aim for early December"; "Dec 1–22" as is.
  const label = r.dateWindowLabel ? r.dateWindowLabel.replace(/^(Early |Late |Mid-)/, (w) => w.toLowerCase()) : "";
  const dates = label ? `${prefer ? "in" : "I'll aim for"} ${label}` : "";
  const where = r.area?.label ? `I'll look for places in ${r.area.label}` : "";
  const both = [prefer && dates ? `${prefer} ${dates}` : prefer || dates, where, avoid, sky].filter(Boolean).join(", and ");
  const round = r.pollDates === "refreshed"
    ? " New dates are up for this round."
    : r.pollDates === "others_voted"
      ? " People already voted on this round's dates, so it starts with the next one."
      : "";
  const watch = r.watch
    ? ` Watching for ${r.watch.title}${r.watch.venueName && r.watch.date ? ` (next: ${shortDayLabel(r.watch.date)} at ${r.watch.venueName})` : ""}. Leaf asks the organizer when there's a date that works.`
    : "";
  if (both) return `Got it: ${both}.${round}${watch}`;
  if (watch) return `Got it.${watch}`;
  return `Got it. Thanks.${round}`;
}

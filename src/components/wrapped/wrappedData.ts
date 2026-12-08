// Leaf Wrapped: what the server sends (leaflets-server cloud/leaf-wrapped.js,
// getLeafWrapped), and the words each card and share image is built from.

export type WrappedType = "host" | "regular" | "explorer" | "connector" | "newFace";

export type WrappedData = {
  available: true;
  year: number;
  seen: boolean;
  firstName: string | null;
  /** Plans they were on this year (the server's name predates calling them plans). */
  nightsOut: number;
  hosted: number;
  peopleCount: number;
  placesCount: number;
  /** Plans per month, January first. */
  months: number[];
  topMonth: number | null;
  topMonthPlans: number;
  topPeople: { name: string; initials: string; plans: number }[];
  topPlaces: { name: string; plans: number }[];
  /** Photos from the year's nights, spread across them; up to six. */
  photos?: { url: string; title: string | null; month: number | null }[];
  type: WrappedType;
  /** Three choices for the opening guess, the real number among them. */
  guess: number[];
  /** Share of people who went out less, 0-99; null until the server has it. */
  percentile: number | null;
};

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const TYPE_NAMES: Record<WrappedType, string> = {
  host: "The host",
  regular: "The regular",
  explorer: "The explorer",
  connector: "The connector",
  newFace: "The new face",
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function typeLine(d: WrappedData): string {
  switch (d.type) {
    case "host":
      return `You hosted ${d.hosted} of your ${d.nightsOut} plans. People came because you asked.`;
    case "regular":
      return d.topPlaces[0]
        ? `${plural(d.topPlaces[0].plans, "plan")} at ${d.topPlaces[0].name}. You know what you like.`
        : `${d.nightsOut} plans, and you kept going back to your favorites.`;
    case "explorer":
      return `${d.placesCount} different places in ${d.nightsOut} plans. Rarely the same spot twice.`;
    case "connector":
      return `You made plans with ${d.peopleCount} different people this year.`;
    case "newFace":
      return `Your first year on Leaf, and ${d.nightsOut} plans already.`;
  }
}

/** "More than 9 in 10 people on Leaf", only when it's worth saying. */
export function percentileLine(d: WrappedData): string | null {
  if (d.percentile == null || d.percentile < 50) return null;
  if (d.percentile >= 90) return "More than 9 in 10 people on Leaf.";
  return `More than ${Math.floor(d.percentile / 10) * 10}% of people on Leaf.`;
}

export type CardKey = "intro" | "guess" | "nights" | "people" | "places" | "photos" | "type" | "summary";

/** The photo card needs enough to fill it. */
export const MIN_PHOTOS = 3;

/** The cards this person gets: thin ones drop out. */
export function cardsFor(d: WrappedData): CardKey[] {
  const cards: CardKey[] = ["intro", "guess", "nights"];
  if (d.topPeople.length > 0 && d.peopleCount >= 3) cards.push("people");
  if (d.topPlaces.length >= 2) cards.push("places");
  if ((d.photos || []).length >= MIN_PHOTOS) cards.push("photos");
  cards.push("type", "summary");
  return cards;
}

export type Tone = { bg: string; fg: string; accent: string; dim: string; track: string };

// Leaf's dark green, lime and cream (globals.css fm-* and leaf-* colors).
const DARK: Tone = { bg: "#101a16", fg: "#f2f1ec", accent: "#c8f25a", dim: "#a3aca6", track: "#3b5449" };
const LIME: Tone = { bg: "#c8f25a", fg: "#1a2924", accent: "#1a2924", dim: "#325348", track: "#9fc43f" };
const CREAM: Tone = { bg: "#f2f1ec", fg: "#1a2924", accent: "#253a33", dim: "#426c5e", track: "#c2d6cf" };
const GREEN: Tone = { bg: "#253a33", fg: "#f2f1ec", accent: "#c8f25a", dim: "#a3aca6", track: "#3b5449" };

export const TONES: Record<CardKey, Tone> = {
  intro: DARK,
  guess: GREEN,
  nights: LIME,
  people: CREAM,
  places: GREEN,
  photos: CREAM,
  type: DARK,
  summary: LIME,
};

/** What a card says as a shared image: a headline number or phrase, and lines under it. */
export function shareText(card: CardKey, d: WrappedData): { kicker: string; big: string; headline: string; lines: string[] } {
  const kicker = `${d.firstName ? `${d.firstName}'s` : "My"} ${d.year} on Leaf`;
  switch (card) {
    case "people":
      return {
        kicker,
        big: String(d.peopleCount),
        headline: "people I made plans with",
        lines: d.topPeople.map((p, i) => `${i + 1}  ${p.name} · ${plural(p.plans, "plan")}`),
      };
    case "places":
      return {
        kicker,
        big: String(d.placesCount),
        headline: d.placesCount === 1 ? "place" : "different places",
        lines: d.topPlaces.map((p, i) => `${i + 1}  ${p.name} · ${p.plans}`),
      };
    case "type":
      return { kicker, big: "", headline: TYPE_NAMES[d.type], lines: [typeLine(d).replace(/\bYou\b/g, "I").replace(/\byour\b/gi, "my")] };
    case "summary": {
      const lines = [plural(d.peopleCount, "person", "people"), plural(d.placesCount, "place")];
      if (d.hosted > 0) lines.push(`${d.hosted} hosted`);
      lines.push(TYPE_NAMES[d.type]);
      return { kicker, big: String(d.nightsOut), headline: "plans", lines };
    }
    default:
      return {
        kicker,
        big: String(d.nightsOut),
        headline: "plans",
        lines: d.topMonth != null ? [`${MONTHS[d.topMonth]} was my month: ${plural(d.topMonthPlans, "plan")}.`] : [],
      };
  }
}

/** Sample numbers for the dev preview page. */
export const SAMPLE_WRAPPED: WrappedData = {
  available: true,
  year: 2026,
  seen: false,
  firstName: "Maya",
  nightsOut: 23,
  hosted: 6,
  peopleCount: 41,
  placesCount: 14,
  months: [1, 0, 2, 1, 2, 3, 2, 2, 3, 5, 1, 1],
  topMonth: 9,
  topMonthPlans: 5,
  topPeople: [
    { name: "Jess R.", initials: "JR", plans: 9 },
    { name: "Dev K.", initials: "DK", plans: 7 },
    { name: "Ana L.", initials: "AL", plans: 6 },
    { name: "Marcus W.", initials: "MW", plans: 4 },
    { name: "Priya S.", initials: "PS", plans: 3 },
  ],
  topPlaces: [
    { name: "Sunny's Wine Bar", plans: 6 },
    { name: "Brooklyn Bowl", plans: 4 },
    { name: "Cafe Lore", plans: 3 },
  ],
  photos: [
    { url: "/photo-row/restaurant-dinner.jpg", title: "Friendsgiving at Sunny's", month: 10 },
    { url: "/photo-row/bar-night.jpg", title: "Trivia night", month: 9 },
    { url: "/photo-row/trail-hike.jpg", title: "Hudson Valley hike", month: 8 },
    { url: "/photo-row/backyard-lunch.jpg", title: "Backyard lunch", month: 6 },
    { url: "/photo-row/pickup-soccer.jpg", title: "Pickup soccer", month: 4 },
    { url: "/photo-row/kitchen-dinner.jpg", title: "Supper club", month: 2 },
  ],
  type: "connector",
  guess: [7, 15, 23],
  percentile: 92,
};

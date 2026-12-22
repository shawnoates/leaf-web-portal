/** The crew invite poster's shared pieces: the link preview (opengraph-image) and the page draw the same poster. */

/** The confetti colors, as on /birthday. */
const POSTER_COLORS = ["#c8f25a", "#ff7ab6", "#ff9f4a", "#7cc8ff", "#b69cff", "#f5c84b"];

/**
 * A crew's own four colors for its invite poster, seeded from its name so the
 * link preview and the page agree and every crew looks a little different.
 */
export function crewPalette(name: string): string[] {
  let h = 0;
  for (const ch of name || "crew") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const start = h % POSTER_COLORS.length;
  const step = h % 2 ? 1 : 5; // walk forward or back around the wheel
  return [0, 1, 2, 3].map((i) => POSTER_COLORS[(start + i * step) % POSTER_COLORS.length]);
}

/**
 * Where the poster's color shapes sit: [x, y, diameter, color index], with x
 * and diameter as a share of the width and y of the height. Shared by the
 * link preview and the page.
 */
export const POSTER_SHAPES: [number, number, number, number][] = [
  [0.8, 0.1, 0.44, 0],
  [0.97, 0.72, 0.36, 1],
  [0.62, 0.96, 0.26, 2],
  [0.1, 0.94, 0.2, 3],
  [0.9, 0.42, 0.15, 0],
];

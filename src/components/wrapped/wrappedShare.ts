// A Wrapped card as an image (1080×1920, the size Instagram stories take),
// drawn on a canvas so it works the same in the browser and in the app's web
// view. Shared through the system share sheet where the browser can share
// files; otherwise the image is downloaded.

import { shareText, TONES, type CardKey, type WrappedData } from "./wrappedData";

const W = 1080;
const H = 1920;
const PAD = 96;

function fontFamily(variable: string, fallback: string): string {
  const v = getComputedStyle(document.body).getPropertyValue(variable).trim();
  return v ? `${v}, ${fallback}` : fallback;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** The Leaf logo in `color`: the black logo, recolored on a canvas of its own. */
async function logoIn(color: string): Promise<HTMLCanvasElement | null> {
  try {
    const img = new Image();
    img.src = "/leaf-logo-black.png";
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const x = c.getContext("2d");
    if (!x) return null;
    x.drawImage(img, 0, 0);
    x.globalCompositeOperation = "source-in";
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
    return c;
  } catch {
    return null;
  }
}

async function render(card: CardKey, d: WrappedData): Promise<Blob | null> {
  const serif = fontFamily("--font-instrument-serif", "Georgia, serif");
  const sans = fontFamily("--font-manrope", "system-ui, sans-serif");
  try {
    await Promise.all([document.fonts.load(`400 200px ${serif}`), document.fonts.load(`500 40px ${sans}`)]);
  } catch { /* draw with the fallbacks */ }

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const tone = TONES[card];
  const t = shareText(card, d);
  const max = W - PAD * 2;

  ctx.fillStyle = tone.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = tone.dim;
  ctx.font = `500 40px ${sans}`;
  ctx.fillText(t.kicker, PAD, 220);

  const logo = await logoIn(tone.fg);
  if (logo) {
    const w = 210;
    const h = (logo.height / logo.width) * w;
    ctx.drawImage(logo, W - PAD - w, 220 - h * 0.78, w, h);
  }

  let y = 520;
  if (t.big) {
    ctx.fillStyle = tone.accent;
    ctx.font = `400 420px ${serif}`;
    ctx.fillText(t.big, PAD - 12, y + 240);
    y += 360;
  }
  ctx.fillStyle = t.big ? tone.fg : tone.accent;
  ctx.font = `400 ${t.big ? 120 : 190}px ${serif}`;
  const headSize = t.big ? 120 : 190;
  for (const line of wrap(ctx, t.headline, max)) { ctx.fillText(line, PAD, y); y += headSize * 1.05; }

  y += 60;
  ctx.fillStyle = tone.fg;
  ctx.font = `500 52px ${sans}`;
  for (const raw of t.lines) {
    for (const line of wrap(ctx, raw, max)) { ctx.fillText(line, PAD, y); y += 78; }
    y += 14;
  }

  ctx.fillStyle = tone.accent;
  ctx.font = `400 84px ${serif}`;
  ctx.fillText("Leaf wrapped", PAD, H - 190);
  ctx.fillStyle = tone.dim;
  ctx.font = `500 38px ${sans}`;
  ctx.fillText("joinleaf.com", PAD, H - 120);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** Shares (or saves) the card's image. Resolves to how it went out, or null if it didn't. */
export async function shareWrappedCard(card: CardKey, d: WrappedData): Promise<"share" | "download" | null> {
  const blob = await render(card, d);
  if (!blob) return null;
  const file = new File([blob], `leaf-wrapped-${d.year}.png`, { type: "image/png" });
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return "share";
    } catch (e) {
      // They closed the share sheet: nothing to fall back to.
      if (e instanceof DOMException && e.name === "AbortError") return null;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "download";
}

import { ImageResponse } from "next/og";
import { SITE_HOST } from "@/lib/site";
import { friendModeFonts } from "@/lib/og-fonts";
import { fetchCrewInvite, firstName, paceLabel } from "./fetch-invite";
import { POSTER_SHAPES, crewPalette } from "./poster";

// 1200x630 unfurl card for a crew's invite link (iMessage, WhatsApp, Slack):
// a gig poster for the crew. Big serif name, color shapes in the crew's own
// palette (seeded from its name, the same one the invite page opens with),
// and a row of dots for its get-togethers, the next one lit.
//
// Satori (what next/og rasterizes with) takes no stylesheets or app fonts,
// and every multi-child element must be display:flex.
export const dynamic = "force-dynamic";

export const alt = "An invite to a crew on Leaf";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const CANVAS = "#101a16";
const INK = "#f2f1ec";
const INK_2 = "#c9d1cb";
const ACCENT = "#c8f25a";

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

/** One word a line, as big as the longest word and the line count allow. */
function nameSize(words: string[]): number {
  const longest = Math.max(...words.map((w) => w.length));
  const byWidth = Math.floor(620 / Math.max(longest, 1) / 0.42);
  const byHeight = Math.floor(400 / Math.max(words.length, 1) / 0.9);
  return Math.max(56, Math.min(150, byWidth, byHeight));
}

/** Short names go one word a line; long ones wrap naturally. */
function nameLines(name: string): string[] {
  const words = name.split(/\s+/).filter(Boolean);
  return words.length <= 3 ? words : [name];
}

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [invite, { fonts, hasSerif: serif, hasSans: sans }] = await Promise.all([fetchCrewInvite(code), friendModeFonts()]);

  const name = clip(invite?.name || "A crew on Leaf", 40);
  const lines = nameLines(name);
  const px = lines.length === 1 && lines[0].includes(" ") ? 84 : nameSize(lines);
  const palette = crewPalette(name);
  const who = invite ? `${firstName(invite.ownerName)} invited you to` : "You're invited to";
  const pace = invite ? paceLabel(invite) : "Friend Mode";
  const recurring = !invite?.oneTime;

  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          position: "relative",
          overflow: "hidden",
          background: CANVAS,
          color: INK,
          fontFamily: sans ? "Manrope" : "system-ui, -apple-system, sans-serif",
        }}
      >
        {POSTER_SHAPES.map(([x, y, d, c], i) => (
          <div
            key={i}
            style={{
              display: "flex",
              position: "absolute",
              left: `${Math.round(x * 1200 - (d * 1200) / 2)}px`,
              top: `${Math.round(y * 630 - (d * 1200) / 2)}px`,
              width: `${Math.round(d * 1200)}px`,
              height: `${Math.round(d * 1200)}px`,
              borderRadius: "9999px",
              background: palette[c],
            }}
          />
        ))}
        <div
          style={{
            display: "flex",
            position: "absolute",
            left: 0,
            top: 0,
            width: "1200px",
            height: "630px",
            backgroundImage: `linear-gradient(90deg, ${CANVAS} 0%, ${CANVAS} 40%, rgba(16,26,22,0.3) 72%, rgba(16,26,22,0) 100%)`,
          }}
        />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            position: "absolute",
            left: "68px",
            top: "56px",
            bottom: "52px",
            width: "720px",
          }}
        >
          <div style={{ display: "flex", fontSize: "22px", fontWeight: 600, letterSpacing: "4px", color: ACCENT }}>
            {who.toUpperCase()}
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {lines.map((l, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  fontSize: `${px}px`,
                  lineHeight: 0.9,
                  fontFamily: serif ? "Instrument Serif" : sans ? "Manrope" : "system-ui, sans-serif",
                  letterSpacing: serif ? "0px" : "-2px",
                }}
              >
                {l}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div style={{ display: "flex", fontSize: "22px", fontWeight: 600, letterSpacing: "3px", color: INK_2, marginRight: "10px" }}>
              {pace.toUpperCase()}
            </div>
            {recurring &&
              [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    width: "22px",
                    height: "22px",
                    borderRadius: "11px",
                    background: i === 0 ? ACCENT : i < 4 ? "rgba(242,241,236,0.9)" : "rgba(242,241,236,0.4)",
                  }}
                />
              ))}
          </div>
        </div>
        <div style={{ display: "flex", position: "absolute", right: "56px", bottom: "48px", fontSize: "22px", color: CANVAS, fontWeight: 700 }}>
          {SITE_HOST}
        </div>
      </div>
    ),
    {
      ...size,
      ...(fonts.length ? { fonts } : {}),
    },
  );
}

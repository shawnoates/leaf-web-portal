import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { friendModeFonts } from "@/lib/og-fonts";
import { SITE_HOST } from "@/lib/site";

// The /birthday link preview: the page's headline on Friend Mode's dark look,
// confetti, and a party photo with the invite text on it.
// Satori: no stylesheets; every multi-child element is display:flex.
export const alt = "Your birthday, planned. Leaf gets your friends to pick a night and a place, and books it.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const CANVAS = "#101a16";
const CARD = "#253a33";
const INK = "#f2f1ec";
const INK_2 = "#c9d1cb";
const ACCENT = "#c8f25a";
const GOLD = "#f5c84b";
const CONFETTI = ["#c8f25a", "#ff7ab6", "#ff9f4a", "#7cc8ff", "#b69cff", GOLD];

async function photo(): Promise<string | null> {
  try {
    const buf = await readFile(join(process.cwd(), "public/photo-row/restaurant-dinner.jpg"));
    return `data:image/jpeg;base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

export default async function Image() {
  const [{ fonts, hasSerif, hasSans }, img] = await Promise.all([friendModeFonts(), photo()]);
  const serif = hasSerif ? "Instrument Serif" : "Georgia, serif";
  const bits = [
    [30, 18, 0], [380, 22, 1], [560, 34, 2], [590, 170, 3], [560, 330, 4], [592, 460, 5], [200, 604, 0], [470, 606, 1],
  ];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: CANVAS, color: INK, fontFamily: hasSans ? "Manrope" : "system-ui, sans-serif" }}>
        {bits.map(([x, y, c], i) => (
          <div key={i} style={{ display: "flex", position: "absolute", left: `${x}px`, top: `${y}px`, width: "14px", height: "20px", borderRadius: "3px", background: CONFETTI[c], transform: `rotate(${i * 37}deg)` }} />
        ))}
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "620px", padding: "60px 0 56px 68px" }}>
          <div style={{ display: "flex", fontSize: "20px", fontWeight: 600, letterSpacing: "4px", color: GOLD }}>BIRTHDAYS, BY LEAF</div>
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div style={{ display: "flex", flexDirection: "column", fontFamily: serif, fontSize: "92px", lineHeight: 0.95 }}>
              <div style={{ display: "flex" }}>Your</div>
              <div style={{ display: "flex", color: "#ff7ab6", fontStyle: "italic" }}>birthday,</div>
              <div style={{ display: "flex" }}>planned.</div>
            </div>
            <div style={{ display: "flex", fontSize: "25px", lineHeight: 1.4, color: INK_2, maxWidth: "500px" }}>
              Pick the spots. Friends vote. Leaf books it. No app needed.
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div style={{ display: "flex", padding: "12px 26px", borderRadius: "999px", background: ACCENT, color: CANVAS, fontSize: "22px", fontWeight: 600 }}>Plan my birthday · free</div>
            <div style={{ display: "flex", fontSize: "22px", color: INK_2 }}>{SITE_HOST}/birthday</div>
          </div>
        </div>
        <div style={{ display: "flex", position: "relative", width: "580px", height: "630px", padding: "36px 36px 36px 0" }}>
          <div style={{ display: "flex", position: "relative", width: "544px", height: "558px", borderRadius: "36px", overflow: "hidden", background: CARD }}>
            {img && (
              <img src={img} alt="" width={544} height={558} style={{ width: "544px", height: "558px", objectFit: "cover", borderRadius: "36px" }} />
            )}
            <div style={{ display: "flex", position: "absolute", left: 0, right: 0, bottom: 0, height: "330px", background: "linear-gradient(to top, rgba(16,26,22,0.95), rgba(16,26,22,0))" }} />
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", position: "absolute", left: "28px", right: "28px", bottom: "28px" }}>
              <div style={{ display: "flex", maxWidth: "380px", padding: "12px 18px", borderRadius: "22px", borderBottomLeftRadius: "6px", background: CARD, fontSize: "21px", lineHeight: 1.3 }}>
                Maya&apos;s birthday is coming up and Leaf is planning it. Pick where and when.
              </div>
              <div style={{ display: "flex", alignSelf: "flex-start", padding: "10px 18px", borderRadius: "16px", background: GOLD, color: CANVAS, fontSize: "21px", fontWeight: 600 }}>
                Sat, Jan 16 · 7 can make it
              </div>
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size, ...(fonts.length ? { fonts } : {}) },
  );
}

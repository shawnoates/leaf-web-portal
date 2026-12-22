import { ImageResponse } from "next/og";
import { SITE_HOST } from "@/lib/site";
import { friendModeFonts } from "@/lib/og-fonts";
import { fetchCrewInvite, firstName, partyNight } from "../../../crew/join/[code]/fetch-invite";

// 1200x630 unfurl card for a birthday party's invite link: this party's own
// sealed envelope, the same one the invite page opens (PartyEnvelope). The
// seal is the host's initial while guests are still picking the night (no
// date that could be mistaken for it); once the night is set, the seal is
// that date and the text says where.
//
// Satori (what next/og rasterizes with) takes no stylesheets or app fonts,
// and every multi-child element must be display:flex.
export const dynamic = "force-dynamic";

export const alt = "An invitation to a birthday on Leaf";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const CANVAS = "#101a16";
const INK = "#f2f1ec";
const INK_2 = "#c9d1cb";
const MUTED = "#a3aca6";
const GOLD = "#f5c84b";
const CONFETTI = ["#c8f25a", "#ff7ab6", "#ff9f4a", "#7cc8ff", "#b69cff", GOLD];

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

const EW = 470; // envelope
const EH = 300;

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [invite, { fonts, hasSerif: serif, hasSans: sans }] = await Promise.all([fetchCrewInvite(code), friendModeFonts()]);

  const host = invite ? firstName(invite.ownerName) : "";
  const name = clip(invite?.name || "A birthday", 32);
  const night = partyNight(invite);
  const eyebrow = night ? "YOU'RE INVITED" : "SEALED FOR YOU";
  const sub = night
    ? `${night.date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/New_York" })}${night.place ? ` · ${night.place}` : ""}`
    : host ? `${host} wants you there. Open it to pick a night.` : "Open it to pick a night.";
  const nameSize = name.length <= 16 ? 84 : name.length <= 24 ? 68 : 56;
  const serifFont = serif ? "Instrument Serif" : sans ? "Manrope" : "system-ui, sans-serif";

  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: "64px",
          padding: "0 72px",
          background: `radial-gradient(circle at 26% 55%, #3b3220 0%, ${CANVAS} 58%)`,
          color: INK,
          fontFamily: sans ? "Manrope" : "system-ui, -apple-system, sans-serif",
        }}
      >
        <div style={{ display: "flex", position: "relative", width: `${EW}px`, height: `${EH}px`, flexShrink: 0 }}>
          {/* The card peeking out of the bottom, then the envelope over it. */}
          <div style={{ display: "flex", position: "absolute", left: "22px", right: "22px", bottom: "-14px", height: "40px", borderRadius: "10px", background: "#f7f2e6" }} />
          <svg width={EW} height={EH} viewBox={`0 0 ${EW} ${EH}`} style={{ position: "absolute", left: 0, top: 0 }}>
            <defs>
              <linearGradient id="body" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#e9c46a" />
                <stop offset="100%" stopColor="#d4a63a" />
              </linearGradient>
              <linearGradient id="flap" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f0cf7a" />
                <stop offset="100%" stopColor="#dcb04a" />
              </linearGradient>
            </defs>
            <rect x="0" y="0" width={EW} height={EH} rx="18" fill="url(#body)" />
            <polygon points={`0,${EH} ${EW / 2},${EH * 0.5} ${EW},${EH}`} fill="#cf9f35" opacity="0.55" />
            <polygon points={`0,0 ${EW},0 ${EW / 2},${EH * 0.58}`} fill="url(#flap)" />
          </svg>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              position: "absolute",
              left: `${EW / 2 - 46}px`,
              top: `${EH * 0.58 - 46}px`,
              width: "92px",
              height: "92px",
              borderRadius: "46px",
              background: "radial-gradient(circle at 40% 35%, #ff9fc8 0%, #d2367a 100%)",
              color: "#ffffff",
              boxShadow: "0 8px 18px rgba(0,0,0,0.35)",
            }}
          >
            {night ? (
              <>
                <div style={{ display: "flex", fontSize: "15px", letterSpacing: "2px", fontWeight: 700 }}>
                  {night.date.toLocaleDateString("en-US", { month: "short", timeZone: "America/New_York" }).toUpperCase()}
                </div>
                <div style={{ display: "flex", fontSize: "42px", lineHeight: 0.9, fontFamily: serifFont }}>
                  {night.date.toLocaleDateString("en-US", { day: "numeric", timeZone: "America/New_York" })}
                </div>
              </>
            ) : (
              <div style={{ display: "flex", fontSize: "52px", lineHeight: 1, fontFamily: serifFont }}>{(host || "L").slice(0, 1).toUpperCase()}</div>
            )}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", flex: 1 }}>
          <div style={{ display: "flex", gap: "8px" }}>
            {CONFETTI.map((c) => (
              <div key={c} style={{ display: "flex", width: "34px", height: "8px", borderRadius: "4px", background: c }} />
            ))}
          </div>
          <div style={{ display: "flex", fontSize: "22px", fontWeight: 600, letterSpacing: "4px", color: GOLD }}>{eyebrow}</div>
          <div style={{ display: "flex", fontSize: `${nameSize}px`, lineHeight: 0.98, fontFamily: serifFont }}>{name}</div>
          <div style={{ display: "flex", fontSize: "28px", lineHeight: 1.3, color: INK_2 }}>{sub}</div>
          <div style={{ display: "flex", fontSize: "22px", color: MUTED, marginTop: "8px" }}>{SITE_HOST}</div>
        </div>
      </div>
    ),
    {
      ...size,
      ...(fonts.length ? { fonts } : {}),
    },
  );
}

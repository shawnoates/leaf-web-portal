"use client";

/**
 * /birthday's picks on a map: a pin per spot (a picked one shows its pick
 * number, the same as its card), the party's area as a dot, Leaf's "worth the trip" picks in pink,
 * the picked ones in green. Tapping a pin brings its card into view; the
 * card in view (or hovered) lifts its pin. Pan the map and "Search this area"
 * looks again around its middle.
 *
 * Rides the Maps JS API the site already loads (ensureGooglePlaces). Renders
 * nothing if it isn't available, so the page works the same without it.
 */

import { useEffect, useRef, useState } from "react";
import { ensureGooglePlaces } from "@/lib/google-places";
import type { PartyPlace } from "@/lib/birthday";

// The page's dark palette, quiet enough for the pins to read.
const DARK: google.maps.MapTypeStyle[] = [
  { elementType: "geometry", stylers: [{ color: "#16231e" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#8a9b93" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0f1a16" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#25352f" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#2f443b" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#0b1411" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "administrative.land_parcel", stylers: [{ visibility: "off" }] },
];

const GREEN = "#c8f25a";
const PINK = "#ff7ab6";

function pinIcon(label: string, { fill, ink, ring, big }: { fill: string; ink: string; ring: string; big: boolean }): google.maps.Icon {
  const r = (big ? 17 : 13) - (label ? 0 : 4);
  const size = r * 2 + 6;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="${fill}" stroke="${ring}" stroke-width="3"/><text x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="Manrope,Arial,sans-serif" font-size="${big ? 15 : 12}" font-weight="800" fill="${ink}">${label}</text></svg>`;
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new google.maps.Size(size, size),
    anchor: new google.maps.Point(size / 2, size / 2),
  };
}

export default function PartyPicksMap({
  places, picked, center, active, onPin, onSearchArea,
}: {
  places: PartyPlace[];
  /** Picked placeIds, in pick order. */
  picked: string[];
  center: { lat: number; lng: number } | null;
  /** The card in view or hovered. */
  active: string | null;
  onPin: (placeId: string) => void;
  /** Look for spots around the panned map's middle. */
  onSearchArea?: (at: { lat: number; lng: number }) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const markers = useRef(new Map<string, google.maps.Marker>());
  const onPinRef = useRef(onPin);
  useEffect(() => { onPinRef.current = onPin; }, [onPin]);
  const [status, setStatus] = useState<"loading" | "up" | "off">("loading");
  const mapRef = useRef<google.maps.Map | null>(null);
  // Moved away from the picks by hand: offer to search there.
  const [panned, setPanned] = useState(false);
  // The key refused on this site (Google calls gm_authFailure): hide the map, not show Google's error box.
  useEffect(() => {
    const w = window as unknown as { gm_authFailure?: () => void };
    const before = w.gm_authFailure;
    w.gm_authFailure = () => { setStatus("off"); before?.(); };
    return () => { w.gm_authFailure = before; };
  }, []);
  const pins = places.filter((p) => typeof p.lat === "number" && typeof p.lng === "number");
  const pinsKey = JSON.stringify([pins.map((p) => p.placeId), center?.lat, center?.lng]);

  // The map and its pins: once per list of places.
  useEffect(() => {
    let cancelled = false;
    const made = markers.current;
    (async () => {
      if (!pins.length) return;
      const ok = await ensureGooglePlaces();
      if (cancelled || !boxRef.current) return;
      if (!ok) { setStatus("off"); return; }
      const map = new google.maps.Map(boxRef.current, {
        disableDefaultUI: true,
        zoomControl: true,
        gestureHandling: "cooperative",
        clickableIcons: false,
        keyboardShortcuts: false,
        styles: DARK,
        backgroundColor: "#16231e",
      });
      const bounds = new google.maps.LatLngBounds();
      if (center) {
        new google.maps.Marker({
          map, position: center, title: "Your area", zIndex: 1, clickable: false,
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: 6, fillColor: "#ffffff", fillOpacity: 1, strokeColor: "#7cc8ff", strokeWeight: 4 },
        });
        bounds.extend(center);
      }
      pins.forEach((p, i) => {
        const m = new google.maps.Marker({ map, position: { lat: p.lat!, lng: p.lng! }, title: p.name, label: undefined, zIndex: 10 + i });
        m.set("n", String(i + 1));
        m.addListener("click", () => onPinRef.current(p.placeId));
        made.set(p.placeId, m);
        bounds.extend({ lat: p.lat!, lng: p.lng! });
      });
      map.fitBounds(bounds, 28);
      google.maps.event.addListenerOnce(map, "idle", () => {
        const z = map.getZoom();
        if (typeof z === "number" && z > 15) map.setZoom(15);
      });
      // Only the user's own moves, not fitBounds.
      map.addListener("dragend", () => setPanned(true));
      mapRef.current = map;
      setPanned(false);
      setStatus("up");
    })();
    return () => {
      cancelled = true;
      for (const m of made.values()) m.setMap(null);
      made.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinsKey]);

  // Pin looks: picked (green, its pick number), worth the trip (pink), the rest; the active one bigger and on top.
  const looksKey = JSON.stringify([picked, active, status]);
  useEffect(() => {
    if (status !== "up") return;
    pins.forEach((p, i) => {
      const m = markers.current.get(p.placeId);
      if (!m) return;
      const pick = picked.indexOf(p.placeId);
      const big = active === p.placeId;
      m.setIcon(pinIcon(pick >= 0 ? String(pick + 1) : "", pick >= 0
        ? { fill: GREEN, ink: "#0f1a16", ring: "#0f1a16", big }
        : p.nearby === false
        ? { fill: "#1b2b25", ink: PINK, ring: PINK, big }
        : { fill: "#1b2b25", ink: "#eef2ef", ring: big ? GREEN : "#eef2ef", big }));
      m.setZIndex(big ? 1000 : pick >= 0 ? 100 + i : 10 + i);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looksKey]);

  if (!pins.length || status === "off") return null;
  return (
    <div className="relative overflow-hidden rounded-[22px] ring-1 ring-fm-line-dim">
      <div ref={boxRef} className="h-[200px] w-full bg-[#16231e] lg:h-[260px]" aria-label="Map of Leaf's picks" role="region" />
      {status === "up" && panned && onSearchArea && (
        <button
          type="button"
          onClick={() => { const c = mapRef.current?.getCenter(); if (c) { setPanned(false); onSearchArea({ lat: c.lat(), lng: c.lng() }); } }}
          className="absolute left-1/2 top-2.5 -translate-x-1/2 rounded-full bg-fm-accent px-4 py-2 text-[13px] font-extrabold text-fm-canvas shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition hover:brightness-105"
        >
          Search this area
        </button>
      )}
      {status === "up" && (
        <div className="pointer-events-none absolute bottom-2 left-2 flex gap-1.5 text-[11px] font-bold">
          <span className="rounded-full bg-fm-canvas/85 px-2 py-1 text-[#7cc8ff]">● Your area</span>
          {pins.some((p) => p.nearby === false) && <span className="rounded-full bg-fm-canvas/85 px-2 py-1" style={{ color: PINK }}>● Worth the trip</span>}
        </div>
      )}
    </div>
  );
}

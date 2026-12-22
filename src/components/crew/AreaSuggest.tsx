"use client";

/**
 * A "where?" box (/birthday, Start a crew): typed text plus Google's
 * neighborhood / city suggestions under it. Picking one hands back its coordinates,
 * so the picks search where they meant; typing without picking still works
 * (the server geocodes the text, as before).
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { MapPin } from "lucide-react";
import { ensureGooglePlaces } from "@/lib/google-places";

type Prediction = google.maps.places.AutocompletePrediction;

// The ads run in NYC: lean the suggestions there (not a hard limit).
const NYC = { lat: 40.7128, lng: -74.006 };

export default function AreaSuggest({ value, onType, onPick, onMiss, inputRef, className, placeholder, label, labelledBy, icon = true }: {
  value: string;
  onType: (text: string) => void;
  onPick: (place: { label: string; lat: number; lng: number }) => void;
  /** Google had no point for the one picked: its full name, to look up instead. */
  onMiss?: (name: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  className: string;
  placeholder: string;
  /** The box's name for screen readers: its own, or the id of the text that names it. */
  label?: string;
  labelledBy?: string;
  /** The pin inside the box (leave room for it: pl-11). */
  icon?: boolean;
}) {
  const [list, setList] = useState<Prediction[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const service = useRef<google.maps.places.AutocompleteService | null>(null);
  const token = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const asked = useRef("");

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const lookup = (text: string) => {
    if (timer.current) clearTimeout(timer.current);
    const q = text.trim();
    if (q.length < 2) { setList([]); setOpen(false); return; }
    timer.current = setTimeout(async () => {
      if (!(await ensureGooglePlaces())) return;
      const g = window.google.maps;
      service.current ||= new g.places.AutocompleteService();
      token.current ||= new g.places.AutocompleteSessionToken();
      asked.current = q;
      service.current.getPlacePredictions(
        { input: q, types: ["(regions)"], locationBias: { center: NYC, radius: 50000 }, sessionToken: token.current },
        (preds, status) => {
          if (asked.current !== q) return; // a newer keystroke's answer is on its way
          const ok = status === g.places.PlacesServiceStatus.OK && preds?.length;
          setList(ok ? preds.slice(0, 5) : []);
          setOpen(Boolean(ok));
          setActive(-1);
        },
      );
    }, 150);
  };

  const pick = (p: Prediction) => {
    const label = p.structured_formatting?.main_text || p.description;
    if (timer.current) clearTimeout(timer.current);
    asked.current = "";
    onType(label);
    setList([]); setOpen(false);
    const g = window.google?.maps;
    if (!g) return;
    new g.places.PlacesService(document.createElement("div")).getDetails(
      { placeId: p.place_id, fields: ["geometry"], sessionToken: token.current || undefined },
      (place, status) => {
        token.current = null; // a pick ends the session (Google bills it as one)
        const loc = status === g.places.PlacesServiceStatus.OK ? place?.geometry?.location : null;
        if (loc) onPick({ label, lat: loc.lat(), lng: loc.lng() });
        else onMiss?.(p.description);
      },
    );
  };

  return (
    <span className="relative block">
      {icon && <MapPin size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fm-accent" aria-hidden />}
      <input
        ref={inputRef}
        className={className}
        value={value}
        onChange={(e) => { onType(e.target.value); lookup(e.target.value); }}
        onFocus={() => { if (list.length) setOpen(true); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !list.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, list.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
          else if (e.key === "Enter" && active >= 0) { e.preventDefault(); pick(list[active]); }
          else if (e.key === "Escape") setOpen(false);
        }}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="next"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-label={label}
        aria-labelledby={labelledBy}
      />
      {open && list.length > 0 && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-30 m-0 mt-1.5 list-none overflow-hidden rounded-2xl border border-fm-line bg-fm-surface p-1 shadow-xl">
          {list.map((p, i) => (
            <li
              key={p.place_id}
              role="option"
              aria-selected={i === active}
              onPointerDown={(e) => { e.preventDefault(); pick(p); }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-baseline gap-2 rounded-xl px-3.5 py-3 text-[15px] ${i === active ? "bg-fm-canvas" : ""}`}
            >
              <span className="font-bold text-fm-ink">{p.structured_formatting?.main_text || p.description}</span>
              <span className="truncate text-[13px] text-fm-muted">{p.structured_formatting?.secondary_text}</span>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

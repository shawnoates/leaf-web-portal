"use client";

import { useEffect, useRef, useState, useCallback, type ReactNode } from "react";

declare global {
  interface Window {
    __googleMapsCallback?: () => void;
  }
}

interface Venue {
  name: string;
  address: string;
  placeId: string;
  /** "address" when Google matched a street address, not a business or landmark. */
  kind?: "place" | "address";
  /** Google's whole line, "123 Main St, Brooklyn, NY, USA". */
  description?: string;
}

const ADDRESS_TYPES = ["street_address", "premise", "subpremise", "route", "geocode"];

function predictionKind(p: google.maps.places.AutocompletePrediction): "place" | "address" {
  const types = p.types || [];
  if (types.includes("establishment") || types.includes("point_of_interest")) return "place";
  return types.some((t) => ADDRESS_TYPES.includes(t)) ? "address" : "place";
}

interface VenueSearchProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (venue: Venue) => void;
  placeholder?: string;
  className?: string;
  /**
   * When true, on first mount with a non-empty `value`, run a Places
   * autocomplete query for that string and auto-select the top match.
   * Used to upgrade a free-text venue name (e.g. from a marketplace prefill)
   * into a real Place with placeId without forcing the user to click.
   */
  autoResolveInitial?: boolean;
  /**
   * One more row under the places for what's typed ("Watch for 'Nets vs
   * Rockets'"), shown from 3 letters on even when Google finds nothing.
   * `first` puts it above the places.
   */
  extraOption?: (query: string) => { content: ReactNode; onSelect: () => void; first?: boolean } | null;
  autoFocus?: boolean;
  /** Only businesses and landmarks: no cities, regions or street addresses (a party needs a venue). */
  onlyPlaces?: boolean;
}

let googleMapsLoading = false;
let googleMapsLoaded = false;

function loadGoogleMaps(): Promise<void> {
  if (googleMapsLoaded) return Promise.resolve();
  if (googleMapsLoading) {
    return new Promise((resolve) => {
      const check = setInterval(() => {
        if (googleMapsLoaded) {
          clearInterval(check);
          resolve();
        }
      }, 100);
    });
  }

  googleMapsLoading = true;
  return new Promise((resolve) => {
    const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    if (!key) {
      console.warn("Google Maps API key not set");
      googleMapsLoading = false;
      resolve();
      return;
    }
    // If Google Maps is already loaded (e.g., by CityAutocomplete), skip
    if (window.google?.maps?.places) {
      googleMapsLoaded = true;
      googleMapsLoading = false;
      resolve();
      return;
    }
    window.__googleMapsCallback = () => {
      googleMapsLoaded = true;
      googleMapsLoading = false;
      resolve();
    };
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${key}&libraries=places&callback=__googleMapsCallback`;
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  });
}

export default function VenueSearch({
  value,
  onChange,
  onSelect,
  placeholder = "Search for a venue...",
  className = "",
  autoResolveInitial = false,
  extraOption,
  autoFocus = false,
  onlyPlaces = false,
}: VenueSearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const autocompleteRef = useRef<google.maps.places.AutocompleteService | null>(null);
  const placesRef = useRef<google.maps.places.PlacesService | null>(null);
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompletePrediction[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Hold latest onSelect + initial value in refs so the mount-only effect below
  // doesn't capture stale closures and doesn't need to re-run on every render.
  const onSelectRef = useRef(onSelect);
  useEffect(() => { onSelectRef.current = onSelect; }, [onSelect]);
  const initialValueRef = useRef(value);
  const selectionSeqRef = useRef(0);

  // A prediction's secondary_text is "Varick Street, New York, NY, USA" for a
  // business: no street number, no zip. That string is what gets saved as the
  // venue's address, so ask Place Details for the real one and only fall back
  // to the short text when the lookup fails.
  const resolveFullAddress = (
    prediction: google.maps.places.AutocompletePrediction,
    done: (address: string) => void,
  ) => {
    const fallback = prediction.structured_formatting.secondary_text || "";
    if (!placesRef.current) return done(fallback);
    placesRef.current.getDetails(
      { placeId: prediction.place_id, fields: ["formatted_address"] },
      (place, status) => {
        const ok = status === google.maps.places.PlacesServiceStatus.OK;
        done((ok && place?.formatted_address) || fallback);
      },
    );
  };
  const autoResolvedRef = useRef(false);

  useEffect(() => {
    loadGoogleMaps().then(() => {
      if (!window.google) return;
      autocompleteRef.current = new window.google.maps.places.AutocompleteService();
      // PlacesService needs a div (or map) element
      const div = document.createElement("div");
      placesRef.current = new window.google.maps.places.PlacesService(div);

      // Auto-resolve the prefilled value to a real Place so we capture placeId
      // (and a normalized address) without the user having to click a suggestion.
      const initial = initialValueRef.current.trim();
      if (autoResolveInitial && !autoResolvedRef.current && initial.length >= 2) {
        autoResolvedRef.current = true;
        autocompleteRef.current.getPlacePredictions(
          { input: initial },
          (predictions, status) => {
            if (
              status !== google.maps.places.PlacesServiceStatus.OK ||
              !predictions ||
              predictions.length === 0
            ) {
              return;
            }
            const best = predictions[0];
            resolveFullAddress(best, (address) => {
              onSelectRef.current({ name: best.structured_formatting.main_text, address, placeId: best.place_id });
            });
          },
        );
      }
    });
  }, [autoResolveInitial]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const fetchSuggestions = useCallback((input: string) => {
    if (!autocompleteRef.current || input.length < 2) {
      setSuggestions([]);
      setShowDropdown(input.trim().length >= 3);
      return;
    }

    autocompleteRef.current.getPlacePredictions(
      onlyPlaces ? { input, types: ["establishment"] } : { input },
      (predictions, status) => {
        if (status === google.maps.places.PlacesServiceStatus.OK && predictions) {
          setSuggestions(predictions);
          setShowDropdown(true);
          setSelectedIndex(-1);
        } else {
          setSuggestions([]);
          // Nothing from Google: the extra row (if any) still shows.
          setShowDropdown(input.trim().length >= 3);
        }
      }
    );
  }, [onlyPlaces]);

  const handleSelect = (prediction: google.maps.places.AutocompletePrediction) => {
    const venueName = prediction.structured_formatting.main_text;
    onChange(venueName);
    const seq = ++selectionSeqRef.current;
    resolveFullAddress(prediction, (address) => {
      if (seq !== selectionSeqRef.current) return;
      onSelect({ name: venueName, address, placeId: prediction.place_id, kind: predictionKind(prediction), description: prediction.description });
    });
    setSuggestions([]);
    setShowDropdown(false);
  };

  const extra = extraOption && value.trim().length >= 3 ? extraOption(value.trim()) : null;
  // The rows in order, places and the extra one, for the keyboard.
  const rows: ({ kind: "place"; p: google.maps.places.AutocompletePrediction } | { kind: "extra" })[] = [
    ...(extra?.first ? [{ kind: "extra" as const }] : []),
    ...suggestions.map((p) => ({ kind: "place" as const, p })),
    ...(extra && !extra.first ? [{ kind: "extra" as const }] : []),
  ];
  const pick = (row: (typeof rows)[number]) => {
    if (row.kind === "place") handleSelect(row.p);
    else { extra?.onSelect(); setSuggestions([]); setShowDropdown(false); }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showDropdown || rows.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => Math.min(prev + 1, rows.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === "Enter" && selectedIndex >= 0) {
      e.preventDefault();
      pick(rows[selectedIndex]);
    } else if (e.key === "Escape") {
      setShowDropdown(false);
    }
  };

  return (
    <div ref={wrapperRef} className="relative">
      <div className="relative">
        <input
          ref={inputRef}
          type="search"
          name="venue-search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-lpignore="true"
          data-1p-ignore
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            selectionSeqRef.current++;
            // The extra row doesn't wait on Google (or need it to answer at all).
            if (extraOption && e.target.value.trim().length >= 3) setShowDropdown(true);
            fetchSuggestions(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          autoFocus={autoFocus}
          onFocus={() => {
            if (suggestions.length > 0) setShowDropdown(true);
            else if (value.trim().length >= 2) fetchSuggestions(value);
          }}
          placeholder={placeholder}
          className={className}
        />
      </div>
      {showDropdown && rows.length > 0 && (
        <ul className={`absolute z-50 left-0 right-0 bg-white text-zinc-900 border border-zinc-200 shadow-lg mt-1 overflow-y-auto rounded-lg ${extra ? "max-h-80" : "max-h-60"}`}>
          {rows.map((row, i) =>
            row.kind === "place" ? (
              <li
                key={row.p.place_id}
                onMouseDown={() => pick(row)}
                onMouseEnter={() => setSelectedIndex(i)}
                className={`px-4 py-3 text-sm cursor-pointer transition-colors ${
                  i === selectedIndex ? "bg-zinc-100" : "hover:bg-zinc-50"
                }`}
              >
                <span className="font-medium">{row.p.structured_formatting.main_text}</span>
                <span className="text-zinc-400 ml-1 text-xs">{row.p.structured_formatting.secondary_text}</span>
              </li>
            ) : (
              <li
                key="extra"
                onMouseDown={() => pick(row)}
                onMouseEnter={() => setSelectedIndex(i)}
                className={`cursor-pointer transition-colors ${extra?.first ? "border-b" : "border-t"} border-zinc-200 ${i === selectedIndex ? "bg-zinc-100" : "hover:bg-zinc-50"}`}
              >
                {extra?.content}
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

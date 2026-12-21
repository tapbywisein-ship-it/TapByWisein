import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { MapPin, ExternalLink, Search, Loader2, X } from 'lucide-react';
import { loadGoogleMaps, hasGoogleMapsKey, mapsDirectionsUrl } from '@/lib/googleMaps';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface PickedLocation {
  /** Venue / display name, e.g. "Google Hyderabad". */
  name: string;
  /** Full formatted address. */
  address: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  latitude: number;
  longitude: number;
  placeId: string;
}

interface Props {
  /** Current coordinates, if a place was already chosen (drives the map preview). */
  latitude?: number | null;
  longitude?: number | null;
  placeId?: string | null;
  onPick: (loc: PickedLocation) => void;
}

interface SuggestionItem {
  id: string;
  mainText: string;
  secondaryText: string;
  prediction: any;
}

/** Reads city/state/country/pincode out of a Place's addressComponents. */
function parseComponents(components: any[]): Pick<PickedLocation, 'city' | 'state' | 'country' | 'pincode'> {
  const out = { city: '', state: '', country: '', pincode: '' };
  for (const c of components ?? []) {
    const types: string[] = c.types ?? [];
    const long = c.longText ?? c.long_name ?? '';
    if (types.includes('postal_code')) out.pincode = long;
    else if (types.includes('country')) out.country = long;
    else if (types.includes('administrative_area_level_1')) out.state = long;
    // Prefer locality; fall back to postal_town / sublocality for places that lack a city.
    else if (types.includes('locality')) out.city = long;
    else if (!out.city && (types.includes('postal_town') || types.includes('sublocality'))) out.city = long;
  }
  return out;
}

/**
 * Google Places venue search with a live map preview.
 * Renders a themed search input matching the app's light/dark theme and shows
 * live autocomplete recommendations as the user types. Picking a suggestion
 * fills the parent's address fields and stores coordinates + place id.
 */
export function LocationPicker({ latitude, longitude, placeId, onPick }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const mapObj = useRef<any>(null);
  const markerObj = useRef<any>(null);
  const placesLibRef = useRef<any>(null);
  const sessionTokenRef = useRef<any>(null);
  const reqIdRef = useRef(0);

  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string>('');
  const [ready, setReady] = useState(false);

  // Preload Google Maps Places library once.
  useEffect(() => {
    if (!hasGoogleMapsKey) {
      setError('Location search is disabled — set VITE_GOOGLE_MAPS_API_KEY.');
      return;
    }
    let cancelled = false;

    loadGoogleMaps()
      .then(async () => {
        if (cancelled) return;
        const lib = (await (window as any).google.maps.importLibrary('places')) as any;
        if (cancelled) return;
        placesLibRef.current = lib;
        setReady(true);
      })
      .catch((e) => !cancelled && setError(e.message || 'Failed to load Google Maps'));

    return () => {
      cancelled = true;
    };
  }, []);

  // Close suggestions when clicking outside.
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Fetch autocomplete recommendations whenever the user types.
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || !ready || !placesLibRef.current) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    const requestId = ++reqIdRef.current;
    const timer = window.setTimeout(async () => {
      const { AutocompleteSuggestion, AutocompleteSessionToken } = placesLibRef.current;
      if (!AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
        setError('Places Autocomplete is unavailable with the current Maps API key.');
        return;
      }

      if (!sessionTokenRef.current && AutocompleteSessionToken) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setSearching(true);
      setError('');
      try {
        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current ?? undefined,
        });
        if (requestId !== reqIdRef.current) return;

        const items: SuggestionItem[] = (res?.suggestions ?? [])
          .map((s: any, idx: number) => {
            const p = s?.placePrediction;
            if (!p) return null;
            const mainText =
              p.mainText?.text ?? p.text?.text ?? '';
            const secondaryText =
              p.secondaryText?.text ?? '';
            if (!mainText) return null;
            return {
              id: p.placeId || `${idx}-${mainText}`,
              mainText,
              secondaryText,
              prediction: p,
            };
          })
          .filter(Boolean) as SuggestionItem[];

        setSuggestions(items);
        setActiveIndex(-1);
        setOpen(true);
      } catch {
        if (requestId !== reqIdRef.current) return;
        setSuggestions([]);
        setError('Could not load location suggestions. Check your connection or API key.');
      } finally {
        if (requestId === reqIdRef.current) setSearching(false);
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [query, ready]);

  const selectSuggestion = async (item: SuggestionItem) => {
    setOpen(false);
    setSearching(true);
    setError('');
    try {
      const place = item.prediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'addressComponents', 'id'],
      });
      const lat = place.location?.lat();
      const lng = place.location?.lng();
      if (lat == null || lng == null) {
        setError('Could not retrieve coordinates for this location.');
        return;
      }
      const parts = parseComponents(place.addressComponents ?? []);
      const displayLabel = [item.mainText, item.secondaryText].filter(Boolean).join(', ');
      setQuery(place.formattedAddress || displayLabel || item.mainText);
      // Reset session token after completing a selection.
      sessionTokenRef.current = null;
      onPick({
        name: place.displayName ?? item.mainText,
        address: place.formattedAddress ?? displayLabel,
        latitude: lat,
        longitude: lng,
        placeId: place.id ?? '',
        ...parts,
      });
    } catch {
      setError('Failed to fetch details for the selected location.');
    } finally {
      setSearching(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!open || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      void selectSuggestion(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  // Render / update the map preview whenever coordinates change.
  useEffect(() => {
    if (latitude == null || longitude == null || !mapRef.current) return;
    let cancelled = false;

    loadGoogleMaps()
      .then(async () => {
        if (cancelled || !mapRef.current) return;
        const { Map, Marker } = (await (window as any).google.maps.importLibrary('maps')) as any;
        const pos = { lat: latitude, lng: longitude };

        if (!mapObj.current) {
          mapObj.current = new Map(mapRef.current, {
            center: pos,
            zoom: 15,
            disableDefaultUI: true,
            clickableIcons: false,
          });
          // Any click on the map opens Google Maps navigation in a new tab.
          mapObj.current.addListener('click', () => {
            window.open(mapsDirectionsUrl(latitude, longitude, placeId), '_blank', 'noopener');
          });
        } else {
          mapObj.current.setCenter(pos);
        }

        if (!markerObj.current) {
          markerObj.current = new Marker({ map: mapObj.current, position: pos });
        } else {
          markerObj.current.setPosition(pos);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [latitude, longitude, placeId]);

  const hasCoords = latitude != null && longitude != null;

  return (
    <div ref={containerRef} className="space-y-2 relative">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <MapPin className="w-3.5 h-3.5" />
        <span>Search a venue or address</span>
      </div>

      {/* Themed search box matching light/dark page theme */}
      <div className="relative">
        <Search className="w-4 h-4 text-muted-foreground pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          disabled={!ready && !error}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!e.target.value.trim()) setOpen(false);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={!ready && !error ? 'Loading location search…' : 'Search a venue, city, or address…'}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls="location-suggestions-list"
          autoComplete="off"
          className="w-full h-10 pl-9 pr-9 text-base sm:text-xs rounded-xl premium-glass-chip bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary disabled:opacity-60 transition-colors"
        />
        {searching ? (
          <Loader2 className="w-4 h-4 text-muted-foreground animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
              setOpen(false);
              setError('');
            }}
            aria-label="Clear location search"
            className="p-0.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors absolute right-2.5 top-1/2 -translate-y-1/2"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : null}

        {/* Recommendations dropdown */}
        {open && query.trim().length > 0 && (
          <div
            id="location-suggestions-list"
            role="listbox"
            className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-xl border border-border bg-popover text-popover-foreground shadow-lg overflow-hidden max-h-64 overflow-y-auto"
          >
            {searching && suggestions.length === 0 ? (
              <div className="px-3 py-3 text-xs text-muted-foreground flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Searching locations…
              </div>
            ) : suggestions.length === 0 ? (
              <div className="px-3 py-3 text-xs text-muted-foreground">
                No matching locations found.
              </div>
            ) : (
              suggestions.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={idx === activeIndex}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    void selectSuggestion(item);
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`w-full text-left px-3 py-2.5 flex items-start gap-2.5 transition-colors border-b border-border/50 last:border-b-0 ${
                    idx === activeIndex
                      ? 'bg-accent text-accent-foreground'
                      : 'hover:bg-muted/70 text-foreground'
                  }`}
                >
                  <MapPin className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium truncate">{item.mainText}</p>
                    {item.secondaryText && (
                      <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {item.secondaryText}
                      </p>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {error && <p className="text-xs text-amber-600 dark:text-amber-400">{error}</p>}

      {hasCoords && (
        <div className="space-y-1">
          <div
            ref={mapRef}
            role="button"
            tabIndex={0}
            title="Open in Google Maps"
            className="w-full h-44 rounded-xl border border-border overflow-hidden cursor-pointer"
          />
          <a
            href={mapsDirectionsUrl(latitude!, longitude!, placeId)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            <ExternalLink className="w-3 h-3" /> Open in Google Maps
          </a>
        </div>
      )}
    </div>
  );
}

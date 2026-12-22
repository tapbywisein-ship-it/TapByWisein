import { useEffect, useRef, useState } from 'react';
import { MapPin, ExternalLink, Search, X, Loader2 } from 'lucide-react';
import {
  loadGoogleMaps,
  hasGoogleMapsKey,
  mapsDirectionsUrl,
  onGoogleAuthFailure,
} from '@/lib/googleMaps';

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

interface LocationSuggestion {
  id: string;
  primary: string;
  secondary: string;
  resolve: () => Promise<PickedLocation | null>;
}

const MAX_ADDRESS_LEN = 250;

function clipAddress(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > MAX_ADDRESS_LEN ? trimmed.slice(0, MAX_ADDRESS_LEN).trim() : trimmed;
}

/**
 * Simplifies overly specific pasted street+pincode addresses (e.g. "20, Inorbit Mall Rd, ...")
 * into a cleaner landmark/road + city/state string when strict geocoders return zero matches.
 */
export function simplifyAddressQuery(raw: string): string | null {
  const noLeadingHouse = raw.replace(/^\s*\d+[A-Za-z/-]*\s*,\s*/, '');
  const noPincode = noLeadingHouse.replace(/\b\d{5,6}\b/g, '').trim();
  const parts = noPincode
    .split(/\s*,\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 3) {
    return `${parts[0]}, ${parts.slice(-2).join(', ')}`;
  }
  const collapsed = parts.join(', ');
  return collapsed && collapsed !== raw.trim() ? collapsed : null;
}

/** Reads city/state/country/pincode out of a Google Place's addressComponents. */
function parseGoogleComponents(components: any[]): Pick<PickedLocation, 'city' | 'state' | 'country' | 'pincode'> {
  const out = { city: '', state: '', country: '', pincode: '' };
  for (const c of components ?? []) {
    const types: string[] = c.types ?? [];
    const long = c.longText ?? c.long_name ?? '';
    if (types.includes('postal_code')) out.pincode = long;
    else if (types.includes('country')) out.country = long;
    else if (types.includes('administrative_area_level_1')) out.state = long;
    else if (types.includes('locality')) out.city = long;
    else if (!out.city && (types.includes('postal_town') || types.includes('sublocality'))) out.city = long;
  }
  return out;
}

function photonFeatureToPicked(feature: any): PickedLocation | null {
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const [lng, lat] = coords;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;

  const p = feature?.properties ?? {};
  const streetLine = [p.housenumber, p.street].filter(Boolean).join(' ').trim();
  const primary = (p.name || streetLine || p.district || p.city || '').trim();
  const city = (p.city || p.town || p.village || p.county || p.state || '').trim();
  const state = (p.state || p.county || city || '').trim();
  const country = (p.country || '').trim();
  const pincode = (p.postcode || '').trim();

  const fullParts = Array.from(
    new Set([p.name, streetLine, p.district, city, state, pincode, country].filter(Boolean)),
  );
  const address = clipAddress(fullParts.join(', '));
  const osmId = p.osm_id ? `osm:photon:${p.osm_type ?? 'N'}${p.osm_id}` : `osm:photon:${lat.toFixed(5)},${lng.toFixed(5)}`;

  return {
    name: primary || address,
    address,
    city,
    state,
    country,
    pincode,
    latitude: lat,
    longitude: lng,
    placeId: osmId,
  };
}

function nominatimItemToPicked(item: any): PickedLocation | null {
  const lat = Number(item?.lat);
  const lng = Number(item?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const a = item?.address ?? {};
  const streetLine = [a.house_number, a.road].filter(Boolean).join(' ').trim();
  const venue = (item?.name || a.amenity || a.building || a.mall || a.shop || streetLine || '').trim();
  const city = (a.city || a.town || a.village || a.suburb || a.city_district || a.state_district || a.county || '').trim();
  const state = (a.state || a.state_district || city || '').trim();
  const country = (a.country || '').trim();
  const pincode = (a.postcode || '').trim();

  const address = clipAddress(item?.display_name || [venue, city, state, pincode, country].filter(Boolean).join(', '));
  const osmId = item?.osm_id ? `osm:nom:${item.osm_id}` : `osm:nom:${lat.toFixed(5)},${lng.toFixed(5)}`;

  return {
    name: venue || address.split(',')[0]?.trim() || address,
    address,
    city,
    state,
    country,
    pincode,
    latitude: lat,
    longitude: lng,
    placeId: osmId,
  };
}

async function queryPhoton(term: string, signal: AbortSignal): Promise<LocationSuggestion[]> {
  const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(term)}&limit=6`, { signal });
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  const data = await res.json();
  const features = Array.isArray(data?.features) ? data.features : [];
  const out: LocationSuggestion[] = [];
  for (const f of features) {
    const picked = photonFeatureToPicked(f);
    if (!picked) continue;
    const secondary = [picked.city, picked.state, picked.country, picked.pincode]
      .filter((v, idx, arr) => Boolean(v) && v !== picked.name && arr.indexOf(v) === idx)
      .join(', ');
    out.push({
      id: picked.placeId,
      primary: picked.name,
      secondary: secondary || picked.address,
      resolve: async () => picked,
    });
  }
  return out;
}

async function queryNominatim(term: string, signal: AbortSignal): Promise<LocationSuggestion[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(term)}`;
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  const data = await res.json();
  const items = Array.isArray(data) ? data : [];
  const out: LocationSuggestion[] = [];
  for (const item of items) {
    const picked = nominatimItemToPicked(item);
    if (!picked) continue;
    const secondary = [picked.city, picked.state, picked.country, picked.pincode]
      .filter((v, idx, arr) => Boolean(v) && v !== picked.name && arr.indexOf(v) === idx)
      .join(', ');
    out.push({
      id: picked.placeId,
      primary: picked.name,
      secondary: secondary || picked.address,
      resolve: async () => picked,
    });
  }
  return out;
}

async function searchOpenStreetMap(term: string, signal: AbortSignal): Promise<LocationSuggestion[]> {
  let photonErr: unknown = null;
  try {
    const hits = await queryPhoton(term, signal);
    if (hits.length > 0) return hits;
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    photonErr = e;
  }

  let nomErr: unknown = null;
  try {
    const hits = await queryNominatim(term, signal);
    if (hits.length > 0) return hits;
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    nomErr = e;
  }

  // If both providers actually errored (e.g. offline), surface the error instead of pretending 0 hits.
  if (photonErr && nomErr) throw nomErr;

  // For long pasted addresses (house number + local lane + pincode), retry once with simplified query.
  const simplified = simplifyAddressQuery(term);
  if (simplified) {
    try {
      const hits = await queryPhoton(simplified, signal);
      if (hits.length > 0) return hits;
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
    }
    try {
      const hits = await queryNominatim(simplified, signal);
      if (hits.length > 0) return hits;
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
    }
  }

  return [];
}

async function searchGooglePlaces(term: string): Promise<LocationSuggestion[]> {
  await loadGoogleMaps();
  const placesLib = (await (window as any).google.maps.importLibrary('places')) as any;
  const AutocompleteSuggestion = placesLib?.AutocompleteSuggestion;
  if (!AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
    throw new Error('Places AutocompleteSuggestion unavailable');
  }
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({ input: term });
  return (suggestions ?? [])
    .filter((s: any) => s?.placePrediction)
    .map((s: any, idx: number) => {
      const pred = s.placePrediction;
      const primary = pred.mainText?.text || pred.text?.text || '';
      const secondary = pred.secondaryText?.text || '';
      return {
        id: pred.placeId || `gp-${idx}-${primary}`,
        primary,
        secondary,
        resolve: async () => {
          const place = pred.toPlace();
          await place.fetchFields({
            fields: ['displayName', 'formattedAddress', 'location', 'addressComponents', 'id'],
          });
          const lat = place.location?.lat();
          const lng = place.location?.lng();
          if (lat == null || lng == null) return null;
          const parts = parseGoogleComponents(place.addressComponents ?? []);
          return {
            name: place.displayName ?? primary,
            address: clipAddress(place.formattedAddress ?? ([primary, secondary].filter(Boolean).join(', '))),
            latitude: lat,
            longitude: lng,
            placeId: place.id ?? '',
            ...parts,
          };
        },
      };
    });
}

/**
 * Venue & address search with live map preview.
 * Uses Google Places when a valid key + Places API (New) are available, and
 * automatically falls back to OpenStreetMap (Photon + Nominatim) whenever the
 * key is omitted, restricted, or fails at runtime.
 */
export function LocationPicker({ latitude, longitude, placeId, onPick }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const mapObj = useRef<any>(null);
  const markerObj = useRef<any>(null);
  const googleFailedRef = useRef<boolean>(!hasGoogleMapsKey);

  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [networkError, setNetworkError] = useState('');
  const [useEmbedMap, setUseEmbedMap] = useState<boolean>(!hasGoogleMapsKey);

  // Catch asynchronous Google Maps JS auth errors (e.g. RefererNotAllowed, ApiNotActivated).
  useEffect(() => {
    if (!hasGoogleMapsKey) return;
    return onGoogleAuthFailure(() => {
      googleFailedRef.current = true;
      setUseEmbedMap(true);
    });
  }, []);

  // Close dropdown on outside click.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  // Debounced live location lookup.
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setHasSearched(false);
      setNetworkError('');
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setNetworkError('');
      try {
        let results: LocationSuggestion[] = [];
        if (hasGoogleMapsKey && !googleFailedRef.current) {
          try {
            results = await searchGooglePlaces(trimmed);
          } catch {
            // Google key/billing/referrer error — silently fall back to OpenStreetMap.
            googleFailedRef.current = true;
            setUseEmbedMap(true);
            results = await searchOpenStreetMap(trimmed, controller.signal);
          }
        } else {
          results = await searchOpenStreetMap(trimmed, controller.signal);
        }

        if (!controller.signal.aborted) {
          setSuggestions(results);
          setHasSearched(true);
          setOpen(true);
        }
      } catch (e) {
        if ((e as Error)?.name !== 'AbortError' && !controller.signal.aborted) {
          setSuggestions([]);
          setHasSearched(true);
          setNetworkError('Could not load location suggestions right now. Please enter the address manually below.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 320);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  // Render / update Google Map preview when interactive Maps JS is available.
  useEffect(() => {
    if (useEmbedMap || latitude == null || longitude == null || !mapRef.current) return;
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
      .catch(() => {
        if (!cancelled) setUseEmbedMap(true);
      });

    return () => {
      cancelled = true;
    };
  }, [latitude, longitude, placeId, useEmbedMap]);

  const handleSelectSuggestion = async (suggestion: LocationSuggestion) => {
    setOpen(false);
    setLoading(true);
    try {
      const picked = await suggestion.resolve();
      if (picked) {
        setQuery(picked.address || suggestion.primary);
        onPick(picked);
        return;
      }
    } catch {
      googleFailedRef.current = true;
      setUseEmbedMap(true);
      try {
        const controller = new AbortController();
        const fallbackLabel = [suggestion.primary, suggestion.secondary].filter(Boolean).join(', ');
        const osmHits = await searchOpenStreetMap(fallbackLabel, controller.signal);
        const picked = osmHits[0] ? await osmHits[0].resolve() : null;
        if (picked) {
          setQuery(picked.address || suggestion.primary);
          onPick(picked);
          return;
        }
      } catch {
        // Ignore fallback failure and let user type manually.
      }
      setNetworkError('Could not load details for that location. Try searching again or enter manually below.');
    } finally {
      setLoading(false);
    }
  };

  const hasCoords = latitude != null && longitude != null;

  return (
    <div ref={containerRef} className="space-y-2">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <MapPin className="w-3.5 h-3.5 shrink-0" />
        <span>Search a venue or address</span>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          role="combobox"
          aria-expanded={open && (suggestions.length > 0 || hasSearched)}
          aria-autocomplete="list"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0 || hasSearched) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          placeholder="Search venue, street, area, or city…"
          className="w-full h-10 pl-9 pr-9 text-base sm:text-xs rounded-xl premium-glass-chip focus:outline-none focus:ring-2 focus:ring-primary/50 text-foreground placeholder:text-muted-foreground"
        />
        {loading ? (
          <Loader2 className="w-4 h-4 text-muted-foreground animate-spin absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        ) : query.length > 0 ? (
          <button
            type="button"
            aria-label="Clear location search"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
              setHasSearched(false);
              setNetworkError('');
              setOpen(false);
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : null}

        {open && query.trim().length >= 3 && (suggestions.length > 0 || (!loading && hasSearched && !networkError)) && (
          <div
            role="listbox"
            className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 rounded-xl border border-border bg-popover text-popover-foreground shadow-lg max-h-60 overflow-y-auto divide-y divide-border/50"
          >
            {suggestions.length > 0 ? (
              suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="option"
                  onClick={() => handleSelectSuggestion(s)}
                  className="w-full px-3 py-2.5 text-left hover:bg-accent/70 focus:bg-accent/70 focus:outline-none transition-colors flex items-start gap-2.5"
                >
                  <MapPin className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-foreground truncate">{s.primary}</p>
                    {s.secondary && (
                      <p className="text-[11px] text-muted-foreground truncate">{s.secondary}</p>
                    )}
                  </div>
                </button>
              ))
            ) : (
              <div className="px-3 py-2.5 text-xs text-muted-foreground">
                No matching places found — try a nearby landmark or city, or enter manually below.
              </div>
            )}
          </div>
        )}
      </div>

      {networkError && <p className="text-xs text-amber-600">{networkError}</p>}

      {hasCoords && (
        <div className="space-y-1">
          {useEmbedMap ? (
            <div className="w-full h-44 rounded-xl border border-border overflow-hidden">
              <iframe
                title="Event location map preview"
                src={`https://www.google.com/maps?q=${latitude},${longitude}&output=embed`}
                className="w-full h-full border-0"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          ) : (
            <div
              ref={mapRef}
              role="button"
              tabIndex={0}
              title="Open in Google Maps"
              className="w-full h-44 rounded-xl border border-border overflow-hidden cursor-pointer"
            />
          )}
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

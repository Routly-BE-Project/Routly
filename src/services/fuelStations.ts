import type { LatLng } from './types';
import type { FuelType } from './vehicles';

/** What the Fuel chips filter by. */
export type StationKind = 'petrol' | 'diesel' | 'cng' | 'ev';

export const STATION_KINDS: StationKind[] = ['petrol', 'diesel', 'cng', 'ev'];

export const stationKindLabel: Record<StationKind, string> = {
  petrol: 'Petrol',
  diesel: 'Diesel',
  cng: 'CNG',
  ev: 'EV charging',
};

/** One EV connector group ("CCS2 · 60 kW · 2 (1 free)"). */
export interface EvConnector {
  /** "CCS2", "Type 2", "CHAdeMO", "Other". */
  type: string;
  count: number;
  maxKw?: number;
  /** Only when Google reports live availability. */
  available?: number;
}

export interface FuelPrice {
  kind: Exclude<StationKind, 'ev'>;
  /** "₹106.31" */
  text: string;
}

export interface FuelStation {
  id: string;
  name: string;
  address?: string;
  location: LatLng;
  /** What it offers (filtered to what the user asked for). */
  kinds: StationKind[];
  /**
   * True only when Google's fuelOptions / the EV type confirm the kinds. False: inferred
   * from a text search ("CNG station"), shown as "unverified".
   */
  verified: boolean;
  prices: FuelPrice[];
  evConnectors: EvConnector[];
  evConnectorCount?: number;
}

// --- Google Places API (New) response shapes (only the requested fields).

interface Money {
  currencyCode?: string;
  units?: string;
  nanos?: number;
}

export interface GooglePlace {
  id?: string;
  displayName?: { text?: string };
  shortFormattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  types?: string[];
  primaryType?: string;
  fuelOptions?: { fuelPrices?: { type?: string; price?: Money }[] };
  evChargeOptions?: {
    connectorCount?: number;
    connectorAggregation?: {
      type?: string;
      maxChargeRateKw?: number;
      count?: number;
      availableCount?: number;
    }[];
  };
}

/** Google's FuelOptions.FuelPrice.FuelType → our kind (LPG, ethanol blends: ignored). */
export function fuelKindOf(googleType: string | undefined): Exclude<StationKind, 'ev'> | null {
  if (!googleType) return null;
  if (googleType === 'METHANE') return 'cng';
  if (/DIESEL/.test(googleType)) return 'diesel';
  if (/^(REGULAR_UNLEADED|MIDGRADE|PREMIUM|SP\d+)/.test(googleType)) return 'petrol';
  return null;
}

const CONNECTOR_NAMES: Record<string, string> = {
  EV_CONNECTOR_TYPE_CCS_COMBO_2: 'CCS2',
  EV_CONNECTOR_TYPE_CCS_COMBO_1: 'CCS1',
  EV_CONNECTOR_TYPE_TYPE_2: 'Type 2',
  EV_CONNECTOR_TYPE_J1772: 'Type 1',
  EV_CONNECTOR_TYPE_CHADEMO: 'CHAdeMO',
  EV_CONNECTOR_TYPE_TESLA: 'Tesla',
  EV_CONNECTOR_TYPE_UNSPECIFIED_GB_T: 'GB/T',
  EV_CONNECTOR_TYPE_UNSPECIFIED_WALL_OUTLET: 'Wall outlet',
  EV_CONNECTOR_TYPE_NACS: 'NACS',
};

export const connectorName = (type: string | undefined) =>
  (type && CONNECTOR_NAMES[type]) || 'Other';

/** "₹106.31" (INR) or "106.31 USD". */
export function priceText(price: Money | undefined): string | null {
  if (!price || (price.units === undefined && price.nanos === undefined)) return null;
  const value = Number(price.units ?? 0) + (price.nanos ?? 0) / 1e9;
  if (!Number.isFinite(value) || value <= 0) return null;
  const amount = value.toFixed(2);
  return !price.currencyCode || price.currencyCode === 'INR'
    ? `₹${amount}`
    : `${amount} ${price.currencyCode}`;
}

const isEvPlace = (p: GooglePlace) =>
  p.primaryType === 'electric_vehicle_charging_station' ||
  (p.types ?? []).includes('electric_vehicle_charging_station') ||
  !!p.evChargeOptions;

/** A Google place → a station with only Google-confirmed kinds (none if unconfirmed). */
export function toStation(p: GooglePlace): FuelStation | null {
  const lat = p.location?.latitude;
  const lng = p.location?.longitude;
  if (!p.id || typeof lat !== 'number' || typeof lng !== 'number') return null;
  const prices: FuelPrice[] = [];
  const kinds = new Set<StationKind>();
  for (const fp of p.fuelOptions?.fuelPrices ?? []) {
    const kind = fuelKindOf(fp.type);
    if (!kind) continue;
    kinds.add(kind);
    const text = priceText(fp.price);
    if (text && !prices.some((x) => x.kind === kind)) prices.push({ kind, text });
  }
  if (isEvPlace(p)) kinds.add('ev');
  const evConnectors = (p.evChargeOptions?.connectorAggregation ?? []).map((c) => ({
    type: connectorName(c.type),
    count: c.count ?? 0,
    maxKw: c.maxChargeRateKw ? Math.round(c.maxChargeRateKw * 10) / 10 : undefined,
    available: c.availableCount,
  }));
  return {
    id: p.id,
    name: p.displayName?.text?.trim() || 'Fuel station',
    address: p.shortFormattedAddress,
    location: { latitude: lat, longitude: lng },
    kinds: [...kinds],
    verified: kinds.size > 0,
    prices,
    evConnectors,
    evConnectorCount: p.evChargeOptions?.connectorCount,
  };
}

/**
 * Fuel kinds the text-search fallback must cover: each selected fuel (not EV) that no
 * nearby station confirms through fuelOptions. In India that is usually all of them.
 */
export function fallbackKinds(
  selected: StationKind[],
  nearby: FuelStation[],
): Exclude<StationKind, 'ev'>[] {
  return selected.filter(
    (k): k is Exclude<StationKind, 'ev'> =>
      k !== 'ev' && !nearby.some((s) => s.verified && s.kinds.includes(k)),
  );
}

export const FALLBACK_QUERY: Record<Exclude<StationKind, 'ev'>, string> = {
  petrol: 'petrol pump',
  diesel: 'diesel pump',
  cng: 'CNG station',
};

/**
 * Nearby results + text-search fallbacks → the stations to show for `selected`.
 * Confirmed kinds stay verified; a text-search hit adds its kind as unverified (unless
 * confirmed). Stations offering nothing selected are dropped. Sorted nearest first.
 */
export function mergeStations(
  selected: StationKind[],
  nearby: FuelStation[],
  fallbacks: { kind: Exclude<StationKind, 'ev'>; stations: FuelStation[] }[],
  center: LatLng,
): FuelStation[] {
  const byId = new Map<string, FuelStation>();
  for (const s of nearby) byId.set(s.id, { ...s, kinds: [...s.kinds] });
  for (const { kind, stations } of fallbacks) {
    for (const s of stations) {
      const existing = byId.get(s.id) ?? { ...s, kinds: [], verified: false };
      if (!existing.kinds.includes(kind)) {
        // A kind added by text search only: the station as a whole is unverified for it.
        existing.kinds = [...existing.kinds, kind];
        existing.verified = false;
      }
      byId.set(s.id, existing);
    }
  }
  return [...byId.values()]
    .map((s) => ({
      ...s,
      kinds: STATION_KINDS.filter((k) => s.kinds.includes(k) && selected.includes(k)),
    }))
    .filter((s) => s.kinds.length > 0)
    .sort((a, b) => distanceM(center, a.location) - distanceM(center, b.location));
}

/** Great-circle distance in metres. */
export function distanceM(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** The visible map: centre plus the span shown (react-native-maps' Region). */
export interface MapRegion extends LatLng {
  latitudeDelta: number;
  longitudeDelta: number;
}

/** One square of the search grid: searched once per session and selection, then cached. */
export interface SearchTile {
  key: string;
  center: LatLng;
  /** Centre to corner (m): a circle this big covers the whole square. */
  radiusM: number;
  low: LatLng;
  high: LatLng;
}

/**
 * Grid sizes in degrees (≈2.2, 4.4, 8.9, 18 and 36 km squares). The smallest size whose
 * squares cover the visible map in at most `MAX_TILES` searches wins: zoomed in, small
 * squares list every pump; zoomed out, bigger squares still cover the whole map. The grid
 * is fixed (not centred on the map), so panning back and forth reuses the cached squares.
 */
export const TILE_SIZES = [0.02, 0.04, 0.08, 0.16, 0.32];
export const MAX_TILES = 16;

export function tilesForRegion(region: MapRegion, max = MAX_TILES): SearchTile[] {
  const south = region.latitude - region.latitudeDelta / 2;
  const north = region.latitude + region.latitudeDelta / 2;
  const west = region.longitude - region.longitudeDelta / 2;
  const east = region.longitude + region.longitudeDelta / 2;
  for (const [n, size] of TILE_SIZES.entries()) {
    const i0 = Math.floor(south / size);
    const i1 = Math.floor(north / size);
    const j0 = Math.floor(west / size);
    const j1 = Math.floor(east / size);
    const count = (i1 - i0 + 1) * (j1 - j0 + 1);
    if (count > max && n < TILE_SIZES.length - 1) continue;
    const tiles: SearchTile[] = [];
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const low = { latitude: i * size, longitude: j * size };
        const high = { latitude: (i + 1) * size, longitude: (j + 1) * size };
        const center = { latitude: (i + 0.5) * size, longitude: (j + 0.5) * size };
        tiles.push({
          key: `${size}:${i}:${j}`,
          center,
          radiusM: Math.ceil(distanceM(center, high)),
          low: { latitude: round6(low.latitude), longitude: round6(low.longitude) },
          high: { latitude: round6(high.latitude), longitude: round6(high.longitude) },
        });
      }
    }
    // Zoomed far out (bigger than the largest grid allows): the squares nearest the centre.
    return tiles
      .sort((a, b) => distanceM(region, a.center) - distanceM(region, b.center))
      .slice(0, max);
  }
  return [];
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Cache key for one square and a chip selection (order doesn't matter). */
export const tileCacheKey = (tile: SearchTile, selected: StationKind[]) =>
  `${tile.key}|${[...selected].sort().join('+')}`;

/**
 * Adds a square's stations to what's on the map (by id: a station near a square's edge can
 * come back from both). Kinds are combined; a kind only one search confirmed stays unverified.
 */
export function addStations(into: Map<string, FuelStation>, stations: FuelStation[]) {
  for (const s of stations) {
    const prev = into.get(s.id);
    if (!prev) {
      into.set(s.id, s);
      continue;
    }
    const kinds = STATION_KINDS.filter((k) => prev.kinds.includes(k) || s.kinds.includes(k));
    if (kinds.length !== prev.kinds.length) {
      into.set(s.id, { ...prev, kinds, verified: prev.verified && s.verified });
    }
  }
}

/** At most `max` stations, nearest the map centre first (keeps the map responsive). */
export function nearestStations(all: Iterable<FuelStation>, center: LatLng, max: number) {
  const list = [...all];
  if (list.length <= max) return list;
  return list
    .sort((a, b) => distanceM(center, a.location) - distanceM(center, b.location))
    .slice(0, max);
}

/** The saved vehicles' fuels → the chips to preselect (petrol when none is saved). */
export function kindsForVehicles(fuels: FuelType[]): StationKind[] {
  const kinds = new Set<StationKind>(fuels.map((f) => (f === 'electric' ? 'ev' : f)));
  return kinds.size ? STATION_KINDS.filter((k) => kinds.has(k)) : ['petrol'];
}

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

/** Search centres snap to a ~550 m grid, so nearby pans reuse the session cache. */
const GRID = 0.005;
export function searchCacheKey(center: LatLng, selected: StationKind[]): string {
  const snap = (v: number) => (Math.round(v / GRID) * GRID).toFixed(3);
  return `${snap(center.latitude)},${snap(center.longitude)}|${[...selected].sort().join('+')}`;
}

/** The saved vehicles' fuels → the chips to preselect (petrol when none is saved). */
export function kindsForVehicles(fuels: FuelType[]): StationKind[] {
  const kinds = new Set<StationKind>(fuels.map((f) => (f === 'electric' ? 'ev' : f)));
  return kinds.size ? STATION_KINDS.filter((k) => kinds.has(k)) : ['petrol'];
}

import {
  FALLBACK_QUERY,
  fallbackKinds,
  mergeStations,
  tileCacheKey,
  toStation,
  type FuelStation,
  type GooglePlace,
  type SearchTile,
  type StationKind,
} from '../fuelStations';

import { googleRequest } from './googleClient';

/** googleRequest's shape, so tests can count calls without a network. */
export type GooglePostFn = <T>(
  url: string,
  opts: { method?: 'GET' | 'POST'; body?: unknown; fieldMask?: string; signal?: AbortSignal },
) => Promise<T>;

/**
 * Nearby Search: fuelOptions / evChargeOptions are what we need them for; nothing else
 * beyond the marker basics (no photos, hours or ratings: the About sheet fetches those).
 */
export const NEARBY_FIELD_MASK =
  'places.id,places.displayName,places.shortFormattedAddress,places.location,places.types,places.fuelOptions,places.evChargeOptions';
/** Text-search fallback: marker basics only (cheaper tier). */
export const TEXT_FIELD_MASK =
  'places.id,places.displayName,places.shortFormattedAddress,places.location,places.types';

export interface FuelStationService {
  /** This square's stations if it was already searched this session (no network). */
  cached(tile: SearchTile, selected: StationKind[]): FuelStation[] | undefined;
  /** Searches one square (or returns the cached / in-flight search for it). */
  searchTile(tile: SearchTile, selected: StationKind[]): Promise<FuelStation[]>;
}

const stations = (places: GooglePlace[] | undefined) =>
  (places ?? []).flatMap((p) => {
    const s = toStation(p);
    return s ? [s] : [];
  });

/**
 * Fuel and EV stations in one grid square (Places API New). One Nearby Search for the
 * selected station types (circle around the square), then one Text Search per fuel Google
 * didn't confirm via fuelOptions (common in India), restricted to the square. Results are
 * cached in memory for the session; a square already being searched isn't searched twice.
 */
export function createGoogleFuelStationService(
  request: GooglePostFn = googleRequest,
): FuelStationService {
  const cache = new Map<string, FuelStation[]>();
  const pending = new Map<string, Promise<FuelStation[]>>();

  async function fetchTile(tile: SearchTile, selected: StationKind[]): Promise<FuelStation[]> {
    const includedTypes = [
      ...(selected.some((k) => k !== 'ev') ? ['gas_station'] : []),
      ...(selected.includes('ev') ? ['electric_vehicle_charging_station'] : []),
    ];
    const nearbyRes = await request<{ places?: GooglePlace[] }>(
      'https://places.googleapis.com/v1/places:searchNearby',
      {
        method: 'POST',
        fieldMask: NEARBY_FIELD_MASK,
        body: {
          includedTypes,
          maxResultCount: 20,
          rankPreference: 'DISTANCE',
          locationRestriction: { circle: { center: tile.center, radius: tile.radiusM } },
        },
      },
    );
    const nearby = stations(nearbyRes.places);

    const fallbacks = await Promise.all(
      fallbackKinds(selected, nearby).map(async (kind) => {
        const res = await request<{ places?: GooglePlace[] }>(
          'https://places.googleapis.com/v1/places:searchText',
          {
            method: 'POST',
            fieldMask: TEXT_FIELD_MASK,
            body: {
              textQuery: FALLBACK_QUERY[kind],
              maxResultCount: 20,
              locationRestriction: { rectangle: { low: tile.low, high: tile.high } },
            },
          },
        );
        return { kind, stations: stations(res.places) };
      }),
    );
    return mergeStations(selected, nearby, fallbacks, tile.center);
  }

  return {
    cached: (tile, selected) =>
      selected.length === 0 ? [] : cache.get(tileCacheKey(tile, selected)),

    searchTile(tile, selected) {
      if (selected.length === 0) return Promise.resolve([]);
      const key = tileCacheKey(tile, selected);
      const hit = cache.get(key);
      if (hit) return Promise.resolve(hit);
      const inFlight = pending.get(key);
      if (inFlight) return inFlight;
      const p = fetchTile(tile, selected)
        .then((result) => {
          cache.set(key, result);
          return result;
        })
        .finally(() => pending.delete(key));
      pending.set(key, p);
      return p;
    },
  };
}

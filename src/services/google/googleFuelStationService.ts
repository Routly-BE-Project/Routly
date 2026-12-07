import {
  FALLBACK_QUERY,
  distanceM,
  fallbackKinds,
  mergeStations,
  searchCacheKey,
  toStation,
  type FuelStation,
  type GooglePlace,
  type StationKind,
} from '../fuelStations';
import type { LatLng } from '../types';

import { googleRequest } from './googleClient';

/** googleRequest's shape, so tests can count calls without a network. */
export type GooglePostFn = <T>(
  url: string,
  opts: { method?: 'GET' | 'POST'; body?: unknown; fieldMask?: string; signal?: AbortSignal },
) => Promise<T>;

/** Search radius around the map centre (m). */
export const STATION_RADIUS_M = 3000;
/** Text-search hits further than this from the centre are dropped (it only biases). */
const MAX_FALLBACK_DISTANCE_M = STATION_RADIUS_M * 1.5;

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
  search(
    center: LatLng,
    selected: StationKind[],
    opts?: { signal?: AbortSignal },
  ): Promise<FuelStation[]>;
}

const stations = (places: GooglePlace[] | undefined) =>
  (places ?? []).flatMap((p) => {
    const s = toStation(p);
    return s ? [s] : [];
  });

/**
 * Fuel and EV stations around a point (Places API New). One Nearby Search for the selected
 * station types, then one Text Search per fuel Google didn't confirm via fuelOptions
 * (common in India). Results are cached in memory for the session, keyed by a ~550 m grid.
 */
export function createGoogleFuelStationService(
  request: GooglePostFn = googleRequest,
): FuelStationService {
  const cache = new Map<string, FuelStation[]>();

  return {
    async search(center, selected, opts) {
      if (selected.length === 0) return [];
      const key = searchCacheKey(center, selected);
      const hit = cache.get(key);
      if (hit) return hit;

      const circle = { center, radius: STATION_RADIUS_M };
      const includedTypes = [
        ...(selected.some((k) => k !== 'ev') ? ['gas_station'] : []),
        ...(selected.includes('ev') ? ['electric_vehicle_charging_station'] : []),
      ];
      const nearbyRes = await request<{ places?: GooglePlace[] }>(
        'https://places.googleapis.com/v1/places:searchNearby',
        {
          method: 'POST',
          fieldMask: NEARBY_FIELD_MASK,
          signal: opts?.signal,
          body: {
            includedTypes,
            maxResultCount: 20,
            rankPreference: 'DISTANCE',
            locationRestriction: { circle },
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
              signal: opts?.signal,
              body: {
                textQuery: FALLBACK_QUERY[kind],
                maxResultCount: 20,
                locationBias: { circle },
              },
            },
          );
          return {
            kind,
            stations: stations(res.places).filter(
              (s) => distanceM(center, s.location) <= MAX_FALLBACK_DISTANCE_M,
            ),
          };
        }),
      );

      const result = mergeStations(selected, nearby, fallbacks, center);
      cache.set(key, result);
      return result;
    },
  };
}

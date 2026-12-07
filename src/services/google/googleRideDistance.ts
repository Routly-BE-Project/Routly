import { FALLBACK_ROAD_FACTOR, FALLBACK_SPEED_KMH, type RideClass } from '../rideCompare';
import { distanceM } from '../fuelStations';
import type { LatLng } from '../types';

import { googleRequest } from './googleClient';
import type { GooglePostFn } from './googleFuelStationService';

export interface RideDistance {
  distanceKm: number;
  durationMin: number;
  /** True when Google didn't answer: straight line × road factor at an average speed. */
  approximate: boolean;
}

/** Straight line × 1.35 at 22 km/h. */
export function approximateRide(from: LatLng, to: LatLng): RideDistance {
  const km = (distanceM(from, to) / 1000) * FALLBACK_ROAD_FACTOR;
  return {
    distanceKm: Math.round(km * 10) / 10,
    durationMin: Math.round((km / FALLBACK_SPEED_KMH) * 60),
    approximate: true,
  };
}

/**
 * Road distance and time for a ride (Routes API, one route, two fields: the cheapest
 * Routes call). Two-wheeler routing for bike taxis. Falls back to an approximation.
 */
export async function rideDistance(
  from: LatLng,
  to: LatLng,
  rideClass: RideClass,
  opts: { signal?: AbortSignal; request?: GooglePostFn } = {},
): Promise<RideDistance> {
  const request = opts.request ?? googleRequest;
  try {
    const res = await request<{ routes?: { distanceMeters?: number; duration?: string }[] }>(
      'https://routes.googleapis.com/directions/v2:computeRoutes',
      {
        method: 'POST',
        fieldMask: 'routes.distanceMeters,routes.duration',
        signal: opts.signal,
        body: {
          origin: { location: { latLng: from } },
          destination: { location: { latLng: to } },
          travelMode: rideClass === 'bike' ? 'TWO_WHEELER' : 'DRIVE',
          routingPreference: 'TRAFFIC_AWARE',
        },
      },
    );
    const route = res.routes?.[0];
    const meters = route?.distanceMeters;
    const seconds = Number.parseInt(route?.duration ?? '', 10);
    if (!meters || !Number.isFinite(seconds)) return approximateRide(from, to);
    return {
      distanceKm: Math.round(meters / 100) / 10,
      durationMin: Math.round(seconds / 60),
      approximate: false,
    };
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    return approximateRide(from, to);
  }
}

import {
  rideFareConfig,
  type ClassRates,
  type RideClass,
  type RideProvider,
} from '@/constants/rideFares';

import type { LatLng } from './types';

export type { RideClass, RideProvider } from '@/constants/rideFares';

/** What the rider asked to optimise. Anything else ranks by price. */
export type RidePriority = 'cheapest' | 'fastest';

export const rideClassLabel: Record<RideClass, string> = {
  auto: 'Auto',
  bike: 'Bike taxi',
  cab: 'Cab',
};

export interface RideEstimate {
  provider: RideProvider;
  name: string;
  /** Estimated fare range, ₹ (never a live price). */
  min: number;
  max: number;
  /** Typical pickup wait (config assumption), minutes. */
  pickupMin: number;
}

export interface RideComparison {
  estimates: RideEstimate[];
  /** estimates[0] when there is one. */
  recommended: RideEstimate | null;
  /** One line: why the recommended provider. */
  reason: string;
}

const fareOf = (r: ClassRates, km: number, min: number) =>
  Math.max(r.minFare, r.baseFare + r.perKm * km + r.perMin * min) + r.bookingFee;

/** "Estimated ₹120–₹160" */
export const estimateText = (e: Pick<RideEstimate, 'min' | 'max'>) =>
  e.min === e.max ? `Estimated ₹${e.min}` : `Estimated ₹${e.min}–₹${e.max}`;

/**
 * Per-provider fare estimates for one trip and class, ranked by `priority` (cheapest: lower
 * estimate first; fastest: shorter typical pickup, then price), with a one-line reason.
 */
export function compareRides(
  trip: { distanceKm: number; durationMin: number },
  rideClass: RideClass,
  priority: RidePriority,
  cfg = rideFareConfig,
): RideComparison {
  const estimates: RideEstimate[] = (Object.keys(cfg.providers) as RideProvider[]).flatMap(
    (provider) => {
      const p = cfg.providers[provider];
      const rates = p.rates[rideClass];
      if (!rates) return [];
      const fare = fareOf(rates, trip.distanceKm, trip.durationMin);
      return [
        {
          provider,
          name: p.name,
          min: Math.round(fare * cfg.rangeLow),
          max: Math.round(fare * cfg.rangeHigh),
          pickupMin: p.typicalPickupMin[rideClass] ?? 10,
        },
      ];
    },
  );
  const byPrice = (a: RideEstimate, b: RideEstimate) => a.min - b.min || a.max - b.max;
  estimates.sort(
    priority === 'fastest' ? (a, b) => a.pickupMin - b.pickupMin || byPrice(a, b) : byPrice,
  );
  const best = estimates[0] ?? null;
  const name = rideClassLabel[rideClass].toLowerCase();
  const label = `${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}`;
  let reason = '';
  if (best && estimates.length === 1) {
    reason = `${best.name} is the only one here offering ${label}.`;
  } else if (best && priority === 'fastest') {
    reason = `${best.name} usually has the shortest pickup wait for ${label} (~${best.pickupMin} min, typical, not live).`;
  } else if (best) {
    const next = estimates[1];
    const saving = next ? next.min - best.min : 0;
    reason =
      saving > 0
        ? `${best.name} has the lowest estimated fare for ${label}, about ₹${saving} less than ${next!.name}.`
        : `${best.name} has the lowest estimated fare for ${label}.`;
  }
  return { estimates, recommended: best, reason };
}

/** Road distance unknown: straight line × this, at this average speed. */
export const FALLBACK_ROAD_FACTOR = 1.35;
export const FALLBACK_SPEED_KMH = 22;

// --- Hand-off to the provider's app (the rider confirms and pays there).

export interface RideTrip {
  pickup: LatLng;
  drop: LatLng & { name: string };
}

export interface HandoffPlan {
  /** Tried first; skipped when no installed app handles it. */
  appUrl?: string;
  /** Opened when there's no appUrl or it can't be opened (in order). */
  fallbackUrls: string[];
  /** Copy the destination and say "paste in <app>": the link can't carry it. */
  copyDestination: boolean;
}

const query = (params: Record<string, string | number | undefined>) =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');

const fix = (n: number) => Number(n.toFixed(6));

export const PLAY_STORE: Record<RideProvider, string> = {
  uber: 'https://play.google.com/store/apps/details?id=com.ubercab',
  ola: 'https://play.google.com/store/apps/details?id=com.olacabs.customer',
  rapido: 'https://play.google.com/store/apps/details?id=com.rapido.passenger',
};

/** The apps' own launch links (registered in their manifests; they take no trip). */
export const APP_LAUNCH: Partial<Record<RideProvider, string>> = {
  ola: 'olacabs://app/launch',
  rapido: 'rapido://open',
};

/**
 * How to hand the trip to each provider. Only documented link formats carry the trip:
 * - Uber: `uber://?action=setPickup…` (app), else the m.uber.com universal link.
 * - Ola: the book.olacabs.com web deep link, which needs an Ola XAPP token.
 * - Rapido (and Ola without a token): no public link takes coordinates, so the app's own
 *   launch link opens it (checked on device: Ola lands on "Enter destination", Rapido on
 *   its home) with the destination on the clipboard; the store page when not installed.
 */
export function handoffPlan(
  provider: RideProvider,
  trip: RideTrip,
  keys: { uberClientId?: string; olaXappToken?: string } = {},
): HandoffPlan {
  const { pickup, drop } = trip;
  if (provider === 'uber') {
    const params = query({
      action: 'setPickup',
      client_id: keys.uberClientId,
      'pickup[latitude]': fix(pickup.latitude),
      'pickup[longitude]': fix(pickup.longitude),
      'dropoff[latitude]': fix(drop.latitude),
      'dropoff[longitude]': fix(drop.longitude),
      'dropoff[nickname]': drop.name,
    });
    return {
      appUrl: `uber://?${params}`,
      fallbackUrls: [`https://m.uber.com/ul/?${params}`],
      copyDestination: false,
    };
  }
  if (provider === 'ola' && keys.olaXappToken) {
    return {
      fallbackUrls: [
        `https://book.olacabs.com/?${query({
          utm_source: keys.olaXappToken,
          lat: fix(pickup.latitude),
          lng: fix(pickup.longitude),
          drop_lat: fix(drop.latitude),
          drop_lng: fix(drop.longitude),
        })}`,
      ],
      copyDestination: false,
    };
  }
  return {
    appUrl: APP_LAUNCH[provider],
    fallbackUrls: [PLAY_STORE[provider]],
    copyDestination: true,
  };
}

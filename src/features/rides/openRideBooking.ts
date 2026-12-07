import type { AiQuery } from '@/services/types';

import { useRideStore, type RideSource } from './rideStore';

/** "book an auto cheapest to Talegaon" → the ride comparison sheet (estimates + hand-off). */
export function openRideBooking(query: AiQuery & { to: string }, text: string, source: RideSource) {
  void useRideStore.getState().open({
    text,
    to: query.to,
    rideClass: query.rideClass ?? 'auto',
    priority: query.priority === 'fastest' ? 'fastest' : 'cheapest',
    source,
  });
}

/** Close mode's `ride` route param → the booking request (null if malformed). */
export function parseRideParam(
  raw: string,
): (Pick<AiQuery, 'priority' | 'rideClass'> & { to: string; text: string }) | null {
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.to !== 'string' || !v.to.trim()) return null;
    return {
      to: v.to,
      text: typeof v.text === 'string' ? v.text : v.to,
      priority:
        v.priority === 'fastest' ? 'fastest' : v.priority === 'cheapest' ? 'cheapest' : undefined,
      rideClass:
        v.rideClass === 'bike' || v.rideClass === 'cab' || v.rideClass === 'any'
          ? v.rideClass
          : 'auto',
    };
  } catch {
    return null;
  }
}

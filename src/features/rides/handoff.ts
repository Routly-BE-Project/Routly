import { supabase } from '@/lib/supabase';
import type { RideProvider } from '@/services/rideCompare';
import { useAuthStore } from '@/store/authStore';
import { useRoutlyPrefs } from '@/store/routlyPrefsStore';

import { showToast } from '../shell/shellStore';

import { handOff, platformDeps, type HandoffMethod } from './handoffCore';
import { useRideStore } from './rideStore';

/** The sheet's "Open <provider>": hand off, then log what was shown and picked. */
export async function bookWith(provider: RideProvider): Promise<HandoffMethod | null> {
  const { request, status, pickup } = useRideStore.getState();
  if (!request || status.kind !== 'ready') return null;
  const { destination, trip, comparison } = status;
  // The vehicle actually handed off (with `any`, the class of that provider's row); the
  // ride_handoffs column accepts auto / bike / cab only.
  const rideClass =
    comparison.estimates.find((e) => e.provider === provider)?.rideClass ??
    (request.rideClass === 'any' ? 'auto' : request.rideClass);
  const method = await handOff(
    provider,
    { pickup, drop: { ...destination.location, name: destination.name } },
    { ...platformDeps, toast: showToast },
  );
  void logHandoff({
    request: {
      text: (useRoutlyPrefs.getState().prefs?.learnFromTrips ?? true) ? request.text : null,
      source: request.source,
      ride_class: request.rideClass,
      priority: request.priority,
      destination: { name: destination.name, place_id: destination.id },
    },
    estimates: comparison.estimates.map((e) => ({
      provider: e.provider,
      min: e.min,
      max: e.max,
      pickup_min: e.pickupMin,
      ride_class: e.rideClass,
    })),
    recommended: comparison.recommended?.provider ?? null,
    provider,
    method,
    ride_class: rideClass,
    priority: request.priority,
    distance_km: trip.distanceKm,
    duration_min: trip.durationMin,
  });
  return method;
}

/** ride_handoffs row (RLS: own rows). Fire and forget: a failed log never blocks booking. */
async function logHandoff(row: Record<string, unknown>) {
  if (!supabase || useAuthStore.getState().status !== 'signedIn') return;
  const { error } = await supabase.from('ride_handoffs').insert(row);
  if (error && __DEV__) console.warn(`[rides] ride_handoffs insert failed: ${error.message}`);
}

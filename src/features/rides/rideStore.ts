import { create } from 'zustand';

import { fallbackOrigin, hasGoogleMapsKey, placesService, type Place } from '@/services';
import {
  approximateRide,
  rideDistance,
  type RideDistance,
} from '@/services/google/googleRideDistance';
import {
  compareRides,
  type RideChoice,
  type RideComparison,
  type RidePriority,
} from '@/services/rideCompare';

import { useMapStore } from '../map/mapStore';
import { useTripStore } from '../trip/tripStore';

/** Where a booking request came from (logged). */
export type RideSource = 'ai_mode' | 'close_mode';

export interface RideRequest {
  /** What the rider said / typed ("book rickshaw cheapest to Talegaon"). */
  text: string;
  /** Destination as parsed ("Talegaon"). */
  to: string;
  rideClass: RideChoice;
  priority: RidePriority;
  source: RideSource;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'notFound' }
  | { kind: 'ready'; destination: Place; trip: RideDistance; comparison: RideComparison };

interface RideState {
  request: RideRequest | null;
  status: Status;
  /** Pickup: where the rider is ("near me"). */
  pickup: { latitude: number; longitude: number };
  /** `destination`: already resolved (close mode picks the place itself). */
  open: (request: RideRequest, destination?: Place) => Promise<void>;
  /** Auto / Bike / Cab switch in the sheet. */
  setClass: (rideClass: RideChoice) => Promise<void>;
  setPriority: (priority: RidePriority) => void;
  close: () => void;
}

let controller: AbortController | null = null;

/** Rider's text → a Place (best Places match near them). */
async function findDestination(text: string, signal: AbortSignal): Promise<Place | null> {
  const near = useMapStore.getState().userLocation ?? undefined;
  const sessionToken = useTripStore.getState().sessionToken;
  const [best] = await placesService.autocomplete(text, { sessionToken, near, signal });
  if (!best) return null;
  return useTripStore.getState().resolve(best.placeId, { signal });
}

/** AI ride booking assistant: estimates for Uber / Ola / Rapido, in memory only. */
export const useRideStore = create<RideState>()((set, get) => {
  const compute = async (request: RideRequest, destination?: Place) => {
    controller?.abort();
    const mine = new AbortController();
    controller = mine;
    const pickup = useMapStore.getState().userLocation ?? fallbackOrigin.location;
    set({ request, pickup, status: { kind: 'loading' } });
    try {
      const place = destination ?? (await findDestination(request.to, mine.signal));
      if (mine.signal.aborted) return;
      if (!place) {
        set({ status: { kind: 'notFound' } });
        return;
      }
      const trip = hasGoogleMapsKey
        ? await rideDistance(
            pickup,
            place.location,
            // Any vehicle: the road (car) distance stands for every class.
            request.rideClass === 'any' ? 'cab' : request.rideClass,
            { signal: mine.signal },
          )
        : approximateRide(pickup, place.location);
      if (mine.signal.aborted) return;
      set({
        status: {
          kind: 'ready',
          destination: place,
          trip,
          comparison: compareRides(trip, request.rideClass, request.priority),
        },
      });
    } catch {
      if (!mine.signal.aborted) set({ status: { kind: 'notFound' } });
    }
  };

  return {
    request: null,
    status: { kind: 'idle' },
    pickup: fallbackOrigin.location,

    open: (request, destination) => compute(request, destination),

    setClass: async (rideClass) => {
      const { request, status } = get();
      if (!request || request.rideClass === rideClass) return;
      // Same destination; the distance can differ (two-wheeler routing for bikes).
      await compute(
        { ...request, rideClass },
        status.kind === 'ready' ? status.destination : undefined,
      );
    },

    setPriority: (priority) => {
      const { request, status } = get();
      if (!request || request.priority === priority) return;
      set({
        request: { ...request, priority },
        status:
          status.kind === 'ready'
            ? {
                ...status,
                comparison: compareRides(status.trip, request.rideClass, priority),
              }
            : status,
      });
    },

    close: () => {
      controller?.abort();
      set({ request: null, status: { kind: 'idle' } });
    },
  };
});

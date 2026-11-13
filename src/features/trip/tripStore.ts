import * as Crypto from 'expo-crypto';
import { shownLimit } from '@/services/multiStop';
import { create } from 'zustand';

import {
  directionsService,
  ownVehicleProfiles,
  placesService,
  rankRoutes,
  routingService,
  type LatLng,
  type ModeFilter,
  type Place,
  type Priority,
  type RankedRoute,
  type RouteNotice,
  type Vehicle,
  type WalkingRoute,
} from '@/services';
import { useRoutlyPrefs } from '@/store/routlyPrefsStore';

import { useMapStore } from '../map/mapStore';
import { savedPlaceFor } from '../places/savedPlaces';

import { useVehicleStore } from '../vehicles/vehicleStore';

import { matchesModes } from './modeFilter';
import { markRanked, markSearchStart } from './perfTiming';
import { logRequest } from './tripLog';

/** From is either the live GPS position or a searched place. */
export type Endpoint = { kind: 'current' } | { kind: 'place'; place: Place };

export type RoutesState =
  | { status: 'idle' }
  | { status: 'loading' }
  | {
      status: 'ready';
      /**
       * New per fetch (UUID): keys the selection (a re-rank keeps it) and is the
       * logged route_requests id that choices and trips refer to.
       */
      requestId: string;
      /** As returned; re-rank locally with `rankRoutes` for the current priority. */
      routes: RankedRoute[];
      notices: RouteNotice[];
      /** Safe-walk details (via, safety notes) for the walk route's expanded card. */
      walk: WalkingRoute | null;
    }
  | { status: 'error'; message: string };

const NO_VEHICLES: Record<Vehicle, boolean> = { car: false, bike: false, cycle: false };

/** Route cards shown on Routes (and logged as the request's options). */
export const MAX_SHOWN_ROUTES = 8;
/** Intermediate stops in the planner. */
export const MAX_STOPS = 3;

/** An intermediate stop in the planner: a picked place, or still being searched. */
export interface TripStop {
  /** Stable across reorders (list key, editing target). */
  key: string;
  place: Place | null;
  /** Typing draft; null = show the picked place's name. */
  draft: string | null;
}

/** Stops that must be picked before routes can be found (1-based numbers). */
export const unresolvedStops = (stops: TripStop[]) =>
  stops.flatMap((s, i) => (s.place ? [] : [i + 1]));

/** What Routes displays: ranked for `priority`, own vehicles + AI mode filter applied, capped. */
export const shownRoutes = (
  routes: RankedRoute[],
  priority: Priority,
  vehicles: Record<Vehicle, boolean>,
  modeFilter: ModeFilter | null = null,
) =>
  rankRoutes(
    routes.filter((r) => matchesModes(r, modeFilter)),
    priority,
    vehicles,
  ).slice(0, shownLimit(routes, MAX_SHOWN_ROUTES));

const CURRENT: Endpoint = { kind: 'current' };
const LOCATION_WAIT_MS = 15000;

/** The user's position now, or as soon as the first fix arrives (null on timeout). */
function firstUserLocation(timeoutMs: number): Promise<LatLng | null> {
  const now = useMapStore.getState().userLocation;
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      unsubscribe();
      resolve(null);
    }, timeoutMs);
    const unsubscribe = useMapStore.subscribe((s) => {
      if (!s.userLocation) return;
      clearTimeout(timer);
      unsubscribe();
      resolve(s.userLocation);
    });
  });
}
const newSessionToken = () => Crypto.randomUUID();

/** Why free text couldn't be planned. */
export type PlanResult =
  | { ok: true }
  /** Nothing matched `text`. */
  | { ok: false; reason: 'notFound'; text: string }
  /** `text` means a saved place ("home", "ghar") the user hasn't set yet. */
  | { ok: false; reason: 'unsetSaved'; label: string };

interface TripState {
  from: Endpoint;
  to: Place | null;
  /** Typing drafts; `null` = show the picked endpoint's name. */
  fromDraft: string | null;
  toDraft: string | null;
  routes: RoutesState;
  /** Routes ranking. Starts at the Profile default; changing it re-ranks locally. */
  priority: Priority;
  setPriority: (priority: Priority) => void;
  /** One Places session per search: keystrokes + the final details call. */
  sessionToken: string;
  /** Requested departure (AI Mode "at 6 pm"); null = now. */
  departAt: Date | null;
  /** AI Mode "metro se", "no bus": filters the shown routes (removable chip on Routes). */
  modeFilter: ModeFilter | null;
  clearModeFilter: () => void;
  /** Intermediate stops, in order (≤ 3). An unpicked one blocks route search. */
  stops: TripStop[];
  addStop: () => void;
  removeStop: (key: string) => void;
  /** Up (-1) or down (+1) one place. */
  moveStop: (key: string, direction: -1 | 1) => void;
  setStopDraft: (key: string, text: string | null) => void;
  pickStop: (key: string, place: Place) => void;

  setFromDraft: (text: string | null) => void;
  setToDraft: (text: string | null) => void;
  /** Resolve a suggestion to a place (ends the Places session). `signal` cancels the request. */
  resolve: (placeId: string, opts?: { signal?: AbortSignal }) => Promise<Place>;
  pickFrom: (endpoint: Endpoint) => void;
  pickTo: (place: Place) => void;
  swap: () => void;
  clear: () => void;
  retry: () => void;
  /**
   * Free text → place (AI Mode, History "Repeat"): saved places first ("home",
   * "ghar", "college", "office"), then the best Places match.
   */
  plan: (
    to: string,
    from?: string,
    opts?: { departAt?: Date | null; modeFilter?: ModeFilter | null; stops?: string[] },
  ) => Promise<PlanResult>;
  /** An already resolved destination (and stops) from the current location (close mode). */
  planTo: (
    to: Place,
    opts?: { departAt?: Date | null; modeFilter?: ModeFilter | null; stops?: Place[] },
  ) => void;
}

/** Only the latest route request wins; older ones are aborted. */
let inflight: AbortController | null = null;
/** Set once the user picks a priority on Routes; until then it follows the Profile default. */
let priorityChosen = false;

/**
 * The trip being planned, shared by Home (search) and Routes (options): every
 * route option plus the safe-walk details.
 */
export const useTripStore = create<TripState>()((set, get) => {
  const compute = async (origin: Endpoint, destination: Place | null) => {
    const departAt = get().departAt ?? undefined;
    inflight?.abort();
    const tripStops = get().stops;
    // No destination, or a stop not picked yet (the planner says which): nothing to find.
    if (!destination || unresolvedStops(tripStops).length > 0) {
      set({ routes: { status: 'idle' } });
      return;
    }
    const stopPlaces = tripStops.flatMap((s) => (s.place ? [s.place] : []));
    const controller = new AbortController();
    inflight = controller;
    const { signal } = controller;
    markSearchStart();
    set({ routes: { status: 'loading' } });
    // Right after launch the first GPS fix may not have arrived yet: wait for it.
    const start =
      origin.kind === 'place' ? origin.place.location : await firstUserLocation(LOCATION_WAIT_MS);
    if (controller.signal.aborted) return;
    if (!start) {
      set({
        routes: {
          status: 'error',
          message: 'Couldn’t get your location. Turn on location, or pick a From place.',
        },
      });
      return;
    }
    try {
      await useRoutlyPrefs.getState().hydrate();
      const vehicles = useRoutlyPrefs.getState().prefs?.vehicles ?? NO_VEHICLES;
      if (!useVehicleStore.getState().loaded) await useVehicleStore.getState().load();
      // Saved car / scooty: own-vehicle routes costed from its mileage ("Your scooty").
      const ownVehicles = ownVehicleProfiles(useVehicleStore.getState().vehicles);
      const fromName =
        origin.kind === 'place'
          ? origin.place.name
          : (useMapStore.getState().area ?? 'Current location');
      // getRoutes throws only when every mode failed; the walk is optional extra detail
      // (A→B only: with stops the walk option comes through every stop).
      const [result, walk] = await Promise.all([
        routingService.getRoutes(start, destination, {
          priority: get().priority,
          vehicles,
          departAt,
          signal,
          ownVehicles,
          stops: stopPlaces.length ? stopPlaces : undefined,
          fromName: origin.kind === 'place' ? origin.place.name : 'your location',
        }),
        stopPlaces.length
          ? Promise.resolve(null)
          : directionsService
              .walking(start, destination.location, { signal, at: departAt })
              .catch(() => null),
      ]);
      if (signal.aborted) return;
      const requestId = Crypto.randomUUID();
      markRanked(requestId, result.googleAt);
      // Once per result; priority changes re-rank locally and aren't logged.
      logRequest({
        id: requestId,
        at: new Date(),
        from: { name: fromName, location: start },
        to: { name: destination.name, location: destination.location },
        stops: stopPlaces.map((p) => ({ name: p.name, placeId: p.id, location: p.location })),
        priority: get().priority,
        // Exactly what the user is shown, so ranks match the cards.
        routes: shownRoutes(result.routes, get().priority, vehicles, get().modeFilter),
      });
      set({
        routes: {
          status: 'ready',
          requestId,
          routes: result.routes,
          notices: result.notices,
          walk,
        },
      });
    } catch (e) {
      if (!signal.aborted) {
        set({
          routes: {
            status: 'error',
            message: e instanceof Error ? e.message : 'Couldn’t get routes.',
          },
        });
      }
    }
  };

  const bestMatch = async (text: string) => {
    const near = useMapStore.getState().userLocation ?? undefined;
    const [best] = await placesService.autocomplete(text, {
      sessionToken: get().sessionToken,
      near,
    });
    return best ? get().resolve(best.placeId) : null;
  };

  /** A saved place (set or not) or the best Places match. */
  const placeFor = async (
    text: string,
  ): Promise<{ place: Place } | Exclude<PlanResult, { ok: true }>> => {
    const saved = savedPlaceFor(text);
    if (saved) {
      return saved.place
        ? { place: saved.place }
        : { ok: false, reason: 'unsetSaved', label: saved.label };
    }
    const place = await bestMatch(text);
    return place ? { place } : { ok: false, reason: 'notFound', text };
  };

  return {
    from: CURRENT,
    to: null,
    fromDraft: null,
    toDraft: null,
    routes: { status: 'idle' },
    priority: useRoutlyPrefs.getState().prefs?.defaultPriority ?? 'fastest',

    setPriority: (priority) => {
      priorityChosen = true;
      set({ priority });
    },
    sessionToken: newSessionToken(),
    departAt: null,
    modeFilter: null,
    clearModeFilter: () => set({ modeFilter: null }),

    setFromDraft: (fromDraft) => set({ fromDraft }),
    setToDraft: (toDraft) => set({ toDraft }),

    resolve: async (placeId, opts) => {
      const place = await placesService.details(placeId, {
        sessionToken: get().sessionToken,
        signal: opts?.signal,
      });
      set({ sessionToken: newSessionToken() });
      return place;
    },

    pickFrom: (from) => {
      set({ from, fromDraft: null });
      compute(from, get().to);
    },

    pickTo: (to) => {
      // A new destination picked by hand: AI Mode's time and mode filter no longer apply.
      set({ to, toDraft: null, departAt: null, modeFilter: null });
      compute(get().from, to);
    },

    swap: () => {
      const { from, to, stops } = get();
      // Current location can only be an origin: swapping it out leaves To empty.
      const nextFrom: Endpoint = to ? { kind: 'place', place: to } : CURRENT;
      const nextTo = from.kind === 'place' ? from.place : null;
      // The way back visits the stops in reverse.
      set({
        from: nextFrom,
        to: nextTo,
        fromDraft: null,
        toDraft: null,
        stops: [...stops].reverse(),
      });
      compute(nextFrom, nextTo);
    },

    clear: () => {
      inflight?.abort();
      set({
        from: CURRENT,
        to: null,
        fromDraft: null,
        toDraft: null,
        departAt: null,
        modeFilter: null,
        stops: [],
        routes: { status: 'idle' },
      });
    },

    retry: () => compute(get().from, get().to),

    stops: [],
    addStop: () => {
      const { stops } = get();
      if (stops.length >= MAX_STOPS) return;
      set({ stops: [...stops, { key: newSessionToken(), place: null, draft: '' }] });
      compute(get().from, get().to);
    },
    removeStop: (key) => {
      set({ stops: get().stops.filter((s) => s.key !== key) });
      compute(get().from, get().to);
    },
    moveStop: (key, direction) => {
      const stops = [...get().stops];
      const i = stops.findIndex((s) => s.key === key);
      const j = i + direction;
      if (i < 0 || j < 0 || j >= stops.length) return;
      [stops[i], stops[j]] = [stops[j]!, stops[i]!];
      set({ stops });
      compute(get().from, get().to);
    },
    setStopDraft: (key, draft) =>
      set({ stops: get().stops.map((s) => (s.key === key ? { ...s, draft } : s)) }),
    pickStop: (key, place) => {
      set({
        stops: get().stops.map((s) => (s.key === key ? { ...s, place, draft: null } : s)),
      });
      compute(get().from, get().to);
    },

    plan: async (toText, fromText, opts) => {
      const to = await placeFor(toText);
      if (!('place' in to)) return to;
      const fromFound = fromText ? await placeFor(fromText) : null;
      if (fromFound && !('place' in fromFound)) return fromFound;
      // Stops: same lookup as the destination, one at a time, in order.
      const stops: TripStop[] = [];
      for (const text of (opts?.stops ?? []).slice(0, MAX_STOPS)) {
        const found = await placeFor(text);
        if (!('place' in found)) return found;
        stops.push({ key: newSessionToken(), place: found.place, draft: null });
      }
      const from: Endpoint = fromFound ? { kind: 'place', place: fromFound.place } : CURRENT;
      set({
        from,
        to: to.place,
        fromDraft: null,
        toDraft: null,
        departAt: opts?.departAt ?? null,
        modeFilter: opts?.modeFilter ?? null,
        stops,
      });
      compute(from, to.place);
      return { ok: true };
    },

    planTo: (to, opts) => {
      set({
        from: CURRENT,
        to,
        fromDraft: null,
        toDraft: null,
        departAt: opts?.departAt ?? null,
        modeFilter: opts?.modeFilter ?? null,
        stops: (opts?.stops ?? [])
          .slice(0, MAX_STOPS)
          .map((place) => ({ key: newSessionToken(), place, draft: null })),
      });
      compute(CURRENT, to);
    },
  };
});

/**
 * Follows Profile: the default priority until the user picks one on Routes,
 * and a refetch when the usable vehicles change during an active trip.
 */
useRoutlyPrefs.subscribe((state, prev) => {
  const prefs = state.prefs;
  if (!prefs) return;
  const trip = useTripStore.getState();
  if (!priorityChosen && prefs.defaultPriority !== trip.priority) {
    useTripStore.setState({ priority: prefs.defaultPriority });
  }
  const before = prev.prefs?.vehicles;
  const changed =
    before !== undefined &&
    (Object.keys(prefs.vehicles) as Vehicle[]).some((v) => before[v] !== prefs.vehicles[v]);
  if (changed && trip.to) trip.retry();
});

/** A vehicle added, edited or deleted: re-cost the routes on screen. */
useVehicleStore.subscribe((state, prev) => {
  if (state.vehicles === prev.vehicles || !prev.loaded) return;
  const trip = useTripStore.getState();
  if (trip.to) trip.retry();
});

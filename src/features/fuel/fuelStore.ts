import { create } from 'zustand';

import {
  distanceM,
  fuelStationService,
  kindsForVehicles,
  type FuelStation,
  type LatLng,
  type StationKind,
} from '@/services';

import { useVehicleStore } from '../vehicles/vehicleStore';

/** Map-move searches wait this long after the map stops… */
export const SEARCH_DEBOUNCE_MS = 800;
/** …and only run once the centre moved this far from the last search. */
export const SEARCH_MIN_MOVE_M = 500;

type Status = 'idle' | 'loading' | 'error';

interface FuelState {
  /** The Fuel chip row is open (stations shown on the Home map). */
  enabled: boolean;
  selected: StationKind[];
  stations: FuelStation[];
  status: Status;
  /** Centre + selection of the last search that ran. */
  last: { center: LatLng; key: string } | null;
  setEnabled: (on: boolean) => Promise<void>;
  toggleKind: (kind: StationKind) => void;
  /** Searches around `center` unless the last search was for (nearly) the same place. */
  searchAt: (center: LatLng) => Promise<void>;
}

let controller: AbortController | null = null;

/** Fuel / EV stations on the Home map. In memory only (session); nothing is persisted. */
export const useFuelStore = create<FuelState>()((set, get) => ({
  enabled: false,
  selected: [],
  stations: [],
  status: 'idle',
  last: null,

  setEnabled: async (on) => {
    if (!on) {
      controller?.abort();
      set({ enabled: false, stations: [], status: 'idle', last: null });
      return;
    }
    // First open: preselect the saved vehicle's fuel (Profile › My vehicles), else petrol.
    if (get().selected.length === 0) {
      const vehicles = useVehicleStore.getState();
      if (!vehicles.loaded) await vehicles.load().catch(() => {});
      const fuels = useVehicleStore.getState().vehicles.map((v) => v.fuelType);
      set({ selected: kindsForVehicles(fuels) });
    }
    set({ enabled: true });
  },

  toggleKind: (kind) => {
    const { selected } = get();
    set({
      selected: selected.includes(kind) ? selected.filter((k) => k !== kind) : [...selected, kind],
    });
  },

  searchAt: async (center) => {
    const { enabled, selected, last } = get();
    if (!enabled) return;
    if (selected.length === 0) {
      controller?.abort();
      set({ stations: [], status: 'idle', last: null });
      return;
    }
    const key = [...selected].sort().join('+');
    if (last && last.key === key && distanceM(last.center, center) < SEARCH_MIN_MOVE_M) return;
    controller?.abort();
    const mine = new AbortController();
    controller = mine;
    set({ status: 'loading', last: { center, key } });
    try {
      const stations = await fuelStationService.search(center, selected, { signal: mine.signal });
      if (!mine.signal.aborted) set({ stations, status: 'idle' });
    } catch {
      // Let the next move retry this spot.
      if (!mine.signal.aborted) set({ status: 'error', last: null });
    }
  },
}));

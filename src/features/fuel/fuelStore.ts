import { create } from 'zustand';

import {
  addStations,
  fuelStationService,
  kindsForVehicles,
  nearestStations,
  tilesForRegion,
  type FuelStation,
  type MapRegion,
  type StationKind,
} from '@/services';

import { useVehicleStore } from '../vehicles/vehicleStore';

/** Map-move searches wait this long after the map stops. */
export const SEARCH_DEBOUNCE_MS = 400;
/** Squares searched at once (the rest queue behind them). */
const CONCURRENCY = 6;
/** Most markers on the map at once (nearest the centre); keeps panning smooth. */
export const MAX_MARKERS = 250;

type Status = 'idle' | 'loading' | 'error';

interface FuelState {
  /** The Fuel chip row is open (stations shown on the Home map). */
  enabled: boolean;
  selected: StationKind[];
  /** Every station found this session for the current chips (capped, nearest first). */
  stations: FuelStation[];
  status: Status;
  setEnabled: (on: boolean) => Promise<void>;
  toggleKind: (kind: StationKind) => void;
  /**
   * Adds the stations of every grid square the visible map covers. Already-searched
   * squares show at once; new ones are added as they arrive. Nothing already on the map
   * is removed by moving it.
   */
  searchRegion: (region: MapRegion) => Promise<void>;
}

/** Stations found for `foundKey` (the chip selection): grows as the map is explored. */
let found = new Map<string, FuelStation>();
let foundKey = '';
let generation = 0;

const selectionKey = (selected: StationKind[]) => [...selected].sort().join('+');

/** Fuel / EV stations on the Home map. In memory only (session); nothing is persisted. */
export const useFuelStore = create<FuelState>()((set, get) => {
  const publish = (region: MapRegion) =>
    set({ stations: nearestStations(found.values(), region, MAX_MARKERS) });

  return {
    enabled: false,
    selected: [],
    stations: [],
    status: 'idle',

    setEnabled: async (on) => {
      if (!on) {
        generation++;
        set({ enabled: false, stations: [], status: 'idle' });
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
        selected: selected.includes(kind)
          ? selected.filter((k) => k !== kind)
          : [...selected, kind],
      });
    },

    searchRegion: async (region) => {
      const { enabled, selected } = get();
      if (!enabled) return;
      const mine = ++generation;
      if (selected.length === 0) {
        set({ stations: [], status: 'idle' });
        return;
      }
      const key = selectionKey(selected);
      if (key !== foundKey) {
        found = new Map();
        foundKey = key;
      }

      // Squares searched before (this or an earlier visit): no network, shown at once.
      const tiles = tilesForRegion(region);
      const missing = tiles.filter((t) => {
        const hit = fuelStationService.cached(t, selected);
        if (hit) addStations(found, hit);
        return !hit;
      });
      publish(region);
      if (missing.length === 0) {
        set({ status: 'idle' });
        return;
      }

      set({ status: 'loading' });
      let failed = 0;
      const queue = [...missing];
      const worker = async () => {
        for (let t = queue.shift(); t; t = queue.shift()) {
          try {
            const result = await fuelStationService.searchTile(t, selected);
            // Chips changed meanwhile: these belong to another selection (still cached).
            if (foundKey !== key) return;
            addStations(found, result);
            if (get().enabled) publish(region);
          } catch {
            failed++;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
      if (mine !== generation) return; // A newer search owns the status.
      set({ status: failed === missing.length && found.size === 0 ? 'error' : 'idle' });
    },
  };
});

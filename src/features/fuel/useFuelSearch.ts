import { useEffect } from 'react';

import { fallbackOrigin, type MapRegion } from '@/services';

import { useMapStore } from '../map/mapStore';

import { SEARCH_DEBOUNCE_MS, useFuelStore } from './fuelStore';

/** Before the map reports its first region: about 5 km around the user. */
const DEFAULT_SPAN = 0.05;

/**
 * Runs the station search while the Fuel chips are on, for the whole visible map (the
 * user's surroundings before the map has moved), shortly after the map settles. Changing
 * the chip selection searches again at once.
 */
export function useFuelSearch(active: boolean) {
  const enabled = useFuelStore((s) => s.enabled);
  const selected = useFuelStore((s) => s.selected);
  const mapRegion = useMapStore((s) => s.mapRegion);
  const userLocation = useMapStore((s) => s.userLocation);
  const region: MapRegion = mapRegion ?? {
    ...(userLocation ?? fallbackOrigin.location),
    latitudeDelta: DEFAULT_SPAN,
    longitudeDelta: DEFAULT_SPAN,
  };
  const regionKey = [
    region.latitude,
    region.longitude,
    region.latitudeDelta,
    region.longitudeDelta,
  ].join();
  const selectionKey = selected.join('+');

  // Map moves (pan or zoom): wait for the map to settle.
  useEffect(() => {
    if (!active || !enabled) return;
    const t = setTimeout(
      () => void useFuelStore.getState().searchRegion(region),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(t);
    // Re-run on the region's value, not the object identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, enabled, regionKey]);

  // Chips changed (or turned on): search now.
  useEffect(() => {
    if (!active || !enabled) return;
    void useFuelStore.getState().searchRegion(region);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, enabled, selectionKey]);
}

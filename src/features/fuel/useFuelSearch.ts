import { useEffect } from 'react';

import { fallbackOrigin } from '@/services';

import { useMapStore } from '../map/mapStore';

import { SEARCH_DEBOUNCE_MS, useFuelStore } from './fuelStore';

/**
 * Runs the station search while the Fuel chips are on: around the visible map centre
 * (the user's location before the map has moved), debounced after map moves. Changing
 * the chip selection searches again at once.
 */
export function useFuelSearch(active: boolean) {
  const enabled = useFuelStore((s) => s.enabled);
  const selected = useFuelStore((s) => s.selected);
  const mapCenter = useMapStore((s) => s.mapCenter);
  const userLocation = useMapStore((s) => s.userLocation);
  const center = mapCenter ?? userLocation ?? fallbackOrigin.location;
  const selectionKey = selected.join('+');

  // Map moves: wait for the map to settle.
  useEffect(() => {
    if (!active || !enabled) return;
    const t = setTimeout(() => void useFuelStore.getState().searchAt(center), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
    // Re-run on the centre's value, not the object identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, enabled, center.latitude, center.longitude]);

  // Chips changed (or turned on): search now.
  useEffect(() => {
    if (!active || !enabled) return;
    void useFuelStore.getState().searchAt(center);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, enabled, selectionKey]);
}

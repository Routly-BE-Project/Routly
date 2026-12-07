import { Keyboard } from 'react-native';
import { create } from 'zustand';

import { hasGoogleMapsKey } from '@/services/config';
import type { FuelStation } from '@/services/fuelStations';
import type { LatLng } from '@/services/types';

/** The place the "About this place" sheet is for (only the id is needed; the rest helps). */
export interface PlaceInfoTarget {
  placeId: string;
  /** Shown while details load, and used by "Search on Google" if details fail. */
  name?: string;
  address?: string;
  /** For the geo: fallback when Google's Maps link is missing. */
  location?: LatLng;
  /** Opened from a fuel / EV station marker: fuel types, connectors and "Navigate here". */
  station?: FuelStation;
}

interface PlaceInfoState {
  target: PlaceInfoTarget | null;
  open: (target: PlaceInfoTarget) => void;
  close: () => void;
}

/** In memory only: which place's sheet is open. Nothing about the place is stored here. */
export const usePlaceInfoStore = create<PlaceInfoState>()((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));

/** Google place ids ("ChIJ…"); saved / pinned places can have local ids like "saved:pin". */
const GOOGLE_PLACE_ID = /^[A-Za-z0-9_-]{16,}$/;

/** "About this place" is offered only for places Place Details can look up. */
export function canShowPlaceInfo(placeId: string | undefined | null): placeId is string {
  if (!placeId) return false;
  return hasGoogleMapsKey ? GOOGLE_PLACE_ID.test(placeId) : true;
}

/** Opens the sheet (in the app, never the close-mode overlay). */
export function openPlaceInfo(target: PlaceInfoTarget) {
  Keyboard.dismiss();
  usePlaceInfoStore.getState().open(target);
}

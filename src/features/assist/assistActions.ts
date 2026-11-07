import { router } from 'expo-router';
import { Keyboard } from 'react-native';

import {
  dismissAssist,
  dismissKeyguard,
  isLocked,
  leaveAssist,
} from '../../../modules/routly-assist';
import { openPlaceInfo, type PlaceInfoTarget } from '../placeInfo/placeInfoStore';
import { useTripStore } from '../trip/tripStore';

/** Back to whatever was behind the overlay; the app itself opens on Home (or sign-in) next time. */
export function closeOverlay() {
  Keyboard.dismiss();
  dismissAssist();
  setTimeout(() => router.replace('/'), 300);
}

/** Where "Open Routly" lands. */
export type OpenTarget =
  /** Home with AI Mode prefilled (saved place, no match, details timeout). */
  | { kind: 'aiMode'; text: string }
  /** Routes for the trip close mode already planned, computed again (routes timeout). */
  | { kind: 'retryRoutes' }
  /** "About this place" for a close-mode result, opened in the app (never on the lock screen). */
  | { kind: 'placeInfo'; place: PlaceInfoTarget };

/**
 * "Open Routly": unlock first (stays put if cancelled), then the app at `target`, else
 * Home (or sign-in when signed out).
 */
export async function openApp(target?: OpenTarget) {
  if (isLocked() && !(await dismissKeyguard())) return;
  Keyboard.dismiss();
  leaveAssist();
  if (target?.kind === 'aiMode') {
    router.replace({ pathname: '/home', params: { ai: target.text } });
  } else if (target?.kind === 'retryRoutes') {
    useTripStore.getState().retry();
    router.replace('/routes');
  } else if (target?.kind === 'placeInfo') {
    // Only now, unlocked and out of the overlay: the sheet lives in the app's map shell.
    router.replace('/routes');
    openPlaceInfo(target.place);
  } else {
    router.replace('/');
  }
}

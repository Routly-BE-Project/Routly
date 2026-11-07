import { router } from 'expo-router';
import { Keyboard } from 'react-native';

import {
  dismissAssist,
  dismissKeyguard,
  isLocked,
  leaveAssist,
} from '../../../modules/routly-assist';

/** Back to whatever was behind the overlay; the app itself opens on Home (or sign-in) next time. */
export function closeOverlay() {
  Keyboard.dismiss();
  dismissAssist();
  setTimeout(() => router.replace('/'), 300);
}

/**
 * "Open Routly": unlock first (stays put if cancelled), then the app — Home with AI Mode
 * prefilled when `prefill` is given, else Home or sign-in.
 */
export async function openApp(prefill?: string) {
  if (isLocked() && !(await dismissKeyguard())) return;
  Keyboard.dismiss();
  leaveAssist();
  if (prefill) router.replace({ pathname: '/home', params: { ai: prefill } });
  else router.replace('/');
}

import { Clipboard, Linking, LogBox } from 'react-native';

import { env } from '@/lib/env';
import { handoffPlan, type RideProvider, type RideTrip } from '@/services/rideCompare';

// Core Clipboard is deprecated but ships in every build; the replacement package is a new
// native module (needs a new build), so keep using it and silence the dev-only notice.
LogBox.ignoreLogs(['Clipboard has been extracted']);

export type HandoffMethod = 'app_link' | 'web_link' | 'store_copy' | 'failed';

/** What the hand-off needs from the platform (injected, so tests can stub it). */
export interface HandoffDeps {
  openURL: (url: string) => Promise<unknown>;
  copy: (text: string) => void;
  toast: (text: string) => void;
}

export const platformDeps: HandoffDeps = {
  openURL: (url) => Linking.openURL(url),
  // React Native core's Clipboard (deprecated, but in every build: no new native module).
  copy: (text) => Clipboard.setString(text),
  toast: () => {},
};

const NAMES: Record<RideProvider, string> = { uber: 'Uber', ola: 'Ola', rapido: 'Rapido' };

/**
 * Opens the provider's app: Uber with the trip filled in (documented link); Ola / Rapido
 * at their own launch link with the destination copied, as no public link carries it.
 * Not installed: the web link (Uber) or the store page.
 * Nothing is booked here: the rider confirms and pays in that app.
 */
export async function handOff(
  provider: RideProvider,
  trip: RideTrip,
  deps: HandoffDeps = platformDeps,
): Promise<HandoffMethod> {
  const plan = handoffPlan(provider, trip, {
    uberClientId: env.uberClientId,
    olaXappToken: env.olaXappToken,
  });
  if (plan.copyDestination) {
    deps.copy(trip.drop.name);
    deps.toast(`Destination copied — paste in ${NAMES[provider]}`);
  }
  if (plan.appUrl) {
    // Not Linking.canOpenURL: on Android 11+ it says false unless the scheme is in the
    // manifest's <queries> (a new build). openURL itself rejects when no app handles it.
    try {
      await deps.openURL(plan.appUrl);
      return 'app_link';
    } catch {
      // Not installed: fall through to the web link / store page.
    }
  }
  for (const url of plan.fallbackUrls) {
    try {
      await deps.openURL(url);
      return plan.copyDestination ? 'store_copy' : 'web_link';
    } catch {
      // Next fallback.
    }
  }
  deps.toast(`Couldn’t open ${NAMES[provider]}`);
  return 'failed';
}

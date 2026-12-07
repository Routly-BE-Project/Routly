import { Clipboard, Linking, LogBox } from 'react-native';

import { env } from '@/lib/env';
import { handoffPlan, type RideProvider, type RideTrip } from '@/services/rideCompare';

// Core Clipboard is deprecated but ships in every build; the replacement package is a new
// native module (needs a new build), so keep using it and silence the dev-only notice.
LogBox.ignoreLogs(['Clipboard has been extracted']);

export type HandoffMethod = 'app_link' | 'web_link' | 'store_copy' | 'failed';

/** What the hand-off needs from the platform (injected, so tests can stub it). */
export interface HandoffDeps {
  canOpenURL: (url: string) => Promise<boolean>;
  openURL: (url: string) => Promise<unknown>;
  copy: (text: string) => void;
  toast: (text: string) => void;
}

export const platformDeps: HandoffDeps = {
  canOpenURL: (url) => Linking.canOpenURL(url),
  openURL: (url) => Linking.openURL(url),
  // React Native core's Clipboard (deprecated, but in every build: no new native module).
  copy: (text) => Clipboard.setString(text),
  toast: () => {},
};

const NAMES: Record<RideProvider, string> = { uber: 'Uber', ola: 'Ola', rapido: 'Rapido' };

/**
 * Opens the provider with the trip filled in when a documented link can carry it;
 * otherwise its store page ("Open" when installed) with the destination copied.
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
  if (plan.appUrl) {
    const can = await deps.canOpenURL(plan.appUrl).catch(() => false);
    if (can) {
      try {
        await deps.openURL(plan.appUrl);
        return 'app_link';
      } catch {
        // Fall through to the web link.
      }
    }
  }
  if (plan.copyDestination) {
    deps.copy(trip.drop.name);
    deps.toast(`Destination copied — paste in ${NAMES[provider]}`);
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

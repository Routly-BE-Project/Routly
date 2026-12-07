import { getNetworkStateAsync } from 'expo-network';

import { aiService, keywordAiService, type AiContext, type AiQuery } from '@/services';
import { useAuthStore } from '@/store/authStore';
import { useRoutlyPrefs } from '@/store/routlyPrefsStore';

import { useMapStore } from '../map/mapStore';
import { currentSavedPlaces, isSet } from '../places/savedPlaces';
import { openRideBooking } from '../rides/openRideBooking';
import { openRoutes } from '../routes/openRoutes';
import { showToast } from '../shell/shellStore';

/** An inline follow-up question under the AI Mode box. */
export interface AiClarify {
  question: string;
  /** 2–3 destinations to tap. */
  options: string[];
  /** The rest of the parse (priority, modes, time) applies to the picked option. */
  base: AiQuery;
}

/** `personal: false` (close mode): saved places aren't sent, so none can be used. */
function context({ personal }: { personal: boolean }): AiContext {
  const prefs = useRoutlyPrefs.getState().prefs;
  return {
    savedPlaces: personal
      ? currentSavedPlaces().map((p) => ({
          label: p.label,
          name: p.place?.name,
        }))
      : [],
    area: useMapStore.getState().area ?? undefined,
    learnFromTrips: prefs?.learnFromTrips ?? true,
  };
}

export const futureDate = (iso?: string) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) && t > Date.now() ? new Date(t) : undefined;
};

/** Plans the parsed trip and shows Routes. */
export async function applyAiQuery(query: AiQuery & { to: string }) {
  // TODO(routing): arriveBy. The Routes API takes arrivalTime for TRANSIT only
  // (not with departureTime, and not for drive/two-wheeler/walk), so honouring
  // it needs a transit-only request plus back-computed road departures.
  if (query.arriveBy && !query.departAt) {
    showToast('Arrive-by times aren’t supported yet. Showing routes leaving now.');
  }
  await openRoutes({
    from: query.from,
    to: query.to,
    priority: query.priority,
    departAt: futureDate(query.departAt),
    modeFilter: query.modes,
    stops: query.stops,
  });
}

/**
 * The one AI Mode parser (in-app and close mode): the `parse-trip` edge function
 * (claude-haiku-4-5, one system prompt and tool schema), keyword fallback on failure.
 * The text goes through as typed or transcribed. `signal` aborts the call (→ keywords).
 */
export async function parseAiText(
  text: string,
  { personal = true, signal }: { personal?: boolean; signal?: AbortSignal } = {},
): Promise<AiQuery | null> {
  await useRoutlyPrefs.getState().hydrate();
  return aiService.parseQuery(text, context({ personal }), { signal });
}

/** AI Mode's offline fallback on its own (close mode, when the AI call timed out). */
export function parseKeywords(text: string): Promise<AiQuery | null> {
  return keywordAiService.parseQuery(text, context({ personal: false }));
}

/** Why AI Mode can't run right now (signed out, or no internet); null when it can. */
export type AiBlocker = 'signedOut' | 'offline';

export async function aiModeBlocker(): Promise<AiBlocker | null> {
  if (useAuthStore.getState().status !== 'signedIn') return 'signedOut';
  const net = await getNetworkStateAsync().catch(() => null);
  if (net && (net.isConnected === false || net.isInternetReachable === false)) return 'offline';
  return null;
}

/** Free text → parse → Routes (or ride booking), or a clarify question (null when done). */
export async function runAiQuery(text: string): Promise<AiClarify | null> {
  const query = await parseAiText(text);
  if (!query) {
    showToast('Try “Quickest way to Pune Station”');
    return null;
  }
  if (query.intent === 'bookRide' && query.to) {
    openRideBooking({ ...query, to: query.to }, text, 'ai_mode');
    return null;
  }
  if (query.to) {
    await applyAiQuery({ ...query, to: query.to });
    return null;
  }
  const saved = currentSavedPlaces()
    .filter(isSet)
    .map((p) => p.label);
  const options = (query.clarifyOptions?.length ? query.clarifyOptions : saved).slice(0, 3);
  return { question: query.clarify ?? 'Where do you want to go?', options, base: query };
}

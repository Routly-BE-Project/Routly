import type { AiQuery, Place, PlaceSuggestion } from '@/services/types';

import { choosePlace } from './placeChoice';
import { isSavedPlaceName, mentionsSavedPlace } from './savedPlaceWords';

/** Close mode never waits longer than this for AI Mode; then the keyword parser answers. */
export const AI_TIMEOUT_MS = 7000;
/** …or this for the Places search; then it says so, with Open Routly. */
export const PLACES_TIMEOUT_MS = 5000;
/** …or this for the picked place's details (coordinates). */
export const DETAILS_TIMEOUT_MS = 5000;
/** …or this for the routes to that place; then Open Routly retries in the app. */
export const ROUTES_TIMEOUT_MS = 12000;

export const ORIGIN_NOTICE = 'Starting from your current location';

export class TimeoutError extends Error {
  constructor() {
    super('timed out');
    this.name = 'TimeoutError';
  }
}

export const abortError = () => {
  const e = new Error('aborted');
  e.name = 'AbortError';
  return e;
};

export const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError';

/**
 * Runs `run` with a signal that aborts after `ms` or when `parent` aborts. Rejects with
 * TimeoutError / AbortError at that moment even if `run` ignores its signal.
 */
export async function withTimeout<T>(
  ms: number,
  run: (signal: AbortSignal) => Promise<T>,
  parent?: AbortSignal,
): Promise<T> {
  if (parent?.aborted) throw abortError();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const stop = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Settle first: a request that rejects synchronously on abort mustn't win the race.
      reject(new TimeoutError());
      controller.abort();
    }, ms);
    onAbort = () => {
      controller.abort();
      reject(abortError());
    };
    parent?.addEventListener('abort', onAbort);
  });
  try {
    return await Promise.race([run(controller.signal), stop]);
  } finally {
    clearTimeout(timer);
    if (onAbort) parent?.removeEventListener('abort', onAbort);
  }
}

/** What close mode needs from the outside (injected, so tests can be slow or fail). */
export interface CloseModeDeps {
  /** AI Mode (parse-trip edge function), without saved places. */
  parse: (text: string, signal: AbortSignal) => Promise<AiQuery | null>;
  /** The keyword parser (AI Mode's offline fallback). */
  keywords: (text: string) => Promise<AiQuery | null>;
  /** The app's location-biased Places autocomplete. */
  autocomplete: (text: string, signal: AbortSignal) => Promise<PlaceSuggestion[]>;
}

/** Stops then the destination, resolved one at a time in order; `resolved` so far. */
export interface Resolution {
  query: AiQuery;
  /** Search strings: the stops in order, then the destination last. */
  names: string[];
  resolved: PlaceSuggestion[];
}

export type PlaceOutcome =
  /** A saved-place word (destination or any stop): close mode can't use saved places. */
  | { kind: 'savedPlace' }
  /** Everything resolved: the destination and the stops in order. */
  | { kind: 'pick'; place: PlaceSuggestion; stops: PlaceSuggestion[]; query: AiQuery }
  /**
   * One name is ambiguous: tap a chip, then `continueResolution`. `stopNumber` (1-based)
   * when it's a stop, null for the destination.
   */
  | {
      kind: 'choose';
      options: PlaceSuggestion[];
      query: AiQuery;
      resolution: Resolution;
      stopNumber: number | null;
    }
  | { kind: 'notFound'; searchText: string }
  /** Places didn't answer in time. */
  | { kind: 'placesTimeout' };

export type CloseModeOutcome =
  | PlaceOutcome
  | { kind: 'noParse' }
  /** "book an auto to …": the ride hand-off needs the phone unlocked (like saved places). */
  | { kind: 'bookRide'; query: AiQuery & { to: string } }
  | { kind: 'clarify'; question: string; options: string[]; query: AiQuery };

/** The one-line notice when the rider named an origin close mode doesn't use. */
export const originNotice = (query: AiQuery | null | undefined): string | null =>
  query?.from ? ORIGIN_NOTICE : null;

/** AI Mode with a 7 s limit; on timeout the keyword parser, as on any AI failure. */
export async function parseWithin(
  text: string,
  deps: CloseModeDeps,
  signal?: AbortSignal,
): Promise<AiQuery | null> {
  try {
    return await withTimeout(AI_TIMEOUT_MS, (s) => deps.parse(text, s), signal);
  } catch (e) {
    if (e instanceof TimeoutError) return deps.keywords(text);
    throw e;
  }
}

type OneOutcome =
  | { kind: 'pick'; place: PlaceSuggestion }
  | { kind: 'choose'; options: PlaceSuggestion[] }
  | { kind: 'notFound'; searchText: string }
  | { kind: 'placesTimeout' };

/** One search string → a place, a choice of 3, or why not (5 s limit). */
async function searchOne(
  searchText: string,
  deps: CloseModeDeps,
  signal?: AbortSignal,
): Promise<OneOutcome> {
  let suggestions: PlaceSuggestion[];
  try {
    suggestions = await withTimeout(
      PLACES_TIMEOUT_MS,
      (s) => deps.autocomplete(searchText, s),
      signal,
    );
  } catch (e) {
    if (e instanceof TimeoutError) return { kind: 'placesTimeout' };
    throw e;
  }
  const choice = choosePlace(searchText, suggestions);
  if (choice.kind === 'none') return { kind: 'notFound', searchText };
  return choice;
}

/**
 * Resolves the remaining names in order (stops first, destination last). Stops at the first
 * ambiguous one with chips; a saved-place word anywhere means unlock instead.
 */
export async function resolvePlaces(
  res: Resolution,
  deps: CloseModeDeps,
  signal?: AbortSignal,
): Promise<PlaceOutcome> {
  if (res.names.some(isSavedPlaceName)) return { kind: 'savedPlace' };
  const resolved = [...res.resolved];
  for (let i = resolved.length; i < res.names.length; i++) {
    const one = await searchOne(res.names[i]!, deps, signal);
    if (one.kind === 'pick') {
      resolved.push(one.place);
      continue;
    }
    if (one.kind === 'choose') {
      return {
        kind: 'choose',
        options: one.options,
        query: res.query,
        resolution: { ...res, resolved },
        stopNumber: i < res.names.length - 1 ? i + 1 : null,
      };
    }
    return one;
  }
  const place = resolved[resolved.length - 1]!;
  return { kind: 'pick', place, stops: resolved.slice(0, -1), query: res.query };
}

/** After a chip tap: that place, then the rest in order. */
export const continueResolution = (
  resolution: Resolution,
  chosen: PlaceSuggestion,
  deps: CloseModeDeps,
  signal?: AbortSignal,
) => resolvePlaces({ ...resolution, resolved: [...resolution.resolved, chosen] }, deps, signal);

/** A destination (with the query's stops before it) → places, a choice of 3, or why not. */
export function findPlace(
  searchText: string,
  query: AiQuery,
  deps: CloseModeDeps,
  signal?: AbortSignal,
): Promise<PlaceOutcome> {
  return resolvePlaces(
    { query, names: [...(query.stops ?? []), searchText], resolved: [] },
    deps,
    signal,
  );
}

/**
 * Spoken or typed close-mode request → what to show. Saved-place words are caught
 * before any Places search. Throws AbortError when `signal` aborts (screen closed) and
 * passes on network errors (the caller checks for offline).
 */
export async function askCloseMode(
  text: string,
  deps: CloseModeDeps,
  signal?: AbortSignal,
): Promise<CloseModeOutcome> {
  const query = await parseWithin(text, deps, signal);
  if (query?.intent === 'bookRide' && query.to) {
    // A saved place can't be used here either; unlocking covers both.
    return { kind: 'bookRide', query: { ...query, to: query.to } };
  }
  if (query?.stops?.some(isSavedPlaceName)) return { kind: 'savedPlace' };
  if (!query?.to) {
    if (mentionsSavedPlace(text)) return { kind: 'savedPlace' };
    if (!query) return { kind: 'noParse' };
    return {
      kind: 'clarify',
      question: query.clarify ?? 'Where do you want to go?',
      options: query.clarifyOptions ?? [],
      query,
    };
  }
  return findPlace(query.to, query, deps, signal);
}

/** Planning a picked place from close mode (injected, so tests can be slow). */
export interface PlanDeps {
  /** The place's coordinates (Places details); rejects when `signal` aborts. */
  details: (placeId: string, signal: AbortSignal) => Promise<Place>;
  /** Resolves once the trip's routes stop loading (ready or error). */
  routesSettled: (signal: AbortSignal) => Promise<void>;
}

/** Details within 5 s, else `detailsTimeout` (a late answer is ignored). */
export async function loadPlace(
  placeId: string,
  deps: PlanDeps,
  signal?: AbortSignal,
): Promise<{ kind: 'place'; place: Place } | { kind: 'detailsTimeout' }> {
  try {
    const place = await withTimeout(DETAILS_TIMEOUT_MS, (s) => deps.details(placeId, s), signal);
    return { kind: 'place', place };
  } catch (e) {
    if (e instanceof TimeoutError) return { kind: 'detailsTimeout' };
    throw e;
  }
}

/** Routes within 12 s, else `routesTimeout` (the late result is then not shown). */
export async function waitForRoutes(
  deps: PlanDeps,
  signal?: AbortSignal,
): Promise<'settled' | 'routesTimeout'> {
  try {
    await withTimeout(ROUTES_TIMEOUT_MS, (s) => deps.routesSettled(s), signal);
    return 'settled';
  } catch (e) {
    if (e instanceof TimeoutError) return 'routesTimeout';
    throw e;
  }
}

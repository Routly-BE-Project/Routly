import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, TextInput, View } from 'react-native';
import { useSharedValue, withTiming } from 'react-native-reanimated';

import { PressableBox } from '@/components/routly/PressableBox';
import {
  locationService,
  placesService,
  type AiQuery,
  type PlaceSuggestion,
  type RankedRoute,
  type Vehicle,
} from '@/services';
import { handoffPlan, type RideProvider } from '@/services/rideCompare';
import { useRoutlyPrefs } from '@/store/routlyPrefsStore';

import { dismissKeyguard, isLocked, leaveAssist } from '../../../modules/routly-assist';
import { aiModeBlocker, futureDate, parseAiText, parseKeywords } from '../home/aiMode';
import { micAllowed, useVoiceInput } from '../home/useVoiceInput';
import { useMapStore } from '../map/mapStore';
import { canShowPlaceInfo, type PlaceInfoTarget } from '../placeInfo/placeInfoStore';
import { bookWith } from '../rides/handoff';
import { useRideStore, type RideRequest } from '../rides/rideStore';
import { requestBusEtas, useDurationRanges } from '../trip/busEtaStore';
import { shownRoutes, useTripStore } from '../trip/tripStore';
import { usePlaceAutocomplete } from '../trip/usePlaceAutocomplete';

import { AssistPanel, OpenRoutlyNotice } from './AssistPanel';
import { closeOverlay, openApp, type OpenTarget } from './assistActions';
import {
  HandoffView,
  QuoteHeader,
  RideAnswer,
  RouteAnswer,
  UnlockCard,
  Working,
} from './CloseModeAnswers';
import {
  abortError,
  askCloseMode,
  continueResolution,
  findPlace,
  isAbort,
  loadPlace,
  originNotice,
  ROUTES_TIMEOUT_MS,
  TimeoutError,
  waitForRoutes,
  withTimeout,
  type CloseModeDeps,
  type CloseModeOutcome,
  type PlanDeps,
  type Resolution,
} from './closeModeFlow';
import { isCancel, placeLabel } from './closeModeText';
import { cm, CmChip, Glyph, GradientFill, RBadge, T, Waveform } from './closeModeUi';

const NO_VEHICLES: Record<Vehicle, boolean> = { car: false, bike: false, cycle: false };
const TOP = 3;
/** "Opening <Provider>…": the app opens by itself after this (Back cancels). */
const AUTO_OPEN_MS = 1200;

export const OFFLINE_TEXT = 'No internet connection. Routly needs it to find routes.';
export const SAVED_PLACE_TEXT = 'Unlock to use your saved places';
export const PLACES_TIMEOUT_TEXT = 'Couldn’t find that place.';
export const DETAILS_TIMEOUT_TEXT = 'Couldn’t load that place.';
export const ROUTES_TIMEOUT_TEXT = 'Routes are taking too long.';
export const FARES_TIMEOUT_TEXT = 'Fares are taking too long.';
export const NO_FARES_TEXT = 'Couldn’t price that trip.';
export const NO_LOCATION_TEXT = 'Couldn’t get your location. Turn on location and try again.';

/** Screen 1's suggestion chips: label → what is asked. Home needs unlock (saved place). */
export const SUGGESTIONS = [
  { label: 'Cheapest auto to Talegaon', ask: 'book cheapest auto to Talegaon' },
  { label: 'Metro to Swargate', ask: 'Metro to Swargate' },
] as const;

/** Close mode's AI Mode: the app's parser (no saved places) and its biased Places search. */
const deps: CloseModeDeps = {
  parse: (text, signal) => parseAiText(text, { personal: false, signal }),
  keywords: parseKeywords,
  autocomplete: (text, signal) =>
    placesService.autocomplete(text, {
      sessionToken: useTripStore.getState().sessionToken,
      near: useMapStore.getState().userLocation ?? undefined,
      signal,
    }),
};

/** Tap-to-pick choices: AI Mode's clarify question, or several Places matches. */
type Choices =
  | { kind: 'clarify'; question: string; options: string[]; query: AiQuery }
  | {
      kind: 'places';
      options: PlaceSuggestion[];
      query: AiQuery;
      /** Where a chip tap continues (stops then destination, in order). */
      resolution: Resolution;
      /** 1-based when choosing a stop, null for the destination. */
      stopNumber: number | null;
    };

/** Something only the full app can do, and where Open Routly takes it. */
interface Stop {
  text: string;
  target?: OpenTarget;
}

type RideQuery = AiQuery & { to: string };

/** Screen 2 for a booking: the request, and whether its fares are in (ride store). */
interface Ride {
  transcript: string;
  query: RideQuery;
  loaded: boolean;
}

/** Screen 3: the provider being handed the trip. */
interface Handoff {
  provider: RideProvider;
  wasLocked: boolean;
  /** The system unlock prompt is up. */
  unlocking: boolean;
  error: string | null;
}

/** Close mode's planning: the app's trip store, with its routes awaited. */
const planDeps: PlanDeps = {
  details: (placeId, signal) => useTripStore.getState().resolve(placeId, { signal }),
  routesSettled: (signal) =>
    new Promise<void>((resolve, reject) => {
      const settled = () => useTripStore.getState().routes.status !== 'loading';
      if (settled()) return resolve();
      const unsubscribe = useTripStore.subscribe(() => {
        if (!settled()) return;
        unsubscribe();
        resolve();
      });
      signal.addEventListener('abort', () => {
        unsubscribe();
        reject(abortError());
      });
    }),
};

/**
 * Close mode, signed in (CLOSE_MODE_SPEC.md): opens listening; spoken or typed text goes
 * through the app's AI Mode (parse-trip, 7 s → keyword parser), then the same Places search
 * (5 s). Screen 1 listens; Screen 2 answers — a booking compares Uber / Ola / Rapido
 * (rideFares.ts) with a Best Pick, anything else the top 3 routes; Screen 3 unlocks and
 * hands the ride to the provider's app (the rider confirms and pays there; ride_handoffs
 * logs it). Shows nothing personal: saved places are never sent or resolved.
 */
export function CloseModeSearch() {
  const [query, setQuery] = useState('');
  /** The words being answered (Screen 2's header). */
  const [asked, setAsked] = useState('');
  const [typing, setTyping] = useState(false);
  const [destination, setDestination] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [stop, setStop] = useState<Stop | null>(null);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [origin, setOrigin] = useState<string | null>(null);
  /** The AI Mode parse or the place search is running. */
  const [thinking, setThinking] = useState(false);
  const inflight = useRef<AbortController | null>(null);
  /** Loading the picked place and its routes / fares; aborted by a new pick, ask, or closing. */
  const planning = useRef<AbortController | null>(null);
  /** The picked place's details are loading (old routes must not show meanwhile). */
  const [loadingPlace, setLoadingPlace] = useState(false);
  /** The picked place, for "About this place" (opened in the app after unlocking). */
  const [picked, setPicked] = useState<PlaceInfoTarget | null>(null);
  /** Routes took over 12 s: a late result is not shown. */
  const [routesTimedOut, setRoutesTimedOut] = useState(false);
  /** Tapped alternative that is now the Best Pick (route id / provider). */
  const [pickedRoute, setPickedRoute] = useState<string | null>(null);
  const [pickedProvider, setPickedProvider] = useState<RideProvider | null>(null);
  /** The current request is a booking (set before its place search). */
  const rideQuery = useRef<RideQuery | null>(null);
  const [ride, setRide] = useState<Ride | null>(null);
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const autoOpen = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The ride store is handed to the app (Open in Routly): don't clear it on closing. */
  const keepRide = useRef(false);
  const sessionToken = useTripStore((s) => s.sessionToken);
  const state = useTripStore((s) => s.routes);
  const priority = useTripStore((s) => s.priority);
  const vehicles = useRoutlyPrefs((s) => s.prefs?.vehicles) ?? NO_VEHICLES;
  const near = useMapStore((s) => s.userLocation);
  const rideStatus = useRideStore((s) => s.status);
  const rideRequest = useRideStore((s) => s.request);
  const level = useSharedValue(0);

  // Closing cancels any request; the ride comparison never outlives the overlay.
  useEffect(
    () => () => {
      inflight.current?.abort();
      planning.current?.abort();
      if (autoOpen.current) clearTimeout(autoOpen.current);
      if (!keepRide.current) useRideStore.getState().close();
    },
    [],
  );

  // Origin = where the phone is (the map, which usually tracks it, may not be mounted).
  useEffect(() => {
    if (useMapStore.getState().userLocation) return;
    locationService
      .currentFix({ timeoutMs: 10_000, prompt: !isLocked() })
      .then((fix) => useMapStore.getState().setUserLocation(fix.position))
      .catch(() => setMessage(NO_LOCATION_TEXT));
  }, []);

  const reset = () => {
    setMessage(null);
    setChoices(null);
    setStop(null);
    setRoutesTimedOut(false);
  };

  /** Back to Screen 1. */
  const clearAnswer = () => {
    planning.current?.abort();
    rideQuery.current = null;
    setRide(null);
    setHandoff(null);
    setDestination(null);
    setOrigin(null);
    setPickedRoute(null);
    setPickedProvider(null);
  };

  /** A Places match → routes from here, with the parsed priority / time / modes. */
  const go = async (
    suggestion: PlaceSuggestion,
    parsed: AiQuery | null,
    stopSuggestions: PlaceSuggestion[] = [],
  ) => {
    planning.current?.abort();
    const controller = new AbortController();
    planning.current = controller;
    const { signal } = controller;
    Keyboard.dismiss();
    reset();
    setPickedRoute(null);
    setDestination(
      stopSuggestions.length
        ? `${suggestion.primary} via ${stopSuggestions.map((s) => s.primary).join(', ')}`
        : suggestion.primary,
    );
    setPicked({
      placeId: suggestion.placeId,
      name: suggestion.primary,
      address: suggestion.secondary,
    });
    setLoadingPlace(true);
    try {
      // Details within 5 s each (coordinates), else Open Routly with the name in AI Mode.
      const [loaded, ...stopLoads] = await Promise.all(
        [suggestion, ...stopSuggestions].map((s) => loadPlace(s.placeId, planDeps, signal)),
      );
      if (signal.aborted || !loaded) return;
      setLoadingPlace(false);
      const stopPlaces = stopLoads.flatMap((l) => (l.kind === 'place' ? [l.place] : []));
      if (loaded.kind === 'detailsTimeout' || stopPlaces.length < stopLoads.length) {
        setDestination(null);
        setStop({
          text: DETAILS_TIMEOUT_TEXT,
          target: { kind: 'aiMode', text: suggestion.primary },
        });
        return;
      }
      setPicked((p) => (p ? { ...p, location: loaded.place.location } : p));
      const trip = useTripStore.getState();
      if (parsed?.priority) trip.setPriority(parsed.priority);
      // Always from here (never a From place left over in the app).
      trip.planTo(loaded.place, {
        departAt: futureDate(parsed?.departAt),
        modeFilter: parsed?.modes ?? null,
        stops: stopPlaces,
      });
      // Routes within 12 s, else Open Routly retries them in the app.
      if ((await waitForRoutes(planDeps, signal)) === 'routesTimeout' && !signal.aborted) {
        setRoutesTimedOut(true);
        setDestination(null);
        setStop({ text: ROUTES_TIMEOUT_TEXT, target: { kind: 'retryRoutes' } });
      }
    } catch (e) {
      if (isAbort(e) || signal.aborted) return;
      setLoadingPlace(false);
      setDestination(null);
      setMessage('Couldn’t find that place. Try again.');
    } finally {
      if (planning.current === controller) planning.current = null;
    }
  };

  /** A booking's place → its fares (ride store: distance, then rideFares.ts estimates). */
  const compareFares = async (suggestion: PlaceSuggestion, q: RideQuery, transcript: string) => {
    planning.current?.abort();
    const controller = new AbortController();
    planning.current = controller;
    const { signal } = controller;
    const inApp: OpenTarget = { kind: 'bookRide', query: q, text: transcript };
    Keyboard.dismiss();
    reset();
    setPickedProvider(null);
    setRide({ transcript, query: q, loaded: false });
    try {
      const loaded = await loadPlace(suggestion.placeId, planDeps, signal);
      if (signal.aborted) return;
      if (loaded.kind === 'detailsTimeout') {
        setRide(null);
        setStop({ text: DETAILS_TIMEOUT_TEXT, target: inApp });
        return;
      }
      // Pickup is "near me": wait for a fix rather than price from the city centre.
      if (!useMapStore.getState().userLocation) {
        const fix = await locationService
          .currentFix({ timeoutMs: 5000, prompt: !isLocked() })
          .catch(() => null);
        if (signal.aborted) return;
        if (!fix) {
          setRide(null);
          setMessage(NO_LOCATION_TEXT);
          return;
        }
        useMapStore.getState().setUserLocation(fix.position);
      }
      const request: RideRequest = {
        text: transcript,
        to: q.to,
        rideClass: q.rideClass ?? 'auto',
        priority: q.priority === 'fastest' ? 'fastest' : 'cheapest',
        source: 'close_mode',
      };
      await withTimeout(
        ROUTES_TIMEOUT_MS,
        () => useRideStore.getState().open(request, loaded.place),
        signal,
      );
      if (!signal.aborted) setRide({ transcript, query: q, loaded: true });
    } catch (e) {
      if (isAbort(e) || signal.aborted) return;
      useRideStore.getState().close();
      setRide(null);
      setStop({
        text: e instanceof TimeoutError ? FARES_TIMEOUT_TEXT : NO_FARES_TEXT,
        target: inApp,
      });
    } finally {
      if (planning.current === controller) planning.current = null;
    }
  };

  const show = async (o: CloseModeOutcome, transcript: string) => {
    switch (o.kind) {
      case 'savedPlace':
        setStop({ text: SAVED_PLACE_TEXT, target: { kind: 'aiMode', text: transcript } });
        return;
      case 'bookRide':
        // Not reached: ask() resolves a booking's place itself.
        setStop({
          text: NO_FARES_TEXT,
          target: { kind: 'bookRide', query: o.query, text: transcript },
        });
        return;
      case 'placesTimeout':
        setStop({ text: PLACES_TIMEOUT_TEXT, target: { kind: 'aiMode', text: transcript } });
        return;
      case 'noParse':
        setMessage('Didn’t catch a destination. Try “Swargate sabse sasta”.');
        return;
      case 'notFound':
        setMessage(`No place found for “${o.searchText}”.`);
        return;
      case 'clarify':
        setOrigin(originNotice(o.query));
        setChoices({ kind: 'clarify', question: o.question, options: o.options, query: o.query });
        return;
      case 'choose':
        setOrigin(originNotice(o.query));
        setChoices({
          kind: 'places',
          options: o.options,
          query: o.query,
          resolution: o.resolution,
          stopNumber: o.stopNumber,
        });
        return;
      case 'pick':
        // Not awaited: the place and its routes / fares have their own loading and limits.
        if (rideQuery.current) {
          void compareFares(o.place, rideQuery.current, transcript);
          return;
        }
        setOrigin(originNotice(o.query));
        void go(o.place, o.query, o.stops);
    }
  };

  /** One request at a time; a newer one (or closing the screen) aborts the older. */
  const run = async (
    transcript: string,
    work: (signal: AbortSignal) => Promise<CloseModeOutcome>,
  ) => {
    inflight.current?.abort();
    planning.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;
    Keyboard.dismiss();
    reset();
    setThinking(true);
    try {
      if ((await aiModeBlocker()) === 'offline') {
        setStop({ text: OFFLINE_TEXT });
        return;
      }
      const outcome = await work(controller.signal);
      if (!controller.signal.aborted) await show(outcome, transcript);
    } catch (e) {
      if (isAbort(e) || controller.signal.aborted) return;
      if ((await aiModeBlocker()) === 'offline') setStop({ text: OFFLINE_TEXT });
      else setMessage('Couldn’t search right now. Try again.');
    } finally {
      if (inflight.current === controller) {
        inflight.current = null;
        setThinking(false);
      }
    }
  };

  /** Spoken or submitted text → AI Mode → place → fares (booking) or routes. */
  const ask = (text: string) => {
    if (!text.trim()) return;
    clearAnswer();
    setAsked(text.trim());
    void run(text, async (signal) => {
      const outcome = await askCloseMode(text, deps, signal);
      if (outcome.kind !== 'bookRide') return outcome;
      // A booking's destination goes through the same Places search (5 s, choices).
      rideQuery.current = outcome.query;
      return findPlace(outcome.query.to, { ...outcome.query, stops: undefined }, deps, signal);
    });
  };

  const pickClarify = (option: string, parsed: AiQuery) =>
    void run(asked, (signal) =>
      findPlace(option, { ...parsed, to: option, clarify: undefined }, deps, signal),
    );

  /** A chip for an ambiguous stop or destination: that place, then the rest in order. */
  const pickPlaceChoice = (option: PlaceSuggestion, resolution: Resolution) =>
    void run(asked, (signal) => continueResolution(resolution, option, deps, signal));

  const voice = useVoiceInput({
    onTranscript: setQuery,
    onDone: (text) => {
      setQuery(text);
      if (isCancel(text)) closeOverlay();
      else ask(text);
    },
    onError: setMessage,
    // Over the lock screen a system dialog would drop the overlay for the lock screen.
    canPrompt: () => !isLocked(),
    onVolume: (v) => {
      level.value = withTiming(v, { duration: 90 });
    },
  });
  useEffect(() => {
    if (!voice.listening) level.value = withTiming(0, { duration: 200 });
  }, [voice.listening, level]);

  // Opens already listening (unless offline).
  const toggleVoice = useRef(voice.toggle);
  useEffect(() => {
    toggleVoice.current = voice.toggle;
  });
  useEffect(() => {
    void aiModeBlocker().then((b) => {
      if (b === 'offline') setStop({ text: OFFLINE_TEXT });
      // Only when the mic is already allowed: never open with a permission dialog.
      else void micAllowed().then((ok) => ok && toggleVoice.current());
    });
  }, []);

  const startTyping = () => {
    // Typing replaces anything half-heard: no stale transcript to append to.
    voice.cancel();
    clearAnswer();
    reset();
    setQuery('');
    setTyping(true);
  };

  // Live suggestions only while typing (not for a transcript or a parsed request).
  const { suggestions } = usePlaceAutocomplete(query, {
    enabled: typing && destination === null && choices === null && !thinking && !stop && !ride,
    sessionToken,
    near,
  });

  /** Routes are shown only for this pick, never stale ones or a result after the timeout. */
  const showRoutes = destination !== null && !loadingPlace && !routesTimedOut;
  const ready = showRoutes && state.status === 'ready' ? state : null;
  const top = useMemo(
    () => (ready ? shownRoutes(ready.routes, priority, vehicles).slice(0, TOP) : []),
    [ready, priority, vehicles],
  );
  useEffect(() => requestBusEtas(top), [top]);
  const ranges = useDurationRanges(top);

  /** Unlock (stays here if cancelled), then the app on Routes (with this route open). */
  const openRoutes = async (route?: RankedRoute) => {
    if (isLocked() && !(await dismissKeyguard())) return;
    leaveAssist();
    router.replace(route ? { pathname: '/routes', params: { open: route.id } } : '/routes');
  };

  // --- Booking hand-off (Screen 3).

  const openProvider = async (provider: RideProvider) => {
    if (autoOpen.current) clearTimeout(autoOpen.current);
    autoOpen.current = null;
    const method = await bookWith(provider);
    if (!method || method === 'failed') {
      setHandoff((h) => h && { ...h, error: 'Couldn’t open the app. Try again.' });
      return;
    }
    // Handed over: the app opens on Home next time, not on this overlay.
    leaveAssist();
    setTimeout(() => router.replace('/'), 300);
  };

  const book = async (provider: RideProvider) => {
    const locked = isLocked();
    setHandoff({ provider, wasLocked: locked, unlocking: locked, error: null });
    if (locked && !(await dismissKeyguard())) {
      setHandoff(null); // unlock cancelled: back to the answer
      return;
    }
    setHandoff((h) => h && { ...h, unlocking: false });
    autoOpen.current = setTimeout(() => void openProvider(provider), AUTO_OPEN_MS);
  };

  const cancelHandoff = () => {
    if (autoOpen.current) clearTimeout(autoOpen.current);
    autoOpen.current = null;
    setHandoff(null);
  };

  const rideReady =
    ride?.loaded && rideStatus.kind === 'ready' && rideRequest?.source === 'close_mode'
      ? rideStatus
      : null;

  // --- Screen 3: unlock → hand-off.
  if (handoff && rideReady && rideRequest) {
    const estimate = rideReady.comparison.estimates.find((e) => e.provider === handoff.provider);
    const plan = handoffPlan(handoff.provider, {
      pickup: useRideStore.getState().pickup,
      drop: { ...rideReady.destination.location, name: rideReady.destination.name },
    });
    return (
      <AssistPanel compact header={null} above={handoff.unlocking ? <UnlockCard /> : undefined}>
        <HandoffView
          label={handoff.wasLocked ? 'After unlock' : 'Booking hand-off'}
          providerName={estimate?.name ?? handoff.provider}
          rideClass={
            estimate?.rideClass ??
            (rideRequest.rideClass === 'any' ? 'auto' : rideRequest.rideClass)
          }
          destination={placeLabel(rideReady.destination)}
          copyDestination={plan.copyDestination}
          error={handoff.error}
          onBack={cancelHandoff}
          onOpen={() => void openProvider(handoff.provider)}
        />
      </AssistPanel>
    );
  }

  // --- Screen 2: ride comparison.
  if (ride) {
    const inApp = () => {
      keepRide.current = true;
      void openApp({ kind: 'bookRide', query: ride.query, text: ride.transcript });
    };
    return (
      <AssistPanel compact header={null}>
        {rideReady && rideRequest && rideReady.comparison.estimates.length > 0 ? (
          <RideAnswer
            transcript={ride.transcript}
            to={ride.query.to}
            destination={rideReady.destination}
            trip={rideReady.trip}
            rideClass={rideRequest.rideClass}
            priority={rideRequest.priority}
            estimates={rideReady.comparison.estimates}
            picked={pickedProvider ?? rideReady.comparison.estimates[0]!.provider}
            onPick={setPickedProvider}
            onBook={(p) => void book(p)}
            onOpenRoutly={inApp}
          />
        ) : (
          <>
            <QuoteHeader text={ride.transcript} />
            {ride.loaded ? (
              <OpenRoutlyNotice text={NO_FARES_TEXT} onOpen={inApp} />
            ) : (
              <Working text="Comparing Uber, Ola and Rapido…" />
            )}
          </>
        )}
      </AssistPanel>
    );
  }

  // --- Screen 2: routes.
  if (destination !== null) {
    const about =
      picked && canShowPlaceInfo(picked.placeId) ? (
        <PressableBox
          onPress={() => void openApp({ kind: 'placeInfo', place: picked })}
          accessibilityRole="button"
          accessibilityLabel={`About this place: ${picked.name ?? destination}. Opens Routly`}
          hitSlop={10}
        >
          <T size={12} weight="semibold" color={cm.teal}>
            About
          </T>
        </PressableBox>
      ) : undefined;
    return (
      <AssistPanel compact header={null}>
        {top.length > 0 ? (
          <RouteAnswer
            transcript={asked || destination}
            to={destination}
            routes={top}
            ranges={ranges}
            priority={priority}
            picked={pickedRoute}
            onPick={setPickedRoute}
            onStart={(r) => void openRoutes(r)}
            onOpenRoutly={() => void openRoutes()}
            toAction={about}
          />
        ) : (
          <>
            <QuoteHeader text={asked || destination} />
            {showRoutes && state.status === 'error' ? (
              <OpenRoutlyNotice text={state.message} onOpen={() => void openRoutes()} />
            ) : ready ? (
              <OpenRoutlyNotice text="No routes found." onOpen={() => void openRoutes()} />
            ) : (
              <Working text={`Finding routes to ${destination}…`} />
            )}
          </>
        )}
      </AssistPanel>
    );
  }

  // --- Screen 1: listening / typing.
  const idle = !thinking && !stop && !choices;
  const status = voice.listening ? 'Listening' : thinking ? 'Thinking' : null;
  return (
    <AssistPanel
      header={
        <View style={styles.header}>
          <RBadge />
          <T size={14} weight="medium" color={cm.textMuted}>
            Routly
          </T>
          {status && (
            <View style={styles.status}>
              <View style={styles.statusDot} />
              <T size={12} weight="semibold" color={cm.teal}>
                {status}
              </T>
            </View>
          )}
        </View>
      }
    >
      <T size={26} weight="semibold" style={styles.title}>
        Ask Routly — where to?
      </T>

      {typing ? (
        <TextInput
          value={query}
          onChangeText={(t) => {
            setQuery(t);
            setChoices(null);
            setOrigin(null);
          }}
          onSubmitEditing={() => ask(query)}
          autoFocus
          placeholder="Type a place or a request"
          placeholderTextColor={cm.textFaint}
          returnKeyType="search"
          style={styles.input}
          accessibilityLabel="Destination"
        />
      ) : (
        <T size={17} color={query ? cm.textSoft : cm.textFaint} style={styles.transcript}>
          {query || (voice.listening ? 'Say where you want to go…' : 'Tap the mic and speak')}
          {voice.listening && <T color={cm.teal}>|</T>}
        </T>
      )}

      {idle && !typing && <Waveform level={level} />}
      {thinking && <Working text="Understanding your request…" />}
      {message && (
        <T size={13} color={cm.danger}>
          {message}
        </T>
      )}
      {stop && <OpenRoutlyNotice text={stop.text} onOpen={() => void openApp(stop.target)} />}
      {origin && choices && (
        <T size={12} color={cm.textMuted}>
          {origin}
        </T>
      )}

      {choices && (
        <View style={styles.block}>
          <T size={15} weight="semibold">
            {choices.kind === 'clarify'
              ? choices.question
              : choices.stopNumber
                ? `Which one for stop ${choices.stopNumber}?`
                : 'Which one?'}
          </T>
          <View style={styles.chips}>
            {choices.kind === 'clarify'
              ? choices.options.map((option) => (
                  <CmChip
                    key={option}
                    label={option.replace(/, Pune$/i, '')}
                    onPress={() => pickClarify(option, choices.query)}
                  />
                ))
              : choices.options.map((option) => (
                  <CmChip
                    key={option.placeId}
                    label={option.primary}
                    detail={option.secondary}
                    onPress={() => pickPlaceChoice(option, choices.resolution)}
                  />
                ))}
          </View>
        </View>
      )}

      {typing && suggestions.length > 0 && !choices && (
        <View>
          {suggestions.slice(0, 4).map((s) => (
            <PressableBox
              key={s.placeId}
              onPress={() => {
                setAsked(s.primary);
                setOrigin(null);
                void go(s, null);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${s.primary}${s.secondary ? `, ${s.secondary}` : ''}`}
              style={styles.suggestion}
              pressedStyle={styles.pressed}
            >
              <T size={15} weight="medium" numberOfLines={1}>
                {s.primary}
              </T>
              {s.secondary && (
                <T size={12} color={cm.textFaint} numberOfLines={1}>
                  {s.secondary}
                </T>
              )}
            </PressableBox>
          ))}
        </View>
      )}

      {idle && !(typing && suggestions.length > 0) && (
        <View style={styles.chips}>
          {SUGGESTIONS.map((s) => (
            <CmChip
              key={s.label}
              label={s.label}
              onPress={() => {
                setQuery(s.label);
                ask(s.ask);
              }}
            />
          ))}
          <CmChip
            label="Home"
            accessibilityLabel="Home. Saved places need unlock"
            icon={<Glyph name="lock" size={13} color={cm.textMuted} />}
            onPress={() =>
              setStop({ text: SAVED_PLACE_TEXT, target: { kind: 'aiMode', text: 'Home' } })
            }
          />
        </View>
      )}

      <View style={styles.controls}>
        <PressableBox
          onPress={typing ? () => setTyping(false) : startTyping}
          accessibilityRole="button"
          accessibilityLabel={typing ? 'Speak instead' : 'Type instead'}
          style={[styles.keyboard, typing && styles.keyboardOn]}
          pressedStyle={styles.pressed}
        >
          <Glyph name="keyboard" size={20} color={typing ? cm.teal : cm.textSoft} />
        </PressableBox>
        <T size={12} color={cm.textHint} style={styles.hint}>
          Tap outside or swipe down to close
        </T>
        <PressableBox
          onPress={() => {
            if (typing) setTyping(false);
            void voice.toggle();
          }}
          accessibilityRole="button"
          accessibilityLabel={voice.listening ? 'Stop listening' : 'Speak your destination'}
          style={styles.mic}
          pressedStyle={styles.pressed}
        >
          <GradientFill radius={30} stops={[cm.teal, cm.blue]} diagonal={1} />
          {voice.starting ? (
            <ActivityIndicator color={cm.onGradient} />
          ) : (
            <Glyph name="mic" size={24} color={cm.onGradient} />
          )}
        </PressableBox>
      </View>
    </AssistPanel>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  status: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: cm.teal },
  title: { lineHeight: 32, letterSpacing: -0.3 },
  transcript: { lineHeight: 25 },
  input: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: cm.border,
    backgroundColor: cm.surface,
    paddingHorizontal: 14,
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
    color: cm.text,
  },
  block: { gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  suggestion: { paddingVertical: 8, gap: 2, minHeight: 44 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  keyboard: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: cm.border,
    backgroundColor: cm.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyboardOn: { borderColor: cm.teal },
  hint: { flex: 1, textAlign: 'center' },
  mic: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: cm.blue,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 0 24px rgba(63,211,180,0.45)',
  },
});

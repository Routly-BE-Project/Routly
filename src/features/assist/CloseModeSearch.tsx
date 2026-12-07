import { router } from 'expo-router';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Icon } from '@/components/routly/Icon';
import { ModePill } from '@/components/routly/ModePill';
import { PressableBox } from '@/components/routly/PressableBox';
import { RText } from '@/components/routly/RText';
import { routeCost, shortLegLabel } from '@/components/routly/routeFormat';
import {
  locationService,
  placesService,
  type AiQuery,
  type PlaceSuggestion,
  type RankedRoute,
  type Vehicle,
} from '@/services';
import { useRoutlyPrefs } from '@/store/routlyPrefsStore';
import { colors, fonts, radius } from '@/theme/routly';

import { dismissKeyguard, isLocked, leaveAssist } from '../../../modules/routly-assist';
import { aiModeBlocker, futureDate, parseAiText, parseKeywords } from '../home/aiMode';
import { useVoiceInput } from '../home/useVoiceInput';
import { useMapStore } from '../map/mapStore';
import { canShowPlaceInfo, type PlaceInfoTarget } from '../placeInfo/placeInfoStore';
import { requestBusEtas, useDurationRanges } from '../trip/busEtaStore';
import { shownRoutes, useTripStore } from '../trip/tripStore';
import { usePlaceAutocomplete } from '../trip/usePlaceAutocomplete';

import { AssistPanel, OpenRoutlyNotice } from './AssistPanel';
import { openApp, type OpenTarget } from './assistActions';
import {
  abortError,
  askCloseMode,
  continueResolution,
  findPlace,
  isAbort,
  loadPlace,
  originNotice,
  waitForRoutes,
  type CloseModeDeps,
  type CloseModeOutcome,
  type PlanDeps,
  type Resolution,
} from './closeModeFlow';

const NO_VEHICLES: Record<Vehicle, boolean> = { car: false, bike: false, cycle: false };
const TOP = 3;

export const OFFLINE_TEXT = 'No internet connection. Routly needs it to find routes.';
export const SAVED_PLACE_TEXT = 'Unlock to use your saved places';
/** Ride booking opens another app: never from the lock screen. */
export const BOOK_RIDE_TEXT = 'Unlock to compare Uber, Ola and Rapido';
export const PLACES_TIMEOUT_TEXT = 'Couldn’t find that place.';
export const DETAILS_TIMEOUT_TEXT = 'Couldn’t load that place.';
export const ROUTES_TIMEOUT_TEXT = 'Routes are taking too long.';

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
 * Close mode, signed in: "Where to?" by voice or text, from the current location, then the
 * top 3 ranked routes; picking one unlocks the phone if needed and opens it on Routes.
 * Spoken / submitted text goes through the app's AI Mode (parse-trip edge function, 7 s
 * limit → keyword parser), then the same Places search (5 s limit). Shows nothing personal:
 * saved places are never sent or resolved; a saved-place word asks to unlock instead.
 */
export function CloseModeSearch() {
  const [query, setQuery] = useState('');
  const [destination, setDestination] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [stop, setStop] = useState<Stop | null>(null);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [origin, setOrigin] = useState<string | null>(null);
  /** The AI Mode parse or the place search is running. */
  const [thinking, setThinking] = useState(false);
  const inflight = useRef<AbortController | null>(null);
  /** Loading the picked place and its routes; aborted by a new pick, a new ask, or closing. */
  const planning = useRef<AbortController | null>(null);
  /** The picked place's details are loading (old routes must not show meanwhile). */
  const [loadingPlace, setLoadingPlace] = useState(false);
  /** The picked place, for "About this place" (opened in the app after unlocking). */
  const [picked, setPicked] = useState<PlaceInfoTarget | null>(null);
  /** Routes took over 12 s: a late result is not shown. */
  const [routesTimedOut, setRoutesTimedOut] = useState(false);
  const sessionToken = useTripStore((s) => s.sessionToken);
  const state = useTripStore((s) => s.routes);
  const priority = useTripStore((s) => s.priority);
  const vehicles = useRoutlyPrefs((s) => s.prefs?.vehicles) ?? NO_VEHICLES;
  const near = useMapStore((s) => s.userLocation);

  // Offline: say so up front, with a way into the app. Closing cancels any request.
  useEffect(() => {
    void aiModeBlocker().then((b) => {
      if (b === 'offline') setStop({ text: OFFLINE_TEXT });
    });
    return () => {
      inflight.current?.abort();
      planning.current?.abort();
    };
  }, []);

  // Origin = where the phone is (the map, which usually tracks it, may not be mounted).
  useEffect(() => {
    if (useMapStore.getState().userLocation) return;
    locationService
      .currentFix({ timeoutMs: 10_000 })
      .then((fix) => useMapStore.getState().setUserLocation(fix.position))
      .catch(() => setMessage('Couldn’t get your location. Turn on location and try again.'));
  }, []);

  const reset = () => {
    setMessage(null);
    setChoices(null);
    setStop(null);
    setRoutesTimedOut(false);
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

  const show = async (o: CloseModeOutcome, transcript: string) => {
    switch (o.kind) {
      case 'savedPlace':
        setStop({ text: SAVED_PLACE_TEXT, target: { kind: 'aiMode', text: transcript } });
        return;
      case 'bookRide':
        setStop({
          text: `${BOOK_RIDE_TEXT} to ${o.query.to}`,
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
        setOrigin(originNotice(o.query));
        // Not awaited: the places and their routes have their own loading state and limits.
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

  /** Spoken or submitted text → AI Mode → place → routes. */
  const ask = (text: string) => {
    if (!text.trim()) return;
    setDestination(null);
    setOrigin(null);
    void run(text, (signal) => askCloseMode(text, deps, signal));
  };

  const pickClarify = (option: string, parsed: AiQuery) =>
    void run(query, (signal) =>
      findPlace(option, { ...parsed, to: option, clarify: undefined }, deps, signal),
    );

  /** A chip for an ambiguous stop or destination: that place, then the rest in order. */
  const pickPlaceChoice = (option: PlaceSuggestion, resolution: Resolution) =>
    void run(query, (signal) => continueResolution(resolution, option, deps, signal));

  const voice = useVoiceInput({
    onTranscript: setQuery,
    onDone: (text) => {
      setQuery(text);
      ask(text);
    },
    onError: setMessage,
  });

  // Live suggestions only while typing (not for a transcript or a parsed request).
  const { suggestions } = usePlaceAutocomplete(query, {
    enabled: destination === null && choices === null && !thinking && !voice.listening && !stop,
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

  const open = async (route: RankedRoute) => {
    if (isLocked() && !(await dismissKeyguard())) return; // stays here if unlock was cancelled
    leaveAssist();
    router.replace({ pathname: '/routes', params: { open: route.id } });
  };

  return (
    <AssistPanel listening={voice.listening} subtitle="from your current location">
      <View style={styles.pill}>
        <TextInput
          value={query}
          onChangeText={(t) => {
            setQuery(t);
            setChoices(null);
            setOrigin(null);
            if (destination) setDestination(null);
          }}
          onSubmitEditing={() => ask(query)}
          placeholder="Ask Routly — where to?"
          placeholderTextColor={colors.textSecondary}
          returnKeyType="search"
          style={styles.input}
          accessibilityLabel="Destination"
        />
        <PressableBox
          onPress={() => void voice.toggle()}
          accessibilityRole="button"
          accessibilityLabel={voice.listening ? 'Stop listening' : 'Speak your destination'}
          style={[styles.mic, voice.listening && styles.micOn]}
          pressedStyle={styles.pressed}
        >
          {voice.starting ? (
            <ActivityIndicator color={colors.textOnPrimary} />
          ) : (
            <Icon name="mic" size={20} color={colors.textOnPrimary} />
          )}
        </PressableBox>
      </View>
      {voice.listening && <RText variant="caption">Listening…</RText>}
      {thinking && (
        <View style={styles.thinking}>
          <ActivityIndicator size="small" color={colors.primary} />
          <RText variant="caption">Understanding your request…</RText>
        </View>
      )}
      {message && (
        <RText variant="caption" color={colors.danger}>
          {message}
        </RText>
      )}

      {stop && <OpenRoutlyNotice text={stop.text} onOpen={() => void openApp(stop.target)} />}

      {origin && (choices || destination !== null) && (
        <View style={styles.origin}>
          <Icon name="locate" size={14} color={colors.textSecondary} />
          <RText variant="caption">{origin}</RText>
        </View>
      )}

      {choices && (
        <View style={styles.choices}>
          <RText variant="body" family={fonts.extrabold}>
            {choices.kind === 'clarify'
              ? choices.question
              : choices.stopNumber
                ? `Which one for stop ${choices.stopNumber}?`
                : 'Which one?'}
          </RText>
          <View style={styles.chips}>
            {choices.kind === 'clarify'
              ? choices.options.map((option) => (
                  <Chip
                    key={option}
                    label={option.replace(/, Pune$/i, '')}
                    onPress={() => pickClarify(option, choices.query)}
                  />
                ))
              : choices.options.map((option) => (
                  <Chip
                    key={option.placeId}
                    label={option.primary}
                    detail={option.secondary}
                    onPress={() => pickPlaceChoice(option, choices.resolution)}
                  />
                ))}
          </View>
        </View>
      )}

      {destination === null &&
        suggestions.slice(0, 4).map((s) => (
          <PressableBox
            key={s.placeId}
            onPress={() => {
              setOrigin(null);
              void go(s, null);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${s.primary}${s.secondary ? `, ${s.secondary}` : ''}`}
            style={styles.suggestion}
            pressedStyle={styles.pressed}
          >
            <RText variant="body" family={fonts.extrabold} numberOfLines={1}>
              {s.primary}
            </RText>
            {s.secondary && (
              <RText variant="caption" numberOfLines={1}>
                {s.secondary}
              </RText>
            )}
          </PressableBox>
        ))}

      {destination !== null && (
        <View style={styles.results}>
          <View style={styles.resultsHeader}>
            <RText variant="body" family={fonts.extrabold} numberOfLines={1} style={styles.flex}>
              To {destination}
            </RText>
            {picked && canShowPlaceInfo(picked.placeId) && (
              <PressableBox
                onPress={() => void openApp({ kind: 'placeInfo', place: picked })}
                accessibilityRole="button"
                accessibilityLabel={`About this place: ${picked.name ?? destination}. Opens Routly`}
                hitSlop={8}
              >
                <RText variant="body" family={fonts.extrabold} color={colors.primary}>
                  About
                </RText>
              </PressableBox>
            )}
            <PressableBox
              onPress={() => {
                setDestination(null);
                setQuery('');
                setOrigin(null);
                reset();
              }}
              accessibilityRole="button"
              hitSlop={8}
            >
              <RText variant="body" family={fonts.extrabold} color={colors.primary}>
                Change
              </RText>
            </PressableBox>
          </View>
          {(loadingPlace || (showRoutes && state.status === 'loading')) && (
            <ActivityIndicator color={colors.primary} />
          )}
          {showRoutes && state.status === 'error' && (
            <RText variant="caption" color={colors.danger}>
              {state.message}
            </RText>
          )}
          {ready && top.length === 0 && <RText variant="caption">No routes found.</RText>}
          {top.map((route, i) => (
            <RouteRow
              key={route.id}
              route={route}
              index={i}
              range={ranges.get(route.id)}
              onPress={() => void open(route)}
            />
          ))}
        </View>
      )}
    </AssistPanel>
  );
}

/** A tap choice: a clarify option or one of several Places matches. */
function Chip({ label, detail, onPress }: { label: string; detail?: string; onPress: () => void }) {
  return (
    <PressableBox
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      style={styles.chip}
      pressedStyle={styles.pressed}
    >
      <RText variant="body" size={14} family={fonts.extrabold} numberOfLines={1}>
        {label}
      </RText>
      {detail && (
        <RText variant="caption" size={11} numberOfLines={1}>
          {detail}
        </RText>
      )}
    </PressableBox>
  );
}

/** One of the top 3: time (bus ETA range), fare / fuel cost, mode pills. Rises in, staggered. */
function RouteRow({
  route,
  index,
  range,
  onPress,
}: {
  route: RankedRoute;
  index: number;
  range: { lowMin: number; highMin: number } | undefined;
  onPress: () => void;
}) {
  const time =
    range && range.highMin > range.lowMin
      ? `${range.lowMin}–${range.highMin}`
      : String(range?.lowMin ?? route.durationMin);
  return (
    <Animated.View entering={FadeInDown.delay(index * 80).duration(260)}>
      <PressableBox
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${route.name}, ${time.replace('–', ' to ')} minutes, ${routeCost(route)}. Open in Routly`}
        style={styles.card}
        pressedStyle={styles.pressed}
      >
        <View style={styles.cardRow}>
          <RText variant="price" size={22}>
            {time}
            <RText variant="caption"> min</RText>
          </RText>
          <RText variant="body" size={15} family={fonts.extrabold}>
            {routeCost(route)}
          </RText>
        </View>
        <View style={styles.legs}>
          {route.legs.map((leg, i) => (
            <Fragment key={`${leg.label}-${i}`}>
              {i > 0 && (
                <RText variant="body" color={colors.separator}>
                  ›
                </RText>
              )}
              <ModePill mode={leg.mode} label={shortLegLabel(leg)} icon />
            </Fragment>
          ))}
        </View>
      </PressableBox>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingLeft: 18,
    paddingRight: 6,
    minHeight: 56,
  },
  input: { flex: 1, fontFamily: fonts.semibold, fontSize: 16, color: colors.textPrimary },
  mic: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micOn: { backgroundColor: colors.accent },
  pressed: { opacity: 0.8 },
  suggestion: { paddingVertical: 8, gap: 2 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  origin: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  choices: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    maxWidth: '100%',
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  results: { gap: 10 },
  resultsHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { backgroundColor: colors.background, borderRadius: radius.card, padding: 14, gap: 8 },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  legs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
});

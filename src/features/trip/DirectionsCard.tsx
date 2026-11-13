import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { useState, type Ref } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  View,
  type TextInput,
} from 'react-native';

import { Icon } from '@/components/routly/Icon';
import { IconButton } from '@/components/routly/IconButton';
import { PressableBox } from '@/components/routly/PressableBox';
import { RouteRail } from '@/components/routly/RouteRail';
import { RText } from '@/components/routly/RText';
import type { Place, PlaceSuggestion } from '@/services';
import { colors, fonts, radius, shadows } from '@/theme/routly';

import { useMapStore } from '../map/mapStore';
import { canShowPlaceInfo, openPlaceInfo } from '../placeInfo/placeInfoStore';
import { placeIcon } from '../places/placeIcon';
import { isSet, useSavedPlaces } from '../places/savedPlaces';

import { MAX_STOPS, unresolvedStops, useTripStore } from './tripStore';
import { usePlaceAutocomplete } from './usePlaceAutocomplete';

/** From, To, or an intermediate stop (by its key). */
type Field = 'from' | 'to' | `stop:${string}`;

const stopKeyOf = (field: Field | null) => (field?.startsWith('stop:') ? field.slice(5) : null);

/** Height one stop field adds to the From→To rail. */
const STOP_ROW_PX = 60;

const START = { start: 0, end: 0 };

interface DirectionsCardProps {
  toInputRef?: Ref<TextInput>;
  /** Called after From or To changes while a destination is set (Home → Routes). */
  onPicked?: () => void;
  onError: (message: string) => void;
}

/** From/To search with place suggestions. Shared by Home and Routes (trip store). */
export function DirectionsCard({ toInputRef, onPicked, onError }: DirectionsCardProps) {
  const trip = useTripStore();
  const area = useMapStore((s) => s.area);
  const near = useMapStore((s) => s.userLocation);
  const saved = useSavedPlaces().filter(isSet);
  const [active, setActive] = useState<Field | null>(null);
  /** The field holding keyboard focus (drives the text scroll position). */
  const [focused, setFocused] = useState<Field | null>(null);
  const activeStop = trip.stops.find((s) => s.key === stopKeyOf(active));
  const draft =
    active === 'from'
      ? trip.fromDraft
      : active === 'to'
        ? trip.toDraft
        : (activeStop?.draft ?? null);
  const unresolved = unresolvedStops(trip.stops);
  const { suggestions, loading, failed } = usePlaceAutocomplete(draft ?? '', {
    enabled: draft !== null,
    sessionToken: trip.sessionToken,
    near,
  });

  const currentLabel = area ? `Your location · ${area}` : 'Your location';
  const fromValue =
    trip.fromDraft ?? (trip.from.kind === 'current' ? currentLabel : trip.from.place.name);
  const toValue = trip.toDraft ?? trip.to?.name ?? '';

  const afterPick = () => {
    if (useTripStore.getState().to) onPicked?.();
  };

  const pick = async (field: Field, s: PlaceSuggestion) => {
    Keyboard.dismiss();
    setActive(null);
    try {
      const place = await trip.resolve(s.placeId);
      choose(field, place);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Couldn’t open that place.');
    }
  };

  /** A picked place for From, To or a stop. */
  const choose = (field: Field, place: Place) => {
    const stopKey = stopKeyOf(field);
    if (field === 'from') trip.pickFrom({ kind: 'place', place });
    else if (stopKey) trip.pickStop(stopKey, place);
    else trip.pickTo(place);
    afterPick();
  };

  const pickSaved = (field: Field, place: Place) => {
    Keyboard.dismiss();
    setActive(null);
    choose(field, place);
  };

  const useMyLocation = () => {
    Keyboard.dismiss();
    setActive(null);
    trip.pickFrom({ kind: 'current' });
    afterPick();
  };

  const showList = active !== null && draft !== null && draft.trim().length > 0;
  // Nothing typed yet: saved places first (the field may still show the current pick).
  const showSaved = focused !== null && focused === active && !showList && saved.length > 0;

  return (
    <View style={[styles.card, shadows.selectedCard]}>
      <View style={styles.body}>
        <RouteRail line={38 + trip.stops.length * STOP_ROW_PX} />
        <View style={styles.fields}>
          <View style={styles.field}>
            <RText variant="fieldLabel">From</RText>
            <BottomSheetTextInput
              value={fromValue}
              onChangeText={trip.setFromDraft}
              onFocus={() => {
                setActive('from');
                setFocused('from');
              }}
              // Android scrolls long text to its end; show the start when not editing.
              selection={focused === 'from' ? undefined : START}
              onBlur={() => {
                setFocused(null);
                if (trip.fromDraft !== null && !trip.fromDraft.trim()) trip.setFromDraft(null);
              }}
              selectTextOnFocus
              accessibilityLabel="From"
              returnKeyType="search"
              style={styles.input}
            />
          </View>
          {trip.stops.map((stop, i) => {
            const field: Field = `stop:${stop.key}`;
            const n = i + 1;
            return (
              <View key={stop.key} style={styles.stopRow}>
                <View style={[styles.field, styles.stopField]}>
                  <RText variant="fieldLabel">Stop {n}</RText>
                  <BottomSheetTextInput
                    value={stop.draft ?? stop.place?.name ?? ''}
                    onChangeText={(t) => trip.setStopDraft(stop.key, t)}
                    onFocus={() => {
                      setActive(field);
                      setFocused(field);
                    }}
                    onBlur={() => {
                      setFocused(null);
                      // Left empty with a place picked: show the place again.
                      if (stop.place && stop.draft !== null && !stop.draft.trim()) {
                        trip.setStopDraft(stop.key, null);
                      }
                    }}
                    selection={focused === field ? undefined : START}
                    placeholder="Search a stop"
                    placeholderTextColor={colors.textSecondary}
                    selectTextOnFocus
                    accessibilityLabel={`Stop ${n}`}
                    returnKeyType="search"
                    style={styles.input}
                  />
                </View>
                <View style={styles.stopActions}>
                  <PressableBox
                    onPress={() => trip.moveStop(stop.key, -1)}
                    disabled={i === 0}
                    accessibilityRole="button"
                    accessibilityLabel={`Move stop ${n} up`}
                    accessibilityState={{ disabled: i === 0 }}
                    hitSlop={4}
                    style={[styles.stopButton, i === 0 && styles.stopButtonOff]}
                  >
                    <RText variant="body" family={fonts.extrabold}>
                      ↑
                    </RText>
                  </PressableBox>
                  <PressableBox
                    onPress={() => trip.moveStop(stop.key, 1)}
                    disabled={i === trip.stops.length - 1}
                    accessibilityRole="button"
                    accessibilityLabel={`Move stop ${n} down`}
                    accessibilityState={{ disabled: i === trip.stops.length - 1 }}
                    hitSlop={4}
                    style={[styles.stopButton, i === trip.stops.length - 1 && styles.stopButtonOff]}
                  >
                    <RText variant="body" family={fonts.extrabold}>
                      ↓
                    </RText>
                  </PressableBox>
                  <PressableBox
                    onPress={() => {
                      if (active === field) setActive(null);
                      trip.removeStop(stop.key);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove stop ${n}`}
                    hitSlop={4}
                    style={styles.stopButton}
                  >
                    <Icon name="close" size={16} color={colors.textSecondary} />
                  </PressableBox>
                </View>
              </View>
            );
          })}
          <View style={styles.field}>
            <RText variant="fieldLabel">To</RText>
            <BottomSheetTextInput
              ref={toInputRef as Ref<never>}
              value={toValue}
              onChangeText={trip.setToDraft}
              onFocus={() => {
                setActive('to');
                setFocused('to');
              }}
              onBlur={() => setFocused(null)}
              selection={focused === 'to' ? undefined : START}
              placeholder="Where to?"
              placeholderTextColor={colors.textSecondary}
              selectTextOnFocus
              accessibilityLabel="To"
              returnKeyType="search"
              style={styles.input}
            />
          </View>
        </View>
        <IconButton
          icon="swap"
          accessibilityLabel="Swap From and To"
          onPress={() => {
            trip.swap();
            afterPick();
          }}
        />
      </View>

      <View style={styles.stopFooter}>
        {trip.stops.length < MAX_STOPS && (
          <PressableBox
            onPress={() => {
              trip.addStop();
              const added = useTripStore.getState().stops.at(-1);
              if (added) {
                setActive(`stop:${added.key}`);
                setFocused(null);
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Add stop"
            hitSlop={6}
            style={styles.addStop}
          >
            <Icon name="plus" size={16} color={colors.primary} />
            <RText variant="body" size={14} family={fonts.extrabold} color={colors.primary}>
              Add stop
            </RText>
          </PressableBox>
        )}
        {unresolved.length > 0 && (
          <RText variant="caption" color={colors.danger} accessibilityRole="alert">
            {unresolved.length === 1
              ? `Pick a place for stop ${unresolved[0]} to find routes.`
              : `Pick places for stops ${unresolved.join(' and ')} to find routes.`}
          </RText>
        )}
      </View>

      {active === 'from' && trip.from.kind === 'place' && (
        <Pressable onPress={useMyLocation} accessibilityRole="button" style={styles.suggestion}>
          <RText variant="body" color={colors.primary}>
            ◎ Use my location
          </RText>
        </Pressable>
      )}

      {showSaved && (
        <View style={styles.suggestions} accessibilityRole="list">
          {saved.map((sp) => {
            const { icon, fg } = placeIcon(sp.label);
            return (
              <PressableBox
                key={sp.label}
                onPress={() => pickSaved(focused, sp.place)}
                accessibilityRole="button"
                accessibilityLabel={`${sp.label}, ${sp.place.name}`}
                style={[styles.suggestion, styles.savedRow]}
                pressedStyle={styles.pressed}
              >
                <Icon name={icon} size={18} color={fg} />
                <View style={styles.savedText}>
                  <RText variant="body" numberOfLines={1}>
                    {sp.label}
                  </RText>
                  <RText variant="caption" numberOfLines={1}>
                    {sp.place.name}
                  </RText>
                </View>
              </PressableBox>
            );
          })}
        </View>
      )}

      {showList && (
        <View style={styles.suggestions} accessibilityRole="list">
          {suggestions.map((s) => (
            <View key={s.placeId} style={styles.suggestionRow}>
              <PressableBox
                onPress={() => pick(active, s)}
                accessibilityRole="button"
                accessibilityLabel={[s.primary, s.secondary].filter(Boolean).join(', ')}
                style={[styles.suggestion, styles.suggestionMain]}
                pressedStyle={styles.pressed}
              >
                <RText variant="body" numberOfLines={1}>
                  {s.primary}
                </RText>
                {!!s.secondary && (
                  <RText variant="caption" numberOfLines={1}>
                    {s.secondary}
                  </RText>
                )}
              </PressableBox>
              {canShowPlaceInfo(s.placeId) && (
                <PressableBox
                  onPress={() =>
                    openPlaceInfo({ placeId: s.placeId, name: s.primary, address: s.secondary })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`About this place: ${s.primary}`}
                  style={styles.suggestionInfo}
                  pressedStyle={styles.pressed}
                >
                  <Icon name="info" size={20} color={colors.textSecondary} />
                </PressableBox>
              )}
            </View>
          ))}
          {loading && suggestions.length === 0 && (
            <View style={styles.suggestion}>
              <ActivityIndicator color={colors.primary} />
            </View>
          )}
          {!loading && suggestions.length === 0 && (
            <View style={styles.suggestion}>
              <RText variant="caption">
                {failed ? 'Search isn’t available right now.' : 'No places found.'}
              </RText>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: radius.card,
    padding: 16,
    gap: 12,
  },
  body: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fields: { flex: 1, gap: 8 },
  stopRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stopField: { flex: 1 },
  stopActions: { flexDirection: 'row', alignItems: 'center' },
  stopButton: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
  stopButtonOff: { opacity: 0.3 },
  stopFooter: { gap: 6, paddingTop: 8 },
  addStop: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  field: {
    backgroundColor: colors.background,
    borderRadius: radius.tileSm,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  input: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.textPrimary,
    padding: 0,
    minHeight: 22,
  },
  suggestions: {
    borderRadius: radius.tileSm,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  suggestionMain: { flex: 1, borderBottomWidth: 0 },
  suggestionInfo: { width: 48, alignItems: 'center', justifyContent: 'center' },
  suggestion: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  pressed: { backgroundColor: colors.background },
  savedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 10 },
  savedText: { flex: 1, minWidth: 0 },
});

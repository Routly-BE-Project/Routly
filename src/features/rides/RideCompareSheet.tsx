import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/components/routly/Chip';
import { Icon } from '@/components/routly/Icon';
import { PressableBox } from '@/components/routly/PressableBox';
import { PrimaryButton } from '@/components/routly/PrimaryButton';
import { RText } from '@/components/routly/RText';
import {
  estimateText,
  RIDE_CLASSES,
  rideChoiceLabel,
  rideClassLabel,
  type RideChoice,
  type RideEstimate,
  type RidePriority,
} from '@/services/rideCompare';
import { colors, fonts, radius } from '@/theme/routly';

import { bookWith } from './handoff';
import { useRideStore } from './rideStore';

/** "Any vehicle" first: compares bike, auto and cab together. */
const CLASSES: RideChoice[] = ['any', ...RIDE_CLASSES];

/** "Rapido Bike taxi": every row says which vehicle it is. */
const rowTitle = (e: RideEstimate) => `${e.name} ${rideClassLabel[e.rideClass]}`;
const PRIORITIES: { value: RidePriority; label: string }[] = [
  { value: 'cheapest', label: 'Cheapest' },
  { value: 'fastest', label: 'Fastest pickup' },
];

export const DEMO_NOTE = 'Fares are estimates; final price shown in the booking app.';

/**
 * AI ride booking assistant: estimated fares from Uber / Ola / Rapido for one trip, a
 * recommendation with its reason, and "Open <app>" to hand the trip over. Mounted once
 * in the map shell (in the app, never on the lock screen).
 */
export function RideCompareSheet() {
  const request = useRideStore((s) => s.request);
  const close = useRideStore((s) => s.close);
  // Close mode (/assist) shows its own answer from the same store: never cover it.
  const inCloseMode = usePathname() === '/assist';
  return (
    <Modal
      visible={request !== null && !inCloseMode}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={close}
    >
      <Pressable
        style={styles.backdrop}
        onPress={close}
        accessibilityRole="button"
        accessibilityLabel="Close"
      />
      {request && !inCloseMode && <Panel onClose={close} />}
    </Modal>
  );
}

function Panel({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const request = useRideStore((s) => s.request)!;
  const status = useRideStore((s) => s.status);
  const { setClass, setPriority } = useRideStore.getState();
  const label =
    request.rideClass === 'any' ? 'ride' : rideClassLabel[request.rideClass].toLowerCase();
  const to = status.kind === 'ready' ? status.destination.name : request.to;

  return (
    <View style={[styles.panel, { paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.grabber} />
      <View style={styles.header}>
        <RText variant="sectionTitle" size={20} style={styles.flex} accessibilityRole="header">
          {`Book ${/^[aeiou]/.test(label) ? 'an' : 'a'} ${label} to ${to}`}
        </RText>
        <PressableBox
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={10}
        >
          <Icon name="close" size={22} color={colors.textSecondary} />
        </PressableBox>
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.demo} accessibilityRole="text">
          <RText variant="caption" color={colors.textPrimary}>
            <RText variant="caption" family={fonts.extrabold} color={colors.textPrimary}>
              Demo ·{' '}
            </RText>
            {DEMO_NOTE}
          </RText>
        </View>

        <View style={styles.chips}>
          {CLASSES.map((c) => (
            <Chip
              key={c}
              label={rideChoiceLabel[c]}
              height={36}
              selected={request.rideClass === c}
              onPress={() => void setClass(c)}
            />
          ))}
        </View>
        <View style={styles.chips}>
          {PRIORITIES.map((p) => (
            <Chip
              key={p.value}
              label={p.label}
              height={36}
              selected={request.priority === p.value}
              onPress={() => setPriority(p.value)}
            />
          ))}
        </View>

        {status.kind === 'loading' && (
          <View style={styles.center} accessibilityLabel="Comparing rides">
            <ActivityIndicator color={colors.primary} />
            <RText variant="caption">Comparing Uber, Ola and Rapido…</RText>
          </View>
        )}
        {status.kind === 'notFound' && (
          <RText variant="body">{`Couldn’t find “${request.to}”. Try a nearby landmark.`}</RText>
        )}
        {status.kind === 'ready' && (
          <>
            <RText variant="caption">
              {`From your location · ${status.trip.approximate ? '~' : ''}${status.trip.distanceKm} km · about ${status.trip.durationMin} min ride`}
            </RText>
            {status.comparison.recommended && (
              <Recommended
                estimate={status.comparison.recommended}
                reason={status.comparison.reason}
              />
            )}
            {status.comparison.estimates.slice(1).map((e) => (
              <Other key={e.provider} estimate={e} />
            ))}
            {status.comparison.estimates.length === 0 && (
              <RText variant="body">No provider offers this ride type here.</RText>
            )}
            <RText variant="small">
              Estimates from Routly’s Pune fare model, not live prices. You confirm and pay in the
              booking app; Routly never books or charges.
            </RText>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Recommended({ estimate, reason }: { estimate: RideEstimate; reason: string }) {
  return (
    <View style={styles.recommended}>
      <RText variant="badge" color={colors.primary}>
        RECOMMENDED
      </RText>
      <View style={styles.rowBetween}>
        <RText variant="cardTitle" size={18} style={styles.flex}>
          {rowTitle(estimate)}
        </RText>
        <RText variant="body" family={fonts.extrabold}>
          {estimateText(estimate)}
        </RText>
      </View>
      <RText variant="caption">{reason}</RText>
      <PrimaryButton
        label={`Open ${estimate.name}`}
        height={48}
        onPress={() => void bookWith(estimate.provider)}
      />
    </View>
  );
}

function Other({ estimate }: { estimate: RideEstimate }) {
  return (
    <View style={styles.other}>
      <View style={styles.flex}>
        <RText variant="body">{rowTitle(estimate)}</RText>
        <RText variant="caption">{`${estimateText(estimate)} · pickup ~${estimate.pickupMin} min (typical)`}</RText>
      </View>
      <PressableBox
        onPress={() => void bookWith(estimate.provider)}
        accessibilityRole="button"
        accessibilityLabel={`Open ${estimate.name}`}
        style={styles.openBtn}
        pressedStyle={styles.pressed}
      >
        <RText variant="body" color={colors.primary} family={fonts.extrabold}>
          Open
        </RText>
      </PressableBox>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '88%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.handle,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
  },
  body: { paddingHorizontal: 20, gap: 12, paddingBottom: 8 },
  demo: {
    backgroundColor: '#FFF4C2',
    borderRadius: radius.card,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  center: { alignItems: 'center', gap: 8, paddingVertical: 16 },
  recommended: {
    gap: 8,
    padding: 14,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderColor: colors.primary,
    backgroundColor: colors.primaryTint,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  other: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  openBtn: {
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.8 },
});

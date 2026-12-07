import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { PressableBox } from '@/components/routly/PressableBox';
import { routeCost, shortLegLabel } from '@/components/routly/routeFormat';
import type { Place, Priority, RankedRoute } from '@/services';
import {
  rideChoiceLabel,
  rideClassLabel,
  type RideChoice,
  type RideClass,
  type RideEstimate,
  type RidePriority,
  type RideProvider,
} from '@/services/rideCompare';
import type { RideDistance } from '@/services/google/googleRideDistance';

import {
  cm,
  GhostButton,
  Glyph,
  GradientButton,
  GradientFill,
  InfoChip,
  RBadge,
  T,
} from './closeModeUi';

import {
  fareText,
  handoffNote,
  placeLabel,
  routePriority,
  rideReason,
  rideTitle,
  routeTitle,
} from './closeModeText';

export const FARES_NOTE = 'Fares are estimates';

/** Header row of the answer screens: badge + the rider's words in quotes. */
export function QuoteHeader({ text }: { text: string }) {
  return (
    <View style={styles.header}>
      <RBadge size={26} />
      <T size={14} color={cm.textSoft} style={styles.flex} numberOfLines={2}>
        “{text}”
      </T>
    </View>
  );
}

/** FROM (your location) → TO, with info chips under it. */
export function TripBox({
  to,
  chips,
  toAction,
}: {
  to: string;
  chips: { label: string; accent?: boolean }[];
  /** Small link on the TO line (About). */
  toAction?: ReactNode;
}) {
  return (
    <View style={styles.tripBox}>
      <View style={styles.tripRow}>
        <View style={styles.rail} accessibilityElementsHidden>
          <View style={styles.fromDot} />
          <View style={styles.railLine} />
          <View style={styles.toDot} />
        </View>
        <View style={styles.tripStops}>
          <View>
            <T size={11} color={cm.textFaint} style={styles.label}>
              FROM
            </T>
            <T size={14} weight="medium">
              Your location
            </T>
          </View>
          <View style={styles.toRow}>
            <View style={styles.flex}>
              <T size={11} color={cm.textFaint} style={styles.label}>
                TO
              </T>
              <T size={14} weight="medium" numberOfLines={1}>
                {to}
              </T>
            </View>
            {toAction}
          </View>
        </View>
      </View>
      <View style={styles.chips}>
        {chips.map((c) => (
          <InfoChip key={c.label} label={c.label} accent={c.accent} />
        ))}
      </View>
    </View>
  );
}

/** The gradient-bordered Best Pick card; the whole card is the button. */
function BestPickCard({
  subtitle,
  title,
  value,
  reason,
  button,
  extra,
  onPress,
  accessibilityLabel,
}: {
  subtitle: string;
  title: string;
  value: string;
  reason: string;
  button: string;
  extra?: ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Animated.View entering={FadeIn.duration(220)} key={title}>
      <PressableBox
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={styles.pickBorder}
        pressedStyle={styles.pressed}
      >
        <GradientFill radius={22} stops={[cm.teal, cm.blue]} />
        <View style={styles.pickInner}>
          <View style={styles.pickTop}>
            <View style={styles.bestBadge}>
              <T size={11} weight="bold" color={cm.onGradient} style={styles.badgeText}>
                BEST PICK
              </T>
            </View>
            <T size={12} color="#8FA0B2">
              {subtitle}
            </T>
          </View>
          <View style={styles.pickTitleRow}>
            <T size={20} weight="bold" style={styles.flex} numberOfLines={1}>
              {title}
            </T>
            <T size={20} weight="bold" color={cm.tealSoft}>
              {value}
            </T>
          </View>
          {extra}
          <T size={13} color="#B5C1CD" style={styles.reason}>
            {reason}
          </T>
          <GradientButton
            label={button}
            icon={<Glyph name="arrow" size={18} color={cm.onGradient} />}
          />
        </View>
      </PressableBox>
    </Animated.View>
  );
}

/** One alternative under the Best Pick: tap to make it the Best Pick. */
function AltRow({
  title,
  detail,
  value,
  index,
  onPress,
  accessibilityLabel,
}: {
  title: string;
  detail: string;
  value: string;
  index: number;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Animated.View entering={FadeInDown.delay(index * 60).duration(220)}>
      <PressableBox
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={styles.alt}
        pressedStyle={styles.pressed}
      >
        <T size={14} weight="medium" color="#E3E9EF" numberOfLines={1} style={styles.altTitle}>
          {title}
        </T>
        <T size={12} color={cm.textFaint} numberOfLines={1} style={styles.flex}>
          {detail}
        </T>
        <T size={14} weight="semibold" color="#E3E9EF">
          {value}
        </T>
      </PressableBox>
    </Animated.View>
  );
}

/** "Fares are estimates" · "Open in Routly". */
export function AnswerFooter({ onOpenRoutly }: { onOpenRoutly: () => void }) {
  return (
    <View style={styles.footer}>
      <T size={12} color={cm.textHint}>
        {FARES_NOTE}
      </T>
      <PressableBox onPress={onOpenRoutly} accessibilityRole="link" hitSlop={12}>
        <T size={12} weight="semibold" color={cm.teal}>
          Open in Routly
        </T>
      </PressableBox>
    </View>
  );
}

/** Spinner + line, inside a panel. */
export function Working({ text }: { text: string }) {
  return (
    <View style={styles.working}>
      <ActivityIndicator size="small" color={cm.teal} />
      <T size={14} color={cm.textMuted}>
        {text}
      </T>
    </View>
  );
}

// --- Rides (booking queries).

/** Screen 2 for a booking: trip, Best Pick (tap = book), two alternatives. */
export function RideAnswer({
  transcript,
  to,
  destination,
  trip,
  rideClass,
  priority,
  estimates,
  picked,
  onPick,
  onBook,
  onOpenRoutly,
}: {
  transcript: string;
  /** As parsed ("Talegaon"), for the title. */
  to: string;
  destination: Place;
  trip: RideDistance;
  rideClass: RideChoice;
  priority: RidePriority;
  /** Ranked by `priority` (compareRides). */
  estimates: RideEstimate[];
  picked: RideProvider;
  onPick: (p: RideProvider) => void;
  onBook: (p: RideProvider) => void;
  onOpenRoutly: () => void;
}) {
  const best = estimates.find((e) => e.provider === picked) ?? estimates[0]!;
  const isTop = best === estimates[0];
  const n = estimates.length;
  const cls = (e: RideEstimate) => rideClassLabel[e.rideClass];
  const subtitle =
    n === 1
      ? 'Only option for this ride'
      : isTop
        ? `${priority === 'cheapest' ? 'Cheapest' : 'Fastest pickup'} of ${n}`
        : `Your pick · ${n} compared`;
  return (
    <>
      <QuoteHeader text={transcript} />
      <T size={19} weight="semibold" style={styles.title}>
        {rideTitle(priority, rideClass, to)}
      </T>
      <TripBox
        to={placeLabel(destination)}
        chips={[
          { label: rideChoiceLabel[rideClass], accent: true },
          { label: `${trip.distanceKm.toFixed(1)} km` },
          { label: `~${Math.round(trip.durationMin)} min` },
          { label: `Priority: ${priority === 'cheapest' ? 'Cheapest' : 'Fastest pickup'}` },
        ]}
      />
      <BestPickCard
        subtitle={subtitle}
        title={`${best.name} ${cls(best)}`}
        value={fareText(best)}
        reason={rideReason(best, isTop, priority)}
        button={`Book with ${best.name}`}
        onPress={() => onBook(best.provider)}
        accessibilityLabel={`Best pick: ${best.name} ${cls(best)}, estimated ${fareText(best)}. Book with ${best.name}`}
      />
      <View style={styles.alts}>
        {estimates
          .filter((e) => e !== best)
          .map((e, i) => (
            <AltRow
              key={e.provider}
              index={i}
              title={`${e.name} ${cls(e)}`}
              detail={`pickup ~${e.pickupMin} min`}
              value={fareText(e)}
              onPress={() => onPick(e.provider)}
              accessibilityLabel={`${e.name} ${cls(e)}, pickup about ${e.pickupMin} minutes, estimated ${fareText(e)}. Make best pick`}
            />
          ))}
      </View>
      <AnswerFooter onOpenRoutly={onOpenRoutly} />
    </>
  );
}

// --- Routes (everything else).

export type DurationRange = { lowMin: number; highMin: number } | undefined;

export const routeTime = (route: RankedRoute, range: DurationRange) =>
  range && range.highMin > range.lowMin
    ? `${range.lowMin}–${range.highMin} min`
    : `${range?.lowMin ?? route.durationMin} min`;

const legsLine = (route: RankedRoute) => route.legs.map(shortLegLabel).join(' › ');

/** Screen 2 for a route request: the top 3 routes, Best Pick = "Start in Routly". */
export function RouteAnswer({
  transcript,
  to,
  routes,
  ranges,
  priority,
  picked,
  onPick,
  onStart,
  onOpenRoutly,
  toAction,
}: {
  transcript: string;
  to: string;
  /** Top 3, ranked. */
  routes: RankedRoute[];
  ranges: Map<string, DurationRange>;
  priority: Priority;
  picked: string | null;
  onPick: (id: string) => void;
  onStart: (route: RankedRoute) => void;
  onOpenRoutly: () => void;
  toAction?: ReactNode;
}) {
  const best = routes.find((r) => r.id === picked) ?? routes[0]!;
  const isTop = best === routes[0];
  const n = routes.length;
  const p = routePriority[priority];
  const time = routeTime(best, ranges.get(best.id));
  return (
    <>
      <QuoteHeader text={transcript} />
      <T size={19} weight="semibold" style={styles.title}>
        {routeTitle(priority, to)}
      </T>
      <TripBox
        to={to}
        toAction={toAction}
        chips={[
          { label: best.name, accent: true },
          { label: `~${time}` },
          { label: routeCost(best) },
          { label: `Priority: ${p.label}` },
        ]}
      />
      <BestPickCard
        subtitle={
          n === 1 ? 'Only route found' : isTop ? `${p.label} of ${n}` : `Your pick · ${n} compared`
        }
        title={best.name}
        value={time}
        reason={`${legsLine(best)} · ${routeCost(best)}`}
        button="Start in Routly"
        onPress={() => onStart(best)}
        accessibilityLabel={`Best pick: ${best.name}, ${time}, ${routeCost(best)}. Start in Routly`}
      />
      <View style={styles.alts}>
        {routes
          .filter((r) => r !== best)
          .map((r, i) => (
            <AltRow
              key={r.id}
              index={i}
              title={r.name}
              detail={routeCost(r)}
              value={routeTime(r, ranges.get(r.id))}
              onPress={() => onPick(r.id)}
              accessibilityLabel={`${r.name}, ${routeTime(r, ranges.get(r.id))}, ${routeCost(r)}. Make best pick`}
            />
          ))}
      </View>
      <AnswerFooter onOpenRoutly={onOpenRoutly} />
    </>
  );
}

// --- Screen 3: unlock → hand-off.

/** Floating card over the lock screen while the system unlock prompt is up. */
export function UnlockCard() {
  return (
    <Animated.View entering={FadeInDown.duration(240)} style={styles.unlock}>
      <View style={styles.unlockIcon}>
        <Glyph name="lock" size={20} color={cm.textSoft} />
      </View>
      <View style={styles.unlockText}>
        <T size={15} weight="semibold">
          Unlock to book
        </T>
        <T size={13} color={cm.textMuted}>
          Routly never books from the lock screen.
        </T>
      </View>
    </Animated.View>
  );
}

function CheckItem({ done, title, detail }: { done: boolean; title: string; detail: string }) {
  return (
    <View style={styles.check}>
      {done ? (
        <View style={styles.checkDone}>
          <Glyph name="check" size={14} color={cm.onGradient} strokeWidth={3} />
        </View>
      ) : (
        <View style={styles.checkTodo} />
      )}
      <View style={styles.checkText}>
        <T size={15} weight="medium">
          {title}
        </T>
        <T size={12} color={cm.textFaint}>
          {detail}
        </T>
      </View>
    </View>
  );
}

/** "Opening <Provider>…": what the hand-off does and what's left to the rider. */
export function HandoffView({
  label,
  providerName,
  rideClass,
  destination,
  copyDestination,
  error,
  onBack,
  onOpen,
}: {
  label: string;
  providerName: string;
  rideClass: RideClass;
  destination: string;
  /** Ola / Rapido: the link can't carry the drop, so it's copied. Uber: prefilled. */
  copyDestination: boolean;
  error: string | null;
  onBack: () => void;
  onOpen: () => void;
}) {
  return (
    <>
      <View style={styles.header}>
        <RBadge size={26} />
        <T size={13} color={cm.textMuted}>
          {label}
        </T>
      </View>
      <T size={22} weight="semibold" style={styles.title}>
        Opening {providerName}…
      </T>
      <View style={styles.checks}>
        <CheckItem
          done
          title="Pickup: your location"
          detail={
            copyDestination ? `${providerName} uses your current location` : 'Sent to the app'
          }
        />
        {copyDestination ? (
          <CheckItem
            done
            title="Destination copied"
            detail={`${destination} — paste in “Where to?”`}
          />
        ) : (
          <CheckItem done title="Destination filled in" detail={destination} />
        )}
        <CheckItem
          done={false}
          title={`Pick ${rideClassLabel[rideClass]}, confirm and pay`}
          detail={`Done by you in ${providerName}`}
        />
        <CheckItem done title="Trip logged in Routly" detail="Logged when the app opens" />
      </View>
      <View style={styles.note}>
        <T size={13} color={cm.textSoft}>
          {handoffNote(providerName)}
        </T>
      </View>
      {error && (
        <T size={13} color={cm.danger}>
          {error}
        </T>
      )}
      <View style={styles.buttons}>
        <GhostButton label="Back" onPress={onBack} style={styles.back} />
        <GradientButton
          label={`Open ${providerName}`}
          onPress={onOpen}
          height={48}
          style={styles.open}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { lineHeight: 25 },
  label: { letterSpacing: 0.4 },
  tripBox: {
    borderRadius: 20,
    backgroundColor: cm.surface,
    borderWidth: 1,
    borderColor: cm.border,
    padding: 14,
    gap: 12,
  },
  tripRow: { flexDirection: 'row', gap: 12 },
  rail: { alignItems: 'center', paddingTop: 4 },
  fromDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: cm.teal },
  railLine: { width: 2, height: 24, backgroundColor: cm.border },
  toDot: { width: 10, height: 10, borderRadius: 2, backgroundColor: cm.violet },
  tripStops: { flex: 1, gap: 12 },
  toRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pickBorder: { borderRadius: 22, padding: 2, overflow: 'hidden' },
  pickInner: { borderRadius: 20, backgroundColor: cm.pickBg, padding: 14, gap: 10 },
  pickTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bestBadge: {
    backgroundColor: cm.teal,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: { letterSpacing: 0.5 },
  pickTitleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  reason: { lineHeight: 18 },
  alts: { gap: 8 },
  alt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: cm.border,
    backgroundColor: cm.surfaceAlt,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  altTitle: { flexShrink: 1 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  working: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  unlock: {
    borderRadius: 24,
    backgroundColor: 'rgba(24,32,45,0.96)',
    borderWidth: 1,
    borderColor: cm.border,
    padding: 18,
    flexDirection: 'row',
    gap: 14,
    alignItems: 'center',
  },
  unlockIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: cm.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unlockText: { flex: 1, gap: 3 },
  checks: { gap: 12 },
  check: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  checkDone: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: cm.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkTodo: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: cm.blue },
  checkText: { flex: 1, gap: 2 },
  note: {
    borderRadius: 16,
    backgroundColor: cm.surfaceAlt,
    borderWidth: 1,
    borderColor: cm.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  buttons: { flexDirection: 'row', gap: 10 },
  back: { flex: 1 },
  open: { flex: 2 },
});

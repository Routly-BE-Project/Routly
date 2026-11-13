import { Fragment } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon, modeIcon } from '@/components/routly/Icon';
import { PressableBox } from '@/components/routly/PressableBox';
import { PrimaryButton } from '@/components/routly/PrimaryButton';
import { RText } from '@/components/routly/RText';
import { Switch } from '@/components/routly/Switch';
import { clockIst, formatClock12, legCost, legMinutes } from '@/components/routly/routeFormat';
import type { Leg, Route, RouteStop, WalkingRoute } from '@/services';
import type { BookingTrip } from '@/services/bookings';
import { colors, fonts, modeColors, radius } from '@/theme/routly';

import { simulationAvailable, useSimulateToggle } from '../../navigation/navigationStore';
import { book, type BookingKind } from '../../trip/booking';

import { BusEtaInfo, BusLegMinutes } from './BusEtaInfo';
import { AboutPlaceLink } from '../../placeInfo/AboutPlaceLink';

interface RouteStepsProps {
  route: Route;
  /** "Your location" or the From place. */
  originLabel: string;
  destinationName: string;
  /** Safe-walk details, shown on the walk-only route. */
  walk: WalkingRoute | null;
  /** Before redirecting: 'ticket' (bus / metro) or 'book' (auto / cab). */
  onBook: (action: 'ticket' | 'book') => void;
  onStart: () => void;
  /** "About this place" for the destination (absent when it can't be looked up). */
  onAboutDestination?: () => void;
}

/** What a leg can be booked / ticketed with (own car and bike: nothing). */
function bookingFor(leg: Leg, route: Route): { kind: BookingKind; label: string } | null {
  switch (leg.mode) {
    case 'metro':
      return { kind: 'metro', label: 'Get ticket' };
    case 'bus':
      return { kind: 'bus', label: 'Get ticket' };
    case 'auto':
      return { kind: 'auto', label: 'Book' };
    case 'cab':
      return route.vehicle === 'car' ? null : { kind: 'cab', label: 'Book' };
    default:
      return null;
  }
}

function legTitle(leg: Leg): string {
  // "~": the path is an estimate (real directions loading or unavailable).
  const title = baseTitle(leg);
  return leg.approximate ? `~ ${title}` : title;
}

function baseTitle(leg: Leg): string {
  const isTransit = leg.mode === 'metro' || leg.mode === 'bus' || leg.mode === 'train';
  if (isTransit && leg.stops)
    return `${leg.label} · ${leg.stops} stop${leg.stops === 1 ? '' : 's'}`;
  if (leg.mode === 'walk') return leg.distanceKm ? `Walk · ${leg.distanceKm} km` : 'Walk';
  return leg.label;
}

/** Expanded route: one row per leg (from → to, time, fare, actions), then Start. */
export function RouteSteps({
  route,
  originLabel,
  destinationName,
  walk,
  onBook,
  onStart,
  onAboutDestination,
}: RouteStepsProps) {
  const isWalkOnly = route.legs.every((l) => l.mode === 'walk');
  const simulate = useSimulateToggle((s) => s.on);
  const setSimulate = useSimulateToggle((s) => s.set);
  return (
    <View style={styles.wrap}>
      {route.legs.map((leg, i) => {
        const from = leg.from ?? route.legs[i - 1]?.to ?? (i === 0 ? originLabel : 'Previous stop');
        const to =
          leg.to ??
          route.legs[i + 1]?.from ??
          (i === route.legs.length - 1 ? destinationName : 'Next stop');
        const action = bookingFor(leg, route);
        const start = leg.polyline?.[0];
        const end = leg.polyline?.[leg.polyline.length - 1];
        const trip: BookingTrip = { pickup: start, drop: end ? { ...end, name: to } : undefined };
        const c = modeColors[leg.mode];
        const stopHere = route.stops?.find((st) => st.afterLegIndex === i);
        const stopNumber = stopHere ? (route.stops?.indexOf(stopHere) ?? 0) + 1 : 0;
        return (
          <Fragment key={`${leg.label}-${i}`}>
            <View style={styles.step}>
              <View style={[styles.icon, { backgroundColor: c.pillBg }]}>
                <Icon name={modeIcon[leg.mode]} size={16} color={c.pillText} strokeWidth={2.2} />
              </View>
              <View style={styles.middle}>
                <RText variant="body" size={13} family={fonts.extrabold} numberOfLines={2}>
                  {legTitle(leg)}
                </RText>
                <RText variant="caption" numberOfLines={2}>
                  {from} → {to}
                </RText>
                {leg.mode === 'bus' && <BusEtaInfo leg={leg} />}
                {leg.realtime === false && (
                  <View
                    style={styles.scheduled}
                    accessibilityLabel={`Scheduled time, not live${leg.departure ? `. Departs ${formatClock12(leg.departure)}` : ''}`}
                  >
                    <RText variant="small" color={colors.textSecondary}>
                      Scheduled{leg.departure ? ` · dep ${formatClock12(leg.departure)}` : ''}
                    </RText>
                  </View>
                )}
                {action && (
                  <PressableBox
                    onPress={() => {
                      onBook(action.label === 'Book' ? 'book' : 'ticket');
                      void book(action.kind, trip);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${action.label}: ${leg.label}`}
                    hitSlop={4}
                    style={styles.action}
                    pressedStyle={styles.actionPressed}
                  >
                    <RText variant="body" size={12} family={fonts.extrabold} color={colors.primary}>
                      {action.label}
                    </RText>
                  </PressableBox>
                )}
              </View>
              <View style={styles.right}>
                {leg.mode === 'bus' ? (
                  <BusLegMinutes leg={leg} fallback={legMinutes(leg)} />
                ) : (
                  <RText variant="body" size={13} family={fonts.extrabold}>
                    {legMinutes(leg)}
                  </RText>
                )}
                {leg.costInr !== undefined && leg.costInr > 0 && (
                  <RText variant="caption">{legCost(leg)}</RText>
                )}
              </View>
            </View>
            {stopHere && <StopRow stop={stopHere} n={stopNumber} />}
          </Fragment>
        );
      })}

      {isWalkOnly && walk && (
        <View style={styles.notes}>
          {!!walk.via && <RText variant="caption">via {walk.via}</RText>}
          {walk.safety.notes.map((note) => (
            <RText key={note} variant="caption" color={colors.primary}>
              {note}
            </RText>
          ))}
          {walk.warnings.map((w) => (
            <RText key={w} variant="caption" color={colors.traffic.textModerate}>
              ⚠ {w}
            </RText>
          ))}
        </View>
      )}

      {route.legs.some((l) => l.approximate) && (
        <RText variant="small">~ Estimated path: exact directions aren’t available yet.</RText>
      )}
      {route.legs.some((l) => l.fareEstimated) && (
        <RText variant="small">
          ~₹ Estimated fare: not yet checked against the published fare chart.
        </RText>
      )}
      {route.legs.some((l) => l.realtime === false) && (
        <RText variant="small">Scheduled: from the timetable, not live train positions.</RText>
      )}

      {simulationAvailable && (
        <View style={styles.simulate}>
          <View style={styles.middle}>
            <RText variant="body" size={13} family={fonts.extrabold}>
              Simulate trip
            </RText>
            <RText variant="small">Demo: replays the route as fake GPS. Nothing is logged.</RText>
          </View>
          <Switch
            value={simulate}
            onValueChange={setSimulate}
            accessibilityLabel="Simulate trip (demo, nothing logged)"
          />
        </View>
      )}

      {onAboutDestination && <AboutPlaceLink name={destinationName} onPress={onAboutDestination} />}

      <PrimaryButton
        label={simulate ? 'Start simulation' : 'Start'}
        trailingIcon="arrow-right"
        height={48}
        onPress={onStart}
      />
    </View>
  );
}

/** A stop between legs: its number, name, expected arrival and any wait for the next ride. */
function StopRow({ stop, n }: { stop: RouteStop; n: number }) {
  const at = clockIst(stop.arriveAt);
  return (
    <View
      style={styles.stopRow}
      accessible
      accessibilityLabel={`Stop ${n}: ${stop.name}${at ? `, arrive ${at}` : ''}${
        stop.waitMin ? `, then wait ${stop.waitMin} minutes` : ''
      }`}
    >
      <View style={styles.stopBadge}>
        <RText variant="small" family={fonts.extrabold} color={colors.textOnPrimary}>
          {n}
        </RText>
      </View>
      <View style={styles.middle}>
        <RText variant="body" size={13} family={fonts.extrabold} numberOfLines={1}>
          Stop {n} · {stop.name}
        </RText>
        <RText variant="caption">
          {at ? `Arrive ${at}` : 'Arrive'}
          {stop.waitMin ? ` · wait ${stop.waitMin} min` : ''}
        </RText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stopRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: colors.primaryTint,
  },
  stopBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 4,
  },
  wrap: { gap: 12, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 },
  step: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  icon: {
    width: 32,
    height: 32,
    borderRadius: radius.iconBtn,
    alignItems: 'center',
    justifyContent: 'center',
  },
  middle: { flex: 1, gap: 2 },
  right: { alignItems: 'flex-end', minWidth: 48, gap: 2 },
  action: {
    alignSelf: 'flex-start',
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 12,
    marginTop: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  actionPressed: { backgroundColor: colors.primaryTint },
  notes: { gap: 4 },
  simulate: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  scheduled: {
    alignSelf: 'flex-start',
    marginTop: 2,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.pill,
    backgroundColor: colors.divider,
  },
});

import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { RText } from '@/components/routly/RText';
import { STATION_KINDS, stationKindLabel, type StationKind } from '@/services';
import { colors, fonts, radius, shadows } from '@/theme/routly';

import { useFuelStore } from './fuelStore';

/** Marker / chip colour per station kind. */
export const stationColors: Record<StationKind, string> = {
  petrol: '#E8590C',
  diesel: '#495057',
  cng: '#2B8A3E',
  ev: '#1C7ED6',
};

/** Short marker label per kind. */
export const stationShort: Record<StationKind, string> = {
  petrol: 'P',
  diesel: 'D',
  cng: 'CNG',
  ev: 'EV',
};

/**
 * Over the Home map: a "Fuel" toggle, and once on, multi-select chips for
 * Petrol / Diesel / CNG / EV charging (stations appear on the map).
 */
export function FuelChips({ top, right }: { top: number; right: number }) {
  const enabled = useFuelStore((s) => s.enabled);
  const selected = useFuelStore((s) => s.selected);
  const status = useFuelStore((s) => s.status);
  const count = useFuelStore((s) => s.stations.length);
  const { setEnabled, toggleKind } = useFuelStore.getState();

  return (
    <View style={[styles.wrap, { top, right }]} pointerEvents="box-none">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          onPress={() => void setEnabled(!enabled)}
          accessibilityRole="switch"
          accessibilityState={{ checked: enabled }}
          accessibilityLabel="Fuel and charging stations"
          style={[styles.chip, enabled ? styles.fuelOn : styles.off]}
        >
          <RText
            variant="body"
            size={12}
            family={fonts.extrabold}
            color={enabled ? colors.textOnPrimary : colors.textPrimary}
          >
            {enabled ? 'Fuel ✕' : 'Fuel'}
          </RText>
          {enabled && status === 'loading' && (
            <ActivityIndicator size="small" color={colors.textOnPrimary} />
          )}
        </Pressable>
        {enabled &&
          STATION_KINDS.map((kind) => {
            const on = selected.includes(kind);
            return (
              <Pressable
                key={kind}
                onPress={() => toggleKind(kind)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={stationKindLabel[kind]}
                style={[
                  styles.chip,
                  on
                    ? { backgroundColor: stationColors[kind], borderColor: stationColors[kind] }
                    : styles.off,
                ]}
              >
                <RText
                  variant="body"
                  size={12}
                  family={fonts.bold}
                  color={on ? colors.textOnPrimary : colors.textPrimary}
                >
                  {kind === 'ev' ? 'EV' : stationKindLabel[kind]}
                </RText>
              </Pressable>
            );
          })}
      </ScrollView>
      {enabled && (
        <RText variant="small" style={styles.note} accessibilityLiveRegion="polite">
          {selected.length === 0
            ? 'Pick a fuel type'
            : status === 'error' && count === 0
              ? 'Couldn’t load stations. Move the map to retry.'
              : status === 'loading' && count === 0
                ? 'Finding stations…'
                : `${count} station${count === 1 ? '' : 's'} on the map`}
        </RText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0 },
  row: { paddingHorizontal: 12, gap: 8, alignItems: 'center' },
  chip: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    ...shadows.mapControl,
  },
  off: { backgroundColor: colors.surface, borderColor: colors.borderStrong },
  fuelOn: { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
  note: {
    marginLeft: 12,
    marginTop: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    overflow: 'hidden',
  },
});

import { getNetworkStateAsync } from 'expo-network';
import { useEffect, useState } from 'react';
import {
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/routly/Icon';
import { PressableBox } from '@/components/routly/PressableBox';
import { PrimaryButton } from '@/components/routly/PrimaryButton';
import { RText } from '@/components/routly/RText';
import { placeInfoService, type PlaceInfo, type PlacePhotoRef } from '@/services';
import { colors, fonts, radius } from '@/theme/routly';

import { goToRoutes } from '../routes/openRoutes';
import { useTripStore } from '../trip/tripStore';

import { usePlaceInfoStore, type PlaceInfoTarget } from './placeInfoStore';
import {
  googleSearchUrl,
  mapsFallbackUrl,
  placeInfoRows,
  stationLines,
  type InfoRow,
} from './placeInfoView';

type LoadState =
  { key: string; status: 'ready'; info: PlaceInfo } | { key: string; status: 'error' | 'offline' };

/** Details for the open place: fetched only now (the sheet is open), then session-cached. */
function usePlaceInfo(placeId: string) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<LoadState | null>(null);
  const key = `${placeId}#${attempt}`;

  useEffect(() => {
    const controller = new AbortController();
    placeInfoService
      .info(placeId, { signal: controller.signal })
      .then((info) => setLoaded({ key, status: 'ready', info }))
      .catch(async () => {
        if (controller.signal.aborted) return;
        const net = await getNetworkStateAsync().catch(() => null);
        const offline = net?.isConnected === false || net?.isInternetReachable === false;
        if (!controller.signal.aborted) setLoaded({ key, status: offline ? 'offline' : 'error' });
      });
    return () => controller.abort();
  }, [placeId, key]);

  const state = loaded?.key === key ? loaded : null;
  return { state, retry: () => setAttempt((a) => a + 1) };
}

const open = (url: string) => void Linking.openURL(url).catch(() => {});

/** Google's Maps link, else a geo: pin (Android) / Maps search URL. */
async function openInMaps(target: PlaceInfoTarget, info: PlaceInfo | undefined) {
  const fallback = mapsFallbackUrl(
    {
      name: info?.name ?? target.name,
      address: info?.address ?? target.address,
      location: target.location,
    },
    Platform.OS,
  );
  try {
    await Linking.openURL(info?.googleMapsUri ?? fallback);
  } catch {
    open(fallback);
  }
}

/**
 * "About this place": Google Place Details in a bottom sheet over the app. Mounted once in
 * the map shell (never in close mode); opens for usePlaceInfoStore's target.
 */
export function PlaceInfoSheet() {
  const target = usePlaceInfoStore((s) => s.target);
  const close = usePlaceInfoStore((s) => s.close);
  /** The place whose sheet finished sliding in: its photos may load now. (Android's Modal
   * has no onDismiss, so this is per place rather than a boolean.) */
  const [shownFor, setShownFor] = useState<string | null>(null);

  return (
    <Modal
      visible={target !== null}
      transparent
      animationType="slide"
      statusBarTranslucent
      onShow={() => setShownFor(target?.placeId ?? null)}
      onRequestClose={close}
    >
      <Pressable
        style={styles.backdrop}
        onPress={close}
        accessibilityRole="button"
        accessibilityLabel="Close"
      />
      {target && (
        <PlaceInfoPanel
          key={target.placeId}
          target={target}
          shown={shownFor === target.placeId}
          onClose={close}
        />
      )}
    </Modal>
  );
}

function PlaceInfoPanel({
  target,
  shown,
  onClose,
}: {
  target: PlaceInfoTarget;
  shown: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { state, retry } = usePlaceInfo(target.placeId);
  const info = state?.status === 'ready' ? state.info : undefined;
  const name = info?.name ?? target.name ?? 'This place';
  const address = info?.address ?? target.address;

  return (
    <View style={[styles.panel, { maxHeight: height * 0.85, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.grabber} />
      <View style={styles.header}>
        <RText variant="sectionTitle" size={20} style={styles.flex} accessibilityRole="header">
          {name}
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
        {target.station && <StationSection target={target} />}
        {state === null && <Skeleton />}
        {state && state.status !== 'ready' && (
          <View style={styles.problem}>
            <RText variant="body">
              {state.status === 'offline'
                ? 'You’re offline. Connect to the internet to see this place’s details.'
                : 'Couldn’t load details for this place.'}
            </RText>
            <PressableBox onPress={retry} accessibilityRole="button" hitSlop={8}>
              <RText variant="body" family={fonts.extrabold} color={colors.primary}>
                Retry
              </RText>
            </PressableBox>
          </View>
        )}
        {info && (
          <>
            {placeInfoRows(info).map((row) => (
              <Row key={row.kind} row={row} />
            ))}
            {info.photos.length > 0 && (
              <View style={styles.photos}>
                {info.photos.map((p) => (
                  <Photo key={p.name} photo={p} load={shown} />
                ))}
              </View>
            )}
          </>
        )}

        <View style={styles.actions}>
          {target.station && target.location ? (
            <>
              <PrimaryButton
                label="Navigate here"
                height={48}
                onPress={() => navigateTo(target, name, onClose)}
              />
              <PressableBox
                onPress={() => void openInMaps(target, info)}
                accessibilityRole="button"
                style={styles.secondary}
                pressedStyle={styles.pressed}
              >
                <RText variant="button" color={colors.primary}>
                  Open in Google Maps
                </RText>
              </PressableBox>
            </>
          ) : (
            <PrimaryButton
              label="Open in Google Maps"
              height={48}
              onPress={() => void openInMaps(target, info)}
            />
          )}
          <PressableBox
            onPress={() => open(googleSearchUrl(name, address))}
            accessibilityRole="button"
            style={styles.secondary}
            pressedStyle={styles.pressed}
          >
            <RText variant="button" color={colors.primary}>
              Search on Google
            </RText>
          </PressableBox>
        </View>

        {/* Places data shown without a Google map: Google Maps attribution is required. */}
        <RText
          variant="small"
          style={styles.attribution}
          accessibilityLabel="Place details from Google Maps"
        >
          Google Maps
        </RText>
      </ScrollView>
    </View>
  );
}

/** "Navigate here" (station markers): plan to it with the normal Routes flow. */
function navigateTo(target: PlaceInfoTarget, name: string, onClose: () => void) {
  if (!target.location) return;
  onClose();
  useTripStore.getState().pickTo({ id: target.placeId, name, location: target.location });
  goToRoutes();
}

/** Fuel types (verified or not), prices and EV connectors of a station marker. */
function StationSection({ target }: { target: PlaceInfoTarget }) {
  if (!target.station) return null;
  const lines = stationLines(target.station);
  return (
    <View style={styles.station}>
      <View style={styles.row}>
        <RText variant="caption" style={styles.rowLabel}>
          {target.station.kinds.includes('ev') && target.station.kinds.length === 1
            ? 'Type'
            : 'Fuel'}
        </RText>
        <View style={styles.flex}>
          <RText variant="body">{lines.fuels}</RText>
          {lines.unverifiedNote && <RText variant="caption">{lines.unverifiedNote}</RText>}
        </View>
      </View>
      {lines.prices.length > 0 && (
        <View style={styles.row}>
          <RText variant="caption" style={styles.rowLabel}>
            Prices
          </RText>
          <View style={styles.flex}>
            {lines.prices.map((p) => (
              <RText key={p} variant="body">
                {p}
              </RText>
            ))}
          </View>
        </View>
      )}
      {lines.noConnectorInfo && (
        <View style={styles.row}>
          <RText variant="caption" style={styles.rowLabel}>
            Chargers
          </RText>
          <RText variant="caption" style={styles.flex}>
            {lines.noConnectorInfo}
          </RText>
        </View>
      )}
      {(lines.connectors.length > 0 || lines.connectorTotal) && (
        <View style={styles.row}>
          <RText variant="caption" style={styles.rowLabel}>
            Chargers
          </RText>
          <View style={styles.flex}>
            {lines.connectorTotal && <RText variant="body">{lines.connectorTotal}</RText>}
            {lines.connectors.map((c, i) => (
              <RText key={`${c}-${i}`} variant="caption">
                {c}
              </RText>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const ROW_LABEL: Record<InfoRow['kind'], string> = {
  address: 'Address',
  rating: 'Rating',
  hours: 'Hours',
  phone: 'Phone',
  website: 'Website',
};

function Row({ row }: { row: InfoRow }) {
  const [expanded, setExpanded] = useState(false);
  const value = (() => {
    switch (row.kind) {
      case 'address':
      case 'rating':
        return <RText variant="body">{row.text}</RText>;
      case 'phone':
      case 'website':
        return (
          <PressableBox
            onPress={() => open(row.url)}
            accessibilityRole="link"
            accessibilityLabel={row.kind === 'phone' ? `Call ${row.text}` : `Open ${row.text}`}
          >
            <RText variant="body" color={colors.primary} family={fonts.semibold} numberOfLines={1}>
              {row.text}
            </RText>
          </PressableBox>
        );
      case 'hours':
        return (
          <View style={styles.hours}>
            <PressableBox
              onPress={() => setExpanded((e) => !e)}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityHint="Shows hours for every day"
              disabled={row.week.length === 0}
            >
              <RText variant="body">
                {row.summary}
                {row.week.length > 0 && (
                  <RText variant="body" color={colors.primary}>
                    {expanded ? '  Less' : '  All week'}
                  </RText>
                )}
              </RText>
            </PressableBox>
            {expanded &&
              row.week.map((day) => (
                <RText key={day} variant="caption">
                  {day}
                </RText>
              ))}
          </View>
        );
    }
  })();
  return (
    <View style={styles.row}>
      <RText variant="caption" style={styles.rowLabel}>
        {ROW_LABEL[row.kind]}
      </RText>
      <View style={styles.flex}>{value}</View>
    </View>
  );
}

/** One photo, fetched once the sheet is visible, with its author credit linked. */
function Photo({ photo, load }: { photo: PlacePhotoRef; load: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    placeInfoService
      .photoUrl(photo, { signal: controller.signal })
      .then((u) => {
        if (!controller.signal.aborted) setUrl(u);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [photo, load]);

  return (
    <View style={styles.photo}>
      {url ? (
        <Image source={{ uri: url }} style={styles.photoImage} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.photoImage, styles.skeleton]} />
      )}
      {photo.authors.length > 0 && (
        <RText variant="small" numberOfLines={1}>
          Photo:{' '}
          {photo.authors.map((a, i) => (
            <RText
              key={`${a.displayName}-${i}`}
              variant="small"
              color={a.uri ? colors.primary : undefined}
              onPress={a.uri ? () => open(a.uri as string) : undefined}
              accessibilityRole={a.uri ? 'link' : undefined}
            >
              {i > 0 ? ', ' : ''}
              {a.displayName}
            </RText>
          ))}
        </RText>
      )}
    </View>
  );
}

function Skeleton() {
  return (
    <View style={styles.skeletonWrap} accessibilityLabel="Loading place details">
      {[220, 140, 260, 180].map((w) => (
        <View key={w} style={[styles.skeleton, styles.skeletonBar, { width: w }]} />
      ))}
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
  body: { paddingHorizontal: 20, gap: 14, paddingBottom: 8 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  rowLabel: { width: 64, paddingTop: 2 },
  hours: { gap: 4 },
  station: {
    gap: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  photos: { flexDirection: 'row', gap: 10 },
  photo: { flex: 1, gap: 4 },
  photoImage: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.card },
  problem: { gap: 8 },
  actions: { gap: 10, marginTop: 4 },
  secondary: {
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.8 },
  // Google's text attribution colour; Roboto where the system has it.
  attribution: {
    alignSelf: 'center',
    color: '#5E5E5E',
    fontFamily: Platform.select({ android: 'Roboto', default: undefined }),
  },
  skeleton: { backgroundColor: colors.skeleton },
  skeletonWrap: { gap: 12 },
  skeletonBar: { height: 16, borderRadius: 8 },
});

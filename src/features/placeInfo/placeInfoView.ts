import { stationKindLabel, type FuelStation } from '@/services/fuelStations';
import type { LatLng, PlaceInfo } from '@/services/types';

/** One line of the sheet. Only rows whose data Google returned exist (no "N/A"). */
export type InfoRow =
  | { kind: 'address'; text: string }
  | { kind: 'rating'; text: string }
  | { kind: 'hours'; summary: string; week: string[] }
  | { kind: 'phone'; text: string; url: string }
  | { kind: 'website'; text: string; url: string };

/** Google's weekdayDescriptions start on Monday; Date#getDay starts on Sunday. */
export function todayDescription(week: string[], now: Date): string | undefined {
  if (week.length !== 7) return undefined;
  return week[(now.getDay() + 6) % 7];
}

/** "4.3 ★ (1,234)" */
export function ratingText(rating: number, count?: number): string {
  const r = `${rating.toFixed(1)} ★`;
  return count ? `${r} (${count.toLocaleString('en-IN')})` : r;
}

/** "Open now · Monday: 9:00 AM – 9:00 PM" (whichever parts are known). */
export function hoursSummary(info: NonNullable<PlaceInfo['hours']>, now: Date): string | undefined {
  const state = info.openNow === true ? 'Open now' : info.openNow === false ? 'Closed now' : null;
  const today = todayDescription(info.weekdayDescriptions, now);
  const parts = [state, today].filter((p): p is string => !!p);
  return parts.length ? parts.join(' · ') : undefined;
}

/** "https://www.example.com/menu/" → "example.com/menu" */
export const websiteLabel = (url: string) =>
  url
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '');

export const phoneUrl = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

export function placeInfoRows(info: PlaceInfo, now = new Date()): InfoRow[] {
  const rows: InfoRow[] = [];
  if (info.address) rows.push({ kind: 'address', text: info.address });
  if (info.rating !== undefined) {
    rows.push({ kind: 'rating', text: ratingText(info.rating, info.userRatingCount) });
  }
  if (info.hours) {
    const summary = hoursSummary(info.hours, now);
    if (summary) rows.push({ kind: 'hours', summary, week: info.hours.weekdayDescriptions });
  }
  if (info.phone) rows.push({ kind: 'phone', text: info.phone, url: phoneUrl(info.phone) });
  if (info.website) {
    rows.push({ kind: 'website', text: websiteLabel(info.website), url: info.website });
  }
  return rows;
}

/** "Search on Google" for the place's name and address. */
export function googleSearchUrl(name: string, address?: string): string {
  const q = [name, address].filter(Boolean).join(' ');
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

/**
 * When Google's Maps link is missing or won't open: a geo: intent on Android (pin at the
 * coordinates, labelled), else a Google Maps search URL.
 */
export function mapsFallbackUrl(
  { name, address, location }: { name?: string; address?: string; location?: LatLng },
  os: string,
): string {
  const label = [name, address].filter(Boolean).join(', ');
  if (os === 'android') {
    if (location) {
      const at = `${location.latitude},${location.longitude}`;
      return `geo:${at}?q=${at}${name ? `(${encodeURIComponent(name)})` : ''}`;
    }
    return `geo:0,0?q=${encodeURIComponent(label)}`;
  }
  const query = location ? `${location.latitude},${location.longitude}` : label;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** The station part of the sheet (opened from a fuel / EV marker). */
export interface StationLines {
  /** "Petrol, CNG" */
  fuels: string;
  /** Shown when the fuel types come from a text search, not Google's fuel data. */
  unverifiedNote?: string;
  /** "Petrol ₹106.31" */
  prices: string[];
  /** "2 connectors" */
  connectorTotal?: string;
  /** "CCS2 · 60 kW · 2 (1 free)" */
  connectors: string[];
  /** EV station without connector data from Google. */
  noConnectorInfo?: string;
}

export function stationLines(station: FuelStation): StationLines {
  const total = station.evConnectorCount;
  return {
    fuels: station.kinds.map((k) => stationKindLabel[k]).join(', '),
    unverifiedNote: station.verified
      ? undefined
      : 'Unverified: found by a map search, not confirmed by Google’s fuel data.',
    prices: station.prices.map((p) => `${stationKindLabel[p.kind]} ${p.text}`),
    connectorTotal: total ? `${total} connector${total === 1 ? '' : 's'}` : undefined,
    connectors: station.evConnectors.map((c) =>
      [
        c.type,
        c.maxKw ? `${c.maxKw} kW` : null,
        `${c.count}${c.available !== undefined ? ` (${c.available} free)` : ''}`,
      ]
        .filter(Boolean)
        .join(' · '),
    ),
    noConnectorInfo:
      station.kinds.includes('ev') && !station.evConnectors.length && !total
        ? 'Charger types not listed by Google.'
        : undefined,
  };
}

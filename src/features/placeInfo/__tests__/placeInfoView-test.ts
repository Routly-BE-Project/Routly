import { describe, expect, it } from '@jest/globals';

import type { PlaceInfo } from '@/services/types';

import {
  googleSearchUrl,
  hoursSummary,
  mapsFallbackUrl,
  placeInfoRows,
  todayDescription,
  type InfoRow,
} from '../placeInfoView';

const WEEK = [
  'Monday: 9:00 AM – 9:00 PM',
  'Tuesday: 9:00 AM – 9:00 PM',
  'Wednesday: 9:00 AM – 9:00 PM',
  'Thursday: 9:00 AM – 9:00 PM',
  'Friday: 9:00 AM – 10:00 PM',
  'Saturday: 10:00 AM – 10:00 PM',
  'Sunday: Closed',
];
// Friday 7 Nov 2025, local time.
const FRIDAY = new Date(2025, 10, 7, 12, 0);
const SUNDAY = new Date(2025, 10, 9, 12, 0);

const full: PlaceInfo = {
  id: 'ChIJ_x',
  name: 'Vaishali',
  address: 'FC Road, Pune',
  rating: 4.4,
  userRatingCount: 51234,
  hours: { openNow: true, weekdayDescriptions: WEEK },
  phone: '020 2553 1244',
  website: 'https://www.vaishali.example/',
  photos: [],
};

describe('placeInfoRows', () => {
  it('shows every row when Google returned everything', () => {
    expect(placeInfoRows(full, FRIDAY)).toEqual([
      { kind: 'address', text: 'FC Road, Pune' },
      { kind: 'rating', text: '4.4 ★ (51,234)' },
      { kind: 'hours', summary: 'Open now · Friday: 9:00 AM – 10:00 PM', week: WEEK },
      { kind: 'phone', text: '020 2553 1244', url: 'tel:02025531244' },
      { kind: 'website', text: 'vaishali.example', url: 'https://www.vaishali.example/' },
    ]);
  });

  it('hides the row of each missing field (no "N/A")', () => {
    const rows = placeInfoRows({ id: 'ChIJ_x', name: 'Kiosk', photos: [] }, FRIDAY);
    expect(rows).toEqual([]);
    expect(JSON.stringify(rows)).not.toMatch(/N\/A|undefined|null/);
  });

  it.each([
    ['address', { address: undefined }],
    ['rating', { rating: undefined }],
    ['hours', { hours: undefined }],
    ['phone', { phone: undefined }],
    ['website', { website: undefined }],
  ] as [InfoRow['kind'], Partial<PlaceInfo>][])(
    'drops only the %s row when it is missing',
    (kind, missing) => {
      const kinds = placeInfoRows({ ...full, ...missing }, FRIDAY).map((r) => r.kind);
      expect(kinds).not.toContain(kind);
      expect(kinds).toHaveLength(4);
    },
  );

  it('shows a rating without a count', () => {
    const rows = placeInfoRows({ ...full, userRatingCount: undefined }, FRIDAY);
    expect(rows.find((r) => r.kind === 'rating')).toEqual({ kind: 'rating', text: '4.4 ★' });
  });
});

describe('hours', () => {
  it("picks today's line (Google's week starts on Monday)", () => {
    expect(todayDescription(WEEK, SUNDAY)).toBe('Sunday: Closed');
    expect(todayDescription(WEEK, FRIDAY)).toBe('Friday: 9:00 AM – 10:00 PM');
  });

  it('says closed now, or only the open state when there is no week', () => {
    expect(hoursSummary({ openNow: false, weekdayDescriptions: WEEK }, SUNDAY)).toBe(
      'Closed now · Sunday: Closed',
    );
    expect(hoursSummary({ openNow: true, weekdayDescriptions: [] }, SUNDAY)).toBe('Open now');
    expect(hoursSummary({ weekdayDescriptions: [] }, SUNDAY)).toBeUndefined();
  });
});

describe('links', () => {
  it('Search on Google: name and address, URL-encoded', () => {
    expect(googleSearchUrl('Café Goodluck', 'FC Road, Pune 411004')).toBe(
      'https://www.google.com/search?q=Caf%C3%A9%20Goodluck%20FC%20Road%2C%20Pune%20411004',
    );
  });

  it('Maps fallback: labelled geo: pin on Android', () => {
    expect(
      mapsFallbackUrl(
        { name: 'Swargate', location: { latitude: 18.5018, longitude: 73.8636 } },
        'android',
      ),
    ).toBe('geo:18.5018,73.8636?q=18.5018,73.8636(Swargate)');
  });

  it('Maps fallback without coordinates searches the name', () => {
    expect(mapsFallbackUrl({ name: 'Swargate', address: 'Pune' }, 'android')).toBe(
      'geo:0,0?q=Swargate%2C%20Pune',
    );
    expect(mapsFallbackUrl({ name: 'Swargate' }, 'ios')).toBe(
      'https://www.google.com/maps/search/?api=1&query=Swargate',
    );
  });
});

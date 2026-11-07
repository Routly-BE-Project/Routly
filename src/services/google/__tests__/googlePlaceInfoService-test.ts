import { describe, expect, it, jest } from '@jest/globals';

import {
  createGooglePlaceInfoService,
  PLACE_INFO_FIELD_MASK,
  toPlaceInfo,
  type GoogleRequestFn,
} from '../googlePlaceInfoService';

const FULL = {
  id: 'ChIJ_swargate_000000000',
  displayName: { text: 'Swargate Bus Stand' },
  formattedAddress: 'Swargate, Pune, Maharashtra 411042',
  rating: 3.9,
  userRatingCount: 12873,
  regularOpeningHours: {
    openNow: true,
    weekdayDescriptions: [
      'Monday: Open 24 hours',
      'Tuesday: Open 24 hours',
      'Wednesday: Open 24 hours',
      'Thursday: Open 24 hours',
      'Friday: Open 24 hours',
      'Saturday: Open 24 hours',
      'Sunday: Open 24 hours',
    ],
  },
  nationalPhoneNumber: '020 2444 1591',
  websiteUri: 'https://msrtc.maharashtra.gov.in/',
  photos: [
    { name: 'places/x/photos/1', authorAttributions: [{ displayName: 'A', uri: 'https://a' }] },
    { name: 'places/x/photos/2', authorAttributions: [{ displayName: 'B' }] },
    { name: 'places/x/photos/3', authorAttributions: [] },
  ],
  googleMapsUri: 'https://maps.google.com/?cid=1',
};

/** A fake Google: details JSON for /places/<id>, a photo URI for /media. */
function fakeGoogle() {
  const request = jest.fn(async (url: string) =>
    url.includes('/media?')
      ? { photoUri: `https://lh3.googleusercontent.com/${url.length}` }
      : FULL,
  );
  return request as unknown as jest.Mock<GoogleRequestFn> & GoogleRequestFn;
}

describe('Place Details field mask', () => {
  it('is exactly the agreed mask', () => {
    expect(PLACE_INFO_FIELD_MASK).toBe(
      'id,displayName,formattedAddress,rating,userRatingCount,regularOpeningHours,nationalPhoneNumber,websiteUri,photos,googleMapsUri',
    );
  });

  it('is sent with the details request (GET, place id in the path)', async () => {
    const request = fakeGoogle();
    await createGooglePlaceInfoService(request).info('ChIJ_swargate_000000000');
    expect(request).toHaveBeenCalledTimes(1);
    const [url, opts] = request.mock.calls[0] as [string, { method: string; fieldMask: string }];
    expect(url).toBe('https://places.googleapis.com/v1/places/ChIJ_swargate_000000000');
    expect(opts.method).toBe('GET');
    expect(opts.fieldMask).toBe(PLACE_INFO_FIELD_MASK);
  });
});

describe('session cache', () => {
  it('a second open of the same place makes no network call', async () => {
    const request = fakeGoogle();
    const service = createGooglePlaceInfoService(request);
    const first = await service.info('ChIJ_swargate_000000000');
    const second = await service.info('ChIJ_swargate_000000000');
    expect(second).toBe(first);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('another place is fetched', async () => {
    const request = fakeGoogle();
    const service = createGooglePlaceInfoService(request);
    await service.info('ChIJ_swargate_000000000');
    await service.info('ChIJ_shivajinagar_00000');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('a new app session fetches again', async () => {
    const request = fakeGoogle();
    await createGooglePlaceInfoService(request).info('ChIJ_swargate_000000000');
    await createGooglePlaceInfoService(request).info('ChIJ_swargate_000000000');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('photos: ~800 px, URL without the key, fetched once per session', async () => {
    const request = fakeGoogle();
    const service = createGooglePlaceInfoService(request);
    const info = await service.info('ChIJ_swargate_000000000');
    const photo = info.photos[0]!;
    const a = await service.photoUrl(photo);
    const b = await service.photoUrl(photo);
    expect(a).toBe(b);
    const photoCalls = request.mock.calls.filter(([u]) => String(u).includes('/media?'));
    expect(photoCalls).toHaveLength(1);
    const [url, opts] = photoCalls[0] as [string, { fieldMask?: string }];
    expect(url).toBe(
      'https://places.googleapis.com/v1/places/x/photos/1/media?maxWidthPx=800&skipHttpRedirect=true',
    );
    expect(opts.fieldMask).toBeUndefined();
    expect(a).not.toMatch(/key=/);
  });
});

describe('toPlaceInfo', () => {
  it('keeps at most 2 photos with their authors', () => {
    const info = toPlaceInfo('id', FULL);
    expect(info.photos).toEqual([
      { name: 'places/x/photos/1', authors: [{ displayName: 'A', uri: 'https://a' }] },
      { name: 'places/x/photos/2', authors: [{ displayName: 'B', uri: undefined }] },
    ]);
  });

  it('leaves missing fields undefined', () => {
    const info = toPlaceInfo('ChIJ_x', { id: 'ChIJ_x', displayName: { text: 'Kiosk' } });
    expect(info).toEqual({
      id: 'ChIJ_x',
      name: 'Kiosk',
      address: undefined,
      rating: undefined,
      userRatingCount: undefined,
      hours: undefined,
      phone: undefined,
      website: undefined,
      photos: [],
      googleMapsUri: undefined,
    });
  });
});

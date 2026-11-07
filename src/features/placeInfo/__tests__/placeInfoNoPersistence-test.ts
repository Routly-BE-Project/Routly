/**
 * Google Maps Platform terms: Place Details may be cached in memory for the session, but
 * nothing except the place_id may be stored. "About this place" stores nothing at all.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories */
import { describe, expect, it, jest } from '@jest/globals';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(),
  getItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

/* eslint-disable import/first -- after the mocks above */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import {
  createGooglePlaceInfoService,
  type GoogleRequestFn,
} from '@/services/google/googlePlaceInfoService';

import { openPlaceInfo, usePlaceInfoStore } from '../placeInfoStore';
/* eslint-enable import/first */

const DETAILS = {
  id: 'ChIJ_swargate_000000000',
  displayName: { text: 'Swargate' },
  formattedAddress: 'Swargate, Pune',
  nationalPhoneNumber: '020 2444 1591',
  photos: [{ name: 'places/x/photos/1', authorAttributions: [{ displayName: 'A' }] }],
};

describe('About this place stores nothing', () => {
  it('fetching details and photos and opening / closing the sheet writes no storage', async () => {
    const request = jest.fn(async (url: string) =>
      url.includes('/media?') ? { photoUri: 'https://lh3.googleusercontent.com/p' } : DETAILS,
    ) as unknown as GoogleRequestFn;
    const service = createGooglePlaceInfoService(request);

    openPlaceInfo({ placeId: DETAILS.id, name: 'Swargate' });
    const info = await service.info(DETAILS.id);
    await service.photoUrl(info.photos[0]!);
    await service.info(DETAILS.id);
    usePlaceInfoStore.getState().close();

    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(AsyncStorage.multiSet).not.toHaveBeenCalled();
    expect(AsyncStorage.mergeItem).not.toHaveBeenCalled();
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  });

  it('the sheet store holds only which place is open, not its details', () => {
    openPlaceInfo({ placeId: DETAILS.id, name: 'Swargate' });
    const state = usePlaceInfoStore.getState();
    expect(Object.keys(state).sort()).toEqual(['close', 'open', 'target']);
    expect(state.target).toEqual({ placeId: DETAILS.id, name: 'Swargate' });
    state.close();
  });

  it('no place-info source imports a persistent store', () => {
    const root = join(__dirname, '..', '..', '..');
    const files = [
      ...readdirSync(join(root, 'features', 'placeInfo'))
        .filter((f) => /\.tsx?$/.test(f))
        .map((f) => join(root, 'features', 'placeInfo', f)),
      join(root, 'services', 'google', 'googlePlaceInfoService.ts'),
    ];
    for (const file of files) {
      expect(readFileSync(file, 'utf8')).not.toMatch(
        /async-storage|secure-store|mmkv|supabase|sqlite|expo-file-system/i,
      );
    }
  });
});

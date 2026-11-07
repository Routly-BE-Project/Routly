import type { PlaceInfo, PlaceInfoService, PlacePhotoRef } from '../types';

import { googleRequest } from './googleClient';

/**
 * Exactly the fields the sheet shows (billing follows the most expensive field: phone,
 * website, rating and hours make this a Place Details Enterprise call).
 */
export const PLACE_INFO_FIELD_MASK =
  'id,displayName,formattedAddress,rating,userRatingCount,regularOpeningHours,nationalPhoneNumber,websiteUri,photos,googleMapsUri';

export const MAX_PHOTOS = 2;
export const PHOTO_MAX_WIDTH_PX = 800;

interface DetailsResponse {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  regularOpeningHours?: { openNow?: boolean; weekdayDescriptions?: string[] };
  nationalPhoneNumber?: string;
  websiteUri?: string;
  photos?: { name?: string; authorAttributions?: { displayName?: string; uri?: string }[] }[];
  googleMapsUri?: string;
}

/** Same shape as googleRequest, so tests can count calls without a network. */
export type GoogleRequestFn = <T>(
  url: string,
  opts: { method?: 'GET' | 'POST'; fieldMask?: string; signal?: AbortSignal },
) => Promise<T>;

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Google's response → PlaceInfo; anything missing or malformed is left out. */
export function toPlaceInfo(placeId: string, res: DetailsResponse): PlaceInfo {
  const days = res.regularOpeningHours?.weekdayDescriptions?.filter((d) => !!text(d)) ?? [];
  const openNow = res.regularOpeningHours?.openNow;
  return {
    id: text(res.id) ?? placeId,
    name: text(res.displayName?.text),
    address: text(res.formattedAddress),
    rating: num(res.rating),
    userRatingCount: num(res.userRatingCount),
    hours:
      days.length || typeof openNow === 'boolean'
        ? { openNow: typeof openNow === 'boolean' ? openNow : undefined, weekdayDescriptions: days }
        : undefined,
    phone: text(res.nationalPhoneNumber),
    website: text(res.websiteUri),
    photos: (res.photos ?? [])
      .flatMap((p) => {
        const name = text(p.name);
        if (!name) return [];
        const authors = (p.authorAttributions ?? []).flatMap((a) => {
          const displayName = text(a.displayName);
          return displayName ? [{ displayName, uri: text(a.uri) }] : [];
        });
        return [{ name, authors }];
      })
      .slice(0, MAX_PHOTOS),
    googleMapsUri: text(res.googleMapsUri),
  };
}

/**
 * Place Details (New) + Place Photos (New) for "About this place", with the app's API key
 * and Android/iOS app-restriction headers (googleClient). Each instance is one app session:
 * details and photo URLs are cached in memory only, keyed by place_id / photo name.
 */
export function createGooglePlaceInfoService(
  request: GoogleRequestFn = googleRequest,
): PlaceInfoService {
  const infoCache = new Map<string, PlaceInfo>();
  const photoCache = new Map<string, string>();

  return {
    async info(placeId, opts) {
      const cached = infoCache.get(placeId);
      if (cached) return cached;
      const res = await request<DetailsResponse>(
        `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
        { method: 'GET', fieldMask: PLACE_INFO_FIELD_MASK, signal: opts?.signal },
      );
      const info = toPlaceInfo(placeId, res);
      infoCache.set(placeId, info);
      return info;
    },

    async photoUrl(photo: PlacePhotoRef, opts) {
      const cached = photoCache.get(photo.name);
      if (cached) return cached;
      // skipHttpRedirect: JSON with a googleusercontent URL (no API key in the image URL).
      const res = await request<{ photoUri?: string }>(
        `https://places.googleapis.com/v1/${photo.name}/media?maxWidthPx=${PHOTO_MAX_WIDTH_PX}&skipHttpRedirect=true`,
        { method: 'GET', signal: opts?.signal },
      );
      if (!res.photoUri) throw new Error('No photo URL.');
      photoCache.set(photo.name, res.photoUri);
      return res.photoUri;
    },
  };
}

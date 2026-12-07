import { supabase } from '@/lib/supabase';

import { createBusEtaService, type BusEtaService } from './busEta';
import { hasGoogleMapsKey } from './config';
import { fetchBusTrafficRatio } from './google/googleBusTraffic';
import { createGoogleDirectionsService } from './google/googleDirectionsService';
import {
  createGoogleFuelStationService,
  type FuelStationService,
} from './google/googleFuelStationService';
import { createGooglePlaceInfoService } from './google/googlePlaceInfoService';
import { createGooglePlacesService } from './google/googlePlacesService';
import { createGoogleRoutingService } from './google/googleRoutingService';
import { createLocationService } from './locationService';
import { createMockDirectionsService } from './mock/mockDirectionsService';
import { createMockPlaceInfoService, createMockPlacesService } from './mock/mockPlacesService';
import { createMockSafetyService } from './mock/mockSafetyService';
import { createMockAiService } from './mock/mockAiService';
import { createMockHistoryService } from './mock/mockHistoryService';
import { createLocalPreferencesService } from './mock/mockPreferencesService';
import { createMockRoutingService } from './mock/mockRoutingService';
import { createSupabaseAiService } from './supabase/supabaseAiService';
import { createSupabaseHistoryService } from './supabase/supabaseHistoryService';
import { createSupabaseResearchConsentService } from './supabase/supabaseResearchConsentService';
import { createSupabaseSavedPlacesService } from './supabase/supabaseSavedPlacesService';
import {
  createNoopTripLogService,
  createSupabaseTripLogService,
} from './supabase/supabaseTripLogService';
import type {
  AiService,
  DirectionsService,
  HistoryService,
  LocationService,
  PlaceInfoService,
  PlacesService,
  PreferencesService,
  ResearchConsentService,
  RoutingService,
  SafetyService,
  SavedPlacesService,
  TripLogService,
} from './types';

export * from './types';
export * from './busEta';
export * from './vehicles';
export * from './fuelStations';
export { rankRoutes } from './ranking';
export { transitDataCredits } from './transit/network';
/** Origin used until the user's location is known (TODO(api): city centre from the backend). */
export { fallbackOrigin } from './mock/geometry';

export { hasGoogleMapsKey, serviceConfig } from './config';

/**
 * The app's data services. Screens only see these interfaces.
 * TODO(api): when the Django/Flask backend is ready, add HTTP implementations
 * that call `serviceConfig.apiBaseUrl` (and Google's Routes / Places /
 * Geocoding APIs with `serviceConfig.googleMapsApiKey`) and pick them here instead of the mocks.
 */
/** Real History from Supabase `trips` when signed in; sample data in mock-auth mode. */
export const historyService: HistoryService = supabase
  ? createSupabaseHistoryService(supabase)
  : createMockHistoryService();
/** Route requests / choices / trips to Supabase (no-op in mock-auth mode). */
export const tripLogService: TripLogService = supabase
  ? createSupabaseTripLogService(supabase)
  : createNoopTripLogService();
/** Saved places on the server; null in mock-auth mode (they stay on the device). */
export const savedPlacesService: SavedPlacesService | null = supabase
  ? createSupabaseSavedPlacesService(supabase)
  : null;
/** Research GPS consent on the profile; null in mock-auth mode (nothing is uploaded there). */
export const researchConsentService: ResearchConsentService | null = supabase
  ? createSupabaseResearchConsentService(supabase)
  : null;
/** The offline keyword parser: AI Mode's fallback when the LLM call fails or times out. */
export const keywordAiService: AiService = createMockAiService();
/** Claude via the parse-trip edge function (keyword fallback); keywords only in mock-auth mode. */
export const aiService: AiService = supabase
  ? createSupabaseAiService(supabase, keywordAiService)
  : keywordAiService;
export const preferencesService: PreferencesService = createLocalPreferencesService();
export const locationService: LocationService = createLocationService();

export const safetyService: SafetyService = createMockSafetyService();

/** Real Google Places / Routes when EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is set, offline mocks otherwise. */
export const placesService: PlacesService = hasGoogleMapsKey
  ? createGooglePlacesService()
  : createMockPlacesService();
/** "About this place": Place Details + Photos, cached in memory for the app session only. */
export const placeInfoService: PlaceInfoService = hasGoogleMapsKey
  ? createGooglePlaceInfoService()
  : createMockPlaceInfoService();
/** Fuel / EV stations on the Home map (Fuel chips): Places Nearby + Text Search, session cache. */
export const fuelStationService: FuelStationService = hasGoogleMapsKey
  ? createGoogleFuelStationService()
  : { cached: () => [], searchTile: async () => [] };
export const directionsService: DirectionsService = hasGoogleMapsKey
  ? createGoogleDirectionsService(safetyService)
  : createMockDirectionsService();

/** Bus ETAs: schedule × live road traffic with a key, schedule only without one. */
export const busEtaService: BusEtaService = createBusEtaService(
  hasGoogleMapsKey ? fetchBusTrafficRatio : null,
);

const mockRouting = createMockRoutingService();
/**
 * Real multimodal routes (Google Routes API) when a key is set, the mock
 * otherwise. Place search / geocoding stay on the mock for now.
 */
export const routingService: RoutingService = hasGoogleMapsKey
  ? createGoogleRoutingService({
      directions: directionsService,
      preferences: preferencesService,
      places: mockRouting,
    })
  : mockRouting;

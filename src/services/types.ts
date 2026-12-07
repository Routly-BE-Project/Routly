/**
 * Data contracts for the signed-in screens (routly-internal-screens/specs/types.ts).
 * Screens depend only on these types and the service interfaces: the mocks in
 * `./mock` implement them now, the Django/Flask API will later.
 */
import type { TripTrackRow } from '@/navigation/tripTrack';
import type { Mode } from '@/theme/routly';

import type { BusEta, BusLeg } from './busEta';
import type { OwnVehicleProfile } from './vehicles';

export type { Mode };
export type Priority = 'fastest' | 'cheapest' | 'walking' | 'transfers';
export type Vehicle = 'car' | 'bike' | 'cycle';
export type TrafficLevel = 'Light' | 'Moderate' | 'Heavy';

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface Place {
  id: string;
  /** "Pune Station" */
  name: string;
  /** "Pimpri" */
  area?: string;
  location: LatLng;
}

/** One Google step inside a walk / road leg: turn-by-turn text and its geometry. */
export interface LegStep {
  /** Google's `navigationInstruction.instructions` ("Turn left onto FC Road"). */
  instruction: string;
  /** Google's maneuver ("TURN_LEFT", "DEPART"…), when given. */
  maneuver?: string;
  distanceM: number;
  durationSec: number;
  polyline: LatLng[];
}

export interface Leg {
  mode: Mode;
  /** "Walk 5m", "Metro", "Bus 312", "Auto 12m" */
  label: string;
  durationMin: number;
  costInr?: number;
  /** Geometry for the map. */
  polyline?: LatLng[];
  /** True when `polyline` is a stand-in (straight line / borrowed path), not real geometry. */
  approximate?: boolean;
  distanceKm?: number;
  /** Transit legs: stops travelled (Google's stopCount). */
  stops?: number;
  from?: string;
  to?: string;
  /** False for legs timed from Routly's static timetables (shown as "Scheduled"). */
  realtime?: boolean;
  /** Scheduled departure from `from`, "08:14" IST (timetable legs). */
  departure?: string;
  /** Scheduled (timetable) or Google's departure from `from`, ISO 8601. */
  departureAt?: string;
  /** Google transit legs: scheduled arrival at `to`, ISO 8601. */
  arrivalAt?: string;
  /** Google transit legs: the boarding / alighting stops' coordinates. */
  fromLocation?: LatLng;
  toLocation?: LatLng;
  /** Google transit legs: the line's short name ("115"), when it has one. */
  lineShortName?: string;
  /** Transit legs: where the vehicle is heading ("Swargate", "Lonavala"). */
  headsign?: string;
  /** Walk / road legs: Google's turn-by-turn steps, when the response had them. */
  steps?: LegStep[];
  /** Minutes waited for this (first) ride after reaching the platform (timetable legs). */
  waitMin?: number;
  /** Line colour on the map (metro lines); `modeColors` otherwise. */
  lineColor?: string;
  /** `costInr` comes from a fare table not yet verified against the published chart ("~₹"). */
  fareEstimated?: boolean;
}

/** Where a route's timing comes from (logged for the ranker study). */
export type RouteDataSource = 'google' | 'routly_timetable';

export interface Route {
  id: string;
  /** Google Routes, or Routly's metro / local-train timetables. */
  source: RouteDataSource;
  /** Short name for buttons: "Metro", "Bus + Walk", "Cab". */
  name: string;
  /** Which map highlight this route corresponds to ("metro", "bus", "cab", "all"). */
  mapKey: string;
  /** Set only for car/bike/cycle-based routes (used by filters). */
  vehicle?: Vehicle;
  durationMin: number;
  costInr: number;
  walkingKm: number;
  transfers: number;
  traffic: TrafficLevel;
  legs: Leg[];
  /** Lower = better, per priority; produced by the ML ranking service. */
  score: Record<Priority, number>;
  /** Shown as "Top pick" (heuristic). TODO(ml): "AI pick" once the learned ranker is live. */
  aiPick?: boolean;
  /** Preview line: "0.7 km walk · 0 transfers · Low traffic". */
  meta?: string;
  /** Own-vehicle routes costed from the user's saved vehicle: "₹40 fuel" / "₹12 charge". */
  costNote?: 'fuel' | 'charge';
  /** Trips with intermediate stops: each stop, in order, and when it's reached. */
  stops?: RouteStop[];
}

/** An intermediate stop on a multi-stop trip. */
export interface RouteStop {
  name: string;
  location: LatLng;
  /** Reached at the end of `legs[afterLegIndex]`. */
  afterLegIndex: number;
  /** Expected arrival, ISO 8601. */
  arriveAt: string;
  /** Minutes waited there for the next scheduled ride (beyond the 5 min stop buffer). */
  waitMin?: number;
}

export interface RankedRoute extends Route {
  /** Position as displayed (1 = top). */
  rank: number;
  /**
   * Position under the scoring heuristic for the same priority (rankRoutes).
   * Equal to `rank` today; logged separately so a learned ranker can be
   * compared against the heuristic.
   */
  heuristicRank: number;
  isBest: boolean;
}

export interface Trip {
  id: string;
  /** "TODAY" | "YESTERDAY" | weekday */
  dayLabel: string;
  from: string;
  to: string;
  mode: Mode;
  /** "Metro", "Bus + Walk" */
  modeLabel: string;
  /** "9:12 AM" */
  startTime: string;
  durationMin: number;
  costInr: number;
  /** Recorded path, for showing the trip on the map. */
  path?: LatLng[];
  /** Per-leg geometry (mode-coloured on the map) when the trip was logged with it. */
  legs?: Leg[];
}

export interface MonthlyStats {
  trips: number;
  spentInr: number;
  savedVsCabInr: number;
  modeMix: { mode: Mode; percent: number }[];
}

export interface SavedPlace {
  id: string;
  label: 'Home' | 'College' | 'Work' | (string & {});
  place?: Place;
}

export interface Preferences {
  defaultPriority: Priority;
  learnFromTrips: boolean;
  voiceForAiMode: boolean;
  liveTrafficAlerts: boolean;
  aiModeEnabled: boolean;
  quickLaunchEnabled: boolean;
  /** "power+volume_up" (UI only for now). */
  quickLaunchCombo: string;
  vehicles: Record<Vehicle, boolean>;
  /**
   * Places the user has set (Profile › Saved places). A device mirror of the
   * server copy when signed in to Supabase; the only copy in mock-auth mode.
   */
  savedPlaces: SavedPlace[];
  /** User id the `savedPlaces` mirror belongs to (another account → not used). */
  savedPlacesOwner?: string | null;
  /** Booking providers the user has linked (Profile › Linked apps). */
  linkedApps: string[];
  /** Google's live traffic lines on the map (Profile › Travel preferences). */
  showTraffic: boolean;
}

/** Modes the rider asked for ("metro se") or ruled out ("no bus"). */
export interface ModeFilter {
  include?: Mode[];
  exclude?: Mode[];
}

/** A parsed AI Mode request. Has `to`, or `clarify` when the destination is unclear. */
export interface AiQuery {
  from?: string;
  to?: string;
  priority?: Priority;
  modes?: ModeFilter;
  /** ISO 8601 (IST offset). */
  departAt?: string;
  /** ISO 8601 (IST offset). TODO(routing): not applied yet, see tripStore. */
  arriveBy?: string;
  /** A short question when the destination is missing or ambiguous. */
  clarify?: string;
  /** 2–3 likely destinations to offer with `clarify`. */
  clarifyOptions?: string[];
  /** Intermediate stops, in order ("via Deccan", "pehle X phir Y"); at most 3. */
  stops?: string[];
  /**
   * 'bookRide': "book an auto cheapest to Talegaon" → compare ride apps and hand off
   * (no route planning). Absent = plan a route.
   */
  intent?: 'bookRide';
  /** For bookRide: auto / bike (taxi) / cab. */
  /** `any`: no vehicle named ("cheapest ride"): every class is compared. */
  rideClass?: 'auto' | 'bike' | 'cab' | 'any';
  /** Which parser produced it ('keywords' = the offline fallback). */
  source: 'llm' | 'keywords';
}

/** What the parser may know besides the text. */
export interface AiContext {
  /** Saved place labels and names ("Home", "Kothrud"); no coordinates. */
  savedPlaces: { label: string; name?: string }[];
  /** Neighbourhood the user is in, if known. */
  area?: string;
  /** "Learn from my trips": off → the server keeps only token counts. */
  learnFromTrips: boolean;
}

/** A routing mode group that can fail on its own. */
export type RouteSource = 'transit' | 'road' | 'bike' | 'walk';

/** Something the Routes screen should tell the user about the results. */
export type RouteNotice =
  /** No bus or metro option right now (late night, or outside coverage). */
  | { kind: 'transitUnavailable' }
  /** Metro isn't running at this hour; transit options are buses only. */
  | { kind: 'metroClosed' }
  /** Some modes failed; the rest are shown. */
  | { kind: 'partialFailure'; failed: RouteSource[] }
  /** Multi-stop: no bus / metro / auto option for one segment (direct road routes still shown). */
  | { kind: 'segmentFailed'; from: string; to: string };

export interface RoutesResult {
  /**
   * Ranked for the requested priority. Each route carries scores for every
   * priority, so callers can re-rank locally with `rankRoutes`.
   */
  routes: RankedRoute[];
  notices: RouteNotice[];
  /** When every Google response was in (epoch ms); null when served from cache. */
  googleAt?: number | null;
}

// ---- Services ----

export interface RoutingService {
  getRoutes(
    from: Place | LatLng,
    to: Place,
    opts: {
      priority: Priority;
      vehicles: Record<Vehicle, boolean>;
      /** Departure time (default: now). */
      departAt?: Date;
      signal?: AbortSignal;
      /** Saved car / scooty: own-vehicle routes costed and named from them. */
      ownVehicles?: Partial<Record<'car' | 'bike', OwnVehicleProfile>>;
      /** Intermediate stops, in order (at most 3). */
      stops?: Place[];
      /** Name of the origin, for "No route found from <origin> to <stop>". */
      fromName?: string;
    },
  ): Promise<RoutesResult>;
  /** The 3 cards on Home: top pick, cheapest, fastest. */
  getPreview(from: Place | LatLng, to: Place): Promise<Route[]>;
  searchPlaces(query: string): Promise<Place[]>;
  /** Best match for a free-text name ("Pune Station", "College"), or null. */
  geocode(name: string): Promise<Place | null>;
}

export interface HistoryService {
  getTrips(): Promise<Trip[]>;
  getMonthlyStats(): Promise<MonthlyStats>;
  /** Deletes the user's trips, route requests and choices. */
  clearHistory(): Promise<void>;
}

/** What the user did with a shown route option (ranker label strength differs). */
export type ChoiceAction = 'expand' | 'book' | 'ticket' | 'start';

/** One ranked result the user was shown. */
export interface RouteRequestLog {
  /** Client-generated UUID, so choices can reference it before the insert lands. */
  id: string;
  at: Date;
  from: { name: string; location: LatLng };
  to: { name: string; location: LatLng };
  /** Intermediate stops in order (empty without stops). */
  stops: { name: string; placeId: string; location: LatLng }[];
  priority: Priority;
  routes: RankedRoute[];
}

/** A perf_timings row (ISO timestamps): tap → Google → merged + ranked → rendered. */
export interface PerfTimingLog {
  /** First search since the app started. */
  cold: boolean;
  t_tap: string;
  /** Null when the routes came from the routing cache (no Google calls). */
  t_google: string | null;
  t_ranked: string;
  t_rendered: string;
  device: string;
  os: string;
  app_version: string;
}

/** A bus_eta_predictions row: what one bus leg's ETA said when its route was started. */
export interface BusEtaPredictionLog {
  requestId: string;
  /** Null when the trip wasn't stored (signed out). */
  tripId: string | null;
  /** Position of the bus leg in the route's legs. */
  legIndex: number;
  at: Date;
  leg: BusLeg;
  eta: BusEta;
}

export interface StartTripLog {
  /** Null when the request wasn't logged ("Learn from my trips" off). */
  requestId: string | null;
  at: Date;
  from: string;
  to: string;
  route: Route;
  /** Cab estimate for the same trip ("saved vs cab"), when known. */
  cabEquivalentInr: number | null;
}

/**
 * Route requests, choices and trips (History + ML ranker training data).
 * Fire-and-forget: methods never throw and never block the UI. Writes are
 * queued on the device until the server has them (they survive restarts).
 */
export interface TripLogService {
  logRequest(request: RouteRequestLog): void;
  logChoice(choice: {
    requestId: string;
    route: RankedRoute;
    /** Ranking the user was looking at (may differ from the request's). */
    priority: Priority;
    action: ChoiceAction;
  }): void;
  /** Returns the trip's id (for its trip_tracks row), null when nothing is stored. */
  startTrip(trip: StartTripLog): string | null;
  /** The bus ETAs shown for the started route (after its trip: same queue, FK holds). */
  logBusEtaPredictions(predictions: BusEtaPredictionLog[]): void;
  /** Ground truth of a navigated trip, written once when it ends (same queue: survives no signal). */
  logTripTrack(track: TripTrackRow): void;
  /** One route search's timings (perf_timings). */
  logPerfTiming(timing: PerfTimingLog): void;
  /** Called whenever a trip lands on the server (possibly after a retry). Returns unsubscribe. */
  onTripStored(listener: () => void): () => void;
  /** Drops queued writes not yet sent (before "Clear my trip history"). */
  clearPending(): void;
}

/** `profiles.research_consent`: share GPS tracks of navigated trips for research. */
export interface ResearchConsentService {
  /** Throws when offline or signed out. */
  get(): Promise<boolean>;
  set(consent: boolean): Promise<void>;
}

export interface AiService {
  /** Null when nothing usable was understood. */
  /** `signal` aborts the request (the LLM-backed service then falls back to keywords). */
  parseQuery(
    text: string,
    context: AiContext,
    opts?: { signal?: AbortSignal },
  ): Promise<AiQuery | null>;
}

/** Server copy of the saved places (Supabase `saved_places`). */
export interface SavedPlacesService {
  /** The signed-in user's places. Throws when offline or signed out. */
  list(): Promise<SavedPlace[]>;
  /** Insert or replace the place for `label`. */
  save(label: string, place: Place): Promise<void>;
  remove(label: string): Promise<void>;
}

export interface PreferencesService {
  get(): Promise<Preferences>;
  update(patch: Partial<Preferences>): Promise<Preferences>;
}

export type LocationPermission = 'granted' | 'denied';

/** Why a fresh fix failed: no permission (`canAskAgain` false → only Settings helps), or no fix in time. */
export class LocationFixError extends Error {
  constructor(
    readonly reason: 'denied' | 'timeout' | 'unavailable',
    readonly canAskAgain = true,
  ) {
    super(reason);
    this.name = 'LocationFixError';
  }
}

export interface LocationFix {
  position: LatLng;
  /** Radius of uncertainty in metres, when the OS reports it. */
  accuracyM: number | null;
}

/** A GPS fix for navigation (speed m/s, heading degrees; null when unknown). */
export interface NavigationFix {
  lat: number;
  lng: number;
  accuracy: number | null;
  speed: number | null;
  heading: number | null;
  /** ms since epoch. */
  t: number;
}

/** `precise` on foot / on the road, `saver` while riding (less GPS, longer interval). */
export type FixMode = 'precise' | 'saver';

export interface LocationService {
  requestPermission(): Promise<LocationPermission>;
  /**
   * A fresh, high-accuracy fix (never the cached last position). Asks for
   * permission if needed. Rejects with LocationFixError.
   */
  currentFix(opts: {
    timeoutMs: number;
    /** False: never show a permission or location-settings dialog (lock screen). Default true. */
    prompt?: boolean;
  }): Promise<LocationFix>;
  /** Returns an unsubscribe function. */
  watch(cb: (pos: LatLng) => void): () => void;
  /** Foreground fixes with speed / heading for navigation. Returns an unsubscribe function. */
  watchFixes(mode: FixMode, cb: (fix: NavigationFix) => void): () => void;
  /** Neighbourhood name for "You · {area}", or null when unknown. */
  areaName(pos: LatLng): Promise<string | null>;
}

export interface PlaceSuggestion {
  placeId: string;
  /** "Pune Railway Station" */
  primary: string;
  /** "Agarkar Nagar, Pune, Maharashtra" */
  secondary?: string;
}

/** Place search (Google Places API (New) when a key is configured). */
export interface PlacesService {
  /**
   * Suggestions for a partial query. `sessionToken` groups the keystrokes of
   * one search with the final `details` call into a single billed session.
   */
  autocomplete(
    input: string,
    opts: { sessionToken: string; near?: LatLng; signal?: AbortSignal },
  ): Promise<PlaceSuggestion[]>;
  /** Coordinates and name for a picked suggestion (ends the session). */
  details(placeId: string, opts: { sessionToken: string; signal?: AbortSignal }): Promise<Place>;
  /**
   * Readable name for a point ("Vishwananda Apartment, Nehru Nagar"): a
   * building or street plus the neighbourhood, never a nearby business.
   * `placeId` is the geocode result's id, when there is one.
   */
  reverseGeocode(at: LatLng, opts?: { signal?: AbortSignal }): Promise<ReverseGeocodeResult>;
}

/** One photo's author, to be shown (and linked) with the photo. */
export interface PhotoAuthor {
  displayName: string;
  uri?: string;
}

/** A Places photo reference; its image URL is fetched separately (Place Photos). */
export interface PlacePhotoRef {
  /** "places/<id>/photos/<ref>" */
  name: string;
  authors: PhotoAuthor[];
}

/** "About this place": Place Details fields. Absent fields stay undefined (rows hidden). */
export interface PlaceInfo {
  id: string;
  name?: string;
  address?: string;
  rating?: number;
  userRatingCount?: number;
  hours?: {
    openNow?: boolean;
    /** Monday first: "Monday: 9:00 AM – 9:00 PM". */
    weekdayDescriptions: string[];
  };
  phone?: string;
  website?: string;
  /** At most 2. */
  photos: PlacePhotoRef[];
  googleMapsUri?: string;
}

/**
 * Place Details for the "About this place" sheet. Fetched only when the sheet opens and
 * cached in memory for the app session (Google Maps Platform terms: nothing persisted).
 */
export interface PlaceInfoService {
  info(placeId: string, opts?: { signal?: AbortSignal }): Promise<PlaceInfo>;
  /** A short-lived image URL for a photo (Place Photos, ~800 px wide). */
  photoUrl(photo: PlacePhotoRef, opts?: { signal?: AbortSignal }): Promise<string>;
}

export interface ReverseGeocodeResult {
  /** Building / street + neighbourhood; falls back to the neighbourhood, then "Pinned location". */
  name: string;
  placeId: string | null;
}

export interface WalkingRoute {
  distanceMeters: number;
  durationSec: number;
  path: LatLng[];
  /** Main roads, e.g. "Service Rd and Old Mumbai Hwy". */
  via?: string;
  /** Provider warnings, e.g. "This route may be missing sidewalks". */
  warnings: string[];
  /** Turn-by-turn steps of the chosen route (navigation). */
  steps?: LegStep[];
  safety: {
    /** Picked with night-time rules (20:00–06:00 local). */
    night: boolean;
    /** Seconds slower than the fastest alternative (0 = it is the fastest). */
    extraSec: number;
    /** Why this route was chosen, for the UI. */
    notes: string[];
  };
}

/** Turn-by-turn geometry (Google Routes API when a key is configured). */
export interface DirectionsService {
  /** The safest sensible walking route at time `at` (default: now). */
  walking(
    from: LatLng,
    to: LatLng,
    opts?: { signal?: AbortSignal; at?: Date },
  ): Promise<WalkingRoute>;
  /**
   * Road geometry for an estimated auto leg (step-level, high quality).
   * Rejects when no route is found.
   */
  driving(from: LatLng, to: LatLng, opts?: { signal?: AbortSignal }): Promise<LatLng[]>;
}

/** An area to route around: crime reports, unlit stretches, closures… */
export interface UnsafeZone {
  center: LatLng;
  radiusM: number;
  /** Only avoided at night (e.g. unlit or deserted after dark). */
  nightOnly: boolean;
  reason: string;
}

/** Safety data for routing. TODO(safety): backend-fed (reports, lighting, closures). */
export interface SafetyService {
  unsafeZones(near: LatLng): Promise<UnsafeZone[]>;
}

export const MODES: readonly Mode[] = [
  'walk',
  'metro',
  'bus',
  'auto',
  'cab',
  'bike',
  'cycle',
  'train',
];

export const modeNames: Record<Mode, string> = {
  walk: 'Walk',
  metro: 'Metro',
  bus: 'Bus',
  auto: 'Auto',
  cab: 'Cab',
  bike: 'Bike',
  cycle: 'Cycle',
  train: 'Train',
};

export const PRIORITIES: readonly Priority[] = ['fastest', 'cheapest', 'walking', 'transfers'];

export const priorityLabels: Record<Priority, string> = {
  fastest: 'Fastest',
  cheapest: 'Cheapest',
  walking: 'Least walking',
  transfers: 'Fewest transfers',
};

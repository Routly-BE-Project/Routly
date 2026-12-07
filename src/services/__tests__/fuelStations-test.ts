import { describe, expect, it } from '@jest/globals';

import {
  addStations,
  fallbackKinds,
  fuelKindOf,
  kindsForVehicles,
  MAX_TILES,
  mergeStations,
  nearestStations,
  priceText,
  tileCacheKey,
  tilesForRegion,
  toStation,
  type FuelStation,
  type GooglePlace,
} from '../fuelStations';
import {
  createGoogleFuelStationService,
  type GooglePostFn,
} from '../google/googleFuelStationService';

const center = { latitude: 18.5074, longitude: 73.8077 };
/** One ~2.2 km grid square around `center`. */
const [tile] = tilesForRegion({ ...center, latitudeDelta: 0.005, longitudeDelta: 0.005 });
const region = (latitudeDelta: number) => ({
  ...center,
  latitudeDelta,
  longitudeDelta: latitudeDelta,
});
const near = (dLat: number) => ({ latitude: center.latitude + dLat, longitude: center.longitude });

const place = (id: string, extra: Partial<GooglePlace> = {}): GooglePlace => ({
  id,
  displayName: { text: id },
  location: near(0.001),
  types: ['gas_station'],
  ...extra,
});

const station = (id: string, extra: Partial<FuelStation> = {}): FuelStation => ({
  id,
  name: id,
  location: near(0.001),
  kinds: [],
  verified: false,
  prices: [],
  evConnectors: [],
  ...extra,
});

describe('fuel type filter', () => {
  it('maps Google fuel types to petrol / diesel / CNG', () => {
    expect(fuelKindOf('REGULAR_UNLEADED')).toBe('petrol');
    expect(fuelKindOf('PREMIUM')).toBe('petrol');
    expect(fuelKindOf('SP95_E10')).toBe('petrol');
    expect(fuelKindOf('DIESEL')).toBe('diesel');
    expect(fuelKindOf('TRUCK_DIESEL')).toBe('diesel');
    expect(fuelKindOf('METHANE')).toBe('cng');
    expect(fuelKindOf('LPG')).toBeNull();
    expect(fuelKindOf('E85')).toBeNull();
    expect(fuelKindOf(undefined)).toBeNull();
  });

  it('fuelOptions → verified kinds with ₹ prices', () => {
    const s = toStation(
      place('a', {
        fuelOptions: {
          fuelPrices: [
            {
              type: 'REGULAR_UNLEADED',
              price: { currencyCode: 'INR', units: '106', nanos: 310000000 },
            },
            { type: 'DIESEL', price: { currencyCode: 'INR', units: '92', nanos: 0 } },
          ],
        },
      }),
    );
    expect(s).toMatchObject({ kinds: ['petrol', 'diesel'], verified: true });
    expect(s?.prices).toEqual([
      { kind: 'petrol', text: '₹106.31' },
      { kind: 'diesel', text: '₹92.00' },
    ]);
  });

  it('no fuelOptions (common in India) → no confirmed kinds', () => {
    expect(toStation(place('b'))).toMatchObject({ kinds: [], verified: false });
  });

  it('EV charging stations are EV with connectors', () => {
    const s = toStation(
      place('ev', {
        types: ['electric_vehicle_charging_station'],
        evChargeOptions: {
          connectorCount: 2,
          connectorAggregation: [
            {
              type: 'EV_CONNECTOR_TYPE_CCS_COMBO_2',
              maxChargeRateKw: 60,
              count: 2,
              availableCount: 1,
            },
          ],
        },
      }),
    );
    expect(s).toMatchObject({ kinds: ['ev'], verified: true, evConnectorCount: 2 });
    expect(s?.evConnectors).toEqual([{ type: 'CCS2', count: 2, maxKw: 60, available: 1 }]);
  });

  it('drops places without an id or location', () => {
    expect(toStation({ id: 'x' })).toBeNull();
    expect(toStation({ location: center })).toBeNull();
  });

  it('only stations offering a selected kind are shown, nearest first', () => {
    const merged = mergeStations(
      ['cng'],
      [
        station('petrolOnly', { kinds: ['petrol'], verified: true }),
        station('farCng', { kinds: ['cng', 'petrol'], verified: true, location: near(0.02) }),
        station('nearCng', { kinds: ['cng'], verified: true, location: near(0.002) }),
      ],
      [],
      center,
    );
    expect(merged.map((s) => s.id)).toEqual(['nearCng', 'farCng']);
    // Kinds are narrowed to what was asked for.
    expect(merged[1]?.kinds).toEqual(['cng']);
  });

  it('priceText ignores empty or zero prices', () => {
    expect(priceText(undefined)).toBeNull();
    expect(priceText({ currencyCode: 'INR', units: '0' })).toBeNull();
    expect(priceText({ currencyCode: 'USD', units: '3', nanos: 500000000 })).toBe('3.50 USD');
  });
});

describe('text-search fallback', () => {
  it('needed for each selected fuel no station confirms; never for EV', () => {
    const nearby = [station('p', { kinds: ['petrol'], verified: true }), station('u')];
    expect(fallbackKinds(['petrol', 'cng', 'ev'], nearby)).toEqual(['cng']);
    expect(fallbackKinds(['petrol', 'diesel'], [station('u')])).toEqual(['petrol', 'diesel']);
    expect(fallbackKinds(['ev'], [])).toEqual([]);
  });

  it('text-search hits are added as unverified; confirmed stations stay verified', () => {
    const merged = mergeStations(
      ['petrol', 'cng'],
      [station('verified', { kinds: ['petrol'], verified: true }), station('unknown')],
      [
        {
          kind: 'cng',
          stations: [station('unknown'), station('cngOnly', { location: near(0.003) })],
        },
      ],
      center,
    );
    const byId = Object.fromEntries(merged.map((s) => [s.id, s]));
    expect(byId.verified).toMatchObject({ kinds: ['petrol'], verified: true });
    expect(byId.unknown).toMatchObject({ kinds: ['cng'], verified: false });
    expect(byId.cngOnly).toMatchObject({ kinds: ['cng'], verified: false });
  });

  it('a nearby station with no confirmed fuel and no text-search hit is not shown', () => {
    expect(mergeStations(['petrol'], [station('unknown')], [], center)).toEqual([]);
  });
});

describe('fuel station service', () => {
  const fakeGoogle = (responses: Record<string, GooglePlace[]>) => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const request: GooglePostFn = async <T>(url: string, opts: { body?: unknown }) => {
      const body = opts.body as Record<string, unknown>;
      calls.push({ url, body });
      const key = url.endsWith('searchNearby') ? 'nearby' : String(body.textQuery);
      return { places: responses[key] ?? [] } as T;
    };
    return { calls, request };
  };

  it('India case: nearby has no fuelOptions → one text search per fuel, marked unverified', async () => {
    const { calls, request } = fakeGoogle({
      nearby: [place('hp'), place('ev1', { types: ['electric_vehicle_charging_station'] })],
      'CNG station': [place('mngl', { location: near(0.004) })],
    });
    const service = createGoogleFuelStationService(request);
    const result = await service.searchTile(tile!, ['cng', 'ev']);
    expect(calls.map((c) => c.body.textQuery ?? 'nearby')).toEqual(['nearby', 'CNG station']);
    expect(calls[0]?.body.includedTypes).toEqual([
      'gas_station',
      'electric_vehicle_charging_station',
    ]);
    expect(result.map((s) => s.id).sort()).toEqual(['ev1', 'mngl']);
    expect(result.find((s) => s.id === 'mngl')).toMatchObject({ kinds: ['cng'], verified: false });
  });

  it('searches cover the whole square: circle to its corners, text search inside it', async () => {
    const { calls, request } = fakeGoogle({});
    await createGoogleFuelStationService(request).searchTile(tile!, ['petrol']);
    const circle = (calls[0]?.body.locationRestriction as { circle: { radius: number } }).circle;
    expect(circle.radius).toBe(tile!.radiusM);
    expect(calls[1]?.body.locationRestriction).toEqual({
      rectangle: { low: tile!.low, high: tile!.high },
    });
  });

  it('confirmed fuel → no text search', async () => {
    const { calls, request } = fakeGoogle({
      nearby: [place('shell', { fuelOptions: { fuelPrices: [{ type: 'DIESEL' }] } })],
    });
    await createGoogleFuelStationService(request).searchTile(tile!, ['diesel']);
    expect(calls).toHaveLength(1);
  });

  it('a square is searched once per selection; repeats come from the cache', async () => {
    const { calls, request } = fakeGoogle({});
    const service = createGoogleFuelStationService(request);
    expect(service.cached(tile!, ['ev'])).toBeUndefined();
    // Two at once (two map moves): one network search.
    await Promise.all([service.searchTile(tile!, ['ev']), service.searchTile(tile!, ['ev'])]);
    expect(calls).toHaveLength(1);
    expect(service.cached(tile!, ['ev'])).toEqual([]);
    await service.searchTile(tile!, ['ev']);
    expect(calls).toHaveLength(1);
    await service.searchTile(tile!, ['ev', 'petrol']);
    expect(calls.length).toBeGreaterThan(1);
  });

  it('a failed square is not cached (the next move retries it)', async () => {
    let fail = true;
    const request: GooglePostFn = async <T>() => {
      if (fail) throw new Error('offline');
      return { places: [] } as T;
    };
    const service = createGoogleFuelStationService(request);
    await expect(service.searchTile(tile!, ['ev'])).rejects.toThrow('offline');
    fail = false;
    expect(await service.searchTile(tile!, ['ev'])).toEqual([]);
  });

  it('nothing selected → no calls', async () => {
    const { calls, request } = fakeGoogle({});
    expect(await createGoogleFuelStationService(request).searchTile(tile!, [])).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe('search grid', () => {
  it('zoomed in: small squares (every pump); zoomed out: bigger squares, same count cap', () => {
    const close = tilesForRegion(region(0.03));
    expect(close[0]?.key.startsWith('0.02:')).toBe(true);
    const city = tilesForRegion(region(0.25));
    expect(city.length).toBeLessThanOrEqual(MAX_TILES);
    expect(Number(city[0]?.key.split(':')[0])).toBeGreaterThan(0.02);
  });

  it('the squares cover the whole visible map', () => {
    const r = region(0.12);
    const tiles = tilesForRegion(r);
    const covered = (lat: number, lng: number) =>
      tiles.some(
        (t) =>
          lat >= t.low.latitude &&
          lat <= t.high.latitude &&
          lng >= t.low.longitude &&
          lng <= t.high.longitude,
      );
    for (const dLat of [-0.06, 0, 0.06]) {
      for (const dLng of [-0.06, 0, 0.06]) {
        expect(covered(r.latitude + dLat, r.longitude + dLng)).toBe(true);
      }
    }
  });

  it('fixed grid: a small pan reuses the same squares (cache hits)', () => {
    const a = tilesForRegion(region(0.01)).map((t) => t.key);
    const b = tilesForRegion({ ...region(0.01), latitude: center.latitude + 0.0005 }).map(
      (t) => t.key,
    );
    expect(b.filter((k) => a.includes(k)).length).toBeGreaterThan(0);
    expect(tileCacheKey(tile!, ['ev', 'cng'])).toBe(tileCacheKey(tile!, ['cng', 'ev']));
  });

  it('beyond the largest grid: only the squares nearest the centre', () => {
    expect(tilesForRegion(region(5))).toHaveLength(MAX_TILES);
  });
});

describe('stations on the map', () => {
  const st = (id: string, kinds: FuelStation['kinds'], verified: boolean, dLat = 0) =>
    ({
      id,
      name: id,
      location: near(dLat),
      kinds,
      verified,
      prices: [],
      evConnectors: [],
    }) as FuelStation;

  it('merging squares keeps one marker per station and combines kinds', () => {
    const all = new Map<string, FuelStation>();
    addStations(all, [st('a', ['petrol'], true)]);
    addStations(all, [st('a', ['cng'], false), st('b', ['petrol'], false)]);
    expect([...all.keys()]).toEqual(['a', 'b']);
    expect(all.get('a')).toMatchObject({ kinds: ['petrol', 'cng'], verified: false });
  });

  it('caps markers to the nearest ones', () => {
    const list = [st('far', ['ev'], true, 0.2), st('near', ['ev'], true, 0.001)];
    expect(nearestStations(list, center, 1).map((s) => s.id)).toEqual(['near']);
    expect(nearestStations(list, center, 5)).toHaveLength(2);
  });
});

describe('preselection', () => {
  it('saved vehicle fuel → chips (petrol when none)', () => {
    expect(kindsForVehicles([])).toEqual(['petrol']);
    expect(kindsForVehicles(['electric'])).toEqual(['ev']);
    expect(kindsForVehicles(['cng', 'petrol'])).toEqual(['petrol', 'cng']);
  });
});

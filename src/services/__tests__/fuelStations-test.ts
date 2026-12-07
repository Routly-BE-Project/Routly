import { describe, expect, it } from '@jest/globals';

import {
  fallbackKinds,
  fuelKindOf,
  kindsForVehicles,
  mergeStations,
  priceText,
  searchCacheKey,
  toStation,
  type FuelStation,
  type GooglePlace,
} from '../fuelStations';
import {
  createGoogleFuelStationService,
  type GooglePostFn,
} from '../google/googleFuelStationService';

const center = { latitude: 18.5074, longitude: 73.8077 };
/** The middle of a ~550 m cache-grid cell. */
const cellMid = { latitude: 18.505, longitude: 73.805 };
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
    const result = await service.search(center, ['cng', 'ev']);
    expect(calls.map((c) => c.body.textQuery ?? 'nearby')).toEqual(['nearby', 'CNG station']);
    expect(calls[0]?.body.includedTypes).toEqual([
      'gas_station',
      'electric_vehicle_charging_station',
    ]);
    expect(result.map((s) => [s.id, s.kinds, s.verified])).toEqual([
      ['ev1', ['ev'], true],
      ['mngl', ['cng'], false],
    ]);
  });

  it('confirmed fuel → no text search', async () => {
    const { calls, request } = fakeGoogle({
      nearby: [place('shell', { fuelOptions: { fuelPrices: [{ type: 'DIESEL' }] } })],
    });
    await createGoogleFuelStationService(request).search(center, ['diesel']);
    expect(calls).toHaveLength(1);
  });

  it('drops far-away text-search hits (location bias only)', async () => {
    const { request } = fakeGoogle({ 'petrol pump': [place('far', { location: near(0.1) })] });
    expect(await createGoogleFuelStationService(request).search(center, ['petrol'])).toEqual([]);
  });

  it('caches per area and selection for the session', async () => {
    const { calls, request } = fakeGoogle({});
    const service = createGoogleFuelStationService(request);
    await service.search(cellMid, ['ev']);
    // ~110 m away: same grid cell.
    await service.search({ ...cellMid, latitude: cellMid.latitude + 0.001 }, ['ev']);
    expect(calls).toHaveLength(1);
    await service.search(cellMid, ['ev', 'petrol']);
    expect(calls.length).toBeGreaterThan(1);
  });

  it('nothing selected → no calls', async () => {
    const { calls, request } = fakeGoogle({});
    expect(await createGoogleFuelStationService(request).search(center, [])).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe('preselection and cache keys', () => {
  it('saved vehicle fuel → chips (petrol when none)', () => {
    expect(kindsForVehicles([])).toEqual(['petrol']);
    expect(kindsForVehicles(['electric'])).toEqual(['ev']);
    expect(kindsForVehicles(['cng', 'petrol'])).toEqual(['petrol', 'cng']);
  });

  it('cache key ignores selection order and tiny moves', () => {
    expect(searchCacheKey(cellMid, ['ev', 'cng'])).toBe(
      searchCacheKey({ ...cellMid, latitude: cellMid.latitude + 0.0005 }, ['cng', 'ev']),
    );
  });
});

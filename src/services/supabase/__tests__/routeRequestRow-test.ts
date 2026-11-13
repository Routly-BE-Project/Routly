/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

/* eslint-disable import/first -- after the mock above */
import type { RouteRequestLog } from '../../types';
import { insertWithStopsFallback, routeRequestRow } from '../supabaseTripLogService';
/* eslint-enable import/first */

const base: RouteRequestLog = {
  id: '00000000-0000-4000-8000-000000000001',
  at: new Date('2026-11-13T04:30:00.000Z'),
  from: { name: 'Kothrud', location: { latitude: 18.507412, longitude: 73.807654 } },
  to: { name: 'Swargate', location: { latitude: 18.50186, longitude: 73.86353 } },
  stops: [],
  priority: 'fastest',
  routes: [],
};

describe('route_requests payload', () => {
  it('writes stops as [] when there are none', () => {
    expect(routeRequestRow(base).stops).toEqual([]);
  });

  it('writes each stop in order: name, place_id, lat/lng (4 dp), order from 1', () => {
    const row = routeRequestRow({
      ...base,
      stops: [
        {
          name: 'Deccan',
          placeId: 'ChIJ_deccan',
          location: { latitude: 18.516726, longitude: 73.841461 },
        },
        {
          name: 'Shivajinagar',
          placeId: 'ChIJ_shivaji',
          location: { latitude: 18.53087, longitude: 73.84745 },
        },
      ],
    });
    expect(row.stops).toEqual([
      { name: 'Deccan', place_id: 'ChIJ_deccan', lat: 18.5167, lng: 73.8415, order: 1 },
      { name: 'Shivajinagar', place_id: 'ChIJ_shivaji', lat: 18.5309, lng: 73.8475, order: 2 },
    ]);
    expect(row.to_name).toBe('Swargate');
  });
});

describe('before the stops migration is applied', () => {
  it('retries a route_requests insert without stops when the column is unknown', async () => {
    const insert = jest.fn(async (row: Record<string, unknown>) =>
      'stops' in row
        ? {
            error: {
              code: 'PGRST204',
              message: "Could not find the 'stops' column of 'route_requests' in the schema cache",
            },
          }
        : { error: null },
    );
    const res = await insertWithStopsFallback(insert, 'route_requests', { id: 'x', stops: [] });
    expect(res.error).toBeNull();
    expect(insert).toHaveBeenCalledTimes(2);
    expect(insert.mock.calls[1]?.[0]).toEqual({ id: 'x' });
  });

  it('sends once once the column exists, and leaves other errors alone', async () => {
    const ok = jest.fn(async () => ({ error: null }));
    await insertWithStopsFallback(ok, 'route_requests', { id: 'x', stops: [] });
    expect(ok).toHaveBeenCalledTimes(1);

    const denied = jest.fn(async () => ({ error: { code: '42501', message: 'denied' } }));
    const res = await insertWithStopsFallback(denied, 'route_requests', { id: 'x', stops: [] });
    expect(res.error?.code).toBe('42501');
    expect(denied).toHaveBeenCalledTimes(1);
  });
});

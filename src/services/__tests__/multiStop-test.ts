import { describe, expect, it, jest } from '@jest/globals';

import {
  combineSegments,
  leaveAt,
  multiStopConfig,
  nextSegmentStart,
  planMultiStop,
  SegmentFailedError,
  shownLimit,
  splitSegments,
  type MultiStopDeps,
  type PlannedSegment,
  type Unscored,
} from '../multiStop';
import { rankRoutes } from '../ranking';
import type { Leg, Place, Route } from '../types';

const T0 = new Date('2026-11-13T04:30:00.000Z'); // 10:00 IST
const min = (n: number) => n * 60_000;
const at = (offsetMin: number) => new Date(T0.getTime() + min(offsetMin));

const place = (name: string, lat = 18.5): Place => ({
  id: `ChIJ_${name}`,
  name,
  location: { latitude: lat, longitude: 73.8 },
});
const A = place('Home', 18.5);
const S1 = place('Deccan', 18.51);
const S2 = place('Shivajinagar', 18.52);
const S3 = place('Kothrud', 18.53);
const B = place('Swargate', 18.54);

type Option = PlannedSegment['options'][number];

/** A go-any-time option (road / walk): no scheduled departure. */
const flexible = (id: string, durationMin: number, extra: Partial<Option> = {}): Option => ({
  id,
  source: 'google',
  name: id,
  mapKey: id,
  durationMin,
  costInr: 0,
  walkingKm: 0,
  transfers: 0,
  traffic: 'Light',
  legs: [{ mode: 'cab', label: id, durationMin } as Leg],
  ...extra,
});

/** A scheduled ride: walk `walkMin`, then a bus leaving at `departs`; durationMin counts from planning. */
const scheduled = (
  id: string,
  plannedAt: Date,
  departs: Date,
  rideMin: number,
  walkMin = 0,
  extra: Partial<Option> = {},
): Option => {
  const legs: Leg[] = [
    ...(walkMin ? [{ mode: 'walk', label: 'Walk', durationMin: walkMin } as Leg] : []),
    { mode: 'bus', label: 'Bus', durationMin: rideMin, departureAt: departs.toISOString() } as Leg,
  ];
  const arrive = departs.getTime() + min(rideMin);
  return {
    ...flexible(id, Math.round((arrive - plannedAt.getTime()) / 60_000)),
    mapKey: 'bus',
    legs,
    ...extra,
  };
};

const seg = (to: Place, plannedAt: Date, options: Option[]): PlannedSegment => ({
  to: { name: to.name, location: to.location },
  plannedAt,
  options,
});

describe('splitSegments', () => {
  it.each([
    [0, [], [['Home', 'Swargate']]],
    [
      1,
      [S1],
      [
        ['Home', 'Deccan'],
        ['Deccan', 'Swargate'],
      ],
    ],
    [
      2,
      [S1, S2],
      [
        ['Home', 'Deccan'],
        ['Deccan', 'Shivajinagar'],
        ['Shivajinagar', 'Swargate'],
      ],
    ],
    [
      3,
      [S1, S2, S3],
      [
        ['Home', 'Deccan'],
        ['Deccan', 'Shivajinagar'],
        ['Shivajinagar', 'Kothrud'],
        ['Kothrud', 'Swargate'],
      ],
    ],
  ])('%i stops → %#: A→S1, S1→S2, …, Sn→B', (_, stops, expected) => {
    const segments = splitSegments(A, stops as Place[], B);
    expect(segments.map((s) => [s.from.name, s.to.name])).toEqual(expected);
    expect(segments.map((s) => s.index)).toEqual(expected.map((_e, i) => i));
  });
});

describe('chaining', () => {
  it('a scheduled ride must be left for at its departure minus the walk before it', () => {
    const opt = scheduled('bus', T0, at(20), 15, 6);
    expect(leaveAt(opt)).toBe(at(14).getTime());
    expect(leaveAt(flexible('cab', 10))).toBeNull();
  });

  it('next segment departs at the earliest arrival + 5 min', () => {
    const next = nextSegmentStart([flexible('a', 30), flexible('b', 18), flexible('c', 25)], T0);
    expect(next).toEqual(at(18 + multiStopConfig.stopBufferMin));
  });

  it('applies the 5 min buffer: flexible next segment leaves arrival + 5', () => {
    const plannedAt2 = at(25);
    const [trip] = combineSegments(
      [seg(S1, T0, [flexible('cab', 20)]), seg(B, plannedAt2, [flexible('auto', 10)])],
      T0,
    );
    // 20 (seg 1) + 5 (buffer) + 10 (seg 2)
    expect(trip?.durationMin).toBe(35);
    expect(trip?.stops).toEqual([
      expect.objectContaining({ name: 'Deccan', afterLegIndex: 0, arriveAt: at(20).toISOString() }),
    ]);
  });

  it('discards a combination whose next ride leaves before arrival + 5 min', () => {
    const plannedAt2 = at(25);
    const combos = combineSegments(
      [
        seg(S1, T0, [flexible('fast', 20), flexible('slow', 40)]),
        // Bus leaves at +30: fine after "fast" (ready +25), impossible after "slow" (ready +45).
        seg(B, plannedAt2, [scheduled('bus', plannedAt2, at(30), 15)]),
      ],
      T0,
    );
    expect(combos.map((c) => c.id)).toEqual(['stops:fast|bus']);
  });

  it('adds the gap before a later scheduled ride as waiting time', () => {
    const plannedAt2 = at(25);
    const [trip] = combineSegments(
      [
        seg(S1, T0, [flexible('cab', 20)]),
        seg(B, plannedAt2, [scheduled('bus', plannedAt2, at(37), 15)]),
      ],
      T0,
    );
    // ready at +25, bus at +37 → 12 min wait; arrive +52.
    expect(trip?.stops?.[0]?.waitMin).toBe(12);
    expect(trip?.durationMin).toBe(52);
    expect(trip?.meta).toContain('12 min waiting');
  });
});

describe('combined metrics', () => {
  it('sums time, cost, walking and within-segment transfers (stops are not transfers)', () => {
    const plannedAt2 = at(35);
    const [trip] = combineSegments(
      [
        seg(S1, T0, [
          flexible('metro+bus', 30, {
            costInr: 30,
            walkingKm: 0.6,
            transfers: 1,
            traffic: 'Moderate',
          }),
        ]),
        seg(B, plannedAt2, [flexible('auto', 12, { costInr: 70, walkingKm: 0.2, transfers: 0 })]),
      ],
      T0,
    );
    expect(trip).toMatchObject({
      durationMin: 30 + 5 + 12,
      costInr: 100,
      walkingKm: 0.8,
      transfers: 1,
      traffic: 'Moderate',
    });
    expect(trip?.legs).toHaveLength(2);
  });

  it('prices each auto / cab segment separately (no merging)', () => {
    const [trip] = combineSegments(
      [
        seg(S1, T0, [flexible('cab', 15, { costInr: 180 })]),
        seg(S2, at(20), [flexible('auto', 10, { costInr: 60 })]),
        seg(B, at(35), [flexible('cab', 12, { costInr: 160 })]),
      ],
      T0,
    );
    expect(trip?.costInr).toBe(400);
    expect(trip?.stops).toHaveLength(2);
  });
});

describe('planMultiStop', () => {
  const vehicles = { car: false, bike: false, cycle: false };
  const scoredOption = (
    id: string,
    durationMin: number,
    costInr: number,
  ): Omit<Route, 'aiPick'> => ({
    ...(flexible(id, durationMin, { costInr }) as Unscored),
    score: { fastest: durationMin, cheapest: costInr, walking: 0, transfers: 0 },
  });

  it('keeps at most 3 options per segment and plans segments in order, chained', async () => {
    const calls: { to: string; at: Date }[] = [];
    const deps: MultiStopDeps = {
      planSegment: jest.fn<MultiStopDeps['planSegment']>(async (_from, to, when) => {
        calls.push({ to: to.name, at: when });
        return [10, 12, 14, 16, 18].map((d, i) => scoredOption(`opt${i}`, d, 100 - d));
      }),
      throughRoutes: async () => [],
    };
    const { routes } = await planMultiStop(
      {
        from: A,
        fromName: 'your location',
        stops: [S1, S2],
        to: B,
        at: T0,
        priority: 'fastest',
        vehicles,
      },
      deps,
    );
    expect(calls.map((c) => c.to)).toEqual(['Deccan', 'Shivajinagar', 'Swargate']);
    // Earliest kept arrival (10 min) + 5 min buffer.
    expect(calls[1]?.at).toEqual(at(15));
    expect(calls[2]?.at).toEqual(at(30));
    // 3 × 3 × 3 combinations, each segment's options from its top 3 only.
    expect(routes).toHaveLength(27);
    for (const r of routes) {
      for (const id of r.id.replace('stops:', '').split('|')) {
        expect(['opt0', 'opt1', 'opt2']).toContain(id);
      }
    }
  });

  it('feeds the existing ranking; 10 are shown', async () => {
    const deps: MultiStopDeps = {
      planSegment: async () => [10, 12, 14].map((d, i) => scoredOption(`o${i}`, d, 50)),
      throughRoutes: async () => [],
    };
    const { routes } = await planMultiStop(
      {
        from: A,
        fromName: 'your location',
        stops: [S1, S2],
        to: B,
        at: T0,
        priority: 'fastest',
        vehicles,
      },
      deps,
    );
    expect(routes.length).toBeGreaterThan(multiStopConfig.maxShown);
    const ranked = rankRoutes(routes as Route[], 'fastest', vehicles);
    expect(ranked[0]?.id).toBe('stops:o0|o0|o0');
    expect(shownLimit(routes, 8)).toBe(10);
    expect(shownLimit([{ stops: undefined }], 8)).toBe(8);
  });

  it('leaves own vehicles out of segments and drops an all-cab combo when a through cab exists', async () => {
    const deps: MultiStopDeps = {
      planSegment: async () => [
        scoredOption('cab', 10, 150),
        { ...scoredOption('car', 9, 40), vehicle: 'car' },
        scoredOption('transit-0', 25, 20),
      ],
      throughRoutes: async () => [
        { ...(flexible('through:cab', 18, { costInr: 220 }) as Unscored) },
      ],
    };
    const { routes } = await planMultiStop(
      {
        from: A,
        fromName: 'your location',
        stops: [S1],
        to: B,
        at: T0,
        priority: 'fastest',
        vehicles,
      },
      deps,
    );
    const ids = routes.map((r) => r.id).sort();
    expect(ids).toEqual(
      [
        'stops:cab|transit-0',
        'stops:transit-0|cab',
        'stops:transit-0|transit-0',
        'through:cab',
      ].sort(),
    );
  });

  it('names the segment that has no route when nothing else is left', async () => {
    const deps: MultiStopDeps = {
      planSegment: async (_f, to) =>
        to.name === 'Shivajinagar' ? [] : [scoredOption('bus', 10, 20)],
      throughRoutes: async () => [],
    };
    await expect(
      planMultiStop(
        {
          from: A,
          fromName: 'your location',
          stops: [S1, S2],
          to: B,
          at: T0,
          priority: 'fastest',
          vehicles,
        },
        deps,
      ),
    ).rejects.toThrow(new SegmentFailedError('Deccan', 'Shivajinagar'));
    await expect(
      planMultiStop(
        {
          from: A,
          fromName: 'your location',
          stops: [S1, S2],
          to: B,
          at: T0,
          priority: 'fastest',
          vehicles,
        },
        deps,
      ),
    ).rejects.toThrow('No route found from Deccan to Shivajinagar');
  });

  it('a failed first segment names the origin', async () => {
    const deps: MultiStopDeps = { planSegment: async () => [], throughRoutes: async () => [] };
    await expect(
      planMultiStop(
        {
          from: A.location,
          fromName: 'your location',
          stops: [S1],
          to: B,
          at: T0,
          priority: 'fastest',
          vehicles,
        },
        deps,
      ),
    ).rejects.toThrow('No route found from your location to Deccan');
  });

  it('with through routes left, a failed segment becomes a notice', async () => {
    const deps: MultiStopDeps = {
      planSegment: async () => [],
      throughRoutes: async () => [flexible('through:auto', 20, { costInr: 120 }) as Unscored],
    };
    const { routes, notices } = await planMultiStop(
      {
        from: A,
        fromName: 'your location',
        stops: [S1],
        to: B,
        at: T0,
        priority: 'fastest',
        vehicles,
      },
      deps,
    );
    expect(routes.map((r) => r.id)).toEqual(['through:auto']);
    expect(notices).toEqual([{ kind: 'segmentFailed', from: 'Home', to: 'Deccan' }]);
  });
});

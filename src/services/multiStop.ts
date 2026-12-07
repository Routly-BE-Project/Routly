import { rankRoutes } from './ranking';
import { scoreRoutes } from './scoring';
import type {
  LatLng,
  Place,
  Priority,
  Route,
  RouteDataSource,
  RouteNotice,
  RouteStop,
  TrafficLevel,
  Vehicle,
} from './types';

/** Multi-stop planning. The ranking formula is untouched: combined trips are just routes. */
export const multiStopConfig = {
  maxStops: 3,
  /** Options kept per segment (top by the existing ranking at the user's priority). */
  perSegment: 3,
  /** Time at each stop before the next segment can leave. */
  stopBufferMin: 5,
  /** Combined trips shown. */
  maxShown: 10,
} as const;

export type Unscored = Omit<Route, 'score'>;

/** How many routes to show: 10 for multi-stop trips, `base` otherwise. */
export const shownLimit = (routes: Pick<Route, 'stops'>[], base: number) =>
  routes.some((r) => r.stops?.length) ? multiStopConfig.maxShown : base;
type Scored = Omit<Route, 'aiPick'>;

export interface Segment<T> {
  /** 0-based: segment 0 is origin → first stop. */
  index: number;
  from: T;
  to: T;
}

/** A→S1, S1→S2, …, Sn→B (one segment A→B without stops). */
export function splitSegments<T>(from: T, stops: T[], to: T): Segment<T>[] {
  const points = [from, ...stops, to];
  return points.slice(1).map((p, i) => ({ index: i, from: points[i] as T, to: p }));
}

const MIN = 60_000;

/**
 * When this option must leave the segment's start: fixed for scheduled rides (the first leg
 * with a departure time, minus the legs before it), null for go-any-time options (road, walk).
 */
export function leaveAt(route: Pick<Route, 'legs'>): number | null {
  const i = route.legs.findIndex(
    (l) => l.departureAt && Number.isFinite(Date.parse(l.departureAt)),
  );
  if (i < 0) return null;
  const before = route.legs.slice(0, i).reduce((s, l) => s + l.durationMin, 0);
  return Date.parse(route.legs[i]!.departureAt!) - before * MIN;
}

/** Arrival of an option planned for `plannedAt` (its durationMin counts from then, waits included). */
export const arrivalOf = (route: Pick<Route, 'durationMin'>, plannedAt: Date) =>
  plannedAt.getTime() + route.durationMin * MIN;

export interface PlannedSegment {
  /** The stop this segment ends at (unused for the last one). */
  to: { name: string; location: LatLng };
  /** The departure time this segment was planned for. */
  plannedAt: Date;
  options: Pick<
    Route,
    | 'id'
    | 'source'
    | 'name'
    | 'mapKey'
    | 'durationMin'
    | 'costInr'
    | 'walkingKm'
    | 'transfers'
    | 'traffic'
    | 'legs'
  >[];
}

const TRAFFIC_ORDER: TrafficLevel[] = ['Light', 'Moderate', 'Heavy'];
const worse = (a: TrafficLevel, b: TrafficLevel) =>
  TRAFFIC_ORDER.indexOf(b) > TRAFFIC_ORDER.indexOf(a) ? b : a;

function product<T>(lists: T[][]): T[][] {
  return lists.reduce<T[][]>((acc, list) => acc.flatMap((c) => list.map((x) => [...c, x])), [[]]);
}

/** Next segment's departure: the earliest arrival among the kept options, plus the stop buffer. */
export function nextSegmentStart(
  options: Pick<Route, 'durationMin'>[],
  plannedAt: Date,
  bufferMin: number = multiStopConfig.stopBufferMin,
): Date {
  const earliest = Math.min(...options.map((o) => arrivalOf(o, plannedAt)));
  return new Date(earliest + bufferMin * MIN);
}

/**
 * Every feasible combination of one option per segment (Cartesian product, ≤ 3^4 = 81).
 * After each stop: +5 min buffer; a scheduled ride that leaves before then makes the combo
 * infeasible (dropped), a later one adds the gap as waiting time. Combined metrics: time =
 * door to door (segment times + waits + buffers), cost / walking / transfers = sums (stops
 * are not transfers; each auto / cab segment is its own fare).
 */
export function combineSegments(
  segments: PlannedSegment[],
  startAt: Date,
  bufferMin: number = multiStopConfig.stopBufferMin,
): Unscored[] {
  const first = segments[0];
  if (!first) return [];
  const out: Unscored[] = [];
  for (const combo of product(segments.map((s) => s.options))) {
    let arrive = arrivalOf(combo[0]!, first.plannedAt);
    const stops: RouteStop[] = [];
    let legCount = combo[0]!.legs.length;
    let feasible = true;
    for (let k = 1; k < combo.length; k++) {
      const seg = segments[k]!;
      const option = combo[k]!;
      const prevStop = segments[k - 1]!.to;
      const ready = arrive + bufferMin * MIN;
      const leave = leaveAt(option);
      let waitMin = 0;
      if (leave === null) {
        arrive = ready + option.durationMin * MIN;
      } else {
        if (leave < ready) {
          feasible = false;
          break;
        }
        waitMin = Math.round((leave - ready) / MIN);
        arrive = arrivalOf(option, seg.plannedAt);
      }
      stops.push({
        name: prevStop.name,
        location: prevStop.location,
        afterLegIndex: legCount - 1,
        arriveAt: new Date(ready - bufferMin * MIN).toISOString(),
        waitMin: waitMin || undefined,
      });
      legCount += option.legs.length;
    }
    if (!feasible) continue;

    const walkingKm = Math.round(combo.reduce((s, o) => s + o.walkingKm, 0) * 10) / 10;
    const transfers = combo.reduce((s, o) => s + o.transfers, 0);
    const waits = stops.reduce((s, x) => s + (x.waitMin ?? 0), 0);
    const source: RouteDataSource = combo.some((o) => o.source === 'routly_timetable')
      ? 'routly_timetable'
      : 'google';
    out.push({
      id: `stops:${combo.map((o) => o.id).join('|')}`,
      source,
      name: combo.map((o) => o.name).join(' → '),
      mapKey: combo.find((o) => o.mapKey !== 'walk')?.mapKey ?? combo[0]!.mapKey,
      durationMin: Math.max(1, Math.round((arrive - startAt.getTime()) / MIN)),
      costInr: combo.reduce((s, o) => s + o.costInr, 0),
      walkingKm,
      transfers,
      traffic: combo.reduce<TrafficLevel>((t, o) => worse(t, o.traffic), 'Light'),
      legs: combo.flatMap((o) => o.legs),
      stops,
      meta: [
        `${walkingKm} km walk`,
        `${transfers} transfer${transfers === 1 ? '' : 's'}`,
        `${stops.length} stop${stops.length === 1 ? '' : 's'}`,
        waits ? `${waits} min waiting` : null,
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }
  return out;
}

/** "No route found from Deccan to Swargate": a segment had no option at all. */
export class SegmentFailedError extends Error {
  constructor(
    readonly from: string,
    readonly to: string,
  ) {
    super(`No route found from ${from} to ${to}`);
    this.name = 'SegmentFailedError';
  }
}

export interface MultiStopDeps {
  /** The full single-trip pipeline for one segment (transit, timetables, auto / cab, walk). */
  planSegment: (from: Place | LatLng, to: Place, at: Date) => Promise<Scored[]>;
  /** One route per road mode through every stop (Routes API intermediates). */
  throughRoutes: () => Promise<Unscored[]>;
}

/** Road-only options also offered as one through route: an all-cab combo would repeat it. */
const ROAD_ONLY = new Set(['auto', 'cab', 'walk']);

/**
 * Plans A → stops → B: segments one after another (each departs when the previous one's
 * earliest option arrives + 5 min), the top 3 per segment by the existing ranking, combined,
 * plus the road modes through all stops. Returns every valid trip scored by the existing
 * scorer (rank with rankRoutes); throws SegmentFailedError when nothing at all is left.
 */
export async function planMultiStop(
  input: {
    from: Place | LatLng;
    fromName: string;
    stops: Place[];
    to: Place;
    at: Date;
    priority: Priority;
    vehicles: Record<Vehicle, boolean>;
  },
  deps: MultiStopDeps,
): Promise<{ routes: Scored[]; notices: RouteNotice[] }> {
  const through = deps.throughRoutes().catch((): Unscored[] => []);
  const segments = splitSegments<Place | LatLng>(input.from, input.stops, input.to);
  const nameOf = (p: Place | LatLng) => ('name' in p ? p.name : input.fromName);

  const planned: PlannedSegment[] = [];
  let failed: SegmentFailedError | null = null;
  let plannedAt = input.at;
  for (const seg of segments) {
    const to = seg.to as Place;
    const options = (await deps.planSegment(seg.from, to, plannedAt).catch((): Scored[] => []))
      // Own car / scooty can't be parked at a stop and picked up later: through routes only.
      .filter((r) => !r.vehicle);
    const kept = rankRoutes(options as Route[], input.priority, input.vehicles).slice(
      0,
      multiStopConfig.perSegment,
    );
    if (kept.length === 0) {
      failed = new SegmentFailedError(nameOf(seg.from), to.name);
      break;
    }
    planned.push({ to: { name: to.name, location: to.location }, plannedAt, options: kept });
    plannedAt = nextSegmentStart(kept, plannedAt);
  }

  const throughRoutes = await through;
  const throughKinds = new Set(throughRoutes.map((r) => r.id.replace(/^through:/, '')));
  const combos = failed
    ? []
    : combineSegments(planned, input.at).filter((c) => {
        const ids = c.id.replace(/^stops:/, '').split('|');
        const same = ids.every((id) => id === ids[0]);
        return !(same && ROAD_ONLY.has(ids[0]!) && throughKinds.has(ids[0]!));
      });

  const all = [...throughRoutes, ...combos];
  if (all.length === 0) throw failed ?? new SegmentFailedError(input.fromName, input.to.name);
  const notices: RouteNotice[] = failed
    ? [{ kind: 'segmentFailed', from: failed.from, to: failed.to }]
    : [];
  return { routes: scoreRoutes(all), notices };
}

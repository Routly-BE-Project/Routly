import { describe, expect, it } from '@jest/globals';

import { throughRequestBody } from '../googleRoutingService';

const A = { latitude: 18.5, longitude: 73.8 };
const S1 = { latitude: 18.51, longitude: 73.81 };
const S2 = { latitude: 18.52, longitude: 73.82 };
const B = { latitude: 18.53, longitude: 73.83 };
const now = new Date();

describe('through routes (Routes API intermediates)', () => {
  it('drive request lists the stops in order as stopovers (via = false)', () => {
    const body = throughRequestBody(A, [S1, S2], B, 'DRIVE', now);
    expect(body.origin).toEqual({ location: { latLng: A } });
    expect(body.destination).toEqual({ location: { latLng: B } });
    expect(body.intermediates).toEqual([
      { location: { latLng: S1 }, via: false },
      { location: { latLng: S2 }, via: false },
    ]);
    expect(body.travelMode).toBe('DRIVE');
    expect(body).toMatchObject({ routingPreference: 'TRAFFIC_AWARE' });
  });

  it('asks for no alternatives (Google returns none with intermediates)', () => {
    expect(throughRequestBody(A, [S1], B, 'DRIVE', now)).not.toHaveProperty(
      'computeAlternativeRoutes',
    );
  });

  it('two-wheeler keeps traffic routing; walk has no routing preference', () => {
    expect(throughRequestBody(A, [S1], B, 'TWO_WHEELER', now)).toMatchObject({
      travelMode: 'TWO_WHEELER',
      routingPreference: 'TRAFFIC_AWARE',
    });
    const walk = throughRequestBody(A, [S1], B, 'WALK', now);
    expect(walk.travelMode).toBe('WALK');
    expect(walk).not.toHaveProperty('routingPreference');
    expect(walk).not.toHaveProperty('departureTime');
  });

  it('a later departure is sent for road modes', () => {
    const later = new Date(Date.now() + 60 * 60_000);
    expect(throughRequestBody(A, [S1], B, 'DRIVE', later)).toMatchObject({
      departureTime: later.toISOString(),
    });
  });
});

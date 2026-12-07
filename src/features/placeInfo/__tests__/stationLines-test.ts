import { describe, expect, it } from '@jest/globals';

import type { FuelStation } from '@/services/fuelStations';

import { stationLines } from '../placeInfoView';

const base: FuelStation = {
  id: 's',
  name: 'S',
  location: { latitude: 18.5, longitude: 73.8 },
  kinds: ['petrol', 'cng'],
  verified: false,
  prices: [],
  evConnectors: [],
};

describe('station lines in the About sheet', () => {
  it('unverified fuel types say so', () => {
    const l = stationLines(base);
    expect(l.fuels).toBe('Petrol, CNG');
    expect(l.unverifiedNote).toMatch(/Unverified/);
  });

  it('verified with prices: no note', () => {
    const l = stationLines({
      ...base,
      verified: true,
      prices: [{ kind: 'petrol', text: '₹106.31' }],
    });
    expect(l.unverifiedNote).toBeUndefined();
    expect(l.prices).toEqual(['Petrol ₹106.31']);
  });

  it('EV connectors and counts', () => {
    const l = stationLines({
      ...base,
      kinds: ['ev'],
      verified: true,
      evConnectorCount: 3,
      evConnectors: [
        { type: 'CCS2', count: 2, maxKw: 60, available: 1 },
        { type: 'Type 2', count: 1 },
      ],
    });
    expect(l.fuels).toBe('EV charging');
    expect(l.connectorTotal).toBe('3 connectors');
    expect(l.connectors).toEqual(['CCS2 · 60 kW · 2 (1 free)', 'Type 2 · 1']);
    expect(l.noConnectorInfo).toBeUndefined();
  });

  it('EV without connector data says so', () => {
    expect(stationLines({ ...base, kinds: ['ev'], verified: true }).noConnectorInfo).toMatch(
      /not listed/,
    );
  });
});

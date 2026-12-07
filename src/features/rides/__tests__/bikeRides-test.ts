import { describe, expect, it, jest } from '@jest/globals';

import { rideFareConfig } from '@/constants/rideFares';
import { parseRideParam } from '@/features/rides/openRideBooking';
import { createMockAiService, rideIntent } from '@/services/mock/mockAiService';
import { compareRides } from '@/services/rideCompare';
import { toQuery } from '@/services/supabase/supabaseAiService';

import { rideTitle } from '../../assist/closeModeText';

// openRideBooking's store pulls in native storage; only parseRideParam is under test.
jest.mock('@/features/rides/rideStore', () => ({ useRideStore: { getState: () => ({}) } }));

/** Talegaon Dabhade from Kothrud, roughly. */
const trip = { distanceKm: 30, durationMin: 55 };

describe('bike taxis', () => {
  it('every provider has bike rates (Rapido Bike, Uber Moto, Ola Bike)', () => {
    for (const p of ['rapido', 'uber', 'ola'] as const) {
      expect(rideFareConfig.providers[p].rates.bike).toBeDefined();
      expect(rideFareConfig.providers[p].typicalPickupMin.bike).toBeDefined();
    }
  });

  it('"book bike cheapest to Talegaon": three bike estimates, Rapido cheapest', () => {
    const c = compareRides(trip, 'bike', 'cheapest');
    expect(c.estimates.map((e) => e.provider)).toEqual(['rapido', 'ola', 'uber']);
    expect(c.estimates.every((e) => e.rideClass === 'bike')).toBe(true);
    expect(c.reason).toMatch(/^Rapido has the lowest estimated fare for a bike taxi/);
  });

  it('bike words → bike class (keyword parser)', () => {
    for (const t of [
      'book bike cheapest to Talegaon',
      'bike taxi bulao to Wakad',
      'book a two wheeler to Baner',
      'book a two-wheeler to Baner',
      'book 2 wheeler to Baner',
      'book rapido bike to Hinjewadi',
    ]) {
      expect(rideIntent(t)).toEqual({ rideClass: 'bike' });
    }
  });

  it('parse-trip response: vehicle bike → bike class', () => {
    expect(toQuery({ to: 'Baner, Pune', intent: 'book_ride', vehicle: 'bike' })).toMatchObject({
      intent: 'bookRide',
      rideClass: 'bike',
    });
  });
});

describe('no vehicle named: every class competes', () => {
  it('"book cheapest ride to Talegaon" → any', async () => {
    expect(rideIntent('book cheapest ride to Talegaon')).toEqual({ rideClass: 'any' });
    expect(
      await createMockAiService().parseQuery('book the cheapest ride to Talegaon', {
        savedPlaces: [],
        learnFromTrips: false,
      }),
    ).toMatchObject({ intent: 'bookRide', rideClass: 'any', priority: 'cheapest' });
    expect(
      toQuery({ to: 'Talegaon Dabhade, Pune', intent: 'book_ride', vehicle: 'any' }),
    ).toMatchObject({ intent: 'bookRide', rideClass: 'any' });
    // A named vehicle still wins over the word "ride".
    expect(rideIntent('book an auto ride to Baner')).toEqual({ rideClass: 'auto' });
  });

  it('cheapest of all classes: Rapido Bike wins, each provider shows its best class', () => {
    const c = compareRides(trip, 'any', 'cheapest');
    expect(c.recommended).toMatchObject({ provider: 'rapido', rideClass: 'bike' });
    // One row per provider (the sheet keys rows by provider).
    expect(new Set(c.estimates.map((e) => e.provider)).size).toBe(c.estimates.length);
    const cheapestAuto = compareRides(trip, 'auto', 'cheapest').recommended!;
    const cheapestCab = compareRides(trip, 'cab', 'cheapest').recommended!;
    expect(c.recommended!.min).toBeLessThan(cheapestAuto.min);
    expect(c.recommended!.min).toBeLessThan(cheapestCab.min);
    expect(c.reason).toMatch(/^Rapido bike taxi has the lowest estimated fare for any ride/);
  });

  it('a class only one provider offers can still win', () => {
    const cfg = {
      ...rideFareConfig,
      providers: {
        ...rideFareConfig.providers,
        uber: {
          ...rideFareConfig.providers.uber,
          rates: { cab: rideFareConfig.providers.uber.rates.cab! },
        },
      },
    };
    const c = compareRides(trip, 'any', 'cheapest', cfg);
    expect(c.estimates.find((e) => e.provider === 'uber')?.rideClass).toBe('cab');
    expect(c.recommended?.rideClass).toBe('bike');
  });

  it('wording and the close mode → app hand-off keep "any"', () => {
    expect(rideTitle('cheapest', 'any', 'Talegaon')).toBe('Here’s your cheapest ride to Talegaon');
    expect(parseRideParam(JSON.stringify({ to: 'Talegaon', rideClass: 'any' }))?.rideClass).toBe(
      'any',
    );
  });
});

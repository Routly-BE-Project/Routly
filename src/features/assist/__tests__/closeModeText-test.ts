import { describe, expect, it } from '@jest/globals';

import { compareRides } from '@/services/rideCompare';

import {
  fareText,
  handoffNote,
  isCancel,
  placeLabel,
  rideReason,
  rideTitle,
  routeTitle,
} from '../closeModeText';

describe('close mode wording', () => {
  it('answer titles follow the spoken priority', () => {
    expect(rideTitle('cheapest', 'auto', 'Talegaon')).toBe('Here’s your cheapest auto to Talegaon');
    expect(rideTitle('fastest', 'cab', 'Baner')).toBe('Here’s your fastest-pickup cab to Baner');
    expect(routeTitle('fastest', 'Swargate')).toBe('Here’s your fastest way to Swargate');
    expect(routeTitle('walking', 'Pune station')).toBe(
      'Here’s your least-walking way to Pune station',
    );
  });

  it('Best Pick reason: estimates only, final price in the provider app', () => {
    const { estimates } = compareRides({ distanceKm: 20.8, durationMin: 45 }, 'auto', 'cheapest');
    const [top, next] = estimates;
    expect(rideReason(top!, true, 'cheapest')).toBe(
      `Lowest estimated fare for this trip. Final price shown in ${top!.name}.`,
    );
    expect(rideReason(next!, false, 'cheapest')).toMatch(/^Typical pickup ~\d+ min\. Final price/);
    expect(rideReason(top!, true, 'fastest')).toMatch(/not live/);
  });

  it('fares as ranges', () => {
    expect(fareText({ min: 340, max: 420 })).toBe('₹340–420');
    expect(fareText({ min: 50, max: 50 })).toBe('₹50');
  });

  it('"cancel" (English or Hindi) closes; a request does not', () => {
    for (const t of ['cancel', 'Cancel.', 'never mind', 'band karo', ' rehne do ']) {
      expect(isCancel(t)).toBe(true);
    }
    for (const t of ['cancel my cab to Baner', 'Swargate', 'stop at Wakad then Hinjewadi']) {
      expect(isCancel(t)).toBe(false);
    }
  });

  it('place label adds the area once', () => {
    expect(placeLabel({ name: 'Talegaon Dabhade', area: 'Pune' })).toBe('Talegaon Dabhade, Pune');
    expect(placeLabel({ name: 'Pune Station, Pune', area: 'Pune' })).toBe('Pune Station, Pune');
    expect(placeLabel({ name: 'Talegaon Dabhade', area: 'Talegaon Dabhade, Maharashtra' })).toBe(
      'Talegaon Dabhade',
    );
    expect(placeLabel({ name: 'Baner' })).toBe('Baner');
  });

  it('hand-off note: the rider confirms and pays in the provider app', () => {
    expect(handoffNote('Rapido')).toBe(
      'You confirm the ride and pay inside Rapido. Routly opens the app and fills what it can.',
    );
  });
});

import { describe, expect, it, jest } from '@jest/globals';

import { askCloseMode, type CloseModeDeps } from '@/features/assist/closeModeFlow';
import { rideFareConfig } from '@/constants/rideFares';
import { createMockAiService, rideIntent } from '@/services/mock/mockAiService';
import { compareRides, estimateText, handoffPlan } from '@/services/rideCompare';
import { toQuery } from '@/services/supabase/supabaseAiService';

import { handOff, type HandoffDeps } from '../handoffCore';

const trip = { distanceKm: 30, durationMin: 55 };
const ride = {
  pickup: { latitude: 18.5074, longitude: 73.8077 },
  drop: { latitude: 18.7349, longitude: 73.6758, name: 'Talegaon Dabhade' },
};

describe('fare comparison', () => {
  it('cheapest: lowest estimate first, with a one-line reason', () => {
    const c = compareRides(trip, 'auto', 'cheapest');
    expect(c.estimates.map((e) => e.provider)).toEqual(['rapido', 'ola', 'uber']);
    expect(c.recommended?.provider).toBe('rapido');
    expect(c.reason).toMatch(
      /^Rapido has the lowest estimated fare for a auto|^Rapido has the lowest/,
    );
    expect(c.reason).toMatch(/less than Ola/);
  });

  it('estimates are ranges from the config (never a single "live" price)', () => {
    const r = rideFareConfig.providers.rapido.rates.auto!;
    const fare = Math.max(r.minFare, r.baseFare + r.perKm * 30 + r.perMin * 55) + r.bookingFee;
    const [first] = compareRides(trip, 'auto', 'cheapest').estimates;
    expect(first).toMatchObject({
      min: Math.round(fare * rideFareConfig.rangeLow),
      max: Math.round(fare * rideFareConfig.rangeHigh),
    });
    expect(estimateText({ min: 120, max: 160 })).toBe('Estimated ₹120–₹160');
  });

  it('fastest: shortest typical pickup first, reason says it is typical, not live', () => {
    const c = compareRides(trip, 'cab', 'fastest');
    expect(c.recommended?.provider).toBe('uber');
    expect(c.reason).toMatch(/typical, not live/);
  });

  it('minimum fare applies to short trips', () => {
    const c = compareRides({ distanceKm: 0.5, durationMin: 2 }, 'cab', 'cheapest');
    const rapido = rideFareConfig.providers.rapido.rates.cab!;
    expect(c.estimates[0]?.min).toBe(
      Math.round((rapido.minFare + rapido.bookingFee) * rideFareConfig.rangeLow),
    );
  });

  it('a provider without the class is left out', () => {
    const cfg = {
      ...rideFareConfig,
      providers: {
        ...rideFareConfig.providers,
        uber: { ...rideFareConfig.providers.uber, rates: {} },
      },
    };
    expect(
      compareRides(trip, 'bike', 'cheapest', cfg).estimates.map((e) => e.provider),
    ).not.toContain('uber');
  });
});

describe('hand-off links', () => {
  it('Uber: app deep link with pickup and drop, universal link fallback', () => {
    const p = handoffPlan('uber', ride);
    expect(p.appUrl).toMatch(/^uber:\/\/\?action=setPickup/);
    expect(p.appUrl).toContain('pickup[latitude]=18.5074');
    expect(p.appUrl).toContain('dropoff[longitude]=73.6758');
    expect(p.appUrl).toContain('dropoff[nickname]=Talegaon%20Dabhade');
    expect(p.fallbackUrls[0]).toMatch(/^https:\/\/m\.uber\.com\/ul\/\?action=setPickup/);
    expect(p.copyDestination).toBe(false);
  });

  it('Ola: web deep link only with an XAPP token; else app launch + copy, store fallback', () => {
    expect(handoffPlan('ola', ride, { olaXappToken: 'tok' }).fallbackUrls[0]).toMatch(
      /^https:\/\/book\.olacabs\.com\/\?utm_source=tok&lat=18\.5074/,
    );
    expect(handoffPlan('ola', ride)).toEqual({
      appUrl: 'olacabs://app/launch',
      fallbackUrls: ['https://play.google.com/store/apps/details?id=com.olacabs.customer'],
      copyDestination: true,
    });
  });

  it('Rapido: app launch + copy (no public coordinate link), store fallback', () => {
    expect(handoffPlan('rapido', ride)).toEqual({
      appUrl: 'rapido://open',
      fallbackUrls: ['https://play.google.com/store/apps/details?id=com.rapido.passenger'],
      copyDestination: true,
    });
  });
});

describe('handOff', () => {
  /** `installed`: which app links open (others reject, as Linking.openURL does). */
  const deps = (installed: string[], failing: string[] = []) => {
    const opened: string[] = [];
    const copied: string[] = [];
    const toasts: string[] = [];
    const d: HandoffDeps = {
      openURL: async (url) => {
        const appLink = !url.startsWith('https://');
        if (appLink && !installed.some((i) => url.startsWith(i))) throw new Error('no handler');
        if (failing.some((f) => url.startsWith(f))) throw new Error('no handler');
        opened.push(url);
      },
      copy: (t) => copied.push(t),
      toast: (t) => toasts.push(t),
    };
    return { d, opened, copied, toasts };
  };

  it('Uber installed → app link', async () => {
    const { d, opened } = deps(['uber://']);
    expect(await handOff('uber', ride, d)).toBe('app_link');
    expect(opened[0]).toMatch(/^uber:\/\//);
  });

  it('Uber not installed → universal link, no clipboard', async () => {
    const { d, opened, copied } = deps([]);
    expect(await handOff('uber', ride, d)).toBe('web_link');
    expect(opened[0]).toMatch(/^https:\/\/m\.uber\.com/);
    expect(copied).toEqual([]);
  });

  it('Rapido installed → destination copied, toast, app opened', async () => {
    const { d, opened, copied, toasts } = deps(['rapido://']);
    expect(await handOff('rapido', ride, d)).toBe('app_link');
    expect(copied).toEqual(['Talegaon Dabhade']);
    expect(toasts).toEqual(['Destination copied — paste in Rapido']);
    expect(opened).toEqual(['rapido://open']);
  });

  it('Rapido not installed → destination copied, toast, store page', async () => {
    const { d, opened, copied, toasts } = deps([]);
    expect(await handOff('rapido', ride, d)).toBe('store_copy');
    expect(copied).toEqual(['Talegaon Dabhade']);
    expect(toasts).toEqual(['Destination copied — paste in Rapido']);
    expect(opened[0]).toContain('com.rapido.passenger');
  });

  it('nothing opens → failed with a toast', async () => {
    const { d, toasts } = deps([], ['https://']);
    expect(await handOff('rapido', ride, d)).toBe('failed');
    expect(toasts.at(-1)).toBe('Couldn’t open Rapido');
  });
});

describe('booking intent', () => {
  const parse = (t: string) =>
    createMockAiService().parseQuery(t, { savedPlaces: [], learnFromTrips: false });

  it('keyword fallback: "book rickshaw cheapest near me to Talegaon"', async () => {
    expect(await parse('book rickshaw cheapest near me to Talegaon')).toMatchObject({
      intent: 'bookRide',
      rideClass: 'auto',
      priority: 'cheapest',
      to: 'Talegaon',
    });
  });

  it('vehicle words → class; no booking word → a normal route', async () => {
    expect(rideIntent('book a cab to Baner')).toEqual({ rideClass: 'cab' });
    expect(rideIntent('bike taxi bulao to Wakad')).toEqual({ rideClass: 'bike' });
    expect(rideIntent('cheapest auto route to Baner')).toBeNull();
    const q = await parse('cheapest to Talegaon');
    expect(q?.intent).toBeUndefined();
  });

  it('server response: book_ride + vehicle → bookRide; older responses → route', () => {
    expect(
      toQuery({
        to: 'Talegaon Dabhade, Pune',
        priority: 'cheapest',
        intent: 'book_ride',
        vehicle: 'auto',
      }),
    ).toMatchObject({ intent: 'bookRide', rideClass: 'auto' });
    expect(toQuery({ to: 'Swargate, Pune' })?.intent).toBeUndefined();
  });

  it('close mode: a booking asks to unlock, with no place search', async () => {
    const autocomplete = jest.fn(async () => []);
    const deps: CloseModeDeps = {
      parse: async () => ({ to: 'Talegaon', intent: 'bookRide', rideClass: 'auto', source: 'llm' }),
      keywords: async () => null,
      autocomplete,
    };
    expect(await askCloseMode('book rickshaw to Talegaon', deps)).toMatchObject({
      kind: 'bookRide',
      query: { to: 'Talegaon', rideClass: 'auto' },
    });
    expect(autocomplete).not.toHaveBeenCalled();
  });
});

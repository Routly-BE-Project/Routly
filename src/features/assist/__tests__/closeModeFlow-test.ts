import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { AiQuery, Place, PlaceSuggestion } from '@/services/types';

import {
  AI_TIMEOUT_MS,
  askCloseMode,
  continueResolution,
  DETAILS_TIMEOUT_MS,
  findPlace,
  loadPlace,
  ORIGIN_NOTICE,
  originNotice,
  PLACES_TIMEOUT_MS,
  ROUTES_TIMEOUT_MS,
  waitForRoutes,
  type CloseModeDeps,
  type PlanDeps,
} from '../closeModeFlow';
import { isSavedPlaceName, mentionsSavedPlace } from '../savedPlaceWords';

const llm = (q: Partial<AiQuery>): AiQuery => ({ source: 'llm', ...q });
const place = (primary: string): PlaceSuggestion => ({
  placeId: primary.toLowerCase().replace(/\s+/g, '-'),
  primary,
  secondary: 'Pune, Maharashtra',
});

/** Never settles, but rejects like fetch does when its signal aborts. */
const hang = <T>(signal: AbortSignal) =>
  new Promise<T>((_, reject) =>
    signal.addEventListener('abort', () => {
      const e = new Error('aborted');
      e.name = 'AbortError';
      reject(e);
    }),
  );

type MockDeps = { [K in keyof CloseModeDeps]: jest.Mock<CloseModeDeps[K]> };

function makeDeps(over: Partial<MockDeps> = {}): MockDeps {
  const deps: MockDeps = {
    parse: jest.fn<CloseModeDeps['parse']>(async () => llm({ to: 'Swargate, Pune' })),
    keywords: jest.fn<CloseModeDeps['keywords']>(async () => null),
    autocomplete: jest.fn<CloseModeDeps['autocomplete']>(async () => [place('Swargate')]),
    ...over,
  };
  return deps;
}

describe('origin notice', () => {
  it('is shown when the rider named an origin', () => {
    expect(originNotice(llm({ from: 'Kothrud, Pune', to: 'Swargate, Pune' }))).toBe(ORIGIN_NOTICE);
    expect(ORIGIN_NOTICE).toBe('Starting from your current location');
  });

  it('is not shown without one', () => {
    expect(originNotice(llm({ to: 'Swargate, Pune' }))).toBeNull();
    expect(originNotice(null)).toBeNull();
  });

  it('keeps the parsed origin on the outcome while routing to the destination only', async () => {
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>(async () =>
        llm({ from: 'Kothrud, Pune', to: 'Swargate, Pune' }),
      ),
    });
    const outcome = await askCloseMode('Kothrud to Swargate', deps);
    expect(outcome.kind).toBe('pick');
    expect(deps.autocomplete).toHaveBeenCalledTimes(1);
    expect(deps.autocomplete.mock.calls[0]?.[0]).toBe('Swargate, Pune');
    expect(outcome.kind === 'pick' && originNotice(outcome.query)).toBe(ORIGIN_NOTICE);
  });
});

describe('saved-place words', () => {
  it.each([
    ['English', 'take me home'],
    ['English', 'Office'],
    ['English', 'fastest to college'],
    ['Hinglish', 'mujhe ghar jaana hai'],
    ['Hinglish', 'ghari jaycha aahe'],
    ['Hinglish', 'kaam pe jaana hai jaldi'],
    ['Devanagari', 'मुझे घर जाना है'],
    ['Devanagari', 'ऑफिस जाना है'],
  ])('finds a saved place in %s: "%s"', (_, text) => {
    expect(mentionsSavedPlace(text)).toBe(true);
  });

  it.each([
    'Hinjewadi jaana hai sabse sasta',
    'मुझे स्वारगेट जाना है',
    'fastest to Pimpri Colony',
    'Homeland Society Kothrud',
    'Workshop near Baner',
    'घरकुल सोसाइटी',
  ])('does not flag "%s"', (text) => {
    expect(mentionsSavedPlace(text)).toBe(false);
  });

  it('treats a destination that is only a saved word as saved', () => {
    expect(isSavedPlaceName('Home')).toBe(true);
    expect(isSavedPlaceName('ghar, Pune')).toBe(true);
    expect(isSavedPlaceName('घर')).toBe(true);
    expect(isSavedPlaceName('Passport Office, Pune')).toBe(false);
  });

  it.each([
    ['English', 'take me home', 'Home'],
    ['Hinglish', 'ghar jaana hai', 'Home'],
    ['Devanagari', 'मुझे घर जाना है', 'घर'],
  ])('%s: skips the Places search', async (_, text, to) => {
    const deps = makeDeps({ parse: jest.fn<CloseModeDeps['parse']>(async () => llm({ to })) });
    await expect(askCloseMode(text, deps)).resolves.toEqual({ kind: 'savedPlace' });
    expect(deps.autocomplete).not.toHaveBeenCalled();
  });

  it('also catches it when AI Mode asked a clarify question instead', async () => {
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>(async () => llm({ clarify: 'Where is home?' })),
    });
    await expect(askCloseMode('ghari jaycha aahe', deps)).resolves.toEqual({ kind: 'savedPlace' });
    expect(deps.autocomplete).not.toHaveBeenCalled();
  });

  it('still searches a named place that merely contains a saved word', async () => {
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>(async () => llm({ to: 'Passport Office, Pune' })),
      autocomplete: jest.fn<CloseModeDeps['autocomplete']>(async () => [place('Passport Office')]),
    });
    expect((await askCloseMode('passport office', deps)).kind).toBe('pick');
    expect(deps.autocomplete).toHaveBeenCalled();
  });
});

describe('timeouts', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('falls back to the keyword parser when AI Mode takes over 7 s', async () => {
    let aiSignal: AbortSignal | undefined;
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>((_, signal) => {
        aiSignal = signal;
        return hang(signal);
      }),
      keywords: jest.fn<CloseModeDeps['keywords']>(async () =>
        llm({ to: 'Swargate', source: 'keywords' }),
      ),
    });
    const result = askCloseMode('quickest to Swargate', deps);
    await jest.advanceTimersByTimeAsync(AI_TIMEOUT_MS - 1);
    expect(deps.keywords).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    const outcome = await result;
    expect(aiSignal?.aborted).toBe(true); // the request itself was cancelled
    expect(deps.keywords).toHaveBeenCalledWith('quickest to Swargate');
    expect(outcome.kind).toBe('pick');
  });

  it('times out even when the AI call ignores its abort signal', async () => {
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>(() => new Promise<AiQuery | null>(() => {})),
    });
    const result = askCloseMode('Swargate', deps);
    await jest.advanceTimersByTimeAsync(AI_TIMEOUT_MS);
    await expect(result).resolves.toEqual({ kind: 'noParse' }); // keywords found nothing
  });

  it('gives up on Places after 5 s with placesTimeout', async () => {
    let placesSignal: AbortSignal | undefined;
    const deps = makeDeps({
      autocomplete: jest.fn<CloseModeDeps['autocomplete']>((_, signal) => {
        placesSignal = signal;
        return hang(signal);
      }),
    });
    const result = findPlace('Swargate, Pune', llm({ to: 'Swargate, Pune' }), deps);
    await jest.advanceTimersByTimeAsync(PLACES_TIMEOUT_MS);
    await expect(result).resolves.toEqual({ kind: 'placesTimeout' });
    expect(placesSignal?.aborted).toBe(true);
  });

  it('a slow AI answer plus a slow Places answer still ends within 12 s', async () => {
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>((_, s) => hang(s)),
      keywords: jest.fn<CloseModeDeps['keywords']>(async () => llm({ to: 'Swargate' })),
      autocomplete: jest.fn<CloseModeDeps['autocomplete']>((_, s) => hang(s)),
    });
    const result = askCloseMode('to Swargate', deps);
    await jest.advanceTimersByTimeAsync(AI_TIMEOUT_MS + PLACES_TIMEOUT_MS);
    await expect(result).resolves.toEqual({ kind: 'placesTimeout' });
  });

  it('closing the screen aborts the request and leaves no timer behind', async () => {
    let aiSignal: AbortSignal | undefined;
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>((_, s) => {
        aiSignal = s;
        return hang(s);
      }),
    });
    const unmount = new AbortController();
    const result = askCloseMode('Swargate', deps, unmount.signal);
    await jest.advanceTimersByTimeAsync(1000);
    unmount.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(aiSignal?.aborted).toBe(true);
    expect(deps.keywords).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('place details and route timeouts', () => {
  const swargate: Place = {
    id: 'swargate',
    name: 'Swargate',
    address: 'Swargate, Pune',
    location: { latitude: 18.5, longitude: 73.86 },
  } as Place;

  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const planDeps = (over: Partial<PlanDeps> = {}): PlanDeps => ({
    details: jest.fn<PlanDeps['details']>(async () => swargate),
    routesSettled: jest.fn<PlanDeps['routesSettled']>(async () => {}),
    ...over,
  });

  it('loads the place when details answer in time', async () => {
    await expect(loadPlace('swargate', planDeps())).resolves.toEqual({
      kind: 'place',
      place: swargate,
    });
  });

  it('gives up on details after 5 s and cancels the request', async () => {
    let detailsSignal: AbortSignal | undefined;
    const deps = planDeps({
      details: jest.fn<PlanDeps['details']>((_, s) => {
        detailsSignal = s;
        return hang(s);
      }),
    });
    const result = loadPlace('swargate', deps);
    await jest.advanceTimersByTimeAsync(DETAILS_TIMEOUT_MS - 1);
    expect(detailsSignal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ kind: 'detailsTimeout' });
    expect(detailsSignal?.aborted).toBe(true);
  });

  it('ignores details that arrive after the timeout', async () => {
    let answer: ((p: Place) => void) | undefined;
    const deps = planDeps({
      details: jest.fn<PlanDeps['details']>(
        () => new Promise<Place>((resolve) => (answer = resolve)), // ignores its signal
      ),
    });
    const result = loadPlace('swargate', deps);
    await jest.advanceTimersByTimeAsync(DETAILS_TIMEOUT_MS);
    answer?.(swargate);
    await expect(result).resolves.toEqual({ kind: 'detailsTimeout' });
  });

  it('waits for routes to settle', async () => {
    let settle: (() => void) | undefined;
    const deps = planDeps({
      routesSettled: jest.fn<PlanDeps['routesSettled']>(
        () => new Promise<void>((resolve) => (settle = resolve)),
      ),
    });
    const result = waitForRoutes(deps);
    await jest.advanceTimersByTimeAsync(ROUTES_TIMEOUT_MS - 1);
    settle?.();
    await expect(result).resolves.toBe('settled');
  });

  it('gives up on routes after 12 s and stops watching', async () => {
    let watchSignal: AbortSignal | undefined;
    const deps = planDeps({
      routesSettled: jest.fn<PlanDeps['routesSettled']>((s) => {
        watchSignal = s;
        return hang(s);
      }),
    });
    const result = waitForRoutes(deps);
    await jest.advanceTimersByTimeAsync(ROUTES_TIMEOUT_MS);
    await expect(result).resolves.toBe('routesTimeout');
    expect(watchSignal?.aborted).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('closing the screen aborts both waits', async () => {
    const unmount = new AbortController();
    const deps = planDeps({
      details: jest.fn<PlanDeps['details']>((_, s) => hang(s)),
      routesSettled: jest.fn<PlanDeps['routesSettled']>((s) => hang(s)),
    });
    const details = loadPlace('swargate', deps, unmount.signal);
    const routes = waitForRoutes(deps, unmount.signal);
    await jest.advanceTimersByTimeAsync(1000);
    unmount.abort();
    await expect(details).rejects.toMatchObject({ name: 'AbortError' });
    await expect(routes).rejects.toMatchObject({ name: 'AbortError' });
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('stops in close mode', () => {
  it.each([
    ['English', 'to Swargate via home', ['Home']],
    ['Hinglish', 'pehle ghar phir Swargate', ['ghar']],
    ['Devanagari', 'घर से होते हुए स्वारगेट', ['घर']],
    ['later stop', 'Deccan then office then Swargate', ['Deccan Gymkhana, Pune', 'office']],
  ])('%s: a saved-place word as a stop → unlock, no Places search', async (_, text, stops) => {
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>(async () => llm({ to: 'Swargate, Pune', stops })),
    });
    await expect(askCloseMode(text, deps)).resolves.toEqual({ kind: 'savedPlace' });
    expect(deps.autocomplete).not.toHaveBeenCalled();
  });

  it('resolves stops in order, then the destination', async () => {
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>(async () =>
        llm({ to: 'Swargate, Pune', stops: ['Deccan, Pune', 'Shivajinagar, Pune'] }),
      ),
      autocomplete: jest.fn<CloseModeDeps['autocomplete']>(async (text) => [
        place(text.split(',')[0]!),
      ]),
    });
    const outcome = await askCloseMode('Deccan then Shivajinagar then Swargate', deps);
    expect(deps.autocomplete.mock.calls.map((c) => c[0])).toEqual([
      'Deccan, Pune',
      'Shivajinagar, Pune',
      'Swargate, Pune',
    ]);
    expect(outcome).toMatchObject({
      kind: 'pick',
      place: { primary: 'Swargate' },
      stops: [{ primary: 'Deccan' }, { primary: 'Shivajinagar' }],
    });
  });

  it('an ambiguous stop shows chips for that stop only, then carries on in order', async () => {
    const ambiguous = [place('Phoenix Marketcity'), place('Phoenix Mall Wakad')];
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>(async () =>
        llm({ to: 'Swargate, Pune', stops: ['Phoenix', 'Deccan, Pune'] }),
      ),
      autocomplete: jest.fn<CloseModeDeps['autocomplete']>(async (text) =>
        text === 'Phoenix' ? ambiguous : [place(text.split(',')[0]!)],
      ),
    });
    const first = await askCloseMode('via Phoenix and Deccan to Swargate', deps);
    expect(first).toMatchObject({ kind: 'choose', stopNumber: 1, options: ambiguous });
    // Nothing after the ambiguous stop was searched yet.
    expect(deps.autocomplete).toHaveBeenCalledTimes(1);
    if (first.kind !== 'choose') throw new Error('expected chips');

    const done = await continueResolution(first.resolution, ambiguous[1]!, deps);
    expect(done).toMatchObject({
      kind: 'pick',
      place: { primary: 'Swargate' },
      stops: [{ primary: 'Phoenix Mall Wakad' }, { primary: 'Deccan' }],
    });
  });

  it('an ambiguous destination after the stops is not a stop chip', async () => {
    const deps = makeDeps({
      parse: jest.fn<CloseModeDeps['parse']>(async () =>
        llm({ to: 'hinjawadi', stops: ['Deccan, Pune'] }),
      ),
      autocomplete: jest.fn<CloseModeDeps['autocomplete']>(async (text) =>
        text === 'hinjawadi'
          ? [place('Hinjewadi'), place('Hinjewadi Phase 1')]
          : [place(text.split(',')[0]!)],
      ),
    });
    const outcome = await askCloseMode('Deccan then hinjawadi', deps);
    expect(outcome).toMatchObject({ kind: 'choose', stopNumber: null });
  });
});

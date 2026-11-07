import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { AiQuery, PlaceSuggestion } from '@/services/types';

import {
  AI_TIMEOUT_MS,
  askCloseMode,
  findPlace,
  ORIGIN_NOTICE,
  originNotice,
  PLACES_TIMEOUT_MS,
  type CloseModeDeps,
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

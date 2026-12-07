/**
 * /assist is outside the signed-in route guard: signed out it must show only the sign-in
 * message and Open Routly, and never read user data or call AI Mode / Places / History.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories */
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import {
  act,
  create,
  type ReactTestRenderer,
  type ReactTestRendererJSON,
} from 'react-test-renderer';

import 'react-native-gesture-handler/jestSetup';

jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'));
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
    getSupportedLocales: jest.fn(),
    supportsOnDeviceRecognition: jest.fn(() => false),
  },
  RecognizerIntentEnableLanguageSwitch: {},
  useSpeechRecognitionEvent: jest.fn(),
}));
jest.mock('expo-router', () => ({ router: { replace: jest.fn(), navigate: jest.fn() } }));

/** A zustand hook, wrapped so a call from a component is recorded (getState etc. kept). */
function mockSpyHook<T extends (...a: never[]) => unknown>(hook: T): T {
  const spy = jest.fn(hook);
  return Object.assign(spy, hook) as unknown as T;
}
jest.mock('../../trip/tripStore', () => {
  const actual = jest.requireActual<typeof import('../../trip/tripStore')>('../../trip/tripStore');
  return { ...actual, useTripStore: mockSpyHook(actual.useTripStore) };
});
jest.mock('../../map/mapStore', () => {
  const actual = jest.requireActual<typeof import('../../map/mapStore')>('../../map/mapStore');
  return { ...actual, useMapStore: mockSpyHook(actual.useMapStore) };
});
jest.mock('@/store/routlyPrefsStore', () => {
  const actual = jest.requireActual<typeof import('@/store/routlyPrefsStore')>(
    '@/store/routlyPrefsStore',
  );
  return { ...actual, useRoutlyPrefs: mockSpyHook(actual.useRoutlyPrefs) };
});
jest.mock('../../places/savedPlaces', () => {
  const actual = jest.requireActual<typeof import('../../places/savedPlaces')>(
    '../../places/savedPlaces',
  );
  return {
    ...actual,
    currentSavedPlaces: jest.fn(actual.currentSavedPlaces),
    useSavedPlaces: jest.fn(actual.useSavedPlaces),
  };
});

/* eslint-disable import/first -- after the mocks above */
import { aiService, historyService, locationService, placesService } from '@/services';
import { useAuthStore } from '@/store/authStore';
import { useRoutlyPrefs } from '@/store/routlyPrefsStore';

import { useMapStore } from '../../map/mapStore';
import { currentSavedPlaces, useSavedPlaces } from '../../places/savedPlaces';
import { useTripStore } from '../../trip/tripStore';
import { AssistScreen, SIGNED_OUT_TEXT } from '../AssistScreen';
/* eslint-enable import/first */

const SECRET = 'SECRET';

function texts(node: ReactTestRendererJSON | ReactTestRendererJSON[] | null): string[] {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap(texts);
  return (node.children ?? []).flatMap((c) =>
    typeof c === 'string' ? [c] : texts(c as ReactTestRendererJSON),
  );
}

describe('close mode, signed out', () => {
  const spies = [
    jest.spyOn(aiService, 'parseQuery'),
    jest.spyOn(placesService, 'autocomplete'),
    jest.spyOn(placesService, 'details'),
    jest.spyOn(locationService, 'currentFix'),
    jest.spyOn(historyService, 'getTrips'),
    jest.spyOn(historyService, 'getMonthlyStats'),
  ];
  const fetchSpy = jest.fn();
  const realFetch = global.fetch;
  let tree: ReactTestRenderer;

  beforeAll(async () => {
    global.fetch = fetchSpy as unknown as typeof fetch;
    // Stale user data left in memory from an earlier session.
    useAuthStore.setState({
      status: 'signedOut',
      user: { id: 'u1', email: `${SECRET}@example.com`, name: `${SECRET} Name` } as never,
    });
    const secretPlace = {
      id: 'p1',
      name: `${SECRET} Destination`,
      address: `${SECRET} Lane, Pune`,
      location: { latitude: 18.5, longitude: 73.8 },
    };
    useTripStore.setState({
      to: secretPlace as never,
      toDraft: `${SECRET} draft`,
      routes: { status: 'ready', routes: [{ id: 'r1', name: `${SECRET} Route` }] } as never,
    });
    useMapStore.setState({ userLocation: { latitude: 18.5, longitude: 73.8 }, area: SECRET });
    await act(async () => {
      tree = create(<AssistScreen />);
    });
  });

  afterAll(() => {
    act(() => tree.unmount());
    global.fetch = realFetch;
  });

  it('renders only the brand, the sign-in message and Open Routly', () => {
    expect(texts(tree.toJSON())).toEqual(['R', 'Routly', SIGNED_OUT_TEXT, 'Open Routly']);
    expect(JSON.stringify(tree.toJSON())).not.toContain(SECRET);
  });

  it('has no text input or mic', () => {
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Destination')).toHaveLength(0);
    expect(
      tree.root.findAll((n) => n.props.accessibilityLabel === 'Speak your destination'),
    ).toHaveLength(0);
  });

  it('reads no trip, map, prefs or saved-place state', () => {
    expect(useTripStore).not.toHaveBeenCalled();
    expect(useMapStore).not.toHaveBeenCalled();
    expect(useRoutlyPrefs).not.toHaveBeenCalled();
    expect(currentSavedPlaces).not.toHaveBeenCalled();
    expect(useSavedPlaces).not.toHaveBeenCalled();
  });

  it('calls no AI Mode, Places, location or History service, and no network', () => {
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    const speech = jest.requireMock<{
      ExpoSpeechRecognitionModule: { start: jest.Mock };
      useSpeechRecognitionEvent: jest.Mock;
    }>('expo-speech-recognition');
    expect(speech.ExpoSpeechRecognitionModule.start).not.toHaveBeenCalled();
    expect(speech.useSpeechRecognitionEvent).not.toHaveBeenCalled();
  });

  it('Open Routly goes to the app root (sign-in when signed out)', async () => {
    const { router } = jest.requireMock<{ router: { replace: jest.Mock } }>('expo-router');
    const label = tree.root.find((n) => n.props.children === 'Open Routly');
    let button = label.parent;
    while (button && typeof button.props.onPress !== 'function') button = button.parent;
    await act(async () => {
      button?.props.onPress();
    });
    expect(router.replace).toHaveBeenCalledWith('/');
  });
});

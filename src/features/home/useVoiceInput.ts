import {
  ExpoSpeechRecognitionModule,
  RecognizerIntentEnableLanguageSwitch,
  useSpeechRecognitionEvent,
  type ExpoSpeechRecognitionErrorCode,
  type ExpoSpeechRecognitionOptions,
} from 'expo-speech-recognition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';

/** Primary locale, plus the alternates Android may switch to mid-utterance. */
const LOCALE = 'en-IN';
const ALTERNATE_LOCALES = ['hi-IN', 'mr-IN'];
/** Silence after the last words before the request is sent. */
const SILENCE_MS = 1500;
/** No "start" from the recognizer within this: give up (the mic can be tapped again). */
const START_TIMEOUT_MS = 6000;
/** Words the recognizer should expect (Android 13+ biasing). */
const PUNE_WORDS = [
  'Swargate',
  'Shivajinagar',
  'Hinjewadi',
  'Kothrud',
  'Viman Nagar',
  'FC Road',
  'JM Road',
  'Pune station',
  'Deccan',
  'Baner',
  'Wakad',
  'Hadapsar',
  'Kharadi',
  'ghar',
  'college',
  'metro',
  'sabse sasta',
  'jaana hai',
  'jaycha aahe',
];

const errorMessages: Partial<Record<ExpoSpeechRecognitionErrorCode, string>> = {
  'no-speech': 'Didn’t catch that. Tap the mic and try again.',
  'speech-timeout': 'Didn’t catch that. Tap the mic and try again.',
  network: 'Voice needs an internet connection on this phone.',
  'language-not-supported': 'Voice isn’t available in English (India) on this phone.',
  'service-not-allowed': 'Speech recognition isn’t available on this phone.',
  'audio-capture': 'Couldn’t use the microphone. Is another app using it?',
  busy: 'The microphone is busy. Try again in a moment.',
};

/** Dev builds: trace the recognizer session in the Metro log (no transcripts). */
const trace = (event: string, detail = '') => {
  if (__DEV__) console.info(`[voice] ${event}${detail ? ` ${detail}` : ''}`);
};

/**
 * The hook that started the recognizer session. Speech events are global: without this,
 * AI Mode on Home (mounted under close mode) would take close mode's words and errors.
 */
/** Mic not allowed and the permission dialog can't show (lock screen). */
export const MIC_LOCKED_TEXT =
  'Unlock your phone to let Routly use the microphone, or type instead.';

let sessionOwner: symbol | null = null;

let installedPromise: Promise<Set<string> | null> | null = null;

/**
 * Locales installed for on-device recognition (lower-case), or null when that can't be
 * known: not Android, no on-device recognizer, Android 12 or older (empty list), or a
 * recognition service that doesn't report them.
 */
export function installedSpeechLocales(): Promise<Set<string> | null> {
  installedPromise ??= (async () => {
    if (Platform.OS !== 'android' || !ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
      return null;
    }
    try {
      const { installedLocales } = await ExpoSpeechRecognitionModule.getSupportedLocales({});
      return installedLocales.length ? new Set(installedLocales.map((l) => l.toLowerCase())) : null;
    } catch {
      return null;
    }
  })();
  return installedPromise;
}

/** After an offline pack download: look again on the next mic tap. */
export function forgetInstalledSpeechLocales() {
  installedPromise = null;
}

/**
 * True when on-device en-IN is installed (so the recognizer would switch languages) but
 * hi-IN isn't, so Hindi can't be switched to. False whenever that can't be known.
 */
export function missingHindiPack(installed: Set<string> | null): boolean {
  return !!installed && installed.has(LOCALE.toLowerCase()) && !installed.has('hi-in');
}

/**
 * On-device recognition when en-IN is installed (audio stays on the phone),
 * with language switching to whichever of hi-IN / mr-IN are installed.
 * Otherwise the default (network) recognizer in en-IN.
 */
async function recognitionOptions(): Promise<ExpoSpeechRecognitionOptions> {
  const installed = await installedSpeechLocales();
  if (!installed?.has(LOCALE.toLowerCase())) return {};
  const alternates = ALTERNATE_LOCALES.filter((l) => installed.has(l.toLowerCase()));
  return {
    requiresOnDeviceRecognition: true,
    androidIntentOptions: alternates.length
      ? {
          EXTRA_ENABLE_LANGUAGE_SWITCH:
            RecognizerIntentEnableLanguageSwitch.LANGUAGE_SWITCH_BALANCED,
          EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES: [LOCALE, ...alternates],
        }
      : undefined,
  };
}

/** Microphone allowed already (no prompt). */
export async function micAllowed(): Promise<boolean> {
  try {
    return (await ExpoSpeechRecognitionModule.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

async function ensurePermission(): Promise<boolean> {
  const current = await ExpoSpeechRecognitionModule.getPermissionsAsync();
  if (current.granted) return true;
  const asked = current.canAskAgain
    ? await ExpoSpeechRecognitionModule.requestPermissionsAsync()
    : current;
  if (asked.granted) return true;
  Alert.alert(
    'Microphone is off',
    'To speak your destination, allow Routly to use the microphone. You can still type in AI Mode.',
    asked.canAskAgain
      ? [{ text: 'OK' }]
      : [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open settings', onPress: () => void Linking.openSettings() },
        ],
  );
  return false;
}

interface VoiceInputOptions {
  /** Live (partial) transcript, for the text box. */
  onTranscript: (text: string) => void;
  /** The final transcript, after 1.5 s of silence or a second tap. */
  onDone: (text: string) => void;
  onError: (message: string) => void;
  /** Mic level 0..1 while listening (close mode's waveform); off when not given. */
  onVolume?: (level: number) => void;
  /**
   * False when the permission dialog can't be shown (over the lock screen): a missing
   * microphone permission is then reported through onError instead of asked for.
   */
  canPrompt?: () => boolean;
}

/**
 * Tap-to-talk speech-to-text for AI Mode: `toggle()` starts listening, a
 * second `toggle()` stops and submits. Also submits after 1.5 s of silence.
 */
export function useVoiceInput({
  onTranscript,
  onDone,
  onError,
  onVolume,
  canPrompt,
}: VoiceInputOptions) {
  const [listening, setListening] = useState(false);
  /** Tapped, but the recognizer hasn't started yet (permission, locale check). */
  const [starting, setStarting] = useState(false);
  const transcript = useRef('');
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Set once this session's text was handed over (no double submit). */
  const finished = useRef(false);
  /** This hook's id as the session owner (see `sessionOwner`). */
  const [self] = useState(() => Symbol('voice'));
  /** The recognizer answered this session's start. */
  const started = useRef(false);
  // Latest callbacks without re-subscribing the native listeners.
  const callbacks = useRef({ onTranscript, onDone, onError, onVolume, canPrompt });
  useEffect(() => {
    callbacks.current = { onTranscript, onDone, onError, onVolume, canPrompt };
  });
  const wantsVolume = useRef(!!onVolume);

  const clearSilence = () => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    silenceTimer.current = null;
  };

  const finish = useCallback(() => {
    clearSilence();
    if (finished.current) return;
    finished.current = true;
    ExpoSpeechRecognitionModule.stop();
    const text = transcript.current.trim();
    if (text) callbacks.current.onDone(text);
  }, []);

  useSpeechRecognitionEvent('start', () => {
    if (sessionOwner !== self) return;
    started.current = true;
    trace('start');
    setStarting(false);
    setListening(true);
  });
  useSpeechRecognitionEvent('end', () => {
    if (sessionOwner !== self) return;
    sessionOwner = null;
    trace('end', `words=${transcript.current.trim().split(/\s+/).filter(Boolean).length}`);
    setListening(false);
    // The recognizer ended on its own (e.g. final result): submit what we have.
    finish();
  });
  useSpeechRecognitionEvent('result', (e) => {
    if (sessionOwner !== self) return;
    trace('result', `final=${e.isFinal} chars=${e.results[0]?.transcript.length ?? 0}`);
    const text = e.results[0]?.transcript ?? '';
    if (!text || finished.current) return;
    transcript.current = text;
    callbacks.current.onTranscript(text);
    clearSilence();
    silenceTimer.current = setTimeout(finish, SILENCE_MS);
  });
  useSpeechRecognitionEvent('volumechange', (e) => {
    if (sessionOwner !== self) return;
    // -2 (silence) … 10 (loud).
    callbacks.current.onVolume?.(Math.min(1, Math.max(0, (e.value + 2) / 12)));
  });
  useSpeechRecognitionEvent('error', (e) => {
    if (sessionOwner !== self) return;
    trace('error', `${e.error} (${e.code ?? '-'}) ${e.message}`);
    clearSilence();
    setStarting(false);
    setListening(false);
    if (e.error === 'aborted') return;
    // Words were heard before the error: still use them.
    if (transcript.current.trim() && !finished.current) {
      finish();
      return;
    }
    finished.current = true;
    callbacks.current.onError(errorMessages[e.error] ?? 'Voice input stopped. Try again.');
  });

  useEffect(
    () => () => {
      clearSilence();
      // Only our own session: Home unmounting must not cut off close mode.
      if (sessionOwner === self) {
        sessionOwner = null;
        ExpoSpeechRecognitionModule.abort();
      }
    },
    [self],
  );

  const start = useCallback(async () => {
    setStarting(true);
    if (callbacks.current.canPrompt?.() === false && !(await micAllowed())) {
      setStarting(false);
      callbacks.current.onError(MIC_LOCKED_TEXT);
      return;
    }
    if (!(await ensurePermission())) {
      setStarting(false);
      return;
    }
    transcript.current = '';
    finished.current = false;
    sessionOwner = self;
    const extra = await recognitionOptions();
    trace(
      'options',
      `onDevice=${extra.requiresOnDeviceRecognition === true} switch=${
        extra.androidIntentOptions?.EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES?.join('/') ?? 'none'
      }`,
    );
    // A recognizer that never answers mustn't leave the mic stuck on "starting".
    started.current = false;
    setTimeout(() => {
      if (sessionOwner !== self || started.current) return;
      sessionOwner = null;
      ExpoSpeechRecognitionModule.abort();
      setStarting(false);
    }, START_TIMEOUT_MS);
    ExpoSpeechRecognitionModule.start({
      lang: LOCALE,
      interimResults: true,
      // One utterance per tap. Continuous (segmented) sessions returned empty
      // segments on Android after the first one.
      continuous: false,
      maxAlternatives: 1,
      contextualStrings: PUNE_WORDS,
      // Silence is handled by our own timer: Google's recognizer ended the
      // session with "no match" as speech began when given a silence length.
      ...extra,
      ...(wantsVolume.current
        ? { volumeChangeEventOptions: { enabled: true, intervalMillis: 100 } }
        : {}),
    });
  }, [self]);

  /** Stop listening and drop what was heard (no onDone), e.g. switching to typing. */
  const cancel = useCallback(() => {
    clearSilence();
    finished.current = true;
    transcript.current = '';
    setStarting(false);
    setListening(false);
    if (sessionOwner === self) {
      sessionOwner = null;
      ExpoSpeechRecognitionModule.abort();
    }
  }, [self]);

  const toggle = useCallback(() => {
    if (listening) finish();
    else if (!starting) void start();
  }, [listening, starting, finish, start]);

  return { listening, starting, toggle, cancel };
}

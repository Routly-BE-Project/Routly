import AsyncStorage from '@react-native-async-storage/async-storage';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/routly/Icon';
import { PressableBox } from '@/components/routly/PressableBox';
import { RText } from '@/components/routly/RText';
import { colors, fonts, radius } from '@/theme/routly';

import {
  forgetInstalledSpeechLocales,
  installedSpeechLocales,
  missingHindiPack,
} from '../useVoiceInput';

const DISMISSED_KEY = 'routly.hindiSpeechTip.dismissed';

/** Android's voice input settings (default recognizer and its offline languages). */
const VOICE_INPUT_SETTINGS = 'android.settings.VOICE_INPUT_SETTINGS';

/**
 * One-time tip in the app (never in close mode): voice would switch to Hindi, but the
 * offline Hindi pack isn't installed. Shown only when Android reports installed speech
 * languages (13+, on-device recognizer); dismissed for good once closed or used.
 */
export function HindiSpeechTip() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      const dismissed = await AsyncStorage.getItem(DISMISSED_KEY).catch(() => '1');
      if (dismissed || !missingHindiPack(await installedSpeechLocales())) return;
      if (live) setShow(true);
    })();
    return () => {
      live = false;
    };
  }, []);

  if (!show) return null;

  const dismiss = () => {
    setShow(false);
    void AsyncStorage.setItem(DISMISSED_KEY, '1').catch(() => {});
  };

  /** The system's Hindi download (Android 13+), else the voice input settings. */
  const install = async () => {
    dismiss();
    try {
      await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale: 'hi-IN' });
      forgetInstalledSpeechLocales();
    } catch {
      await Linking.sendIntent(VOICE_INPUT_SETTINGS).catch(() => Linking.openSettings());
    }
  };

  return (
    <View style={styles.tip}>
      <View style={styles.text}>
        <RText variant="body" size={14} family={fonts.semibold}>
          Install Hindi offline speech for better Hindi recognition
        </RText>
        <PressableBox onPress={() => void install()} accessibilityRole="button" hitSlop={8}>
          <RText variant="body" size={14} family={fonts.extrabold} color={colors.primary}>
            Open speech settings
          </RText>
        </PressableBox>
      </View>
      <PressableBox
        onPress={dismiss}
        accessibilityRole="button"
        accessibilityLabel="Dismiss tip"
        hitSlop={8}
      >
        <Icon name="close" size={18} color={colors.textSecondary} />
      </PressableBox>
    </View>
  );
}

const styles = StyleSheet.create({
  tip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: radius.card,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  text: { flex: 1, gap: 6 },
});

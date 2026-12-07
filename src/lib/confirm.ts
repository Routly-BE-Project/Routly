import { Alert, Platform } from 'react-native';

import { useChoiceStore } from './choiceStore';

/** Yes/no confirmation that also works on web (where Alert buttons are unsupported). */
export function confirm(
  title: string,
  message: string,
  confirmLabel: string,
  cancelLabel = 'Cancel',
): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(
      typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`),
    );
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: cancelLabel, style: 'cancel', onPress: () => resolve(false) },
        { text: confirmLabel, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/**
 * Pick one of several options in Routly's bottom sheet (ChoiceSheet); first option on web.
 * Resolves null on Cancel or dismiss.
 */
export function choose<T extends string>(
  title: string,
  options: readonly { value: T; label: string; hint?: string }[],
  message?: string,
): Promise<T | null> {
  if (Platform.OS === 'web') return Promise.resolve(options[0]?.value ?? null);
  return new Promise((resolve) => {
    useChoiceStore.getState().open({
      title,
      message,
      options,
      resolve: (v) => resolve(v as T | null),
    });
  });
}

import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useChoiceStore } from '@/lib/choiceStore';
import { colors, fonts, radius } from '@/theme/routly';

import { PressableBox } from './PressableBox';
import { RText } from './RText';

/**
 * Bottom sheet for `choose()` (src/lib/confirm.ts): a title, an optional line of context,
 * one row per option and Cancel. Mounted once at the root so every screen can use it.
 */
export function ChoiceSheet() {
  const request = useChoiceStore((s) => s.request);
  const answer = useChoiceStore((s) => s.answer);
  const insets = useSafeAreaInsets();
  const cancel = () => answer(null);

  return (
    <Modal
      visible={request !== null}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={cancel}
    >
      <Pressable
        style={styles.backdrop}
        onPress={cancel}
        accessibilityRole="button"
        accessibilityLabel="Cancel"
      />
      {request && (
        <View style={[styles.panel, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.grabber} />
          <View style={styles.header}>
            <RText variant="sectionTitle" size={20} accessibilityRole="header">
              {request.title}
            </RText>
            {request.message ? <RText variant="caption">{request.message}</RText> : null}
          </View>
          <View style={styles.list}>
            {request.options.map((o) => (
              <PressableBox
                key={o.value}
                onPress={() => answer(o.value)}
                style={styles.row}
                pressedStyle={styles.pressed}
                accessibilityRole="button"
                accessibilityLabel={o.hint ? `${o.label}. ${o.hint}` : o.label}
              >
                <View style={styles.badge}>
                  <RText variant="body" color={colors.primary} family={fonts.extrabold}>
                    {o.label.charAt(0)}
                  </RText>
                </View>
                <View style={styles.flex}>
                  <RText variant="body" size={16}>
                    {o.label}
                  </RText>
                  {o.hint ? <RText variant="caption">{o.hint}</RText> : null}
                </View>
                <RText variant="body" size={20} color={colors.textSecondary}>
                  ›
                </RText>
              </PressableBox>
            ))}
          </View>
          <PressableBox
            onPress={cancel}
            style={styles.cancel}
            pressedStyle={styles.pressed}
            accessibilityRole="button"
          >
            <RText variant="body" size={15} color={colors.textSecondary}>
              Cancel
            </RText>
          </PressableBox>
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: 20,
    gap: 14,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.handle,
  },
  header: { gap: 4, paddingTop: 6 },
  list: { gap: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryTint,
  },
  cancel: {
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.card,
  },
  pressed: { opacity: 0.6 },
});

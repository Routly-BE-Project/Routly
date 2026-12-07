import { StyleSheet } from 'react-native';

import { Icon } from '@/components/routly/Icon';
import { PressableBox } from '@/components/routly/PressableBox';
import { RText } from '@/components/routly/RText';
import { colors, fonts } from '@/theme/routly';

/** The "About this place" action: a compact link row ("ⓘ About Swargate"). */
export function AboutPlaceLink({ name, onPress }: { name: string; onPress: () => void }) {
  return (
    <PressableBox
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`About this place: ${name}`}
      hitSlop={6}
      style={styles.link}
      pressedStyle={styles.pressed}
    >
      <Icon name="info" size={16} color={colors.primary} />
      <RText
        variant="body"
        size={14}
        family={fonts.extrabold}
        color={colors.primary}
        numberOfLines={1}
        style={styles.text}
      >
        About {name}
      </RText>
    </PressableBox>
  );
}

const styles = StyleSheet.create({
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    minHeight: 32,
  },
  text: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
});

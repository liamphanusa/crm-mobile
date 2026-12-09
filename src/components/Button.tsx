import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { colors, radius, spacing } from '../theme';

type Props = { title: string; onPress: () => void; variant?: 'primary' | 'secondary'; disabled?: boolean; testID?: string };

export function Button({ title, onPress, variant = 'primary', disabled, testID }: Props) {
  const primary = variant === 'primary';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        primary ? styles.primary : styles.secondary,
        (pressed || disabled) && { opacity: disabled ? 0.5 : 0.85 },
      ]}
    >
      <Text style={[styles.label, { color: primary ? colors.textOnNavy : colors.bronze }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { paddingVertical: spacing.md, paddingHorizontal: spacing.xl, borderRadius: radius.md, alignItems: 'center' },
  primary: { backgroundColor: colors.bronze },
  secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.bronze },
  label: { fontSize: 15, fontWeight: '600' },
});

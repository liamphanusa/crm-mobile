import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card } from './Card';
import { colors, spacing, typography } from '../theme';

export function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <View style={styles.wrap}>
      <Card style={styles.card}>
        <View style={styles.accent} />
        <Text style={[typography.title, styles.center]}>{title}</Text>
        <Text style={[typography.body, styles.center, styles.hint]}>{hint}</Text>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.background, padding: spacing.xl, justifyContent: 'center' },
  card: { alignItems: 'center', gap: spacing.sm },
  accent: { width: 40, height: 3, borderRadius: 2, backgroundColor: colors.bronze, marginBottom: spacing.sm },
  center: { textAlign: 'center' },
  hint: { color: colors.textMuted },
});

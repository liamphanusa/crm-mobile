// Design system dùng chung (SAAS-PLAN §2.7): premium, layered, navy + vàng đồng, thẻ trắng nổi.
import { Platform, TextStyle, ViewStyle } from 'react-native';

export const colors = {
  navy: '#1d2431',
  navyLight: '#2a3446',
  bronze: '#9a7b2d',
  bronzeLight: '#b8993f',
  background: '#f4f5f8',
  card: '#ffffff',
  text: '#1d2431',
  textMuted: '#6b7385',
  textOnNavy: '#ffffff',
  border: '#e3e6ed',
  danger: '#b3261e',
  success: '#2e7d4f',
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export const fonts = {
  regular: Platform.select({ ios: 'System', default: 'sans-serif' }) as string,
  size: { caption: 12, body: 15, title: 18, heading: 24 },
} as const;

export const typography: Record<'heading' | 'title' | 'body' | 'caption', TextStyle> = {
  heading: { fontSize: fonts.size.heading, fontWeight: '700', color: colors.text },
  title: { fontSize: fonts.size.title, fontWeight: '600', color: colors.text },
  body: { fontSize: fonts.size.body, color: colors.text },
  caption: { fontSize: fonts.size.caption, color: colors.textMuted },
};

export const shadow: ViewStyle = {
  shadowColor: '#1d2431',
  shadowOpacity: 0.1,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 3,
};

export const theme = { colors, spacing, radius, fonts, typography, shadow };
export type Theme = typeof theme;

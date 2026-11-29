/** Reusable high-contrast building blocks (MASTER_PLAN §8.1 touch ergonomics). */

import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { COLORS, SIZES } from './theme';

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

interface BigButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'green' | 'crimson' | 'amber' | 'ink' | 'slate';
  height?: number;
  disabled?: boolean;
}

const VARIANT_COLORS: Record<NonNullable<BigButtonProps['variant']>, { fg: string; bg: string }> = {
  green: { fg: '#FFFFFF', bg: COLORS.green },
  crimson: { fg: '#FFFFFF', bg: COLORS.crimson },
  amber: { fg: '#FFFFFF', bg: COLORS.amber },
  ink: { fg: COLORS.canvas, bg: COLORS.ink },
  slate: { fg: COLORS.ink, bg: COLORS.slateSoft },
};

export function BigButton({ label, onPress, variant = 'amber', height = SIZES.primaryAction, disabled }: BigButtonProps) {
  const v = VARIANT_COLORS[variant];
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        styles.bigButton,
        { height, backgroundColor: v.bg, opacity: disabled ? 0.4 : pressed ? 0.85 : 1 },
      ]}
    >
      <Text style={[styles.bigButtonText, { color: v.fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Pill({ fg, bg, text }: { fg: string; bg: string; text: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text style={[styles.pillText, { color: fg }]}>{text}</Text>
    </View>
  );
}

export function Screen({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.screen, style]}>{children}</View>;
}

export function H1({ text, sub }: { text: string; sub?: string }) {
  return (
    <View style={styles.h1wrap}>
      <Text style={styles.h1}>{text}</Text>
      {sub ? <Text style={styles.h1sub}>{sub}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: SIZES.radius,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.space,
  },
  bigButton: {
    borderRadius: SIZES.radius,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  bigButtonText: {
    fontSize: SIZES.fontBig - 6,
    fontWeight: '800',
  },
  pill: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignSelf: 'flex-start',
  },
  pillText: { fontSize: SIZES.fontBody - 2, fontWeight: '700' },
  screen: {
    flex: 1,
    backgroundColor: COLORS.canvas,
    padding: SIZES.space,
    gap: SIZES.space,
  },
  h1wrap: { gap: 4, marginTop: 8 },
  h1: { fontSize: SIZES.fontBig, fontWeight: '900', color: COLORS.ink },
  h1sub: { fontSize: SIZES.fontBody, color: COLORS.slate },
});

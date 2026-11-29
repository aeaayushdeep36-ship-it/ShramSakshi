/** Reusable high-contrast building blocks (MASTER_PLAN §8.1 touch ergonomics). */

import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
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
  style?: StyleProp<ViewStyle>;
}

const VARIANT_COLORS: Record<NonNullable<BigButtonProps['variant']>, { fg: string; bg: string }> = {
  green: { fg: '#FFFFFF', bg: COLORS.green },
  crimson: { fg: '#FFFFFF', bg: COLORS.crimson },
  amber: { fg: '#FFFFFF', bg: COLORS.amber },
  ink: { fg: COLORS.canvas, bg: COLORS.ink },
  slate: { fg: COLORS.ink, bg: COLORS.slateSoft },
};

export function BigButton({ label, onPress, variant = 'amber', height = SIZES.primaryAction, disabled, style }: BigButtonProps) {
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
        style,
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

export function ScrollScreen({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <ScrollView style={styles.scrollRoot} contentContainerStyle={[styles.scrollContent, style]}>
      {children}
    </ScrollView>
  );
}

export function H1({ text, sub }: { text: string; sub?: string }) {
  return (
    <View style={styles.h1wrap}>
      <Text style={styles.h1}>{text}</Text>
      {sub ? <Text style={styles.h1sub}>{sub}</Text> : null}
    </View>
  );
}

/**
 * High-contrast 90-day BOCW Progress Ring (zero native SVG dependency — pure RN
 * layered ring + numeric badge so it never breaks Expo prebuild or sunlight readability).
 */
export function BocwProgressRing({
  days,
  target = 90,
  label,
}: {
  days: number;
  target?: number;
  label: string;
}) {
  const pct = Math.min(100, Math.round((days / target) * 100));
  const ringColor = days >= target ? COLORS.green : COLORS.amber;
  return (
    <View style={styles.ringRow}>
      <View style={[styles.ringOuter, { borderColor: COLORS.slateSoft }]}>
        <View
          style={[
            styles.ringArc,
            {
              borderColor: ringColor,
              borderTopColor: pct >= 25 ? ringColor : 'transparent',
              borderRightColor: pct >= 50 ? ringColor : 'transparent',
              borderBottomColor: pct >= 75 ? ringColor : 'transparent',
              borderLeftColor: pct >= 95 ? ringColor : pct > 0 ? ringColor : 'transparent',
            },
          ]}
        />
        <Text style={styles.ringValue}>{days}</Text>
        <Text style={styles.ringSub}>/{target}</Text>
      </View>
      <View style={styles.ringMeta}>
        <Text style={styles.ringTitle}>{`${days} / ${target} ${label}`}</Text>
        <View style={styles.barWrap}>
          <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: ringColor }]} />
        </View>
        <Text style={styles.ringPct}>{`${pct}% BOCW`}</Text>
      </View>
    </View>
  );
}

export interface TabItem {
  key: string;
  label: string;
  icon: string;
  active: boolean;
  onPress: () => void;
}

/** Strictly capped 3-tab bottom navigation bar (DASHBOARD_SPEC §2.2 / §3.2). */
export function BottomTabBar({ tabs }: { tabs: TabItem[] }) {
  return (
    <View style={styles.tabBar}>
      {tabs.map((tab) => (
        <Pressable
          key={tab.key}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab.active }}
          onPress={tab.onPress}
          style={[styles.tabBtn, tab.active && styles.tabBtnActive]}
        >
          <Text style={[styles.tabIcon, tab.active && styles.tabTextActive]}>{tab.icon}</Text>
          <Text style={[styles.tabLabel, tab.active && styles.tabTextActive]} numberOfLines={1}>
            {tab.label}
          </Text>
        </Pressable>
      ))}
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
    paddingHorizontal: 14,
  },
  bigButtonText: {
    fontSize: SIZES.fontBig - 8,
    fontWeight: '800',
  },
  pill: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    alignSelf: 'flex-start',
  },
  pillText: { fontSize: SIZES.fontBody - 3, fontWeight: '800' },
  screen: {
    flex: 1,
    backgroundColor: COLORS.canvas,
    padding: SIZES.space,
    gap: 12,
  },
  scrollRoot: {
    flex: 1,
    backgroundColor: COLORS.canvas,
  },
  scrollContent: {
    padding: SIZES.space,
    gap: 12,
    paddingBottom: 96,
  },
  h1wrap: { gap: 4, marginTop: 6 },
  h1: { fontSize: SIZES.fontBig - 2, fontWeight: '900', color: COLORS.ink },
  h1sub: { fontSize: SIZES.fontBody - 2, color: COLORS.slate, fontWeight: '600' },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  ringOuter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringArc: {
    position: 'absolute',
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 7,
  },
  ringValue: { fontSize: 20, fontWeight: '900', color: COLORS.ink, lineHeight: 22 },
  ringSub: { fontSize: 11, fontWeight: '800', color: COLORS.slate },
  ringMeta: { flex: 1, gap: 6 },
  ringTitle: { fontSize: 15, fontWeight: '800', color: COLORS.ink },
  barWrap: { height: 10, borderRadius: 999, backgroundColor: COLORS.slateSoft, overflow: 'hidden' },
  barFill: { height: 10, borderRadius: 999 },
  ringPct: { fontSize: 12, fontWeight: '800', color: COLORS.slate },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 8,
    paddingHorizontal: 8,
    gap: 6,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    minHeight: 54,
  },
  tabBtnActive: {
    backgroundColor: '#FEF3C7',
  },
  tabIcon: { fontSize: 18, color: COLORS.slate },
  tabLabel: { fontSize: 12, fontWeight: '800', color: COLORS.slate, marginTop: 2 },
  tabTextActive: { color: COLORS.amberDark },
});

/** Reusable UX4G 3.0 Civic-DPI building blocks (sunlight-readable, thumb-zone ergonomics). */

import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { COLORS, SIZES } from './theme';

export function Card({
  children,
  style,
  accentColor,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accentColor?: string;
}) {
  return (
    <View
      style={[
        styles.card,
        accentColor ? { borderLeftWidth: 4, borderLeftColor: accentColor } : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}

interface BigButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'green' | 'crimson' | 'amber' | 'ink' | 'slate' | 'indigo' | 'teal';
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
  indigo: { fg: '#FFFFFF', bg: COLORS.civicIndigo },
  teal: { fg: '#FFFFFF', bg: COLORS.teal },
};

export function BigButton({
  label,
  onPress,
  variant = 'amber',
  height = SIZES.primaryAction,
  disabled,
  style,
}: BigButtonProps) {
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
        { height, backgroundColor: v.bg, opacity: disabled ? 0.4 : pressed ? 0.86 : 1 },
        style,
      ]}
    >
      <Text style={[styles.bigButtonText, { color: v.fg }]} numberOfLines={2}>
        {label}
      </Text>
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
 * Animated 90-day BOCW Progress Ring (pure RN layered ring + animated bar sweep).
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

  const progressAnim = useSharedValue(0);
  const ringScale = useSharedValue(0.92);

  useEffect(() => {
    progressAnim.value = withTiming(pct, { duration: 750, easing: Easing.out(Easing.cubic) });
    ringScale.value = withSpring(1, { damping: 14, stiffness: 180 });
  }, [pct, progressAnim, ringScale]);

  const barStyle = useAnimatedStyle(() => ({
    width: `${progressAnim.value}%`,
  }));

  const ringAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: ringScale.value }],
  }));

  return (
    <View style={styles.ringRow}>
      <Animated.View style={[styles.ringOuter, { borderColor: COLORS.slateSoft }, ringAnimStyle]}>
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
      </Animated.View>
      <View style={styles.ringMeta}>
        <Text style={styles.ringTitle}>{`${days} / ${target} ${label}`}</Text>
        <View style={styles.barWrap}>
          <Animated.View style={[styles.barFill, { backgroundColor: ringColor }, barStyle]} />
        </View>
        <Text style={styles.ringPct}>{`${pct}% BOCW`}</Text>
      </View>
    </View>
  );
}

/** 5-bar animated spoken waveform indicator for Readback bottom sheet. */
export function SpeakingWaveform({ active = true }: { active?: boolean }) {
  const delays = [0, 120, 240, 160, 80];
  return (
    <View style={styles.waveRow}>
      {delays.map((d, i) => (
        <WaveBar key={i} delay={d} active={active} />
      ))}
    </View>
  );
}

function WaveBar({ delay, active }: { delay: number; active: boolean }) {
  const h = useSharedValue(6);
  useEffect(() => {
    if (active) {
      h.value = withDelay(
        delay,
        withRepeat(
          withSequence(withTiming(22, { duration: 280 }), withTiming(6, { duration: 280 })),
          -1,
          false,
        ),
      );
    } else {
      h.value = withTiming(6, { duration: 150 });
    }
  }, [active, delay, h]);

  const anim = useAnimatedStyle(() => ({ height: h.value }));
  return <Animated.View style={[styles.waveBar, anim]} />;
}

/** Spring-animated Spoken Readback Bottom Sheet over dimmed backdrop. */
export function ReadbackSheet({ children }: { children: React.ReactNode }) {
  const translateY = useSharedValue(180);
  const backdropOpacity = useSharedValue(0);

  useEffect(() => {
    backdropOpacity.value = withTiming(1, { duration: 200 });
    translateY.value = withSpring(0, { damping: 18, stiffness: 220 });
  }, [backdropOpacity, translateY]);

  const sheetAnim = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const backdropAnim = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  return (
    <Animated.View style={[styles.sheetBackdrop, backdropAnim]}>
      <Animated.View style={[styles.sheetPanel, sheetAnim]}>{children}</Animated.View>
    </Animated.View>
  );
}

export interface TabItem {
  key: string;
  label: string;
  icon: string;
  active: boolean;
  onPress: () => void;
}

/** Crisp white 3-tab bottom navigation bar with active saffron top indicator bar. */
export function BottomTabBar({ tabs }: { tabs: TabItem[] }) {
  return (
    <View style={styles.tabBar}>
      {tabs.map((tab) => (
        <Pressable
          key={tab.key}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab.active }}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            tab.onPress();
          }}
          style={[styles.tabBtn, tab.active && styles.tabBtnActive]}
        >
          {tab.active ? <View style={styles.tabIndicator} /> : null}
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
    shadowColor: '#14171A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  bigButton: {
    borderRadius: SIZES.radius,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingHorizontal: 14,
  },
  bigButtonText: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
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
    paddingBottom: 100,
  },
  h1wrap: { gap: 4, marginTop: 4 },
  h1: { fontSize: SIZES.fontBig - 2, fontWeight: '900', color: COLORS.ink },
  h1sub: { fontSize: SIZES.fontBody - 2, color: COLORS.slate, fontWeight: '600' },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  ringOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringArc: {
    position: 'absolute',
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 7,
  },
  ringValue: { fontSize: 21, fontWeight: '900', color: COLORS.ink, lineHeight: 23, fontVariant: ['tabular-nums'] },
  ringSub: { fontSize: 11, fontWeight: '800', color: COLORS.slate, fontVariant: ['tabular-nums'] },
  ringMeta: { flex: 1, gap: 6 },
  ringTitle: { fontSize: 15, fontWeight: '800', color: COLORS.ink },
  barWrap: { height: 10, borderRadius: 999, backgroundColor: COLORS.slateSoft, overflow: 'hidden' },
  barFill: { height: 10, borderRadius: 999 },
  ringPct: { fontSize: 12, fontWeight: '800', color: COLORS.slate },
  waveRow: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24 },
  waveBar: { width: 4, borderRadius: 2, backgroundColor: COLORS.teal },
  sheetBackdrop: {
    position: 'absolute',
    inset: 0,
    backgroundColor: 'rgba(20, 23, 26, 0.35)',
    justifyContent: 'flex-end',
    padding: 12,
    zIndex: 40,
  },
  sheetPanel: {
    backgroundColor: COLORS.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 10,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    paddingTop: 4,
    paddingBottom: 10,
    paddingHorizontal: 8,
    gap: 6,
    minHeight: 60,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 12,
    minHeight: 52,
    position: 'relative',
  },
  tabBtnActive: {
    backgroundColor: COLORS.amberSoft,
  },
  tabIndicator: {
    position: 'absolute',
    top: -4,
    left: '20%',
    right: '20%',
    height: 3,
    borderRadius: 2,
    backgroundColor: COLORS.amber,
  },
  tabIcon: { fontSize: 18, color: COLORS.slate },
  tabLabel: { fontSize: 12, fontWeight: '800', color: COLORS.slate, marginTop: 2 },
  tabTextActive: { color: COLORS.amberDark },
});

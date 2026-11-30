import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from './theme';

/**
 * Custom ShramSakshi Shield + Microphone geometric emblem.
 * Strictly NOT the State Emblem of India (legal emblem compliance).
 */
export function ShramSakshiEmblem({ size = 36 }: { size?: number }) {
  return (
    <View
      style={[
        styles.emblemOuter,
        {
          width: size,
          height: size,
          borderRadius: size * 0.28,
        },
      ]}
    >
      <View style={styles.micHead} />
      <View style={styles.micStem} />
      <View style={styles.micBase} />
    </View>
  );
}

export function TricolorRibbon() {
  return (
    <View style={styles.ribbon}>
      <View style={[styles.ribbonSeg, { backgroundColor: COLORS.tricolorSaffron }]} />
      <View style={[styles.ribbonSeg, { backgroundColor: COLORS.tricolorWhite }]} />
      <View style={[styles.ribbonSeg, { backgroundColor: COLORS.tricolorGreen }]} />
    </View>
  );
}

interface CivicHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightLabel?: string;
  onRightPress?: () => void;
}

export function CivicHeader({ title, subtitle, onBack, rightLabel, onRightPress }: CivicHeaderProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.wrapper, { paddingTop: Math.max(insets.top, 8) }]}>
      <TricolorRibbon />
      <View style={styles.row}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            onPress={onBack}
            style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.75 }]}
          >
            <Text style={styles.backText}>←</Text>
          </Pressable>
        ) : (
          <ShramSakshiEmblem size={38} />
        )}

        <View style={styles.titleWrap}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>

        {onRightPress && rightLabel ? (
          <Pressable
            accessibilityRole="button"
            onPress={onRightPress}
            style={({ pressed }) => [styles.rightBtn, pressed && { opacity: 0.8 }]}
          >
            <Text style={styles.rightBtnText} numberOfLines={1}>
              {rightLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: COLORS.civicIndigo,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 4,
  },
  ribbon: {
    flexDirection: 'row',
    height: 3,
    width: '100%',
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  ribbonSeg: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  emblemOuter: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micHead: {
    width: 8,
    height: 12,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  micStem: {
    width: 2,
    height: 4,
    backgroundColor: COLORS.tricolorSaffron,
    marginTop: 1,
  },
  micBase: {
    width: 10,
    height: 2,
    borderRadius: 1,
    backgroundColor: COLORS.tricolorSaffron,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  titleWrap: { flex: 1, gap: 2 },
  title: { color: '#FFFFFF', fontSize: 18, fontWeight: '900', letterSpacing: 0.2 },
  subtitle: { color: '#CBD5E1', fontSize: 12, fontWeight: '700' },
  rightBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  rightBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});

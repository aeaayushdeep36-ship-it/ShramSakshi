import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { COLORS, SIZES } from './theme';

export type VoiceOrbMode = 'IDLE' | 'RECORDING' | 'PROCESSING';

interface VoiceOrbProps {
  mode: VoiceOrbMode;
  disabled?: boolean;
  idleLabel: string;
  recordingLabel?: string;
  processingLabel?: string;
  maxSeconds?: number;
  onStart: () => void;
  onStop: () => void;
}

/**
 * 112px Marigold-Saffron Push-to-Talk Voice Orb with:
 * - Hybrid Hold-OR-Tap-to-Stop (never hangs if onPressOut is swallowed)
 * - Idle subtle breathing halo (1.0 -> 1.03)
 * - Recording crimson state + 2 staggered acoustic wave rings + 15s countdown
 * - Processing rotating saffron arc
 */
export function VoiceOrb({
  mode,
  disabled,
  idleLabel,
  recordingLabel = 'रोकने के लिए दबाएं / Tap to Stop',
  processingLabel = 'समझ रहा हूँ...',
  maxSeconds = 15,
  onStart,
  onStop,
}: VoiceOrbProps) {
  const pressedAtRef = useRef<number>(0);
  const [secondsLeft, setSecondsLeft] = useState(maxSeconds);

  const idleScale = useSharedValue(1);
  const wave1 = useSharedValue(0);
  const wave2 = useSharedValue(0);
  const spin = useSharedValue(0);

  useEffect(() => {
    if (mode === 'IDLE') {
      idleScale.value = withRepeat(
        withSequence(
          withTiming(1.035, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
        ),
        -1,
        false,
      );
      wave1.value = 0;
      wave2.value = 0;
      spin.value = 0;
    } else if (mode === 'RECORDING') {
      idleScale.value = withTiming(1.04, { duration: 180 });
      wave1.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.out(Easing.ease) }), -1, false);
      wave2.value = withDelay(
        600,
        withRepeat(withTiming(1, { duration: 1200, easing: Easing.out(Easing.ease) }), -1, false),
      );
      spin.value = 0;
    } else {
      idleScale.value = withTiming(1, { duration: 180 });
      wave1.value = 0;
      wave2.value = 0;
      spin.value = withRepeat(withTiming(360, { duration: 900, easing: Easing.linear }), -1, false);
    }
  }, [idleScale, mode, spin, wave1, wave2]);

  useEffect(() => {
    if (mode !== 'RECORDING') {
      setSecondsLeft(maxSeconds);
      return;
    }
    setSecondsLeft(maxSeconds);
    const id = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [maxSeconds, mode]);

  const orbAnim = useAnimatedStyle(() => ({
    transform: [{ scale: idleScale.value }],
  }));

  const wave1Style = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + wave1.value * 0.55 }],
    opacity: mode === 'RECORDING' ? (1 - wave1.value) * 0.45 : 0,
  }));

  const wave2Style = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + wave2.value * 0.55 }],
    opacity: mode === 'RECORDING' ? (1 - wave2.value) * 0.45 : 0,
  }));

  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));

  const bgColor =
    mode === 'RECORDING' ? COLORS.crimson : mode === 'PROCESSING' ? COLORS.civicIndigo : COLORS.amber;

  return (
    <View style={styles.wrap}>
      <View style={styles.orbStage}>
        {mode === 'IDLE' ? <View style={styles.idleHalo} /> : null}
        <Animated.View style={[styles.waveRing, wave1Style]} />
        <Animated.View style={[styles.waveRing, wave2Style]} />
        {mode === 'PROCESSING' ? <Animated.View style={[styles.spinnerArc, spinStyle]} /> : null}

        <Animated.View style={orbAnim}>
          <Pressable
            accessibilityRole="button"
            disabled={disabled || mode === 'PROCESSING'}
            onPressIn={() => {
              if (mode === 'RECORDING') {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onStop();
                return;
              }
              if (mode === 'IDLE') {
                pressedAtRef.current = Date.now();
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
                onStart();
              }
            }}
            onPressOut={() => {
              if (mode === 'RECORDING' && Date.now() - pressedAtRef.current > 400) {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onStop();
              }
            }}
            onTouchCancel={() => {
              if (mode === 'RECORDING') {
                onStop();
              }
            }}
            style={({ pressed }) => [
              styles.orb,
              { backgroundColor: bgColor, opacity: disabled ? 0.45 : pressed ? 0.92 : 1 },
            ]}
          >
            <Text style={styles.orbIcon}>{mode === 'RECORDING' ? '⏹' : mode === 'PROCESSING' ? '⏳' : '🎙'}</Text>
            {mode === 'RECORDING' ? (
              <Text style={styles.countdown}>{`${secondsLeft}s`}</Text>
            ) : null}
          </Pressable>
        </Animated.View>
      </View>

      <Text style={[styles.label, mode === 'RECORDING' && { color: COLORS.crimson }]}>
        {mode === 'RECORDING' ? recordingLabel : mode === 'PROCESSING' ? processingLabel : idleLabel}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 10 },
  orbStage: {
    width: SIZES.ptt + 44,
    height: SIZES.ptt + 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  idleHalo: {
    position: 'absolute',
    width: SIZES.ptt + 20,
    height: SIZES.ptt + 20,
    borderRadius: (SIZES.ptt + 20) / 2,
    backgroundColor: 'rgba(217, 119, 6, 0.14)',
  },
  waveRing: {
    position: 'absolute',
    width: SIZES.ptt,
    height: SIZES.ptt,
    borderRadius: SIZES.ptt / 2,
    borderWidth: 3,
    borderColor: COLORS.crimson,
    backgroundColor: 'rgba(185, 28, 28, 0.12)',
  },
  spinnerArc: {
    position: 'absolute',
    width: SIZES.ptt + 18,
    height: SIZES.ptt + 18,
    borderRadius: (SIZES.ptt + 18) / 2,
    borderWidth: 4,
    borderColor: 'transparent',
    borderTopColor: COLORS.amber,
    borderRightColor: COLORS.amber,
  },
  orb: {
    width: SIZES.ptt,
    height: SIZES.ptt,
    borderRadius: SIZES.ptt / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 8,
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  orbIcon: { fontSize: 40, color: '#FFFFFF' },
  countdown: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  label: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.ink,
    textAlign: 'center',
  },
});

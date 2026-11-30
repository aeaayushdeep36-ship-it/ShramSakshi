import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage } from '@/src/i18n';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { COLORS, SIZES } from '@/src/ui/theme';
import { expoVoiceIo } from '@/src/voice/expoVoice';

/** Onboarding step 2: role cards — Worker (Mazdoor) or Contractor (Thekedar). */
export default function RoleSelectScreen() {
  const router = useRouter();
  const { lang } = useApp();

  useEffect(() => {
    const def = getLanguage(lang);
    expoVoiceIo.speak(t(lang, 'role_question'), def.ttsLocale).catch(() => {});
  }, [lang]);

  const pick = (role: 'WORKER' | 'CONTRACTOR') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    expoVoiceIo.stopSpeaking().catch(() => {});
    router.push(`/profile-setup?role=${role}`);
  };

  return (
    <View style={styles.root}>
      <CivicHeader
        title="ShramSakshi · Role"
        subtitle={t(lang, 'role_question')}
        onBack={() => router.back()}
      />
      <View style={styles.body}>
        <Pressable
          style={({ pressed }) => [styles.card, { borderLeftColor: COLORS.amber }, pressed && { opacity: 0.88 }]}
          onPress={() => pick('WORKER')}
        >
          <Text style={styles.icon}>👷</Text>
          <Text style={styles.label}>{t(lang, 'role_worker')}</Text>
          <Text style={styles.caption}>Voice Work Diary · 90-Day BOCW · Wage Evidence</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.card, { borderLeftColor: COLORS.civicIndigo }, pressed && { opacity: 0.88 }]}
          onPress={() => pick('CONTRACTOR')}
        >
          <Text style={styles.icon}>🧰</Text>
          <Text style={styles.label}>{t(lang, 'role_contractor')}</Text>
          <Text style={styles.caption}>Form IX / IV / XVI · Crew Roster · Mismatch Alerts</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.canvas },
  body: { flex: 1, padding: SIZES.space, gap: 16, justifyContent: 'center' },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderLeftWidth: 5,
    borderRadius: SIZES.radius,
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 18,
    gap: 8,
    shadowColor: '#14171A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  icon: { fontSize: 52 },
  label: { fontSize: 26, fontWeight: '900', color: COLORS.ink },
  caption: { fontSize: 13, fontWeight: '700', color: COLORS.slate, textAlign: 'center' },
});

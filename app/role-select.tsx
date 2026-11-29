import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage } from '@/src/i18n';
import { Screen, H1 } from '@/src/ui/blocks';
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
    expoVoiceIo.stopSpeaking().catch(() => {});
    router.push(`/profile-setup?role=${role}`);
  };

  return (
    <Screen>
      <H1 text={t(lang, 'role_question')} />
      <View style={styles.cards}>
        <Pressable style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]} onPress={() => pick('WORKER')}>
          <Text style={styles.icon}>👷</Text>
          <Text style={styles.label}>{t(lang, 'role_worker')}</Text>
        </Pressable>
        <Pressable style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]} onPress={() => pick('CONTRACTOR')}>
          <Text style={styles.icon}>🧰</Text>
          <Text style={styles.label}>{t(lang, 'role_contractor')}</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cards: { gap: 16, marginTop: 8 },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius,
    alignItems: 'center',
    paddingVertical: 40,
    gap: 10,
  },
  icon: { fontSize: 56 },
  label: { fontSize: SIZES.fontBig, fontWeight: '900', color: COLORS.ink },
});

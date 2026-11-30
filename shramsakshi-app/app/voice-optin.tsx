import { useEffect } from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage } from '@/src/i18n';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { Card, BigButton, Pill } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';
import { expoKv, expoVoiceIo } from '@/src/voice/expoVoice';

/** Onboarding step 1: voice-assistance opt-in in UX4G 3.0 Civic-DPI styling. */
export default function VoiceOptinScreen() {
  const router = useRouter();
  const { lang } = useApp();

  useEffect(() => {
    const def = getLanguage(lang);
    expoVoiceIo.speak(`${t(lang, 'voice_optin_title')}. ${t(lang, 'voice_optin_body')}`, def.ttsLocale).catch(() => {});
  }, [lang]);

  const choose = async (voice: boolean) => {
    await expoVoiceIo.stopSpeaking().catch(() => {});
    await expoKv.set('pending_voice_mode', voice ? '1' : '0');
    router.push('/role-select');
  };

  return (
    <View style={styles.root}>
      <CivicHeader
        title="ShramSakshi · Voice Setup"
        subtitle={getLanguage(lang).nativeName}
        onBack={() => router.back()}
      />
      <View style={styles.body}>
        <Card style={styles.heroCard} accentColor={COLORS.amber}>
          <Pill fg={COLORS.teal} bg={COLORS.tealSoft} text="🎙 Hands-Free Voice Guidance" />
          <Text style={styles.title}>{t(lang, 'voice_optin_title')}</Text>
          <Text style={styles.sub}>{t(lang, 'voice_optin_body')}</Text>
        </Card>

        <View style={styles.actions}>
          <BigButton label={`🎙  ${t(lang, 'continue')}`} onPress={() => choose(true)} variant="green" />
          <BigButton label={`✍  ${t(lang, 'cancel')}`} onPress={() => choose(false)} variant="indigo" />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.canvas },
  body: { flex: 1, padding: SIZES.space, justifyContent: 'space-between', paddingBottom: 32 },
  heroCard: { gap: 12, marginTop: 8 },
  title: { fontSize: 24, fontWeight: '900', color: COLORS.ink },
  sub: { fontSize: 16, fontWeight: '600', color: COLORS.slate, lineHeight: 22 },
  actions: { gap: 12 },
});

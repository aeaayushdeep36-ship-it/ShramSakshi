import { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage } from '@/src/i18n';
import { Screen, H1, BigButton } from '@/src/ui/blocks';
import { expoKv, expoVoiceIo } from '@/src/voice/expoVoice';

/**
 * Onboarding step 1: the voice-assistance popup (Continue = voice mode / Cancel = manual).
 * The question is SPOKEN in the chosen language — zero-reading principle.
 */
export default function VoiceOptinScreen() {
  const router = useRouter();
  const { lang } = useApp();

  useEffect(() => {
    const def = getLanguage(lang);
    expoVoiceIo.speak(`${t(lang, 'voice_optin_title')}. ${t(lang, 'voice_optin_body')}`, def.ttsLocale).catch(() => {});
  }, [lang]);

  const choose = async (voice: boolean) => {
    await expoVoiceIo.stopSpeaking().catch(() => {});
    // Voice mode is stored per-profile at creation; pending choice rides through KV.
    await expoKv.set('pending_voice_mode', voice ? '1' : '0');
    router.push('/role-select');
  };

  return (
    <Screen>
      <H1 text={t(lang, 'voice_optin_title')} sub={t(lang, 'voice_optin_body')} />
      <View style={styles.actions}>
        <BigButton label={`🎙  ${t(lang, 'continue')}`} onPress={() => choose(true)} variant="green" />
        <BigButton label={`✍  ${t(lang, 'cancel')}`} onPress={() => choose(false)} variant="ink" />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { gap: 14, marginTop: 12 },
});

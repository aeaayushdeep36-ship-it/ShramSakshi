import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LANGUAGES, t, getLanguage, type LanguageCode } from '@/src/i18n';
import { useApp } from '@/src/state/appContext';
import { Screen, H1 } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';
import { expoVoiceIo } from '@/src/voice/expoVoice';

/** Onboarding step 0 (MASTER_PLAN §8.0): language cards — spoken prompts need a language first. */
export default function LanguageScreen() {
  const router = useRouter();
  const { setLang } = useApp();

  const pick = async (code: LanguageCode) => {
    await setLang(code);
    // Audible confirmation in the chosen language (fallback locales speak Hindi).
    const def = getLanguage(code);
    expoVoiceIo.speak(t(code, 'voice_optin_title'), def.ttsLocale).catch(() => {});
    router.push('/voice-optin');
  };

  return (
    <Screen>
      <H1 text="भाषा चुनें / Choose language" />
      <View style={styles.grid}>
        {LANGUAGES.map((l) => (
          <Pressable
            key={l.code}
            accessibilityRole="button"
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}
            onPress={() => pick(l.code)}
          >
            <Text style={styles.native}>{l.nativeName}</Text>
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius,
    minWidth: '47%',
    flexGrow: 1,
    alignItems: 'center',
    paddingVertical: 26,
  },
  native: { fontSize: 26, fontWeight: '800', color: COLORS.ink },
});

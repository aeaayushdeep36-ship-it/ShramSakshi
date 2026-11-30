import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { LANGUAGES, t, getLanguage, type LanguageCode } from '@/src/i18n';
import { useApp } from '@/src/state/appContext';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { Card } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';
import { expoVoiceIo } from '@/src/voice/expoVoice';

/** Onboarding step 0: language cards — redirects immediately if already signed in. */
export default function LanguageScreen() {
  const router = useRouter();
  const { ready, profile, lang, setLang } = useApp();

  useEffect(() => {
    if (ready && profile) {
      router.replace(profile.role === 'CONTRACTOR' ? '/contractor' : '/');
    }
  }, [ready, profile, router]);

  if (ready && profile) return null;

  const pick = async (code: LanguageCode) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    await setLang(code);
    const def = getLanguage(code);
    expoVoiceIo.speak(t(code, 'voice_optin_title'), def.ttsLocale).catch(() => {});
    router.push('/voice-optin');
  };

  return (
    <View style={styles.root}>
      <CivicHeader
        title="ShramSakshi · श्रमसाक्षी"
        subtitle="भाषा चुनें / Choose Your Language"
      />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.grid}>
          {LANGUAGES.map((l) => {
            const selected = lang === l.code;
            return (
              <Pressable
                key={l.code}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.card,
                  selected && styles.cardSelected,
                  pressed && { opacity: 0.85 },
                ]}
                onPress={() => pick(l.code)}
              >
                {selected ? (
                  <View style={styles.checkBadge}>
                    <Text style={styles.checkText}>✓</Text>
                  </View>
                ) : null}
                <Text style={styles.native}>{l.nativeName}</Text>
                <Text style={styles.sub}>{l.code.toUpperCase()}</Text>
              </Pressable>
            );
          })}
        </View>

        <Card style={styles.voiceHintCard} accentColor={COLORS.amber}>
          <Text style={styles.voiceHintTitle}>🎙 Voice-First Civic Evidence Vault</Text>
          <Text style={styles.voiceHintBody}>
            Tap any language above to continue with voice-guided setup. Works offline on ₹0 free tier.
          </Text>
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.canvas },
  body: { padding: SIZES.space, gap: 16, paddingBottom: 36 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius,
    minWidth: '47%',
    flexGrow: 1,
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 12,
    position: 'relative',
    shadowColor: '#14171A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
  },
  cardSelected: {
    borderColor: COLORS.amber,
    borderWidth: 2,
    backgroundColor: '#FFFBEB',
  },
  checkBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  native: { fontSize: 24, fontWeight: '900', color: COLORS.ink },
  sub: { fontSize: 11, fontWeight: '800', color: COLORS.slate, marginTop: 4 },
  voiceHintCard: { marginTop: 4, gap: 4 },
  voiceHintTitle: { fontSize: 15, fontWeight: '900', color: COLORS.ink },
  voiceHintBody: { fontSize: 13, fontWeight: '600', color: COLORS.slate, lineHeight: 18 },
});

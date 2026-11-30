import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage } from '@/src/i18n';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { Card, BigButton } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';
import { listProfiles, activateProfile } from '@/src/db/repository';
import { getDriver } from '@/src/db/appDb';
import { setActiveProfileId, matchRecoveryCode } from '@/src/session/session';
import { expoVoiceIo } from '@/src/voice/expoVoice';

interface ProfileLite {
  id: string;
  role: 'WORKER' | 'CONTRACTOR';
  name: string;
  recovery_code_hash: string | null;
}

/** Restore screen in UX4G 3.0 Civic-DPI styling. */
export default function RestoreScreen() {
  const router = useRouter();
  const { lang, kv, reloadProfile } = useApp();
  const [profiles, setProfiles] = useState<ProfileLite[]>([]);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listProfiles(getDriver()).then(setProfiles).catch(() => setProfiles([]));
  }, []);

  const enter = useCallback(
    async (id: string) => {
      await activateProfile(getDriver(), id);
      await setActiveProfileId(kv, id);
      await reloadProfile();
      const role = profiles.find((p) => p.id === id)?.role ?? 'WORKER';
      router.replace(role === 'CONTRACTOR' ? '/contractor' : '/');
    },
    [kv, profiles, reloadProfile, router],
  );

  const restoreByCode = useCallback(async () => {
    const all = await listProfiles(getDriver());
    const id = await matchRecoveryCode(all, code);
    if (!id) {
      setError(t(lang, 'recovery_invalid'));
      expoVoiceIo.speak(t(lang, 'recovery_invalid'), getLanguage(lang).ttsLocale).catch(() => {});
      return;
    }
    await enter(id);
  }, [code, enter, lang]);

  return (
    <View style={styles.root}>
      <CivicHeader
        title={t(lang, 'restore_title')}
        subtitle="ShramSakshi Account Recovery"
        onBack={() => router.back()}
      />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.list}>
          {profiles.map((p) => (
            <Card key={p.id} accentColor={COLORS.green}>
              <Text style={styles.name}>
                {p.name} · {p.role === 'WORKER' ? t(lang, 'role_worker') : t(lang, 'role_contractor')}
              </Text>
              <BigButton label={t(lang, 'continue_as')} variant="green" onPress={() => enter(p.id).catch(() => {})} />
            </Card>
          ))}
        </View>
        <Card accentColor={COLORS.amber}>
          <Text style={styles.codeLabel}>{t(lang, 'recovery_prompt')}</Text>
          <TextInput
            style={styles.codeInput}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={16}
            value={code}
            onChangeText={(v) => {
              setCode(v);
              setError(null);
            }}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <BigButton
            label={t(lang, 'confirm')}
            variant="amber"
            onPress={() => restoreByCode().catch(() => {})}
            disabled={code.trim().length < 12}
          />
        </Card>
        <Pressable onPress={() => router.replace('/language')}>
          <Text style={styles.newLink}>+ {t(lang, 'new_site')}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.canvas },
  body: { padding: SIZES.space, gap: 14, paddingBottom: 40 },
  list: { gap: 12 },
  name: { fontSize: 19, fontWeight: '800', color: COLORS.ink, marginBottom: 10 },
  codeLabel: { fontSize: 16, fontWeight: '800', color: COLORS.ink, marginBottom: 8 },
  codeInput: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius,
    fontSize: 22,
    letterSpacing: 2,
    padding: 12,
    textAlign: 'center',
    color: COLORS.ink,
    backgroundColor: COLORS.canvas,
    marginBottom: 12,
  },
  error: { color: COLORS.crimson, fontWeight: '800', marginBottom: 8 },
  newLink: { fontSize: 16, fontWeight: '800', color: COLORS.civicIndigo, textAlign: 'center', padding: 8 },
});

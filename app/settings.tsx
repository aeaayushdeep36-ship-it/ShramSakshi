import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/src/state/appContext';
import { t, LANGUAGES, type LanguageCode } from '@/src/i18n';
import { Screen, H1, Card, BigButton } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';
import { updateProfile, insertProfile, listProfiles, activateProfile } from '@/src/db/repository';
import { getDriver } from '@/src/db/appDb';
import { clearSession } from '@/src/session/session';
import { randomUuid } from '@/src/voice/expoVoice';

/**
 * Settings (MASTER_PLAN §8.0 + DASHBOARD_SPEC §5.5): voice on/off, language,
 * demo Role Switcher (Worker ⇄ Contractor on one phone), and the BOCW Kit
 * (government fields, fillable later — DPDP data minimization).
 */
export default function SettingsScreen() {
  const router = useRouter();
  const { lang, profile, driver, kv, reloadProfile } = useApp();
  const [kit, setKit] = useState({ dob: '', gender: '', home_state: '', bank_account: '', bank_ifsc: '' });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!profile) return;
    listProfiles(driver).then((all) => {
      const me = all.find((p) => p.id === profile.id);
      if (me) {
        setKit({
          dob: me.dob ?? '',
          gender: me.gender ?? '',
          home_state: me.home_state ?? '',
          bank_account: me.bank_account ?? '',
          bank_ifsc: me.bank_ifsc ?? '',
        });
      }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  const toggleVoice = useCallback(
    async (on: boolean) => {
      if (!profile) return;
      await updateProfile(driver, profile.id, { voice_mode: on });
      await reloadProfile();
    },
    [driver, profile, reloadProfile],
  );

  const pickLanguage = useCallback(
    async (code: LanguageCode) => {
      // Persist on BOTH the profile (reloadProfile reads it back) and the session KV.
      if (profile) await updateProfile(driver, profile.id, { language: code });
      await kv.set('app_language', code);
      await reloadProfile();
    },
    [driver, kv, profile, reloadProfile],
  );

  const switchRole = useCallback(async () => {
    if (!profile) return;
    const nextRole = profile.role === 'WORKER' ? 'CONTRACTOR' : 'WORKER';
    // Demo Role Switcher: create-or-activate a profile for the other role.
    const all = await listProfiles(driver);
    const target = all.find((p) => p.role === nextRole);
    if (target) {
      await activateProfile(driver, target.id);
    } else {
      const id = await randomUuid();
      await insertProfile(driver, {
        id,
        role: nextRole,
        name: nextRole === 'WORKER' ? 'Demo Worker' : 'Demo Contractor',
        trade: nextRole === 'WORKER' ? 'helper' : undefined,
        language: lang,
        created_at: new Date().toISOString(),
      });
    }
    await reloadProfile();
    router.replace(nextRole === 'WORKER' ? '/' : '/contractor');
  }, [driver, lang, profile, reloadProfile, router]);

  const saveKit = useCallback(async () => {
    if (!profile) return;
    await updateProfile(driver, profile.id, {
      dob: kit.dob || null,
      gender: kit.gender || null,
      home_state: kit.home_state || null,
      bank_account: kit.bank_account || null,
      bank_ifsc: kit.bank_ifsc || null,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }, [driver, kit, profile]);

  const signOut = useCallback(async () => {
    await clearSession(kv);
    if (profile) await updateProfile(driver, profile.id, {});
    await reloadProfile();
    router.replace('/language');
  }, [driver, kv, profile, reloadProfile, router]);

  if (!profile) return null;

  return (
    <Screen>
      <H1 text={t(lang, 'settings_title')} sub={profile.name} />

      <Card>
        <View style={s.row}>
          <Text style={s.rowLabel}>{t(lang, 'voice_mode')}</Text>
          <Switch
            value={profile.voice_mode === 1}
            onValueChange={(v) => toggleVoice(v).catch(() => {})}
            trackColor={{ true: COLORS.green, false: COLORS.slateSoft }}
          />
        </View>
        <Text style={s.sectionLabel}>{t(lang, 'language_label')}</Text>
        <View style={s.langRow}>
          {LANGUAGES.map((l) => (
            <Pressable
              key={l.code}
              style={[s.langChip, l.code === lang && { backgroundColor: COLORS.amber, borderColor: COLORS.amber }]}
              onPress={() => pickLanguage(l.code).catch(() => {})}
            >
              <Text style={[s.langChipText, l.code === lang && { color: '#FFF' }]}>{l.nativeName}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      {/* Demo Role Switcher — DASHBOARD_SPEC §5.5: both dashboards on one phone */}
      <Card>
        <Text style={s.sectionLabel}>{t(lang, 'role_switch')}</Text>
        <BigButton
          label={profile.role === 'WORKER' ? `🧰 ${t(lang, 'contractor_mode')}` : `👷 ${t(lang, 'worker_mode')}`}
          variant="ink"
          height={56}
          onPress={() => switchRole().catch(() => {})}
        />
      </Card>

      {/* BOCW Kit — government fields, fillable later (also by voice in Phase 3+) */}
      <Card>
        <Text style={s.sectionLabel}>BOCW Kit (optional)</Text>
        {(
          [
            ['dob', 'DOB / जन्म तिथि'],
            ['gender', 'Gender'],
            ['home_state', 'Home state / गाँव-राज्य'],
            ['bank_account', 'Bank account'],
            ['bank_ifsc', 'IFSC'],
          ] as const
        ).map(([key, label]) => (
          <View key={key}>
            <Text style={s.fieldLabel}>{label}</Text>
            <TextInput style={s.input} value={kit[key]} onChangeText={(v) => setKit((k) => ({ ...k, [key]: v }))} />
          </View>
        ))}
        <View style={{ height: 12 }} />
        <BigButton label={saved ? '✓' : t(lang, 'confirm')} variant="green" height={56} onPress={() => saveKit().catch(() => {})} />
      </Card>

      <BigButton label="Sign out / निकलें" variant="crimson" height={56} onPress={() => signOut().catch(() => {})} />
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowLabel: { fontSize: 18, fontWeight: '800', color: COLORS.ink },
  sectionLabel: { fontSize: 15, fontWeight: '900', color: COLORS.slate, marginTop: 14, marginBottom: 8, letterSpacing: 0.5 },
  langRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  langChip: { borderWidth: 2, borderColor: COLORS.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  langChipText: { fontSize: 15, fontWeight: '800', color: COLORS.ink },
  fieldLabel: { fontSize: 14, fontWeight: '800', color: COLORS.ink, marginTop: 8, marginBottom: 4 },
  input: {
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: 12,
    fontSize: 18,
    padding: 10,
    color: COLORS.ink,
  },
});

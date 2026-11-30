import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/src/state/appContext';
import { t, LANGUAGES, type LanguageCode } from '@/src/i18n';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { pickAndPersistProfilePhoto } from '@/src/ui/photoHelper';
import { ScrollScreen, Card, BigButton, Pill } from '@/src/ui/blocks';
import { COLORS } from '@/src/ui/theme';
import {
  updateProfile,
  insertProfile,
  listProfiles,
  activateProfile,
  deactivateAllProfiles,
  listDeals,
  insertDeal,
  insertDailyLog,
  recordContractorKharchi,
  listLogs,
  listUnsyncedLogs,
  markLogSynced,
} from '@/src/db/repository';
import { expoSha256 } from '@/src/db/appDb';
import { clearSession, setActiveProfileId } from '@/src/session/session';
import { expoVoiceIo, randomUuid, sha256TextExpo } from '@/src/voice/expoVoice';
import { localDateStr } from '@/src/engine/util';

/**
 * Settings + Demo Role Switcher + Judge Demo Simulator + Cloudflare Worker Sync
 * (MASTER_PLAN §8.0 + DASHBOARD_SPEC §5.5).
 */
export default function SettingsScreen() {
  const router = useRouter();
  const { lang, profile, driver, kv, reloadProfile, workerUrl, setWorkerUrl, workerConfigured, workerClient } = useApp();
  const [kit, setKit] = useState({ dob: '', gender: '', home_state: '', bank_account: '', bank_ifsc: '' });
  const [urlInput, setUrlInput] = useState(workerUrl);
  const [saved, setSaved] = useState(false);
  const [demoMsg, setDemoMsg] = useState<string | null>(null);
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [photoUri, setPhotoUri] = useState<string | null>(null);

  useEffect(() => {
    setUrlInput(workerUrl);
  }, [workerUrl]);

  useEffect(() => {
    if (!profile) return;
    listProfiles(driver)
      .then((all) => {
        const me = all.find((p) => p.id === profile.id);
        if (me) {
          setPhotoUri(me.photo_uri ?? null);
          setKit({
            dob: me.dob ?? '',
            gender: me.gender ?? '',
            home_state: me.home_state ?? '',
            bank_account: me.bank_account ?? '',
            bank_ifsc: me.bank_ifsc ?? '',
          });
        }
      })
      .catch(() => {});
    listUnsyncedLogs(driver, profile.id)
      .then((rows) => setUnsyncedCount(rows.length))
      .catch(() => {});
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
      if (profile) await updateProfile(driver, profile.id, { language: code });
      await kv.set('app_language', code);
      await reloadProfile();
    },
    [driver, kv, profile, reloadProfile],
  );

  // PHASE-3 AUDIT FIX: Persist session in SecureStore on role switch!
  const switchRole = useCallback(async () => {
    if (!profile) return;
    const nextRole = profile.role === 'WORKER' ? 'CONTRACTOR' : 'WORKER';
    const all = await listProfiles(driver);
    const target = all.find((p) => p.role === nextRole);
    let activeId: string;
    if (target) {
      await activateProfile(driver, target.id);
      activeId = target.id;
    } else {
      activeId = await randomUuid();
      await insertProfile(driver, {
        id: activeId,
        role: nextRole,
        name: nextRole === 'WORKER' ? 'Ramesh Kumar' : 'Rajeev Thekedar',
        trade: nextRole === 'WORKER' ? 'mason' : undefined,
        language: lang,
        created_at: new Date().toISOString(),
      });
    }
    await setActiveProfileId(kv, activeId);
    await reloadProfile();
    router.replace(nextRole === 'WORKER' ? '/' : '/contractor');
  }, [driver, kv, lang, profile, reloadProfile, router]);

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

  // PHASE-3 AUDIT FIX: Deactivate profiles in SQLite so signOut lands cleanly on /restore
  const signOut = useCallback(async () => {
    await clearSession(kv);
    await deactivateAllProfiles(driver);
    await reloadProfile();
    router.replace('/restore');
  }, [driver, kv, reloadProfile, router]);

  // ==================== JUDGE DEMO SIMULATOR (Phase 3) ====================
  const ensureDemoWorkerAndDeal = useCallback(async () => {
    const all = await listProfiles(driver);
    let worker = all.find((p) => p.role === 'WORKER');
    if (!worker) {
      const wid = await randomUuid();
      await insertProfile(driver, {
        id: wid,
        role: 'WORKER',
        name: 'Ramesh Kumar',
        trade: 'mason',
        language: lang,
        created_at: new Date().toISOString(),
      });
      await setActiveProfileId(kv, wid);
      await reloadProfile();
      worker = (await listProfiles(driver)).find((p) => p.id === wid)!;
    }
    let deals = await listDeals(driver, worker.id);
    if (deals.length === 0) {
      const did = await randomUuid();
      await insertDeal(driver, {
        id: did,
        profile_id: worker.id,
        contractor_name: 'Rajeev Thekedar',
        contractor_phone: '9876543210',
        site_name: 'Sector 45 Metro Site',
        site_lat: 28.4595,
        site_lon: 77.0266,
        site_radius_m: 150,
        daily_rate: 700,
        overtime_rate: 100,
        payout_cycle: 'WEEKLY',
        audio_uri: null,
        audio_sha256: null,
        created_at: new Date().toISOString(),
      });
      deals = await listDeals(driver, worker.id);
    }
    return { worker, deal: deals[0] };
  }, [driver, kv, lang, reloadProfile]);

  const runDemoSeedVerified = useCallback(async () => {
    const { worker, deal } = await ensureDemoWorkerAndDeal();
    const dayOffset = Math.floor(Math.random() * 20) + 2;
    const d = new Date(Date.now() - dayOffset * 86_400_000);
    const workDate = localDateStr(d);
    const checkinAt = new Date(d.getTime() - 8 * 3_600_000).toISOString();
    const checkoutAt = new Date(d.getTime() - 10 * 60_000).toISOString();
    const audioSha = await sha256TextExpo(`demo-drift-95m-${workDate}`);
    await insertDailyLog(
      driver,
      {
        id: await randomUuid(),
        profile_id: worker.id,
        deal_id: deal.id,
        work_date: workDate,
        checkin: { at: checkinAt, point: { lat: deal.site_lat, lon: deal.site_lon } },
        // ~95m urban GPS drift (within 150m site radius -> GEOFENCE_VERIFIED)
        checkout: { at: checkoutAt, point: { lat: deal.site_lat + 0.00085, lon: deal.site_lon } },
        spoken_hours: 8,
        overtime_hours: 1,
        kharchi_amount: 300,
        raw_transcript: 'काम खत्म, आठ घंटे, एक घंटा ओवरटाइम, तीन सौ खर्ची',
        audio_sha256: audioSha,
        created_at: checkoutAt,
      },
      expoSha256,
    );
    setDemoMsg(`✔ Seeded 95m-drift GEOFENCE_VERIFIED shift (${workDate}).`);
  }, [driver, ensureDemoWorkerAndDeal]);

  const runDemoLieMismatch = useCallback(async () => {
    const { worker, deal } = await ensureDemoWorkerAndDeal();
    const dayOffset = Math.floor(Math.random() * 20) + 25;
    const d = new Date(Date.now() - dayOffset * 86_400_000);
    const workDate = localDateStr(d);
    const checkinAt = new Date(d.getTime() - (5 * 60 + 2) * 60_000).toISOString();
    const checkoutAt = d.toISOString();
    const audioSha = await sha256TextExpo(`demo-lie-6h-vs-5h02m-${workDate}`);
    await insertDailyLog(
      driver,
      {
        id: await randomUuid(),
        profile_id: worker.id,
        deal_id: deal.id,
        work_date: workDate,
        checkin: { at: checkinAt, point: { lat: deal.site_lat, lon: deal.site_lon } },
        checkout: { at: checkoutAt, point: { lat: deal.site_lat, lon: deal.site_lon } },
        spoken_hours: 6, // Claimed 6h vs actual 5h 02m geofence -> MISMATCH_FLAGGED!
        kharchi_amount: 200,
        raw_transcript: 'मैंने छह घंटे काम किया, दो सौ खर्ची',
        audio_sha256: audioSha,
        created_at: checkoutAt,
      },
      expoSha256,
    );
    setDemoMsg(`⚠ Seeded 6h-vs-5h02m MISMATCH_FLAGGED shift (${workDate}) — check Contractor Queue!`);
  }, [driver, ensureDemoWorkerAndDeal]);

  const runDemoContractorKharchi = useCallback(async () => {
    const { worker } = await ensureDemoWorkerAndDeal();
    const logs = await listLogs(driver, worker.id);
    if (logs.length === 0) {
      setDemoMsg('Seed a shift first, then tap this.');
      return;
    }
    const latest = logs[logs.length - 1];
    await recordContractorKharchi(driver, latest.id, 500, expoSha256);
    setDemoMsg('🔔 Contractor logged ₹500 kharchi — open Worker Home to confirm/dispute!');
  }, [driver, ensureDemoWorkerAndDeal]);

  const runDemoNoisyAudio = useCallback(() => {
    const msg = t(lang, 'err_low_confidence');
    expoVoiceIo.speak(msg, lang === 'en' ? 'en-IN' : 'hi-IN').catch(() => {});
    setDemoMsg(`🔊 Simulated mixer noise (confidence 0.42): "${msg}"`);
  }, [lang]);

  const syncToCloud = useCallback(async () => {
    if (!profile || !workerConfigured) {
      setDemoMsg('Enter your Cloudflare Worker URL first.');
      return;
    }
    const unsynced = await listUnsyncedLogs(driver, profile.id);
    if (unsynced.length === 0) {
      setDemoMsg('All entries already synced to Cloudflare D1.');
      return;
    }
    const ok = await workerClient.syncEntries({
      profile_id: profile.id,
      device_id: unsynced[0].device_id,
      entries: unsynced.map((l) => ({
        id: l.id,
        deal_id: l.deal_id,
        work_date: l.work_date,
        entry_hash: l.entry_hash,
        prev_hash: l.prev_hash,
        audio_sha256: l.audio_sha256,
        verification_tier: l.verification_tier,
        net_earned: l.net_earned,
        kharchi_amount: l.kharchi_amount,
        created_at: l.created_at,
        server_receipt_at: l.server_receipt_at,
        server_receipt_sig: l.server_receipt_sig,
      })),
    });
    if (ok) {
      const now = new Date().toISOString();
      for (const l of unsynced) await markLogSynced(driver, l.id, now);
      setUnsyncedCount(0);
      setDemoMsg(`✔ Synced ${unsynced.length} hashed entries to Cloudflare D1.`);
    } else {
      setDemoMsg('Sync failed — entries remain safely queued offline in SQLite.');
    }
  }, [driver, profile, workerClient, workerConfigured]);

  if (!profile) return null;

  const updatePhoto = async (source: 'camera' | 'gallery') => {
    const uri = await pickAndPersistProfilePhoto({ source, profileId: profile.id, workerClient });
    if (uri) {
      setPhotoUri(uri);
      await updateProfile(driver, profile.id, { photo_uri: uri });
      await reloadProfile();
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <CivicHeader
        title={t(lang, 'settings_title')}
        subtitle={`${profile.name} · ${profile.role}`}
        onBack={() => router.back()}
      />
      <ScrollScreen>
      <Card accentColor={COLORS.amber}>
        <Text style={s.sectionLabel}>Profile Photo / फ़ोटो</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 }}>
          {photoUri ? (
            <Image source={{ uri: photoUri }} style={{ width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: COLORS.amber }} />
          ) : (
            <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: COLORS.slateSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 26 }}>👤</Text>
            </View>
          )}
          <View style={{ flex: 1, gap: 8 }}>
            <BigButton label="📷 Take Selfie" variant="amber" height={44} onPress={() => updatePhoto('camera').catch(() => {})} />
            <BigButton label="🖼 Gallery" variant="indigo" height={44} onPress={() => updatePhoto('gallery').catch(() => {})} />
          </View>
        </View>
      </Card>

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

      {/* Demo Role Switcher — DASHBOARD_SPEC §5.5 */}
      <Card>
        <Text style={s.sectionLabel}>{t(lang, 'role_switch')}</Text>
        <BigButton
          label={profile.role === 'WORKER' ? `🧰 ${t(lang, 'contractor_mode')}` : `👷 ${t(lang, 'worker_mode')}`}
          variant="ink"
          height={54}
          onPress={() => switchRole().catch(() => {})}
        />
      </Card>

      {/* Judge Demo Simulator (Phase 3) */}
      <Card style={{ borderColor: COLORS.amber }}>
        <Text style={s.sectionLabel}>🎯 Judge Demo Simulator (Live Stage Triggers)</Text>
        <View style={{ gap: 8 }}>
          <BigButton label="📍 Simulate 95m GPS Drift (GEOFENCE_VERIFIED)" variant="green" height={48} onPress={() => runDemoSeedVerified().catch(() => {})} />
          <BigButton label="⚠ Simulate 6h vs 5h02m Lie (MISMATCH_FLAGGED)" variant="crimson" height={48} onPress={() => runDemoLieMismatch().catch(() => {})} />
          <BigButton label="💸 Simulate Contractor ₹500 Kharchi (Dual Confirm)" variant="amber" height={48} onPress={() => runDemoContractorKharchi().catch(() => {})} />
          <BigButton label="🔊 Simulate Mixer Noise (<0.65 Confidence Retry)" variant="slate" height={48} onPress={runDemoNoisyAudio} />
        </View>
        {demoMsg ? <Text style={s.demoMsg}>{demoMsg}</Text> : null}
      </Card>

      {/* Cloudflare Worker Cloud Voice + D1 Sync (Phase 4) */}
      <Card>
        <View style={s.row}>
          <Text style={s.sectionLabel}>☁ Cloudflare Worker (₹0 Cloud Tier)</Text>
          <Pill
            fg={workerConfigured ? COLORS.green : COLORS.slate}
            bg={workerConfigured ? COLORS.greenSoft : COLORS.slateSoft}
            text={workerConfigured ? 'Online Ready' : 'Offline Tier 3'}
          />
        </View>
        <TextInput
          style={s.input}
          placeholder="https://shramsakshi-worker.<you>.workers.dev"
          autoCapitalize="none"
          value={urlInput}
          onChangeText={setUrlInput}
        />
        <View style={s.rowGap}>
          <BigButton label="Save URL" variant="ink" height={48} style={{ flex: 1 }} onPress={() => setWorkerUrl(urlInput).then(() => setDemoMsg('Worker URL saved.'))} />
          <BigButton label={`Sync (${unsyncedCount})`} variant="green" height={48} style={{ flex: 1 }} onPress={() => syncToCloud().catch(() => {})} />
        </View>
      </Card>

      {/* BOCW Kit */}
      <Card>
        <Text style={s.sectionLabel}>BOCW Kit (optional — no Aadhaar per DPDP)</Text>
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
        <BigButton label={saved ? '✓ Saved' : t(lang, 'confirm')} variant="green" height={52} onPress={() => saveKit().catch(() => {})} />
      </Card>

      <BigButton label="Sign out / निकलें" variant="crimson" height={54} onPress={() => signOut().catch(() => {})} />
      </ScrollScreen>
    </View>
  );
}

const s = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  back: { fontSize: 15, fontWeight: '800', color: COLORS.ink },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowGap: { flexDirection: 'row', gap: 8, marginTop: 10 },
  rowLabel: { fontSize: 17, fontWeight: '800', color: COLORS.ink },
  sectionLabel: { fontSize: 14, fontWeight: '900', color: COLORS.slate, marginTop: 6, marginBottom: 8, letterSpacing: 0.4 },
  langRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  langChip: { borderWidth: 2, borderColor: COLORS.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  langChipText: { fontSize: 15, fontWeight: '800', color: COLORS.ink },
  fieldLabel: { fontSize: 13, fontWeight: '800', color: COLORS.ink, marginTop: 8, marginBottom: 4 },
  input: { borderWidth: 2, borderColor: COLORS.border, borderRadius: 12, fontSize: 16, padding: 10, color: COLORS.ink, backgroundColor: '#FFF' },
  demoMsg: { fontSize: 13, fontWeight: '800', color: COLORS.teal, marginTop: 10 },
});

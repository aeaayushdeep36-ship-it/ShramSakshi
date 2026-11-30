import { Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import { AppContext, type ProfileRow } from '@/src/state/appContext';
import { getDriver } from '@/src/db/appDb';
import { expoKv, setActiveWorkerClient } from '@/src/voice/expoVoice';
import { WorkerClient } from '@/src/voice/workerClient';
import { getActiveProfileId, setActiveProfileId } from '@/src/session/session';
import {
  activateProfile,
  getActiveProfile,
  listProfiles,
  resolveUncontested,
  sealExpiredEntries,
} from '@/src/db/repository';
import { COLORS } from '@/src/ui/theme';
import { ShramSakshiEmblem, TricolorRibbon } from '@/src/ui/CivicHeader';
import type { LanguageCode } from '@/src/i18n';

const DEFAULT_WORKER_URL =
  process.env.EXPO_PUBLIC_WORKER_URL || 'https://shramsakshi-worker.lookingforit.workers.dev';

function BrandedSplash() {
  const pulse = useSharedValue(1);
  const bar = useSharedValue(0.15);

  useEffect(() => {
    pulse.value = withRepeat(
      withSequence(
        withTiming(1.08, { duration: 750, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 750, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
    );
    bar.value = withRepeat(
      withSequence(
        withTiming(0.92, { duration: 950, easing: Easing.inOut(Easing.cubic) }),
        withTiming(0.25, { duration: 650, easing: Easing.inOut(Easing.cubic) }),
      ),
      -1,
      false,
    );
  }, [bar, pulse]);

  const emblemStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  const barStyle = useAnimatedStyle(() => ({
    width: `${Math.round(bar.value * 100)}%`,
  }));

  return (
    <View style={splashStyles.root}>
      <TricolorRibbon />
      <Animated.View style={[splashStyles.logoWrap, emblemStyle]}>
        <ShramSakshiEmblem size={76} />
      </Animated.View>
      <Text style={splashStyles.title}>ShramSakshi · श्रमसाक्षी</Text>
      <Text style={splashStyles.sub}>Voice-First Work &amp; Wage Evidence Vault</Text>
      <View style={splashStyles.progressTrack}>
        <Animated.View style={[splashStyles.progressFill, barStyle]} />
      </View>
    </View>
  );
}

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [lang, setLangState] = useState<LanguageCode>('hi');
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [workerUrl, setWorkerUrlState] = useState<string>(DEFAULT_WORKER_URL);

  const reloadProfile = useCallback(async () => {
    const drv = getDriver();
    let row = await getActiveProfile(drv);

    // Fallback: if SQLite has profiles but is_active was unset, recover from SecureStore or first profile
    if (!row) {
      const sessionId = await getActiveProfileId(expoKv).catch(() => null);
      const all = await listProfiles(drv).catch(() => []);
      const target = (sessionId && all.find((p) => p.id === sessionId)) || all[0] || null;
      if (target) {
        await activateProfile(drv, target.id).catch(() => {});
        row = await getActiveProfile(drv);
      }
    }

    setProfile((row as ProfileRow) ?? null);
    if (row) {
      setLangState(row.language as LanguageCode);
      await setActiveProfileId(expoKv, row.id).catch(() => {});
    }
  }, []);

  useEffect(() => {
    (async () => {
      const drv = getDriver();
      const nowIso = new Date().toISOString();

      // Individual try/catch so no maintenance or SecureStore hiccup skips session recovery
      await sealExpiredEntries(drv, nowIso).catch(() => {});
      await resolveUncontested(drv, nowIso).catch(() => {});

      const savedWorkerUrl = await expoKv.get('worker_url').catch(() => null);
      if (savedWorkerUrl) setWorkerUrlState(savedWorkerUrl);

      await reloadProfile().catch(() => {});

      const active = await getActiveProfile(drv).catch(() => null);
      if (!active) {
        const savedLang = await expoKv.get('app_language').catch(() => null);
        if (savedLang) setLangState(savedLang as LanguageCode);
      }
      setReady(true);
    })().catch(() => setReady(true));
  }, [reloadProfile]);

  const setLang = useCallback(async (code: LanguageCode) => {
    setLangState(code);
    await expoKv.set('app_language', code).catch(() => {});
  }, []);

  const setWorkerUrl = useCallback(async (url: string) => {
    const trimmed = url.trim();
    setWorkerUrlState(trimmed);
    if (trimmed) await expoKv.set('worker_url', trimmed).catch(() => {});
    else await expoKv.del('worker_url').catch(() => {});
  }, []);

  const workerClient = useMemo(() => {
    const client = new WorkerClient(workerUrl);
    setActiveWorkerClient(client);
    return client;
  }, [workerUrl]);

  const value = useMemo(
    () => ({
      ready,
      lang,
      setLang,
      profile,
      reloadProfile,
      driver: getDriver(),
      kv: expoKv,
      workerUrl,
      setWorkerUrl,
      workerConfigured: workerClient.enabled,
      workerClient,
    }),
    [ready, lang, setLang, profile, reloadProfile, workerUrl, setWorkerUrl, workerClient],
  );

  return (
    <AppContext.Provider value={value}>
      <StatusBar style="light" />
      {!ready ? (
        <BrandedSplash />
      ) : (
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.canvas } }} />
      )}
    </AppContext.Provider>
  );
}

const splashStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.civicIndigo,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 14,
  },
  logoWrap: {
    marginBottom: 4,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  sub: {
    color: '#CBD5E1',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  progressTrack: {
    width: '62%',
    height: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
    marginTop: 12,
  },
  progressFill: {
    height: 6,
    borderRadius: 999,
    backgroundColor: COLORS.tricolorSaffron,
  },
});

import { Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { AppContext, type ProfileRow } from '@/src/state/appContext';
import { getDriver } from '@/src/db/appDb';
import { expoKv, setActiveWorkerClient } from '@/src/voice/expoVoice';
import { WorkerClient } from '@/src/voice/workerClient';
import { getActiveProfileId } from '@/src/session/session';
import { getActiveProfile, resolveUncontested, sealExpiredEntries } from '@/src/db/repository';
import { COLORS } from '@/src/ui/theme';
import type { LanguageCode } from '@/src/i18n';

const DEFAULT_WORKER_URL = process.env.EXPO_PUBLIC_WORKER_URL ?? '';

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [lang, setLangState] = useState<LanguageCode>('hi');
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [workerUrl, setWorkerUrlState] = useState<string>(DEFAULT_WORKER_URL);

  const reloadProfile = useCallback(async () => {
    const drv = getDriver();
    const row = await getActiveProfile(drv);
    setProfile((row as ProfileRow) ?? null);
    if (row) setLangState(row.language as LanguageCode);
  }, []);

  useEffect(() => {
    (async () => {
      const drv = getDriver();
      const nowIso = new Date().toISOString();
      // Lazy maintenance on app open (zero background timers — budget Android safe).
      await sealExpiredEntries(drv, nowIso).catch(() => {});
      await resolveUncontested(drv, nowIso).catch(() => {});

      const savedWorkerUrl = await expoKv.get('worker_url');
      if (savedWorkerUrl) setWorkerUrlState(savedWorkerUrl);

      const sessionId = await getActiveProfileId(expoKv);
      if (sessionId) {
        await reloadProfile();
      } else {
        const savedLang = await expoKv.get('app_language');
        if (savedLang) setLangState(savedLang as LanguageCode);
      }
      setReady(true);
    })().catch(() => setReady(true));
  }, [reloadProfile]);

  const setLang = useCallback(async (code: LanguageCode) => {
    setLangState(code);
    await expoKv.set('app_language', code);
  }, []);

  const setWorkerUrl = useCallback(async (url: string) => {
    const trimmed = url.trim();
    setWorkerUrlState(trimmed);
    if (trimmed) await expoKv.set('worker_url', trimmed);
    else await expoKv.del('worker_url');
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
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.canvas } }} />
    </AppContext.Provider>
  );
}

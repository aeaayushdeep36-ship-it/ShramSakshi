import { Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { AppContext, type ProfileRow } from '@/src/state/appContext';
import { getDriver } from '@/src/db/appDb';
import { expoKv } from '@/src/voice/expoVoice';
import { getActiveProfileId } from '@/src/session/session';
import { getActiveProfile } from '@/src/db/repository';
import { COLORS } from '@/src/ui/theme';
import type { LanguageCode } from '@/src/i18n';

/**
 * Root layout: initializes SQLite + secure session once, then hosts all routes.
 * Screens gate themselves on `ready`/`profile` (no profile -> onboarding chain).
 */
export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [lang, setLangState] = useState<LanguageCode>('hi');
  const [profile, setProfile] = useState<ProfileRow | null>(null);

  const reloadProfile = useCallback(async () => {
    const drv = getDriver();
    const row = await getActiveProfile(drv);
    setProfile((row as ProfileRow) ?? null);
    if (row) setLangState(row.language as LanguageCode);
  }, []);

  useEffect(() => {
    (async () => {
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

  const value = useMemo(
    () => ({
      ready,
      lang,
      setLang,
      profile,
      reloadProfile,
      driver: getDriver(),
      kv: expoKv,
      workerConfigured: false, // Phase 4 wires the real Worker URL
    }),
    [ready, lang, setLang, profile, reloadProfile],
  );

  return (
    <AppContext.Provider value={value}>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.canvas } }} />
    </AppContext.Provider>
  );
}

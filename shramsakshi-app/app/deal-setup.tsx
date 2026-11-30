import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage } from '@/src/i18n';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { Card, BigButton, Pill } from '@/src/ui/blocks';
import { VoiceOrb } from '@/src/ui/VoiceOrb';
import { COLORS, SIZES } from '@/src/ui/theme';
import { parseUtterance, parseNumberExpr } from '@/src/engine/utteranceParser';
import { MAX_RECORDING_MS, PROCESSING_TIMEOUT_MS, withPttTimeout } from '@/src/state/pttMachine';
import { processCapture } from '@/src/voice/voiceGateway';
import { captureGpsSnapshot } from '@/src/voice/gps';
import { LiveRecognizer, expoVoiceIo, randomUuid } from '@/src/voice/expoVoice';
import { getDriver } from '@/src/db/appDb';
import { insertDeal } from '@/src/db/repository';

/**
 * Day-1 Oral Deal Setup: voice-first capture of contractor, site, daily/OT rate,
 * GPS pin, and automatic Day-1 Contractor Acknowledgment dispatch (PENDING).
 */
export default function DealSetupScreen() {
  const router = useRouter();
  const { lang, profile, workerConfigured, workerClient } = useApp();
  const ttsLocale = getLanguage(lang).ttsLocale;
  const asrLocale = getLanguage(lang).asrLocale;

  const [fields, setFields] = useState({ contractorName: '', siteName: '', dailyRate: '', otRate: '' });
  const [listening, setListening] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [partial, setPartial] = useState<string | null>(null);
  const [heard, setHeard] = useState<string | null>(null);
  const [sitePoint, setSitePoint] = useState<{ lat: number; lon: number } | null>(null);
  const [pinning, setPinning] = useState(false);
  const [saving, setSaving] = useState(false);

  const recognizer = useRef<LiveRecognizer | null>(null);
  const listeningRef = useRef(false);
  const pressSequence = useRef<Promise<void> | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    expoVoiceIo.speak(t(lang, 'deal_title'), ttsLocale).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
  }, []);

  const stopCapture = useCallback(async () => {
    if (!listeningRef.current) return;
    listeningRef.current = false;
    clearWatchdog();
    if (pressSequence.current) await pressSequence.current.catch(() => {});
    setListening(false);
    setPartial(null);
    setThinking(true);
    const rec = recognizer.current;

    const guarded = await withPttTimeout(
      (async () => {
        const live = await (rec?.stop() ?? Promise.resolve(null));
        const audioUri = rec?.getAudioUri() ?? undefined;
        return processCapture({
          io: expoVoiceIo,
          config: { workerConfigured },
          locale: asrLocale,
          liveResult: live,
          audioUri,
        });
      })(),
      PROCESSING_TIMEOUT_MS,
      () => rec?.destroy(),
    );

    setThinking(false);
    if (guarded.timedOut || !guarded.value.ok) {
      expoVoiceIo.speak(t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
      return;
    }
    const parsed = parseUtterance(guarded.value.transcript, guarded.value.confidence);
    setHeard(guarded.value.transcript);
    setFields((f) => ({
      contractorName: parsed.contractorName ?? f.contractorName,
      siteName: parsed.siteName ?? f.siteName,
      dailyRate: parsed.dailyRate !== undefined ? String(parsed.dailyRate) : f.dailyRate,
      otRate: parsed.overtimeRate !== undefined ? String(parsed.overtimeRate) : f.otRate,
    }));
  }, [asrLocale, clearWatchdog, lang, ttsLocale, workerConfigured]);

  const startCapture = useCallback(() => {
    if (listeningRef.current) return;
    expoVoiceIo.stopSpeaking().catch(() => {});
    listeningRef.current = true;
    setListening(true);
    setPartial(null);
    clearWatchdog();
    watchdogRef.current = setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      stopCapture().catch(() => {});
    }, MAX_RECORDING_MS);

    const seq = (async () => {
      if (!recognizer.current) recognizer.current = new LiveRecognizer();
      const rec = recognizer.current;
      const started = await rec.start(asrLocale, (p) => setPartial(p)).catch(() => false);
      if (!started) {
        listeningRef.current = false;
        clearWatchdog();
        setListening(false);
        setPartial(null);
        expoVoiceIo.speak(t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
      }
    })();
    pressSequence.current = seq.finally(() => {
      pressSequence.current = null;
    });
  }, [asrLocale, clearWatchdog, lang, stopCapture, ttsLocale]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' && (listeningRef.current || thinking)) {
        listeningRef.current = false;
        clearWatchdog();
        recognizer.current?.destroy();
        setListening(false);
        setThinking(false);
      }
    });
    return () => {
      sub.remove();
      clearWatchdog();
      recognizer.current?.destroy();
    };
  }, [clearWatchdog, thinking]);

  const pinSite = useCallback(async () => {
    setPinning(true);
    const { point } = await captureGpsSnapshot();
    setSitePoint(point);
    setPinning(false);
    expoVoiceIo.speak(point ? t(lang, 'site_pinned') : t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
  }, [lang, ttsLocale]);

  const save = useCallback(async () => {
    if (!profile || !fields.contractorName.trim() || !fields.siteName.trim() || !fields.dailyRate) return;
    setSaving(true);
    try {
      const id = await randomUuid();
      const nowIso = new Date().toISOString();
      const dailyRate = (parseNumberExpr(fields.dailyRate.split(' '), 0)?.value ?? Number(fields.dailyRate)) || 0;
      const otRate = (parseNumberExpr(fields.otRate.split(' '), 0)?.value ?? Number(fields.otRate)) || 0;

      await insertDeal(getDriver(), {
        id,
        profile_id: profile.id,
        contractor_name: fields.contractorName.trim(),
        contractor_phone: null,
        site_name: fields.siteName.trim(),
        site_lat: sitePoint?.lat ?? 0,
        site_lon: sitePoint?.lon ?? 0,
        site_radius_m: 150,
        daily_rate: dailyRate,
        overtime_rate: otRate,
        payout_cycle: 'WEEKLY',
        audio_uri: null,
        audio_sha256: null,
        created_at: nowIso,
        contractor_ack_status: 'PENDING',
        contractor_ack_at: null,
      });

      if (workerConfigured) {
        workerClient
          .createDealRemote({
            id,
            profile_id: profile.id,
            worker_name: profile.name,
            contractor_name: fields.contractorName.trim(),
            site_name: fields.siteName.trim(),
            daily_rate: dailyRate,
            overtime_rate: otRate,
            created_at: nowIso,
          })
          .catch(() => false);
      }

      expoVoiceIo.speak(t(lang, 'deal_saved'), ttsLocale).catch(() => {});
      router.replace('/');
    } finally {
      setSaving(false);
    }
  }, [fields, lang, profile, router, sitePoint, ttsLocale, workerClient, workerConfigured]);

  const ready = fields.contractorName.trim() && fields.siteName.trim() && Number(fields.dailyRate) > 0;

  return (
    <View style={s.root}>
      <CivicHeader
        title={t(lang, 'deal_title')}
        subtitle="Day-1 Oral Deal Lock · Thekedar Ack"
        onBack={() => router.back()}
      />
      <ScrollView contentContainerStyle={s.body}>
        <Card accentColor={COLORS.amber}>
          <Text style={s.example}>“Naya kaam shuru, thekedar Ramesh, site Laxmi Nagar, din ka saat sau”</Text>
          {partial ? (
            <View style={{ marginTop: 8 }}>
              <Pill fg={COLORS.civicIndigo} bg={COLORS.amberSoft} text={`🎙 “${partial}”`} />
            </View>
          ) : null}
          {heard ? (
            <View style={{ marginTop: 8 }}>
              <Pill fg={COLORS.slate} bg={COLORS.slateSoft} text={`“${heard}”`} />
            </View>
          ) : null}
        </Card>

        <View style={s.center}>
          <VoiceOrb
            mode={listening ? 'RECORDING' : thinking ? 'PROCESSING' : 'IDLE'}
            idleLabel={t(lang, 'hold_to_speak')}
            processingLabel={t(lang, 'thinking')}
            onStart={() => { startCapture(); }}
            onStop={() => { stopCapture().catch(() => {}); }}
          />
        </View>

        <Card accentColor={COLORS.civicIndigo}>
          <Text style={s.fieldLabel}>{t(lang, 'deal_contractor')}</Text>
          <TextInput style={s.input} value={fields.contractorName} onChangeText={(v) => setFields((f) => ({ ...f, contractorName: v }))} />
          <Text style={s.fieldLabel}>{t(lang, 'deal_site')}</Text>
          <TextInput style={s.input} value={fields.siteName} onChangeText={(v) => setFields((f) => ({ ...f, siteName: v }))} />
          <View style={s.rateRow}>
            <View style={s.rateCol}>
              <Text style={s.fieldLabel}>{t(lang, 'deal_rate')}</Text>
              <TextInput style={s.input} keyboardType="numeric" value={fields.dailyRate} onChangeText={(v) => setFields((f) => ({ ...f, dailyRate: v }))} />
            </View>
            <View style={s.rateCol}>
              <Text style={s.fieldLabel}>{t(lang, 'deal_ot')}</Text>
              <TextInput style={s.input} keyboardType="numeric" value={fields.otRate} onChangeText={(v) => setFields((f) => ({ ...f, otRate: v }))} />
            </View>
          </View>
        </Card>

        <BigButton
          label={sitePoint ? `📍 ${t(lang, 'site_pinned')}` : pinning ? '…' : `📍 ${t(lang, 'pin_site')}`}
          variant={sitePoint ? 'teal' : 'indigo'}
          onPress={pinSite}
        />

        <BigButton
          label={saving ? '…' : `✔ ${t(lang, 'confirm')}`}
          variant="green"
          onPress={save}
          disabled={!ready || saving}
        />
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.canvas },
  body: { padding: SIZES.space, gap: 14, paddingBottom: 40 },
  example: { fontSize: 14, fontWeight: '700', color: COLORS.slate },
  center: { alignItems: 'center', paddingVertical: 6 },
  fieldLabel: { fontSize: 14, fontWeight: '800', color: COLORS.ink, marginBottom: 4, marginTop: 8 },
  input: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.canvas,
    fontSize: 19,
    padding: 10,
    color: COLORS.ink,
  },
  rateRow: { flexDirection: 'row', gap: 10 },
  rateCol: { flex: 1 },
});

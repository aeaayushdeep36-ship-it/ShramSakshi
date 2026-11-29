import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage } from '@/src/i18n';
import { Screen, H1, Card, BigButton, Pill } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';
import { parseUtterance, parseNumberExpr, type ParsedUtterance } from '@/src/engine/utteranceParser';
import { processCapture } from '@/src/voice/voiceGateway';
import { captureGpsSnapshot } from '@/src/voice/gps';
import { LiveRecognizer, expoVoiceIo, sha256Base64, randomUuid, NO_AUDIO_SHA } from '@/src/voice/expoVoice';
import { expoSha256, getDriver } from '@/src/db/appDb';
import { insertDeal } from '@/src/db/repository';
import type { TranscriptResult } from '@/src/voice/types';

/**
 * Day-1 Oral Deal Setup (MASTER_PLAN §8.2 screen 3): voice-first capture of
 * contractor, site, daily rate + OT rate; one big tap pins the GPS site anchor.
 * Manual fallback mirrors the same fields with large inputs.
 */
export default function DealSetupScreen() {
  const router = useRouter();
  const { lang, profile, workerConfigured } = useApp();
  const ttsLocale = getLanguage(lang).ttsLocale;
  const asrLocale = getLanguage(lang).asrLocale;

  const [fields, setFields] = useState({ contractorName: '', siteName: '', dailyRate: '', otRate: '' });
  const [listening, setListening] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [heard, setHeard] = useState<string | null>(null);
  const [sitePoint, setSitePoint] = useState<{ lat: number; lon: number } | null>(null);
  const [pinning, setPinning] = useState(false);
  const [saving, setSaving] = useState(false);
  const recognizer = useRef<LiveRecognizer | null>(null);
  const listeningRef = useRef(false);

  useEffect(() => {
    expoVoiceIo.speak(t(lang, 'deal_title'), ttsLocale).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const capture = useCallback(async () => {
    if (!recognizer.current) recognizer.current = new LiveRecognizer();
    const rec = recognizer.current;
    if (listeningRef.current) {
      listeningRef.current = false;
      setListening(false);
      setThinking(true);
      const live: TranscriptResult | null = await rec.stop();
      const outcome = await processCapture({ io: expoVoiceIo, config: { workerConfigured }, locale: asrLocale, liveResult: live });
      setThinking(false);
      if (!outcome.ok) {
        expoVoiceIo.speak(t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
        return;
      }
      const parsed = parseUtterance(outcome.transcript, outcome.confidence);
      setHeard(outcome.transcript);
      setFields((f) => ({
        contractorName: parsed.contractorName ?? f.contractorName,
        siteName: parsed.siteName ?? f.siteName,
        dailyRate: parsed.dailyRate !== undefined ? String(parsed.dailyRate) : f.dailyRate,
        otRate: parsed.overtimeRate !== undefined ? String(parsed.overtimeRate) : f.otRate,
      }));
      return;
    }
    expoVoiceIo.stopSpeaking().catch(() => {});
    const started = await rec.start(asrLocale).catch(() => false);
    if (!started) {
      expoVoiceIo.speak(t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
      return;
    }
    listeningRef.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setListening(true);
  }, [asrLocale, lang, ttsLocale, workerConfigured]);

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
      await insertDeal(getDriver(), {
        id: await randomUuid(),
        profile_id: profile.id,
        contractor_name: fields.contractorName.trim(),
        contractor_phone: null,
        site_name: fields.siteName.trim(),
        site_lat: sitePoint?.lat ?? 0,
        site_lon: sitePoint?.lon ?? 0,
        site_radius_m: 150,
        daily_rate: (parseNumberExpr(fields.dailyRate.split(' '), 0)?.value ?? Number(fields.dailyRate)) || 0,
        overtime_rate: (parseNumberExpr(fields.otRate.split(' '), 0)?.value ?? Number(fields.otRate)) || 0,
        payout_cycle: 'WEEKLY',
        audio_uri: null,
        audio_sha256: null,
        created_at: new Date().toISOString(),
      });
      expoVoiceIo.speak(t(lang, 'deal_saved'), ttsLocale).catch(() => {});
      router.replace('/');
    } finally {
      setSaving(false);
    }
  }, [fields, lang, profile, router, sitePoint, ttsLocale]);

  const ready = fields.contractorName.trim() && fields.siteName.trim() && Number(fields.dailyRate) > 0;

  return (
    <Screen>
      <H1 text={t(lang, 'deal_title')} sub="“Naya kaam shuru, thekedar Ramesh, site Laxmi Nagar, din ka saat sau”" />
      {heard ? <Pill fg={COLORS.slate} bg={COLORS.slateSoft} text={`“${heard}”`} /> : null}

      <View style={s.center}>
        <Pressable
          accessibilityRole="button"
          onPressIn={capture}
          onPressOut={capture}
          style={[s.mic, listening && { backgroundColor: COLORS.crimson }]}
        >
          <Text style={s.micIcon}>{listening ? '⏺' : '🎙'}</Text>
        </Pressable>
        <Text style={s.micLabel}>{listening ? t(lang, 'listening') : thinking ? t(lang, 'thinking') : t(lang, 'hold_to_speak')}</Text>
      </View>

      <Card>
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
            <Text style={s.fieldLabel}>{t(lang, 'deal_ot_rate')}</Text>
            <TextInput style={s.input} keyboardType="numeric" value={fields.otRate} onChangeText={(v) => setFields((f) => ({ ...f, otRate: v }))} />
          </View>
        </View>
        <Pressable style={[s.pinBtn, sitePoint && { borderColor: COLORS.green }]} onPress={() => pinSite().catch(() => {})}>
          <Text style={s.pinText}>
            {sitePoint ? `📍 ✓ (${sitePoint.lat.toFixed(4)}, ${sitePoint.lon.toFixed(4)})` : pinning ? '…' : `📍 ${t(lang, 'pin_site')}`}
          </Text>
        </Pressable>
      </Card>

      <BigButton label={`✔ ${t(lang, 'deal_saved')}`} variant="green" onPress={() => save().catch(() => {})} disabled={!ready || saving} />
    </Screen>
  );
}

const s = StyleSheet.create({
  center: { alignItems: 'center', gap: 8 },
  mic: {
    width: SIZES.ptt - 16,
    height: SIZES.ptt - 16,
    borderRadius: (SIZES.ptt - 16) / 2,
    backgroundColor: COLORS.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micIcon: { fontSize: 36, color: '#FFF' },
  micLabel: { fontSize: 15, fontWeight: '800', color: COLORS.ink },
  fieldLabel: { fontSize: 15, fontWeight: '800', color: COLORS.ink, marginBottom: 6, marginTop: 10 },
  input: {
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius,
    fontSize: 20,
    padding: 12,
    color: COLORS.ink,
    backgroundColor: COLORS.canvas,
  },
  rateRow: { flexDirection: 'row', gap: 12 },
  rateCol: { flex: 1 },
  pinBtn: {
    borderWidth: 2,
    borderColor: COLORS.amber,
    borderRadius: SIZES.radius,
    alignItems: 'center',
    padding: 14,
    marginTop: 14,
  },
  pinText: { fontSize: 16, fontWeight: '800', color: COLORS.ink },
});

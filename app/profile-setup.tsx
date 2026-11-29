import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage, type LanguageCode } from '@/src/i18n';
import { Screen, H1, Card, BigButton, Pill } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';
import {
  initWizard,
  wizardReducer,
  wizardQuestion,
  wizardResult,
  reviewText,
  type WizardState,
} from '@/src/onboarding/profileWizard';
import { processCapture } from '@/src/voice/voiceGateway';
import { LiveRecognizer, expoVoiceIo, sha256TextExpo, randomUuid } from '@/src/voice/expoVoice';
import { File, Paths } from 'expo-file-system';
import { generateRecoveryCode, setActiveProfileId } from '@/src/session/session';
import { insertProfile } from '@/src/db/repository';
import type { TranscriptResult } from '@/src/voice/types';

/**
 * Onboarding step 3 (MASTER_PLAN §8.0): minimal profile capture.
 * Voice path = spoken Q&A wizard, zero typed characters. Manual path = big fields.
 * Ends with the one-time recovery code (stored only as SHA-256 hash).
 */
export default function ProfileSetupScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ role?: string }>();
  const role = params.role === 'CONTRACTOR' ? 'CONTRACTOR' : 'WORKER';
  const { lang, driver, kv, reloadProfile, workerConfigured } = useApp();
  const ttsLocale = getLanguage(lang).ttsLocale;

  const [voiceMode, setVoiceMode] = useState<boolean | null>(null);
  const [wizard, setWizard] = useState<WizardState>(() => initWizard(lang));
  const [listening, setListening] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [manual, setManual] = useState({ name: '', trade: '', phone: '' });
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const recognizer = useRef<LiveRecognizer | null>(null);
  /** Dev demo hook: one-shot cache/demo_audio.wav -> real RecognitionService (Judge Demo Simulator seed). */
  async function consumeDemoAudio(): Promise<string | null> {
    try {
      const flag = new File(Paths.cache, 'demo_audio.flag');
      if (!flag.exists) return null;
      // Google's RecognitionService runs in a DIFFERENT app — the audio URI must be
      // in shared storage it can read (app-private cache/ would decode to silence).
      // One-shot: remove the flag so the same clip is not replayed on the next hold.
      try { flag.delete(); } catch {}
      return 'file:///data/local/tmp/demo_audio.wav';
    } catch {
      return null;
    }
  }
  const spokenStep = useRef<string>('');
  /** Ref mirror of `listening` — pressIn/pressOut race with React state batching. */
  const listeningRef = useRef(false);

  // Read the pending voice-mode choice (set on the opt-in screen).
  useEffect(() => {
    kv.get('pending_voice_mode').then((v) => setVoiceMode(v === '1')).catch(() => setVoiceMode(false));
  }, [kv]);

  // Speak the current question; re-speak on step change.
  useEffect(() => {
    if (voiceMode !== true) return;
    const q = wizardQuestion(wizard);
    if (!q || wizard.step === 'DONE') return;
    if (spokenStep.current === wizard.step + q) return;
    spokenStep.current = wizard.step + q;
    expoVoiceIo.speak(q, ttsLocale).catch(() => {});
  }, [wizard, voiceMode, ttsLocale]);

  const speakError = useCallback(
    (reason: 'LOW_CONFIDENCE' | 'NO_SPEECH' | 'MIC_DENIED') => {
      const msg = reason === 'LOW_CONFIDENCE' ? t(lang, 'err_low_confidence') : t(lang, 'err_no_speech');
      expoVoiceIo.speak(msg, ttsLocale).catch(() => {});
    },
    [lang, ttsLocale],
  );

  const createProfile = useCallback(
    async (fields: { name: string; trade: string; phone: string | null }) => {
      setCreating(true);
      try {
        const code = generateRecoveryCode();
        const id = await randomUuid();
        await insertProfile(driver, {
          id,
          role,
          name: fields.name,
          trade: fields.trade,
          language: lang,
          phone: fields.phone,
          voice_mode: voiceMode === true,
          recovery_code_hash: await sha256TextExpo(`shramsakshi-recovery:${code.replace(/-/g, '')}`),
          created_at: new Date().toISOString(),
        });
        await setActiveProfileId(kv, id);
        await kv.del('pending_voice_mode');
        await reloadProfile();
        setRecoveryCode(code);
        expoVoiceIo
          .speak(
            `Rikavari kod: ${code.replace(/-/g, ' ').split('').join(' ')}. Isse likh lein ya screenshot lein.`,
            'hi-IN',
          )
          .catch(() => {});
      } finally {
        setCreating(false);
      }
    },
    [driver, kv, lang, reloadProfile, role, voiceMode],
  );

  const capture = useCallback(async () => {
    if (!recognizer.current) recognizer.current = new LiveRecognizer();
    const rec = recognizer.current;
    const locale = getLanguage(lang).asrLocale;
    if (listeningRef.current) {
      listeningRef.current = false;
      setListening(false);
      setThinking(true);
      const live: TranscriptResult | null = await rec.stop();
      const outcome = await processCapture({
        io: expoVoiceIo,
        config: { workerConfigured },
        locale,
        liveResult: live,
      });
      setThinking(false);
      if (!outcome.ok) {
        speakError(outcome.reason ?? 'NO_SPEECH');
        return;
      }
      setWizard((w) => wizardReducer(w, { type: 'UTTERANCE', text: outcome.transcript, confidence: outcome.confidence }));
      return;
    }
    expoVoiceIo.stopSpeaking().catch(() => {});
    const demoUri = __DEV__ ? await consumeDemoAudio() : null;
    const started = await rec.start(locale, undefined, demoUri ?? undefined);
    console.log("WIZDBG start=", started, locale);
    if (!started) {
      speakError('NO_SPEECH');
      return;
    }
    listeningRef.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setListening(true);
  }, [lang, speakError, workerConfigured]);

  const manualSave = useCallback(async () => {
    const name = manual.name.trim();
    if (!name) return;
    await createProfile({ name, trade: manual.trade.trim() || 'helper', phone: manual.phone.trim() || null });
  }, [createProfile, manual]);

  // ---- one-time recovery code shown after creation --------------------------
  if (recoveryCode) {
    return (
      <Screen>
        <H1 text={t(lang, 'recovery_title')} sub={t(lang, 'recovery_note')} />
        <Card>
          <Text style={styles.code}>{recoveryCode}</Text>
          <Text style={styles.codeNote}>{t(lang, 'recovery_note')}</Text>
        </Card>
        <BigButton
          label={t(lang, 'continue')}
          variant="green"
          onPress={() => router.replace(role === 'CONTRACTOR' ? '/contractor' : '/')}
        />
      </Screen>
    );
  }

  if (voiceMode === null || creating) {
    return (
      <Screen>
        <H1 text="…" />
      </Screen>
    );
  }

  // ---- manual path ----------------------------------------------------------
  if (voiceMode === false) {
    return (
      <Screen>
        <H1 text={role === 'CONTRACTOR' ? t(lang, 'role_contractor') : t(lang, 'role_worker')} />
        <Card>
          <Text style={styles.fieldLabel}>{t(lang, 'ask_name')}</Text>
          <TextInput style={styles.input} value={manual.name} onChangeText={(v) => setManual((m) => ({ ...m, name: v }))} />
          <Text style={styles.fieldLabel}>{t(lang, 'ask_trade')}</Text>
          <TextInput style={styles.input} value={manual.trade} onChangeText={(v) => setManual((m) => ({ ...m, trade: v }))} />
          <Text style={styles.fieldLabel}>{t(lang, 'ask_phone')}</Text>
          <TextInput style={styles.input} keyboardType="phone-pad" value={manual.phone} onChangeText={(v) => setManual((m) => ({ ...m, phone: v }))} />
        </Card>
        <BigButton label={t(lang, 'confirm')} variant="green" onPress={manualSave} disabled={!manual.name.trim()} />
      </Screen>
    );
  }

  // ---- voice wizard path ----------------------------------------------------
  const errorText =
    wizard.error === 'LOW_CONFIDENCE'
      ? t(lang, 'err_low_confidence')
      : wizard.error === 'BAD_PHONE'
        ? t(lang, 'err_no_speech')
        : null;

  return (
    <Screen>
      <H1 text={wizardQuestion(wizard)} />
      {wizard.lastHeard ? <Pill fg={COLORS.slate} bg={COLORS.slateSoft} text={`“${wizard.lastHeard}”`} /> : null}
      {errorText ? <Text style={styles.error}>{errorText}</Text> : null}

      <View style={styles.center}>
        <Pressable
          accessibilityRole="button"
          onPressIn={capture}
          onPressOut={capture}
          style={({ pressed }) => [
            styles.mic,
            listening && styles.micActive,
            pressed && !listening && { opacity: 0.9 },
          ]}
        >
          <Text style={styles.micIcon}>{listening ? '⏺' : '🎙'}</Text>
          <Text style={styles.micLabel}>{listening ? t(lang, 'listening') : t(lang, 'hold_to_speak')}</Text>
        </Pressable>
        {thinking ? <Text style={styles.thinking}>{t(lang, 'thinking')}</Text> : null}
      </View>

      {wizard.step === 'REVIEW' ? (
        <View style={styles.actions}>
          <Text style={styles.review}>{reviewText(wizard)}</Text>
          <BigButton label={`✔ ${t(lang, 'confirm')}`} variant="green" onPress={() => {
            const result = wizardResult(wizard);
            if (result) createProfile(result);
          }} />
          <BigButton label={`✖ ${t(lang, 'retry')}`} variant="crimson" onPress={() => setWizard((w) => wizardReducer(w, { type: 'RETRY_ALL' }))} />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', paddingVertical: 16, gap: 12 },
  mic: {
    width: SIZES.ptt,
    height: SIZES.ptt,
    borderRadius: SIZES.ptt / 2,
    backgroundColor: COLORS.amber,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  micActive: { backgroundColor: COLORS.crimson, transform: [{ scale: 1.06 }] },
  micIcon: { fontSize: 40 },
  micLabel: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  thinking: { fontSize: 16, color: COLORS.slate, fontWeight: '700' },
  error: { color: COLORS.crimson, fontWeight: '800', fontSize: 16 },
  actions: { gap: 12, marginTop: 'auto' },
  review: { fontSize: 20, fontWeight: '800', color: COLORS.ink },
  fieldLabel: { fontSize: 16, fontWeight: '800', color: COLORS.ink, marginBottom: 6, marginTop: 12 },
  input: {
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.canvas,
    fontSize: 22,
    padding: 14,
    color: COLORS.ink,
  },
  code: { fontSize: 34, fontWeight: '900', letterSpacing: 2, color: COLORS.ink, textAlign: 'center' },
  codeNote: { fontSize: 14, color: COLORS.slate, marginTop: 10, textAlign: 'center' },
});

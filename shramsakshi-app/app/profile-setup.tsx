import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Image, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage } from '@/src/i18n';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { Card, BigButton, Pill } from '@/src/ui/blocks';
import { VoiceOrb } from '@/src/ui/VoiceOrb';
import { pickAndPersistProfilePhoto } from '@/src/ui/photoHelper';
import { COLORS, SIZES } from '@/src/ui/theme';
import {
  initWizard,
  wizardReducer,
  wizardQuestion,
  wizardResult,
  reviewText,
  type WizardState,
} from '@/src/onboarding/profileWizard';
import { MAX_RECORDING_MS, PROCESSING_TIMEOUT_MS, withPttTimeout } from '@/src/state/pttMachine';
import { processCapture } from '@/src/voice/voiceGateway';
import { LiveRecognizer, expoVoiceIo, sha256TextExpo, randomUuid } from '@/src/voice/expoVoice';
import { File, Paths } from 'expo-file-system';
import { generateRecoveryCode, setActiveProfileId } from '@/src/session/session';
import { insertProfile, updateProfile } from '@/src/db/repository';

/**
 * Onboarding step 3: minimal profile capture -> optional Profile Photo -> 12-char recovery code.
 */
export default function ProfileSetupScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ role?: string }>();
  const role = params.role === 'CONTRACTOR' ? 'CONTRACTOR' : 'WORKER';
  const { lang, driver, kv, reloadProfile, workerConfigured, workerClient } = useApp();
  const ttsLocale = getLanguage(lang).ttsLocale;

  const [voiceMode, setVoiceMode] = useState<boolean | null>(null);
  const [wizard, setWizard] = useState<WizardState>(() => initWizard(lang));
  const [listening, setListening] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [partial, setPartial] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [manual, setManual] = useState({ name: '', trade: '', phone: '' });
  const [createdProfileId, setCreatedProfileId] = useState<string | null>(null);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoStepDone, setPhotoStepDone] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const recognizer = useRef<LiveRecognizer | null>(null);
  const listeningRef = useRef(false);
  const pressSequence = useRef<Promise<void> | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spokenStep = useRef<string>('');

  async function consumeDemoAudio(): Promise<string | null> {
    try {
      const flag = new File(Paths.cache, 'demo_audio.flag');
      if (!flag.exists) return null;
      try { flag.delete(); } catch {}
      return 'file:///data/local/tmp/demo_audio.wav';
    } catch {
      return null;
    }
  }

  useEffect(() => {
    kv.get('pending_voice_mode').then((v) => setVoiceMode(v === '1')).catch(() => setVoiceMode(false));
  }, [kv]);

  useEffect(() => {
    if (voiceMode !== true || createdProfileId) return;
    const q = wizardQuestion(wizard);
    if (!q || wizard.step === 'DONE') return;
    if (spokenStep.current === wizard.step + q) return;
    spokenStep.current = wizard.step + q;
    expoVoiceIo.speak(q, ttsLocale).catch(() => {});
  }, [wizard, voiceMode, ttsLocale, createdProfileId]);

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
  }, []);

  const speakError = useCallback(
    (reason: 'LOW_CONFIDENCE' | 'NO_SPEECH' | 'MIC_DENIED') => {
      const msg = reason === 'LOW_CONFIDENCE' ? t(lang, 'err_low_confidence') : t(lang, 'err_no_speech');
      setCaptureError(msg);
      expoVoiceIo.speak(msg, ttsLocale).catch(() => {});
    },
    [lang, ttsLocale],
  );

  const stopCapture = useCallback(async () => {
    if (!listeningRef.current) return;
    listeningRef.current = false;
    clearWatchdog();
    if (pressSequence.current) await pressSequence.current.catch(() => {});
    setListening(false);
    setPartial(null);
    setThinking(true);
    const rec = recognizer.current;
    const locale = getLanguage(lang).asrLocale;

    const guarded = await withPttTimeout(
      (async () => {
        const live = await (rec?.stop() ?? Promise.resolve(null));
        const audioUri = rec?.getAudioUri() ?? undefined;
        return processCapture({
          io: expoVoiceIo,
          config: { workerConfigured },
          locale,
          liveResult: live,
          audioUri,
        });
      })(),
      PROCESSING_TIMEOUT_MS,
      () => rec?.destroy(),
    );

    setThinking(false);
    if (guarded.timedOut || !guarded.value.ok) {
      speakError(guarded.timedOut ? 'NO_SPEECH' : (guarded.value.reason ?? 'NO_SPEECH'));
      return;
    }
    setCaptureError(null);
    setWizard((w) => {
      const next = wizardReducer(w, { type: 'UTTERANCE', text: guarded.value.transcript, confidence: guarded.value.confidence });
      if (next.error) {
        const msg = next.error === 'LOW_CONFIDENCE' ? t(lang, 'err_low_confidence') : t(lang, 'err_no_speech');
        expoVoiceIo.speak(msg, ttsLocale).catch(() => {});
      }
      return next;
    });
  }, [clearWatchdog, lang, speakError, ttsLocale, workerConfigured]);

  const startCapture = useCallback(() => {
    if (listeningRef.current) return;
    expoVoiceIo.stopSpeaking().catch(() => {});
    listeningRef.current = true;
    setListening(true);
    setPartial(null);
    setCaptureError(null);
    clearWatchdog();
    watchdogRef.current = setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      stopCapture().catch(() => {});
    }, MAX_RECORDING_MS);

    const seq = (async () => {
      if (!recognizer.current) recognizer.current = new LiveRecognizer();
      const rec = recognizer.current;
      const locale = getLanguage(lang).asrLocale;
      const demoUri = __DEV__ ? await consumeDemoAudio() : null;
      const started = await rec.start(locale, (p) => setPartial(p), demoUri ?? undefined).catch(() => false);
      if (!started) {
        listeningRef.current = false;
        clearWatchdog();
        setListening(false);
        setPartial(null);
        speakError('NO_SPEECH');
      }
    })();
    pressSequence.current = seq.finally(() => {
      pressSequence.current = null;
    });
  }, [clearWatchdog, lang, speakError, stopCapture]);

  // AppState + unmount cleanup so mic never gets stuck
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' && (listeningRef.current || thinking)) {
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
        setCreatedProfileId(id);
        setRecoveryCode(code);
      } finally {
        setCreating(false);
      }
    },
    [driver, kv, lang, reloadProfile, role, voiceMode],
  );

  const handlePhotoPick = useCallback(
    async (source: 'camera' | 'gallery') => {
      if (!createdProfileId) return;
      const uri = await pickAndPersistProfilePhoto({ source, profileId: createdProfileId, workerClient });
      if (uri) {
        setPhotoUri(uri);
        await updateProfile(driver, createdProfileId, { photo_uri: uri });
        await reloadProfile();
      }
    },
    [createdProfileId, driver, reloadProfile, workerClient],
  );

  const finishPhotoStep = useCallback(() => {
    setPhotoStepDone(true);
    if (recoveryCode) {
      expoVoiceIo
        .speak(
          `Rikavari kod: ${recoveryCode.replace(/-/g, ' ').split('').join(' ')}. Isse likh lein ya screenshot lein.`,
          'hi-IN',
        )
        .catch(() => {});
    }
  }, [recoveryCode]);

  const manualSave = useCallback(async () => {
    const name = manual.name.trim();
    if (!name) return;
    await createProfile({ name, trade: manual.trade.trim() || 'helper', phone: manual.phone.trim() || null });
  }, [createProfile, manual]);

  // ---- Step 3b: Profile Photo Capture (after basic details, before recovery code) ----
  if (createdProfileId && !photoStepDone) {
    return (
      <View style={styles.root}>
        <CivicHeader
          title="ShramSakshi · Photo"
          subtitle="अपनी फ़ोटो लें या अपलोड करें / Add Your Photo"
        />
        <ScrollView contentContainerStyle={styles.body}>
          <Card style={styles.photoCard} accentColor={COLORS.amber}>
            <Text style={styles.photoTitle}>अपनी फ़ोटो लें या अपलोड करें / Add Your Photo (Optional)</Text>
            <Text style={styles.photoSub}>
              Appears on your 90-Day BOCW Dossier &amp; Form XVI Wage Slip.
            </Text>
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={styles.avatarPreview} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Text style={{ fontSize: 42 }}>👤</Text>
              </View>
            )}
          </Card>

          <View style={styles.actions}>
            <BigButton label="📷 Take Selfie / फ़ोटो लें" variant="amber" onPress={() => handlePhotoPick('camera').catch(() => {})} />
            <BigButton label="🖼 Choose from Gallery / गैलरी" variant="indigo" onPress={() => handlePhotoPick('gallery').catch(() => {})} />
            <BigButton
              label={photoUri ? `✔ ${t(lang, 'continue')}` : 'Skip / छोड़ें →'}
              variant={photoUri ? 'green' : 'slate'}
              onPress={finishPhotoStep}
            />
          </View>
        </ScrollView>
      </View>
    );
  }

  // ---- Step 3c: One-time recovery code shown after photo step ----------------
  if (recoveryCode && photoStepDone) {
    return (
      <View style={styles.root}>
        <CivicHeader title={t(lang, 'recovery_title')} subtitle="Save This 12-Character Code" />
        <ScrollView contentContainerStyle={styles.body}>
          <Card accentColor={COLORS.green}>
            <Text style={styles.code}>{recoveryCode}</Text>
            <Text style={styles.codeNote}>{t(lang, 'recovery_note')}</Text>
          </Card>
          <BigButton
            label={t(lang, 'continue')}
            variant="green"
            onPress={() => router.replace(role === 'CONTRACTOR' ? '/contractor' : '/')}
          />
        </ScrollView>
      </View>
    );
  }

  if (voiceMode === null || creating) {
    return (
      <View style={styles.root}>
        <CivicHeader title="ShramSakshi · Setup" subtitle="Preparing profile…" />
        <View style={styles.center}>
          <Text style={styles.thinking}>…</Text>
        </View>
      </View>
    );
  }

  // ---- Manual path ----------------------------------------------------------
  if (voiceMode === false) {
    return (
      <View style={styles.root}>
        <CivicHeader
          title={role === 'CONTRACTOR' ? t(lang, 'role_contractor') : t(lang, 'role_worker')}
          subtitle="Profile Details"
          onBack={() => router.back()}
        />
        <ScrollView contentContainerStyle={styles.body}>
          <Card accentColor={COLORS.civicIndigo}>
            <Text style={styles.fieldLabel}>{t(lang, 'ask_name')}</Text>
            <TextInput style={styles.input} value={manual.name} onChangeText={(v) => setManual((m) => ({ ...m, name: v }))} />
            <Text style={styles.fieldLabel}>{t(lang, 'ask_trade')}</Text>
            <TextInput style={styles.input} value={manual.trade} onChangeText={(v) => setManual((m) => ({ ...m, trade: v }))} />
            <Text style={styles.fieldLabel}>{t(lang, 'ask_phone')}</Text>
            <TextInput style={styles.input} keyboardType="phone-pad" value={manual.phone} onChangeText={(v) => setManual((m) => ({ ...m, phone: v }))} />
          </Card>
          <BigButton label={t(lang, 'confirm')} variant="green" onPress={manualSave} disabled={!manual.name.trim()} />
        </ScrollView>
      </View>
    );
  }

  // ---- Voice wizard path ----------------------------------------------------
  const errorText =
    captureError ??
    (wizard.error === 'LOW_CONFIDENCE'
      ? t(lang, 'err_low_confidence')
      : wizard.error
        ? t(lang, 'err_no_speech')
        : null);

  return (
    <View style={styles.root}>
      <CivicHeader
        title={role === 'CONTRACTOR' ? t(lang, 'role_contractor') : t(lang, 'role_worker')}
        subtitle="Voice Profile Setup"
        onBack={() => router.back()}
      />
      <ScrollView contentContainerStyle={styles.body}>
        <Card accentColor={COLORS.amber}>
          <Text style={styles.question}>{wizardQuestion(wizard)}</Text>
          {partial ? (
            <View style={{ marginTop: 8 }}>
              <Pill fg={COLORS.civicIndigo} bg={COLORS.amberSoft} text={`🎙 “${partial}”`} />
            </View>
          ) : null}
          {wizard.lastHeard ? (
            <View style={{ marginTop: 8 }}>
              <Pill fg={COLORS.slate} bg={COLORS.slateSoft} text={`“${wizard.lastHeard}”`} />
            </View>
          ) : null}
          {errorText ? <Text style={styles.error}>{errorText}</Text> : null}
        </Card>

        <View style={styles.center}>
          <VoiceOrb
            mode={listening ? 'RECORDING' : thinking ? 'PROCESSING' : 'IDLE'}
            idleLabel={t(lang, 'hold_to_speak')}
            processingLabel={t(lang, 'thinking')}
            onStart={() => { startCapture(); }}
            onStop={() => { stopCapture().catch(() => {}); }}
          />
        </View>

        {wizard.step === 'REVIEW' ? (
          <Card accentColor={COLORS.green} style={{ gap: 12 }}>
            <Text style={styles.review}>{reviewText(wizard)}</Text>
            <BigButton
              label={`✔ ${t(lang, 'confirm')}`}
              variant="green"
              onPress={() => {
                const result = wizardResult(wizard);
                if (result) createProfile(result);
              }}
            />
            <BigButton
              label={`✖ ${t(lang, 'retry')}`}
              variant="crimson"
              onPress={() => setWizard((w) => wizardReducer(w, { type: 'RETRY_ALL' }))}
            />
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.canvas },
  body: { padding: SIZES.space, gap: 14, paddingBottom: 40 },
  center: { alignItems: 'center', paddingVertical: 14, gap: 12 },
  question: { fontSize: 22, fontWeight: '900', color: COLORS.ink },
  thinking: { fontSize: 16, color: COLORS.slate, fontWeight: '700' },
  error: { color: COLORS.crimson, fontWeight: '800', fontSize: 15, marginTop: 8 },
  actions: { gap: 12 },
  review: { fontSize: 19, fontWeight: '800', color: COLORS.ink },
  fieldLabel: { fontSize: 15, fontWeight: '800', color: COLORS.ink, marginBottom: 6, marginTop: 10 },
  input: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.canvas,
    fontSize: 20,
    padding: 12,
    color: COLORS.ink,
  },
  code: { fontSize: 32, fontWeight: '900', letterSpacing: 2, color: COLORS.ink, textAlign: 'center' },
  codeNote: { fontSize: 14, color: COLORS.slate, marginTop: 10, textAlign: 'center' },
  photoCard: { alignItems: 'center', gap: 10 },
  photoTitle: { fontSize: 19, fontWeight: '900', color: COLORS.ink, textAlign: 'center' },
  photoSub: { fontSize: 13, fontWeight: '600', color: COLORS.slate, textAlign: 'center' },
  avatarPreview: { width: 124, height: 124, borderRadius: 62, borderWidth: 3, borderColor: COLORS.amber },
  avatarPlaceholder: {
    width: 124,
    height: 124,
    borderRadius: 62,
    backgroundColor: COLORS.slateSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

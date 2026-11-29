import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { File, Paths } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage } from '@/src/i18n';
import { Screen, Card, BigButton, Pill } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';
import { computeLedger, type DealLike } from '@/src/engine/ledgerMath';
import { classifyDayLog, isInsideSite, type GeoPoint } from '@/src/engine/geofenceVerifier';
import { parseUtterance, parseNumberExpr, type ParsedUtterance } from '@/src/engine/utteranceParser';
import { isEditable } from '@/src/engine/undoGuard';
import { localDateStr } from '@/src/engine/util';
import { initPtt, pttReducer, type PttState } from '@/src/state/pttMachine';
import { processCapture } from '@/src/voice/voiceGateway';
import { buildCheckoutReadback, buildBalanceSpoken, buildErrorSpoken, buildSavedSpoken } from '@/src/voice/readback';
import { captureGpsSnapshot } from '@/src/voice/gps';
import { LiveRecognizer, expoVoiceIo, sha256Base64, randomUuid, NO_AUDIO_SHA } from '@/src/voice/expoVoice';
import { expoSha256, getDriver } from '@/src/db/appDb';
import {
  listDeals,
  listLogs,
  listSettlements,
  getTodayLog,
  insertDailyLog,
  patchCheckout,
  editDailyLog,
} from '@/src/db/repository';
import type { CaptureOutcome } from '@/src/voice/types';

/**
 * Worker Home (DASHBOARD_SPEC §2.1): exactly 4 elements — Unpaid Balance card,
 * BOCW 90-day progress, shift status pill, giant Push-to-Talk mic — plus the
 * spoken Readback Confirm sheet and the 10-minute undo banner.
 */

type TodayLog = { id: string; checkout_at: string | null; created_at: string; half_day: number };

export default function WorkerHomeScreen() {
  const router = useRouter();
  const { ready, profile, lang, workerConfigured } = useApp();
  const [deal, setDeal] = useState<(DealLike & { id: string; site_lat: number; site_lon: number; site_radius_m: number }) | null>(null);
  const [summary, setSummary] = useState<{ netUnpaid: number; bocwDays: number; bocwEligible: boolean } | null>(null);
  const [todayLog, setTodayLog] = useState<TodayLog | null>(null);
  const [state, dispatch] = useReducer(pttReducer, undefined, initPtt);
  const [partial, setPartial] = useState<string | null>(null);
  const [undoDeadline, setUndoDeadline] = useState<string | null>(null);
  const [, setTick] = useState(0);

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
  const listeningRef = useRef(false);
  /** In-flight press sequence — RELEASE must wait for PRESS to land (fast-tap race). */
  const pressSequence = useRef<Promise<void> | null>(null);
  const pulse = useRef(new Animated.Value(1)).current;
  const ttsLocale = getLanguage(lang).ttsLocale;
  const asrLocale = getLanguage(lang).asrLocale;

  const reload = useCallback(async () => {
    if (!profile) return;
    const drv = getDriver();
    const deals = await listDeals(drv, profile.id);
    const first = deals[0];
    setDeal(first ?? null);
    const logs = await listLogs(drv, profile.id);
    const settlements = await listSettlements(drv, profile.id);
    const led = computeLedger(deals, logs, settlements, { includeSelfLogged: true });
    setSummary({ netUnpaid: led.netUnpaid, bocwDays: led.bocwDays, bocwEligible: led.bocwEligible });
    if (first) {
      const tl = await getTodayLog(drv, first.id, localDateStr(new Date()));
      setTodayLog(tl ? { id: tl.id, checkout_at: tl.checkout_at, created_at: tl.created_at, half_day: tl.half_day } : null);
    } else {
      setTodayLog(null);
    }
  }, [profile]);

  useFocusEffect(
    useCallback(() => {
      reload().catch(() => {});
    }, [reload]),
  );

  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // Spoken state announcements (zero-reading principle).
  const provisionalTier = useCallback(
    (s: PttState): string | undefined => {
      if (!deal || !s.checkinPoint) return undefined;
      const r = classifyDayLog({
        checkin: { at: new Date(Date.now() - (s.parsed?.halfDay ? 4 : 8) * 3_600_000).toISOString(), point: s.checkinPoint },
        checkout: { at: new Date().toISOString(), point: s.checkinPoint },
        spokenHours: s.parsed?.spokenHours ?? 8,
        site: { lat: deal.site_lat, lon: deal.site_lon },
        siteRadiusM: deal.site_radius_m,
      });
      return r.tier;
    },
    [deal],
  );

  useEffect(() => {
    const s = state;
    if (s.phase === 'CONFIRM' && s.parsed) {
      const text = buildCheckoutReadback(lang, {
        hours: s.parsed.spokenHours,
        overtime: s.parsed.overtimeHours,
        kharchi: s.parsed.kharchiAmount,
        tier: s.parsed.intent === 'CHECK_OUT' ? provisionalTier(s) : undefined,
      });
      expoVoiceIo.speak(text, ttsLocale).catch(() => {});
    } else if (s.phase === 'FOLLOWUP' && s.followupField && s.parsed) {
      const q = s.parsed.needsFollowup.find((f) => f.field === s.followupField)?.question ?? '';
      expoVoiceIo.speak(q, ttsLocale).catch(() => {});
    } else if (s.phase === 'ERROR') {
      expoVoiceIo.speak(buildErrorSpoken(lang, s.error ?? 'NO_SPEECH'), ttsLocale).catch(() => {});
    } else if (s.phase === 'SAVED') {
      expoVoiceIo.speak(buildSavedSpoken(lang, s.kind ?? 'CHECK_IN'), ttsLocale).catch(() => {});
      setUndoDeadline(s.kind === 'CHECK_IN' && s.savedAtIso ? s.savedAtIso : null);
      reload().catch(() => {});
    } else if (s.phase === 'IDLE') {
      setUndoDeadline(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase]);

  // Recording pulse while the mic is hot.
  useEffect(() => {
    if (state.phase === 'RECORDING') {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1.12, duration: 420, useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 1, duration: 420, useNativeDriver: true }),
        ]),
      );
      loop.start();
      return () => loop.stop();
    }
    pulse.setValue(1);
  }, [state.phase, pulse]);

  const routeIntent = useCallback(
    (intent: ParsedUtterance['intent'], outcome: CaptureOutcome, parsed: ParsedUtterance) => {
      if (intent === 'DEAL_SETUP') {
        dispatch({ type: 'RESET' });
        router.push('/deal-setup');
        return;
      }
      if (intent === 'BALANCE_QUERY') {
        dispatch({ type: 'RESET' });
        if (summary) {
          expoVoiceIo.speak(buildBalanceSpoken(lang, summary.netUnpaid, summary.bocwDays, summary.bocwEligible), ttsLocale).catch(() => {});
        }
        return;
      }
      if (intent === 'REPORT') {
        dispatch({ type: 'RESET' });
        router.push('/officer-report');
        return;
      }
      if (intent === 'CHECK_IN' || intent === 'CHECK_OUT') {
        dispatch({ type: 'CAPTURED', outcome, parsed });
        return;
      }
      dispatch({ type: 'CAPTURED', outcome: { ...outcome, ok: false, reason: 'NO_SPEECH' }, parsed });
    },
    [lang, router, summary, ttsLocale],
  );

  const startCapture = useCallback(() => {
    if (!deal || listeningRef.current) return;
    expoVoiceIo.stopSpeaking().catch(() => {});
    listeningRef.current = true; // set BEFORE any await — release may arrive within ms
    setPartial(null);
    // PRESS dispatches SYNCHRONOUSLY — GPS lands later via PRESS_POINT (system
    // dialogs can stall the snapshot for seconds; the machine must never desync).
    dispatch({ type: 'PRESS' });
    const seq = (async () => {
      const gps = await captureGpsSnapshot();
      dispatch({ type: 'PRESS_POINT', point: gps.point ?? { lat: deal.site_lat, lon: deal.site_lon } });
      if (!recognizer.current) recognizer.current = new LiveRecognizer();
      const demoUri = __DEV__ ? await consumeDemoAudio() : null;
      const started = await recognizer.current.start(asrLocale, (p) => setPartial(p), demoUri ?? undefined).catch(() => false);
      if (!started) {
        // live ASR unavailable — still allow cloud tier to transcribe the recorded clip
        setPartial(null);
      }
      // Evidence audio: the recognizer persists its own capture (recordingOptions.persist);
      // the URI arrives on the audioend event — no parallel MediaRecorder, no OEM mic conflict.
    })();
    pressSequence.current = seq.finally(() => {
      pressSequence.current = null;
    });
  }, [asrLocale, deal, dispatch]);

  const stopCapture = useCallback(async () => {
    if (!listeningRef.current) return;
    listeningRef.current = false;
    // Fast-tap race: the PRESS may still be in flight — wait for it before RELEASE.
    if (pressSequence.current) await pressSequence.current.catch(() => {});
    dispatch({ type: 'RELEASE' });
    setPartial(null);

    // 1) finalize recognition -> transcript + persisted audio -> SHA-256(base64)
    const live = await (recognizer.current?.stop() ?? Promise.resolve(null));
    const audioUri = recognizer.current?.getAudioUri() ?? null;
    let audioSha: string | undefined;
    try {
      if (audioUri) {
        const base64 = await FileSystem.readAsStringAsync(audioUri, { encoding: FileSystem.EncodingType.Base64 });
        audioSha = await sha256Base64(base64);
      }
    } catch {
      audioSha = undefined; // live-transcript-only evidence (documented fallback)
    }

    // 2) transcript: live ASR first, cloud boost only if live failed (3-tier cascade)
    const outcome = await processCapture({
      io: expoVoiceIo,
      config: { workerConfigured },
      locale: asrLocale,
      liveResult: live,
      audioUri: audioUri ?? undefined,
      audioSha256: audioSha ?? NO_AUDIO_SHA,
    });

    // 3) follow-up answers are field-contextual ("teen sau" means kharchi here)
    if (state.phase === 'FOLLOWUP' && state.followupField && outcome.ok) {
      const answer = outcome.transcript;
      if (state.followupField === 'kharchi') {
        if (/kuch nahi|nahi|nahin|zero/.test(answer.toLowerCase())) {
          dispatch({ type: 'FOLLOWUP_VALUE', field: 'kharchi', value: 0, explicitZero: true });
          return;
        }
        const num = parseNumberExpr(answer.toLowerCase().replace(/[₹]/g, ' ').replace(/[.,]/g, ' ').split(/\s+/).filter(Boolean), 0);
        if (num && num.value > 0) {
          dispatch({ type: 'FOLLOWUP_VALUE', field: 'kharchi', value: num.value });
          return;
        }
        expoVoiceIo.speak(t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
        dispatch({ type: 'RESET' });
        return;
      }
      // hours answer ("aath ghante" parses normally)
      const ap = parseUtterance(answer, outcome.confidence);
      if (ap.spokenHours !== undefined) {
        dispatch({ type: 'FOLLOWUP_VALUE', field: 'hours', value: ap.spokenHours });
        return;
      }
      expoVoiceIo.speak(t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
      dispatch({ type: 'RESET' });
      return;
    }

    const parsed = parseUtterance(outcome.transcript, outcome.confidence);
    routeIntent(parsed.intent, outcome, parsed);
  }, [asrLocale, lang, routeIntent, state.phase, state.followupField, ttsLocale, workerConfigured]);

  const confirmSave = useCallback(async () => {
    if (!profile || !deal || !state.parsed || !state.outcome) return;
    dispatch({ type: 'CONFIRM_SAVE' });
    const drv = getDriver();
    const nowIso = new Date().toISOString();
    const p = state.parsed;
    const point: GeoPoint = state.checkinPoint ?? { lat: deal.site_lat, lon: deal.site_lon };
    const audioSha = state.outcome.audioSha256 ?? NO_AUDIO_SHA;
    const logId = await randomUuid();
    try {
      if (p.intent === 'CHECK_IN') {
        // Undo-editing an existing check-in (10-minute window) vs fresh check-in.
        if (state.editOfLogId) {
          await editDailyLog(drv, state.editOfLogId, { spoken_hours: p.spokenHours ?? 8, kharchi_amount: p.kharchiAmount ?? 0 }, nowIso, expoSha256);
          dispatch({ type: 'SAVE_DONE', logId: state.editOfLogId, atIso: nowIso });
        } else {
          const log = await insertDailyLog(
            drv,
            {
              id: logId,
              profile_id: profile.id,
              deal_id: deal.id,
              work_date: localDateStr(new Date()),
              checkin: { at: nowIso, point },
              spoken_hours: p.spokenHours ?? 8,
              kharchi_amount: p.kharchiAmount ?? 0,
              raw_transcript: state.outcome.transcript,
              audio_sha256: audioSha,
              created_at: nowIso,
            },
            expoSha256,
          );
          dispatch({ type: 'SAVE_DONE', logId: log.id, atIso: nowIso });
        }
        return;
      }
      // CHECK_OUT: patch the existing check-in when present, else log the full day.
      if (todayLog && !todayLog.checkout_at) {
        await patchCheckout(
          drv,
          todayLog.id,
          {
            checkout: { at: nowIso, point },
            spoken_hours: p.spokenHours ?? 8,
            overtime_hours: p.overtimeHours ?? 0,
            kharchi_amount: p.kharchiAmount ?? 0,
            half_day: p.halfDay,
            raw_transcript: state.outcome.transcript,
          },
          nowIso,
          expoSha256,
        );
        dispatch({ type: 'SAVE_DONE', logId: todayLog.id, atIso: nowIso });
        return;
      }
      const hoursAgo = p.halfDay ? 4 : p.spokenHours ?? 8;
      const log = await insertDailyLog(
        drv,
        {
          id: logId,
          profile_id: profile.id,
          deal_id: deal.id,
          work_date: localDateStr(new Date()),
          checkin: { at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(), point },
          checkout: { at: nowIso, point },
          spoken_hours: p.spokenHours ?? 8,
          overtime_hours: p.overtimeHours ?? 0,
          kharchi_amount: p.kharchiAmount ?? 0,
          half_day: p.halfDay,
          raw_transcript: state.outcome.transcript,
          audio_sha256: audioSha,
          created_at: nowIso,
        },
        expoSha256,
      );
      dispatch({ type: 'SAVE_DONE', logId: log.id, atIso: nowIso });
    } catch {
      dispatch({ type: 'RESET' });
      expoVoiceIo.speak(t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
    }
  }, [deal, dispatch, lang, profile, state, todayLog, ttsLocale]);

  // First launch / no profile -> straight to the onboarding chain (MASTER_PLAN §8.0).
  useEffect(() => {
    if (ready && !profile) router.replace('/language');
  }, [ready, profile, router]);

  if (!ready || !profile) return null;

  const undoActive =
    state.phase === 'SAVED' && state.kind === 'CHECK_IN' && state.savedAtIso !== undefined && isEditable(state.savedAtIso, new Date().toISOString());
  const insideSite =
    deal && state.checkinPoint ? isInsideSite(state.checkinPoint, { lat: deal.site_lat, lon: deal.site_lon }, deal.site_radius_m) : null;

  const shiftPill = todayLog
    ? todayLog.checkout_at
      ? { label: `${t(lang, 'day_sealed')} ✓`, fg: COLORS.slate, bg: COLORS.slateSoft }
      : {
          label: `${t(lang, 'on_site_since')} ${new Date(todayLog.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          fg: COLORS.green,
          bg: COLORS.greenSoft,
        }
    : { label: t(lang, 'not_checked_in'), fg: COLORS.amberDark, bg: '#FEF3C7' };

  return (
    <Screen>
      {/* 1 — Unpaid balance card */}
      <Card>
        <Text style={s.cardLabel}>{t(lang, 'unpaid_balance')}</Text>
        <Text style={s.balance}>{summary ? `₹${summary.netUnpaid.toLocaleString('en-IN')}` : '₹…'}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            summary && expoVoiceIo.speak(buildBalanceSpoken(lang, summary.netUnpaid, summary.bocwDays, summary.bocwEligible), ttsLocale).catch(() => {})
          }
        >
          <Text style={s.speaker}>🔊 {t(lang, 'speak_my_balance')}</Text>
        </Pressable>
      </Card>

      {/* 2 — BOCW 90-day progress */}
      <Card>
        <Text style={s.cardLabel}>{summary ? `${summary.bocwDays} / 90 ${t(lang, 'bocw_progress')}` : t(lang, 'bocw_progress')}</Text>
        <View style={s.barWrap}>
          <View style={[s.barFill, { width: `${Math.min(100, ((summary?.bocwDays ?? 0) / 90) * 100)}%` }]} />
        </View>
        {summary?.bocwEligible ? <Pill fg={COLORS.green} bg={COLORS.greenSoft} text={t(lang, 'bocw_ready')} /> : null}
      </Card>

      {/* 3 — Shift status pill */}
      <Pill fg={shiftPill.fg} bg={shiftPill.bg} text={shiftPill.label} />

      {!deal ? <BigButton label={`➕ ${t(lang, 'new_site')}`} variant="ink" onPress={() => router.push('/deal-setup')} /> : null}

      {/* 4 — Giant Push-to-Talk mic */}
      <View style={s.center}>
        <Animated.View style={{ transform: [{ scale: pulse }] }}>
          <Pressable
            accessibilityRole="button"
            disabled={!deal}
            onPressIn={() => {
              startCapture();
            }}
            onPressOut={() => {
              stopCapture().catch(() => {});
            }}
            style={[s.mic, state.phase === 'RECORDING' && { backgroundColor: COLORS.crimson }]}
          >
            <Text style={s.micIcon}>{state.phase === 'RECORDING' ? '⏺' : '🎙'}</Text>
          </Pressable>
        </Animated.View>
        <Text style={s.micLabel}>
          {!deal
            ? t(lang, 'new_site')
            : state.phase === 'RECORDING'
              ? t(lang, 'listening')
              : state.phase === 'PROCESSING' || state.phase === 'FOLLOWUP'
                ? t(lang, 'thinking')
                : t(lang, 'hold_to_speak')}
        </Text>
        {partial ? <Pill fg={COLORS.slate} bg={COLORS.slateSoft} text={`“${partial}”`} /> : null}
      </View>

      {/* Readback Confirm sheet */}
      {state.phase === 'CONFIRM' || state.phase === 'FOLLOWUP' || state.phase === 'ERROR' ? (
        <View style={s.sheetWrap}>
          <Card style={s.sheet}>
            {state.phase === 'CONFIRM' && state.parsed ? (
              <>
                <View style={s.pillRow}>
                  {state.parsed.spokenHours !== undefined ? (
                    <Pill fg={COLORS.teal} bg={COLORS.tealSoft} text={`${state.parsed.spokenHours} ${t(lang, 'rb_hours')}`} />
                  ) : null}
                  {state.parsed.overtimeHours ? (
                    <Pill fg={COLORS.amberDark} bg="#FEF3C7" text={`+${state.parsed.overtimeHours} ${t(lang, 'rb_ot')}`} />
                  ) : null}
                  {state.parsed.kharchiAmount !== undefined ? (
                    <Pill fg={COLORS.ink} bg={COLORS.slateSoft} text={`${t(lang, 'rb_kharchi')} ₹${state.parsed.kharchiAmount}`} />
                  ) : null}
                  {insideSite !== null ? (
                    <Pill fg={insideSite ? COLORS.green : COLORS.slate} bg={insideSite ? COLORS.greenSoft : COLORS.slateSoft} text={insideSite ? '📍 ✓' : '📍 ✗'} />
                  ) : null}
                </View>
                {state.parsed.intent === 'CHECK_OUT' && provisionalTier(state) === 'MISMATCH_FLAGGED' ? (
                  <Text style={s.mismatch}>{t(lang, 'rb_mismatch')}</Text>
                ) : null}
                <View style={s.actionsRow}>
                  <BigButton label="✔" variant="green" onPress={() => confirmSave().catch(() => {})} />
                  <BigButton label="✖" variant="crimson" onPress={() => dispatch({ type: 'CANCEL' })} />
                </View>
              </>
            ) : null}
            {state.phase === 'FOLLOWUP' && state.followupField === 'kharchi' ? (
              <>
                <Text style={s.followup}>{state.parsed?.needsFollowup.find((f) => f.field === 'kharchi')?.question}</Text>
                <BigButton label={`${t(lang, 'rb_kharchi')} = 0`} variant="slate" onPress={() => dispatch({ type: 'FOLLOWUP_VALUE', field: 'kharchi', value: 0, explicitZero: true })} />
              </>
            ) : null}
            {state.phase === 'ERROR' ? <BigButton label={`🎙 ${t(lang, 'retry')}`} variant="amber" onPress={() => dispatch({ type: 'RETRY' })} /> : null}
          </Card>
        </View>
      ) : null}

      {/* 10-minute undo banner */}
      {undoActive ? (
        <View style={s.undoBanner}>
          <Text style={s.undoText}>{t(lang, 'rb_undo_hint')}</Text>
          <Pressable onPress={() => dispatch({ type: 'UNDO_EDIT', targetCheckinLogId: state.savedLogId })}>
            <Text style={s.undoAction}>{t(lang, 'retry')}</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={s.footerLinks}>
        <Pressable onPress={() => router.push('/timeline')}>
          <Text style={s.footerLink}>{t(lang, 'my_days')}</Text>
        </Pressable>
        <Pressable onPress={() => router.push('/settings')}>
          <Text style={s.footerLink}>⚙ {t(lang, 'settings_title')}</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  cardLabel: { fontSize: 14, fontWeight: '800', color: '#475569', letterSpacing: 0.5 },
  balance: { fontSize: SIZES.fontHero, fontWeight: '900', color: COLORS.ink, marginTop: 4 },
  speaker: { fontSize: 16, fontWeight: '800', color: COLORS.teal, marginTop: 8 },
  barWrap: { height: 14, borderRadius: 999, backgroundColor: COLORS.slateSoft, marginTop: 8, overflow: 'hidden' },
  barFill: { height: 14, borderRadius: 999, backgroundColor: COLORS.amber },
  center: { alignItems: 'center', paddingVertical: 10, gap: 8, marginTop: 'auto' },
  mic: {
    width: SIZES.ptt,
    height: SIZES.ptt,
    borderRadius: SIZES.ptt / 2,
    backgroundColor: COLORS.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micIcon: { fontSize: 46, color: '#FFF' },
  micLabel: { fontSize: 16, fontWeight: '800', color: COLORS.ink },
  sheetWrap: { position: 'absolute', left: 12, right: 12, bottom: 64 },
  sheet: { gap: 12, borderColor: COLORS.amber },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionsRow: { flexDirection: 'row', gap: 12, height: SIZES.primaryAction },
  mismatch: { color: COLORS.crimson, fontWeight: '800' },
  followup: { fontSize: 20, fontWeight: '800', color: COLORS.ink },
  undoBanner: {
    backgroundColor: COLORS.crimsonSoft,
    borderRadius: SIZES.radius,
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  undoText: { color: COLORS.crimson, fontWeight: '700', flex: 1 },
  undoAction: { color: COLORS.crimson, fontWeight: '900', fontSize: 16 },
  footerLinks: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  footerLink: { fontSize: 16, fontWeight: '800', color: COLORS.slate },
});

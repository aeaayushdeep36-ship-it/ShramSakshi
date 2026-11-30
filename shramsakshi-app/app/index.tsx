import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { File, Paths } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import { useApp } from '@/src/state/appContext';
import { t, getLanguage } from '@/src/i18n';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { SkeletonCard } from '@/src/ui/Skeleton';
import { VoiceOrb } from '@/src/ui/VoiceOrb';
import { Card, BigButton, Pill, BocwProgressRing, BottomTabBar, ReadbackSheet, SpeakingWaveform } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';
import { computeLedger, type DealLike } from '@/src/engine/ledgerMath';
import { classifyDayLog, isInsideSite, type GeoPoint } from '@/src/engine/geofenceVerifier';
import { parseNumberExpr, parseUtterance, type ParsedUtterance } from '@/src/engine/utteranceParser';
import { parseUtteranceSemantic } from '@/src/engine/semanticParser';
import { isEditable } from '@/src/engine/undoGuard';
import { localDateStr } from '@/src/engine/util';
import {
  initPtt,
  MAX_RECORDING_MS,
  PROCESSING_TIMEOUT_MS,
  pttReducer,
  withPttTimeout,
  type PttState,
} from '@/src/state/pttMachine';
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
  setKharchiConfirmation,
  attachServerReceipt,
  type DailyLogRow,
} from '@/src/db/repository';
import type { CaptureOutcome } from '@/src/voice/types';

/**
 * Worker Home (DASHBOARD_SPEC §2.1):
 * Strictly 4 core elements — Unpaid Balance card, BOCW 90-day Progress Ring,
 * Shift Status pill, Giant Push-to-Talk mic — plus in-flow Readback Confirm sheet
 * (zero mic overlap), Dual-Entry Contractor Kharchi banner, 10-min undo for both
 * check-in & check-out, and 3-tab bottom bar.
 */

export default function WorkerHomeScreen() {
  const router = useRouter();
  const { ready, profile, lang, workerConfigured, workerClient } = useApp();
  const [deal, setDeal] = useState<(DealLike & { id: string; site_lat: number; site_lon: number; site_radius_m: number; contractor_ack_status?: string }) | null>(null);
  const [summary, setSummary] = useState<{ netUnpaid: number; bocwDays: number; bocwEligible: boolean } | null>(null);
  const [todayLog, setTodayLog] = useState<DailyLogRow | null>(null);
  const [pendingKharchi, setPendingKharchi] = useState<DailyLogRow | null>(null);
  const [state, dispatch] = useReducer(pttReducer, undefined, initPtt);
  const [partial, setPartial] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const recognizer = useRef<LiveRecognizer | null>(null);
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
  const listeningRef = useRef(false);
  const pressSequence = useRef<Promise<void> | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopCaptureRef = useRef<() => Promise<void>>(async () => {});
  const ttsLocale = getLanguage(lang).ttsLocale;
  const asrLocale = getLanguage(lang).asrLocale;

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
  }, []);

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
    const unconfirmed = logs.find((l) => l.kharchi_source === 'CONTRACTOR' && l.kharchi_confirmed === 0 && l.kharchi_amount > 0);
    setPendingKharchi(unconfirmed ?? null);
    if (first) {
      const tl = await getTodayLog(drv, first.id, localDateStr(new Date()));
      setTodayLog(tl ?? null);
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

  // PHASE-3 AUDIT FIX: Use real todayLog.checkin_at + checkin GPS when available so
  // the amber mismatch warning displays accurately BEFORE the worker taps Green Check.
  const provisionalTier = useCallback(
    (s: PttState): string | undefined => {
      if (!deal || !s.checkinPoint) return undefined;
      const realCheckinAt = todayLog?.checkin_at ?? new Date(Date.now() - (s.parsed?.halfDay ? 4 : 8) * 3_600_000).toISOString();
      const realCheckinPt: GeoPoint =
        todayLog?.checkin_lat != null && todayLog?.checkin_lon != null
          ? { lat: todayLog.checkin_lat, lon: todayLog.checkin_lon }
          : s.checkinPoint;
      const r = classifyDayLog({
        checkin: { at: realCheckinAt, point: realCheckinPt },
        checkout: { at: new Date().toISOString(), point: s.checkinPoint },
        spokenHours: s.parsed?.spokenHours ?? 8,
        site: { lat: deal.site_lat, lon: deal.site_lon },
        siteRadiusM: deal.site_radius_m,
      });
      return r.tier;
    },
    [deal, todayLog],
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
      reload().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase]);

  // AppState + unmount cleanup so mic never hangs on background/notification
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' && (listeningRef.current || state.phase === 'RECORDING' || state.phase === 'PROCESSING')) {
        listeningRef.current = false;
        clearWatchdog();
        recognizer.current?.destroy();
        setPartial(null);
        dispatch({ type: 'RESET' });
      }
    });
    return () => {
      sub.remove();
      clearWatchdog();
      recognizer.current?.destroy();
    };
  }, [clearWatchdog, state.phase]);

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
    listeningRef.current = true;
    setPartial(null);
    dispatch({ type: 'PRESS' });
    clearWatchdog();
    watchdogRef.current = setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      stopCaptureRef.current().catch(() => {});
    }, MAX_RECORDING_MS);
    const seq = (async () => {
      const gps = await captureGpsSnapshot();
      dispatch({ type: 'PRESS_POINT', point: gps.point ?? { lat: deal.site_lat, lon: deal.site_lon } });
      if (!recognizer.current) recognizer.current = new LiveRecognizer();
      const demoUri = __DEV__ ? await consumeDemoAudio() : null;
      const started = await recognizer.current.start(asrLocale, (p) => setPartial(p), demoUri ?? undefined).catch(() => false);
      if (!started) setPartial(null);
    })();
    pressSequence.current = seq.finally(() => {
      pressSequence.current = null;
    });
  }, [asrLocale, clearWatchdog, deal]);

  const stopCapture = useCallback(async () => {
    if (!listeningRef.current) return;
    listeningRef.current = false;
    clearWatchdog();
    if (pressSequence.current) await pressSequence.current.catch(() => {});
    dispatch({ type: 'RELEASE' });
    setPartial(null);

    const guarded = await withPttTimeout(
      (async () => {
        const live = await (recognizer.current?.stop() ?? Promise.resolve(null));
        const audioUri = recognizer.current?.getAudioUri() ?? null;
        let audioSha: string | undefined;
        try {
          if (audioUri) {
            const base64 = await FileSystem.readAsStringAsync(audioUri, { encoding: FileSystem.EncodingType.Base64 });
            audioSha = await sha256Base64(base64);
          }
        } catch {
          audioSha = undefined;
        }

        const outcome = await processCapture({
          io: expoVoiceIo,
          config: { workerConfigured },
          locale: asrLocale,
          liveResult: live,
          audioUri: audioUri ?? undefined,
          audioSha256: audioSha ?? NO_AUDIO_SHA,
        });
        return outcome;
      })(),
      PROCESSING_TIMEOUT_MS,
      () => recognizer.current?.destroy(),
    );

    if (guarded.timedOut) {
      expoVoiceIo.speak(t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
      dispatch({ type: 'RESET' });
      return;
    }

    const outcome = guarded.value;

    if (state.phase === 'FOLLOWUP' && state.followupField && outcome.ok) {
      const answer = outcome.transcript;
      if (state.followupField === 'kharchi') {
        if (/(kuch nahi|nahi|nahin|zero|नहीं|कुछ नहीं|जीरो)/i.test(answer)) {
          dispatch({ type: 'FOLLOWUP_VALUE', field: 'kharchi', value: 0, explicitZero: true });
          return;
        }
        const localParsed = parseUtterance(`${answer} kharchi`, outcome.confidence);
        if (localParsed.kharchiAmount !== undefined) {
          dispatch({ type: 'FOLLOWUP_VALUE', field: 'kharchi', value: localParsed.kharchiAmount });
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
      const ap = parseUtterance(answer, outcome.confidence);
      if (ap.spokenHours !== undefined) {
        dispatch({ type: 'FOLLOWUP_VALUE', field: 'hours', value: ap.spokenHours });
        return;
      }
      expoVoiceIo.speak(t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
      dispatch({ type: 'RESET' });
      return;
    }

    // Online Semantic LLM Primary -> Offline Devanagari+Hinglish Fallback
    const { parsed } = await parseUtteranceSemantic({
      transcript: outcome.transcript,
      confidence: outcome.confidence,
      locale: asrLocale,
      hasActiveDeal: deal !== null,
      checkedInToday: todayLog !== null && !todayLog.checkout_at,
      remoteParser: workerConfigured ? (req) => workerClient.parseSemantic(req) : undefined,
    });
    routeIntent(parsed.intent, outcome, parsed);
  }, [asrLocale, clearWatchdog, deal, lang, routeIntent, state.phase, state.followupField, todayLog, ttsLocale, workerClient, workerConfigured]);

  useEffect(() => {
    stopCaptureRef.current = stopCapture;
  }, [stopCapture]);

  const confirmSave = useCallback(async () => {
    if (!profile || !deal || !state.parsed || !state.outcome) return;
    dispatch({ type: 'CONFIRM_SAVE' });
    const drv = getDriver();
    const nowIso = new Date().toISOString();
    const p = state.parsed;
    const point: GeoPoint = state.checkinPoint ?? { lat: deal.site_lat, lon: deal.site_lon };
    const audioSha = state.outcome.audioSha256 ?? NO_AUDIO_SHA;
    const logId = await randomUuid();

    const maybeAttachReceipt = async (saved: DailyLogRow) => {
      if (!workerConfigured) return;
      const receipt = await workerClient.requestReceipt(saved.entry_hash, profile.id, saved.device_id);
      if (receipt) {
        await attachServerReceipt(drv, saved.id, receipt.server_receipt_at, receipt.server_receipt_sig);
      }
    };

    try {
      if (state.editOfLogId) {
        const edited = await editDailyLog(
          drv,
          state.editOfLogId,
          {
            spoken_hours: p.spokenHours ?? 8,
            overtime_hours: p.overtimeHours ?? 0,
            kharchi_amount: p.kharchiAmount ?? 0,
            half_day: p.halfDay,
          },
          nowIso,
          expoSha256,
        );
        maybeAttachReceipt(edited).catch(() => {});
        dispatch({ type: 'SAVE_DONE', logId: edited.id, atIso: nowIso });
        return;
      }

      if (p.intent === 'CHECK_IN') {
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
        maybeAttachReceipt(log).catch(() => {});
        dispatch({ type: 'SAVE_DONE', logId: log.id, atIso: nowIso });
        return;
      }

      if (todayLog && !todayLog.checkout_at) {
        const patched = await patchCheckout(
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
        maybeAttachReceipt(patched).catch(() => {});
        dispatch({ type: 'SAVE_DONE', logId: patched.id, atIso: nowIso });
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
      maybeAttachReceipt(log).catch(() => {});
      dispatch({ type: 'SAVE_DONE', logId: log.id, atIso: nowIso });
    } catch {
      dispatch({ type: 'RESET' });
      expoVoiceIo.speak(t(lang, 'err_no_speech'), ttsLocale).catch(() => {});
    }
  }, [deal, lang, profile, state, todayLog, ttsLocale, workerClient, workerConfigured]);

  const handleKharchiDecision = useCallback(
    async (confirmed: boolean) => {
      if (!pendingKharchi) return;
      await setKharchiConfirmation(getDriver(), pendingKharchi.id, confirmed, new Date().toISOString());
      await reload();
    },
    [pendingKharchi, reload],
  );

  // Route onboarding or Contractor role cleanly on launch
  useEffect(() => {
    if (!ready) return;
    if (!profile) {
      router.replace('/language');
    } else if (profile.role === 'CONTRACTOR') {
      router.replace('/contractor');
    }
  }, [ready, profile, router]);

  if (!ready || !profile || profile.role === 'CONTRACTOR') return null;

  // PHASE-3 AUDIT FIX: 10-min undo banner now works for BOTH CHECK_IN and CHECK_OUT.
  const undoActive =
    state.phase === 'SAVED' && state.savedAtIso !== undefined && isEditable(state.savedAtIso, new Date().toISOString());
  const insideSite =
    deal && state.checkinPoint ? isInsideSite(state.checkinPoint, { lat: deal.site_lat, lon: deal.site_lon }, deal.site_radius_m) : null;
  const showingSheet = state.phase === 'CONFIRM' || state.phase === 'FOLLOWUP' || state.phase === 'ERROR';

  const shiftPill = todayLog
    ? todayLog.checkout_at
      ? { label: `${t(lang, 'day_sealed')} ✓`, fg: COLORS.slate, bg: COLORS.slateSoft }
      : {
          label: `${t(lang, 'on_site_since')} ${new Date(todayLog.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          fg: COLORS.green,
          bg: COLORS.greenSoft,
        }
    : { label: t(lang, 'not_checked_in'), fg: COLORS.amberDark, bg: '#FEF3C7' };

  const ackStatus = deal?.contractor_ack_status ?? 'PENDING';

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <CivicHeader
        title="ShramSakshi · श्रमसाक्षी"
        subtitle={deal ? `📍 ${deal.site_name} · ${deal.contractor_name}` : profile.name}
        rightLabel={`⚙ ${t(lang, 'settings_title')}`}
        onRightPress={() => router.push('/settings')}
      />

      <ScrollView style={{ flex: 1 }} contentContainerStyle={s.scrollBody}>
        {/* 1 — Unpaid Balance Card (or Skeleton Shimmer) */}
        {summary === null ? (
          <SkeletonCard lines={3} />
        ) : (
          <Card accentColor={COLORS.civicIndigo}>
            <Text style={s.cardLabel}>{t(lang, 'unpaid_balance')}</Text>
            <Text style={s.balance}>{`₹${summary.netUnpaid.toLocaleString('en-IN')}`}</Text>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [s.speakerPill, pressed && { opacity: 0.8 }]}
              onPress={() =>
                expoVoiceIo.speak(buildBalanceSpoken(lang, summary.netUnpaid, summary.bocwDays, summary.bocwEligible), ttsLocale).catch(() => {})
              }
            >
              <Text style={s.speaker}>{`🔊 ${t(lang, 'speak_my_balance')}`}</Text>
            </Pressable>
          </Card>
        )}

        {/* 2 — BOCW 90-Day Circular Progress Ring */}
        {summary === null ? (
          <SkeletonCard lines={2} />
        ) : (
          <Card accentColor={summary.bocwEligible ? COLORS.green : COLORS.amber}>
            <BocwProgressRing days={summary.bocwDays} label={t(lang, 'bocw_progress')} />
            {summary.bocwEligible ? (
              <View style={{ marginTop: 8 }}>
                <Pill fg={COLORS.green} bg={COLORS.greenSoft} text={t(lang, 'bocw_ready')} />
              </View>
            ) : null}
          </Card>
        )}

        {/* 3 — Shift Status + Deal Ack Badges */}
        <View style={s.badgeRow}>
          <Pill fg={shiftPill.fg} bg={shiftPill.bg} text={shiftPill.label} />
          {deal ? (
            <Pill
              fg={ackStatus === 'ACCEPTED' ? COLORS.green : ackStatus === 'DECLINED' ? COLORS.crimson : COLORS.amberDark}
              bg={ackStatus === 'ACCEPTED' ? COLORS.greenSoft : ackStatus === 'DECLINED' ? COLORS.crimsonSoft : COLORS.amberSoft}
              text={
                ackStatus === 'ACCEPTED'
                  ? '✔ Accepted by Thekedar'
                  : ackStatus === 'DECLINED'
                    ? '✖ Declined by Thekedar'
                    : '⏳ Pending Thekedar Accept'
              }
            />
          ) : null}
        </View>

        {/* Dual-Entry Contractor Kharchi Confirmation Banner */}
        {pendingKharchi ? (
          <Card style={{ borderColor: COLORS.amber, backgroundColor: '#FFFBEB' }} accentColor={COLORS.amber}>
            <Text style={s.kharchiPrompt}>
              {`ठेकेदार ने ₹${pendingKharchi.kharchi_amount} खर्ची दर्ज किया (${pendingKharchi.work_date}) — क्या मिला?`}
            </Text>
            <View style={s.actionsRow}>
              <BigButton label="✔ मिला" variant="green" height={54} style={{ flex: 1 }} onPress={() => handleKharchiDecision(true).catch(() => {})} />
              <BigButton label="✖ नहीं" variant="crimson" height={54} style={{ flex: 1 }} onPress={() => handleKharchiDecision(false).catch(() => {})} />
            </View>
          </Card>
        ) : null}

        {!deal ? <BigButton label={`➕ ${t(lang, 'new_site')}`} variant="indigo" height={58} onPress={() => router.push('/deal-setup')} /> : null}

        {/* 4 — Thumb-Zone Push-to-Talk Voice Orb */}
        {!showingSheet ? (
          <View style={s.center}>
            <VoiceOrb
              mode={state.phase === 'RECORDING' ? 'RECORDING' : state.phase === 'PROCESSING' ? 'PROCESSING' : 'IDLE'}
              disabled={!deal}
              idleLabel={!deal ? t(lang, 'new_site') : t(lang, 'hold_to_speak')}
              processingLabel={t(lang, 'thinking')}
              onStart={() => startCapture()}
              onStop={() => { stopCapture().catch(() => {}); }}
            />
            {partial ? <Pill fg={COLORS.slate} bg={COLORS.slateSoft} text={`“${partial}”`} /> : null}
          </View>
        ) : null}

        {/* 10-Minute Undo Banner */}
        {undoActive ? (
          <View style={s.undoBanner}>
            <Text style={s.undoText}>{t(lang, 'rb_undo_hint')}</Text>
            <Pressable onPress={() => dispatch({ type: 'UNDO_EDIT', targetCheckinLogId: state.savedLogId })}>
              <Text style={s.undoAction}>{t(lang, 'retry')}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      {/* Spring-Animated Spoken Readback Bottom Sheet */}
      {showingSheet ? (
        <ReadbackSheet>
          <View style={s.sheetHead}>
            <SpeakingWaveform active />
            <Text style={s.sheetTitle}>🔊 ShramSakshi Readback</Text>
          </View>

          {state.phase === 'CONFIRM' && state.parsed ? (
            <>
              <View style={s.pillRow}>
                {state.parsed.spokenHours !== undefined ? (
                  <Pill fg={COLORS.teal} bg={COLORS.tealSoft} text={`${state.parsed.spokenHours} ${t(lang, 'rb_hours')}`} />
                ) : null}
                {state.parsed.overtimeHours ? (
                  <Pill fg={COLORS.amberDark} bg={COLORS.amberSoft} text={`+${state.parsed.overtimeHours} ${t(lang, 'rb_ot')}`} />
                ) : null}
                {state.parsed.kharchiAmount !== undefined ? (
                  <Pill fg={COLORS.ink} bg={COLORS.slateSoft} text={`${t(lang, 'rb_kharchi')} ₹${state.parsed.kharchiAmount}`} />
                ) : null}
                {insideSite !== null ? (
                  <Pill fg={insideSite ? COLORS.green : COLORS.slate} bg={insideSite ? COLORS.greenSoft : COLORS.slateSoft} text={insideSite ? '📍 ✓' : '📍 ✗'} />
                ) : null}
              </View>
              {state.parsed.intent === 'CHECK_OUT' && provisionalTier(state) === 'MISMATCH_FLAGGED' ? (
                <Text style={s.mismatch}>⚠ {t(lang, 'rb_mismatch')}</Text>
              ) : null}
              <View style={s.actionsRow}>
                <BigButton label={`✔ ${t(lang, 'confirm')}`} variant="green" style={{ flex: 1 }} onPress={() => confirmSave().catch(() => {})} />
                <BigButton label={`✖ ${t(lang, 'retry')}`} variant="crimson" style={{ flex: 1 }} onPress={() => dispatch({ type: 'CANCEL' })} />
              </View>
            </>
          ) : null}

          {state.phase === 'FOLLOWUP' && state.followupField === 'kharchi' ? (
            <>
              <Text style={s.followup}>{state.parsed?.needsFollowup.find((f) => f.field === 'kharchi')?.question}</Text>
              <BigButton label={`${t(lang, 'rb_kharchi')} = 0`} variant="slate" height={56} onPress={() => dispatch({ type: 'FOLLOWUP_VALUE', field: 'kharchi', value: 0, explicitZero: true })} />
            </>
          ) : null}

          {state.phase === 'ERROR' ? (
            <>
              <Text style={s.followup}>{buildErrorSpoken(lang, state.error ?? 'NO_SPEECH')}</Text>
              <BigButton label={`🎙 ${t(lang, 'retry')}`} variant="amber" height={60} onPress={() => dispatch({ type: 'RETRY' })} />
            </>
          ) : null}
        </ReadbackSheet>
      ) : null}

      {/* Strictly 3-tab Worker Navigation */}
      <BottomTabBar
        tabs={[
          { key: 'home', label: 'Home', icon: '🎙', active: true, onPress: () => {} },
          { key: 'days', label: t(lang, 'my_days'), icon: '📅', active: false, onPress: () => router.push('/timeline') },
          { key: 'report', label: t(lang, 'report_tab'), icon: '📄', active: false, onPress: () => router.push('/officer-report') },
        ]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  scrollBody: { padding: SIZES.space, gap: 12, paddingBottom: 24, flexGrow: 1 },
  cardLabel: { fontSize: 13, fontWeight: '800', color: COLORS.slate, letterSpacing: 0.4, textTransform: 'uppercase' },
  balance: { fontSize: SIZES.fontHero, fontWeight: '900', color: COLORS.ink, marginTop: 2, fontVariant: ['tabular-nums'] },
  speakerPill: {
    alignSelf: 'flex-start',
    marginTop: 10,
    backgroundColor: COLORS.tealSoft,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  speaker: { fontSize: 14, fontWeight: '800', color: COLORS.teal },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kharchiPrompt: { fontSize: 15, fontWeight: '800', color: COLORS.ink, marginBottom: 10 },
  center: { alignItems: 'center', paddingVertical: 12, gap: 10, marginTop: 'auto' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sheetTitle: { fontSize: 15, fontWeight: '900', color: COLORS.civicIndigo },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionsRow: { flexDirection: 'row', gap: 12 },
  mismatch: { color: COLORS.crimson, fontWeight: '800', fontSize: 14 },
  followup: { fontSize: 17, fontWeight: '800', color: COLORS.ink },
  undoBanner: {
    backgroundColor: COLORS.crimsonSoft,
    borderRadius: SIZES.radius,
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  undoText: { color: COLORS.crimson, fontWeight: '700', flex: 1 },
  undoAction: { color: COLORS.crimson, fontWeight: '900', fontSize: 15 },
});

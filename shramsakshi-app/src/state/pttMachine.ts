/**
 * Push-to-talk state machine (MASTER_PLAN §8.2 screens 1-2).
 *
 * Pure reducer + explicit async "effects" the screen hook executes:
 *   PRESS -> RECORDING -> RELEASE -> PROCESSING -> CAPTURED
 *     -> (ok)   CONFIRM -> CONFIRM_SAVE -> [hook: classify+insert/patch] -> SAVE_DONE -> SAVED(undo window)
 *     -> (!ok)  ERROR (spoken retry prompt, nothing saved)
 *   SAVED --UNDO_EDIT (within 10-min window)--> EDITING -> CAPTURED -> CONFIRM_SAVE -> [hook: patch]
 *
 * The hook owns the DB/voice IO; the machine owns transition legality, so the
 * "save only after Green Check" rule is enforced in testable pure code.
 */

import type { CaptureOutcome } from '../voice/types';
import type { ParsedUtterance } from '../engine/utteranceParser';
import type { GeoPoint } from '../engine/geofenceVerifier';

export type PttPhase = 'IDLE' | 'RECORDING' | 'PROCESSING' | 'FOLLOWUP' | 'CONFIRM' | 'SAVING' | 'SAVED' | 'ERROR' | 'EDITING';

export const MAX_RECORDING_MS = 15_000;
export const PROCESSING_TIMEOUT_MS = 10_000;

/** Races an async PTT operation against a hard timeout so UI never hangs indefinitely. */
export async function withPttTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout?: () => void,
): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise.then((value) => ({ timedOut: false as const, value })),
      new Promise<{ timedOut: true }>((resolve) => {
        timer = setTimeout(() => {
          onTimeout?.();
          resolve({ timedOut: true });
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface PttState {
  phase: PttPhase;
  /** GPS snapshot taken at PRESS (dual-anchor point #1). */
  checkinPoint?: GeoPoint;
  outcome?: CaptureOutcome;
  parsed?: ParsedUtterance;
  intent?: 'CHECK_IN' | 'CHECK_OUT';
  /** When editing an existing (already-saved) entry instead of creating one. */
  editOfLogId?: string;
  /** For CHECK_OUT: the check-in row being patched. */
  targetCheckinLogId?: string;
  /** Active spoken follow-up ("kitne ka kharchi laga?") — MASTER_PLAN flaw #6. */
  followupField?: 'hours' | 'kharchi';
  error?: 'NO_SPEECH' | 'LOW_CONFIDENCE' | 'MIC_DENIED';
  savedLogId?: string;
  savedAtIso?: string;
  kind?: 'CHECK_IN' | 'CHECK_OUT';
}

export type PttAction =
  | { type: 'PRESS'; point?: GeoPoint }
  | { type: 'PRESS_POINT'; point: GeoPoint }
  | { type: 'RELEASE' }
  | { type: 'CAPTURED'; outcome: CaptureOutcome; parsed: ParsedUtterance }
  | { type: 'FOLLOWUP_VALUE'; field: 'hours' | 'kharchi'; value: number; explicitZero?: boolean }
  | { type: 'CONFIRM_SAVE' }
  | { type: 'SAVE_DONE'; logId: string; atIso: string }
  | { type: 'RETRY' }
  | { type: 'CANCEL' }
  | { type: 'UNDO_EDIT'; targetCheckinLogId?: string }
  | { type: 'RESET' };

export function initPtt(): PttState {
  return { phase: 'IDLE' };
}

export function pttReducer(state: PttState, action: PttAction): PttState {
  switch (action.type) {
    case 'PRESS':
      // FOLLOWUP presses capture the spoken ANSWER to the follow-up question.
      if (state.phase !== 'IDLE' && state.phase !== 'SAVED' && state.phase !== 'FOLLOWUP') return state;
      if (state.phase === 'FOLLOWUP') {
        return { ...state, phase: 'RECORDING', checkinPoint: action.point ?? state.checkinPoint };
      }
      return {
        ...initPtt(),
        phase: 'RECORDING',
        checkinPoint: action.point,
      };
    case 'PRESS_POINT':
      // GPS lands AFTER press-in (system dialogs can delay it) — attach to the live capture.
      if (state.phase !== 'RECORDING') return state;
      return { ...state, checkinPoint: action.point };

    case 'RELEASE':
      if (state.phase !== 'RECORDING') return state;
      return { ...state, phase: 'PROCESSING' };

    case 'CAPTURED': {
      if (state.phase !== 'PROCESSING' && state.phase !== 'EDITING') return state;
      const { outcome, parsed } = action;
      if (!outcome.ok || parsed.status === 'LOW_AUDIO_CONFIDENCE') {
        return {
          ...state,
          phase: 'ERROR',
          outcome,
          parsed,
          error: outcome.reason ?? 'LOW_CONFIDENCE',
        };
      }
      // Missing kharchi/hours NEVER saves a silent zero — ask one spoken follow-up.
      if (parsed.needsFollowup.length > 0) {
        return {
          ...state,
          phase: 'FOLLOWUP',
          outcome,
          parsed,
          followupField: parsed.needsFollowup[0].field === 'kharchi' ? 'kharchi' : 'hours',
        };
      }
      return { ...state, phase: 'CONFIRM', outcome, parsed };
    }

    case 'FOLLOWUP_VALUE': {
      if (state.phase !== 'FOLLOWUP' || !state.parsed) return state;
      const p = { ...state.parsed, needsFollowup: state.parsed.needsFollowup.filter((f) => f.field !== action.field) };
      if (action.field === 'kharchi') {
        p.kharchiAmount = action.value;
        p.kharchiExplicitZero = action.explicitZero ?? action.value === 0;
      } else {
        p.spokenHours = action.value;
      }
      // Another field still missing? Keep asking; else advance to confirm.
      const next = p.needsFollowup[0];
      if (next && (next.field === 'hours' || next.field === 'kharchi')) {
        return { ...state, phase: 'FOLLOWUP', parsed: p, followupField: next.field };
      }
      return { ...state, phase: 'CONFIRM', parsed: p, followupField: undefined };
    }

    case 'CONFIRM_SAVE': {
      if (state.phase !== 'CONFIRM') return state;
      // "Save only after Green Check" — only this action may move to SAVING.
      return { ...state, phase: 'SAVING' };
    }

    case 'SAVE_DONE':
      if (state.phase !== 'SAVING') return state;
      return {
        ...state,
        phase: 'SAVED',
        savedLogId: action.logId,
        savedAtIso: action.atIso,
        kind: state.parsed?.intent === 'CHECK_IN' ? 'CHECK_IN' : 'CHECK_OUT',
      };

    case 'UNDO_EDIT':
      if (state.phase !== 'SAVED') return state;
      return {
        ...initPtt(),
        phase: 'EDITING',
        editOfLogId: state.savedLogId,
        targetCheckinLogId: action.targetCheckinLogId,
        kind: state.kind,
      };

    case 'RETRY':
      if (state.phase !== 'ERROR') return state;
      return { ...initPtt(), phase: 'RECORDING', checkinPoint: state.checkinPoint };

    case 'CANCEL':
      if (state.phase === 'SAVED' || state.phase === 'IDLE') return state;
      return { ...initPtt() };

    case 'RESET':
      return { ...initPtt() };
  }
}

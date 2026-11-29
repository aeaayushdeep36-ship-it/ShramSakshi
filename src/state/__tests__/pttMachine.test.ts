import { initPtt, pttReducer, type PttState } from '../pttMachine';
import type { CaptureOutcome } from '../../voice/types';
import type { ParsedUtterance } from '../../engine/utteranceParser';

const okOutcome: CaptureOutcome = { ok: true, transcript: 'aath ghante', confidence: 0.9, source: 'LIVE' };
const parsedOk: ParsedUtterance = {
  intent: 'CHECK_OUT',
  status: 'OK',
  spokenHours: 8,
  needsFollowup: [],
  suspicious: [],
  raw: 'aath ghante',
};
const lowOutcome: CaptureOutcome = { ok: false, transcript: 'saat sau', confidence: 0.42, source: 'NONE', reason: 'LOW_CONFIDENCE' };
const lowParsed: ParsedUtterance = { intent: 'UNKNOWN', status: 'LOW_AUDIO_CONFIDENCE', needsFollowup: [], suspicious: [], raw: 'saat sau' };

function captured(state: PttState, outcome = okOutcome, parsed = parsedOk): PttState {
  return pttReducer(pttReducer(pttReducer(pttReducer(state, { type: 'PRESS', point: { lat: 1, lon: 2 } }), { type: 'RELEASE' }), { type: 'CAPTURED', outcome, parsed }), {
    type: 'CONFIRM_SAVE',
  });
}

describe('PTT state machine — save only after Green Check', () => {
  test('idle -> recording -> processing -> confirm -> saving -> saved', () => {
    let s = initPtt();
    s = pttReducer(s, { type: 'PRESS', point: { lat: 28.6, lon: 77.2 } });
    expect(s.phase).toBe('RECORDING');
    expect(s.checkinPoint).toEqual({ lat: 28.6, lon: 77.2 });
    s = pttReducer(s, { type: 'RELEASE' });
    expect(s.phase).toBe('PROCESSING');
    s = pttReducer(s, { type: 'CAPTURED', outcome: okOutcome, parsed: parsedOk });
    expect(s.phase).toBe('CONFIRM');
    s = pttReducer(s, { type: 'CONFIRM_SAVE' });
    expect(s.phase).toBe('SAVING');
    s = pttReducer(s, { type: 'SAVE_DONE', logId: 'l1', atIso: '2026-11-29T17:05:00.000Z' });
    expect(s.phase).toBe('SAVED');
    expect(s.savedLogId).toBe('l1');
  });

  test('low-confidence capture lands in ERROR and never reaches CONFIRM/SAVING', () => {
    let s = initPtt();
    s = pttReducer(pttReducer(s, { type: 'PRESS' }), { type: 'RELEASE' });
    s = pttReducer(s, { type: 'CAPTURED', outcome: lowOutcome, parsed: lowParsed });
    expect(s.phase).toBe('ERROR');
    expect(s.error).toBe('LOW_CONFIDENCE');
    // no action can jump from ERROR to SAVING
    expect(pttReducer(s, { type: 'CONFIRM_SAVE' }).phase).toBe('ERROR');
    // RETRY re-arms the mic with the SAME GPS snapshot (no re-acquisition needed)
    const retry = pttReducer(s, { type: 'RETRY' });
    expect(retry.phase).toBe('RECORDING');
    expect(retry.checkinPoint).toEqual(s.checkinPoint);
  });

  test('save is impossible without CONFIRM_SAVE (Green Check)', () => {
    let s = initPtt();
    s = pttReducer(pttReducer(s, { type: 'PRESS' }), { type: 'RELEASE' });
    s = pttReducer(s, { type: 'CAPTURED', outcome: okOutcome, parsed: parsedOk });
    expect(pttReducer(s, { type: 'SAVE_DONE', logId: 'x', atIso: 'now' }).phase).toBe('CONFIRM');
  });

  test('undo edit: SAVED -> EDITING keeps the target log id for patch mode', () => {
    let s = captured(initPtt());
    s = pttReducer(s, { type: 'SAVE_DONE', logId: 'l9', atIso: '2026-11-29T17:05:00.000Z' });
    s = pttReducer(s, { type: 'UNDO_EDIT' });
    expect(s.phase).toBe('EDITING');
    expect(s.editOfLogId).toBe('l9');
    // an edit capture then flows through CONFIRM again
    s = pttReducer(s, { type: 'CAPTURED', outcome: okOutcome, parsed: parsedOk });
    expect(s.phase).toBe('CONFIRM');
  });

  test('CANCEL from confirm returns to idle; PRESS from saved re-arms', () => {
    let s = captured(initPtt());
    s = pttReducer(s, { type: 'CANCEL' });
    expect(s.phase).toBe('IDLE');
    s = pttReducer(s, { type: 'PRESS', point: { lat: 0, lon: 0 } });
    expect(s.phase).toBe('RECORDING');
  });

  test('missing kharchi enters FOLLOWUP; spoken answer merges and advances to CONFIRM', () => {
    const parsedMissing: ParsedUtterance = { ...parsedOk, kharchiAmount: undefined, needsFollowup: [{ field: 'kharchi', question: 'q' }] };
    let s = initPtt();
    s = pttReducer(pttReducer(s, { type: 'PRESS', point: { lat: 1, lon: 2 } }), { type: 'RELEASE' });
    s = pttReducer(s, { type: 'CAPTURED', outcome: okOutcome, parsed: parsedMissing });
    expect(s.phase).toBe('FOLLOWUP');
    expect(s.followupField).toBe('kharchi');
    // still cannot save during a follow-up
    expect(pttReducer(s, { type: 'CONFIRM_SAVE' }).phase).toBe('FOLLOWUP');
    s = pttReducer(s, { type: 'FOLLOWUP_VALUE', field: 'kharchi', value: 300 });
    expect(s.phase).toBe('CONFIRM');
    expect(s.parsed!.kharchiAmount).toBe(300);
    expect(s.parsed!.needsFollowup).toHaveLength(0);
  });

  test('chained follow-ups: hours then kharchi both asked before CONFIRM', () => {
    const parsedBoth: ParsedUtterance = {
      ...parsedOk,
      spokenHours: undefined,
      kharchiAmount: undefined,
      needsFollowup: [
        { field: 'hours', question: 'q1' },
        { field: 'kharchi', question: 'q2' },
      ],
    };
    let s = initPtt();
    s = pttReducer(pttReducer(s, { type: 'PRESS' }), { type: 'RELEASE' });
    s = pttReducer(s, { type: 'CAPTURED', outcome: okOutcome, parsed: parsedBoth });
    expect(s.phase).toBe('FOLLOWUP');
    expect(s.followupField).toBe('hours');
    s = pttReducer(s, { type: 'FOLLOWUP_VALUE', field: 'hours', value: 8 });
    expect(s.phase).toBe('FOLLOWUP');
    expect(s.followupField).toBe('kharchi');
    s = pttReducer(s, { type: 'FOLLOWUP_VALUE', field: 'kharchi', value: 0, explicitZero: true });
    expect(s.phase).toBe('CONFIRM');
    expect(s.parsed!.spokenHours).toBe(8);
    expect(s.parsed!.kharchiAmount).toBe(0);
    expect(s.parsed!.kharchiExplicitZero).toBe(true);
  });

  test('actions are ignored in the wrong phase (no illegal transitions)', () => {
    const idle = initPtt();
    expect(pttReducer(idle, { type: 'RELEASE' }).phase).toBe('IDLE');
    expect(pttReducer(idle, { type: 'CONFIRM_SAVE' }).phase).toBe('IDLE');
    expect(pttReducer(idle, { type: 'UNDO_EDIT' }).phase).toBe('IDLE');
    const saved = pttReducer(captured(initPtt()), { type: 'SAVE_DONE', logId: 'l', atIso: 'n' });
    expect(pttReducer(saved, { type: 'PRESS', point: { lat: 0, lon: 0 } }).phase).toBe('RECORDING');
  });
});

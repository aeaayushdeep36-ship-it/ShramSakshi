import { isEditable, sealAt, UNDO_WINDOW_MINUTES } from '../undoGuard';

const CREATED = '2026-11-20T09:00:00.000Z';

describe('Suite 4 (Python parity): 10-minute undo & immutability lock', () => {
  test('edit allowed at t + 4 min', () => {
    expect(isEditable(CREATED, '2026-11-20T09:04:00.000Z')).toBe(true);
  });

  test('edit strictly blocked at t + 11 min', () => {
    expect(isEditable(CREATED, '2026-11-20T09:11:00.000Z')).toBe(false);
  });

  test('boundary: exactly t + 10 min is sealed', () => {
    expect(isEditable(CREATED, '2026-11-20T09:10:00.000Z')).toBe(false);
  });

  test('just inside the boundary is still editable', () => {
    expect(isEditable(CREATED, '2026-11-20T09:09:59.999Z')).toBe(true);
  });

  test('window is exactly 10 minutes', () => {
    expect(UNDO_WINDOW_MINUTES).toBe(10);
  });

  test('sealAt is created_at + 10 min', () => {
    expect(sealAt(CREATED)).toBe('2026-11-20T09:10:00.000Z');
  });

  test('invalid timestamps throw instead of silently sealing or opening', () => {
    expect(() => isEditable('not-a-date', CREATED)).toThrow(RangeError);
    expect(() => sealAt('not-a-date')).toThrow(RangeError);
  });
});

import {
  buildCheckoutReadback,
  buildBalanceSpoken,
  buildErrorSpoken,
  buildSavedSpoken,
} from '../readback';

describe('spoken readback composition', () => {
  test('full checkout readback (Hindi) is short (< 6s of speech)', () => {
    const text = buildCheckoutReadback('hi', {
      hours: 8,
      overtime: 2,
      kharchi: 300,
      tier: 'GEOFENCE_VERIFIED',
    });
    expect(text).toContain('8 घंटे');
    expect(text).toContain('+2 ओवरटाइम');
    expect(text).toContain('खर्ची 300');
    expect(text).toContain('जीपीएस');
    expect(text.length).toBeLessThan(140); // ~<6s at normal TTS rate
  });

  test('tier phrasing switches with verification outcome', () => {
    expect(buildCheckoutReadback('hi', { hours: 8, tier: 'MISMATCH_FLAGGED' })).toContain('फर्क');
    expect(buildCheckoutReadback('hi', { hours: 8, tier: 'PEER_CONFIRMED' })).toContain('साथी');
    expect(buildCheckoutReadback('hi', { hours: 8, tier: 'SELF_LOGGED' })).toContain('सेव');
  });

  test('zero overtime is not spoken', () => {
    const text = buildCheckoutReadback('hi', { hours: 8, overtime: 0, kharchi: 0, tier: 'GEOFENCE_VERIFIED' });
    expect(text).not.toContain('ओवरटाइम');
    expect(text).toContain('खर्ची 0');
  });

  test('balance readback announces rupees and BOCW state', () => {
    const text = buildBalanceSpoken('hi', 8450, 64, false);
    expect(text).toContain('8450');
    expect(text).toContain('64');
    const ready = buildBalanceSpoken('hi', 0, 90, true);
    expect(ready).toContain('लेबर कार्ड');
  });

  test('English pack mirrors structure', () => {
    const text = buildCheckoutReadback('en', { hours: 8, kharchi: 300, tier: 'GEOFENCE_VERIFIED' });
    expect(text).toContain('8 hours');
    expect(text).toContain('kharchi 300');
    expect(text).toContain('GPS');
  });

  test('error prompts differ from each other', () => {
    expect(buildErrorSpoken('hi', 'LOW_CONFIDENCE')).toContain('साफ़');
    expect(buildErrorSpoken('hi', 'NO_SPEECH')).toContain('सुनाई');
    expect(buildSavedSpoken('hi', 'CHECK_IN')).toContain('चेक-इन');
  });
});

import {
  classifyDayLog,
  haversineMeters,
  DEFAULT_SITE_RADIUS_M,
  HOUR_GRACE_MINUTES,
  HALF_DAY_PROMPT_MAX_MINUTES,
} from '../geofenceVerifier';

const SITE = { lat: 28.6139, lon: 77.209 }; // Delhi

function pointNorthOf(site: { lat: number; lon: number }, meters: number) {
  return { lat: site.lat + meters / 111_320, lon: site.lon };
}

function baseInput(overrides: Partial<Parameters<typeof classifyDayLog>[0]> = {}) {
  return {
    checkin: { at: '2026-11-10T09:00:00.000Z', point: pointNorthOf(SITE, 95) },
    checkout: { at: '2026-11-10T17:00:00.000Z', point: pointNorthOf(SITE, 95) },
    spokenHours: 8,
    site: SITE,
    ...overrides,
  };
}

describe('Suite 2 (Python parity): geofence & hour-inflation engine', () => {
  test('honest worker with 95m GPS drift -> GEOFENCE_VERIFIED', () => {
    const r = classifyDayLog(baseInput());
    expect(r.tier).toBe('GEOFENCE_VERIFIED');
    expect(r.mismatchFlag).toBe(false);
    expect(r.geofenceMins).toBe(480);
    expect(r.checkinInside).toBe(true);
    expect(r.checkoutInside).toBe(true);
  });

  test('worker claims 6h but GPS shows 5h02m -> MISMATCH_FLAGGED', () => {
    const r = classifyDayLog(
      baseInput({
        checkout: { at: '2026-11-10T14:02:00.000Z', point: pointNorthOf(SITE, 95) },
        spokenHours: 6,
      }),
    );
    expect(r.tier).toBe('MISMATCH_FLAGGED');
    expect(r.mismatchFlag).toBe(true);
    expect(r.geofenceMins).toBe(302);
  });

  test('2h10m inside site -> half-day/accident prompt', () => {
    const r = classifyDayLog(
      baseInput({
        checkout: { at: '2026-11-10T11:10:00.000Z', point: pointNorthOf(SITE, 95) },
        spokenHours: 2,
      }),
    );
    expect(r.halfDayPrompt).toBe(true);
    // 10 minutes of drift is inside the grace buffer -> still verified
    expect(r.tier).toBe('GEOFENCE_VERIFIED');
  });

  test('checkout 4km away -> SELF_LOGGED, no hour comparison', () => {
    const r = classifyDayLog(
      baseInput({ checkout: { at: '2026-11-10T17:00:00.000Z', point: pointNorthOf(SITE, 4000) } }),
    );
    expect(r.tier).toBe('SELF_LOGGED');
    expect(r.geofenceMins).toBeNull();
    expect(r.mismatchFlag).toBe(false);
  });

  test('co-worker witness tag -> PEER_CONFIRMED', () => {
    const r = classifyDayLog(baseInput({ peerWitness: true, spokenHours: 10 }));
    expect(r.tier).toBe('PEER_CONFIRMED');
    expect(r.mismatchFlag).toBe(false);
  });
});

describe('geofence edges', () => {
  test(`exactly ${HOUR_GRACE_MINUTES} min of drift is honest (boundary is not a mismatch)`, () => {
    // spoken 8h vs actual 7h40m = 20 min difference
    const r = classifyDayLog(
      baseInput({ checkout: { at: '2026-11-10T16:40:00.000Z', point: pointNorthOf(SITE, 95) } }),
    );
    expect(r.mismatchFlag).toBe(false);
    expect(r.tier).toBe('GEOFENCE_VERIFIED');
  });

  test('21 minutes of drift flags', () => {
    const r = classifyDayLog(
      baseInput({ checkout: { at: '2026-11-10T16:39:00.000Z', point: pointNorthOf(SITE, 95) } }),
    );
    expect(r.mismatchFlag).toBe(true);
    expect(r.tier).toBe('MISMATCH_FLAGGED');
  });

  test('exactly on the site radius is inside; just beyond is outside', () => {
    expect(classifyDayLog(baseInput({ checkin: { at: '2026-11-10T09:00:00.000Z', point: pointNorthOf(SITE, DEFAULT_SITE_RADIUS_M) } })).checkinInside).toBe(true);
    expect(
      classifyDayLog(baseInput({ checkin: { at: '2026-11-10T09:00:00.000Z', point: pointNorthOf(SITE, DEFAULT_SITE_RADIUS_M + 1) } }))
        .tier,
    ).toBe('SELF_LOGGED');
  });

  test('missing checkout entirely -> SELF_LOGGED', () => {
    const r = classifyDayLog(baseInput({ checkout: undefined }));
    expect(r.tier).toBe('SELF_LOGGED');
    expect(r.checkoutInside).toBeNull();
  });

  test('checkout without GPS fix -> SELF_LOGGED', () => {
    const r = classifyDayLog(baseInput({ checkout: { at: '2026-11-10T17:00:00.000Z', point: undefined } }));
    expect(r.tier).toBe('SELF_LOGGED');
  });

  test('clock regression between anchors -> SELF_LOGGED', () => {
    const r = classifyDayLog(
      baseInput({ checkout: { at: '2026-11-10T08:00:00.000Z', point: pointNorthOf(SITE, 95) } }),
    );
    expect(r.tier).toBe('SELF_LOGGED');
  });

  test('checkin outside site (worker logged from home) -> SELF_LOGGED', () => {
    const r = classifyDayLog(
      baseInput({ checkin: { at: '2026-11-10T09:00:00.000Z', point: pointNorthOf(SITE, 1200) } }),
    );
    expect(r.tier).toBe('SELF_LOGGED');
  });

  test('custom site radius is honored', () => {
    const r = classifyDayLog(baseInput({ siteRadiusM: 4200 }));
    expect(r.tier).toBe('GEOFENCE_VERIFIED'); // 4km checkout now inside a 4.2km radius
  });

  test('checkout at exactly 3h does NOT trigger the half-day prompt (boundary)', () => {
    const r = classifyDayLog(
      baseInput({
        checkout: { at: '2026-11-10T12:00:00.000Z', point: pointNorthOf(SITE, 95) },
        spokenHours: 3,
      }),
    );
    expect(r.geofenceMins).toBe(HALF_DAY_PROMPT_MAX_MINUTES);
    expect(r.halfDayPrompt).toBe(false);
  });
});

describe('haversine primitive', () => {
  test('same point -> 0 meters', () => {
    expect(haversineMeters(SITE, SITE)).toBe(0);
  });

  test('Delhi -> Mumbai is roughly 1,150 km', () => {
    const mumbai = { lat: 19.076, lon: 72.8777 };
    const d = haversineMeters(SITE, mumbai);
    expect(d).toBeGreaterThan(1_000_000);
    expect(d).toBeLessThan(1_300_000);
  });
});

import { computeLedger, computeDayPay, type DealLike, type LogLike } from '../ledgerMath';
import { localDateStr } from '../util';

const now = new Date(2026, 10, 28); // Nov 28, 2026 — shared reference for BOCW windows

const DEAL: DealLike = {
  id: 'd1',
  contractor_name: 'Rajeev',
  site_name: 'Laxmi Site',
  daily_rate: 500,
  overtime_rate: 62.5,
};

describe('Suite 5 (Python parity): wage & 90-day BOCW math', () => {
  /**
   * Canonical scenario: 90 workdays in the window — 60 full days with 5h OT each
   * (300 OT hours), 30 half days; kharchi Rs.150/day (Rs.13,500 total);
   * one Rs.20,000 UPI settlement.
   *   earned = 60*(500 + 5*62.5) + 30*250 = 48,750 + 7,500 = 56,250
   *   net_unpaid = 56,250 - 13,500 - 20,000 = 22,750 ; bocw_eligible = true
   */
  function buildCanonicalScenario(): LogLike[] {
    const logs: LogLike[] = [];
    const base = new Date(2026, 6, 1); // Jul 1, 2026
    for (let i = 0; i < 90; i++) {
      const isHalf = i >= 60;
      logs.push({
        deal_id: 'd1',
        work_date: localDateStr(new Date(base.getTime() + i * 86_400_000)),
        half_day: isHalf ? 1 : 0,
        overtime_hours: isHalf ? 0 : 5,
        kharchi_amount: 150,
        kharchi_source: 'WORKER',
        verification_tier: 'GEOFENCE_VERIFIED',
      });
    }
    return logs;
  }

  test('90 mixed days + Rs.13,500 kharchi + Rs.20,000 settlement -> net_unpaid Rs.22,750, BOCW eligible', () => {
    const summary = computeLedger(
      [DEAL],
      buildCanonicalScenario(),
      [{ deal_id: 'd1', amount: 20000 }],
      { now: new Date(2026, 10, 28) }, // Nov 28, 2026
    );
    expect(summary.earned).toBe(56250);
    expect(summary.confirmedKharchi).toBe(13500);
    expect(summary.settled).toBe(20000);
    expect(summary.netUnpaid).toBe(22750);
    expect(summary.bocwDays).toBe(90);
    expect(summary.bocwEligible).toBe(true);
  });
});

describe('computeDayPay', () => {
  test('full day + overtime', () => {
    expect(computeDayPay({ deal_id: 'd1', work_date: 'x', half_day: 0, overtime_hours: 5, kharchi_amount: 0, verification_tier: '' }, DEAL)).toBe(812.5);
  });
  test('half day earns half the daily rate', () => {
    expect(computeDayPay({ deal_id: 'd1', work_date: 'x', half_day: 1, overtime_hours: 0, kharchi_amount: 0, verification_tier: '' }, DEAL)).toBe(250);
  });
  test('half day + overtime', () => {
    expect(computeDayPay({ deal_id: 'd1', work_date: 'x', half_day: 1, overtime_hours: 2, kharchi_amount: 0, verification_tier: '' }, DEAL)).toBe(375);
  });
});

describe('kharchi dual-entry confirmation (DASHBOARD_SPEC flaw #4)', () => {
  test('unconfirmed contractor kharchi is shown separately and NOT deducted', () => {
    const logs: LogLike[] = [
      { deal_id: 'd1', work_date: '2026-11-01', half_day: 0, overtime_hours: 0, kharchi_amount: 300, kharchi_source: 'WORKER', verification_tier: 'GEOFENCE_VERIFIED' },
      { deal_id: 'd1', work_date: '2026-11-02', half_day: 0, overtime_hours: 0, kharchi_amount: 500, kharchi_source: 'CONTRACTOR', kharchi_confirmed: 0, verification_tier: 'GEOFENCE_VERIFIED' },
    ];
    const s = computeLedger([DEAL], logs, [], { now: new Date(2026, 10, 28) });
    expect(s.earned).toBe(1000);
    expect(s.confirmedKharchi).toBe(300);
    expect(s.unconfirmedKharchi).toBe(500);
    expect(s.netUnpaid).toBe(700); // 1000 - 300 (contractor's 500 waits for confirmation)
  });

  test('confirmed contractor kharchi joins the deduction', () => {
    const logs: LogLike[] = [
      { deal_id: 'd1', work_date: '2026-11-02', half_day: 0, overtime_hours: 0, kharchi_amount: 500, kharchi_source: 'CONTRACTOR', kharchi_confirmed: 1, verification_tier: 'GEOFENCE_VERIFIED' },
    ];
    const s = computeLedger([DEAL], logs, [], { now: new Date(2026, 10, 28) });
    expect(s.confirmedKharchi).toBe(500);
    expect(s.netUnpaid).toBe(0);
  });
});

describe('per-thekedar grouping (DASHBOARD_SPEC flaw #3)', () => {
  test('dues are grouped per deal, BOCW sums across all deals', () => {
    const d2: DealLike = { id: 'd2', contractor_name: 'Sunil', site_name: 'Tower B', daily_rate: 400, overtime_rate: 50 };
    const logs: LogLike[] = [
      { deal_id: 'd1', work_date: '2026-11-01', half_day: 0, overtime_hours: 0, kharchi_amount: 200, verification_tier: 'GEOFENCE_VERIFIED' },
      { deal_id: 'd1', work_date: '2026-11-02', half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'GEOFENCE_VERIFIED' },
      { deal_id: 'd2', work_date: '2026-11-03', half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'PEER_CONFIRMED' },
      { deal_id: 'd2', work_date: '2026-11-04', half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'GEOFENCE_VERIFIED' },
    ];
    const s = computeLedger(
      [DEAL, d2],
      logs,
      [{ deal_id: 'd2', amount: 300 }],
      { now: new Date(2026, 10, 28) },
    );
    expect(s.earned).toBe(1800);
    const d1Row = s.perDeal.find((r) => r.dealId === 'd1')!;
    const d2Row = s.perDeal.find((r) => r.dealId === 'd2')!;
    expect(d1Row.netUnpaid).toBe(800); // 1000 - 200
    expect(d2Row.netUnpaid).toBe(500); // 800 - 300
    expect(s.bocwDays).toBe(4); // across BOTH contractors
    expect(s.bocwEligible).toBe(false);
  });
});

describe('rolling 365-day BOCW window', () => {
  test('a day 400 days ago does not count; a recent day does', () => {
    const logs: LogLike[] = [
      { deal_id: 'd1', work_date: '2025-10-24', half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'GEOFENCE_VERIFIED' }, // ~400 days before
      { deal_id: 'd1', work_date: '2026-11-20', half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'GEOFENCE_VERIFIED' },
    ];
    const s = computeLedger([DEAL], logs, [], { now });
    expect(s.bocwDays).toBe(1);
    expect(s.bocwEligible).toBe(false);
  });

  test('SELF_LOGGED days are excluded by default; all other tiers count', () => {
    const logs: LogLike[] = [
      { deal_id: 'd1', work_date: '2026-11-01', half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'SELF_LOGGED' },
      { deal_id: 'd1', work_date: '2026-11-02', half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'MISMATCH_FLAGGED' },
      { deal_id: 'd1', work_date: '2026-11-03', half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'PEER_CONFIRMED' },
    ];
    expect(computeLedger([DEAL], logs, [], { now }).bocwDays).toBe(2);
    expect(computeLedger([DEAL], logs, [], { now, includeSelfLogged: true }).bocwDays).toBe(3);
  });

  test('custom threshold is honored', () => {
    // 60 consecutive workdays ending the day before `now`
    const logs: LogLike[] = Array.from({ length: 60 }, (_, i) => ({
      deal_id: 'd1',
      work_date: localDateStr(new Date(now.getTime() - (60 - i) * 86_400_000)),
      half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'GEOFENCE_VERIFIED',
    }));
    const s = computeLedger([DEAL], logs, [], { now, bocwThresholdDays: 50 });
    expect(s.bocwDays).toBe(60);
    expect(s.bocwEligible).toBe(true);
  });
});

describe('money precision', () => {
  test('accumulation stays exact at 2 decimals', () => {
    const oddDeal: DealLike = { ...DEAL, daily_rate: 333.33 };
    const logs: LogLike[] = [1, 2, 3].map((i) => ({
      deal_id: 'd1', work_date: `2026-11-0${i}`, half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'GEOFENCE_VERIFIED',
    }));
    const s = computeLedger([oddDeal], logs, [], { now });
    expect(s.earned).toBe(999.99);
    expect(s.netUnpaid).toBe(999.99);
  });
});

describe('input validation', () => {
  test('log referencing an unknown deal throws', () => {
    const logs: LogLike[] = [
      { deal_id: 'ghost', work_date: '2026-11-01', half_day: 0, overtime_hours: 0, kharchi_amount: 0, verification_tier: 'GEOFENCE_VERIFIED' },
    ];
    expect(() => computeLedger([DEAL], logs, [], { now })).toThrow(ReferenceError);
  });
  test('settlement referencing an unknown deal throws', () => {
    expect(() => computeLedger([DEAL], [], [{ deal_id: 'ghost', amount: 100 }], { now })).toThrow(ReferenceError);
  });
});

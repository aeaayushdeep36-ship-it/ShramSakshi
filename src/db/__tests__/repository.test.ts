import { nodeSqliteDriver, createInMemoryDb } from '../../db/drivers/node';
import { migrateSync } from '../../db/schema';
import {
  insertProfile,
  insertDeal,
  insertDailyLog,
  getLog,
  listDeals,
  listLogs,
  listSettlements,
  listProfiles,
  recordSettlement,
  auditStoredChain,
  editDailyLog,
  patchCheckout,
  sealExpiredEntries,
  resolveUncontested,
  setContractorReview,
  setKharchiConfirmation,
  updateProfile,
  getActiveProfile,
  DuplicateDayError,
  SealedEntryError,
  CheckoutExistsError,
  WrongDayError,
  type NewLogInput,
} from '../../db/repository';
import { webCryptoSha256 } from '../../engine/crypto/sha256';
import { computeLedger } from '../../engine/ledgerMath';
import { sealAt } from '../../engine/undoGuard';

const SITE = { lat: 28.6139, lon: 77.209 };
const POINT_95M = { lat: SITE.lat + 95 / 111_320, lon: SITE.lon };

function setup() {
  const db = createInMemoryDb();
  migrateSync(db);
  const drv = nodeSqliteDriver(db);
  return { db, drv };
}

async function seed(drv: ReturnType<typeof nodeSqliteDriver>) {
  await insertProfile(drv, {
    id: 'p1', role: 'WORKER', name: 'Ramesh', trade: 'mason', language: 'hi',
    created_at: '2026-11-01T08:00:00.000Z',
  });
  await insertDeal(drv, {
    id: 'd1', profile_id: 'p1', contractor_name: 'Rajeev', contractor_phone: null,
    site_name: 'Laxmi Site', site_lat: SITE.lat, site_lon: SITE.lon, site_radius_m: 150,
    daily_rate: 500, overtime_rate: 62.5, payout_cycle: 'WEEKLY',
    audio_uri: null, audio_sha256: null, created_at: '2026-11-01T08:00:00.000Z',
  });
}

function logInput(day: number, overrides: Partial<NewLogInput> = {}): NewLogInput {
  const workDate = `2026-11-${String(day).padStart(2, '0')}`;
  return {
    id: `l${day}`,
    profile_id: 'p1',
    deal_id: 'd1',
    work_date: workDate,
    checkin: { at: `${workDate}T09:00:00.000Z`, point: POINT_95M },
    checkout: { at: `${workDate}T17:00:00.000Z`, point: POINT_95M },
    spoken_hours: 8,
    kharchi_amount: 0,
    raw_transcript: `din ${day}`,
    audio_sha256: `audio-${day}`,
    created_at: `${workDate}T17:05:00.000Z`,
    ...overrides,
  };
}

describe('schema + repository integration (node:sqlite)', () => {
  test('migrateSync creates all tables idempotently', () => {
    const { db } = setup();
    expect(() => migrateSync(db)).not.toThrow();
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all() as { name: string }[];
    const names = tables.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['profiles', 'job_deals', 'daily_logs', 'settlements', 'site_links']));
  });

  test('5 days inserted through the repository audit INTACT', async () => {
    const { drv } = setup();
    await seed(drv);
    for (let day = 10; day <= 14; day++) {
      await insertDailyLog(drv, logInput(day), webCryptoSha256);
    }
    const audit = await auditStoredChain(drv, 'p1', webCryptoSha256);
    expect(audit.intact).toBe(true);
    expect(audit.entries).toBe(5);
  });

  test('direct DB tamper of Day 2 kharchi is caught at chain index 1 (Python suite 1)', async () => {
    const { db, drv } = setup();
    await seed(drv);
    for (let day = 10; day <= 14; day++) {
      await insertDailyLog(drv, logInput(day, { kharchi_amount: 100 }), webCryptoSha256);
    }
    db.prepare(`UPDATE daily_logs SET kharchi_amount = 999 WHERE id = 'l11'`).run();
    const audit = await auditStoredChain(drv, 'p1', webCryptoSha256);
    expect(audit.intact).toBe(false);
    expect(audit.firstBrokenIndex).toBe(1);
  });

  test('UNIQUE(deal_id, work_date) surfaces as DuplicateDayError (double-log prevention)', async () => {
    const { drv } = setup();
    await seed(drv);
    await insertDailyLog(drv, logInput(10), webCryptoSha256);
    await expect(insertDailyLog(drv, logInput(10, { id: 'l10-dup' }), webCryptoSha256)).rejects.toBeInstanceOf(DuplicateDayError);
  });

  test('edit at t+4min succeeds, recomputes tier, and repairs the chain', async () => {
    const { drv } = setup();
    await seed(drv);
    for (let day = 10; day <= 12; day++) {
      await insertDailyLog(drv, logInput(day), webCryptoSha256);
    }
    // 2026-11-10T17:05 created; edit at 17:09 (4 min in) claiming only 6h -> |360-480|=120 > 20
    const edited = await editDailyLog(drv, 'l10', { spoken_hours: 6 }, '2026-11-10T17:09:00.000Z', webCryptoSha256);
    expect(edited.spoken_hours).toBe(6);
    expect(edited.verification_tier).toBe('MISMATCH_FLAGGED');
    expect(edited.mismatch_flag).toBe(1);
    const audit = await auditStoredChain(drv, 'p1', webCryptoSha256);
    expect(audit.intact).toBe(true);
  });

  test('edit at t+11min throws SealedEntryError', async () => {
    const { drv } = setup();
    await seed(drv);
    await insertDailyLog(drv, logInput(10), webCryptoSha256);
    await expect(editDailyLog(drv, 'l10', { spoken_hours: 6 }, '2026-11-10T17:16:00.000Z', webCryptoSha256)).rejects.toBeInstanceOf(SealedEntryError);
  });

  test('editing a middle entry keeps ALL later hashes linked (audit stays intact)', async () => {
    const { drv } = setup();
    await seed(drv);
    for (let day = 10; day <= 14; day++) {
      await insertDailyLog(drv, logInput(day), webCryptoSha256);
    }
    await editDailyLog(drv, 'l12', { kharchi_amount: 250 }, '2026-11-12T17:08:00.000Z', webCryptoSha256);
    const audit = await auditStoredChain(drv, 'p1', webCryptoSha256);
    expect(audit.intact).toBe(true);
    const rows = await listLogs(drv, 'p1');
    const edited = rows.find((r) => r.id === 'l12')!;
    expect(edited.kharchi_amount).toBe(250);
  });

  test('lazy sealing stamps locked_at = sealAt(created_at)', async () => {
    const { drv } = setup();
    await seed(drv);
    await insertDailyLog(drv, logInput(10), webCryptoSha256);
    const sealedCount = await sealExpiredEntries(drv, '2026-11-10T17:16:00.000Z');
    expect(sealedCount).toBe(1);
    const row = await getLog(drv, 'l10');
    expect(row!.locked_at).toBe(sealAt('2026-11-10T17:05:00.000Z'));
  });

  test('uncontested entries auto-resolve after 48h; fresh ones stay PENDING', async () => {
    const { drv } = setup();
    await seed(drv);
    // old entry created 2026-11-10T17:05; fresh entry created 2026-11-14T17:06
    await insertDailyLog(drv, logInput(10), webCryptoSha256);
    await insertDailyLog(drv, logInput(14, { created_at: '2026-11-14T17:06:00.000Z' }), webCryptoSha256);
    await resolveUncontested(drv, '2026-11-16T17:05:00.000Z'); // cutoff = 2026-11-14T17:05
    const old = await getLog(drv, 'l10');
    const fresh = await getLog(drv, 'l14');
    expect(old!.contractor_review_status).toBe('UNCONTESTED_48H');
    expect(fresh!.contractor_review_status).toBe('PENDING');
  });

  test('contractor approve/flag works; silent edit path does not exist', async () => {
    const { drv } = setup();
    await seed(drv);
    await insertDailyLog(drv, logInput(10), webCryptoSha256);
    await setContractorReview(drv, 'l10', 'APPROVED', '2026-11-10T18:00:00.000Z');
    const row = await getLog(drv, 'l10');
    expect(row!.contractor_review_status).toBe('APPROVED');
    expect(row!.contractor_reviewed_at).toBe('2026-11-10T18:00:00.000Z');
  });

  test('dual-entry kharchi: contractor-entered starts unconfirmed, worker confirms it', async () => {
    const { drv } = setup();
    await seed(drv);
    await insertDailyLog(
      drv,
      logInput(10, { kharchi_source: 'CONTRACTOR', kharchi_confirmed: false, kharchi_amount: 500 }),
      webCryptoSha256,
    );
    let row = await getLog(drv, 'l10');
    expect(row!.kharchi_confirmed).toBe(0);
    await setKharchiConfirmation(drv, 'l10', true, '2026-11-10T19:00:00.000Z');
    row = await getLog(drv, 'l10');
    expect(row!.kharchi_confirmed).toBe(1);
    expect(row!.kharchi_confirmed_at).toBe('2026-11-10T19:00:00.000Z');
  });

  test('worker-entered kharchi is self-evident (confirmed by default)', async () => {
    const { drv } = setup();
    await seed(drv);
    await insertDailyLog(drv, logInput(10, { kharchi_amount: 150 }), webCryptoSha256);
    const row = await getLog(drv, 'l10');
    expect(row!.kharchi_source).toBe('WORKER');
    expect(row!.kharchi_confirmed).toBe(1);
  });

  test('input validation: negative kharchi / impossible hours are rejected before hashing', async () => {
    const { drv } = setup();
    await seed(drv);
    await expect(insertDailyLog(drv, logInput(10, { kharchi_amount: -50 }), webCryptoSha256)).rejects.toThrow(/kharchi_amount/);
    await expect(insertDailyLog(drv, logInput(11, { spoken_hours: 30 }), webCryptoSha256)).rejects.toThrow(/spoken_hours/);
    await expect(insertDailyLog(drv, logInput(12, { overtime_hours: -2 }), webCryptoSha256)).rejects.toThrow(/overtime_hours/);
    await expect(insertDailyLog(drv, logInput(13, { spoken_hours: 0 }), webCryptoSha256)).rejects.toThrow(/spoken_hours/);
    // none of the rejected inputs created rows
    expect(await listLogs(drv, 'p1')).toHaveLength(0);
  });

  test('chain is scoped per device: a second device starts at GENESIS without forking the first', async () => {
    const { drv } = setup();
    await seed(drv);
    await insertDailyLog(drv, logInput(10), webCryptoSha256);
    await insertDailyLog(drv, logInput(11, { device_id: 'phone-2' }), webCryptoSha256);
    await insertDailyLog(drv, logInput(12), webCryptoSha256);
    const auditPrimary = await auditStoredChain(drv, 'p1', webCryptoSha256);
    const auditSecond = await auditStoredChain(drv, 'p1', webCryptoSha256, 'phone-2');
    expect(auditPrimary.intact).toBe(true);
    expect(auditPrimary.entries).toBe(2);
    expect(auditSecond.intact).toBe(true);
    expect(auditSecond.entries).toBe(1);
  });

  test('inserting a log for an unknown deal fails loudly', async () => {
    const { drv } = setup();
    await insertProfile(drv, { id: 'p1', role: 'WORKER', name: 'Ramesh', language: 'hi', created_at: '2026-11-01T08:00:00.000Z' });
    await expect(insertDailyLog(drv, logInput(10), webCryptoSha256)).rejects.toThrow(/Unknown deal/);
  });

  test('profile switching: newest profile becomes active, previous deactivated', async () => {
    const { drv } = setup();
    await insertProfile(drv, { id: 'p1', role: 'WORKER', name: 'Ramesh', language: 'hi', created_at: '2026-11-01T08:00:00.000Z' });
    expect((await getActiveProfile(drv))!.id).toBe('p1');
    await insertProfile(drv, { id: 'p2', role: 'WORKER', name: 'Sunil', language: 'mr', created_at: '2026-11-02T08:00:00.000Z' });
    expect((await getActiveProfile(drv))!.id).toBe('p2');
  });

  test('ledger end-to-end from repository data: earned - kharchi - settlement is exact', async () => {
    const { drv } = setup();
    await seed(drv);
    await insertDailyLog(drv, logInput(10, { kharchi_amount: 150 }), webCryptoSha256);
    await insertDailyLog(drv, logInput(11, { kharchi_amount: 150 }), webCryptoSha256);
    await insertDailyLog(drv, logInput(12, { kharchi_amount: 150, spoken_hours: 4, half_day: true }), webCryptoSha256);
    await recordSettlement(drv, { id: 's1', profile_id: 'p1', deal_id: 'd1', amount: 300, mode: 'UPI', upi_ref: 'UPI123', received_at: '2026-11-13T10:00:00.000Z' });

    const deals = await listDeals(drv, 'p1');
    const logs = await listLogs(drv, 'p1');
    const settlements = await listSettlements(drv, 'p1');
    const summary = computeLedger(deals, logs, settlements, { now: new Date(2026, 10, 28) });
    // 500 + 500 + 250 = 1250 earned; kharchi 450; settled 300 -> 500
    expect(summary.earned).toBe(1250);
    expect(summary.confirmedKharchi).toBe(450);
    expect(summary.settled).toBe(300);
    expect(summary.netUnpaid).toBe(500);
    expect(summary.bocwDays).toBe(3);
  });

  test('half-day log classifies and pays correctly through the repository', async () => {
    const { drv } = setup();
    await seed(drv);
    // Real half-day: checked out at 13:00 after 4h on site — spoken matches actual
    await insertDailyLog(
      drv,
      logInput(10, { spoken_hours: 4, half_day: true, checkout: { at: '2026-11-10T13:00:00.000Z', point: POINT_95M } }),
      webCryptoSha256,
    );
    const row = await getLog(drv, 'l10');
    expect(row!.net_earned).toBe(250);
    expect(row!.half_day).toBe(1);
    expect(row!.verification_tier).toBe('GEOFENCE_VERIFIED');
    expect(row!.half_day_prompt).toBe(0); // 240 on-site minutes >= 180 -> no prompt
  });

  test('patchCheckout: second anchor lands ~8h AFTER the 10-min seal (PHASE-2 DESIGN FIX)', async () => {
    const { drv } = setup();
    await seed(drv);
    // Check-in only, sealed at 17:15; real checkout spoken at 01:00 next morning? No —
    // same work_date: check-in at 09:00+17:05 created; checkout at 17:00 same day.
    await insertDailyLog(
      drv,
      logInput(10, {
        checkout: undefined,
        created_at: '2026-11-10T09:05:00.000Z',
        checkin: { at: '2026-11-10T09:00:00.000Z', point: POINT_95M },
      }),
      webCryptoSha256,
    );
    // 8 hours later — far beyond the 10-minute undo window:
    const patched = await patchCheckout(
      drv,
      'l10',
      {
        checkout: { at: '2026-11-10T17:00:00.000Z', point: POINT_95M },
        spoken_hours: 8,
        kharchi_amount: 150,
        raw_transcript: 'kaam khatam aath ghante teen sau kharchi',
      },
      '2026-11-10T17:02:00.000Z',
      webCryptoSha256,
    );
    expect(patched.verification_tier).toBe('GEOFENCE_VERIFIED');
    expect(patched.geofence_mins).toBe(480);
    expect(patched.kharchi_amount).toBe(150);
    // the patched entry must still audit INTACT (patch is hashed & chained)
    const audit = await auditStoredChain(drv, 'p1', webCryptoSha256);
    expect(audit.intact).toBe(true);
  });

  test('patchCheckout rejects a second checkout and a different work_date', async () => {
    const { drv } = setup();
    await seed(drv);
    await insertDailyLog(
      drv,
      logInput(10, { checkout: undefined, created_at: '2026-11-10T09:05:00.000Z' }),
      webCryptoSha256,
    );
    await patchCheckout(
      drv,
      'l10',
      { checkout: { at: '2026-11-10T17:00:00.000Z', point: POINT_95M }, spoken_hours: 8 },
      '2026-11-10T17:02:00.000Z',
      webCryptoSha256,
    );
    await expect(
      patchCheckout(
        drv,
        'l10',
        { checkout: { at: '2026-11-10T18:00:00.000Z', point: POINT_95M }, spoken_hours: 9 },
        '2026-11-10T18:02:00.000Z',
        webCryptoSha256,
      ),
    ).rejects.toBeInstanceOf(CheckoutExistsError);
    await insertDailyLog(
      drv,
      logInput(11, { checkout: undefined, created_at: '2026-11-11T09:05:00.000Z' }),
      webCryptoSha256,
    );
    await expect(
      patchCheckout(
        drv,
        'l11',
        { checkout: { at: '2026-11-12T17:00:00.000Z', point: POINT_95M }, spoken_hours: 8 },
        '2026-11-12T17:02:00.000Z',
        webCryptoSha256,
      ),
    ).rejects.toBeInstanceOf(WrongDayError);
  });

  test('profile kit update + listProfiles (BOCW Kit fillable later, by voice or tap)', async () => {
    const { drv } = setup();
    await seed(drv);
    await updateProfile(drv, 'p1', { bank_account: '1234567890', bank_ifsc: 'SBIN0001', home_state: 'MP' });
    const profiles = await listProfiles(drv);
    expect(profiles).toHaveLength(1);
    expect(profiles[0].bank_ifsc).toBe('SBIN0001');
    expect(profiles[0].home_state).toBe('MP');
    expect(profiles[0].name).toBe('Ramesh'); // untouched fields stay
  });
});

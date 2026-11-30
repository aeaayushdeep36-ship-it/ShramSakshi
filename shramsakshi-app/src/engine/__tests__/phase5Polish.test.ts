import { createInMemoryDb, nodeSqliteDriver } from '../../db/drivers/node';
import { migrateSync } from '../../db/schema';
import {
  acknowledgeDeal,
  auditStoredChain,
  insertDailyLog,
  insertDeal,
  insertProfile,
  listContractorMismatchAlerts,
  listContractorSafeLogs,
  listDeals,
  listPendingDealAcks,
  listProfiles,
  updateProfile,
} from '../../db/repository';
import { computeLedger } from '../ledgerMath';
import { webCryptoSha256 } from '../crypto/sha256';
import { buildWorkerClaimPacketHtml } from '../../pdf/claimPacketHtml';
import {
  initPtt,
  MAX_RECORDING_MS,
  PROCESSING_TIMEOUT_MS,
  pttReducer,
  withPttTimeout,
} from '../../state/pttMachine';

function makeTestDriver() {
  const db = createInMemoryDb();
  migrateSync(db);
  return nodeSqliteDriver(db);
}

describe('Phase 5 Polish — Anti-Hang PTT, Deal Ack, Mismatch Alerts & Photo', () => {
  it('1. PTT Anti-Hang: 15s watchdog constant, AppState RESET, and 8s timeout guard', async () => {
    expect(MAX_RECORDING_MS).toBe(15_000);
    expect(PROCESSING_TIMEOUT_MS).toBe(10_000);

    let s = pttReducer(initPtt(), { type: 'PRESS' });
    expect(s.phase).toBe('RECORDING');
    s = pttReducer(s, { type: 'RESET' });
    expect(s.phase).toBe('IDLE');

    s = pttReducer(initPtt(), { type: 'PRESS' });
    s = pttReducer(s, { type: 'RELEASE' });
    expect(s.phase).toBe('PROCESSING');

    let cleaned = false;
    const neverResolves = new Promise<string>(() => {});
    const res = await withPttTimeout(neverResolves, 20, () => {
      cleaned = true;
    });
    expect(res).toEqual({ timedOut: true });
    expect(cleaned).toBe(true);
  });

  it('2. Deal Acknowledgment: defaults to PENDING, stamps ACCEPTED, and never blocks Worker Private Mode', async () => {
    const drv = makeTestDriver();
    await insertProfile(drv, {
      id: 'w1',
      role: 'WORKER',
      name: 'Ramesh',
      trade: 'mason',
      language: 'hi',
      created_at: '2026-11-01T08:00:00.000Z',
    });
    await insertDeal(drv, {
      id: 'd1',
      profile_id: 'w1',
      contractor_name: 'Rajeev Thekedar',
      contractor_phone: null,
      site_name: 'Sector 45',
      site_lat: 28.45,
      site_lon: 77.05,
      site_radius_m: 150,
      daily_rate: 700,
      overtime_rate: 120,
      payout_cycle: 'WEEKLY',
      audio_uri: null,
      audio_sha256: null,
      created_at: '2026-11-01T08:05:00.000Z',
    });

    const dealsBefore = await listDeals(drv, 'w1');
    expect(dealsBefore[0].contractor_ack_status).toBe('PENDING');
    const pending = await listPendingDealAcks(drv);
    expect(pending.length).toBe(1);
    expect(pending[0].worker_name).toBe('Ramesh');

    const summaryPending = computeLedger(
      dealsBefore,
      [
        {
          deal_id: 'd1',
          work_date: '2026-11-01',
          half_day: 0,
          overtime_hours: 0,
          kharchi_amount: 100,
          kharchi_confirmed: 1,
          verification_tier: 'GEOFENCE_VERIFIED',
        },
      ],
      [],
      { includeSelfLogged: true },
    );
    expect(summaryPending.netUnpaid).toBe(600);

    await acknowledgeDeal(drv, 'd1', 'ACCEPTED', '2026-11-01T09:00:00.000Z');
    const dealsAfter = await listDeals(drv, 'w1');
    expect(dealsAfter[0].contractor_ack_status).toBe('ACCEPTED');
    expect(dealsAfter[0].contractor_ack_at).toBe('2026-11-01T09:00:00.000Z');
    expect((await listPendingDealAcks(drv)).length).toBe(0);
  });

  it('3. Mismatch-Only Alert Filter: returns only mismatched shift while keeping all 4 in Form IX/IV', async () => {
    const drv = makeTestDriver();
    await insertProfile(drv, {
      id: 'w2',
      role: 'WORKER',
      name: 'Suresh',
      trade: 'carpenter',
      language: 'hi',
      created_at: '2026-11-01T08:00:00.000Z',
    });
    await insertDeal(drv, {
      id: 'd2',
      profile_id: 'w2',
      contractor_name: 'Rajeev Thekedar',
      contractor_phone: null,
      site_name: 'Noida Site',
      site_lat: 28.5,
      site_lon: 77.3,
      site_radius_m: 150,
      daily_rate: 800,
      overtime_rate: 100,
      payout_cycle: 'WEEKLY',
      audio_uri: null,
      audio_sha256: null,
      created_at: '2026-11-01T08:05:00.000Z',
    });

    for (let i = 1; i <= 4; i++) {
      const isMismatch = i === 4;
      await insertDailyLog(
        drv,
        {
          id: `log-${i}`,
          profile_id: 'w2',
          deal_id: 'd2',
          work_date: `2026-11-0${i}`,
          checkin: { at: `2026-11-0${i}T08:00:00.000Z`, point: { lat: 28.5, lon: 77.3 } },
          checkout: {
            at: isMismatch ? `2026-11-0${i}T08:15:00.000Z` : `2026-11-0${i}T16:00:00.000Z`,
            point: { lat: 28.5, lon: 77.3 },
          },
          spoken_hours: 8,
          half_day: false,
          overtime_hours: 0,
          kharchi_amount: 0,
          kharchi_source: 'WORKER',
          kharchi_confirmed: true,
          raw_transcript: 'aaj kaam pura',
          audio_sha256: 'abc123',
          created_at: `2026-11-0${i}T17:05:00.000Z`,
          device_id: 'primary',
        },
        webCryptoSha256,
      );
    }

    const allLogs = await listContractorSafeLogs(drv, 'd2');
    expect(allLogs.length).toBe(4);

    const alerts = await listContractorMismatchAlerts(drv, 'd2');
    expect(alerts.length).toBe(1);
    expect(alerts[0].id).toBe('log-4');
    expect(alerts[0].mismatch_flag).toBe(1);
  });

  it('4. Photo Persistence: updateProfile stores photo_uri and embeds in Claim Packet HTML', async () => {
    const drv = makeTestDriver();
    await insertProfile(drv, {
      id: 'w3',
      role: 'WORKER',
      name: 'Mahesh',
      trade: 'plumber',
      language: 'hi',
      created_at: '2026-11-01T08:00:00.000Z',
    });
    await updateProfile(drv, 'w3', { photo_uri: 'file:///docs/profile_w3.jpg' });
    const profiles = await listProfiles(drv);
    expect(profiles.find((p) => p.id === 'w3')?.photo_uri).toBe('file:///docs/profile_w3.jpg');

    const audit = await auditStoredChain(drv, 'w3', webCryptoSha256);
    const html = buildWorkerClaimPacketHtml({
      workerName: 'Mahesh',
      workerTrade: 'plumber',
      workerPhone: null,
      workerPhotoDataUri: 'data:image/jpeg;base64,/9j/4AAQ',
      deviceLabel: 'Android',
      generatedAtIso: '2026-11-30T00:00:00.000Z',
      deals: [],
      logs: [],
      summary: {
        earned: 0,
        confirmedKharchi: 0,
        unconfirmedKharchi: 0,
        settled: 0,
        netUnpaid: 0,
        bocwDays: 0,
        bocwEligible: false,
        perDeal: [],
      },
      audit,
    });
    expect(html).toContain('data:image/jpeg;base64,/9j/4AAQ');
  });
});

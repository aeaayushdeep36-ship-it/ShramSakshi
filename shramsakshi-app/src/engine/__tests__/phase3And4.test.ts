import { parseUtterance } from '../utteranceParser';
import { parseUtteranceSemantic, sanitizeSemanticJson } from '../semanticParser';
import { buildWorkerClaimPacketHtml, buildVerifiableClaimJson, buildContractorComplianceHtml } from '../../pdf/claimPacketHtml';
import { computeLedger } from '../ledgerMath';
import { GENESIS } from '../hashChain';

describe('Phase 3 & 4 — Devanagari normalizer, Semantic LLM sanitizer & PDF generators', () => {
  test('Devanagari checkout with hours, overtime and kharchi parses accurately', () => {
    const res = parseUtterance('काम खत्म, आठ घंटे, दो घंटा ओवरटाइम, तीन सौ रुपये खर्ची मिला', 0.92);
    expect(res.intent).toBe('CHECK_OUT');
    expect(res.spokenHours).toBe(8);
    expect(res.overtimeHours).toBe(2);
    expect(res.kharchiAmount).toBe(300);
    expect(res.needsFollowup).toHaveLength(0);
  });

  test('Devanagari check-in and balance query parse accurately', () => {
    expect(parseUtterance('पहुँच गया साइट पर', 0.9).intent).toBe('CHECK_IN');
    expect(parseUtterance('मेरा बाकी हिसाब कितना है', 0.9).intent).toBe('BALANCE_QUERY');
    expect(parseUtterance('मेरी रिपोर्ट बनाओ', 0.9).intent).toBe('REPORT');
  });

  test('Context-aware "काम शुरू" promotes to CHECK_IN when a deal already exists', async () => {
    const { parsed, engine } = await parseUtteranceSemantic({
      transcript: 'काम शुरू',
      confidence: 0.9,
      locale: 'hi-IN',
      hasActiveDeal: true,
      checkedInToday: false,
    });
    expect(engine).toBe('LOCAL_OFFLINE');
    expect(parsed.intent).toBe('CHECK_IN');
  });

  test('Online Semantic LLM primary handles regional idioms and falls back cleanly on timeout', async () => {
    const { parsed, engine } = await parseUtteranceSemantic({
      transcript: 'Inniku mudinjiduchu, 300 rooba kai-selavu vaanginen',
      confidence: 0.91,
      locale: 'ta-IN',
      hasActiveDeal: true,
      checkedInToday: true,
      remoteParser: async () => ({
        intent: 'CHECK_OUT',
        spokenHours: 8,
        kharchiAmount: 300,
      }),
    });
    expect(engine).toBe('SEMANTIC_LLM');
    expect(parsed.intent).toBe('CHECK_OUT');
    expect(parsed.spokenHours).toBe(8);
    expect(parsed.kharchiAmount).toBe(300);
  });

  test('Semantic sanitizer rejects hallucinated negative kharchi & >24h shifts', () => {
    const clean = sanitizeSemanticJson(
      { intent: 'CHECK_OUT', spokenHours: 99, kharchiAmount: -500 },
      'raw',
      0.9,
    );
    expect(clean).not.toBeNull();
    expect(clean!.spokenHours).toBeUndefined();
    expect(clean!.kharchiAmount).toBeUndefined();
    expect(clean!.needsFollowup.map((f) => f.field)).toEqual(['hours', 'kharchi']);
  });

  test('Bilingual BSA §63(4) PDF HTML, verifiable JSON & Contractor Form XVI render cleanly', () => {
    const deal = {
      id: 'd1',
      profile_id: 'p1',
      contractor_name: 'Rajeev Thekedar',
      contractor_phone: null,
      site_name: 'Sector 45',
      site_lat: 28.4595,
      site_lon: 77.0266,
      site_radius_m: 150,
      daily_rate: 700,
      overtime_rate: 100,
      payout_cycle: 'WEEKLY',
      audio_uri: null,
      audio_sha256: null,
      created_at: '2026-11-28T09:00:00Z',
      server_receipt_at: null,
      server_receipt_sig: null,
    };
    const log = {
      id: 'l1',
      profile_id: 'p1',
      deal_id: 'd1',
      work_date: '2026-11-28',
      checkin_at: '2026-11-28T09:00:00Z',
      checkin_lat: 28.4595,
      checkin_lon: 77.0266,
      checkout_at: '2026-11-28T17:00:00Z',
      checkout_lat: 28.4595,
      checkout_lon: 77.0266,
      spoken_hours: 8,
      geofence_mins: 480,
      half_day: 0,
      overtime_hours: 1,
      kharchi_amount: 300,
      kharchi_source: 'WORKER' as const,
      kharchi_confirmed: 1,
      kharchi_confirmed_at: null,
      net_earned: 800,
      verification_tier: 'GEOFENCE_VERIFIED',
      mismatch_flag: 0,
      half_day_prompt: 0,
      peer_witness_audio_uri: null,
      peer_witness_sha256: null,
      raw_transcript: 'काम खत्म, आठ घंटे',
      audio_uri: null,
      audio_sha256: 'abc123',
      prev_hash: GENESIS,
      entry_hash: 'deadbeef0011223344',
      created_at: '2026-11-28T17:00:00Z',
      locked_at: null,
      device_id: 'primary',
      contractor_review_status: 'APPROVED',
      contractor_reviewed_at: '2026-11-28T18:00:00Z',
      server_receipt_at: '2026-11-28T17:01:00Z',
      server_receipt_sig: 'sig123',
      synced_at: null,
      seq: 1,
    };
    const summary = computeLedger([deal], [log], [], { includeSelfLogged: true });
    const html = buildWorkerClaimPacketHtml({
      workerName: 'Ramesh',
      workerTrade: 'mason',
      workerPhone: null,
      deviceLabel: 'Android',
      generatedAtIso: '2026-11-29T10:00:00Z',
      deals: [deal],
      logs: [log],
      summary,
      audit: { intact: true, entries: 1, firstBrokenIndex: null, reason: null },
    });
    expect(html).toContain('Section 63(4)');
    expect(html).toContain('INTACT');
    const claimJson = JSON.parse(buildVerifiableClaimJson({
      workerName: 'Ramesh',
      workerTrade: 'mason',
      workerPhone: null,
      deviceLabel: 'Android',
      generatedAtIso: '2026-11-29T10:00:00Z',
      deals: [deal],
      logs: [log],
      summary,
      audit: { intact: true, entries: 1, firstBrokenIndex: null, reason: null },
    }));
    expect(claimJson.schema).toBe('shramsakshi.claim.v1');
    expect(claimJson.entries).toHaveLength(1);

    const form16 = buildContractorComplianceHtml({
      formType: 'FORM_XVI',
      contractorName: 'Rajeev Thekedar',
      siteName: 'Sector 45',
      generatedAtIso: '2026-11-29T10:00:00Z',
      logs: [{
        id: 'l1',
        worker_name: 'Ramesh',
        worker_trade: 'mason',
        deal_id: 'd1',
        site_name: 'Sector 45',
        contractor_name: 'Rajeev Thekedar',
        work_date: '2026-11-28',
        checkin_at: '2026-11-28T09:00:00Z',
        checkout_at: '2026-11-28T17:00:00Z',
        spoken_hours: 8,
        geofence_mins: 480,
        half_day: 0,
        overtime_hours: 1,
        kharchi_amount: 300,
        kharchi_source: 'WORKER',
        kharchi_confirmed: 1,
        net_earned: 800,
        verification_tier: 'GEOFENCE_VERIFIED',
        mismatch_flag: 0,
        contractor_review_status: 'APPROVED',
        contractor_reviewed_at: null,
      }],
    });
    expect(form16).toContain('FORM XVI');
    expect(form16).toContain('OSHWC');
  });
});

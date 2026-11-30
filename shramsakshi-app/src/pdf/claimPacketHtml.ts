/**
 * Bilingual Hindi + English HTML->PDF generators (Phase 4).
 *
 * Covers both statutory tracks:
 *  1. Worker Wage Claim & 90-Day BOCW Dossier + BSA 2023 Section 63(4) Electronic
 *     Evidence Certificate (capture-point SHA-256 chain + ECDSA P-256 server receipts).
 *  2. Contractor Statutory Compliance Exports under May 2026 Labour Code Rules:
 *     - Form IX: Attendance Register-cum-Muster Roll
 *     - Form IV: Wage Register
 *     - Form XVI: Statutory Wage Slip (OSHWC Rule 72(2))
 *     - 90-Day Construction Work Certificate
 *
 * Pure functions (zero React Native imports) so they are 100% Jest-testable.
 */

import type { AuditResult } from '../engine/hashChain';
import type { LedgerSummary } from '../engine/ledgerMath';
import type { ContractorSafeLogRow, DailyLogRow, DealRow } from '../db/repository';

function esc(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const BASE_CSS = `
  body { font-family: 'Noto Sans Devanagari', 'Noto Sans', Arial, sans-serif; color: #14171A; margin: 24px; font-size: 12px; line-height: 1.45; }
  h1 { font-size: 18px; margin: 0 0 4px 0; border-bottom: 2px solid #14171A; padding-bottom: 6px; }
  h2 { font-size: 14px; margin: 18px 0 6px 0; color: #0F766E; }
  .meta { display: flex; flex-wrap: wrap; gap: 16px; background: #F8F7F4; border: 1px solid #E3DFD7; padding: 10px 12px; border-radius: 6px; margin: 10px 0; }
  .meta div { min-width: 160px; }
  .k { font-size: 10px; text-transform: uppercase; color: #475569; font-weight: 700; }
  .v { font-size: 13px; font-weight: 800; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
  th, td { border: 1px solid #CBD5E1; padding: 6px 7px; text-align: left; vertical-align: top; }
  th { background: #14171A; color: #FFFFFF; font-weight: 700; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .badge { display: inline-block; padding: 2px 6px; border-radius: 999px; font-size: 10px; font-weight: 700; }
  .ok { background: #DCFCE7; color: #15803D; }
  .warn { background: #FEE2E2; color: #B91C1C; }
  .teal { background: #CCFBF1; color: #0F766E; }
  .cert { border: 2px solid #14171A; padding: 14px; margin-top: 18px; background: #FFFDF8; }
  .hash { font-family: monospace; font-size: 9px; word-break: break-all; color: #334155; }
  .sig-row { display: flex; justify-content: space-between; margin-top: 28px; }
  .sig-box { width: 42%; border-top: 1px solid #14171A; padding-top: 4px; font-size: 11px; }
`;

export interface WorkerPacketInput {
  workerName: string;
  workerTrade: string | null;
  workerPhone: string | null;
  workerPhotoDataUri?: string | null;
  homeState?: string | null;
  bankAccount?: string | null;
  bankIfsc?: string | null;
  deviceLabel: string;
  generatedAtIso: string;
  deals: DealRow[];
  logs: DailyLogRow[];
  summary: LedgerSummary;
  audit: AuditResult;
}

export function buildWorkerClaimPacketHtml(input: WorkerPacketInput): string {
  const dealMap = new Map(input.deals.map((d) => [d.id, d]));
  const rowsHtml = input.logs
    .map((l, idx) => {
      const d = dealMap.get(l.deal_id);
      const badgeCls =
        l.verification_tier === 'PEER_CONFIRMED'
          ? 'ok'
          : l.verification_tier === 'GEOFENCE_VERIFIED'
            ? 'teal'
            : l.verification_tier === 'MISMATCH_FLAGGED'
              ? 'warn'
              : '';
      return `<tr>
        <td class="num">${idx + 1}</td>
        <td>${esc(l.work_date)}</td>
        <td>${esc(d?.site_name ?? l.deal_id)}<br/><span style="color:#475569">${esc(d?.contractor_name ?? '')}</span></td>
        <td class="num">${l.spoken_hours}h${l.overtime_hours ? ` +${l.overtime_hours} OT` : ''}<br/><span style="color:#475569">GPS: ${l.geofence_mins ?? '-'}m</span></td>
        <td class="num">₹${l.net_earned.toFixed(2)}</td>
        <td class="num">₹${l.kharchi_amount.toFixed(2)}${l.kharchi_source === 'CONTRACTOR' && l.kharchi_confirmed === 0 ? ' (Unconfirmed)' : ''}</td>
        <td><span class="badge ${badgeCls}">${esc(l.verification_tier)}</span><br/><span style="font-size:10px">${esc(l.contractor_review_status)}</span></td>
        <td class="hash">${esc(l.entry_hash.slice(0, 18))}…${l.server_receipt_at ? `<br/>Srv: ${esc(l.server_receipt_at.slice(0, 19))}` : ''}</td>
      </tr>`;
    })
    .join('');

  const headHash = input.logs.length > 0 ? input.logs[input.logs.length - 1].entry_hash : 'GENESIS';
  const chainBadge = input.audit.intact
    ? `<span class="badge ok">INTACT — 0 Tampered Entries (${input.audit.entries} verified)</span>`
    : `<span class="badge warn">TAMPER DETECTED AT ENTRY #${input.audit.firstBrokenIndex ?? '?'}</span>`;

  const photoHtml = input.workerPhotoDataUri
    ? `<img src="${esc(input.workerPhotoDataUri)}" alt="Worker Photo" style="width:56px;height:56px;border-radius:8px;object-fit:cover;border:1px solid #CBD5E1;margin-right:12px;" />`
    : '';
  const primaryDeal = input.deals[0];
  const dealAckStatus = primaryDeal?.contractor_ack_status ?? 'PENDING';
  const dealAckHtml = primaryDeal
    ? dealAckStatus === 'ACCEPTED'
      ? `<span class="badge ok">Accepted by Thekedar ✓</span>`
      : `<span class="badge">${esc(dealAckStatus)}</span>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>ShramSakshi Wage Claim & BOCW Dossier</title><style>${BASE_CSS}</style></head>
<body>
  <div style="display:flex;align-items:center;margin-bottom:6px;">
    ${photoHtml}
    <div style="flex:1">
      <h1 style="margin:0">ShramSakshi — मज़दूरी दावा एवं 90-दिन BOCW प्रमाण / Wage Claim &amp; 90-Day BOCW Dossier</h1>
      <div style="font-size:11px;color:#475569;margin-top:4px">Generated: ${esc(input.generatedAtIso)} · Chain Integrity: ${chainBadge} ${dealAckHtml}</div>
    </div>
  </div>

  <div class="meta">
    <div><div class="k">Worker / मज़दूर</div><div class="v">${esc(input.workerName)} (${esc(input.workerTrade ?? 'Construction Worker')})</div></div>
    <div><div class="k">Phone / फ़ोन</div><div class="v">${esc(input.workerPhone ?? 'Not provided')}</div></div>
    <div><div class="k">Total Earned / कुल कमाई</div><div class="v">₹${input.summary.earned.toFixed(2)}</div></div>
    <div><div class="k">Confirmed Kharchi / खर्ची</div><div class="v">₹${input.summary.confirmedKharchi.toFixed(2)}</div></div>
    <div><div class="k">Settled / भुगतान</div><div class="v">₹${input.summary.settled.toFixed(2)}</div></div>
    <div><div class="k">Net Unpaid Due / बाकी हिसाब</div><div class="v" style="color:#B91C1C">₹${input.summary.netUnpaid.toFixed(2)}</div></div>
    <div><div class="k">BOCW 90-Day Counter</div><div class="v">${input.summary.bocwDays} / 90 days (${input.summary.bocwEligible ? 'ELIGIBLE' : 'IN PROGRESS'})</div></div>
  </div>

  <h2>1. Itemized Work, Attendance &amp; Kharchi Ledger (दिनांक-वार मज़दूरी विवरण)</h2>
  <table>
    <thead>
      <tr><th>#</th><th>Date</th><th>Site / Thekedar</th><th>Hours &amp; GPS</th><th>Earned</th><th>Kharchi</th><th>Verification &amp; Review</th><th>SHA-256 / Receipt</th></tr>
    </thead>
    <tbody>${rowsHtml || '<tr><td colspan="8">No daily entries recorded yet.</td></tr>'}</tbody>
  </table>

  <div class="cert">
    <h2 style="margin-top:0;color:#14171A">2. Certificate Under Section 63(4) of the Bharatiya Sakshya Adhiniyam (BSA), 2023</h2>
    <p>I, <strong>${esc(input.workerName)}</strong>, hereby certify that the electronic work-log records, timestamps, audio hashes, and ledger summaries reproduced above were generated in the regular and ordinary course of daily use on my mobile communication device (<strong>${esc(input.deviceLabel)}</strong>) running the ShramSakshi offline-first application, which was operating properly throughout the material period.</p>
    <p><strong>Capture-Point Cryptographic Integrity (SHA-256 Chain):</strong></p>
    <ul>
      <li>Total Chained Entries Verified: <strong>${input.audit.entries}</strong> · Audit Status: <strong>${input.audit.intact ? 'INTACT (0 tampered)' : 'BROKEN'}</strong></li>
      <li>Chain Head SHA-256 Hash: <span class="hash">${esc(headHash)}</span></li>
      <li>Bank / BOCW Reference (optional): State: ${esc(input.homeState ?? '________')} · A/C: ${esc(input.bankAccount ?? '________')} · IFSC: ${esc(input.bankIfsc ?? '________')}</li>
    </ul>
    <div class="sig-row">
      <div class="sig-box">Signature / Thumb Impression of Worker<br/>(मज़दूर का हस्ताक्षर / अंगूठा)</div>
      <div class="sig-box">Counter-Verification (Union / Paralegal / Labour Officer)<br/>Date: ____________________</div>
    </div>
  </div>
</body>
</html>`;
}

/** Exports verifiable JSON for the Cloudflare Pages Client-Side Officer Verification Dashboard. */
export function buildVerifiableClaimJson(input: WorkerPacketInput, publicKeyJwk?: JsonWebKey | null): string {
  const payload = {
    schema: 'shramsakshi.claim.v1',
    generated_at: input.generatedAtIso,
    worker: {
      name: input.workerName,
      trade: input.workerTrade,
      bocw_days: input.summary.bocwDays,
      net_unpaid_inr: input.summary.netUnpaid,
    },
    public_key_jwk: publicKeyJwk ?? null,
    entries: input.logs.map((l) => ({
      seq: l.seq,
      id: l.id,
      deal_id: l.deal_id,
      work_date: l.work_date,
      checkin_at: l.checkin_at,
      checkout_at: l.checkout_at,
      spoken_hours: l.spoken_hours,
      geofence_mins: l.geofence_mins,
      half_day: l.half_day,
      overtime_hours: l.overtime_hours,
      kharchi_amount: l.kharchi_amount,
      verification_tier: l.verification_tier,
      mismatch_flag: l.mismatch_flag === 1,
      net_earned: l.net_earned,
      raw_transcript: l.raw_transcript,
      audio_sha256: l.audio_sha256,
      prev_hash: l.prev_hash,
      entry_hash: l.entry_hash,
      server_receipt_at: l.server_receipt_at,
      server_receipt_sig: l.server_receipt_sig,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Contractor Statutory Compliance Exports under Code on Wages (Central) Rules, 2026
 * & OSHWC (Central) Rules, 2026: Form IX (Muster Roll), Form IV (Wage Register),
 * Form XVI (Wage Slip), and 90-Day BOCW Work Certificate.
 */
export function buildContractorComplianceHtml(args: {
  formType: 'FORM_IX' | 'FORM_IV' | 'FORM_XVI' | 'BOCW_90_CERT';
  contractorName: string;
  siteName: string;
  generatedAtIso: string;
  logs: ContractorSafeLogRow[];
  workerPhotoDataUri?: string | null;
}): string {
  const titles: Record<typeof args.formType, string> = {
    FORM_IX: 'FORM IX — Attendance Register-cum-Muster Roll (Code on Wages Central Rules, 2026)',
    FORM_IV: 'FORM IV — Register of Wages, Overtime & Deductions (Rule 51, Code on Wages Rules, 2026)',
    FORM_XVI: 'FORM XVI — Statutory Wage Slip (Rule 72(2), OSHWC Central Rules, 2026)',
    BOCW_90_CERT: '90-Day Construction Work Employment Certificate (BOCW Act, 1996)',
  };

  const totalEarned = args.logs.reduce((acc, l) => acc + l.net_earned, 0);
  const totalKharchi = args.logs.reduce((acc, l) => acc + (l.kharchi_confirmed ? l.kharchi_amount : 0), 0);
  const netPayable = Math.max(0, totalEarned - totalKharchi);

  const rows = args.logs
    .map(
      (l, i) => `<tr>
      <td class="num">${i + 1}</td>
      <td>${esc(l.work_date)}</td>
      <td>${esc(l.worker_name)} (${esc(l.worker_trade ?? 'Worker')})</td>
      <td class="num">${l.spoken_hours}h${l.overtime_hours ? ` +${l.overtime_hours} OT` : ''}</td>
      <td class="num">₹${l.net_earned.toFixed(2)}</td>
      <td class="num">₹${l.kharchi_amount.toFixed(2)}</td>
      <td>${esc(l.verification_tier)} · ${esc(l.contractor_review_status)}</td>
    </tr>`,
    )
    .join('');

  const photoHtml =
    args.formType === 'FORM_XVI' && args.workerPhotoDataUri
      ? `<img src="${esc(args.workerPhotoDataUri)}" alt="Worker Photo" style="width:48px;height:48px;border-radius:8px;object-fit:cover;border:1px solid #CBD5E1;margin-right:10px;" />`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>${esc(titles[args.formType])}</title><style>${BASE_CSS}</style></head>
<body>
  <div style="display:flex;align-items:center;margin-bottom:6px;">
    ${photoHtml}
    <h1 style="flex:1;margin:0">${esc(titles[args.formType])}</h1>
  </div>
  <div class="meta">
    <div><div class="k">Contractor / Thekedar</div><div class="v">${esc(args.contractorName)}</div></div>
    <div><div class="k">Site / Establishment</div><div class="v">${esc(args.siteName)}</div></div>
    <div><div class="k">Total Shifts Logged</div><div class="v">${args.logs.length}</div></div>
    <div><div class="k">Gross Wages</div><div class="v">₹${totalEarned.toFixed(2)}</div></div>
    <div><div class="k">Confirmed Kharchi</div><div class="v">₹${totalKharchi.toFixed(2)}</div></div>
    <div><div class="k">Net Payable</div><div class="v">₹${netPayable.toFixed(2)}</div></div>
  </div>
  <table>
    <thead><tr><th>#</th><th>Date</th><th>Worker</th><th>Hours / OT</th><th>Gross Earned</th><th>Kharchi</th><th>Verification / Review</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="7">No records for this site yet.</td></tr>'}</tbody>
  </table>
  <p style="margin-top:12px;font-size:10px;color:#475569">Note (OSHWC Rule 72(2)): This wage slip/register reflects verified attendance and confirmed deductions; actual payment should be corroborated with Cash/UPI settlement entries. Generated by ShramSakshi on ${esc(args.generatedAtIso)}.</p>
  <div class="sig-row">
    <div class="sig-box">Signature of Contractor / Authorised Signatory</div>
    <div class="sig-box">Worker Acknowledgement / Thumb Impression</div>
  </div>
</body>
</html>`;
}

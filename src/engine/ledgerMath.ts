/**
 * Wage + 90-day BOCW math (MASTER_PLAN §9.2 suite 5).
 *
 * All money passes through round2() at every step so ledger totals are exact at
 * 2 decimals regardless of accumulation order.
 */

import type { VerificationTier } from './geofenceVerifier';
import { round2, DAY_MS } from './util';

export interface DealLike {
  id: string;
  contractor_name: string;
  site_name: string;
  daily_rate: number;
  overtime_rate: number;
}

export interface LogLike {
  deal_id: string;
  work_date: string;
  half_day: number | boolean;
  overtime_hours: number;
  kharchi_amount: number;
  kharchi_source?: 'WORKER' | 'CONTRACTOR';
  /** 1 = confirmed by the other party; worker-entered kharchi is self-evident (default 1). */
  kharchi_confirmed?: number;
  verification_tier: VerificationTier | string;
}

export interface SettlementLike {
  deal_id: string;
  amount: number;
}

export interface PerDealBalance {
  dealId: string;
  contractorName: string;
  siteName: string;
  earned: number;
  confirmedKharchi: number;
  settled: number;
  netUnpaid: number;
}

export interface LedgerSummary {
  earned: number;
  confirmedKharchi: number;
  /** Contractor-entered kharchi the worker has not confirmed — shown separately, never deducted. */
  unconfirmedKharchi: number;
  settled: number;
  netUnpaid: number;
  perDeal: PerDealBalance[];
  bocwDays: number;
  bocwEligible: boolean;
}

export interface LedgerOptions {
  /** Reference instant for the rolling 365-day BOCW window (defaults to now). */
  now?: Date;
  bocwThresholdDays?: number;
  /**
   * SELF_LOGGED days (anchors missing/outside) are weaker evidence — excluded from the
   * statutory 90-day count by default, included only when the caller opts in.
   */
  includeSelfLogged?: boolean;
}

/** Pay for one day: half days earn half the daily rate; overtime pays by the hour. */
export function computeDayPay(log: LogLike, deal: DealLike): number {
  const base = log.half_day ? deal.daily_rate / 2 : deal.daily_rate;
  return round2(base + log.overtime_hours * deal.overtime_rate);
}

const BOCW_TIERS: ReadonlySet<string> = new Set(['GEOFENCE_VERIFIED', 'PEER_CONFIRMED', 'MISMATCH_FLAGGED']);

export function computeLedger(
  deals: DealLike[],
  logs: LogLike[],
  settlements: SettlementLike[],
  opts: LedgerOptions = {},
): LedgerSummary {
  const dealById = new Map(deals.map((d) => [d.id, d]));
  const perDeal = new Map<string, PerDealBalance>();
  for (const d of deals) {
    perDeal.set(d.id, {
      dealId: d.id,
      contractorName: d.contractor_name,
      siteName: d.site_name,
      earned: 0,
      confirmedKharchi: 0,
      settled: 0,
      netUnpaid: 0,
    });
  }

  let earned = 0;
  let confirmedKharchi = 0;
  let unconfirmedKharchi = 0;

  for (const log of logs) {
    const deal = dealById.get(log.deal_id);
    if (!deal) {
      throw new ReferenceError(`computeLedger: log references unknown deal ${log.deal_id}`);
    }
    const row = perDeal.get(log.deal_id)!;
    const pay = computeDayPay(log, deal);
    earned = round2(earned + pay);
    row.earned = round2(row.earned + pay);

    const contractorEntered = log.kharchi_source === 'CONTRACTOR';
    const confirmed = contractorEntered ? (log.kharchi_confirmed ?? 0) === 1 : true;
    if (confirmed) {
      confirmedKharchi = round2(confirmedKharchi + log.kharchi_amount);
      row.confirmedKharchi = round2(row.confirmedKharchi + log.kharchi_amount);
    } else {
      unconfirmedKharchi = round2(unconfirmedKharchi + log.kharchi_amount);
    }
  }

  let settled = 0;
  for (const s of settlements) {
    if (!dealById.has(s.deal_id)) {
      throw new ReferenceError(`computeLedger: settlement references unknown deal ${s.deal_id}`);
    }
    const row = perDeal.get(s.deal_id)!;
    settled = round2(settled + s.amount);
    row.settled = round2(row.settled + s.amount);
  }

  for (const row of perDeal.values()) {
    row.netUnpaid = round2(row.earned - row.confirmedKharchi - row.settled);
  }

  // Rolling 365-day BOCW window over distinct work dates across ALL deals.
  const now = opts.now ?? new Date();
  const windowStart = now.getTime() - 365 * DAY_MS;
  const threshold = opts.bocwThresholdDays ?? 90;
  const countedDates = new Set<string>();
  for (const log of logs) {
    const t = Date.parse(`${log.work_date}T23:59:59`); // inclusive on the work date itself
    if (!Number.isFinite(t) || t < windowStart || t > now.getTime() + DAY_MS) continue;
    const counts = opts.includeSelfLogged
      ? true
      : BOCW_TIERS.has(log.verification_tier);
    if (counts) countedDates.add(log.work_date);
  }

  const netUnpaid = round2(earned - confirmedKharchi - settled);
  return {
    earned,
    confirmedKharchi,
    unconfirmedKharchi,
    settled,
    netUnpaid,
    perDeal: [...perDeal.values()],
    bocwDays: countedDates.size,
    bocwEligible: countedDates.size >= threshold,
  };
}

/**
 * Dual-anchor geofence + hour-inflation verifier (MASTER_PLAN §9.1 flaws #1/#2/#4).
 *
 * Decision tree (mirrors the verified Python stress-test suite):
 *  1. Peer witness attached            -> PEER_CONFIRMED (green)
 *  2. Either anchor missing/outside    -> SELF_LOGGED (slate) — no hour comparison
 *  3. Both anchors inside site radius  -> |spoken - actual| > 20 min grace
 *       -> MISMATCH_FLAGGED (amber) or GEOFENCE_VERIFIED (teal)
 *  4. Checkout inside site but < 3h    -> halfDayPrompt (app asks: half day or accident?)
 */

export const DEFAULT_SITE_RADIUS_M = 150;
/** Spoken-vs-actual minutes beyond this buffer are transparently flagged, never rejected. */
export const HOUR_GRACE_MINUTES = 20;
/** A checkout inside the site shorter than this triggers the half-day/accident prompt. */
export const HALF_DAY_PROMPT_MAX_MINUTES = 180;

export type VerificationTier = 'SELF_LOGGED' | 'GEOFENCE_VERIFIED' | 'PEER_CONFIRMED' | 'MISMATCH_FLAGGED';

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface ClassifyInput {
  checkin: { at: string; point: GeoPoint };
  checkout?: { at: string; point?: GeoPoint };
  spokenHours: number;
  peerWitness?: boolean;
  site: GeoPoint;
  siteRadiusM?: number;
}

export interface ClassifyResult {
  tier: VerificationTier;
  mismatchFlag: boolean;
  /** On-site minutes from the two anchors; null when anchors are missing/outside. */
  geofenceMins: number | null;
  checkinInside: boolean;
  checkoutInside: boolean | null;
  /** Mid-shift sanity check: true when the worker checked out inside the site after < 3h. */
  halfDayPrompt: boolean;
}

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000; // mean Earth radius
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isInsideSite(p: GeoPoint, site: GeoPoint, radiusM: number = DEFAULT_SITE_RADIUS_M): boolean {
  return haversineMeters(p, site) <= radiusM;
}

export function classifyDayLog(input: ClassifyInput): ClassifyResult {
  const radius = input.siteRadiusM ?? DEFAULT_SITE_RADIUS_M;
  const checkinInside = isInsideSite(input.checkin.point, input.site, radius);
  const checkoutInside = input.checkout?.point
    ? isInsideSite(input.checkout.point, input.site, radius)
    : null;

  if (input.peerWitness) {
    return {
      tier: 'PEER_CONFIRMED',
      mismatchFlag: false,
      geofenceMins: null,
      checkinInside,
      checkoutInside,
      halfDayPrompt: false,
    };
  }

  if (!input.checkout || !checkinInside || checkoutInside !== true) {
    return {
      tier: 'SELF_LOGGED',
      mismatchFlag: false,
      geofenceMins: null,
      checkinInside,
      checkoutInside,
      halfDayPrompt: false,
    };
  }

  const ms = Date.parse(input.checkout.at) - Date.parse(input.checkin.at);
  if (!Number.isFinite(ms) || ms < 0) {
    // Clock regression between anchors: cannot compare hours honestly -> self-logged.
    return {
      tier: 'SELF_LOGGED',
      mismatchFlag: false,
      geofenceMins: null,
      checkinInside,
      checkoutInside,
      halfDayPrompt: false,
    };
  }

  const geofenceMins = Math.round(ms / 60_000);
  const halfDayPrompt = geofenceMins < HALF_DAY_PROMPT_MAX_MINUTES;
  const spokenMins = input.spokenHours * 60;
  // Strictly greater than the grace buffer: exactly 20 minutes of drift is honest.
  const mismatchFlag = Math.abs(spokenMins - geofenceMins) > HOUR_GRACE_MINUTES;

  return {
    tier: mismatchFlag ? 'MISMATCH_FLAGGED' : 'GEOFENCE_VERIFIED',
    mismatchFlag,
    geofenceMins,
    checkinInside,
    checkoutInside,
    halfDayPrompt,
  };
}

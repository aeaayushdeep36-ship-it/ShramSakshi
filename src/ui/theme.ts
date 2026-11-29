/**
 * Anti-slop utilitarian design system (MASTER_PLAN §8.1) — plain constants,
 * framework-free, WCAG-AAA contrast for harsh sunlight.
 */

export const COLORS = {
  canvas: '#F8F7F4', // warm off-white canvas
  ink: '#14171A', // deep charcoal ink
  card: '#FFFFFF',
  border: '#E3DFD7',
  amber: '#D97706', // construction safety amber — primary PTT affordance ONLY
  amberDark: '#B45309',
  green: '#15803D', // signal green — confirm/verified ONLY
  greenSoft: '#DCFCE7',
  crimson: '#B91C1C', // alert crimson — cancel/reject/mismatch ONLY
  crimsonSoft: '#FEE2E2',
  teal: '#0F766E', // geofence-verified tier
  tealSoft: '#CCFBF1',
  slate: '#475569', // self-logged tier
  slateSoft: '#E2E8F0',
} as const;

export const SIZES = {
  ptt: 112, // giant push-to-talk button
  primaryAction: 72, // confirm/retry split bars
  fontHero: 44,
  fontBig: 30,
  fontBody: 18,
  fontLabel: 14,
  radius: 16,
  space: 16,
} as const;

/** Verification tier -> badge color pair (DASHBOARD_SPEC timeline). */
export const TIER_COLORS: Record<string, { fg: string; bg: string }> = {
  PEER_CONFIRMED: { fg: COLORS.green, bg: COLORS.greenSoft },
  GEOFENCE_VERIFIED: { fg: COLORS.teal, bg: COLORS.tealSoft },
  MISMATCH_FLAGGED: { fg: COLORS.crimson, bg: COLORS.crimsonSoft },
  SELF_LOGGED: { fg: COLORS.slate, bg: COLORS.slateSoft },
};

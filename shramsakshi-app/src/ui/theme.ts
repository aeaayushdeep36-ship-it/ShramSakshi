/**
 * UX4G 3.0 Civic-DPI design system — authoritative, sunlight-readable,
 * WCAG-AAA contrast for Indian Digital Public Infrastructure.
 */

export const COLORS = {
  civicIndigo: '#1A365D', // Top app header band across all primary screens
  civicIndigoDark: '#10243E',
  tricolorSaffron: '#FF9933',
  tricolorWhite: '#FFFFFF',
  tricolorGreen: '#138808',
  canvas: '#F7F5F0', // Warm ivory paper background (zero outdoor glare)
  ink: '#14171A', // Deep charcoal ink
  card: '#FFFFFF',
  border: '#E5E0D5',
  amber: '#D97706', // Marigold-saffron — primary PTT Voice Orb & voice CTAs
  amberDark: '#B45309',
  amberSoft: '#FEF3C7',
  green: '#15803D', // Verified / Confirm / Accept / WhatsApp PDF
  greenSoft: '#DCFCE7',
  crimson: '#B91C1C', // Active recording / Mismatch / Flag / Retry
  crimsonSoft: '#FEE2E2',
  teal: '#0F766E', // Geofence-verified / Audio readback pill
  tealSoft: '#CCFBF1',
  slate: '#475569', // Secondary typography / self-logged tier
  slateSoft: '#E2E8F0',
  shimmerBase: '#ECE7DC',
  shimmerHighlight: '#F7F5F0',
} as const;

export const SIZES = {
  ptt: 112, // Giant push-to-talk orb
  primaryAction: 68, // Confirm/retry split bars
  fontHero: 42,
  fontBig: 28,
  fontBody: 17,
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

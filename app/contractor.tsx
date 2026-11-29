import { StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/src/state/appContext';
import { t } from '@/src/i18n';
import { Screen, H1, Card, BigButton } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';

/**
 * Contractor home — placeholder in Phase 2. The full contractor dashboard
 * (headcount, approvals queue, payout liability, Form IX/IV/XVI exports) is the
 * Phase-3 deliverable per MASTER_PLAN §10.2. Onboarding, session and the role
 * switcher already land here correctly.
 */
export default function ContractorScreen() {
  const router = useRouter();
  const { lang, profile } = useApp();

  return (
    <Screen>
      <H1 text={t(lang, 'role_contractor')} sub={profile?.name ?? ''} />
      <Card>
        <Text style={s.note}>{t(lang, 'contractor_soon')}</Text>
        <Text style={s.detail}>• Site headcount (Form IX)</Text>
        <Text style={s.detail}>• Approvals & GPS mismatch queue (48h)</Text>
        <Text style={s.detail}>• Payout & kharchi liability</Text>
        <Text style={s.detail}>• Form IX / IV / XVI exports</Text>
      </Card>
      <BigButton label={`⚙ ${t(lang, 'settings_title')}`} variant="ink" height={56} onPress={() => router.push('/settings')} />
    </Screen>
  );
}

const s = StyleSheet.create({
  note: { fontSize: 16, fontWeight: '800', color: COLORS.ink, marginBottom: 10 },
  detail: { fontSize: 15, color: COLORS.slate, marginTop: 4 },
});

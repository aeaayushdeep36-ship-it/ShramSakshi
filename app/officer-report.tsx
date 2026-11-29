import { useRouter } from 'expo-router';
import { Text, StyleSheet } from 'react-native';
import { useApp } from '@/src/state/appContext';
import { t } from '@/src/i18n';
import { Screen, H1, Card, BigButton } from '@/src/ui/blocks';
import { COLORS } from '@/src/ui/theme';

/** Worker Tab 3 stub — BSA §63(4) bilingual claim packet PDF + WhatsApp share lands in Phase 4. */
export default function OfficerReportScreen() {
  const router = useRouter();
  const { lang } = useApp();
  return (
    <Screen>
      <H1 text={t(lang, 'report_tab')} />
      <Card>
        <Text style={s.note}>Phase 4 deliverable</Text>
        <Text style={s.detail}>Bilingual Wage Claim + BOCW dossier · BSA §63(4) certificate · 1-tap WhatsApp PDF</Text>
      </Card>
      <BigButton label="←" variant="ink" height={56} onPress={() => router.back()} />
    </Screen>
  );
}

const s = StyleSheet.create({
  note: { fontSize: 16, fontWeight: '800', color: COLORS.ink },
  detail: { fontSize: 14, color: COLORS.slate, marginTop: 6 },
});

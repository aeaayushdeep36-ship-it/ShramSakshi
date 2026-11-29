import { useRouter } from 'expo-router';
import { Text, StyleSheet } from 'react-native';
import { useApp } from '@/src/state/appContext';
import { t } from '@/src/i18n';
import { Screen, H1, Card, BigButton } from '@/src/ui/blocks';
import { COLORS } from '@/src/ui/theme';

/** Worker Tab 2 stub — full My Days + verification-tier badges land in Phase 3. */
export default function TimelineScreen() {
  const router = useRouter();
  const { lang } = useApp();
  return (
    <Screen>
      <H1 text={t(lang, 'my_days')} />
      <Card>
        <Text style={s.note}>{t(lang, 'coming_soon_phase3')}</Text>
        <Text style={s.detail}>Verification Tier badges · co-worker witness · settlements</Text>
      </Card>
      <BigButton label="← " variant="ink" height={56} onPress={() => router.back()} />
    </Screen>
  );
}

const s = StyleSheet.create({
  note: { fontSize: 16, fontWeight: '800', color: COLORS.ink },
  detail: { fontSize: 14, color: COLORS.slate, marginTop: 6 },
});

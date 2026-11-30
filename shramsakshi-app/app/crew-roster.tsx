import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { ScrollScreen, Card, BigButton, Pill, BottomTabBar } from '@/src/ui/blocks';
import { COLORS } from '@/src/ui/theme';
import { getDriver } from '@/src/db/appDb';
import { listAllDeals, listContractorSafeLogs, type ContractorSafeLogRow, type DealRow } from '@/src/db/repository';
import { buildContractorComplianceHtml } from '@/src/pdf/claimPacketHtml';

/**
 * Contractor Tab 2 — Crew Roster / Toli (DASHBOARD_SPEC §3.2):
 * Shows workers linked to this contractor's site, days worked ON THIS SITE ONLY
 * (DPDP privacy: never reveals worker's other sites), agreed rates, and 1-tap
 * 90-Day Construction Work Certificate PDF issuance.
 */
export default function CrewRosterScreen() {
  const router = useRouter();
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [logs, setLogs] = useState<ContractorSafeLogRow[]>([]);
  const [status, setStatus] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const drv = getDriver();
    const [d, l] = await Promise.all([listAllDeals(drv), listContractorSafeLogs(drv)]);
    setDeals(d);
    setLogs(l);
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload().catch(() => {});
    }, [reload]),
  );

  // Group site logs by (worker_name, deal_id)
  const grouped = new Map<string, { workerName: string; trade: string | null; deal: DealRow | undefined; shifts: ContractorSafeLogRow[] }>();
  const dealById = new Map(deals.map((d) => [d.id, d]));
  for (const log of logs) {
    const key = `${log.worker_name}|${log.deal_id}`;
    const existing = grouped.get(key) ?? {
      workerName: log.worker_name,
      trade: log.worker_trade,
      deal: dealById.get(log.deal_id),
      shifts: [],
    };
    existing.shifts.push(log);
    grouped.set(key, existing);
  }
  const crewList = [...grouped.values()];

  const issueCertificate = useCallback(async (workerName: string, deal: DealRow | undefined, shifts: ContractorSafeLogRow[]) => {
    setStatus(`Issuing 90-Day Certificate for ${workerName}…`);
    try {
      const html = buildContractorComplianceHtml({
        formType: 'BOCW_90_CERT',
        contractorName: deal?.contractor_name ?? 'Contractor',
        siteName: deal?.site_name ?? 'Construction Site',
        generatedAtIso: new Date().toISOString(),
        logs: shifts,
      });
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `90-Day Certificate — ${workerName}` });
      }
      setStatus(`Certificate generated for ${workerName}.`);
    } catch {
      setStatus('Failed to export certificate PDF.');
    }
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <CivicHeader
        title="Crew Roster (Toli)"
        subtitle="Scoped strictly to your site — DPDP compliant"
        rightLabel="⚙"
        onRightPress={() => router.push('/settings')}
      />
      <ScrollScreen>

        {crewList.length === 0 ? (
          <Card>
            <Text style={s.empty}>No workers logged on your site yet. Switch to Worker Mode or run the Demo Simulator in Settings.</Text>
          </Card>
        ) : (
          crewList.map((entry, idx) => {
            const totalEarned = entry.shifts.reduce((a, b) => a + b.net_earned, 0);
            const confirmedKharchi = entry.shifts.reduce((a, b) => a + (b.kharchi_confirmed ? b.kharchi_amount : 0), 0);
            const net = Math.max(0, totalEarned - confirmedKharchi);
            return (
              <Card key={`${entry.workerName}-${idx}`}>
                <View style={s.topRow}>
                  <Text style={s.name}>{entry.workerName}</Text>
                  <Pill fg={COLORS.teal} bg={COLORS.tealSoft} text={`${entry.shifts.length} days on site`} />
                </View>
                <Text style={s.sub}>
                  {`${entry.trade ?? 'Worker'} · ${entry.deal?.site_name ?? 'Site'} · ₹${entry.deal?.daily_rate ?? 0}/day`}
                </Text>
                <View style={s.metrics}>
                  <Text style={s.metric}>{`Earned: ₹${totalEarned}`}</Text>
                  <Text style={s.metric}>{`Kharchi: ₹${confirmedKharchi}`}</Text>
                  <Text style={s.metricRed}>{`Net: ₹${net}`}</Text>
                </View>
                <View style={{ marginTop: 10 }}>
                  <BigButton
                    label="📜 Issue 90-Day Work Certificate PDF"
                    variant="green"
                    height={48}
                    onPress={() => issueCertificate(entry.workerName, entry.deal, entry.shifts).catch(() => {})}
                  />
                </View>
              </Card>
            );
          })
        )}

        {status ? <Text style={s.status}>{status}</Text> : null}
      </ScrollScreen>

      <BottomTabBar
        tabs={[
          { key: 'site', label: 'Site Today', icon: '🏗', active: false, onPress: () => router.replace('/contractor') },
          { key: 'crew', label: 'Crew (Toli)', icon: '👷', active: true, onPress: () => {} },
          { key: 'compliance', label: 'Registers', icon: '📋', active: false, onPress: () => router.replace('/compliance' as never) },
        ]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  empty: { fontSize: 14, color: COLORS.slate, fontWeight: '600' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  name: { fontSize: 18, fontWeight: '900', color: COLORS.ink },
  sub: { fontSize: 13, color: COLORS.slate, fontWeight: '700', marginTop: 4 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 8 },
  metric: { fontSize: 14, fontWeight: '800', color: COLORS.ink },
  metricRed: { fontSize: 14, fontWeight: '900', color: COLORS.crimson },
  status: { fontSize: 13, color: COLORS.teal, fontWeight: '800', textAlign: 'center' },
});

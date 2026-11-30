import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { ScrollScreen, Card, BigButton, BottomTabBar } from '@/src/ui/blocks';
import { COLORS } from '@/src/ui/theme';
import { getDriver } from '@/src/db/appDb';
import { listAllDeals, listContractorSafeLogs, type ContractorSafeLogRow, type DealRow } from '@/src/db/repository';
import { buildContractorComplianceHtml } from '@/src/pdf/claimPacketHtml';

/**
 * Contractor Tab 3 — Compliance Exports (DASHBOARD_SPEC §3.2):
 * 1-Tap PDF generation for India's May 2026 Labour Code Central Rules:
 *  - Form IX: Attendance Register-cum-Muster Roll
 *  - Form IV: Register of Wages, Overtime & Deductions
 *  - Form XVI: Statutory Wage Slip (OSHWC Rule 72(2))
 */
export default function ComplianceScreen() {
  const router = useRouter();
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [logs, setLogs] = useState<ContractorSafeLogRow[]>([]);
  const [status, setStatus] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const drv = getDriver();
        const [d, l] = await Promise.all([listAllDeals(drv), listContractorSafeLogs(drv)]);
        setDeals(d);
        setLogs(l);
      })().catch(() => {});
    }, []),
  );

  const exportForm = useCallback(
    async (formType: 'FORM_IX' | 'FORM_IV' | 'FORM_XVI', label: string) => {
      setStatus(`Generating ${label}…`);
      try {
        const activeDeal = deals[0];
        const html = buildContractorComplianceHtml({
          formType,
          contractorName: activeDeal?.contractor_name ?? 'Contractor',
          siteName: activeDeal?.site_name ?? 'Construction Site',
          generatedAtIso: new Date().toISOString(),
          logs,
        });
        const { uri } = await Print.printToFileAsync({ html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: label });
        }
        setStatus(`${label} ready to share.`);
      } catch {
        setStatus(`Could not generate ${label}.`);
      }
    },
    [deals, logs],
  );

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <CivicHeader
        title="Statutory Registers"
        subtitle="Code on Wages & OSHWC Central Rules, 2026"
        rightLabel="⚙"
        onRightPress={() => router.push('/settings')}
      />
      <ScrollScreen>

        <Card>
          <Text style={s.title}>Form IX — Attendance-cum-Muster Roll</Text>
          <Text style={s.desc}>Daily site check-ins, hours worked, and overtime aligned with Code on Wages (Central) Rules, 2026.</Text>
          <View style={{ height: 10 }} />
          <BigButton label="📋 Export Form IX PDF" variant="ink" height={52} onPress={() => exportForm('FORM_IX', 'Form IX Muster Roll').catch(() => {})} />
        </Card>

        <Card>
          <Text style={s.title}>Form IV — Register of Wages &amp; Deductions</Text>
          <Text style={s.desc}>Gross wages, overtime, confirmed kharchi deductions, and net payable (Rule 51).</Text>
          <View style={{ height: 10 }} />
          <BigButton label="📊 Export Form IV PDF" variant="amber" height={52} onPress={() => exportForm('FORM_IV', 'Form IV Wage Register').catch(() => {})} />
        </Card>

        <Card>
          <Text style={s.title}>Form XVI — Statutory Wage Slips</Text>
          <Text style={s.desc}>Worker-ready wage slips under OSHWC Rule 72(2) with earnings, deductions, and net pay.</Text>
          <View style={{ height: 10 }} />
          <BigButton label="🧾 Export Form XVI PDF" variant="green" height={52} onPress={() => exportForm('FORM_XVI', 'Form XVI Wage Slips').catch(() => {})} />
        </Card>

        {status ? <Text style={s.status}>{status}</Text> : null}
      </ScrollScreen>

      <BottomTabBar
        tabs={[
          { key: 'site', label: 'Site Today', icon: '🏗', active: false, onPress: () => router.replace('/contractor') },
          { key: 'crew', label: 'Crew (Toli)', icon: '👷', active: false, onPress: () => router.replace('/crew-roster' as never) },
          { key: 'compliance', label: 'Registers', icon: '📋', active: true, onPress: () => {} },
        ]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 16, fontWeight: '900', color: COLORS.ink },
  desc: { fontSize: 13, color: COLORS.slate, fontWeight: '600', marginTop: 4 },
  status: { fontSize: 13, color: COLORS.teal, fontWeight: '800', textAlign: 'center' },
});

import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { useApp } from '@/src/state/appContext';
import { t } from '@/src/i18n';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { SkeletonCard } from '@/src/ui/Skeleton';
import { ScrollScreen, Card, BigButton, Pill, BottomTabBar } from '@/src/ui/blocks';
import { COLORS } from '@/src/ui/theme';
import { expoSha256, getDriver } from '@/src/db/appDb';
import { auditStoredChain, listDeals, listLogs, listProfiles, listSettlements, type DailyLogRow, type DealRow } from '@/src/db/repository';
import { computeLedger, type LedgerSummary } from '@/src/engine/ledgerMath';
import type { AuditResult } from '@/src/engine/hashChain';
import { buildVerifiableClaimJson, buildWorkerClaimPacketHtml } from '@/src/pdf/claimPacketHtml';

/**
 * Worker Tab 3 — Claim & BOCW Packet (Phase 4):
 * Runs live SHA-256 hash-chain audit, renders bilingual Hindi + English Wage Claim
 * & 90-Day BOCW Dossier with BSA Section 63(4) Electronic Evidence Certificate,
 * and exports either a WhatsApp-ready PDF or verifiable JSON for the Cloudflare Pages
 * Officer Verification Dashboard.
 */
export default function OfficerReportScreen() {
  const router = useRouter();
  const { lang, profile } = useApp();
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [logs, setLogs] = useState<DailyLogRow[]>([]);
  const [summary, setSummary] = useState<LedgerSummary | null>(null);
  const [audit, setAudit] = useState<AuditResult | null>(null);
  const [kit, setKit] = useState<{ homeState: string | null; bankAccount: string | null; bankIfsc: string | null; photoDataUri: string | null }>({
    homeState: null,
    bankAccount: null,
    bankIfsc: null,
    photoDataUri: null,
  });
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!profile) return;
    const drv = getDriver();
    const [d, l, st, au, profiles] = await Promise.all([
      listDeals(drv, profile.id),
      listLogs(drv, profile.id),
      listSettlements(drv, profile.id),
      auditStoredChain(drv, profile.id, expoSha256),
      listProfiles(drv),
    ]);
    setDeals(d);
    setLogs(l);
    setSummary(computeLedger(d, l, st, { includeSelfLogged: true }));
    setAudit(au);
    const me = profiles.find((p) => p.id === profile.id);
    if (me) {
      let photoDataUri: string | null = null;
      if (me.photo_uri) {
        try {
          const b64 = await FileSystem.readAsStringAsync(me.photo_uri, { encoding: FileSystem.EncodingType.Base64 });
          if (b64) photoDataUri = `data:image/jpeg;base64,${b64}`;
        } catch {
          photoDataUri = null;
        }
      }
      setKit({ homeState: me.home_state, bankAccount: me.bank_account, bankIfsc: me.bank_ifsc, photoDataUri });
    }
  }, [profile]);

  useFocusEffect(
    useCallback(() => {
      reload().catch(() => {});
    }, [reload]),
  );

  const buildInput = () => {
    if (!profile || !summary || !audit) return null;
    return {
      workerName: profile.name,
      workerTrade: profile.trade,
      workerPhone: profile.phone,
      workerPhotoDataUri: kit.photoDataUri,
      homeState: kit.homeState,
      bankAccount: kit.bankAccount,
      bankIfsc: kit.bankIfsc,
      deviceLabel: 'Android Mobile Device (ShramSakshi Offline Vault)',
      generatedAtIso: new Date().toISOString(),
      deals,
      logs,
      summary,
      audit,
    };
  };

  const sharePdf = useCallback(async () => {
    const input = buildInput();
    if (!input) return;
    setStatusMsg('Generating bilingual BSA §63(4) PDF…');
    try {
      const html = buildWorkerClaimPacketHtml(input);
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Share ShramSakshi Claim Packet' });
      }
      setStatusMsg('PDF generated & ready to share.');
    } catch {
      setStatusMsg('Could not export PDF on this device.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audit, deals, kit, logs, profile, summary]);

  const shareJson = useCallback(async () => {
    const input = buildInput();
    if (!input) return;
    setStatusMsg('Preparing verifiable Claim JSON…');
    try {
      const json = buildVerifiableClaimJson(input);
      const path = `${FileSystem.cacheDirectory}shramsakshi_claim_${Date.now()}.json`;
      await FileSystem.writeAsStringAsync(path, json, { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, { mimeType: 'application/json', dialogTitle: 'Share Verifiable Claim JSON' });
      }
      setStatusMsg('Verifiable JSON ready for Officer Dashboard.');
    } catch {
      setStatusMsg('Could not export JSON.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audit, deals, kit, logs, profile, summary]);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <CivicHeader
        title={t(lang, 'report_tab')}
        subtitle="BSA §63(4) Evidence Vault & 90-Day BOCW"
        rightLabel={`⚙ ${t(lang, 'settings_title')}`}
        onRightPress={() => router.push('/settings')}
      />
      <ScrollScreen>
        {/* Live Cryptographic Chain Audit Card */}
        {!audit ? (
          <SkeletonCard lines={3} />
        ) : (
          <Card
            accentColor={audit.intact ? COLORS.green : COLORS.crimson}
            style={!audit.intact ? { borderColor: COLORS.crimson, borderWidth: 2 } : { borderColor: COLORS.green }}
          >
            <Text style={s.label}>SHA-256 Hash-Chain Integrity Audit</Text>
            <View style={{ marginTop: 8, gap: 6 }}>
              <Pill
                fg={audit.intact ? COLORS.green : COLORS.crimson}
                bg={audit.intact ? COLORS.greenSoft : COLORS.crimsonSoft}
                text={audit.intact ? `✔ INTACT — 0 Tampered (${audit.entries} entries)` : `✖ TAMPER DETECTED at #${audit.firstBrokenIndex}`}
              />
              {logs.length > 0 ? (
                <Text style={s.hashText} numberOfLines={2}>
                  Head Hash: {logs[logs.length - 1].entry_hash}
                </Text>
              ) : null}
            </View>
          </Card>
        )}

        {/* Bilingual Ledger Summary */}
        {!summary ? (
          <SkeletonCard lines={4} />
        ) : (
          <Card accentColor={COLORS.civicIndigo}>
            <Text style={s.label}>Wage Claim Summary / मज़दूरी सारांश</Text>
            <View style={s.kvRow}><Text style={s.k}>Total Earned</Text><Text style={s.v}>₹{summary.earned.toLocaleString('en-IN')}</Text></View>
            <View style={s.kvRow}><Text style={s.k}>Confirmed Kharchi</Text><Text style={s.v}>-₹{summary.confirmedKharchi.toLocaleString('en-IN')}</Text></View>
            {summary.unconfirmedKharchi > 0 ? (
              <View style={s.kvRow}><Text style={s.kWarn}>Unconfirmed Contractor Kharchi (Excluded)</Text><Text style={s.vWarn}>₹{summary.unconfirmedKharchi.toLocaleString('en-IN')}</Text></View>
            ) : null}
            <View style={s.kvRow}><Text style={s.k}>Settled (Cash/UPI)</Text><Text style={s.v}>-₹{summary.settled.toLocaleString('en-IN')}</Text></View>
            <View style={[s.kvRow, s.totalRow]}>
              <Text style={s.totalK}>Net Unpaid Due / बाकी</Text>
              <Text style={s.totalV}>₹{summary.netUnpaid.toLocaleString('en-IN')}</Text>
            </View>
            <View style={s.kvRow}>
              <Text style={s.k}>BOCW Rolling 365-Day Count</Text>
              <Text style={s.v}>{summary.bocwDays} / 90 days</Text>
            </View>
          </Card>
        )}

        {/* 1-Tap Export Buttons */}
        <BigButton label="📄 Share Bilingual BSA §63(4) PDF (WhatsApp)" variant="green" height={60} onPress={() => sharePdf().catch(() => {})} />
        <BigButton label="🔐 Export Verifiable Claim JSON (Officer Portal)" variant="ink" height={54} onPress={() => shareJson().catch(() => {})} />
        {statusMsg ? <Text style={s.status}>{statusMsg}</Text> : null}
      </ScrollScreen>

      <BottomTabBar
        tabs={[
          { key: 'home', label: 'Home', icon: '🎙', active: false, onPress: () => router.replace('/') },
          { key: 'days', label: t(lang, 'my_days'), icon: '📅', active: false, onPress: () => router.replace('/timeline') },
          { key: 'report', label: t(lang, 'report_tab'), icon: '📄', active: true, onPress: () => {} },
        ]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  label: { fontSize: 15, fontWeight: '900', color: COLORS.ink },
  sub: { fontSize: 14, color: COLORS.slate, marginTop: 6 },
  hashText: { fontSize: 11, fontFamily: 'monospace', color: COLORS.slate },
  kvRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderColor: COLORS.border },
  totalRow: { borderBottomWidth: 0, paddingTop: 10 },
  k: { fontSize: 14, color: COLORS.slate, fontWeight: '700' },
  v: { fontSize: 15, color: COLORS.ink, fontWeight: '800' },
  kWarn: { fontSize: 13, color: COLORS.amberDark, fontWeight: '800', flex: 1 },
  vWarn: { fontSize: 14, color: COLORS.amberDark, fontWeight: '900' },
  totalK: { fontSize: 16, color: COLORS.ink, fontWeight: '900' },
  totalV: { fontSize: 20, color: COLORS.crimson, fontWeight: '900' },
  status: { fontSize: 13, color: COLORS.teal, fontWeight: '800', textAlign: 'center' },
});

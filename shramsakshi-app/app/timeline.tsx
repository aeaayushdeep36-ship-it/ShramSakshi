import { useCallback, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useApp } from '@/src/state/appContext';
import { t } from '@/src/i18n';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { SkeletonCard } from '@/src/ui/Skeleton';
import { ScrollScreen, Card, BigButton, Pill, BottomTabBar } from '@/src/ui/blocks';
import { COLORS, TIER_COLORS } from '@/src/ui/theme';
import { expoSha256, getDriver } from '@/src/db/appDb';
import {
  attachPeerWitness,
  listDeals,
  listLogs,
  listSettlements,
  recordSettlement,
  setKharchiConfirmation,
  type DailyLogRow,
  type DealRow,
} from '@/src/db/repository';
import { randomUuid, sha256TextExpo } from '@/src/voice/expoVoice';

/**
 * Worker Tab 2 — My Days (DASHBOARD_SPEC §2.2):
 * Chronological shift history with Verification Tier badges, 2-second co-worker
 * witness attachment (upgrades to PEER_CONFIRMED + rechians SHA-256), dual-entry
 * contractor kharchi confirm, and Cash/UPI settlement logging.
 */
export default function TimelineScreen() {
  const router = useRouter();
  const { lang, profile } = useApp();
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [logs, setLogs] = useState<DailyLogRow[]>([]);
  const [settlements, setSettlements] = useState<
    Array<{ id: string; deal_id: string; amount: number; mode: string; upi_ref: string | null; received_at: string }>
  >([]);
  const [settleAmt, setSettleAmt] = useState('');
  const [settleMode, setSettleMode] = useState<'CASH' | 'UPI'>('UPI');
  const [upiRef, setUpiRef] = useState('');
  const [witnessBusyId, setWitnessBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!profile) return;
    const drv = getDriver();
    const [d, l, s] = await Promise.all([
      listDeals(drv, profile.id),
      listLogs(drv, profile.id),
      listSettlements(drv, profile.id),
    ]);
    setDeals(d);
    setLogs([...l].reverse());
    setSettlements([...s].reverse());
    setLoading(false);
  }, [profile]);

  useFocusEffect(
    useCallback(() => {
      reload().catch(() => {});
    }, [reload]),
  );

  const addPeerWitness = useCallback(
    async (log: DailyLogRow) => {
      setWitnessBusyId(log.id);
      try {
        // Capture-point SHA-256 over witness attestation metadata + timestamp
        const witnessHash = await sha256TextExpo(`peer-witness|${log.id}|${new Date().toISOString()}`);
        await attachPeerWitness(getDriver(), log.id, `witness://${log.id}`, witnessHash, expoSha256);
        await reload();
      } finally {
        setWitnessBusyId(null);
      }
    },
    [reload],
  );

  const saveSettlement = useCallback(async () => {
    if (!profile || deals.length === 0) return;
    const amt = parseFloat(settleAmt);
    if (!Number.isFinite(amt) || amt <= 0) return;
    await recordSettlement(getDriver(), {
      id: await randomUuid(),
      profile_id: profile.id,
      deal_id: deals[0].id,
      amount: amt,
      mode: settleMode,
      upi_ref: settleMode === 'UPI' && upiRef.trim() ? upiRef.trim() : undefined,
      received_at: new Date().toISOString(),
    });
    setSettleAmt('');
    setUpiRef('');
    await reload();
  }, [deals, profile, reload, settleAmt, settleMode, upiRef]);

  const dealById = new Map(deals.map((d) => [d.id, d]));

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <CivicHeader
        title={t(lang, 'my_days')}
        subtitle={`${logs.length} ${t(lang, 'bocw_progress')}`}
        rightLabel={`⚙ ${t(lang, 'settings_title')}`}
        onRightPress={() => router.push('/settings')}
      />
      <ScrollScreen>
        {/* Quick Cash / UPI Settlement Recorder */}
        {deals.length > 0 ? (
          <Card accentColor={COLORS.green}>
            <Text style={s.sectionTitle}>भुगतान दर्ज करें / Log Payment Received</Text>
            <View style={s.row}>
              <TextInput
                style={[s.input, { flex: 1 }]}
                placeholder="₹ Amount"
                keyboardType="numeric"
                value={settleAmt}
                onChangeText={setSettleAmt}
              />
              <BigButton
                label={settleMode}
                variant="slate"
                height={50}
                style={{ width: 96 }}
                onPress={() => setSettleMode((m) => (m === 'UPI' ? 'CASH' : 'UPI'))}
              />
            </View>
            {settleMode === 'UPI' ? (
              <TextInput
                style={[s.input, { marginTop: 8 }]}
                placeholder="UPI Ref / UTR (optional)"
                value={upiRef}
                onChangeText={setUpiRef}
              />
            ) : null}
            <View style={{ height: 10 }} />
            <BigButton label="✔ Save Payment" variant="green" height={52} onPress={() => saveSettlement().catch(() => {})} />
          </Card>
        ) : null}

        {/* Chronological Daily Logs */}
        {loading ? (
          <>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </>
        ) : logs.length === 0 ? (
          <Card>
            <Text style={s.empty}>No shifts logged yet. Use the big mic on Home to check in.</Text>
          </Card>
        ) : (
          logs.map((log) => {
            const tierColor = TIER_COLORS[log.verification_tier] ?? TIER_COLORS.SELF_LOGGED;
            const d = dealById.get(log.deal_id);
            return (
              <Card
                key={log.id}
                accentColor={tierColor.fg}
                style={log.mismatch_flag === 1 ? { borderColor: COLORS.crimson } : undefined}
              >
                <View style={s.headerRow}>
                  <Text style={s.dateText}>{log.work_date}</Text>
                  <Pill fg={tierColor.fg} bg={tierColor.bg} text={log.verification_tier.replace(/_/g, ' ')} />
                </View>
                <Text style={s.siteSub}>{d ? `${d.site_name} · ${d.contractor_name}` : log.deal_id}</Text>
                <View style={s.metricsRow}>
                  <Text style={s.metric}>{`${log.spoken_hours}h${log.overtime_hours ? ` +${log.overtime_hours} OT` : ''}`}</Text>
                  <Text style={s.metric}>{`GPS: ${log.geofence_mins ?? '—'}m`}</Text>
                  <Text style={s.metricGreen}>{`+₹${log.net_earned}`}</Text>
                  <Text style={s.metricAmber}>{`Kharchi ₹${log.kharchi_amount}`}</Text>
                </View>
                <View style={s.badgeRow}>
                  <Pill fg={COLORS.slate} bg={COLORS.slateSoft} text={`Review: ${log.contractor_review_status}`} />
                  {log.server_receipt_at ? <Pill fg={COLORS.green} bg={COLORS.greenSoft} text="🔒 Server Receipt" /> : null}
                  {log.peer_witness_sha256 ? <Pill fg={COLORS.green} bg={COLORS.greenSoft} text="👥 Witness Attached" /> : null}
                </View>

                {log.kharchi_source === 'CONTRACTOR' && log.kharchi_confirmed === 0 ? (
                  <View style={s.actionRow}>
                    <BigButton
                      label={`✔ Confirm ₹${log.kharchi_amount}`}
                      variant="green"
                      height={48}
                      style={{ flex: 1 }}
                      onPress={() => setKharchiConfirmation(getDriver(), log.id, true, new Date().toISOString()).then(reload)}
                    />
                    <BigButton
                      label="✖ Dispute"
                      variant="crimson"
                      height={48}
                      style={{ flex: 1 }}
                      onPress={() => setKharchiConfirmation(getDriver(), log.id, false, new Date().toISOString()).then(reload)}
                    />
                  </View>
                ) : null}

                {!log.peer_witness_sha256 ? (
                  <View style={{ marginTop: 10 }}>
                    <BigButton
                      label={witnessBusyId === log.id ? 'Attaching…' : '👥 Add 2-Sec Co-Worker Witness'}
                      variant="ink"
                      height={48}
                      disabled={witnessBusyId === log.id}
                      onPress={() => addPeerWitness(log).catch(() => {})}
                    />
                  </View>
                ) : null}
              </Card>
            );
          })
        )}

        {/* Recent Settlements */}
        {settlements.length > 0 ? (
          <Card>
            <Text style={s.sectionTitle}>Recent Payments Received ({settlements.length})</Text>
            {settlements.map((st) => (
              <View key={st.id} style={s.settleRow}>
                <Text style={s.settleText}>{`${st.received_at.slice(0, 10)} · ${st.mode}${st.upi_ref ? ` (${st.upi_ref})` : ''}`}</Text>
                <Text style={s.metricGreen}>{`₹${st.amount}`}</Text>
              </View>
            ))}
          </Card>
        ) : null}
      </ScrollScreen>

      <BottomTabBar
        tabs={[
          { key: 'home', label: 'Home', icon: '🎙', active: false, onPress: () => router.replace('/') },
          { key: 'days', label: t(lang, 'my_days'), icon: '📅', active: true, onPress: () => {} },
          { key: 'report', label: t(lang, 'report_tab'), icon: '📄', active: false, onPress: () => router.replace('/officer-report') },
        ]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  sectionTitle: { fontSize: 15, fontWeight: '900', color: COLORS.ink, marginBottom: 8 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { borderWidth: 2, borderColor: COLORS.border, borderRadius: 12, padding: 10, fontSize: 16, color: COLORS.ink, backgroundColor: '#FFF' },
  empty: { fontSize: 15, color: COLORS.slate, fontWeight: '600' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  dateText: { fontSize: 17, fontWeight: '900', color: COLORS.ink },
  siteSub: { fontSize: 13, color: COLORS.slate, fontWeight: '700', marginTop: 4 },
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  metric: { fontSize: 14, fontWeight: '800', color: COLORS.ink },
  metricGreen: { fontSize: 14, fontWeight: '900', color: COLORS.green },
  metricAmber: { fontSize: 14, fontWeight: '800', color: COLORS.amberDark },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  settleRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderTopWidth: 1, borderColor: COLORS.border },
  settleText: { fontSize: 14, color: COLORS.ink, fontWeight: '700' },
});

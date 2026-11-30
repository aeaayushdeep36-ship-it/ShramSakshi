import { useCallback, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useApp } from '@/src/state/appContext';
import { t } from '@/src/i18n';
import { CivicHeader } from '@/src/ui/CivicHeader';
import { SkeletonCard } from '@/src/ui/Skeleton';
import { ScrollScreen, Card, BigButton, Pill, BottomTabBar } from '@/src/ui/blocks';
import { COLORS, TIER_COLORS } from '@/src/ui/theme';
import { expoSha256, getDriver } from '@/src/db/appDb';
import {
  acknowledgeDeal,
  listAllDeals,
  listAllSettlements,
  listContractorMismatchAlerts,
  listContractorSafeLogs,
  listPendingDealAcks,
  recordContractorKharchi,
  resolveUncontested,
  setContractorReview,
  type ContractorSafeLogRow,
  type DealRow,
  type PendingDealAckRow,
} from '@/src/db/repository';
import { localDateStr } from '@/src/engine/util';

/**
 * Contractor Tab 1 — Site Today (DASHBOARD_SPEC §3.1):
 * Strictly 4 core elements:
 *  1. Today's Site Headcount (Form IX)
 *  2. Pending Approvals & Amber GPS Mismatch Queue (Approve ✓ / Flag ! — append-only, 48h auto-resolve)
 *  3. Weekly Payout & Kharchi Liability + Quick Contractor Kharchi Entry (triggers worker confirm)
 *  4. 1-Tap Statutory Export shortcut
 *
 * DPDP Privacy Firewall enforced via `listContractorSafeLogs()`: zero raw GPS,
 * zero private transcripts, zero worker audio clips, zero other-site totals.
 */
export default function ContractorScreen() {
  const router = useRouter();
  const { lang, profile, workerConfigured, workerClient } = useApp();
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [pendingAcks, setPendingAcks] = useState<PendingDealAckRow[]>([]);
  const [selectedDealId, setSelectedDealId] = useState<string | undefined>(undefined);
  const [logs, setLogs] = useState<ContractorSafeLogRow[]>([]);
  const [mismatchAlerts, setMismatchAlerts] = useState<ContractorSafeLogRow[]>([]);
  const [settledTotal, setSettledTotal] = useState(0);
  const [kharchiInput, setKharchiInput] = useState('');
  const [kharchiNotice, setKharchiNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    const drv = getDriver();
    await resolveUncontested(drv, new Date().toISOString()).catch(() => {});
    const [allDeals, ackRows] = await Promise.all([listAllDeals(drv), listPendingDealAcks(drv)]);
    setDeals(allDeals);
    setPendingAcks(ackRows);
    const activeId = selectedDealId ?? allDeals[0]?.id;
    if (!selectedDealId && activeId) setSelectedDealId(activeId);
    const [safeLogs, alerts, settlements] = await Promise.all([
      listContractorSafeLogs(drv, activeId),
      listContractorMismatchAlerts(drv, activeId),
      listAllSettlements(drv, activeId),
    ]);
    setLogs(safeLogs);
    setMismatchAlerts(alerts);
    setSettledTotal(settlements.reduce((acc, s) => acc + s.amount, 0));
    setLoading(false);
  }, [selectedDealId]);

  useFocusEffect(
    useCallback(() => {
      reload().catch(() => {});
    }, [reload]),
  );

  const handleDealAck = useCallback(
    async (dealId: string, status: 'ACCEPTED' | 'DECLINED') => {
      const nowIso = new Date().toISOString();
      await acknowledgeDeal(getDriver(), dealId, status, nowIso);
      if (workerConfigured) {
        workerClient.ackDealRemote(dealId, status, nowIso).catch(() => false);
      }
      await reload();
    },
    [reload, workerClient, workerConfigured],
  );

  const reviewEntry = useCallback(
    async (logId: string, status: 'APPROVED' | 'FLAGGED') => {
      await setContractorReview(getDriver(), logId, status, new Date().toISOString());
      await reload();
    },
    [reload],
  );

  const logKharchiForLatest = useCallback(async () => {
    const amt = parseFloat(kharchiInput);
    if (!Number.isFinite(amt) || amt <= 0 || logs.length === 0) return;
    await recordContractorKharchi(getDriver(), logs[0].id, amt, expoSha256);
    setKharchiInput('');
    setKharchiNotice(`₹${amt} logged — waiting for worker confirmation.`);
    await reload();
  }, [kharchiInput, logs, reload]);

  const today = localDateStr(new Date());
  const todayLogs = logs.filter((l) => l.work_date === today);
  const pendingCheckouts = todayLogs.filter((l) => !l.checkout_at).length;

  const grossEarned = logs.reduce((acc, l) => acc + l.net_earned, 0);
  const confirmedKharchi = logs.reduce((acc, l) => acc + (l.kharchi_confirmed === 1 ? l.kharchi_amount : 0), 0);
  const netPayable = Math.max(0, grossEarned - confirmedKharchi - settledTotal);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <CivicHeader
        title={t(lang, 'role_contractor')}
        subtitle={`${profile?.name ?? 'Thekedar'} · Site Today`}
        rightLabel={`⚙ ${t(lang, 'settings_title')}`}
        onRightPress={() => router.push('/settings')}
      />
      <ScrollScreen>
        {/* Day-1 Worker Deal Acknowledgment Cards (Fix 3) */}
        {pendingAcks.map((ack) => (
          <Card key={ack.id} accentColor={COLORS.amber} style={{ borderColor: COLORS.amber }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 }}>
              {ack.worker_photo_uri ? (
                <Image source={{ uri: ack.worker_photo_uri }} style={{ width: 48, height: 48, borderRadius: 24 }} />
              ) : null}
              <View style={{ flex: 1 }}>
                <Text style={s.label}>New Worker Deal Acknowledgment</Text>
                <Text style={s.qTitle}>{`${ack.worker_name} (${ack.worker_trade ?? 'Worker'})`}</Text>
                <Text style={s.sub}>{`${ack.site_name} · ₹${ack.daily_rate}/day · OT ₹${ack.overtime_rate}/hr`}</Text>
              </View>
            </View>
            <View style={s.qBtns}>
              <BigButton label="✔ Accept Worker" variant="green" height={50} style={{ flex: 1 }} onPress={() => handleDealAck(ack.id, 'ACCEPTED').catch(() => {})} />
              <BigButton label="✖ Decline" variant="crimson" height={50} style={{ flex: 1 }} onPress={() => handleDealAck(ack.id, 'DECLINED').catch(() => {})} />
            </View>
          </Card>
        ))}

        {/* Site selector chips (if multiple sites) */}
        {deals.length > 1 ? (
          <View style={s.chipRow}>
            {deals.map((d) => (
              <Pressable
                key={d.id}
                onPress={() => setSelectedDealId(d.id)}
                style={[s.chip, selectedDealId === d.id && { backgroundColor: COLORS.civicIndigo, borderColor: COLORS.civicIndigo }]}
              >
                <Text style={[s.chipText, selectedDealId === d.id && { color: '#FFF' }]}>{d.site_name}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {loading ? (
          <>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </>
        ) : (
          <>
            {/* 1 — Today's Site Headcount Card (Form IX) */}
            <Card accentColor={COLORS.civicIndigo}>
              <Text style={s.label}>1. Today&apos;s Site Headcount (Form IX)</Text>
              <View style={s.statRow}>
                <View>
                  <Text style={s.bigNum}>{todayLogs.length}</Text>
                  <Text style={s.sub}>Checked In Today</Text>
                </View>
                <View>
                  <Text style={s.bigNumAmber}>{pendingCheckouts}</Text>
                  <Text style={s.sub}>Pending Check-Out</Text>
                </View>
                <View>
                  <Text style={s.bigNum}>{logs.length}</Text>
                  <Text style={s.sub}>Total Site Shifts</Text>
                </View>
              </View>
            </Card>

            {/* 2 — Mismatch-Only Alert Queue (Fix 4 — zero notification fatigue) */}
            <Card accentColor={mismatchAlerts.length > 0 ? COLORS.crimson : COLORS.green}>
              <Text style={s.label}>2. Mismatch &amp; Dispute Alerts</Text>
              {mismatchAlerts.length === 0 ? (
                <View style={{ marginTop: 8 }}>
                  <Pill fg={COLORS.green} bg={COLORS.greenSoft} text="✔ All shifts verified normally — 0 alerts" />
                </View>
              ) : (
                mismatchAlerts.slice(0, 6).map((item) => {
                  const tc = TIER_COLORS[item.verification_tier] ?? TIER_COLORS.SELF_LOGGED;
              return (
                <View key={item.id} style={[s.queueItem, item.mismatch_flag === 1 && { borderColor: COLORS.crimson }]}>
                  <View style={s.qTop}>
                    <Text style={s.qTitle}>{`${item.worker_name} · ${item.work_date}`}</Text>
                    <Pill fg={tc.fg} bg={tc.bg} text={item.verification_tier.replace(/_/g, ' ')} />
                  </View>
                  <Text style={s.qMeta}>
                    {`Claimed: ${item.spoken_hours}h${item.overtime_hours ? ` +${item.overtime_hours} OT` : ''} · Site GPS Duration: ${item.geofence_mins ?? '—'}m · Kharchi: ₹${item.kharchi_amount}`}
                  </Text>
                  <View style={s.qBtns}>
                    <BigButton
                      label="✔ Approve"
                      variant="green"
                      height={46}
                      style={{ flex: 1 }}
                      onPress={() => reviewEntry(item.id, 'APPROVED').catch(() => {})}
                    />
                    <BigButton
                      label="⚠ Flag"
                      variant="crimson"
                      height={46}
                      style={{ flex: 1 }}
                      onPress={() => reviewEntry(item.id, 'FLAGGED').catch(() => {})}
                    />
                  </View>
                </View>
              );
            })
          )}
        </Card>

        {/* 3 — Weekly Payout & Kharchi Liability Card */}
        <Card>
          <Text style={s.label}>3. Payout &amp; Kharchi Liability (Form IV)</Text>
          <View style={s.kv}><Text style={s.k}>Gross Accrued Wages</Text><Text style={s.v}>₹{grossEarned.toLocaleString('en-IN')}</Text></View>
          <View style={s.kv}><Text style={s.k}>Confirmed Kharchi</Text><Text style={s.v}>-₹{confirmedKharchi.toLocaleString('en-IN')}</Text></View>
          <View style={s.kv}><Text style={s.k}>Settled (Cash/UPI)</Text><Text style={s.v}>-₹{settledTotal.toLocaleString('en-IN')}</Text></View>
          <View style={s.kv}><Text style={s.kBold}>Net Cash / UPI Due</Text><Text style={s.vDue}>₹{netPayable.toLocaleString('en-IN')}</Text></View>

          <Text style={[s.sub, { marginTop: 10 }]}>Give Kharchi (triggers worker confirmation):</Text>
          <View style={s.kharchiRow}>
            <TextInput
              style={[s.input, { flex: 1 }]}
              placeholder="₹ Amount (e.g. 500)"
              keyboardType="numeric"
              value={kharchiInput}
              onChangeText={setKharchiInput}
            />
            <BigButton label="Send" variant="amber" height={48} style={{ width: 96 }} onPress={() => logKharchiForLatest().catch(() => {})} />
          </View>
          {kharchiNotice ? <Text style={s.notice}>{kharchiNotice}</Text> : null}
        </Card>

        {/* 4 — 1-Tap Compliance Export Shortcut */}
        <BigButton label="📋 Export Form IX / Form IV / Form XVI" variant="indigo" height={56} onPress={() => router.push('/compliance' as never)} />
          </>
        )}
      </ScrollScreen>

      <BottomTabBar
        tabs={[
          { key: 'site', label: 'Site Today', icon: '🏗', active: true, onPress: () => {} },
          { key: 'crew', label: 'Crew (Toli)', icon: '👷', active: false, onPress: () => router.replace('/crew-roster' as never) },
          { key: 'compliance', label: 'Registers', icon: '📋', active: false, onPress: () => router.replace('/compliance' as never) },
        ]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  gear: { fontSize: 14, fontWeight: '800', color: COLORS.ink },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 2, borderColor: COLORS.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#FFF' },
  chipText: { fontSize: 13, fontWeight: '800', color: COLORS.ink },
  label: { fontSize: 15, fontWeight: '900', color: COLORS.ink, marginBottom: 8 },
  statRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  bigNum: { fontSize: 30, fontWeight: '900', color: COLORS.ink },
  bigNumAmber: { fontSize: 30, fontWeight: '900', color: COLORS.amberDark },
  sub: { fontSize: 12, fontWeight: '700', color: COLORS.slate },
  empty: { fontSize: 14, color: COLORS.slate, fontWeight: '600' },
  queueItem: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, padding: 10, marginTop: 8, gap: 6, backgroundColor: COLORS.canvas },
  qTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  qTitle: { fontSize: 14, fontWeight: '900', color: COLORS.ink, flex: 1 },
  qMeta: { fontSize: 13, color: COLORS.slate, fontWeight: '700' },
  qBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5, borderBottomWidth: 1, borderColor: COLORS.border },
  k: { fontSize: 14, color: COLORS.slate, fontWeight: '700' },
  v: { fontSize: 14, color: COLORS.ink, fontWeight: '800' },
  kBold: { fontSize: 15, color: COLORS.ink, fontWeight: '900' },
  vDue: { fontSize: 18, color: COLORS.crimson, fontWeight: '900' },
  kharchiRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  input: { borderWidth: 2, borderColor: COLORS.border, borderRadius: 12, padding: 10, fontSize: 16, color: COLORS.ink, backgroundColor: '#FFF' },
  notice: { fontSize: 13, color: COLORS.teal, fontWeight: '800', marginTop: 6 },
});

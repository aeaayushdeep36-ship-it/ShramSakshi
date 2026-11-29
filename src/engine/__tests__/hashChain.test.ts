import { auditChain, buildLogPayload, computeEntryHash, GENESIS, type ChainEntry } from '../hashChain';
import { canonicalJson } from '../canonicalJson';
import { sha256Text } from '../crypto/sha256';
import { createReceiptData, generateSigningKeyPair, signReceipt, verifyReceipt } from '../receipts';

function makeDay(i: number, kharchi = 0) {
  const day = `2026-11-${String(i + 1).padStart(2, '0')}`;
  return {
    deal_id: 'deal-1',
    work_date: day,
    checkin_at: `${day}T09:00:00.000Z`,
    checkout_at: `${day}T17:00:00.000Z`,
    spoken_hours: 8,
    geofence_mins: 480,
    half_day: 0,
    overtime_hours: 0,
    kharchi_amount: kharchi,
    verification_tier: 'GEOFENCE_VERIFIED',
    mismatch_flag: 0,
    net_earned: 500,
    raw_transcript: `din ${i + 1}`,
  };
}

async function chainN(days: number[], kharchis: number[]): Promise<ChainEntry[]> {
  const entries: ChainEntry[] = [];
  let prev = GENESIS;
  for (let i = 0; i < days.length; i++) {
    const payload = buildLogPayload(makeDay(days[i], kharchis[i] ?? 0));
    const audio = `audio-sha-${i}`;
    const hash = await computeEntryHash(prev, payload, audio);
    entries.push({ seq: i + 1, prev_hash: prev, entry_hash: hash, payload, audio_sha256: audio });
    prev = hash;
  }
  return entries;
}

describe('Suite 1 (Python parity): hash-chain tamper detection', () => {
  test('5-day chained ledger passes intact', async () => {
    const entries = await chainN([1, 2, 3, 4, 5], [100, 200, 0, 50, 0]);
    const result = await auditChain(entries);
    expect(result.intact).toBe(true);
    expect(result.entries).toBe(5);
    expect(result.firstBrokenIndex).toBeNull();
  });

  test('altering Day 2 kharchi by Rs.100 is caught at index 1', async () => {
    const entries = await chainN([1, 2, 3, 4, 5], [100, 200, 0, 50, 0]);
    const tampered = entries.map((e) => ({ ...e, payload: { ...e.payload } }));
    tampered[1].payload.kharchi_amount = 300; // was 200
    const result = await auditChain(tampered);
    expect(result.intact).toBe(false);
    expect(result.firstBrokenIndex).toBe(1);
    expect(result.reason).toContain('index 1');
  });

  test('tampering a later entry reports the FIRST broken index', async () => {
    const entries = await chainN([1, 2, 3, 4, 5], [0, 0, 0, 0, 0]);
    const tampered = entries.map((e) => ({ ...e, payload: { ...e.payload } }));
    tampered[3].payload.overtime_hours = 99;
    const result = await auditChain(tampered);
    expect(result.firstBrokenIndex).toBe(3);
  });

  test('first entry seeds from GENESIS and links to the second', async () => {
    const entries = await chainN([1, 2], [0, 0]);
    expect(entries[0].prev_hash).toBe(GENESIS);
    expect(entries[1].prev_hash).toBe(entries[0].entry_hash);
  });

  test('empty chain audits intact', async () => {
    const result = await auditChain([]);
    expect(result.intact).toBe(true);
    expect(result.entries).toBe(0);
  });
});

describe('canonical JSON determinism', () => {
  test('key order does not affect serialization', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    expect(canonicalJson({ outer: { y: 1, x: 2 }, a: 3 })).toBe(canonicalJson({ a: 3, outer: { x: 2, y: 1 } }));
  });

  test('numbers are stable: money rounds to 2 decimals, integers stay integers', () => {
    expect(canonicalJson({ x: 300.0 })).toBe('{"x":300}');
    expect(canonicalJson({ x: 0.1 + 0.2 })).toBe('{"x":0.30}'); // 0.30000000000000004 -> "0.30"
    expect(canonicalJson({ x: -0 })).toBe('{"x":0}');
  });

  test('undefined dropped, null kept', () => {
    expect(canonicalJson({ z: null, a: undefined, b: 'hi' })).toBe('{"b":"hi","z":null}');
  });

  test('non-finite numbers throw instead of poisoning the chain', () => {
    expect(() => canonicalJson({ x: NaN })).toThrow(TypeError);
    expect(() => canonicalJson({ x: Infinity })).toThrow(TypeError);
  });

  test('identical payloads always produce identical hashes', async () => {
    const p = buildLogPayload(makeDay(0, 100));
    const h1 = await computeEntryHash(GENESIS, p, 'audio');
    const h2 = await computeEntryHash(GENESIS, p, 'audio');
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('SHA-256 primitive', () => {
  test('matches the known "abc" test vector', async () => {
    expect(await sha256Text('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('Suite (server receipts): neutral ECDSA P-256 timestamp', () => {
  test('sign + verify round-trips', async () => {
    const { publicKeyJwk, privateKey } = await generateSigningKeyPair();
    const data = createReceiptData('abc123hash', '2026-11-28T10:00:00.000Z');
    const sig = await signReceipt(data, privateKey);
    await expect(verifyReceipt(data, sig, publicKeyJwk)).resolves.toBe(true);
  });

  test('tampered entry_hash or timestamp fails verification', async () => {
    const { publicKeyJwk, privateKey } = await generateSigningKeyPair();
    const data = createReceiptData('abc123hash', '2026-11-28T10:00:00.000Z');
    const sig = await signReceipt(data, privateKey);
    await expect(
      verifyReceipt(createReceiptData('different-hash', data.server_receipt_at), sig, publicKeyJwk),
    ).resolves.toBe(false);
    await expect(
      verifyReceipt(createReceiptData(data.entry_hash, '2026-11-28T10:00:01.000Z'), sig, publicKeyJwk),
    ).resolves.toBe(false);
  });
});

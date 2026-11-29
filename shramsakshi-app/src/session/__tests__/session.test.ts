import {
  generateRecoveryCode,
  normalizeRecoveryCode,
  hashRecoveryCode,
  matchRecoveryCode,
  setActiveProfileId,
  getActiveProfileId,
  clearSession,
  RECOVERY_LENGTH,
  RECOVERY_ALPHABET,
  type RandomIndex,
} from '../session';
import { memoryKv } from '../secureKv';

/** Deterministic LCG for reproducible codes. */
function lcg(seed: number): RandomIndex {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return (max: number) => {
    s = (s * 16807) % 2147483647;
    return Math.floor(((s - 1) / 2147483646) * max);
  };
}

describe('session persistence + recovery code', () => {
  test('codes are 12 chars from the unambiguous alphabet, dash-grouped', () => {
    const code = generateRecoveryCode(lcg(42));
    expect(normalizeRecoveryCode(code)).toHaveLength(RECOVERY_LENGTH);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    for (const ch of normalizeRecoveryCode(code)) {
      expect(RECOVERY_ALPHABET).toContain(ch);
    }
  });

  test('codes are practically unique across seeds', () => {
    const seen = new Set<string>();
    for (let i = 1; i <= 200; i++) seen.add(generateRecoveryCode(lcg(i)));
    expect(seen.size).toBe(200);
  });

  test('hash is stable and independent of formatting/case', async () => {
    const h1 = await hashRecoveryCode('ABCD-EFGH-JKLM');
    const h2 = await hashRecoveryCode('abcdefghjklm');
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });

  test('matchRecoveryCode finds the right profile; wrong code returns null', async () => {
    const codeA = generateRecoveryCode(lcg(7));
    const codeB = generateRecoveryCode(lcg(8));
    const profiles = [
      { id: 'p1', recovery_code_hash: await hashRecoveryCode(codeA) },
      { id: 'p2', recovery_code_hash: await hashRecoveryCode(codeB) },
    ];
    await expect(matchRecoveryCode(profiles, codeB)).resolves.toBe('p2');
    await expect(matchRecoveryCode(profiles, 'ZZZZZZZZZZZZ')).resolves.toBeNull();
    await expect(matchRecoveryCode(profiles, 'short')).resolves.toBeNull();
  });

  test('active profile id round-trips through the secure KV', async () => {
    const kv = memoryKv();
    expect(await getActiveProfileId(kv)).toBeNull();
    await setActiveProfileId(kv, 'p1');
    expect(await getActiveProfileId(kv)).toBe('p1');
    await clearSession(kv);
    expect(await getActiveProfileId(kv)).toBeNull();
  });
});

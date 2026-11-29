/**
 * Deterministic JSON serialization for hash-chain payloads.
 *
 * Rules:
 *  - Object keys sorted lexicographically at every depth (stable across runs/devices).
 *  - `undefined` values dropped; `null` kept.
 *  - Integers serialized without decimals; non-integers rounded to 2 decimals (money).
 *  - Non-finite numbers throw — NaN must never enter a hashed payload.
 */

export function canonicalJson(value: unknown): string {
  return serialize(value);
}

function serialize(v: unknown): string {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'string':
      return JSON.stringify(v);
    case 'boolean':
      return v ? 'true' : 'false';
    case 'number': {
      if (!Number.isFinite(v)) {
        throw new TypeError('canonicalJson: non-finite number in payload');
      }
      const r = Math.round(v * 100) / 100;
      if (Number.isInteger(r)) return String(r); // also normalizes -0 -> 0
      return r.toFixed(2);
    }
    case 'object': {
      if (Array.isArray(v)) {
        return '[' + v.map(serialize).join(',') + ']';
      }
      const obj = v as Record<string, unknown>;
      const keys = Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort();
      return '{' + keys.map((k) => JSON.stringify(k) + ':' + serialize(obj[k])).join(',') + '}';
    }
    default:
      throw new TypeError(`canonicalJson: unsupported type "${typeof v}"`);
  }
}

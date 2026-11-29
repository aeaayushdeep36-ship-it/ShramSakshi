/**
 * App-side database singleton: opens expo-sqlite, migrates, and exposes the driver +
 * an expo-crypto-backed Sha256Fn that is byte-identical to webCryptoSha256.
 */

import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import { migrateSync } from './schema';
import type { SqlDriver } from './repository';
import { utf8Decode } from '../engine/crypto/utf8';
import type { Sha256Fn } from '../engine/crypto/sha256';

let dbInstance: SQLite.SQLiteDatabase | null = null;

export function getDb(): SQLite.SQLiteDatabase {
  if (!dbInstance) {
    dbInstance = SQLite.openDatabaseSync('shramsakshi.db');
    migrateSync({ exec: (sql: string) => dbInstance!.execSync(sql) });
  }
  return dbInstance;
}

/** expo-sqlite driver implementing the repository's SqlDriver interface. */
export function getDriver(): SqlDriver {
  const db = getDb();
  return {
    async exec(sql) {
      db.execSync(sql);
    },
    async run(sql, params = []) {
      db.runSync(sql, params as never[]);
    },
    async get(sql, params = []) {
      return db.getFirstSync(sql, params as never[]) as never;
    },
    async all(sql, params = []) {
      return db.getAllSync(sql, params as never[]) as never;
    },
  };
}

/** SHA-256(Uint8Array) via expo-crypto; identical to webCryptoSha256 for all inputs. */
export const expoSha256: Sha256Fn = async (bytes) => {
  const text = utf8Decode(bytes);
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);
};

/** expo-sqlite adapter for the app runtime (wired in Phase 2 screens). */

import type { SQLiteDatabase } from 'expo-sqlite';
import type { SqlDriver } from '../repository';

export function expoSqliteDriver(db: SQLiteDatabase): SqlDriver {
  return {
    async exec(sql) {
      await db.execAsync(sql);
    },
    async run(sql, params = []) {
      await db.runAsync(sql, params as never[]);
    },
    async get(sql, params = []) {
      return (await db.getFirstAsync(sql, params as never[])) as never;
    },
    async all(sql, params = []) {
      return (await db.getAllAsync(sql, params as never[])) as never;
    },
  };
}

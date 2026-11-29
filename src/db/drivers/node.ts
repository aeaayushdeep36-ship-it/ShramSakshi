/** node:sqlite adapter for tests and local tooling (Node >= 22.5). */

import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver } from '../repository';

export function nodeSqliteDriver(db: DatabaseSync): SqlDriver {
  return {
    async exec(sql) {
      db.exec(sql);
    },
    async run(sql, params = []) {
      db.prepare(sql).run(...(params as never[]));
    },
    async get(sql, params = []) {
      return db.prepare(sql).get(...(params as never[])) as never;
    },
    async all(sql, params = []) {
      return db.prepare(sql).all(...(params as never[])) as never;
    },
  };
}

export function createInMemoryDb(): DatabaseSync {
  return new DatabaseSync(':memory:');
}

/** App-wide session context: language, active profile, DB driver, and Phase-4 Worker client. */

import { createContext, useContext } from 'react';
import type { SqlDriver } from '../db/repository';
import type { LanguageCode } from '../i18n';
import type { SecureKv } from '../session/secureKv';
import type { WorkerClient } from '../voice/workerClient';

export interface ProfileRow {
  id: string;
  role: 'WORKER' | 'CONTRACTOR';
  name: string;
  trade: string | null;
  language: string;
  phone: string | null;
  voice_mode: number;
  recovery_code_hash: string | null;
  created_at: string;
}

export interface AppContextValue {
  ready: boolean;
  lang: LanguageCode;
  setLang: (code: LanguageCode) => Promise<void>;
  profile: ProfileRow | null;
  reloadProfile: () => Promise<void>;
  driver: SqlDriver;
  kv: SecureKv;
  workerUrl: string;
  setWorkerUrl: (url: string) => Promise<void>;
  workerConfigured: boolean;
  workerClient: WorkerClient;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppContext.Provider');
  return ctx;
}

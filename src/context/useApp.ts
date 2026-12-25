import { createContext, useContext } from 'react';
import type { getT } from '../i18n/translations';
import type { AuthSession, HealthStatus } from '../services/syncService';
import type { AppSettings, LanguageCode, UserAccount } from '../types/domain';

export interface AppContextValue {
  ready: boolean;
  isAuthenticated: boolean;
  settings: AppSettings;
  users: UserAccount[];
  currentUser: UserAccount;
  lang: LanguageCode;
  setLanguage: (lang: LanguageCode) => Promise<void>;
  t: ReturnType<typeof getT>;
  isOnline: boolean;
  canInstall: boolean;
  triggerInstall: () => Promise<void>;
  neonHealth: HealthStatus;
  /** This device works with the cloud database, even while it is offline */
  cloudMode: boolean;
  cloudSession: AuthSession | null;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  signIn: (identifier: string, pin: string) => Promise<void>;
  signOut: () => Promise<void>;
  changePin: (newPin: string) => Promise<void>;
  syncNow: () => Promise<void>;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

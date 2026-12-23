import { createContext, useContext } from 'react';
import type { getT } from '../i18n/translations';
import type { AuthSession, HealthStatus } from '../services/syncService';
import type { AppSettings, LanguageCode, UserAccount } from '../types/domain';

export interface AppContextValue {
  ready: boolean;
  settings: AppSettings;
  users: UserAccount[];
  currentUser: UserAccount;
  setCurrentUserId: (id: string) => void;
  lang: LanguageCode;
  setLanguage: (lang: LanguageCode) => Promise<void>;
  t: ReturnType<typeof getT>;
  isOnline: boolean;
  canInstall: boolean;
  triggerInstall: () => Promise<void>;
  neonHealth: HealthStatus;
  cloudSession: AuthSession | null;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  signInNeon: (identifier: string, pin: string) => Promise<void>;
  signOutNeon: () => void;
  syncNow: () => Promise<void>;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

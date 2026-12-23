import React, { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { seedDatabaseIfEmpty } from '../db/seed';
import { getT } from '../i18n/translations';
import { tiffinRepository } from '../repositories/tiffinRepository';
import {
  type AuthSession,
  checkNeonHealth,
  getSavedSession,
  type HealthStatus,
  loginToNeon,
  saveSession,
  syncWithNeon,
} from '../services/syncService';
import type { AppSettings, LanguageCode, UserAccount } from '../types/domain';
import { AppContext } from './useApp';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  createdAt: '',
  updatedAt: '',
  businessName: "Aunty's Home Tiffin",
  adminName: 'Hansaben (Aunty)',
  adminPhone: '',
  upiId: '',
  billingUnit: 'bhakri',
  weekStartDay: 1,
  language: 'en',
  activeMealTypes: ['breakfast', 'lunch', 'dinner'],
  currencySymbol: '₹',
};

const DEFAULT_USER: UserAccount = {
  id: 'loading-admin',
  createdAt: '',
  updatedAt: '',
  name: 'Hansaben (Aunty)',
  phone: '',
  role: 'admin',
  isActive: true,
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string>(() => {
    return localStorage.getItem('tiffin_active_user_id') ?? '';
  });
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [neonHealth, setNeonHealth] = useState<HealthStatus>({
    ok: true,
    mode: 'local_only',
    databaseConnected: false,
  });
  const [cloudSession, setCloudSession] = useState<AuthSession | null>(() => getSavedSession());
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const syncNow = useCallback(async () => {
    if (!navigator.onLine) return;
    if (!getSavedSession()) return;
    setIsSyncing(true);
    setSyncError(null);
    try {
      const res = await syncWithNeon();
      setLastSyncedAt(res.syncedAt);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      setSyncError(msg);
      if (msg.includes('Session expired')) {
        setCloudSession(null);
      }
    } finally {
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    seedDatabaseIfEmpty().then(async () => {
      setReady(true);
      const health = await checkNeonHealth();
      setNeonHealth(health);
      if (health.databaseConnected && getSavedSession()) {
        await syncNow();
      }
    });
  }, [syncNow]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (neonHealth.databaseConnected && getSavedSession()) {
        syncNow();
      }
    };
    const onOffline = () => setIsOnline(false);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, [neonHealth.databaseConnected, syncNow]);

  const dbSettings = useLiveQuery(() => db.settings.get('default'), []);
  const dbUsers = useLiveQuery(() => db.users.toArray(), []) ?? [];

  const settings = dbSettings ?? DEFAULT_SETTINGS;
  const activeUsers = dbUsers.filter((u) => u.isActive);

  const currentUser =
    (cloudSession &&
      (activeUsers.find((u) => u.id === cloudSession.user.id) ?? cloudSession.user)) ||
    activeUsers.find((u) => u.id === selectedUserId) ||
    activeUsers.find((u) => u.role === 'admin') ||
    activeUsers[0] ||
    DEFAULT_USER;

  const setCurrentUserId = (id: string) => {
    setSelectedUserId(id);
    localStorage.setItem('tiffin_active_user_id', id);
  };

  const setLanguage = async (lang: LanguageCode) => {
    await tiffinRepository.updateSettings({ language: lang });
  };

  const triggerInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const signInNeon = async (identifier: string, pin: string) => {
    const session = await loginToNeon(identifier, pin);
    setCloudSession(session);
    setSelectedUserId(session.user.id);
    localStorage.setItem('tiffin_active_user_id', session.user.id);
    await syncNow();
  };

  const signOutNeon = () => {
    saveSession(null);
    setCloudSession(null);
  };

  return (
    <AppContext.Provider
      value={{
        ready,
        settings,
        users: activeUsers,
        currentUser,
        setCurrentUserId,
        lang: settings.language,
        setLanguage,
        t: getT(settings.language),
        isOnline,
        canInstall: Boolean(installPrompt),
        triggerInstall,
        neonHealth,
        cloudSession,
        isSyncing,
        lastSyncedAt,
        syncError,
        signInNeon,
        signOutNeon,
        syncNow,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

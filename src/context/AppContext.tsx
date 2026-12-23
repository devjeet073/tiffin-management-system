import React, { useCallback, useEffect, useRef, useState } from 'react';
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

const LOCAL_AUTH_KEY = 'tiffin_local_auth_user_id';
const LOCAL_PINS_KEY = 'tiffin_local_pins_v1';

const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  createdAt: '',
  updatedAt: '',
  businessName: "Aunty's Home Tiffin",
  adminName: 'Hansaben (Aunty)',
  adminPhone: '',
  upiId: '',
  billingUnit: 'bhakri',
  bhakriPrice: 25,
  tiffinPrice: 85,
  weekStartDay: 1,
  language: 'en',
  activeMealTypes: ['breakfast', 'lunch', 'dinner'],
  currencySymbol: '₹',
};

const DEFAULT_USER: UserAccount = {
  id: 'guest',
  createdAt: '',
  updatedAt: '',
  name: 'Guest',
  phone: '',
  role: 'admin',
  isActive: false,
};

function getLocalPins(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_PINS_KEY) || '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [localAuthUserId, setLocalAuthUserId] = useState<string>(
    () => localStorage.getItem(LOCAL_AUTH_KEY) ?? ''
  );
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
  const syncTimerRef = useRef<number | null>(null);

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
      const health = await checkNeonHealth();
      setNeonHealth(health);
      if (health.databaseConnected && getSavedSession()) {
        await syncNow();
      }
      setReady(true);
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
    const onDataChanged = () => {
      if (!neonHealth.databaseConnected || !getSavedSession() || !navigator.onLine) return;
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = window.setTimeout(() => {
        syncNow();
      }, 600);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('tiffin-data-changed', onDataChanged);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('tiffin-data-changed', onDataChanged);
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, [neonHealth.databaseConnected, syncNow]);

  const dbSettings = useLiveQuery(() => db.settings.get('default'), []);
  const dbUsers = useLiveQuery(() => db.users.toArray(), []) ?? [];

  const settings = dbSettings ?? DEFAULT_SETTINGS;
  const activeUsers = dbUsers.filter((u) => u.isActive);

  const cloudUser = cloudSession
    ? activeUsers.find((u) => u.id === cloudSession.user.id) ?? cloudSession.user
    : null;
  const localUser = !neonHealth.databaseConnected && localAuthUserId
    ? activeUsers.find((u) => u.id === localAuthUserId) ?? null
    : null;

  const authenticatedUser = neonHealth.databaseConnected ? cloudUser : localUser;
  const isAuthenticated = Boolean(authenticatedUser);
  const currentUser = authenticatedUser ?? DEFAULT_USER;

  const setLanguage = async (lang: LanguageCode) => {
    await tiffinRepository.updateSettings({ language: lang });
  };

  const triggerInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const signIn = async (identifier: string, pin: string) => {
    const cleanId = identifier.trim().toLowerCase();
    const cleanPin = pin.trim();
    if (!cleanId || !cleanPin) {
      throw new Error('Name or phone and PIN are required.');
    }

    if (neonHealth.databaseConnected) {
      const session = await loginToNeon(identifier, pin);
      setCloudSession(session);
      await syncNow();
      return;
    }

    // Local-only IndexedDB login fallback
    const allUsers = await db.users.toArray();
    const digits = cleanId.replace(/[^0-9]/g, '');
    const last10 = digits.length >= 10 ? digits.slice(-10) : '';
    const match = allUsers.find((u) => {
      if (!u.isActive) return false;
      if (u.name.toLowerCase() === cleanId) return true;
      if (cleanId === 'admin' && u.role === 'admin') return true;
      const uDigits = (u.phone || '').replace(/[^0-9]/g, '');
      if (digits && uDigits === digits) return true;
      if (last10 && uDigits.endsWith(last10)) return true;
      return false;
    });

    if (!match) {
      throw new Error('Account not found.');
    }
    const pins = getLocalPins();
    const expectedPin = pins[match.id] ?? '1234';
    if (cleanPin !== expectedPin) {
      throw new Error('Invalid PIN.');
    }
    localStorage.setItem(LOCAL_AUTH_KEY, match.id);
    setLocalAuthUserId(match.id);
  };

  const signOut = () => {
    saveSession(null);
    setCloudSession(null);
    localStorage.removeItem(LOCAL_AUTH_KEY);
    setLocalAuthUserId('');
  };

  return (
    <AppContext.Provider
      value={{
        ready,
        isAuthenticated,
        settings,
        users: activeUsers,
        currentUser,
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
        signIn,
        signOut,
        syncNow,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

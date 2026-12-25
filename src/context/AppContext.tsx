import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { seedDatabaseIfEmpty } from '../db/seed';
import { getT } from '../i18n/translations';
import {
  type AuthSession,
  checkNeonHealth,
  claimLocalData,
  countUnsyncedRecords,
  eraseLocalData,
  getSavedSession,
  type HealthStatus,
  loginToNeon,
  rememberDataOwner,
  saveSession,
  setUserPinInNeon,
  syncWithNeon,
} from '../services/syncService';
import { turnPushOff } from '../push';
import type { AppSettings, LanguageCode, UserAccount } from '../types/domain';
import { minPinLength, pinProblem } from '../utils/pinRules';
import { AppContext } from './useApp';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const LOCAL_AUTH_KEY = 'tiffin_local_auth_user_id';
const LOCAL_PINS_KEY = 'tiffin_local_pins_v1';
const CLOUD_MODE_KEY = 'tiffin_cloud_mode_v1';
const LANGUAGE_KEY = 'tiffin_language_v1';
const REFRESH_INTERVAL_MS = 60_000;

function getSavedLanguage(): LanguageCode | null {
  const saved = localStorage.getItem(LANGUAGE_KEY);
  return saved === 'en' || saved === 'gu' ? saved : null;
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
  const runningSyncRef = useRef<Promise<void> | null>(null);
  const [cloudMode, setCloudMode] = useState(
    () => localStorage.getItem(CLOUD_MODE_KEY) === '1' || Boolean(getSavedSession())
  );
  const [language, setLanguageState] = useState<LanguageCode | null>(getSavedLanguage);

  const checkHealth = useCallback(async () => {
    const health = await checkNeonHealth();
    setNeonHealth(health);
    // Being offline says nothing about the setup, so only a real answer changes the mode
    if (health.reachable) {
      const isCloud = health.mode === 'neon';
      if (isCloud) localStorage.setItem(CLOUD_MODE_KEY, '1');
      else localStorage.removeItem(CLOUD_MODE_KEY);
      setCloudMode(isCloud);
    }
  }, []);

  const syncNow = useCallback((): Promise<void> => {
    if (runningSyncRef.current) return runningSyncRef.current;
    const run = async () => {
      const session = getSavedSession();
      if (!navigator.onLine || !session || session.mustChangePin) return;
      setIsSyncing(true);
      setSyncError(null);
      try {
        const res = await syncWithNeon();
        setLastSyncedAt(res.syncedAt);
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Sync failed');
        if (!getSavedSession()) setCloudSession(null);
      } finally {
        setIsSyncing(false);
      }
    };
    const running = run().finally(() => {
      runningSyncRef.current = null;
    });
    runningSyncRef.current = running;
    return running;
  }, []);

  const refresh = useCallback(async () => {
    await checkHealth();
    await syncNow();
  }, [checkHealth, syncNow]);

  useEffect(() => {
    rememberDataOwner();
    seedDatabaseIfEmpty()
      .then(refresh)
      .finally(() => setReady(true));
  }, [refresh]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void refresh();
    };
    const onOffline = () => setIsOnline(false);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onDataChanged = () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = window.setTimeout(async () => {
        // An edit made during a running sync is not part of it, so sync again afterwards
        await runningSyncRef.current;
        await syncNow();
      }, 600);
    };
    // Pick up changes from other phones while the app is on screen
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void syncNow();
    };
    const refreshTimer = window.setInterval(refreshIfVisible, REFRESH_INTERVAL_MS);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('tiffin-data-changed', onDataChanged);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(refreshTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('tiffin-data-changed', onDataChanged);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, [refresh, syncNow]);

  const dbSettings = useLiveQuery(() => db.settings.get('default'), []);
  const dbUsers = useLiveQuery(() => db.users.toArray(), []) ?? [];

  const settings = dbSettings ?? DEFAULT_SETTINGS;
  // Gujarati (with small English) unless this phone chose English only
  const lang = language ?? 'gu';
  const activeUsers = dbUsers.filter((u) => u.isActive);

  const cloudUser = cloudSession
    ? activeUsers.find((u) => u.id === cloudSession.user.id) ?? cloudSession.user
    : null;
  const localUser = !cloudMode && localAuthUserId
    ? activeUsers.find((u) => u.id === localAuthUserId) ?? null
    : null;

  const authenticatedUser = cloudMode ? cloudUser : localUser;
  const isAuthenticated = Boolean(authenticatedUser);
  const currentUser = authenticatedUser ?? DEFAULT_USER;

  const setLanguage = async (next: LanguageCode) => {
    localStorage.setItem(LANGUAGE_KEY, next);
    setLanguageState(next);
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

    if (cloudMode) {
      if (!navigator.onLine) throw new Error('Connect to the internet to sign in.');
      const session = await loginToNeon(identifier, pin);
      const claimed = await claimLocalData(session.user, (count) =>
        window.confirm(
          `This device has ${count} change(s) from another account that were never uploaded. Signing in will erase them. Continue?`
        )
      );
      if (!claimed) throw new Error('Sign-in cancelled. The unsynced changes were kept.');
      saveSession(session);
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

  const signOut = async () => {
    if (getSavedSession()) {
      await syncNow();
      const unsynced = await countUnsyncedRecords();
      if (
        unsynced > 0 &&
        !window.confirm(
          `${unsynced} change(s) are not uploaded yet. Signing out will erase them from this device. Sign out anyway?`
        )
      ) {
        return;
      }
      await turnPushOff().catch((err) => console.error('Could not switch off push', err));
      saveSession(null);
      await eraseLocalData();
    }
    setCloudSession(null);
    localStorage.removeItem(LOCAL_AUTH_KEY);
    setLocalAuthUserId('');
  };

  const changePin = async (newPin: string) => {
    const cleanPin = newPin.trim();
    const isAdmin = currentUser.role === 'admin';
    const problem = pinProblem(cleanPin, isAdmin);
    if (problem === 'short') {
      throw new Error(`${getT(lang).simple.pinShort} ${minPinLength(isAdmin)}`);
    }
    if (problem === 'easy') throw new Error(getT(lang).simple.pinEasy);
    if (cloudMode) {
      await setUserPinInNeon(cleanPin);
      setCloudSession(getSavedSession());
      await syncNow();
      return;
    }
    const pins = { ...getLocalPins(), [currentUser.id]: cleanPin };
    localStorage.setItem(LOCAL_PINS_KEY, JSON.stringify(pins));
  };

  return (
    <AppContext.Provider
      value={{
        ready,
        isAuthenticated,
        settings,
        users: activeUsers,
        currentUser,
        lang,
        setLanguage,
        t: getT(lang),
        isOnline,
        canInstall: Boolean(installPrompt),
        triggerInstall,
        neonHealth,
        cloudMode,
        cloudSession,
        isSyncing,
        lastSyncedAt,
        syncError,
        signIn,
        signOut,
        changePin,
        syncNow,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

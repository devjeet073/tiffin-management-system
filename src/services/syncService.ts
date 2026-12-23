import { db } from '../db/database';
import type { DatabaseBackupPayload, UserAccount } from '../types/domain';

export interface HealthStatus {
  ok: boolean;
  mode: 'neon' | 'local_only';
  databaseConnected: boolean;
  serverTime?: string;
  message?: string;
  error?: string;
}

export interface AuthSession {
  token: string;
  user: UserAccount;
}

const SESSION_KEY = 'tiffin_neon_session_v1';

export function getSavedSession(): AuthSession | null {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthSession;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession | null): void {
  if (typeof localStorage === 'undefined') return;
  if (!session) {
    localStorage.removeItem(SESSION_KEY);
  } else {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }
}

export async function checkNeonHealth(): Promise<HealthStatus> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: true,
        mode: 'local_only',
        databaseConnected: false,
        message: 'Running locally without Netlify Functions.',
      };
    }
    return (await res.json()) as HealthStatus;
  } catch {
    return {
      ok: true,
      mode: 'local_only',
      databaseConnected: false,
      message: 'Offline or local-only mode.',
    };
  }
}

export async function loginToNeon(identifier: string, pin: string): Promise<AuthSession> {
  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'login', identifier, pin }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Login failed');
  }
  const session: AuthSession = {
    token: data.token,
    user: {
      ...data.user,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  };
  saveSession(session);
  return session;
}

export async function setUserPinInNeon(
  newPin: string,
  targetUserId?: string
): Promise<void> {
  const session = getSavedSession();
  if (!session) throw new Error('Sign in to Neon first.');
  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({ action: 'set_pin', newPin, targetUserId }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update PIN');
  }
}

export async function countUnsyncedRecords(): Promise<number> {
  const tables = [
    db.settings,
    db.users,
    db.rooms,
    db.members,
    db.pricingRules,
    db.subscriptions,
    db.recurringSchedules,
    db.mealEntries,
    db.mealRequests,
    db.bills,
    db.payments,
    db.balanceAdjustments,
    db.notifications,
  ];
  let total = 0;
  for (const table of tables) {
    const rows = await table.toArray();
    total += rows.filter((r) => r.syncStatus !== 'synced').length;
  }
  return total;
}

export async function syncWithNeon(): Promise<{ syncedAt: string }> {
  const session = getSavedSession();
  if (!session) {
    throw new Error('Please sign in to sync with Neon Postgres.');
  }

  const unsynced = async <T extends { syncStatus?: 'local' | 'synced' }>(
    table: { toArray: () => Promise<T[]> }
  ) => {
    const all = await table.toArray();
    return all.filter((item) => item.syncStatus !== 'synced');
  };

  const payload = {
    settings: await unsynced(db.settings),
    users: await unsynced(db.users),
    rooms: await unsynced(db.rooms),
    members: await unsynced(db.members),
    pricingRules: await unsynced(db.pricingRules),
    subscriptions: await unsynced(db.subscriptions),
    recurringSchedules: await unsynced(db.recurringSchedules),
    mealEntries: await unsynced(db.mealEntries),
    mealRequests: await unsynced(db.mealRequests),
    bills: await unsynced(db.bills),
    payments: await unsynced(db.payments),
    balanceAdjustments: await unsynced(db.balanceAdjustments),
    notifications: await unsynced(db.notifications),
  };

  const hasChanges = Object.values(payload).some((arr) => arr.length > 0);

  const res = await fetch('/api/sync', {
    method: hasChanges ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${session.token}`,
      ...(hasChanges ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(hasChanges ? { body: JSON.stringify(payload) } : {}),
  });

  if (res.status === 401) {
    saveSession(null);
    throw new Error('Session expired. Please sign in again.');
  }

  const result = (await res.json()) as {
    syncedAt: string;
    data: DatabaseBackupPayload['data'];
    error?: string;
  };

  if (!res.ok) {
    throw new Error(result.error || 'Sync failed');
  }

  const { data } = result;
  const incomingUserIds = new Set((data.users ?? []).map((u) => u.id));
  await db.transaction(
    'rw',
    [
      db.settings,
      db.users,
      db.rooms,
      db.members,
      db.pricingRules,
      db.subscriptions,
      db.recurringSchedules,
      db.mealEntries,
      db.mealRequests,
      db.bills,
      db.payments,
      db.balanceAdjustments,
      db.notifications,
    ],
    async () => {
      if (data.settings?.length) await db.settings.bulkPut(data.settings);
      if (data.users?.length) {
        // Remove stale local placeholder admin rows that aren't in Neon
        const existingUsers = await db.users.toArray();
        for (const u of existingUsers) {
          if (u.role === 'admin' && !incomingUserIds.has(u.id)) {
            await db.users.delete(u.id);
          }
        }
        await db.users.bulkPut(data.users);
      }
      if (data.rooms?.length) await db.rooms.bulkPut(data.rooms);
      if (data.members?.length) await db.members.bulkPut(data.members);
      if (data.pricingRules?.length) await db.pricingRules.bulkPut(data.pricingRules);
      if (data.subscriptions?.length) await db.subscriptions.bulkPut(data.subscriptions);
      if (data.recurringSchedules?.length) await db.recurringSchedules.bulkPut(data.recurringSchedules);
      if (data.mealEntries?.length) await db.mealEntries.bulkPut(data.mealEntries);
      if (data.mealRequests?.length) await db.mealRequests.bulkPut(data.mealRequests);
      if (data.bills?.length) await db.bills.bulkPut(data.bills);
      if (data.payments?.length) await db.payments.bulkPut(data.payments);
      if (data.balanceAdjustments?.length) await db.balanceAdjustments.bulkPut(data.balanceAdjustments);
      if (data.notifications?.length) await db.notifications.bulkPut(data.notifications);
    }
  );

  return { syncedAt: result.syncedAt };
}

import type { Table } from 'dexie';
import { db } from '../db/database';
import { clearAllDataFresh } from '../db/seed';
import type { BaseEntity, DatabaseBackupPayload, Room, UserAccount } from '../types/domain';
import { knownPhotoHashes, withKnownPhotos } from '../utils/roomPhoto';

export interface HealthStatus {
  ok: boolean;
  mode: 'neon' | 'local_only';
  databaseConnected: boolean;
  serverTime?: string;
  message?: string;
  error?: string;
  /** The server itself answered, as opposed to being offline */
  reachable?: boolean;
}

export interface AuthSession {
  token: string;
  user: UserAccount;
  /** Signed in with the default PIN; the server refuses to sync until it is changed */
  mustChangePin?: boolean;
}

const SESSION_KEY = 'tiffin_neon_session_v1';
/** Id of the account whose cloud data is stored on this device */
const DATA_OWNER_KEY = 'tiffin_data_owner_v1';
const SYNC_TIMEOUT_MS = 30_000;

type SyncData = DatabaseBackupPayload['data'];
type TableName = keyof SyncData;

const TABLE_NAMES: TableName[] = [
  'settings',
  'users',
  'rooms',
  'members',
  'pricingRules',
  'subscriptions',
  'recurringSchedules',
  'mealEntries',
  'mealRequests',
  'bills',
  'payments',
  'balanceAdjustments',
  'notifications',
];

function tableFor(name: TableName): Table<BaseEntity, string> {
  return db.table(name);
}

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
    return { ...((await res.json()) as HealthStatus), reachable: true };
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
  return {
    token: data.token,
    mustChangePin: Boolean(data.mustChangePin),
    user: {
      ...data.user,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  };
}

/**
 * Makes sure the data on this device belongs to the account that just signed in, erasing what
 * another account left behind. Returns false if the user chose to keep unsynced changes instead.
 */
export async function claimLocalData(
  user: UserAccount,
  confirmDiscard: (unsyncedCount: number) => boolean
): Promise<boolean> {
  const owner = localStorage.getItem(DATA_OWNER_KEY);
  if (owner === user.id) return true;

  if (!owner && user.role === 'admin') {
    // A ledger started before cloud sync was set up is uploaded, but untouched default
    // settings must not overwrite the real ones on the server
    const settings = await db.settings.get('default');
    if (settings && settings.updatedAt === settings.createdAt) {
      await db.settings.update('default', { syncStatus: 'synced' });
    }
  } else {
    const ignored: TableName[] = owner ? [] : ['settings', 'pricingRules'];
    const unsynced = await countUnsyncedRecords(ignored);
    if (unsynced > 0 && !confirmDiscard(unsynced)) return false;
    await clearAllDataFresh();
  }
  localStorage.setItem(DATA_OWNER_KEY, user.id);
  return true;
}

/** Sessions saved by older versions did not record whose data is on the device. */
export function rememberDataOwner(): void {
  const session = getSavedSession();
  if (session && !localStorage.getItem(DATA_OWNER_KEY)) {
    localStorage.setItem(DATA_OWNER_KEY, session.user.id);
  }
}

export async function eraseLocalData(): Promise<void> {
  await clearAllDataFresh();
  localStorage.removeItem(DATA_OWNER_KEY);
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
  if (data.token) {
    saveSession({ ...session, token: data.token, mustChangePin: false });
  }
}

export async function countUnsyncedRecords(ignored: TableName[] = []): Promise<number> {
  let total = 0;
  for (const name of TABLE_NAMES) {
    if (ignored.includes(name)) continue;
    total += await tableFor(name)
      .filter((row) => row.syncStatus !== 'synced')
      .count();
  }
  return total;
}

export async function syncWithNeon(): Promise<{ syncedAt: string }> {
  const session = getSavedSession();
  if (!session) {
    throw new Error('Please sign in to sync with Neon Postgres.');
  }

  const payload: Partial<Record<TableName, BaseEntity[]>> = {};
  /** Exact content sent per row, to recognise rows edited again while the request was running */
  const sent = new Map<string, string>();
  for (const name of TABLE_NAMES) {
    const rows = await tableFor(name)
      .filter((row) => row.syncStatus !== 'synced')
      .toArray();
    payload[name] = rows;
    for (const row of rows) sent.set(`${name}:${row.id}`, JSON.stringify(row));
  }
  const hasChanges = sent.size > 0;
  const knownPhotos = knownPhotoHashes(await db.rooms.toArray());

  const res = await fetch('/api/sync', {
    method: hasChanges ? 'POST' : 'GET',
    signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
    headers: {
      Authorization: `Bearer ${session.token}`,
      ...(knownPhotos ? { 'X-Known-Photos': knownPhotos } : {}),
      ...(hasChanges ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(hasChanges ? { body: JSON.stringify(payload) } : {}),
  });

  const current = getSavedSession();
  if (current?.user.id !== session.user.id) {
    throw new Error('Signed out during sync.');
  }
  if (res.status === 401) {
    // A PIN change replaces the token, so only end the session this request was made with
    if (current.token === session.token) saveSession(null);
    throw new Error('Session expired. Please sign in again.');
  }

  const result = (await res.json()) as {
    syncedAt: string;
    data: SyncData;
    rejected?: { table: TableName; id: string; error: string }[];
    error?: string;
  };

  if (!res.ok) {
    throw new Error(result.error || 'Sync failed');
  }

  const rejected = result.rejected ?? [];
  const rejectedKeys = new Set(rejected.map((r) => `${r.table}:${r.id}`));
  const isAdmin = session.user.role === 'admin';

  await db.transaction('rw', TABLE_NAMES.map(tableFor), async () => {
    for (const name of TABLE_NAMES) {
      const table = tableFor(name);
      let incoming = (result.data[name] ?? []) as BaseEntity[];
      const incomingIds = new Set(incoming.map((row) => row.id));
      const localRows = await table.toArray();
      if (name === 'rooms') incoming = withKnownPhotos(incoming as Room[], localRows as Room[]);
      const accepted = (row: BaseEntity) =>
        row.syncStatus === 'synced' ||
        (sent.get(`${name}:${row.id}`) === JSON.stringify(row) &&
          !rejectedKeys.has(`${name}:${row.id}`));

      // Local changes the server has not accepted yet stay as they are and go up next time
      const keep = new Set(localRows.filter((row) => !accepted(row)).map((row) => row.id));
      await table.bulkPut(incoming.filter((row) => !keep.has(row.id)));

      for (const row of localRows) {
        if (keep.has(row.id) || incomingIds.has(row.id)) continue;
        const isStaleAdmin =
          name === 'users' && incoming.length > 0 && (row as UserAccount).role === 'admin';
        const wasIgnored = !isAdmin && row.syncStatus !== 'synced' && name !== 'notifications';
        if (isStaleAdmin || wasIgnored) {
          await table.delete(row.id);
        } else if (row.syncStatus !== 'synced') {
          await table.update(row.id, { syncStatus: 'synced' });
        }
      }
    }
  });

  if (rejected.length > 0) {
    throw new Error(
      `${rejected.length} change(s) could not be saved to the cloud: ${rejected[0].error}`
    );
  }
  return { syncedAt: result.syncedAt };
}

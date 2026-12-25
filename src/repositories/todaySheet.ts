import { db } from '../db/database';
import type {
  BillingUnit,
  MealEntry,
  MealRequest,
  MealType,
  Room,
  UserAccount,
} from '../types/domain';
import { DuplicateMealError, tiffinRepository } from './tiffinRepository';

/** Why the number cannot be changed with − and + */
export type RowLock = 'request' | 'multiple' | 'billed' | 'split';

export interface TodayRow {
  room: Room;
  /** new: nothing stored yet. pending: sent by a customer, waiting for Masi. */
  state: 'new' | 'saved' | 'pending';
  lock?: RowLock;
  entry?: MealEntry;
  quantity: number;
  unit: BillingUnit;
  /** Where the number of a new row comes from */
  source: 'saved' | 'schedule' | 'last' | 'none' | 'not_taken';
  scheduleId?: string;
}

export interface RowChange {
  row: TodayRow;
  quantity: number;
  unit: BillingUnit;
}

export interface SaveResult {
  savedRoomIds: string[];
  /** changed: someone else changed this meal meanwhile */
  failed: { roomId: string; reason: 'changed' | 'error' }[];
}

const isActive = (e: MealEntry) =>
  !e.deletedAt && e.status !== 'rejected' && e.status !== 'cancelled';

export async function loadTodayRows(date: string, mealType: MealType): Promise<TodayRow[]> {
  const [rooms, allEntries, bills, settings, schedules] = await Promise.all([
    db.rooms.toArray(),
    db.mealEntries.toArray(),
    db.bills.toArray(),
    db.settings.get('default'),
    tiffinRepository.getPendingScheduleOccurrences(date),
  ]);
  const defaultUnit: BillingUnit = settings?.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri';
  const openBillIds = new Set(bills.filter((b) => b.status !== 'cancelled').map((b) => b.id));
  const mealEntries = allEntries.filter((e) => e.mealType === mealType && !e.deletedAt);
  const dayEntries = mealEntries.filter((e) => e.mealDate === date);
  // Once Masi has saved this meal, an empty room means "took none". Suggesting a number
  // again would charge it on the next Save.
  const alreadySaved = dayEntries.some((e) => e.status !== 'pending' && e.status !== 'draft');

  return rooms
    .filter((r) => r.isActive && !r.deletedAt)
    .sort((a, b) =>
      a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true, sensitivity: 'base' })
    )
    .map((room): TodayRow => {
      const today = dayEntries.filter((e) => e.roomId === room.id && isActive(e));
      if (today.length > 0) {
        const entry = today[0];
        const isBilled = Boolean(entry.billId && openBillIds.has(entry.billId));
        const hasRequest = today.some(
          (e) => e.status === 'correction_requested' || e.status === 'cancellation_requested'
        );
        let lock: RowLock | undefined;
        if (hasRequest) lock = 'request';
        else if (today.length > 1) lock = 'multiple';
        else if (isBilled) lock = 'billed';
        else if (entry.entryMode === 'detailed') lock = 'split';
        return {
          room,
          state: today.some((e) => e.status === 'pending') ? 'pending' : 'saved',
          lock,
          entry,
          quantity: today.reduce((sum, e) => sum + e.totalQuantity, 0),
          unit: entry.billingUnit,
          source: 'saved',
        };
      }

      const earlier = mealEntries
        .filter((e) => e.roomId === room.id && e.status === 'approved' && e.mealDate < date)
        .sort((a, b) =>
          `${b.mealDate}${b.createdAt}`.localeCompare(`${a.mealDate}${a.createdAt}`)
        );
      const last = earlier[0];
      const unit = last?.billingUnit ?? defaultUnit;
      if (alreadySaved) return { room, state: 'new', quantity: 0, unit, source: 'not_taken' };

      const schedule = schedules.find((s) => s.roomId === room.id && s.mealType === mealType);
      if (schedule) {
        return {
          room,
          state: 'new',
          quantity: schedule.defaultQuantity,
          unit,
          source: 'schedule',
          scheduleId: schedule.id,
        };
      }
      if (!last) return { room, state: 'new', quantity: 0, unit, source: 'none' };
      const lastTotal = earlier
        .filter((e) => e.mealDate === last.mealDate && e.billingUnit === unit)
        .reduce((sum, e) => sum + e.totalQuantity, 0);
      return { room, state: 'new', quantity: lastTotal, unit, source: 'last' };
    });
}

/** Whether Save has something to do for this row */
export function needsSave({ row, quantity }: RowChange): boolean {
  if (row.state === 'pending') return !row.lock || row.lock === 'split';
  if (row.lock) return false;
  return row.state === 'new' ? quantity > 0 : quantity !== row.quantity;
}

async function saveRow(
  { row, quantity, unit }: RowChange,
  date: string,
  mealType: MealType,
  actor: UserAccount
): Promise<void> {
  if (!row.entry) {
    await tiffinRepository.createMealEntry(
      {
        roomId: row.room.id,
        mealType,
        mealDate: date,
        entryMode: 'quick',
        totalQuantity: quantity,
        memberAllocations: [],
        billingUnit: unit,
        scheduleId: row.source === 'schedule' ? row.scheduleId : undefined,
      },
      actor
    );
    return;
  }

  const current = await db.mealEntries.get(row.entry.id);
  if (
    !current ||
    current.status !== row.entry.status ||
    current.totalQuantity !== row.entry.totalQuantity ||
    current.billId !== row.entry.billId
  ) {
    throw new RowChangedError();
  }

  if (quantity === 0) {
    if (row.state === 'pending') {
      await tiffinRepository.reviewMealEntry(current.id, 'rejected', actor);
    } else {
      await tiffinRepository.cancelMealEntry(current.id, actor);
    }
    return;
  }
  if (quantity !== current.totalQuantity) {
    await tiffinRepository.updateMealEntry(
      current.id,
      {
        roomId: current.roomId,
        mealType: current.mealType,
        mealDate: current.mealDate,
        entryMode: current.entryMode,
        totalQuantity: quantity,
        memberAllocations: current.memberAllocations,
        billingUnit: current.billingUnit,
        notes: current.notes,
      },
      actor
    );
  }
  if (row.state === 'pending') {
    await tiffinRepository.reviewMealEntry(current.id, 'approved', actor);
  }
}

class RowChangedError extends Error {}

/** Saves each room on its own, so one problem does not lose the others. */
export async function saveTodayRows(
  changes: RowChange[],
  date: string,
  mealType: MealType,
  actor: UserAccount
): Promise<SaveResult> {
  const result: SaveResult = { savedRoomIds: [], failed: [] };
  for (const change of changes.filter(needsSave)) {
    const roomId = change.row.room.id;
    try {
      await saveRow(change, date, mealType, actor);
      result.savedRoomIds.push(roomId);
    } catch (err) {
      const changed = err instanceof RowChangedError || err instanceof DuplicateMealError;
      if (!changed) console.error('Could not save meal', err);
      result.failed.push({ roomId, reason: changed ? 'changed' : 'error' });
    }
  }
  return result;
}

export interface MistakeReport {
  request: MealRequest;
  entry: MealEntry;
  room: Room;
}

/** Mistakes customers reported that Masi has not answered yet, oldest first */
export async function loadMistakeReports(): Promise<MistakeReport[]> {
  const pending = (await db.mealRequests.toArray()).filter(
    (r) => r.status === 'pending' && !r.deletedAt
  );
  const reports: MistakeReport[] = [];
  for (const request of pending.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const entry = await db.mealEntries.get(request.mealEntryId);
    const room = await db.rooms.get(request.roomId);
    if (entry && room) reports.push({ request, entry, room });
  }
  return reports;
}

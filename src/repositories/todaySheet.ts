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

/** One meal of one room on one day */
export interface TodayRow {
  room: Room;
  mealType: MealType;
  /** new: nothing stored yet. pending: sent by a customer, waiting for Masi. */
  state: 'new' | 'saved' | 'pending';
  lock?: RowLock;
  entry?: MealEntry;
  quantity: number;
  unit: BillingUnit;
  /**
   * What this room usually takes. It is only offered: a new row starts at 0, because every meal of
   * the day is on one page and Save must not charge for one that nobody has written.
   */
  usual?: { quantity: number; source: 'schedule' | 'last' };
  scheduleId?: string;
}

export interface RowChange {
  row: TodayRow;
  quantity: number;
  unit: BillingUnit;
}

export interface SaveResult {
  saved: number;
  /** changed: someone else changed this meal meanwhile */
  failed: { roomId: string; mealType: MealType; reason: 'changed' | 'error' }[];
}

const isActive = (e: MealEntry) =>
  !e.deletedAt && e.status !== 'rejected' && e.status !== 'cancelled';

/** Every open room with all its meals of one day, room by room */
export async function loadTodayRows(date: string, mealTypes: MealType[]): Promise<TodayRow[]> {
  const [rooms, allEntries, bills, settings, schedules] = await Promise.all([
    db.rooms.toArray(),
    db.mealEntries.toArray(),
    db.bills.toArray(),
    db.settings.get('default'),
    tiffinRepository.getPendingScheduleOccurrences(date),
  ]);
  const defaultUnit: BillingUnit = settings?.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri';
  const openBillIds = new Set(bills.filter((b) => b.status !== 'cancelled').map((b) => b.id));
  const toRow = (room: Room, mealType: MealType): TodayRow => {
    const entries = allEntries.filter(
      (e) => e.roomId === room.id && e.mealType === mealType && !e.deletedAt
    );
    const today = entries.filter((e) => e.mealDate === date && isActive(e));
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
        mealType,
        state: today.some((e) => e.status === 'pending') ? 'pending' : 'saved',
        lock,
        entry,
        quantity: today.reduce((sum, e) => sum + e.totalQuantity, 0),
        unit: entry.billingUnit,
      };
    }

    const earlier = entries
      .filter((e) => e.status === 'approved' && e.mealDate < date)
      .sort((a, b) =>
        `${b.mealDate}${b.createdAt}`.localeCompare(`${a.mealDate}${a.createdAt}`)
      );
    const last = earlier[0];
    const unit = last?.billingUnit ?? defaultUnit;
    const schedule = schedules.find((s) => s.roomId === room.id && s.mealType === mealType);
    const usual = schedule
      ? { quantity: schedule.defaultQuantity, source: 'schedule' as const }
      : last && {
          quantity: earlier
            .filter((e) => e.mealDate === last.mealDate && e.billingUnit === unit)
            .reduce((sum, e) => sum + e.totalQuantity, 0),
          source: 'last' as const,
        };
    return { room, mealType, state: 'new', quantity: 0, unit, usual, scheduleId: schedule?.id };
  };

  return rooms
    .filter((r) => r.isActive && !r.deletedAt)
    .sort((a, b) =>
      a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true, sensitivity: 'base' })
    )
    .flatMap((room) => mealTypes.map((mealType) => toRow(room, mealType)));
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
  actor: UserAccount
): Promise<void> {
  if (!row.entry) {
    await tiffinRepository.createMealEntry(
      {
        roomId: row.room.id,
        mealType: row.mealType,
        mealDate: date,
        entryMode: 'quick',
        totalQuantity: quantity,
        memberAllocations: [],
        billingUnit: unit,
        scheduleId: row.scheduleId,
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

/** Saves each meal on its own, so one problem does not lose the others. */
export async function saveTodayRows(
  changes: RowChange[],
  date: string,
  actor: UserAccount
): Promise<SaveResult> {
  const result: SaveResult = { saved: 0, failed: [] };
  for (const change of changes.filter(needsSave)) {
    const { room, mealType } = change.row;
    try {
      await saveRow(change, date, actor);
      result.saved += 1;
    } catch (err) {
      const changed = err instanceof RowChangedError || err instanceof DuplicateMealError;
      if (!changed) console.error('Could not save meal', err);
      result.failed.push({ roomId: room.id, mealType, reason: changed ? 'changed' : 'error' });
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

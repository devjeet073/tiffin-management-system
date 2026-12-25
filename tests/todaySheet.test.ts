import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/database';
import { tiffinRepository as repo } from '../src/repositories/tiffinRepository';
import { loadTodayRows, needsSave, saveTodayRows } from '../src/repositories/todaySheet';
import type { MealEntry, UserAccount } from '../src/types/domain';
import { addDaysIso, todayIso } from '../src/utils/dateUtils';

const today = todayIso();
const yesterday = addDaysIso(today, -1);
const user = (role: 'admin' | 'customer'): UserAccount => ({
  id: role, name: role, role, phone: '', isActive: true, createdAt: '', updatedAt: '',
});
const masi = user('admin');
const customer = user('customer');
const ids: Record<string, string> = {};

const add = (room: string, mealDate: string, totalQuantity: number, extra = {}, actor = masi) =>
  repo.createMealEntry(
    { roomId: ids[room], mealType: 'lunch', mealDate, entryMode: 'quick', totalQuantity, memberAllocations: [], ...extra },
    actor
  );
const rows = async () =>
  Object.fromEntries((await loadTodayRows(today, 'lunch')).map((r) => [r.room.roomNumber, r]));
const save = async (numbers: Record<string, number> = {}, units: Record<string, 'bhakri' | 'tiffin'> = {}) =>
  saveTodayRows(
    (await loadTodayRows(today, 'lunch')).map((row) => ({
      row,
      quantity: numbers[row.room.roomNumber] ?? row.quantity,
      unit: units[row.room.roomNumber] ?? row.unit,
    })),
    today, 'lunch', masi
  );
const stored = async (room: string): Promise<MealEntry[]> =>
  (await db.mealEntries.where('roomId').equals(ids[room]).toArray()).filter((e) => e.mealDate === today);
const balance = async (room: string) => (await db.rooms.get(ids[room]))!.outstandingBalance;

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.settings.put({
    id: 'default', createdAt: '', updatedAt: '', businessName: '', adminName: '', adminPhone: '', upiId: '',
    billingUnit: 'bhakri', bhakriPrice: 25, tiffinPrice: 85, weekStartDay: 1, language: 'gu',
    activeMealTypes: ['lunch', 'dinner'], currencySymbol: '₹',
  });
  for (const n of ['101', '102', '103']) {
    await db.rooms.add({
      id: n, createdAt: '', updatedAt: '', roomNumber: n, name: `Room ${n}`, primaryCustomerName: n,
      contactPhone: '', billingMode: 'consumption', mealPreferences: '', outstandingBalance: 0, isActive: true,
    });
    ids[n] = n;
  }
});

describe('starting numbers', () => {
  it('uses the last time, in its own unit, and stores nothing by itself', async () => {
    await add('101', addDaysIso(today, -3), 9);
    await add('101', yesterday, 4);
    await add('102', yesterday, 2, { billingUnit: 'tiffin' });
    const r = await rows();
    expect(r['101']).toMatchObject({ state: 'new', quantity: 4, unit: 'bhakri', source: 'last' });
    expect(r['102']).toMatchObject({ quantity: 2, unit: 'tiffin' });
    expect(r['103']).toMatchObject({ quantity: 0, source: 'none' });
    expect(await stored('101')).toHaveLength(0);
  });

  it('ignores other meals and later dates', async () => {
    await add('101', yesterday, 7, { mealType: 'dinner' });
    await add('101', today, 3);
    const earlier = await loadTodayRows(yesterday, 'lunch');
    expect(earlier[0]).toMatchObject({ quantity: 0, source: 'none' });
  });

  it('prefers the regular schedule', async () => {
    await add('101', yesterday, 4);
    await repo.createSchedule({
      roomId: ids['101'], mealType: 'lunch', pattern: 'daily', weekdays: [], customDates: [],
      startDate: yesterday, defaultQuantity: 6, memberAllocations: [],
    });
    expect((await rows())['101']).toMatchObject({ quantity: 6, source: 'schedule' });
    await save();
    expect((await stored('101'))[0].scheduleId).toBeTruthy();
  });

  it('never suggests a charge again for a room left at 0, or cancelled', async () => {
    for (const n of ['101', '102', '103']) await add(n, yesterday, 4);
    await save({ '102': 0 });
    expect((await rows())['102']).toMatchObject({ quantity: 0, source: 'not_taken' });
    await save({ '103': 0 });
    expect((await rows())['103']).toMatchObject({ quantity: 0, source: 'not_taken' });
    await save({ '101': 5 });
    expect(await stored('102')).toHaveLength(0);
    expect((await stored('103')).map((e) => e.status)).toEqual(['cancelled']);
  });
});

describe('Save', () => {
  it('creates approved meals at the right price for each unit', async () => {
    const res = await save({ '101': 4, '102': 2 }, { '102': 'tiffin' });
    expect(res).toEqual({ savedRoomIds: ['101', '102'], failed: [] });
    expect((await stored('101'))[0]).toMatchObject({ status: 'approved', totalAmount: 100 });
    expect((await stored('102'))[0]).toMatchObject({ billingUnit: 'tiffin', totalAmount: 170 });
    expect(await stored('103')).toHaveLength(0);
  });

  it('keeps rate, unit and notes on a change, and leaves unchanged rows alone', async () => {
    await add('101', today, 2, { billingUnit: 'tiffin', notes: 'less spicy' });
    await add('102', today, 4);
    const before = (await stored('102'))[0];
    await repo.updateSettings({ tiffinPrice: 100 });
    await save({ '101': 3 });
    expect((await stored('101'))[0]).toMatchObject({
      totalQuantity: 3, billingUnit: 'tiffin', notes: 'less spicy', totalAmount: 255,
    });
    expect((await stored('102'))[0]).toEqual(before);
  });

  it('approves waiting meals, changed or not, and rejects them at 0', async () => {
    for (const n of ['101', '102', '103']) await add(n, today, 4, {}, customer);
    expect((await rows())['101'].state).toBe('pending');
    await save({ '102': 5, '103': 0 });
    expect((await stored('101'))[0]).toMatchObject({ status: 'approved', totalQuantity: 4 });
    expect((await stored('102'))[0]).toMatchObject({ status: 'approved', totalQuantity: 5 });
    expect((await stored('103'))[0].status).toBe('rejected');
  });

  it('does not overwrite a meal that changed meanwhile, and still saves the others', async () => {
    const list = await loadTodayRows(today, 'lunch');
    await add('101', today, 9);
    const res = await saveTodayRows(
      list.map((row) => ({ row, quantity: 4, unit: row.unit })), today, 'lunch', masi
    );
    expect(res.failed).toEqual([{ roomId: ids['101'], reason: 'changed' }]);
    expect(res.savedRoomIds).toHaveLength(2);
    expect((await stored('101')).map((e) => e.totalQuantity)).toEqual([9]);

    const later = await loadTodayRows(today, 'lunch');
    await repo.updateMealEntry(
      later[1].entry!.id, { ...later[1].entry!, totalQuantity: 8 }, masi
    );
    const again = await saveTodayRows(
      later.map((row) => ({ row, quantity: 1, unit: row.unit })), today, 'lunch', masi
    );
    expect(again.failed).toEqual([{ roomId: ids['102'], reason: 'changed' }]);
  });
});

describe('locked rows', () => {
  it('locks split, double, reported and billed meals', async () => {
    const split = { entryMode: 'detailed', memberAllocations: [{ memberId: 'a', memberName: 'A', quantity: 2 }] };
    await add('101', today, 2, split);
    await add('102', today, 1);
    await add('102', today, 2, { allowDuplicate: true });
    const reported = await add('103', today, 4);
    await repo.requestCorrection(
      { mealEntryId: reported.id, reason: '', requestedTotalQuantity: 3, requestedMemberAllocations: [] }, customer
    );
    const r = await rows();
    expect([r['101'].lock, r['102'].lock, r['103'].lock]).toEqual(['split', 'multiple', 'request']);
    expect(r['102'].quantity).toBe(3);
    for (const row of Object.values(r)) expect(needsSave({ row, quantity: 9, unit: row.unit })).toBe(false);
  });

  it('changes a billed meal once: bill as printed, difference on the balance', async () => {
    const meal = await add('101', today, 4);
    const bill = await repo.generateBill(
      { roomId: ids['101'], frequency: 'monthly', periodStart: today, periodEnd: today, includePreviousOutstanding: true, discountOrAdjustment: 0, finalizeImmediately: true } as never,
      masi
    );
    expect(await balance('101')).toBe(100);
    expect((await rows())['101'].lock).toBe('billed');
    await expect(repo.cancelMealEntry(meal.id, masi)).rejects.toThrow();

    await repo.changeBilledMeal(meal.id, { totalQuantity: 6, memberAllocations: [] }, masi);
    expect(await balance('101')).toBe(150);
    await repo.changeBilledMeal(meal.id, { totalQuantity: 6, memberAllocations: [] }, masi);
    expect(await balance('101')).toBe(150);
    await repo.changeBilledMeal(meal.id, { totalQuantity: 0, memberAllocations: [] }, masi);
    expect(await balance('101')).toBe(0);
    expect((await db.bills.get(bill.id))!.totalPayable).toBe(100);
    expect((await stored('101'))[0].status).toBe('cancelled');
  });

  it('keeps the split when a billed split meal changes', async () => {
    const split = [{ memberId: 'a', memberName: 'A', quantity: 2 }, { memberId: 'b', memberName: 'B', quantity: 1 }];
    const meal = await add('101', today, 3, { entryMode: 'detailed', memberAllocations: split });
    await repo.generateBill(
      { roomId: ids['101'], frequency: 'monthly', periodStart: today, periodEnd: today, includePreviousOutstanding: true, discountOrAdjustment: 0, finalizeImmediately: true } as never,
      masi
    );
    await repo.changeBilledMeal(
      meal.id, { totalQuantity: 0, memberAllocations: [split[0], { ...split[1], quantity: 3 }] }, masi
    );
    expect((await stored('101'))[0]).toMatchObject({ totalQuantity: 5, entryMode: 'detailed' });
    expect((await stored('101'))[0].memberAllocations.map((a) => a.quantity)).toEqual([2, 3]);
    expect(await balance('101')).toBe(125);
  });

  it('only lets the admin cancel or change directly', async () => {
    const meal = await add('101', today, 4);
    await expect(repo.cancelMealEntry(meal.id, customer)).rejects.toThrow();
    await expect(
      repo.changeBilledMeal(meal.id, { totalQuantity: 1, memberAllocations: [] }, customer)
    ).rejects.toThrow();
  });
});

import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../src/db/database';
import { loadMoney, makeBill } from '../src/repositories/moneySheet';
import { daysOfBill, loadCalendarBills, loadMealCalendar, sumDays } from '../src/repositories/mealCalendar';
import { tiffinRepository as repo } from '../src/repositories/tiffinRepository';
import type { UserAccount } from '../src/types/domain';
import { monthDates, monthGrid, stepDate, weekDates } from '../src/utils/calendar';
import { addMeal, startFresh, user } from './testData';

const customer = user('customer', '101');
const member: UserAccount = { ...customer, id: 'm', role: 'member', memberId: 'b' };
const month = monthDates('2026-01-15');
const totals = async (who = customer) => sumDays(await loadMealCalendar(who), month);

beforeEach(startFresh);

it('adds up only this room, and matches what the customer owes', async () => {
  await addMeal('101', '2026-01-05', 4);
  await addMeal('101', '2026-01-05', 2, { mealType: 'dinner' });
  await addMeal('101', '2026-01-06', 1, { billingUnit: 'tiffin' });
  await addMeal('102', '2026-01-07', 9);
  expect(await totals()).toEqual({ total: 235, days: 2 });
  expect((await loadMoney()).find((m) => m.room.id === '101')!.owed).toBe(235);
  expect(sumDays(await loadMealCalendar(customer), ['2026-01-05'])).toEqual({ total: 150, days: 1 });
});

it('leaves out removed meals, and does not charge one Masi has not approved', async () => {
  const removed = await addMeal('101', '2026-01-05', 4);
  await repo.cancelMealEntry(removed.id, user('admin'));
  await addMeal('101', '2026-01-06', 3, {}, customer);
  expect(await totals()).toEqual({ total: 0, days: 1 });
});

it('gives a family member their own share of a split meal', async () => {
  const split = (b: number) => ({
    entryMode: 'detailed',
    memberAllocations: [
      { memberId: 'a', memberName: 'A', quantity: 3 },
      { memberId: 'b', memberName: 'B', quantity: b },
    ],
  });
  await addMeal('101', '2026-01-05', 0, split(1));
  await addMeal('101', '2026-01-06', 0, split(0));
  expect(await totals(member)).toEqual({ total: 25, days: 1 });
  expect(await totals()).toEqual({ total: 175, days: 2 });
});

it('knows the days and prices of each finished bill', async () => {
  const bill = async () =>
    makeBill('101', (await loadMoney()).find((m) => m.room.id === '101')!.bill!, user('admin'));
  const shown = async (who = customer) =>
    (await loadCalendarBills(who, await loadMealCalendar(who))).map((b) => [
      b.id,
      Object.fromEntries([...b.meals.keys()].map((d) => [d, sumDays(b.meals, [d]).total])),
    ]);
  await addMeal('101', '2026-01-31', 4);
  await addMeal('101', '2026-02-01', 2);
  expect(await shown()).toEqual([]);
  const first = await bill();
  await addMeal('101', '2026-02-01', 1, { mealType: 'dinner' });
  await addMeal('101', '2026-02-02', 3);
  expect(await shown()).toEqual([[first, { '2026-01-31': 100, '2026-02-01': 50 }]]);
  await db.bills.update(first, { createdAt: '2026-01-01' });
  const second = await bill();
  expect(await shown()).toEqual([
    [second, { '2026-02-01': 25, '2026-02-02': 75 }],
    [first, { '2026-01-31': 100, '2026-02-01': 50 }],
  ]);
  expect(await shown(user('customer', '102'))).toEqual([]);
  await db.bills.update(second, { status: 'draft' });
  expect(await shown()).toHaveLength(1);
});

it('takes empty days into a bill, but not days with other meals', async () => {
  await addMeal('101', '2026-01-05', 1);
  await addMeal('101', '2026-01-08', 1);
  await makeBill('101', (await loadMoney()).find((m) => m.room.id === '101')!.bill!, user('admin'));
  await addMeal('101', '2026-01-06', 1);
  const meals = await loadMealCalendar(customer);
  const [bill] = await loadCalendarBills(customer, meals);
  expect([...daysOfBill(bill, meals, month)]).toEqual(['2026-01-05', '2026-01-07', '2026-01-08']);
});

it('covers a month in whole weeks from the chosen first day', () => {
  expect(monthGrid('2026-08-10', 1)).toHaveLength(42);
  expect(monthGrid('2026-02-10', 0)).toHaveLength(28);
  expect(monthGrid('2026-01-15', 1)[0]).toBe('2025-12-29');
  expect(weekDates('2026-01-04', 1)).toEqual(expect.arrayContaining(['2025-12-29', '2026-01-04']));
  expect(weekDates('2026-01-04', 0)[0]).toBe('2026-01-04');
});

it('steps over month ends and year ends', () => {
  expect(stepDate('2026-01-31', 'month', 1)).toBe('2026-02-28');
  expect(stepDate('2026-01-31', 'month', -1)).toBe('2025-12-31');
  expect(stepDate('2026-12-31', 'month', 1)).toBe('2027-01-31');
  expect(stepDate('2026-12-31', 'day', 1)).toBe('2027-01-01');
  expect(stepDate('2027-01-02', 'week', -1)).toBe('2026-12-26');
});

import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../src/db/database';
import {
  loadCustomerHome, loadSplitPeople, reportMistake, reportPayment,
} from '../src/repositories/customerHome';
import { loadMoney, makeBill } from '../src/repositories/moneySheet';
import { tiffinRepository as repo } from '../src/repositories/tiffinRepository';
import type { UserAccount } from '../src/types/domain';
import { addDaysIso, todayIso } from '../src/utils/dateUtils';
import { addMeal, startFresh, user } from './testData';

const today = todayIso();
const yesterday = addDaysIso(today, -1);
const masi = user('admin');
const customer = user('customer', '101');
const member: UserAccount = { ...customer, id: 'm', role: 'member', memberId: 'b' };
const home = async (who = customer) => (await loadCustomerHome(who, ['lunch', 'dinner'], today))!;
const split = [
  { memberId: 'a', memberName: 'A', quantity: 3 },
  { memberId: 'b', memberName: 'B', quantity: 1 },
];
const answer = async (decision: 'approved' | 'rejected') =>
  repo.reviewMealRequest((await home()).lastMistake!.request.id, decision, masi);

beforeEach(startFresh);

it('shows today, earlier meals and nothing from other rooms', async () => {
  await addMeal('101', today, 4);
  await addMeal('101', yesterday, 3);
  await addMeal('102', today, 9);
  const h = await home();
  expect(h.today.map((m) => m.meals.map((x) => x.quantity))).toEqual([[4], []]);
  expect(h.earlier.map((m) => m.quantity)).toEqual([3]);
});

it('shows the same amount as Masi sees, at every step', async () => {
  const same = async (owed: number) => {
    const masiSees = (await loadMoney()).find((m) => m.room.id === '101')!.owed;
    expect([masiSees, (await home()).money.owed, (await home(member)).money.owed]).toEqual([owed, owed, owed]);
  };
  await addMeal('101', yesterday, 4);
  await same(100);
  await makeBill('101', (await loadMoney()).find((m) => m.room.id === '101')!.bill!, masi);
  await addMeal('101', today, 2);
  await same(150);
  await repo.recordPayment({ roomId: '101', amount: 200, method: 'cash', paymentDate: today }, masi);
  await same(-50);
});

it('shows members their own number on a split meal, and the room number otherwise', async () => {
  await addMeal('101', today, 0, { entryMode: 'detailed', memberAllocations: split });
  await addMeal('101', today, 5, { mealType: 'dinner' });
  const numbers = async (who: UserAccount) => (await home(who)).today.map((m) => m.meals[0].quantity);
  expect(await numbers(member)).toEqual([1, 5]);
  expect(await numbers(customer)).toEqual([4, 5]);
});

it('changes a meal only after Masi says yes, and shows the answer', async () => {
  const meal = await addMeal('101', today, 4);
  await reportMistake(meal.id, { quantity: 3, people: [] }, customer);
  expect((await home()).money.owed).toBe(100);
  await expect(reportMistake(meal.id, { quantity: 2, people: [] }, customer)).rejects.toThrow();
  await answer('approved');
  const h = await home();
  expect(h.lastMistake!.request.status).toBe('approved');
  expect(h.money.owed).toBe(75);
  await reportMistake(meal.id, { quantity: 0, people: [] }, customer);
  await answer('approved');
  expect((await home()).today[0].meals).toEqual([]);
  expect((await home()).lastMistake!.request.type).toBe('cancellation');
});

it('keeps the split when a person is corrected or added', async () => {
  await db.members.add({
    id: 'c', roomId: '101', name: 'C', isPrimary: false, canLogin: false, isActive: true, createdAt: '', updatedAt: '',
  });
  const meal = await addMeal('101', today, 0, { entryMode: 'detailed', memberAllocations: split });
  const people = await loadSplitPeople(meal);
  expect(people.map((p) => [p.memberName, p.quantity])).toEqual([['A', 3], ['B', 1], ['C', 0]]);
  people[0] = { ...people[0], quantity: 2 };
  people[2] = { ...people[2], quantity: 2 };
  await reportMistake(meal.id, { quantity: 5, people }, customer);
  await answer('approved');
  const stored = (await db.mealEntries.get(meal.id))!;
  expect(stored).toMatchObject({ totalQuantity: 5, totalAmount: 125, entryMode: 'detailed' });
  expect(stored.memberAllocations.map((a) => a.quantity)).toEqual([2, 1, 2]);
});

it("does not show Masi's own change as an answer to a report", async () => {
  const meal = await addMeal('101', today, 4);
  await makeBill('101', (await loadMoney()).find((m) => m.room.id === '101')!.bill!, masi);
  await repo.changeBilledMeal(meal.id, { totalQuantity: 2, memberAllocations: [] }, masi);
  expect((await home()).lastMistake).toBeUndefined();
});

it('sends one payment at a time, and shows the answer', async () => {
  await addMeal('101', today, 4);
  const pay = () => reportPayment('101', { amount: 100, method: 'upi', reference: 'x1' }, customer);
  await pay();
  await expect(pay()).rejects.toThrow();
  expect((await home()).money).toMatchObject({ owed: 100, reported: [{ amount: 100 }] });
  await repo.verifyPayment((await home()).lastReport!.id, 'rejected', masi);
  expect((await home()).lastReport!.status).toBe('rejected');
  await pay();
  expect(await db.payments.count()).toBe(2);
});

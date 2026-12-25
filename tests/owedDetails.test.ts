import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../src/db/database';
import { reportMistake } from '../src/repositories/customerHome';
import { loadMoney, makeBill } from '../src/repositories/moneySheet';
import { loadOwedDetails } from '../src/repositories/owedDetails';
import { tiffinRepository as repo } from '../src/repositories/tiffinRepository';
import { addDaysIso, todayIso } from '../src/utils/dateUtils';
import { addMeal, startFresh, user } from './testData';

const today = todayIso();
const day = (back: number) => addDaysIso(today, -back);
const masi = user('admin');
const money = async () => (await loadMoney()).find((m) => m.room.id === '101')!;
const bill = async () => makeBill('101', (await money()).bill!, masi);
const pay = (amount: number) =>
  repo.recordPayment({ roomId: '101', amount, method: 'cash', paymentDate: today }, masi);
const change = (amount: number) =>
  repo.applyBalanceAdjustment({ roomId: '101', action: 'adjustment', amount, reason: 'x' }, masi);

/** [days ago, amount left] for each day, after checking that it adds up to the Money page */
async function owedDays() {
  const details = (await loadOwedDetails('101'))!;
  const { owed } = await money();
  expect(details.owed).toBe(owed);
  const sum = details.days.reduce((s, d) => s + d.left, 0) + details.older;
  expect(sum).toBe(Math.max(0, owed));
  return details.days.map((d) => [d.date, d.left]);
}

beforeEach(startFresh);

it('lists new meals by day, newest first, for this room only', async () => {
  await addMeal('101', day(1), 4);
  await addMeal('101', today, 1);
  await addMeal('101', today, 2, { mealType: 'dinner' });
  await addMeal('102', today, 9);
  expect(await owedDays()).toEqual([[today, 75], [day(1), 100]]);
});

it('still shows the days after a bill, and a second bill that carries the first', async () => {
  await addMeal('101', day(2), 2);
  await bill();
  await addMeal('101', day(1), 4);
  expect(await owedDays()).toEqual([[day(1), 100], [day(2), 50]]);
  await bill();
  expect(await owedDays()).toEqual([[day(1), 100], [day(2), 50]]);
});

it('takes payments off the oldest meals', async () => {
  await addMeal('101', day(2), 2);
  await addMeal('101', day(1), 4);
  await bill();
  await addMeal('101', today, 1);
  await pay(80);
  expect(await owedDays()).toEqual([[today, 25], [day(1), 70]]);
  const details = (await loadOwedDetails('101'))!;
  expect(details.days[1].items[0]).toMatchObject({ amount: 100, left: 70 });
  expect(details.hasPaid).toBe(true);
});

it('has nothing to list when paid up or in advance', async () => {
  await addMeal('101', today, 2);
  await pay(50);
  expect(await owedDays()).toEqual([]);
  await pay(50);
  expect(await owedDays()).toEqual([]);
});

it('counts a corrected billed meal once', async () => {
  await addMeal('101', day(1), 2);
  const meal = await addMeal('101', today, 4);
  await bill();
  await reportMistake(meal.id, { quantity: 6, people: [] }, user('customer', '101'));
  const [request] = await db.mealRequests.toArray();
  await repo.reviewMealRequest(request.id, 'approved', masi);
  expect(await owedDays()).toEqual([[today, 150], [day(1), 50]]);
});

it('shows extra amounts, and an old balance without meals', async () => {
  await db.rooms.update('101', { outstandingBalance: 40 });
  await addMeal('101', day(1), 2);
  await change(15);
  expect(await owedDays()).toEqual([[today, 15], [day(1), 50]]);
  expect((await loadOwedDetails('101'))!.older).toBe(40);
});

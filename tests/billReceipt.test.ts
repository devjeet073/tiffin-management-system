import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { canSendBill, loadReceipt } from '../src/repositories/billReceipt';
import { loadMoney, makeBill } from '../src/repositories/moneySheet';
import { tiffinRepository as repo } from '../src/repositories/tiffinRepository';
import { db } from '../src/db/database';
import { addDaysIso, todayIso } from '../src/utils/dateUtils';
import { addMeal, startFresh, user } from './testData';

const today = todayIso();
const masi = user('admin');
const bill = async () =>
  makeBill('101', (await loadMoney()).find((m) => m.room.id === '101')!.bill!, masi);
const pay = (amount: number) =>
  repo.recordPayment({ roomId: '101', amount, method: 'cash', paymentDate: today }, masi);
const receipt = async (id: string) => (await loadReceipt(id))!.receipt;

beforeEach(startFresh);

it('lists each meal by unit and price, and adds up', async () => {
  await addMeal('101', addDaysIso(today, -1), 3);
  await addMeal('101', today, 2);
  await addMeal('101', addDaysIso(today, -2), 1, { billingUnit: 'tiffin' });
  await addMeal('101', today, 4, { mealType: 'dinner' });
  await addMeal('101', today, 2, { mealType: 'breakfast' });
  const r = await receipt(await bill());
  expect(r.lines).toEqual([
    { mealType: 'breakfast', unit: 'bhakri', price: 25, quantity: 2, amount: 50 },
    { mealType: 'lunch', unit: 'bhakri', price: 25, quantity: 5, amount: 125 },
    { mealType: 'lunch', unit: 'tiffin', price: 85, quantity: 1, amount: 85 },
    { mealType: 'dinner', unit: 'bhakri', price: 25, quantity: 4, amount: 100 },
  ]);
  expect(r).toMatchObject({ charges: 360, previous: 0, total: 360, paid: 0, left: 360 });
});

it('shows an old bill, a part payment and an amount let go', async () => {
  await addMeal('101', addDaysIso(today, -1), 2);
  const first = await bill();
  await addMeal('101', today, 4);
  const second = await bill();
  expect(canSendBill((await db.bills.get(first))!.status)).toBe(false);
  expect(canSendBill((await db.bills.get(second))!.status)).toBe(true);
  expect(await receipt(second)).toMatchObject({ charges: 100, previous: 50, total: 150 });
  await pay(60);
  await repo.applyBalanceAdjustment({ roomId: '101', action: 'waiver', amount: 20, reason: 'x' }, masi);
  expect(await receipt(second)).toMatchObject({ total: 150, paid: 60, takenOff: 20, left: 70 });
});

it('shows an advance that is larger than the bill', async () => {
  await pay(200);
  await addMeal('101', today, 2);
  expect(await receipt(await bill())).toMatchObject({
    charges: 50, previous: -200, total: 0, left: 0, stillInAdvance: 150,
  });
});

it('keeps the numbers of the bill when a meal is corrected later', async () => {
  const meal = await addMeal('101', today, 4);
  const id = await bill();
  await repo.changeBilledMeal(meal.id, { totalQuantity: 6, memberAllocations: [] }, masi);
  expect((await receipt(id)).lines).toEqual([{ mealType: 'lunch', quantity: 4, amount: 100 }]);
});

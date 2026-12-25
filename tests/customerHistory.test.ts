import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../src/db/database';
import { groupHistory, loadHistory, type HistoryItem } from '../src/repositories/customerHistory';
import { reportMistake } from '../src/repositories/customerHome';
import { loadMoney, makeBill } from '../src/repositories/moneySheet';
import { tiffinRepository as repo } from '../src/repositories/tiffinRepository';
import type { UserAccount } from '../src/types/domain';
import { addDaysIso, todayIso } from '../src/utils/dateUtils';
import { addMeal, startFresh, user } from './testData';

const today = todayIso();
const masi = user('admin');
const customer = user('customer', '101');
const kinds = (items: HistoryItem[]) => items.map((i) => i.kind).sort();
const pay = (amount: number, roomId = '101', who = masi) =>
  repo.recordPayment({ roomId, amount, method: 'cash', paymentDate: today }, who);

beforeEach(startFresh);

it('has every meal, bill, payment and balance change of this room only', async () => {
  await addMeal('101', addDaysIso(today, -1), 4);
  await makeBill('101', (await loadMoney()).find((m) => m.room.id === '101')!.bill!, masi);
  await pay(30);
  await repo.applyBalanceAdjustment({ roomId: '101', action: 'waiver', amount: 20, reason: 'x' }, masi);
  await addMeal('102', today, 9);
  await pay(10, '102');
  const items = await loadHistory(customer);
  expect(kinds(items)).toEqual(['bill', 'change', 'meal', 'payment']);
  expect(items.find((i) => i.kind === 'change')).toMatchObject({ amount: -20 });
  expect(items.at(-1)!.kind).toBe('meal');
});

it('shows each change of the balance, also when a billed meal is corrected', async () => {
  const meal = await addMeal('101', today, 4);
  await makeBill('101', (await loadMoney()).find((m) => m.room.id === '101')!.bill!, masi);
  await pay(30);
  await repo.applyBalanceAdjustment({ roomId: '101', action: 'adjustment', amount: 15, reason: 'x' }, masi);
  // A bill that is out keeps its lines, so the correction is a change of its own
  await reportMistake(meal.id, { quantity: 0, people: [] }, customer);
  const [request] = await db.mealRequests.toArray();
  await repo.reviewMealRequest(request.id, 'approved', masi);
  const items = await loadHistory(customer);
  const changes = items.flatMap((i) => (i.kind === 'change' ? [i.amount] : []));
  expect(changes.sort((a, b) => a - b)).toEqual([-100, 15]);
});

it('groups by month and day, and counts only money Masi got', async () => {
  await addMeal('101', '2026-01-31', 2);
  await addMeal('101', '2026-02-01', 1);
  await addMeal('101', '2026-02-01', 3, { mealType: 'dinner' });
  await repo.recordPayment({ roomId: '101', amount: 40, method: 'upi', paymentDate: '2026-02-03' }, masi);
  await repo.recordPayment({ roomId: '101', amount: 99, method: 'upi', paymentDate: '2026-02-04' }, customer);
  const months = groupHistory(await loadHistory(customer));
  expect(months.map((m) => [m.month, m.meals, m.paid, m.days.map((d) => d.date.slice(8))])).toEqual([
    ['2026-02', 100, 40, ['04', '03', '01']],
    ['2026-01', 50, 0, ['31']],
  ]);
});

it('gives a family member their own share of a split meal', async () => {
  const member: UserAccount = { ...customer, id: 'm', role: 'member', memberId: 'b' };
  await addMeal('101', today, 0, {
    entryMode: 'detailed',
    memberAllocations: [
      { memberId: 'a', memberName: 'A', quantity: 3 },
      { memberId: 'b', memberName: 'B', quantity: 1 },
    ],
  });
  expect(await loadHistory(member)).toMatchObject([{ meal: { quantity: 1, price: 25 } }]);
});

import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/database';
import { loadMoney, makeBill, parseAmount, totalToCollect } from '../src/repositories/moneySheet';
import { tiffinRepository as repo } from '../src/repositories/tiffinRepository';
import type { PaymentMethod } from '../src/types/domain';
import { addDaysIso, todayIso } from '../src/utils/dateUtils';
import { addMeal, startFresh, user } from './testData';

const today = todayIso();
const ago = (days: number) => addDaysIso(today, -days);
const masi = user('admin');
const money = async (roomId = '101') => (await loadMoney()).find((m) => m.room.id === roomId)!;
const bill = async (roomId = '101') => makeBill(roomId, (await money(roomId)).bill!, masi);
const pay = (amount: number, actor = masi) =>
  repo.recordPayment(
    { roomId: '101', amount, method: 'cash' as PaymentMethod, paymentDate: today }, actor
  );
const bills = async () =>
  (await db.bills.toArray()).sort((a, b) => a.billNumber.localeCompare(b.billNumber));

beforeEach(startFresh);

describe('what a room owes', () => {
  it('counts new meals at once, and making a bill does not change it', async () => {
    await addMeal('101', ago(3), 4);
    await addMeal('101', today, 2, { mealType: 'dinner' });
    expect(await money()).toMatchObject({ owed: 150, newMeals: 150 });
    await bill();
    expect(await money()).toMatchObject({ owed: 150, newMeals: 0, bill: undefined });
    await addMeal('101', today, 1);
    expect(await money()).toMatchObject({ owed: 175, newMeals: 25 });
  });

  it('leaves out meals Masi has not accepted, and cancelled ones', async () => {
    await addMeal('101', ago(1), 4, {}, user('customer', '101'));
    const removed = await addMeal('101', today, 4);
    await repo.cancelMealEntry(removed.id, masi);
    expect(await money()).toMatchObject({ owed: 0, bill: undefined });
  });

  it('still counts a meal while the customer waits for an answer about it', async () => {
    const meal = await addMeal('101', today, 4);
    await repo.requestCancellation(meal.id, 'x', user('customer', '101'));
    expect((await money()).owed).toBe(100);
  });

  it('puts the highest first and adds only rooms that owe', async () => {
    await addMeal('102', today, 2);
    await addMeal('103', today, 8);
    await pay(400);
    const rows = await loadMoney();
    expect(rows.map((m) => [m.room.id, m.owed])).toEqual([['103', 200], ['102', 50], ['101', -400]]);
    expect(totalToCollect(rows)).toBe(250);
  });

  it('shows a closed room only while money is left', async () => {
    await addMeal('102', today, 2);
    await db.rooms.update('101', { isActive: false });
    await db.rooms.update('102', { isActive: false });
    expect((await loadMoney()).map((m) => m.room.id)).toEqual(['102', '103']);
  });
});

describe('Make bill', () => {
  it('makes exactly the previewed bill, from the oldest new meal until today', async () => {
    await addMeal('101', ago(40), 2);
    await bill();
    await addMeal('101', ago(9), 4);
    await addMeal('101', ago(2), 2, { billingUnit: 'tiffin' });
    const { bill: preview } = await money();
    expect(preview).toMatchObject({
      periodStart: ago(9), periodEnd: today, previousOutstanding: 50, net: 50 + 100 + 170,
    });
    await bill();
    const [old, latest] = await bills();
    expect(old).toMatchObject({ status: 'carried_forward', remainingBalance: 0 });
    expect(latest).toMatchObject({
      status: 'finalized', totalPayable: preview!.net, periodStart: ago(9), periodEnd: today,
    });
    expect((await money()).owed).toBe(320);
  });

  it('uses an advance first', async () => {
    await pay(120);
    await addMeal('101', today, 4);
    expect((await money()).bill).toMatchObject({ previousOutstanding: -120, net: -20 });
    await bill();
    expect((await bills())[0]).toMatchObject({ status: 'paid', totalPayable: 0 });
    expect((await money()).owed).toBe(-20);
  });

  it('cannot be made twice', async () => {
    await addMeal('101', today, 4);
    const { bill: preview } = await money();
    await makeBill('101', preview!, masi);
    await expect(makeBill('101', preview!, masi)).rejects.toThrow();
    expect((await money()).owed).toBe(100);
  });

  it('offers to finish an unfinished bill, whose meals count as new', async () => {
    await addMeal('101', ago(3), 4);
    await repo.generateBill(
      {
        roomId: '101', frequency: 'weekly', periodStart: ago(5), periodEnd: today,
        includePreviousOutstanding: true, discountOrAdjustment: -10, finalizeImmediately: false,
      },
      masi
    );
    const before = await money();
    expect(before).toMatchObject({ owed: 100, newMeals: 100, bill: { net: 90 } });
    expect(before.bill!.draftId).toBeTruthy();
    await bill();
    expect((await bills())[0]).toMatchObject({ status: 'finalized', totalPayable: 90 });
    expect((await money()).owed).toBe(90);
  });
});

describe('Got money', () => {
  it('closes the oldest bill first and keeps the rest for new meals', async () => {
    await addMeal('101', ago(5), 4);
    await bill();
    await addMeal('101', today, 2);
    await pay(130);
    expect((await bills())[0].status).toBe('paid');
    expect((await money()).owed).toBe(20);
    expect((await money()).bill!.net).toBe(20);
  });

  it('counts a reported payment only after Masi says yes, and once', async () => {
    await addMeal('101', today, 4);
    const payment = await pay(100, user('customer', '101'));
    expect(await money()).toMatchObject({ owed: 100, reported: [{ id: payment.id }] });
    await Promise.all([
      repo.verifyPayment(payment.id, 'verified', masi),
      repo.verifyPayment(payment.id, 'verified', masi),
    ]);
    expect(await money()).toMatchObject({ owed: 0, reported: [] });
  });
});

it('reads amounts as people type them', () => {
  expect(['450', '1,200', '૪૫૦', ' ₹99.50 '].map(parseAmount)).toEqual([450, 1200, 450, 99.5]);
  expect(['', '0', '-5', 'abc', '1.234', '99999999'].map(parseAmount)).toEqual(Array(6).fill(null));
});

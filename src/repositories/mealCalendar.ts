import { db } from '../db/database';
import type { UserAccount } from '../types/domain';
import { toCustomerMeals, type CustomerMeal } from './customerHome';
import { roundMoney } from './ledger';

export type MealsByDate = Map<string, CustomerMeal[]>;

/** The same numbers as on the customer's page, with the prices that go on the bill */
export async function loadMealCalendar(user: UserAccount): Promise<MealsByDate> {
  const byDate: MealsByDate = new Map();
  if (!user.roomId) return byDate;
  const entries = await db.mealEntries.where('roomId').equals(user.roomId).toArray();
  for (const meal of toCustomerMeals(entries, user)) {
    // A family member without a share in a split meal took nothing
    if (meal.quantity === 0) continue;
    const sameDay = byDate.get(meal.entry.mealDate);
    if (sameDay) sameDay.push(meal);
    else byDate.set(meal.entry.mealDate, [meal]);
  }
  return byDate;
}

export function sumDays(byDate: MealsByDate, dates: string[]): { total: number; days: number } {
  const taken = dates.map((date) => byDate.get(date) ?? []);
  return {
    total: roundMoney(taken.flat().reduce((sum, m) => sum + m.price, 0)),
    days: taken.filter((meals) => meals.length > 0).length,
  };
}

export interface CalendarBill {
  id: string;
  /** Only the meals on this bill, because a day can also have newer ones */
  meals: MealsByDate;
}

/**
 * The days to draw as one bill, out of a row of days. A day without any meal between two days of
 * the bill belongs to it, but not a day whose meals are not on this bill.
 */
export function daysOfBill(bill: CalendarBill, meals: MealsByDate, dates: string[]): Set<string> {
  const billed = [...bill.meals.keys()].sort();
  const [first, last] = [billed[0], billed[billed.length - 1]];
  return new Set(
    dates.filter((d) => bill.meals.has(d) || (d > first && d < last && !meals.has(d)))
  );
}

/** The finished bills that these meals are on, newest first */
export async function loadCalendarBills(
  user: UserAccount,
  meals: MealsByDate
): Promise<CalendarBill[]> {
  if (!user.roomId) return [];
  const bills = await db.bills.where('roomId').equals(user.roomId).toArray();
  return bills
    .filter((b) => !b.deletedAt && b.status !== 'draft' && b.status !== 'cancelled')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(({ id }) => ({
      id,
      meals: new Map(
        [...meals]
          .map(([date, ofDay]) => [date, ofDay.filter((m) => m.entry.billId === id)] as const)
          .filter(([, ofDay]) => ofDay.length > 0)
      ),
    }))
    .filter((bill) => bill.meals.size > 0);
}

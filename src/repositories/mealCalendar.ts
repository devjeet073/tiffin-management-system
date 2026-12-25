import { db } from '../db/database';
import type { UserAccount } from '../types/domain';
import { toCustomerMeals, type CustomerMeal } from './customerHome';
import { isChargeable, roundMoney } from './ledger';

export interface CalendarMeal extends CustomerMeal {
  /** What this meal costs. Nothing while Masi has not approved it, or when a plan covers it. */
  price: number;
}

export type MealsByDate = Map<string, CalendarMeal[]>;

/** The same numbers as on the customer's page, with the prices that go on the bill */
export async function loadMealCalendar(user: UserAccount): Promise<MealsByDate> {
  const byDate: MealsByDate = new Map();
  if (!user.roomId) return byDate;
  const entries = await db.mealEntries.where('roomId').equals(user.roomId).toArray();
  for (const meal of toCustomerMeals(entries, user)) {
    // A family member without a share in a split meal took nothing
    if (meal.quantity === 0) continue;
    const { entry, quantity } = meal;
    const isFree = !isChargeable(entry) || entry.coveredBySubscription;
    const price =
      quantity === entry.totalQuantity
        ? entry.totalAmount
        : roundMoney(quantity * entry.priceSnapshot);
    const sameDay = byDate.get(entry.mealDate);
    const item = { ...meal, price: isFree ? 0 : price };
    if (sameDay) sameDay.push(item);
    else byDate.set(entry.mealDate, [item]);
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

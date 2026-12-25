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

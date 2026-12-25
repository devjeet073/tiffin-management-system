import type { MealReminders, MealType } from '../types/domain';

/** Shared by the app and the server. Times are Indian time, on the half hour. */
export const DEFAULT_REMINDERS: Required<MealReminders> = {
  breakfast: '11:00',
  lunch: '15:00',
  dinner: '22:00',
};

const HOURS: Record<MealType, [first: number, last: number]> = {
  breakfast: [7, 13],
  lunch: [12, 18],
  dinner: [18, 23],
};

/** The times Masi can choose for a meal */
export function reminderTimes(mealType: MealType): string[] {
  const [first, last] = HOURS[mealType];
  const times: string[] = [];
  for (let hour = first; hour <= last; hour++) {
    times.push(`${hour < 10 ? '0' : ''}${hour}:00`);
    if (hour < last) times.push(`${hour < 10 ? '0' : ''}${hour}:30`);
  }
  return times;
}

/** Fills in missing meals and drops anything that is not a time on offer. Null means off. */
export function cleanReminders(value: unknown): Required<MealReminders> {
  const given = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const clean = { ...DEFAULT_REMINDERS };
  for (const mealType of ['breakfast', 'lunch', 'dinner'] as const) {
    const time = given[mealType];
    if (time === null) clean[mealType] = null;
    else if (reminderTimes(mealType).includes(String(time))) clean[mealType] = String(time);
  }
  return clean;
}

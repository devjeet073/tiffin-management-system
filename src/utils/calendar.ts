import { addDaysIso, formatDateIso, getWeekday } from './dateUtils';

export type CalendarView = 'day' | 'week' | 'month';

/** The seven days of the week this date is in */
export function weekDates(dateIso: string, weekStartDay: number): string[] {
  const first = addDaysIso(dateIso, -((getWeekday(dateIso) - weekStartDay + 7) % 7));
  return Array.from({ length: 7 }, (_, i) => addDaysIso(first, i));
}

export function monthDates(dateIso: string): string[] {
  const [y, m] = dateIso.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  return Array.from({ length: days }, (_, i) => formatDateIso(new Date(y, m - 1, i + 1)));
}

/** Whole weeks that cover the month, so also a few days before and after it */
export function monthGrid(dateIso: string, weekStartDay: number): string[] {
  const month = monthDates(dateIso);
  const last = weekDates(month[month.length - 1], weekStartDay)[6];
  const grid = weekDates(month[0], weekStartDay);
  while (grid[grid.length - 1] < last) grid.push(addDaysIso(grid[grid.length - 1], 1));
  return grid;
}

/** One day, week or month further. The 31st becomes the last day of a shorter month. */
export function stepDate(dateIso: string, view: CalendarView, step: 1 | -1): string {
  if (view !== 'month') return addDaysIso(dateIso, view === 'week' ? 7 * step : step);
  const [y, m, d] = dateIso.split('-').map(Number);
  const lastDay = new Date(y, m + step, 0).getDate();
  return formatDateIso(new Date(y, m - 1 + step, Math.min(d, lastDay)));
}

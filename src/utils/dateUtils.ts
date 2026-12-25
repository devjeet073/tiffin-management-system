import type { BillingFrequency, MealType } from '../types/domain';

export function getDefaultMealTypeForTime(
  activeMeals: MealType[] = ['breakfast', 'lunch', 'dinner']
): MealType {
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();

  let preferred: MealType;
  if (mins >= 4 * 60 && mins < 11 * 60 + 30) {
    preferred = 'breakfast';
  } else if (mins >= 11 * 60 + 30 && mins < 17 * 60) {
    preferred = 'lunch';
  } else {
    preferred = 'dinner';
  }

  if (activeMeals.includes(preferred)) return preferred;
  return activeMeals[0] ?? 'lunch';
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function getWeekday(dateIso: string): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

export function getCurrentBillingPeriod(
  frequency: BillingFrequency,
  weekStartDay: number,
  referenceDate: string = todayIso()
): { periodStart: string; periodEnd: string } {
  const [y, m, d] = referenceDate.split('-').map(Number);
  const ref = new Date(y, m - 1, d);

  if (frequency === 'monthly') {
    const start = new Date(y, m - 1, 1);
    const end = new Date(y, m, 0);
    return {
      periodStart: formatDateIso(start),
      periodEnd: formatDateIso(end),
    };
  }

  const day = ref.getDay();
  const diff = (day - weekStartDay + 7) % 7;
  const start = new Date(ref);
  start.setDate(ref.getDate() - diff);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return {
    periodStart: formatDateIso(start),
    periodEnd: formatDateIso(end),
  };
}

export function formatDateIso(dt: Date): string {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function formatDisplayDate(dateIso: string, lang: 'en' | 'gu' = 'en'): string {
  if (!dateIso) return '';
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(lang === 'gu' ? 'gu-IN' : 'en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/** Weekday, day and month, for buttons: "Thu, 24 Dec" */
export function formatShortDate(dateIso: string, lang: 'en' | 'gu'): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(lang === 'gu' ? 'gu-IN' : 'en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export function formatMonth(dateIso: string, lang: 'en' | 'gu'): string {
  const [y, m] = dateIso.split('-').map(Number);
  const name = new Date(y, m - 1, 1).toLocaleDateString(lang === 'gu' ? 'gu-IN' : 'en-IN', {
    month: 'long',
  });
  return `${name} ${y}`;
}

export function formatCurrency(amount: number, symbol = '₹'): string {
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
}

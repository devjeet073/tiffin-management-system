import { db } from '../db/database';
import type { BalanceAdjustment, Bill, Payment, UserAccount } from '../types/domain';
import { formatDateIso } from '../utils/dateUtils';
import { toCustomerMeals, type CustomerMeal } from './customerHome';
import { roundMoney } from './ledger';

export type HistoryItem = { id: string; date: string; createdAt: string } & (
  | { kind: 'meal'; meal: CustomerMeal }
  | { kind: 'bill'; bill: Bill }
  | { kind: 'payment'; payment: Payment }
  /** Masi changed what the room owes. Below zero means less to pay. */
  | { kind: 'change'; amount: number }
);

export interface HistoryDay {
  date: string;
  items: HistoryItem[];
}

export interface HistoryMonth {
  /** YYYY-MM */
  month: string;
  /** What the meals of this month cost */
  meals: number;
  /** Payments Masi confirmed */
  paid: number;
  days: HistoryDay[];
}

/** Everything that happened in the customer's room, newest first */
export async function loadHistory(user: UserAccount): Promise<HistoryItem[]> {
  const { roomId } = user;
  if (!roomId) return [];
  const [entries, bills, payments, adjustments] = await Promise.all([
    db.mealEntries.where('roomId').equals(roomId).toArray(),
    db.bills.where('roomId').equals(roomId).toArray(),
    db.payments.where('roomId').equals(roomId).toArray(),
    db.balanceAdjustments.where('roomId').equals(roomId).toArray(),
  ]);
  const items: HistoryItem[] = [
    ...toCustomerMeals(entries, user)
      .filter((meal) => meal.quantity > 0)
      .map((meal) => ({ ...basics(meal.entry, meal.entry.mealDate), kind: 'meal' as const, meal })),
    ...bills
      .filter((b) => !b.deletedAt && b.status !== 'draft' && b.status !== 'cancelled')
      .map((bill) => ({
        ...basics(bill, formatDateIso(new Date(bill.finalizedAt ?? bill.createdAt))),
        kind: 'bill' as const,
        bill,
      })),
    ...payments
      .filter((p) => !p.deletedAt)
      .map((payment) => ({
        ...basics(payment, payment.paymentDate),
        kind: 'payment' as const,
        payment,
      })),
    ...adjustments
      .filter((a) => !a.deletedAt && balanceEffect(a) !== 0)
      .map((a) => ({ ...basics(a, a.date), kind: 'change' as const, amount: balanceEffect(a) })),
  ];
  return items.sort((a, b) =>
    `${b.date}${b.createdAt}`.localeCompare(`${a.date}${a.createdAt}`)
  );
}

const basics = (row: { id: string; createdAt: string }, date: string) => ({
  id: row.id,
  createdAt: row.createdAt,
  date,
});

function balanceEffect({ action, amount }: BalanceAdjustment): number {
  if (action === 'waiver' || action === 'settlement') return -Math.abs(amount);
  return action === 'adjustment' ? amount : 0;
}

/** Puts sorted items under their month and day */
export function groupHistory(items: HistoryItem[]): HistoryMonth[] {
  const months: HistoryMonth[] = [];
  for (const item of items) {
    const month = item.date.slice(0, 7);
    let group = months.at(-1);
    if (group?.month !== month) {
      group = { month, meals: 0, paid: 0, days: [] };
      months.push(group);
    }
    if (item.kind === 'meal') group.meals = roundMoney(group.meals + item.meal.price);
    if (item.kind === 'payment' && item.payment.status === 'verified') {
      group.paid = roundMoney(group.paid + item.payment.amount);
    }
    const day = group.days.at(-1);
    if (day?.date === item.date) day.items.push(item);
    else group.days.push({ date: item.date, items: [item] });
  }
  return months;
}

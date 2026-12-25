import { db } from '../db/database';
import type { MealEntry } from '../types/domain';
import { formatDateIso, todayIso } from '../utils/dateUtils';
import { isChargeable, isMealCorrection, roundMoney } from './ledger';
import { roomMoney } from './moneySheet';

export type OwedItem = {
  id: string;
  date: string;
  /** What it cost */
  amount: number;
  /** The part that is still to be paid */
  left: number;
} & ({ kind: 'meal'; entry: MealEntry } | { kind: 'extra' });

export interface OwedDetails {
  owed: number;
  /** Newest first. The parts still to be paid, plus `older`, add up to `owed`. */
  days: { date: string; left: number; items: OwedItem[] }[];
  /** Owed, but from before the meals in this app */
  older: number;
  /** Some earlier meals are paid in full, and so are not in the list */
  hasPaid: boolean;
}

/**
 * Which meals the owed amount is for. Money received pays the oldest meals first, as it does for
 * bills, so what is owed now is for the newest ones.
 */
export async function loadOwedDetails(roomId: string): Promise<OwedDetails | null> {
  const [room, entries, bills, adjustments] = await Promise.all([
    db.rooms.get(roomId),
    db.mealEntries.where('roomId').equals(roomId).toArray(),
    db.bills.where('roomId').equals(roomId).toArray(),
    db.balanceAdjustments.where('roomId').equals(roomId).toArray(),
  ]);
  if (!room) return null;
  const { owed } = roomMoney(room, { entries, bills, payments: [], hasPlan: false }, todayIso());

  const charges: (OwedItem & { createdAt: string })[] = [
    ...entries
      .filter((e) => !e.deletedAt && isChargeable(e) && !e.coveredBySubscription)
      .map((entry) => ({
        kind: 'meal' as const,
        id: entry.id,
        date: entry.mealDate,
        createdAt: entry.createdAt,
        amount: entry.totalAmount,
        left: 0,
        entry,
      })),
    // Plan prices and extra amounts written on a bill
    ...bills
      .filter((b) => !b.deletedAt && b.status !== 'draft' && b.status !== 'cancelled')
      .map((b) => ({
        kind: 'extra' as const,
        id: b.id,
        date: formatDateIso(new Date(b.finalizedAt ?? b.createdAt)),
        createdAt: b.createdAt,
        amount: roundMoney(b.subscriptionAmount + Math.max(0, b.discountOrAdjustment)),
        left: 0,
      })),
    // A corrected meal already has its new price, so only other changes count
    ...adjustments
      .filter((a) => !a.deletedAt && a.action === 'adjustment' && !isMealCorrection(a))
      .map((a) => ({
        kind: 'extra' as const,
        id: a.id,
        date: a.date,
        createdAt: a.createdAt,
        amount: a.amount,
        left: 0,
      })),
  ];
  const newestFirst = charges
    .filter((c) => c.amount > 0)
    .sort((a, b) => `${b.date}${b.createdAt}`.localeCompare(`${a.date}${a.createdAt}`));

  const days: OwedDetails['days'] = [];
  let open = Math.max(0, owed);
  let hasPaid = false;
  for (const charge of newestFirst) {
    if (open <= 0) {
      hasPaid = true;
      break;
    }
    const left = Math.min(open, charge.amount);
    open = roundMoney(open - left);
    let day = days.at(-1);
    if (day?.date !== charge.date) {
      day = { date: charge.date, left: 0, items: [] };
      days.push(day);
    }
    day.left = roundMoney(day.left + left);
    day.items.push({ ...charge, left });
  }
  return { owed, days, older: open, hasPaid };
}

import { db } from '../db/database';
import type { Bill, BillingUnit, BillStatus, MealEntry, MealType, Room } from '../types/domain';
import { roundMoney } from './ledger';

export interface ReceiptLine {
  mealType?: MealType;
  /** Only for charges that are not a meal */
  description?: string;
  quantity: number;
  /** Missing when the meals were changed after the bill, because then only the sum is certain */
  unit?: BillingUnit;
  price?: number;
  amount: number;
}

/** What the picture of a bill shows */
export interface Receipt {
  billNumber: string;
  periodStart: string;
  periodEnd: string;
  lines: ReceiptLine[];
  charges: number;
  /** Below zero when the room had paid in advance */
  previous: number;
  discountOrExtra: number;
  total: number;
  paid: number;
  /** Closed without a payment, such as an amount Masi let go */
  takenOff: number;
  left: number;
  stillInAdvance: number;
}

const MEAL_ORDER = ['breakfast', 'lunch', 'dinner'];

/** By time of day, then bhakri before tiffin; charges that are not a meal come last */
function byMeal(a: ReceiptLine, b: ReceiptLine): number {
  const place = (l: ReceiptLine) => (l.mealType ? MEAL_ORDER.indexOf(l.mealType) : MEAL_ORDER.length);
  return (
    place(a) - place(b) ||
    (a.unit ?? '').localeCompare(b.unit ?? '') ||
    (a.price ?? 0) - (b.price ?? 0)
  );
}

export function toReceipt(bill: Bill, entries: MealEntry[]): Receipt {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const charges = roundMoney(bill.lineItems.reduce((sum, l) => sum + l.amount, 0));
  const net = roundMoney(charges + bill.previousOutstanding + bill.discountOrAdjustment);
  return {
    billNumber: bill.billNumber,
    periodStart: bill.periodStart,
    periodEnd: bill.periodEnd,
    lines: bill.lineItems.flatMap((line): ReceiptLine[] => {
      const { mealType, quantity, amount } = line;
      if (!mealType) return [{ description: line.description, quantity, amount }];
      const meals = line.mealEntryIds.flatMap((id) => byId.get(id) ?? []);
      const groups = new Map<string, ReceiptLine>();
      for (const { billingUnit: unit, priceSnapshot: price, totalQuantity, totalAmount } of meals) {
        const group = groups.get(`${unit}|${price}`) ?? { mealType, unit, price, quantity: 0, amount: 0 };
        group.quantity += totalQuantity;
        group.amount = roundMoney(group.amount + totalAmount);
        groups.set(`${unit}|${price}`, group);
      }
      const split = [...groups.values()];
      // A meal corrected later must not change what the bill says
      const isSame =
        split.reduce((sum, g) => sum + g.quantity, 0) === quantity &&
        roundMoney(split.reduce((sum, g) => sum + g.amount, 0)) === amount &&
        split.every((g) => roundMoney(g.quantity * g.price!) === g.amount);
      return isSame ? split : [{ mealType, quantity, amount }];
    }).sort(byMeal),
    charges,
    previous: bill.previousOutstanding,
    discountOrExtra: bill.discountOrAdjustment,
    total: bill.totalPayable,
    paid: bill.paidAmount,
    takenOff: Math.max(0, roundMoney(bill.totalPayable - bill.paidAmount - bill.remainingBalance)),
    left: bill.remainingBalance,
    stillInAdvance: Math.max(0, -net),
  };
}

/** A bill moved into a newer one, or not finished, would ask for the wrong amount */
export function canSendBill(status: BillStatus): boolean {
  return !['draft', 'cancelled', 'carried_forward'].includes(status);
}

export async function loadReceipt(billId: string): Promise<{ receipt: Receipt; room: Room } | null> {
  const bill = await db.bills.get(billId);
  const room = bill && (await db.rooms.get(bill.roomId));
  if (!bill || !room) return null;
  const entries = await db.mealEntries.bulkGet(bill.lineItems.flatMap((l) => l.mealEntryIds));
  return { receipt: toReceipt(bill, entries.filter((e) => e !== undefined)), room };
}

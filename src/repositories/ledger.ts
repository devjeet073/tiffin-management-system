import { db } from '../db/database';
import type { BalanceAdjustment, Bill, BillLineItem, MealEntry, MealType, Room } from '../types/domain';

/**
 * Money rules shared by bills, payments and adjustments. Call these inside a transaction.
 *
 * - A room's outstandingBalance is what it owes in total. Below zero means the room has credit.
 * - A bill's remainingBalance is the part of that still open on the bill.
 * - Money received closes bills oldest first. Whatever is left over stays on the room as credit.
 */

const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner'];
const OPEN_STATUSES: Bill['status'][] = ['finalized', 'partially_paid', 'overdue'];

export function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function touched() {
  return { updatedAt: new Date().toISOString(), syncStatus: 'local' as const };
}

/** Meals that are owed: approved, including those with a cancel or correction request undecided. */
export function isChargeable(entry: MealEntry): boolean {
  return ['approved', 'cancellation_requested', 'correction_requested'].includes(entry.status);
}

/** How the reason starts when a meal on a finished bill is changed. Stored, so do not reword. */
export const CORRECTION_REASON = 'Correction on finalized bill';
export const CANCELLATION_REASON = 'Approved cancellation for billed';

/** A balance change that only follows a meal's new price */
export function isMealCorrection({ reason }: BalanceAdjustment): boolean {
  return reason.startsWith(CORRECTION_REASON) || reason.startsWith(CANCELLATION_REASON);
}

export function buildMealLines(entries: MealEntry[]): BillLineItem[] {
  return MEAL_TYPES.flatMap((mealType) => {
    const group = entries.filter((e) => e.mealType === mealType && !e.coveredBySubscription);
    if (group.length === 0) return [];
    const quantity = group.reduce((sum, e) => sum + e.totalQuantity, 0);
    const amount = roundMoney(group.reduce((sum, e) => sum + e.totalAmount, 0));
    return [
      {
        id: crypto.randomUUID(),
        description: `${mealType.charAt(0).toUpperCase() + mealType.slice(1)} consumption`,
        mealType,
        quantity,
        unitPrice: quantity > 0 ? amount / quantity : 0,
        amount,
        mealEntryIds: group.map((e) => e.id),
      },
    ];
  });
}

export function billTotals(
  lineItems: BillLineItem[],
  previousOutstanding: number,
  discountOrAdjustment: number
) {
  const sum = (items: BillLineItem[]) => roundMoney(items.reduce((s, l) => s + l.amount, 0));
  const consumptionAmount = sum(lineItems.filter((l) => l.mealType));
  const subscriptionAmount = sum(lineItems.filter((l) => !l.mealType));
  /** Can be below zero, when credit or a discount is larger than the charges */
  const net = roundMoney(
    consumptionAmount + subscriptionAmount + previousOutstanding + discountOrAdjustment
  );
  const totalPayable = Math.max(0, net);
  return { net, consumptionAmount, subscriptionAmount, totalPayable, remainingBalance: totalPayable };
}

export async function changeRoomBalance(roomId: string, delta: number): Promise<void> {
  const room = await db.rooms.get(roomId);
  if (!room) throw new Error('Room not found');
  await db.rooms.update(roomId, {
    outstandingBalance: roundMoney(room.outstandingBalance + delta),
    ...touched(),
  });
}

/** A draft's lines as its meals are now, plus its plan charges */
export function draftLineItems(bill: Bill, linked: MealEntry[]): BillLineItem[] {
  return [
    ...buildMealLines(linked.filter(isChargeable)),
    ...bill.lineItems.filter((l) => !l.mealType),
  ];
}

/**
 * Whether finalizing a draft puts the room balance on it. Credit always comes off the next bill;
 * older dues only when the admin chose to carry them.
 */
export function carriesBalance(draft: Bill, room: Room): boolean {
  const wantsPrevious = draft.includesPreviousOutstanding ?? draft.previousOutstanding !== 0;
  return wantsPrevious || room.outstandingBalance < 0;
}

/** Brings a draft in line with its meals, which can still be corrected or cancelled. */
export async function refreshDraftLines(bill: Bill): Promise<Bill> {
  const linked = await db.mealEntries.where('billId').equals(bill.id).toArray();
  const lineItems = draftLineItems(bill, linked);
  const { net: _net, ...totals } = billTotals(
    lineItems,
    bill.previousOutstanding,
    bill.discountOrAdjustment
  );
  const updated: Bill = { ...bill, ...totals, lineItems, ...touched() };
  await db.bills.put(updated);
  return updated;
}

/** Finalizes a stored draft against the room balance as it is now, not as it was when drafted. */
export async function finalizeBill(billId: string, actorUserId: string): Promise<Bill> {
  const stored = await db.bills.get(billId);
  if (!stored || stored.status !== 'draft') throw new Error('This bill is already finalized.');
  const draft = await refreshDraftLines(stored);
  const room = await db.rooms.get(draft.roomId);
  if (!room) throw new Error('Room not found');

  const carries = carriesBalance(draft, room);
  const previousOutstanding = carries ? room.outstandingBalance : 0;
  const { net, ...totals } = billTotals(
    draft.lineItems,
    previousOutstanding,
    draft.discountOrAdjustment
  );

  if (carries) {
    // Their unpaid amount is now part of this bill, so it must not be collected twice
    for (const bill of await openBills(draft.roomId)) await markCarriedForward(bill);
  }
  const finalized: Bill = {
    ...draft,
    ...totals,
    previousOutstanding,
    status: totals.totalPayable === 0 ? 'paid' : 'finalized',
    finalizedAt: new Date().toISOString(),
    finalizedByUserId: actorUserId,
    ...touched(),
  };
  await db.bills.put(finalized);
  await changeRoomBalance(draft.roomId, net - previousOutstanding);
  return finalized;
}

async function markCarriedForward(bill: Bill): Promise<void> {
  await db.bills.update(bill.id, { status: 'carried_forward', remainingBalance: 0, ...touched() });
}

function finalizedOrder(bill: Bill): string {
  return bill.finalizedAt ?? bill.createdAt;
}

/** Unpaid bills of a room, oldest first. */
async function openBills(roomId: string): Promise<Bill[]> {
  const bills = (await db.bills.where('roomId').equals(roomId).toArray())
    .filter((b) => b.status !== 'draft' && b.status !== 'cancelled')
    .sort((a, b) => finalizedOrder(a).localeCompare(finalizedOrder(b)));

  // Older app versions left bills open after carrying them into a newer one
  const lastCarrying = bills.findLastIndex((b) => b.previousOutstanding > 0);
  const open: Bill[] = [];
  for (const [index, bill] of bills.entries()) {
    if (!OPEN_STATUSES.includes(bill.status) || bill.remainingBalance <= 0) continue;
    if (index < lastCarrying) await markCarriedForward(bill);
    else open.push(bill);
  }
  return open;
}

/**
 * Takes an amount off what the room owes: the room balance in full, and open bills as far as it
 * goes, starting with the preferred bill. Only real payments count as paid on a bill.
 */
export async function reduceDebt(
  roomId: string,
  amount: number,
  options: { isPayment: boolean; preferredBillId?: string }
): Promise<void> {
  await changeRoomBalance(roomId, -amount);

  const bills = await openBills(roomId);
  const preferred = bills.filter((b) => b.id === options.preferredBillId);
  const others = bills.filter((b) => b.id !== options.preferredBillId);
  let left = amount;
  for (const bill of [...preferred, ...others]) {
    if (left <= 0) break;
    const applied = Math.min(left, bill.remainingBalance);
    left = roundMoney(left - applied);
    const remainingBalance = roundMoney(bill.remainingBalance - applied);
    const paidAmount = options.isPayment ? roundMoney(bill.paidAmount + applied) : bill.paidAmount;
    await db.bills.update(bill.id, {
      paidAmount,
      remainingBalance,
      status: remainingBalance === 0 ? 'paid' : paidAmount > 0 ? 'partially_paid' : bill.status,
      ...touched(),
    });
  }
}

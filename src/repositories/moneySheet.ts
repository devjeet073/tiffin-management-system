import { db } from '../db/database';
import type { Bill, BillLineItem, MealEntry, Payment, Room, UserAccount } from '../types/domain';
import { todayIso } from '../utils/dateUtils';
import {
  billTotals,
  buildMealLines,
  carriesBalance,
  draftLineItems,
  isChargeable,
  roundMoney,
} from './ledger';
import { tiffinRepository } from './tiffinRepository';

export interface BillPreview {
  /** Set when an unfinished bill is waiting to be finished */
  draftId?: string;
  periodStart: string;
  periodEnd: string;
  lineItems: BillLineItem[];
  previousOutstanding: number;
  discountOrAdjustment: number;
  /** Can be below zero, when credit is larger than the charges */
  net: number;
}

export interface RoomMoney {
  room: Room;
  /** Everything owed so far: balance plus new meals. Below zero means paid in advance. */
  owed: number;
  /** Approved meals that are not on a finished bill yet */
  newMeals: number;
  /** What "Make bill" or "Finish bill" would do now */
  bill?: BillPreview;
  /** Fixed-price plans need the detailed bill form */
  hasPlan: boolean;
  /** Payments the customer reported that Masi has not answered yet, oldest first */
  reported: Payment[];
}

/** Works out one room's money. Masi and the customer both see the result of this function. */
export function roomMoney(
  room: Room,
  data: { entries: MealEntry[]; bills: Bill[]; payments: Payment[]; hasPlan: boolean },
  today: string
): RoomMoney {
  const bills = data.bills.filter((b) => b.roomId === room.id && !b.deletedAt);
  const finished = new Set(
    bills.filter((b) => b.status !== 'draft' && b.status !== 'cancelled').map((b) => b.id)
  );
  const unbilled = data.entries.filter(
    (e) =>
      e.roomId === room.id &&
      !e.deletedAt &&
      isChargeable(e) &&
      !e.coveredBySubscription &&
      !(e.billId && finished.has(e.billId))
  );
  const newMeals = roundMoney(unbilled.reduce((sum, e) => sum + e.totalAmount, 0));
  const draft = bills
    .filter((b) => b.status === 'draft')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];

  return {
    room,
    owed: roundMoney(room.outstandingBalance + newMeals),
    newMeals,
    bill: draft
      ? previewDraft(draft, room, data.entries)
      : previewNewBill(room, unbilled.filter((e) => !e.billId && e.mealDate <= today), today),
    hasPlan: data.hasPlan,
    reported: data.payments
      .filter((p) => p.roomId === room.id && p.status === 'pending' && !p.deletedAt)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  };
}

function previewNewBill(room: Room, meals: MealEntry[], today: string): BillPreview | undefined {
  const lineItems = buildMealLines(meals);
  if (lineItems.length === 0) return undefined;
  const previousOutstanding = room.outstandingBalance;
  return {
    periodStart: meals.reduce((first, e) => (e.mealDate < first ? e.mealDate : first), today),
    periodEnd: today,
    lineItems,
    previousOutstanding,
    discountOrAdjustment: 0,
    net: billTotals(lineItems, previousOutstanding, 0).net,
  };
}

function previewDraft(draft: Bill, room: Room, entries: MealEntry[]): BillPreview {
  const lineItems = draftLineItems(draft, entries.filter((e) => e.billId === draft.id));
  const previousOutstanding = carriesBalance(draft, room) ? room.outstandingBalance : 0;
  return {
    draftId: draft.id,
    periodStart: draft.periodStart,
    periodEnd: draft.periodEnd,
    lineItems,
    previousOutstanding,
    discountOrAdjustment: draft.discountOrAdjustment,
    net: billTotals(lineItems, previousOutstanding, draft.discountOrAdjustment).net,
  };
}

/** Every open room, and closed rooms with money left, highest amount first */
export async function loadMoney(): Promise<RoomMoney[]> {
  const [rooms, entries, bills, payments, plans] = await Promise.all([
    db.rooms.toArray(),
    db.mealEntries.toArray(),
    db.bills.toArray(),
    db.payments.toArray(),
    db.subscriptions.toArray(),
  ]);
  const today = todayIso();
  return rooms
    .filter((r) => !r.deletedAt)
    .map((room) => {
      const hasPlan = plans.some((p) => p.roomId === room.id && p.isActive && !p.deletedAt);
      return roomMoney(room, { entries, bills, payments, hasPlan }, today);
    })
    .filter((m) => m.room.isActive || m.owed !== 0 || m.reported.length > 0)
    .sort(
      (a, b) =>
        b.owed - a.owed ||
        a.room.roomNumber.localeCompare(b.room.roomNumber, undefined, { numeric: true })
    );
}

/** Only rooms that owe: one room's advance does not pay for another room */
export function totalToCollect(rows: RoomMoney[]): number {
  return roundMoney(rows.reduce((sum, m) => sum + Math.max(0, m.owed), 0));
}

/** Makes the previewed bill final, or finishes the draft it was made from. Returns its id. */
export async function makeBill(
  roomId: string,
  preview: BillPreview,
  actor: UserAccount
): Promise<string> {
  if (preview.draftId) {
    await tiffinRepository.finalizeDraftBill(preview.draftId, actor);
    return preview.draftId;
  }
  const bill = await tiffinRepository.generateBill(
    {
      roomId,
      // Has no effect without fixed-price plans, and those use the detailed form
      frequency: 'monthly',
      periodStart: preview.periodStart,
      periodEnd: preview.periodEnd,
      includePreviousOutstanding: true,
      discountOrAdjustment: 0,
      finalizeImmediately: true,
    },
    actor
  );
  return bill.id;
}

/** The server refuses more than this from a customer */
export const MAX_AMOUNT = 1_000_000;

/** Reads a typed amount, also in Gujarati digits. Null when it is not a usable amount. */
export function parseAmount(text: string): number | null {
  const plain = text
    .replace(/[૦-૯]/g, (d) => String(d.charCodeAt(0) - '૦'.charCodeAt(0)))
    .replace(/[,\s₹]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
  const amount = Number(plain);
  return amount > 0 && amount <= MAX_AMOUNT ? amount : null;
}

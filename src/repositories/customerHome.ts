import { db } from '../db/database';
import type {
  MealEntry,
  MealRequest,
  MealType,
  MemberAllocation,
  Payment,
  PaymentMethod,
  UserAccount,
} from '../types/domain';
import { todayIso } from '../utils/dateUtils';
import { isChargeable, roundMoney } from './ledger';
import { roomMoney, type RoomMoney } from './moneySheet';
import { tiffinRepository } from './tiffinRepository';

export interface CustomerMeal {
  entry: MealEntry;
  /** The room's number, or a member's own number when the meal is split by person */
  quantity: number;
  /** What that number costs. Nothing while Masi has not approved it, or when a plan covers it. */
  price: number;
}

export interface CustomerHome {
  money: RoomMoney;
  /** One item for each active meal; no meals means Masi has not entered it yet */
  today: { mealType: MealType; meals: CustomerMeal[] }[];
  /** The latest mistake this room reported, with the meal it is about */
  lastMistake?: { request: MealRequest; entry: MealEntry };
  /** The latest payment this room reported */
  lastReport?: Payment;
}

const newestFirst = <T extends { createdAt: string }>(rows: T[]) =>
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** The meals a customer or family member may see, newest first */
export function toCustomerMeals(entries: MealEntry[], user: UserAccount): CustomerMeal[] {
  return entries
    .filter((e) => !e.deletedAt && !['cancelled', 'rejected', 'draft'].includes(e.status))
    .sort((a, b) => `${b.mealDate}${b.createdAt}`.localeCompare(`${a.mealDate}${a.createdAt}`))
    .map((entry) => {
      const quantity =
        user.role === 'member' && entry.entryMode === 'detailed'
          ? (entry.memberAllocations.find((a) => a.memberId === user.memberId)?.quantity ?? 0)
          : entry.totalQuantity;
      return { entry, quantity, price: priceFor(entry, quantity) };
    });
}

function priceFor(entry: MealEntry, quantity: number): number {
  if (!isChargeable(entry) || entry.coveredBySubscription) return 0;
  return quantity === entry.totalQuantity
    ? entry.totalAmount
    : roundMoney(quantity * entry.priceSnapshot);
}

export async function loadCustomerHome(
  user: UserAccount,
  activeMealTypes: MealType[],
  today: string
): Promise<CustomerHome | null> {
  const { roomId } = user;
  const room = roomId ? await db.rooms.get(roomId) : undefined;
  if (!roomId || !room) return null;
  const inRoom = <T extends { deletedAt?: string | null }>(rows: T[]) =>
    rows.filter((r) => !r.deletedAt);
  const [entries, bills, payments, requests] = await Promise.all([
    db.mealEntries.where('roomId').equals(roomId).toArray().then(inRoom),
    db.bills.where('roomId').equals(roomId).toArray().then(inRoom),
    db.payments.where('roomId').equals(roomId).toArray().then(inRoom),
    db.mealRequests.where('roomId').equals(roomId).toArray().then(inRoom),
  ]);

  const meals = toCustomerMeals(entries, user);

  // Masi's own changes to billed meals are stored as requests too, but nobody reported those
  const [mistake] = newestFirst(
    requests.filter((r) => r.requestedByUserId !== r.reviewedByUserId)
  );
  const mistakeEntry = mistake && entries.find((e) => e.id === mistake.mealEntryId);

  return {
    money: roomMoney(room, { entries, bills, payments, hasPlan: false }, today),
    today: activeMealTypes.map((mealType) => ({
      mealType,
      meals: meals.filter(
        ({ entry }) => entry.mealDate === today && entry.mealType === mealType
      ),
    })),
    lastMistake: mistakeEntry && { request: mistake, entry: mistakeEntry },
    lastReport: newestFirst(payments).find((p) => p.submittedByRole !== 'admin'),
  };
}

/** Everyone who can be given a number on a split meal: those on it, then the others in the room */
export async function loadSplitPeople(entry: MealEntry): Promise<MemberAllocation[]> {
  const members = await db.members.where('roomId').equals(entry.roomId).toArray();
  const others = members.filter(
    (m) =>
      m.isActive && !m.deletedAt && !entry.memberAllocations.some((a) => a.memberId === m.id)
  );
  return [
    ...entry.memberAllocations,
    ...others.map((m) => ({ memberId: m.id, memberName: m.name, quantity: 0 })),
  ];
}

/** Asks Masi to correct a meal, or to remove it when nobody took it. */
export async function reportMistake(
  entryId: string,
  right: { quantity: number; people: MemberAllocation[] },
  actor: UserAccount
): Promise<void> {
  const entry = await db.mealEntries.get(entryId);
  if (entry?.status !== 'approved') throw new Error('This meal cannot be changed now.');
  if (right.quantity === 0) {
    await tiffinRepository.requestCancellation(entryId, 'Did not take this', actor);
    return;
  }
  await tiffinRepository.requestCorrection(
    {
      mealEntryId: entryId,
      reason: 'Number is wrong',
      requestedTotalQuantity: right.quantity,
      requestedMemberAllocations: entry.entryMode === 'detailed' ? right.people : [],
    },
    actor
  );
}

/** Tells Masi about a payment. Only one can wait for an answer at a time. */
export async function reportPayment(
  roomId: string,
  input: { amount: number; method: PaymentMethod; reference: string },
  actor: UserAccount
): Promise<void> {
  const waiting = await db.payments
    .where('roomId')
    .equals(roomId)
    .filter((p) => p.status === 'pending' && !p.deletedAt)
    .count();
  if (waiting > 0) throw new Error('A payment is already waiting for an answer.');
  await tiffinRepository.recordPayment(
    {
      roomId,
      amount: input.amount,
      method: input.method,
      paymentDate: todayIso(),
      transactionRef: input.method === 'upi' ? input.reference : undefined,
    },
    actor
  );
}

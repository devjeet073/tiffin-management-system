import { db } from '../db/database';
import type {
  AppNotification,
  Bill,
  MealEntry,
  MealRequest,
  Payment,
  Room,
  UserAccount,
} from '../types/domain';
import { formatDateIso } from '../utils/dateUtils';

/** Older ones stay on the phone but nobody scrolls that far */
const MAX_SHOWN = 100;

/** A message with the records it is about, so that it can be told in the reader's language */
export interface Message {
  notification: AppNotification;
  room?: Room;
  entry?: MealEntry;
  request?: MealRequest;
  payment?: Payment;
  bill?: Bill;
}

export interface MessageDay {
  /** YYYY-MM-DD */
  date: string;
  messages: Message[];
}

export function isMessageFor(n: AppNotification, user: UserAccount): boolean {
  if (n.deletedAt) return false;
  if (n.recipientRole === 'all') return true;
  if (user.role === 'admin') return n.recipientRole === 'admin';
  return (
    n.recipientRoomId === user.roomId &&
    (n.recipientRole === user.role || n.recipientRole === 'customer')
  );
}

/** Newest first, by the day they came */
export async function loadMessages(user: UserAccount): Promise<MessageDay[]> {
  const all = await db.notifications.orderBy('createdAt').reverse().toArray();
  const shown = all.filter((n) => isMessageFor(n, user)).slice(0, MAX_SHOWN);
  const messages = await Promise.all(shown.map(withRecords));
  const days: MessageDay[] = [];
  for (const message of messages) {
    const date = formatDateIso(new Date(message.notification.createdAt));
    const day = days.at(-1);
    if (day?.date === date) day.messages.push(message);
    else days.push({ date, messages: [message] });
  }
  return days;
}

async function withRecords(notification: AppNotification): Promise<Message> {
  const { eventType, relatedId: id = '' } = notification;
  const message: Message = { notification };
  if (eventType === 'bill_generated') message.bill = await db.bills.get(id);
  else if (eventType.startsWith('payment_')) message.payment = await db.payments.get(id);
  else if (eventType.startsWith('meal_')) message.entry = await db.mealEntries.get(id);
  else if (eventType !== 'balance_reminder') {
    message.request = await db.mealRequests.get(id);
    message.entry = message.request && (await db.mealEntries.get(message.request.mealEntryId));
  }
  const roomId =
    (message.bill ?? message.payment ?? message.entry)?.roomId ?? notification.recipientRoomId;
  message.room = roomId ? await db.rooms.get(roomId) : undefined;
  return message;
}

import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../src/db/database';
import { reportMistake } from '../src/repositories/customerHome';
import { isMessageFor, loadMessages } from '../src/repositories/messages';
import { tiffinRepository as repo } from '../src/repositories/tiffinRepository';
import type { Room } from '../src/types/domain';
import { todayIso } from '../src/utils/dateUtils';
import { isRoomPhoto, knownPhotoHashes, withKnownPhotos } from '../src/utils/roomPhoto';
import { addMeal, startFresh, user } from './testData';

const today = todayIso();
const masi = user('admin');
const customer = user('customer', '101');
const PHOTO = 'data:image/jpeg;base64,AAAA';

beforeEach(startFresh);

it('finds the room and records of each message', async () => {
  const meal = await addMeal('101', today, 4);
  await reportMistake(meal.id, { quantity: 2, people: [] }, customer);
  await repo.recordPayment({ roomId: '101', amount: 40, method: 'upi', paymentDate: today }, customer);
  const [day] = await loadMessages(masi);
  expect(day.date).toBe(today);
  expect(day.messages).toHaveLength(2);
  expect(day.messages.every((m) => m.room?.id === '101')).toBe(true);
  expect(day.messages.find((m) => m.payment)?.payment).toMatchObject({ amount: 40 });
  expect(day.messages.find((m) => m.request)?.entry?.id).toBe(meal.id);
});

it('marks only the own messages as read, not those of the customers', async () => {
  await addMeal('101', today, 3, {}, customer);
  await repo.sendBalanceReminder('101');
  const all = () => db.notifications.toArray();
  expect((await all()).map((n) => n.recipientRole).sort()).toEqual(['admin', 'customer']);
  await repo.markAllNotificationsRead(masi);
  for (const n of await all()) expect(n.isRead).toBe(isMessageFor(n, masi));
});

it('accepts only small JPEG photos', () => {
  expect(isRoomPhoto(PHOTO)).toBe(true);
  expect(isRoomPhoto('')).toBe(true);
  for (const bad of [
    undefined, 5, 'https://x.y/z.jpg', 'data:image/svg+xml;base64,AAAA', `${PHOTO}" onerror="x`,
    `data:image/jpeg;base64,${'A'.repeat(60_000)}`,
  ]) expect(isRoomPhoto(bad)).toBe(false);
});

it('keeps a photo the server left out, and asks again when it is another one', () => {
  const room = (extra: Partial<Room>) => ({ id: '1', syncStatus: 'synced', ...extra }) as Room;
  const local = [room({ photo: PHOTO, photoHash: 'a' })];
  expect(knownPhotoHashes(local)).toBe('a');
  expect(knownPhotoHashes([room({ photo: PHOTO, photoHash: 'a', syncStatus: 'local' })])).toBe('');
  expect(withKnownPhotos([room({ photoHash: 'a' })], local)[0].photo).toBe(PHOTO);
  expect(withKnownPhotos([room({ photoHash: 'b' })], local)[0]).toMatchObject({ photoHash: undefined });
  expect(withKnownPhotos([room({ photo: '' })], local)[0].photo).toBe('');
});

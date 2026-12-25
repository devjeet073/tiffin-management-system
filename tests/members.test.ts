import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '../src/db/database';
import { loadSplitPeople } from '../src/repositories/customerHome';
import { tiffinRepository as repo } from '../src/repositories/tiffinRepository';
import { todayIso } from '../src/utils/dateUtils';
import { addMeal, startFresh } from './testData';

beforeEach(startFresh);

it('deletes a member and their sign-in, for other phones too, and keeps old meals', async () => {
  const gone = await repo.addRoomMember({ roomId: '101', name: 'Asha', canLogin: true });
  const other = await repo.addRoomMember({ roomId: '101', name: 'Ravi', canLogin: true });
  const meal = await addMeal('101', todayIso(), 0, {
    entryMode: 'detailed',
    memberAllocations: [{ memberId: gone.id, memberName: 'Asha', quantity: 2 }],
  });
  await db.members.toCollection().modify({ syncStatus: 'synced' });
  await repo.deleteRoomMember(gone.id);

  const mark = { isActive: false, deletedAt: expect.any(String), syncStatus: 'local' };
  expect(await db.members.get(gone.id)).toMatchObject({ ...mark, name: 'Asha' });
  const users = await db.users.toArray();
  expect(users.find((u) => u.memberId === gone.id)).toMatchObject(mark);
  expect(users.find((u) => u.memberId === other.id)).toMatchObject({ isActive: true });
  expect(await db.mealEntries.get(meal.id)).toEqual(meal);
  // Still on the meal they took, but not offered for others
  expect((await loadSplitPeople(meal)).map((p) => p.memberName)).toEqual(['Asha', 'Ravi']);
  expect((await loadSplitPeople({ ...meal, memberAllocations: [] })).map((p) => p.memberName)).toEqual(['Ravi']);
});

it('does not delete the main customer of a room', async () => {
  const member = await repo.addRoomMember({ roomId: '101', name: 'Main' });
  await db.members.update(member.id, { isPrimary: true });
  await expect(repo.deleteRoomMember(member.id)).rejects.toThrow('main customer');
  expect((await db.members.get(member.id))!.isActive).toBe(true);
});

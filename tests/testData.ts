import { db } from '../src/db/database';
import { tiffinRepository as repo } from '../src/repositories/tiffinRepository';
import type { MealEntry, UserAccount } from '../src/types/domain';

export const user = (role: 'admin' | 'customer', roomId?: string): UserAccount => ({
  id: role, name: role, role, roomId, phone: '', isActive: true, createdAt: '', updatedAt: '',
});

/** Empties the database and adds rooms 101, 102 and 103, with their number as id */
export async function startFresh(): Promise<void> {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.settings.put({
    id: 'default', createdAt: '', updatedAt: '', businessName: '', adminName: '', adminPhone: '', upiId: '',
    billingUnit: 'bhakri', bhakriPrice: 25, tiffinPrice: 85, weekStartDay: 1, language: 'gu',
    activeMealTypes: ['lunch', 'dinner'], currencySymbol: '₹',
  });
  for (const n of ['101', '102', '103']) {
    await db.rooms.add({
      id: n, createdAt: '', updatedAt: '', roomNumber: n, name: `Room ${n}`, primaryCustomerName: n,
      contactPhone: '', billingMode: 'consumption', mealPreferences: '', outstandingBalance: 0, isActive: true,
    });
  }
}

export const addMeal = (
  roomId: string, mealDate: string, totalQuantity: number, extra = {}, actor = user('admin')
): Promise<MealEntry> =>
  repo.createMealEntry(
    { roomId, mealType: 'lunch', mealDate, entryMode: 'quick', totalQuantity, memberAllocations: [], ...extra },
    actor
  );

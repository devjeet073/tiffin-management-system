import Dexie, { type Table } from 'dexie';
import type {
  AppNotification,
  AppSettings,
  BalanceAdjustment,
  Bill,
  MealEntry,
  MealRequest,
  Payment,
  PricingRule,
  RecurringSchedule,
  Room,
  RoomMember,
  SubscriptionPlan,
  UserAccount,
} from '../types/domain';

export class TiffinDatabase extends Dexie {
  settings!: Table<AppSettings, string>;
  users!: Table<UserAccount, string>;
  rooms!: Table<Room, string>;
  members!: Table<RoomMember, string>;
  pricingRules!: Table<PricingRule, string>;
  subscriptions!: Table<SubscriptionPlan, string>;
  recurringSchedules!: Table<RecurringSchedule, string>;
  mealEntries!: Table<MealEntry, string>;
  mealRequests!: Table<MealRequest, string>;
  bills!: Table<Bill, string>;
  payments!: Table<Payment, string>;
  balanceAdjustments!: Table<BalanceAdjustment, string>;
  notifications!: Table<AppNotification, string>;

  constructor() {
    super('tiffin_management_db');
    this.version(1).stores({
      settings: 'id',
      users: 'id, role, roomId, isActive',
      rooms: 'id, roomNumber, isActive',
      members: 'id, roomId, isPrimary, isActive',
      pricingRules: 'id, scope, roomId, mealType, effectiveFrom, isActive',
      subscriptions: 'id, roomId, frequency, isActive, startDate, endDate',
      recurringSchedules: 'id, roomId, mealType, isActive',
      mealEntries: 'id, roomId, mealType, mealDate, status, billId',
      mealRequests: 'id, type, mealEntryId, roomId, status',
      bills: 'id, billNumber, roomId, frequency, status, periodStart, periodEnd, createdAt',
      payments: 'id, roomId, billId, status, paymentDate, method, createdAt',
      balanceAdjustments: 'id, roomId, billId, action, date, createdAt',
      notifications: 'id, recipientRole, recipientRoomId, isRead, createdAt',
    });
    this.version(2).stores({
      bills: 'id, billNumber, roomId, frequency, status, periodStart, periodEnd, createdAt',
      payments: 'id, roomId, billId, status, paymentDate, method, createdAt',
      balanceAdjustments: 'id, roomId, billId, action, date, createdAt',
    });
  }
}

export const db = new TiffinDatabase();

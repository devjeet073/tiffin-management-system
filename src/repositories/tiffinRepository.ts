import { db } from '../db/database';
import type {
  AppNotification,
  AppSettings,
  AuditRecord,
  BalanceAction,
  BalanceAdjustment,
  BaseEntity,
  Bill,
  BillLineItem,
  BillingFrequency,
  BillingUnit,
  DatabaseBackupPayload,
  MealEntry,
  MealEntryMode,
  MealRequest,
  MealType,
  MemberAllocation,
  Payment,
  PaymentMethod,
  PricingRule,
  RecurringSchedule,
  Room,
  RoomMember,
  SubscriptionPlan,
  UserAccount,
} from '../types/domain';
import { getWeekday, todayIso } from '../utils/dateUtils';
import {
  billTotals,
  buildMealLines,
  CANCELLATION_REASON,
  changeRoomBalance,
  CORRECTION_REASON,
  finalizeBill,
  isChargeable,
  reduceDebt,
  refreshDraftLines,
  roundMoney,
} from './ledger';
import { isMessageFor } from './messages';

/** The room already has this meal on this date. The admin can choose to add another one. */
export class DuplicateMealError extends Error {
  readonly existing: MealEntry;

  constructor(existing: MealEntry) {
    super('This meal is already entered for this room and date.');
    this.name = 'DuplicateMealError';
    this.existing = existing;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeBase() {
  const ts = nowIso();
  return {
    id: crypto.randomUUID(),
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    syncStatus: 'local' as const,
  };
}

function buildAudit(
  action: string,
  actor: Pick<UserAccount, 'id' | 'name' | 'role'>,
  notes?: string
): AuditRecord {
  return {
    id: crypto.randomUUID(),
    action,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    timestamp: nowIso(),
    notes,
  };
}

async function emitNotification(
  input: Omit<AppNotification, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'syncStatus' | 'isRead'>
): Promise<void> {
  await db.notifications.add({
    ...makeBase(),
    ...input,
    isRead: false,
  });
}

/** Tells the customer about a finished bill. Unfinished ones are Masi's own business. */
async function announceBill(bill: Bill, room: Room): Promise<void> {
  await emitNotification({
    recipientRole: 'customer',
    recipientRoomId: room.id,
    eventType: 'bill_generated',
    title: `New Bill ${bill.billNumber}`,
    message: `${room.name}: bill (${bill.periodStart} to ${bill.periodEnd}) total ₹${bill.totalPayable}.`,
    relatedId: bill.id,
  });
}

function notifyDataChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tiffin-data-changed'));
  }
}

/** Applies a decision to a request. False when it was already decided. */
async function decideMealRequest(
  req: MealRequest,
  decision: 'approved' | 'rejected',
  actor: UserAccount,
  reviewNotes?: string
): Promise<boolean> {
  return db.transaction(
    'rw',
    [db.mealRequests, db.mealEntries, db.balanceAdjustments, db.rooms, db.bills],
    async () => {
      // Checked inside the transaction so a double tap cannot credit the room twice
      const current = await db.mealRequests.get(req.id);
      const meal = await db.mealEntries.get(req.mealEntryId);
      if (!meal || current?.status !== 'pending') return false;

      const linkedBill = meal.billId ? await db.bills.get(meal.billId) : undefined;
      const isFinalizedBill =
        linkedBill && linkedBill.status !== 'draft' && linkedBill.status !== 'cancelled';
      const ts = nowIso();
      await db.mealRequests.update(req.id, {
        status: decision,
        reviewedByUserId: actor.id,
        reviewedAt: ts,
        reviewNotes: reviewNotes?.trim() ?? '',
        appliesToFinalizedBillId: isFinalizedBill ? linkedBill.id : undefined,
        updatedAt: ts,
        syncStatus: 'local',
      });

      const change: Partial<MealEntry> = { status: 'approved' };
      let delta = 0;
      let auditNote = reviewNotes;
      let reason = '';
      if (decision === 'approved' && req.type === 'cancellation') {
        change.status = 'cancelled';
        delta = -meal.totalAmount;
        reason = `${CANCELLATION_REASON} ${meal.mealType} on ${meal.mealDate} (Bill ${linkedBill?.billNumber})`;
      } else if (decision === 'approved') {
        const quantity = req.requestedTotalQuantity ?? meal.totalQuantity;
        change.totalQuantity = quantity;
        change.memberAllocations = req.requestedMemberAllocations ?? meal.memberAllocations;
        change.totalAmount = meal.coveredBySubscription
          ? 0
          : roundMoney(quantity * meal.priceSnapshot);
        delta = roundMoney(change.totalAmount - meal.totalAmount);
        auditNote = `Updated qty ${meal.totalQuantity} → ${quantity}`;
        reason = `${CORRECTION_REASON} ${linkedBill?.billNumber}: ${meal.mealType} (${meal.mealDate}) qty ${meal.totalQuantity} → ${quantity}`;
      }
      await db.mealEntries.update(meal.id, {
        ...change,
        auditTrail: [
          ...meal.auditTrail,
          buildAudit(`${req.type}_${decision}`, actor, auditNote),
        ],
        updatedAt: ts,
        syncStatus: 'local',
      });

      if (linkedBill?.status === 'draft') {
        await refreshDraftLines(linkedBill);
      } else if (isFinalizedBill && delta !== 0) {
        // The issued bill keeps its lines; the difference is a traceable adjustment
        await db.balanceAdjustments.add({
          ...makeBase(),
          roomId: meal.roomId,
          billId: linkedBill.id,
          action: 'adjustment',
          amount: delta,
          reason,
          date: todayIso(),
          adminUserId: actor.id,
          adminName: actor.name,
        });
        if (delta < 0) {
          await reduceDebt(meal.roomId, -delta, {
            isPayment: false,
            preferredBillId: linkedBill.id,
          });
        } else {
          await changeRoomBalance(meal.roomId, delta);
        }
      }
      return true;
    }
  );
}

const READ_ONLY_METHODS = new Set([
  'getSettings',
  'resolveMealPrice',
  'isMealCoveredBySubscription',
  'getPendingScheduleOccurrences',
  'exportBackupJson',
]);

const rawRepository = {
  async getSettings(): Promise<AppSettings | undefined> {
    return db.settings.get('default');
  },

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const existing = await db.settings.get('default');
    if (!existing) {
      throw new Error('App settings not initialized');
    }
    const updated: AppSettings = {
      ...existing,
      ...patch,
      updatedAt: nowIso(),
      syncStatus: 'local',
    };
    await db.settings.put(updated);
    return updated;
  },

  async updateProfile(
    userId: string,
    input: { name: string; phone: string; businessName?: string; upiId?: string }
  ): Promise<void> {
    const user = await db.users.get(userId);
    const ts = nowIso();
    const cleanName = input.name.trim();
    const cleanPhone = input.phone.trim();

    await db.transaction('rw', db.users, db.members, db.rooms, db.settings, async () => {
      if (user) {
        await db.users.update(userId, {
          name: cleanName,
          phone: cleanPhone,
          updatedAt: ts,
          syncStatus: 'local',
        });

        if (user.memberId) {
          await db.members.update(user.memberId, {
            name: cleanName,
            phone: cleanPhone || undefined,
            updatedAt: ts,
            syncStatus: 'local',
          });
        }

        if (user.role === 'customer' && user.roomId) {
          await db.rooms.update(user.roomId, {
            primaryCustomerName: cleanName,
            contactPhone: cleanPhone,
            updatedAt: ts,
            syncStatus: 'local',
          });
        }
      }

      if (user?.role === 'admin' && (input.businessName !== undefined || input.upiId !== undefined)) {
        const existing = await db.settings.get('default');
        if (existing) {
          await db.settings.put({
            ...existing,
            adminName: cleanName,
            adminPhone: cleanPhone,
            businessName: input.businessName?.trim() || existing.businessName,
            upiId: input.upiId?.trim() ?? existing.upiId,
            updatedAt: ts,
            syncStatus: 'local',
          });
        }
      }
    });
  },

  // --- Rooms & Members ---
  async createRoom(input: {
    roomNumber: string;
    name: string;
    primaryCustomerName: string;
    contactPhone: string;
    billingMode: 'consumption' | 'subscription';
    mealPreferences?: string;
    photo?: string;
    initialMembers?: { name: string; phone?: string; canLogin?: boolean }[];
  }): Promise<Room> {
    const roomId = crypto.randomUUID();
    const primaryUserId = crypto.randomUUID();
    const primaryMemberId = crypto.randomUUID();
    const ts = nowIso();

    const room: Room = {
      id: roomId,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
      syncStatus: 'local',
      roomNumber: input.roomNumber.trim(),
      name: input.name.trim() || `Room ${input.roomNumber.trim()}`,
      primaryCustomerId: primaryUserId,
      primaryCustomerName: input.primaryCustomerName.trim(),
      contactPhone: input.contactPhone.trim(),
      billingMode: input.billingMode,
      mealPreferences: input.mealPreferences?.trim() ?? '',
      outstandingBalance: 0,
      isActive: true,
      photo: input.photo ?? '',
    };

    const primaryMember: RoomMember = {
      id: primaryMemberId,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
      syncStatus: 'local',
      roomId,
      name: input.primaryCustomerName.trim(),
      phone: input.contactPhone.trim(),
      isPrimary: true,
      canLogin: true,
      isActive: true,
    };

    const primaryUser: UserAccount = {
      id: primaryUserId,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
      syncStatus: 'local',
      name: input.primaryCustomerName.trim(),
      phone: input.contactPhone.trim(),
      role: 'customer',
      roomId,
      memberId: primaryMemberId,
      isActive: true,
    };

    await db.transaction('rw', db.rooms, db.members, db.users, async () => {
      await db.rooms.add(room);
      await db.members.add(primaryMember);
      await db.users.add(primaryUser);

      for (const m of input.initialMembers ?? []) {
        if (!m.name.trim()) continue;
        const mId = crypto.randomUUID();
        await db.members.add({
          id: mId,
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
          syncStatus: 'local',
          roomId,
          name: m.name.trim(),
          phone: m.phone?.trim(),
          isPrimary: false,
          canLogin: Boolean(m.canLogin),
          isActive: true,
        });
        if (m.canLogin) {
          await db.users.add({
            id: crypto.randomUUID(),
            createdAt: ts,
            updatedAt: ts,
            deletedAt: null,
            syncStatus: 'local',
            name: m.name.trim(),
            phone: m.phone?.trim() ?? '',
            role: 'member',
            roomId,
            memberId: mId,
            isActive: true,
          });
        }
      }
    });

    return room;
  },

  async updateRoom(roomId: string, patch: Partial<Room>): Promise<void> {
    const ts = nowIso();
    await db.transaction('rw', db.rooms, db.members, db.users, async () => {
      const existing = await db.rooms.get(roomId);
      await db.rooms.update(roomId, { ...patch, updatedAt: ts, syncStatus: 'local' });

      if (
        existing &&
        (patch.primaryCustomerName !== undefined || patch.contactPhone !== undefined)
      ) {
        const nextName = patch.primaryCustomerName ?? existing.primaryCustomerName;
        const nextPhone = patch.contactPhone ?? existing.contactPhone;

        if (existing.primaryCustomerId) {
          await db.users.update(existing.primaryCustomerId, {
            name: nextName,
            phone: nextPhone,
            updatedAt: ts,
            syncStatus: 'local',
          });
        }

        const roomMembers = await db.members.where('roomId').equals(roomId).toArray();
        const primaryMember = roomMembers.find((m) => m.isPrimary);
        if (primaryMember) {
          await db.members.update(primaryMember.id, {
            name: nextName,
            phone: nextPhone,
            updatedAt: ts,
            syncStatus: 'local',
          });
        }
      }
    });
  },

  async addRoomMember(input: {
    roomId: string;
    name: string;
    phone?: string;
    canLogin?: boolean;
  }): Promise<RoomMember> {
    const member: RoomMember = {
      ...makeBase(),
      roomId: input.roomId,
      name: input.name.trim(),
      phone: input.phone?.trim(),
      isPrimary: false,
      canLogin: Boolean(input.canLogin),
      isActive: true,
    };
    await db.transaction('rw', db.members, db.users, async () => {
      await db.members.add(member);
      if (input.canLogin) {
        await db.users.add({
          ...makeBase(),
          name: member.name,
          phone: member.phone ?? '',
          role: 'member',
          roomId: input.roomId,
          memberId: member.id,
          isActive: true,
        });
      }
    });
    return member;
  },

  async toggleMemberActive(memberId: string, isActive: boolean): Promise<void> {
    await db.members.update(memberId, { isActive, updatedAt: nowIso(), syncStatus: 'local' });
  },

  async updateRoomMember(
    memberId: string,
    patch: { name: string; phone?: string; canLogin: boolean; isActive: boolean }
  ): Promise<void> {
    const member = await db.members.get(memberId);
    if (!member) return;
    const ts = nowIso();
    const cleanName = patch.name.trim();
    const cleanPhone = patch.phone?.trim() ?? '';

    await db.transaction('rw', db.members, db.users, db.rooms, async () => {
      await db.members.update(memberId, {
        name: cleanName,
        phone: cleanPhone || undefined,
        canLogin: member.isPrimary ? true : patch.canLogin,
        isActive: member.isPrimary ? true : patch.isActive,
        updatedAt: ts,
        syncStatus: 'local',
      });

      if (member.isPrimary) {
        const room = await db.rooms.get(member.roomId);
        await db.rooms.update(member.roomId, {
          primaryCustomerName: cleanName,
          contactPhone: cleanPhone,
          updatedAt: ts,
          syncStatus: 'local',
        });
        if (room?.primaryCustomerId) {
          await db.users.update(room.primaryCustomerId, {
            name: cleanName,
            phone: cleanPhone,
            updatedAt: ts,
            syncStatus: 'local',
          });
        }
        return;
      }

      const existingUsers = await db.users.toArray();
      const linkedUser = existingUsers.find((u) => u.memberId === memberId);

      if (patch.canLogin) {
        if (linkedUser) {
          await db.users.update(linkedUser.id, {
            name: cleanName,
            phone: cleanPhone,
            isActive: patch.isActive,
            updatedAt: ts,
            syncStatus: 'local',
          });
        } else {
          await db.users.add({
            ...makeBase(),
            name: cleanName,
            phone: cleanPhone,
            role: 'member',
            roomId: member.roomId,
            memberId,
            isActive: patch.isActive,
          });
        }
      } else if (linkedUser) {
        await db.users.update(linkedUser.id, {
          name: cleanName,
          phone: cleanPhone,
          isActive: false,
          updatedAt: ts,
          syncStatus: 'local',
        });
      }
    });
  },

  /**
   * The person leaves the lists and can no longer sign in. The record is only marked, so that
   * other phones hear of it and old meals keep the name.
   */
  async deleteRoomMember(memberId: string): Promise<void> {
    const ts = nowIso();
    const gone = { isActive: false, deletedAt: ts, updatedAt: ts, syncStatus: 'local' as const };
    await db.transaction('rw', db.members, db.users, async () => {
      const member = await db.members.get(memberId);
      if (!member || member.deletedAt) return;
      if (member.isPrimary) throw new Error('The main customer of a room cannot be deleted.');
      await db.members.update(memberId, { ...gone, canLogin: false });
      await db.users.filter((u) => u.memberId === memberId).modify(gone);
    });
  },

  async enableMemberLogin(memberId: string): Promise<void> {
    const member = await db.members.get(memberId);
    if (!member) return;
    const ts = nowIso();
    await db.transaction('rw', db.members, db.users, async () => {
      await db.members.update(memberId, {
        canLogin: true,
        updatedAt: ts,
        syncStatus: 'local',
      });
      const existingUsers = await db.users.toArray();
      const linked = existingUsers.find((u) => u.memberId === memberId);
      if (!linked) {
        await db.users.add({
          ...makeBase(),
          name: member.name,
          phone: member.phone ?? '',
          role: member.isPrimary ? 'customer' : 'member',
          roomId: member.roomId,
          memberId: member.id,
          isActive: member.isActive,
        });
      }
    });
  },

  // --- Pricing & Subscriptions ---
  async savePricingRule(input: {
    scope: 'global' | 'room';
    roomId?: string;
    mealType: MealType;
    billingUnit: BillingUnit;
    price: number;
    effectiveFrom: string;
    effectiveTo?: string;
  }): Promise<PricingRule> {
    const rule: PricingRule = {
      ...makeBase(),
      scope: input.scope,
      roomId: input.scope === 'room' ? input.roomId : undefined,
      mealType: input.mealType,
      billingUnit: input.billingUnit,
      price: input.price,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || undefined,
      isActive: true,
    };
    await db.pricingRules.add(rule);
    return rule;
  },

  async togglePricingRule(ruleId: string, isActive: boolean): Promise<void> {
    await db.pricingRules.update(ruleId, { isActive, updatedAt: nowIso(), syncStatus: 'local' });
  },

  async resolveMealPrice(
    _roomId: string,
    _mealType: MealType,
    _date: string,
    billingUnit?: BillingUnit
  ): Promise<number> {
    const settings = await db.settings.get('default');
    const unit: BillingUnit =
      billingUnit ?? (settings?.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri');

    return unit === 'tiffin'
      ? (settings?.tiffinPrice ?? 85)
      : (settings?.bhakriPrice ?? 25);
  },

  async isMealCoveredBySubscription(roomId: string, mealType: MealType, date: string): Promise<boolean> {
    const subs = await db.subscriptions.where('roomId').equals(roomId).toArray();
    return subs.some(
      (s) =>
        s.isActive &&
        !s.deletedAt &&
        s.startDate <= date &&
        date <= s.endDate &&
        s.mealTypes.includes(mealType)
    );
  },

  async createSubscription(input: {
    roomId: string;
    planName: string;
    mealTypes: MealType[];
    amount: number;
    frequency: BillingFrequency;
    startDate: string;
    endDate: string;
  }): Promise<SubscriptionPlan> {
    const sub: SubscriptionPlan = {
      ...makeBase(),
      ...input,
      isActive: true,
    };
    await db.subscriptions.add(sub);
    return sub;
  },

  async toggleSubscription(subId: string, isActive: boolean): Promise<void> {
    await db.subscriptions.update(subId, { isActive, updatedAt: nowIso(), syncStatus: 'local' });
  },

  // --- Recurring Schedules ---
  async createSchedule(input: {
    roomId: string;
    mealType: MealType;
    pattern: 'daily' | 'weekdays' | 'custom_dates';
    weekdays: number[];
    customDates: string[];
    startDate: string;
    endDate?: string;
    defaultQuantity: number;
    memberAllocations: MemberAllocation[];
  }): Promise<RecurringSchedule> {
    const schedule: RecurringSchedule = {
      ...makeBase(),
      ...input,
      isActive: true,
    };
    await db.recurringSchedules.add(schedule);
    return schedule;
  },

  async toggleSchedule(scheduleId: string, isActive: boolean): Promise<void> {
    await db.recurringSchedules.update(scheduleId, { isActive, updatedAt: nowIso(), syncStatus: 'local' });
  },

  async getPendingScheduleOccurrences(date: string, roomId?: string): Promise<RecurringSchedule[]> {
    const schedules = await db.recurringSchedules.toArray();
    const entries = await db.mealEntries.where('mealDate').equals(date).toArray();
    const weekday = getWeekday(date);

    return schedules.filter((sch) => {
      if (!sch.isActive || sch.deletedAt) return false;
      if (roomId && sch.roomId !== roomId) return false;
      if (sch.startDate > date) return false;
      if (sch.endDate && date > sch.endDate) return false;

      const matchesPattern =
        sch.pattern === 'daily' ||
        (sch.pattern === 'weekdays' && sch.weekdays.includes(weekday)) ||
        (sch.pattern === 'custom_dates' && sch.customDates.includes(date));
      if (!matchesPattern) return false;

      // Avoid suggesting if an active entry already exists for this room + mealType + date
      const exists = entries.some(
        (e) =>
          e.roomId === sch.roomId &&
          e.mealType === sch.mealType &&
          e.status !== 'rejected' &&
          e.status !== 'cancelled'
      );
      return !exists;
    });
  },

  // --- Meal Entries & Approvals ---
  async createMealEntry(
    input: {
      roomId: string;
      mealType: MealType;
      mealDate: string;
      entryMode: MealEntryMode;
      totalQuantity: number;
      memberAllocations: MemberAllocation[];
      billingUnit?: BillingUnit;
      notes?: string;
      scheduleId?: string;
      allowDuplicate?: boolean;
    },
    actor: UserAccount
  ): Promise<MealEntry> {
    if (input.mealDate > todayIso()) {
      throw new Error('Future meal dates are not allowed.');
    }
    const settings = await db.settings.get('default');
    const billingUnit: BillingUnit =
      input.billingUnit ?? (settings?.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri');
    const priceSnapshot = await this.resolveMealPrice(
      input.roomId,
      input.mealType,
      input.mealDate,
      billingUnit
    );
    const coveredBySubscription = await this.isMealCoveredBySubscription(
      input.roomId,
      input.mealType,
      input.mealDate
    );

    // Business rule: preserve quick room-level total without inventing member allocations
    const cleanAllocations =
      input.entryMode === 'detailed'
        ? input.memberAllocations.filter((a) => a.quantity > 0)
        : [];
    const totalQuantity =
      input.entryMode === 'detailed'
        ? cleanAllocations.reduce((sum, a) => sum + a.quantity, 0)
        : input.totalQuantity;

    if (totalQuantity <= 0) {
      throw new Error('Total meal quantity must be greater than zero.');
    }

    const isAdmin = actor.role === 'admin';
    const totalAmount = coveredBySubscription ? 0 : roundMoney(totalQuantity * priceSnapshot);
    const room = await db.rooms.get(input.roomId);

    const entry: MealEntry = {
      ...makeBase(),
      roomId: input.roomId,
      mealType: input.mealType,
      mealDate: input.mealDate,
      entryMode: input.entryMode,
      totalQuantity,
      memberAllocations: cleanAllocations,
      billingUnit,
      notes: input.notes?.trim() ?? '',
      status: isAdmin ? 'approved' : 'pending',
      priceSnapshot,
      totalAmount,
      coveredBySubscription,
      createdByUserId: actor.id,
      createdByRole: actor.role,
      approvedByUserId: isAdmin ? actor.id : undefined,
      approvedAt: isAdmin ? nowIso() : undefined,
      approvalNotes: isAdmin ? 'Auto-approved by Admin' : undefined,
      scheduleId: input.scheduleId,
      auditTrail: [
        buildAudit(isAdmin ? 'created_and_approved' : 'submitted_for_approval', actor, input.notes),
      ],
    };

    await db.transaction('rw', db.mealEntries, async () => {
      if (!input.allowDuplicate) {
        const existing = await db.mealEntries
          .where('roomId')
          .equals(input.roomId)
          .filter(
            (e) =>
              e.mealDate === input.mealDate &&
              e.mealType === input.mealType &&
              e.status !== 'rejected' &&
              e.status !== 'cancelled'
          )
          .first();
        if (existing) throw new DuplicateMealError(existing);
      }
      await db.mealEntries.add(entry);
    });

    if (!isAdmin) {
      await emitNotification({
        recipientRole: 'admin',
        eventType: 'meal_submitted',
        title: `New Meal Entry (${room?.name ?? 'Room'})`,
        message: `${actor.name} submitted ${totalQuantity} ${billingUnit} for ${input.mealType} on ${input.mealDate}.`,
        relatedId: entry.id,
      });
    }

    return entry;
  },

  async updateMealEntry(
    entryId: string,
    input: {
      roomId: string;
      mealType: MealType;
      mealDate: string;
      entryMode: MealEntryMode;
      totalQuantity: number;
      memberAllocations: MemberAllocation[];
      billingUnit?: BillingUnit;
      notes?: string;
    },
    actor: UserAccount
  ): Promise<MealEntry> {
    if (actor.role !== 'admin') {
      throw new Error('Only Admin can edit meal entries directly.');
    }
    const existing = await db.mealEntries.get(entryId);
    if (!existing) throw new Error('Meal entry not found.');

    if (existing.billId) {
      const linkedBill = await db.bills.get(existing.billId);
      if (linkedBill && linkedBill.status !== 'cancelled') {
        throw new Error(
          'Billed meal entries cannot be edited directly. Use Request Correction instead.'
        );
      }
    }

    if (input.mealDate > todayIso()) {
      throw new Error('Future meal dates are not allowed.');
    }

    const settings = await db.settings.get('default');
    const billingUnit: BillingUnit =
      input.billingUnit ?? (settings?.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri');
    // An edit keeps the rate the meal was entered at, even if prices have changed since
    const priceSnapshot =
      billingUnit === existing.billingUnit
        ? existing.priceSnapshot
        : await this.resolveMealPrice(input.roomId, input.mealType, input.mealDate, billingUnit);
    const isSameMeal =
      input.roomId === existing.roomId &&
      input.mealType === existing.mealType &&
      input.mealDate === existing.mealDate;
    const coveredBySubscription = isSameMeal
      ? existing.coveredBySubscription
      : await this.isMealCoveredBySubscription(input.roomId, input.mealType, input.mealDate);

    const cleanAllocations =
      input.entryMode === 'detailed'
        ? input.memberAllocations.filter((a) => a.quantity > 0)
        : [];
    const totalQuantity =
      input.entryMode === 'detailed'
        ? cleanAllocations.reduce((sum, a) => sum + a.quantity, 0)
        : input.totalQuantity;

    if (totalQuantity <= 0) {
      throw new Error('Total meal quantity must be greater than zero.');
    }

    const totalAmount = coveredBySubscription ? 0 : roundMoney(totalQuantity * priceSnapshot);
    const cleanNotes = input.notes?.trim() ?? '';

    const changes: string[] = [];
    if (existing.roomId !== input.roomId) changes.push('room updated');
    if (existing.mealType !== input.mealType) {
      changes.push(`${existing.mealType} -> ${input.mealType}`);
    }
    if (existing.mealDate !== input.mealDate) {
      changes.push(`${existing.mealDate} -> ${input.mealDate}`);
    }
    if (
      existing.totalQuantity !== totalQuantity ||
      existing.billingUnit !== billingUnit
    ) {
      changes.push(
        `${existing.totalQuantity} ${existing.billingUnit} -> ${totalQuantity} ${billingUnit}`
      );
    }
    if (existing.notes !== cleanNotes && cleanNotes) {
      changes.push(`notes: "${cleanNotes}"`);
    }

    const updated: MealEntry = {
      ...existing,
      roomId: input.roomId,
      mealType: input.mealType,
      mealDate: input.mealDate,
      entryMode: input.entryMode,
      totalQuantity,
      memberAllocations: cleanAllocations,
      billingUnit,
      notes: cleanNotes,
      priceSnapshot,
      totalAmount,
      coveredBySubscription,
      auditTrail: [
        ...existing.auditTrail,
        buildAudit('meal_edited', actor, changes.join(', ') || 'Updated meal details'),
      ],
      updatedAt: nowIso(),
      syncStatus: 'local',
    };

    await db.mealEntries.put(updated);
    return updated;
  },

  async reviewMealEntry(
    entryId: string,
    decision: 'approved' | 'rejected',
    actor: UserAccount,
    notes?: string
  ): Promise<void> {
    const entry = await db.mealEntries.get(entryId);
    if (!entry) throw new Error('Meal entry not found');
    if (entry.status !== 'pending') return;
    const room = await db.rooms.get(entry.roomId);

    const updatedAudit = [
      ...entry.auditTrail,
      buildAudit(decision === 'approved' ? 'approved' : 'rejected', actor, notes),
    ];

    await db.mealEntries.update(entryId, {
      status: decision,
      approvedByUserId: actor.id,
      approvedAt: nowIso(),
      approvalNotes: notes?.trim() ?? '',
      auditTrail: updatedAudit,
      updatedAt: nowIso(),
      syncStatus: 'local',
    });

    await emitNotification({
      recipientRole: 'customer',
      recipientRoomId: entry.roomId,
      eventType: decision === 'approved' ? 'meal_approved' : 'meal_rejected',
      title: `Meal ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
      message: `${room?.name ?? 'Room'}: ${entry.mealType} (${entry.mealDate}) was ${decision} by ${actor.name}.`,
      relatedId: entry.id,
    });
  },

  // --- Cancellations & Corrections ---
  async requestCancellation(
    mealEntryId: string,
    reason: string,
    actor: UserAccount
  ): Promise<MealRequest> {
    const entry = await db.mealEntries.get(mealEntryId);
    if (!entry) throw new Error('Meal entry not found');
    const room = await db.rooms.get(entry.roomId);

    const req: MealRequest = {
      ...makeBase(),
      type: 'cancellation',
      mealEntryId,
      roomId: entry.roomId,
      reason: reason.trim(),
      originalTotalQuantity: entry.totalQuantity,
      originalMemberAllocations: entry.memberAllocations,
      status: 'pending',
      requestedByUserId: actor.id,
      requestedByName: actor.name,
    };

    await db.transaction('rw', db.mealRequests, db.mealEntries, async () => {
      await db.mealRequests.add(req);
      await db.mealEntries.update(mealEntryId, {
        status: 'cancellation_requested',
        auditTrail: [...entry.auditTrail, buildAudit('cancellation_requested', actor, reason)],
        updatedAt: nowIso(),
      syncStatus: 'local',
      });
    });

    await emitNotification({
      recipientRole: 'admin',
      eventType: 'cancellation_requested',
      title: `Cancellation Request (${room?.name ?? 'Room'})`,
      message: `${actor.name} requested cancellation for ${entry.mealType} on ${entry.mealDate}: ${reason}`,
      relatedId: req.id,
    });

    return req;
  },

  async requestCorrection(
    input: {
      mealEntryId: string;
      reason: string;
      requestedTotalQuantity: number;
      requestedMemberAllocations: MemberAllocation[];
    },
    actor: UserAccount
  ): Promise<MealRequest> {
    const entry = await db.mealEntries.get(input.mealEntryId);
    if (!entry) throw new Error('Meal entry not found');
    const room = await db.rooms.get(entry.roomId);

    const cleanAllocations = input.requestedMemberAllocations.filter((a) => a.quantity > 0);
    const computedTotal =
      cleanAllocations.length > 0
        ? cleanAllocations.reduce((s, a) => s + a.quantity, 0)
        : input.requestedTotalQuantity;

    const req: MealRequest = {
      ...makeBase(),
      type: 'correction',
      mealEntryId: entry.id,
      roomId: entry.roomId,
      reason: input.reason.trim(),
      originalTotalQuantity: entry.totalQuantity,
      originalMemberAllocations: entry.memberAllocations,
      requestedTotalQuantity: computedTotal,
      requestedMemberAllocations: cleanAllocations,
      status: 'pending',
      requestedByUserId: actor.id,
      requestedByName: actor.name,
    };

    await db.transaction('rw', db.mealRequests, db.mealEntries, async () => {
      await db.mealRequests.add(req);
      await db.mealEntries.update(entry.id, {
        status: 'correction_requested',
        auditTrail: [
          ...entry.auditTrail,
          buildAudit('correction_requested', actor, `${entry.totalQuantity} -> ${computedTotal}: ${input.reason}`),
        ],
        updatedAt: nowIso(),
      syncStatus: 'local',
      });
    });

    await emitNotification({
      recipientRole: 'admin',
      eventType: 'correction_requested',
      title: `Correction Request (${room?.name ?? 'Room'})`,
      message: `${actor.name} requested qty change (${entry.totalQuantity} → ${computedTotal}) for ${entry.mealType} on ${entry.mealDate}.`,
      relatedId: req.id,
    });

    return req;
  },

  async reviewMealRequest(
    requestId: string,
    decision: 'approved' | 'rejected',
    actor: UserAccount,
    reviewNotes?: string
  ): Promise<void> {
    const req = await db.mealRequests.get(requestId);
    if (!req) throw new Error('Request not found');
    const entry = await db.mealEntries.get(req.mealEntryId);
    if (!entry) throw new Error('Meal entry not found');
    const room = await db.rooms.get(entry.roomId);

    const reviewed = await decideMealRequest(req, decision, actor, reviewNotes);
    if (!reviewed) return;

    await emitNotification({
      recipientRole: 'customer',
      recipientRoomId: entry.roomId,
      eventType: req.type === 'cancellation' ? 'cancellation_decided' : 'correction_decided',
      title: `${req.type === 'cancellation' ? 'Cancellation' : 'Correction'} ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
      message: `${room?.name ?? 'Room'}: Your ${req.type} request for ${entry.mealType} (${entry.mealDate}) was ${decision}.`,
      relatedId: req.id,
    });
  },

  // --- Billing ---
  /** Admin removes a meal that is not on a bill. */
  async cancelMealEntry(entryId: string, actor: UserAccount): Promise<void> {
    if (actor.role !== 'admin') throw new Error('Only Admin can cancel meal entries directly.');
    await db.transaction('rw', db.mealEntries, db.bills, async () => {
      const entry = await db.mealEntries.get(entryId);
      if (!entry) throw new Error('Meal entry not found.');
      if (entry.status === 'cancelled') return;
      if (entry.status !== 'approved') throw new Error('This meal is waiting for an answer.');
      const bill = entry.billId ? await db.bills.get(entry.billId) : undefined;
      if (bill && bill.status !== 'cancelled') throw new Error('This meal is already on a bill.');
      await db.mealEntries.update(entryId, {
        status: 'cancelled',
        auditTrail: [...entry.auditTrail, buildAudit('meal_cancelled', actor)],
        updatedAt: nowIso(),
        syncStatus: 'local',
      });
    });
  },

  /**
   * Admin changes a meal that is already on a bill. The bill stays as printed and the
   * difference goes on the room's balance, exactly like an approved customer request.
   */
  async changeBilledMeal(
    entryId: string,
    input: { totalQuantity: number; memberAllocations: MemberAllocation[] },
    actor: UserAccount
  ): Promise<void> {
    if (actor.role !== 'admin') throw new Error('Only Admin can change billed meals.');
    await db.transaction(
      'rw',
      [db.mealRequests, db.mealEntries, db.balanceAdjustments, db.rooms, db.bills],
      async () => {
        const entry = await db.mealEntries.get(entryId);
        if (!entry) throw new Error('Meal entry not found.');
        if (entry.status !== 'approved') throw new Error('This meal is waiting for an answer.');
        const allocations = input.memberAllocations.filter((a) => a.quantity > 0);
        const quantity =
          entry.entryMode === 'detailed'
            ? allocations.reduce((sum, a) => sum + a.quantity, 0)
            : input.totalQuantity;
        if (quantity === entry.totalQuantity && entry.entryMode !== 'detailed') return;

        const req: MealRequest = {
          ...makeBase(),
          type: quantity > 0 ? 'correction' : 'cancellation',
          mealEntryId: entry.id,
          roomId: entry.roomId,
          reason: 'Changed by Admin',
          originalTotalQuantity: entry.totalQuantity,
          originalMemberAllocations: entry.memberAllocations,
          requestedTotalQuantity: quantity > 0 ? quantity : undefined,
          requestedMemberAllocations: quantity > 0 ? allocations : undefined,
          status: 'pending',
          requestedByUserId: actor.id,
          requestedByName: actor.name,
        };
        await db.mealRequests.add(req);
        await decideMealRequest(req, 'approved', actor);
      }
    );
  },

  async generateBill(
    input: {
      roomId: string;
      frequency: BillingFrequency;
      periodStart: string;
      periodEnd: string;
      includePreviousOutstanding: boolean;
      discountOrAdjustment: number;
      adjustmentNotes?: string;
      finalizeImmediately: boolean;
    },
    actor: UserAccount
  ): Promise<Bill> {
    if (!input.periodStart || !input.periodEnd || input.periodStart > input.periodEnd) {
      throw new Error('The bill period is not valid.');
    }

    const { bill, room } = await db.transaction(
      'rw',
      [db.bills, db.mealEntries, db.rooms, db.subscriptions],
      async () => {
        const room = await db.rooms.get(input.roomId);
        if (!room) throw new Error('Room not found');

        const roomEntries = await db.mealEntries.where('roomId').equals(input.roomId).toArray();
        const eligibleEntries = roomEntries.filter(
          (e) =>
            isChargeable(e) &&
            !e.billId &&
            e.mealDate >= input.periodStart &&
            e.mealDate <= input.periodEnd
        );

        const overlappingBills = await db.bills
          .where('roomId')
          .equals(input.roomId)
          .filter(
            (b) =>
              b.status !== 'cancelled' &&
              b.periodStart <= input.periodEnd &&
              b.periodEnd >= input.periodStart
          )
          .toArray();
        const describe = (sub: SubscriptionPlan) =>
          `Subscription: ${sub.planName} (${sub.mealTypes.join(', ')})`;
        const alreadyBilled = (sub: SubscriptionPlan) =>
          overlappingBills.some((b) =>
            b.lineItems.some((l) =>
              l.subscriptionId
                ? l.subscriptionId === sub.id
                : !l.mealType && l.description === describe(sub)
            )
          );
        const subs = await db.subscriptions.where('roomId').equals(input.roomId).toArray();
        const subscriptionLines: BillLineItem[] = subs
          .filter(
            (s) =>
              s.isActive &&
              !s.deletedAt &&
              s.frequency === input.frequency &&
              s.startDate <= input.periodEnd &&
              s.endDate >= input.periodStart &&
              !alreadyBilled(s)
          )
          .map((sub) => ({
            id: crypto.randomUUID(),
            description: describe(sub),
            subscriptionId: sub.id,
            quantity: 1,
            unitPrice: sub.amount,
            amount: sub.amount,
            mealEntryIds: [],
          }));

        const lineItems = [...buildMealLines(eligibleEntries), ...subscriptionLines];
        if (lineItems.length === 0 && input.discountOrAdjustment === 0) {
          throw new Error('There is nothing new to bill for this room and period.');
        }

        const previousOutstanding =
          input.includePreviousOutstanding || room.outstandingBalance < 0
            ? room.outstandingBalance
            : 0;
        const { net: _net, ...totals } = billTotals(
          lineItems,
          previousOutstanding,
          input.discountOrAdjustment
        );
        const billSeq = String((await db.bills.count()) + 1).padStart(4, '0');
        const draft: Bill = {
          ...makeBase(),
          billNumber: `TF-${todayIso().slice(0, 4)}-${billSeq}`,
          roomId: room.id,
          frequency: input.frequency,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          ...totals,
          includesPreviousOutstanding: input.includePreviousOutstanding,
          previousOutstanding,
          discountOrAdjustment: input.discountOrAdjustment,
          paidAmount: 0,
          status: 'draft',
          lineItems,
          adjustmentNotes: input.adjustmentNotes?.trim() ?? '',
        };
        await db.bills.add(draft);
        for (const entry of eligibleEntries) {
          await db.mealEntries.update(entry.id, {
            billId: draft.id,
            updatedAt: nowIso(),
            syncStatus: 'local',
          });
        }
        const bill = input.finalizeImmediately ? await finalizeBill(draft.id, actor.id) : draft;
        return { bill, room };
      }
    );

    if (bill.status !== 'draft') await announceBill(bill, room);
    return bill;
  },

  async finalizeDraftBill(billId: string, actor: UserAccount): Promise<void> {
    const bill = await db.transaction('rw', db.bills, db.rooms, db.mealEntries, () =>
      finalizeBill(billId, actor.id)
    );
    const room = await db.rooms.get(bill.roomId);
    if (room) await announceBill(bill, room);
  },

  // --- Payments & Outstanding Balance ---
  async recordPayment(
    input: {
      roomId: string;
      billId?: string;
      amount: number;
      method: PaymentMethod;
      paymentDate: string;
      transactionRef?: string;
      proofNote?: string;
      notes?: string;
    },
    actor: UserAccount
  ): Promise<Payment> {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('Payment amount must be greater than zero.');
    }
    const isAdmin = actor.role === 'admin';
    const room = await db.rooms.get(input.roomId);
    if (!room) throw new Error('Room not found');

    const payment: Payment = {
      ...makeBase(),
      roomId: input.roomId,
      billId: input.billId || undefined,
      amount: input.amount,
      method: input.method,
      paymentDate: input.paymentDate,
      transactionRef: input.transactionRef?.trim() || undefined,
      proofNote: input.proofNote?.trim() || undefined,
      notes: input.notes?.trim() ?? '',
      status: isAdmin ? 'verified' : 'pending',
      submittedByRole: actor.role,
      submittedByUserId: actor.id,
      submittedByName: actor.name,
      verifiedByUserId: isAdmin ? actor.id : undefined,
      verifiedAt: isAdmin ? nowIso() : undefined,
    };

    await db.transaction('rw', db.payments, db.bills, db.rooms, async () => {
      await db.payments.add(payment);
      if (isAdmin) {
        await reduceDebt(payment.roomId, payment.amount, {
          isPayment: true,
          preferredBillId: payment.billId,
        });
      }
    });

    if (!isAdmin) {
      await emitNotification({
        recipientRole: 'admin',
        eventType: 'payment_submitted',
        title: `Payment Submitted (${room.name})`,
        message: `${actor.name} submitted ₹${input.amount} via ${input.method.toUpperCase()} for verification.`,
        relatedId: payment.id,
      });
    }

    return payment;
  },

  async verifyPayment(
    paymentId: string,
    decision: 'verified' | 'rejected',
    actor: UserAccount
  ): Promise<void> {
    const payment = await db.payments.get(paymentId);
    if (!payment || payment.status !== 'pending') return;
    const room = await db.rooms.get(payment.roomId);

    const reviewed = await db.transaction('rw', db.payments, db.bills, db.rooms, async () => {
      // Checked inside the transaction so a double tap cannot count the payment twice
      if ((await db.payments.get(paymentId))?.status !== 'pending') return false;
      await db.payments.update(paymentId, {
        status: decision,
        verifiedByUserId: actor.id,
        verifiedAt: nowIso(),
        updatedAt: nowIso(),
      syncStatus: 'local',
      });
      if (decision === 'verified') {
        await reduceDebt(payment.roomId, payment.amount, {
          isPayment: true,
          preferredBillId: payment.billId,
        });
      }
      return true;
    });
    if (!reviewed) return;

    await emitNotification({
      recipientRole: 'customer',
      recipientRoomId: payment.roomId,
      eventType: 'payment_verified',
      title: `Payment ${decision === 'verified' ? 'Verified' : 'Rejected'}`,
      message: `${room?.name ?? 'Room'}: Payment of ₹${payment.amount} was ${decision} by ${actor.name}.`,
      relatedId: payment.id,
    });
  },

  async applyBalanceAdjustment(
    input: {
      roomId: string;
      billId?: string;
      action: BalanceAction;
      amount: number;
      reason: string;
    },
    actor: UserAccount
  ): Promise<BalanceAdjustment> {
    if (!Number.isFinite(input.amount)) throw new Error('Enter a valid amount.');
    const isReduction = input.action === 'waiver' || input.action === 'settlement';
    if (isReduction && input.amount <= 0) {
      throw new Error('The amount must be greater than zero.');
    }
    if (input.action === 'adjustment' && input.amount === 0) {
      throw new Error('The adjustment cannot be zero.');
    }

    const adj: BalanceAdjustment = {
      ...makeBase(),
      roomId: input.roomId,
      billId: input.billId,
      action: input.action,
      amount: input.amount,
      reason: input.reason.trim(),
      date: todayIso(),
      adminUserId: actor.id,
      adminName: actor.name,
    };

    await db.transaction('rw', db.balanceAdjustments, db.rooms, db.bills, async () => {
      const room = await db.rooms.get(input.roomId);
      if (!room) throw new Error('Room not found');
      if (isReduction && input.amount > room.outstandingBalance) {
        throw new Error(
          `This room owes ₹${Math.max(0, room.outstandingBalance)}. A waiver or settlement cannot be more than that.`
        );
      }
      await db.balanceAdjustments.add(adj);
      if (isReduction || (input.action === 'adjustment' && input.amount < 0)) {
        await reduceDebt(room.id, Math.abs(input.amount), {
          isPayment: false,
          preferredBillId: input.billId,
        });
      } else if (input.action === 'adjustment') {
        await changeRoomBalance(room.id, input.amount);
      }
    });

    return adj;
  },

  async sendBalanceReminder(roomId: string): Promise<void> {
    const room = await db.rooms.get(roomId);
    if (!room) return;
    await emitNotification({
      recipientRole: 'customer',
      recipientRoomId: room.id,
      eventType: 'balance_reminder',
      title: `Payment Reminder (${room.name})`,
      message: `Friendly reminder: Outstanding balance is ₹${room.outstandingBalance}. Please pay via Cash or UPI.`,
      relatedId: room.id,
    });
  },

  async markNotificationRead(id: string): Promise<void> {
    await db.notifications.update(id, { isRead: true, updatedAt: nowIso(), syncStatus: 'local' });
  },

  /** Only this person's own: Masi's phone also holds the messages to her customers */
  async markAllNotificationsRead(user: UserAccount): Promise<void> {
    const all = await db.notifications.toArray();
    await db.transaction('rw', db.notifications, async () => {
      for (const n of all) {
        if (!n.isRead && isMessageFor(n, user)) {
          await db.notifications.update(n.id, { isRead: true, updatedAt: nowIso(), syncStatus: 'local' });
        }
      }
    });
  },

  // --- Backup & Migration Ready Export/Import ---
  async exportBackupJson(): Promise<DatabaseBackupPayload> {
    return {
      schemaVersion: 1,
      exportedAt: nowIso(),
      app: 'tiffin-management-system',
      data: {
        settings: await db.settings.toArray(),
        users: await db.users.toArray(),
        rooms: await db.rooms.toArray(),
        members: await db.members.toArray(),
        pricingRules: await db.pricingRules.toArray(),
        subscriptions: await db.subscriptions.toArray(),
        recurringSchedules: await db.recurringSchedules.toArray(),
        mealEntries: await db.mealEntries.toArray(),
        mealRequests: await db.mealRequests.toArray(),
        bills: await db.bills.toArray(),
        payments: await db.payments.toArray(),
        balanceAdjustments: await db.balanceAdjustments.toArray(),
        notifications: await db.notifications.toArray(),
      },
    };
  },

  async importBackupJson(payload: DatabaseBackupPayload): Promise<void> {
    if (payload.app !== 'tiffin-management-system' || !payload.data) {
      throw new Error('Invalid backup file format.');
    }
    const { data } = payload;
    // Restored rows count as new edits, otherwise the next cloud sync would undo the restore
    const updatedAt = nowIso();
    const restored = <T extends BaseEntity>(rows: T[]): T[] =>
      rows.map((row) => ({ ...row, updatedAt, syncStatus: 'local' as const }));
    await db.transaction(
      'rw',
      [
        db.settings,
        db.users,
        db.rooms,
        db.members,
        db.pricingRules,
        db.subscriptions,
        db.recurringSchedules,
        db.mealEntries,
        db.mealRequests,
        db.bills,
        db.payments,
        db.balanceAdjustments,
        db.notifications,
      ],
      async () => {
        await db.settings.clear();
        await db.users.clear();
        await db.rooms.clear();
        await db.members.clear();
        await db.pricingRules.clear();
        await db.subscriptions.clear();
        await db.recurringSchedules.clear();
        await db.mealEntries.clear();
        await db.mealRequests.clear();
        await db.bills.clear();
        await db.payments.clear();
        await db.balanceAdjustments.clear();
        await db.notifications.clear();

        if (data.settings?.length) await db.settings.bulkPut(restored(data.settings));
        if (data.users?.length) await db.users.bulkPut(restored(data.users));
        if (data.rooms?.length) await db.rooms.bulkPut(restored(data.rooms));
        if (data.members?.length) await db.members.bulkPut(restored(data.members));
        if (data.pricingRules?.length) await db.pricingRules.bulkPut(restored(data.pricingRules));
        if (data.subscriptions?.length) await db.subscriptions.bulkPut(restored(data.subscriptions));
        if (data.recurringSchedules?.length) await db.recurringSchedules.bulkPut(restored(data.recurringSchedules));
        if (data.mealEntries?.length) await db.mealEntries.bulkPut(restored(data.mealEntries));
        if (data.mealRequests?.length) await db.mealRequests.bulkPut(restored(data.mealRequests));
        if (data.bills?.length) await db.bills.bulkPut(restored(data.bills));
        if (data.payments?.length) await db.payments.bulkPut(restored(data.payments));
        if (data.balanceAdjustments?.length) await db.balanceAdjustments.bulkPut(restored(data.balanceAdjustments));
        if (data.notifications?.length) await db.notifications.bulkPut(restored(data.notifications));
      }
    );
  },
};

export const tiffinRepository: typeof rawRepository = new Proxy(rawRepository, {
  get(target, prop, receiver) {
    const value = Reflect.get(target, prop, receiver);
    if (typeof value !== 'function' || READ_ONLY_METHODS.has(String(prop))) {
      return value;
    }
    return async (...args: unknown[]) => {
      const result = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
      notifyDataChanged();
      return result;
    };
  },
});

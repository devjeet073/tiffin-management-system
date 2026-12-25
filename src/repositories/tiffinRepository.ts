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

  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(input.title, { body: input.message });
    } catch {
      // Ignore browser notification errors in restricted environments
    }
  }
}

function notifyDataChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tiffin-data-changed'));
  }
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
    const totalAmount = coveredBySubscription ? 0 : totalQuantity * priceSnapshot;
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

    await db.mealEntries.add(entry);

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

    const totalAmount = coveredBySubscription ? 0 : totalQuantity * priceSnapshot;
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

    const linkedBill = entry.billId ? await db.bills.get(entry.billId) : undefined;
    const isFinalizedBill =
      linkedBill && linkedBill.status !== 'draft' && linkedBill.status !== 'cancelled';

    await db.transaction(
      'rw',
      db.mealRequests,
      db.mealEntries,
      db.balanceAdjustments,
      db.rooms,
      async () => {
        await db.mealRequests.update(requestId, {
          status: decision,
          reviewedByUserId: actor.id,
          reviewedAt: nowIso(),
          reviewNotes: reviewNotes?.trim() ?? '',
          appliesToFinalizedBillId: isFinalizedBill ? linkedBill?.id : undefined,
          updatedAt: nowIso(),
      syncStatus: 'local',
        });

        if (req.type === 'cancellation') {
          const nextStatus = decision === 'approved' ? 'cancelled' : 'approved';
          await db.mealEntries.update(entry.id, {
            status: nextStatus,
            auditTrail: [
              ...entry.auditTrail,
              buildAudit(`cancellation_${decision}`, actor, reviewNotes),
            ],
            updatedAt: nowIso(),
      syncStatus: 'local',
          });

          if (decision === 'approved' && isFinalizedBill && !entry.coveredBySubscription && room) {
            const creditDelta = -entry.totalAmount;
            await db.balanceAdjustments.add({
              ...makeBase(),
              roomId: room.id,
              billId: linkedBill?.id,
              action: 'adjustment',
              amount: creditDelta,
              reason: `Approved cancellation for billed ${entry.mealType} on ${entry.mealDate} (Bill ${linkedBill?.billNumber})`,
              date: todayIso(),
              adminUserId: actor.id,
              adminName: actor.name,
            });
            await db.rooms.update(room.id, {
              outstandingBalance: Math.max(0, room.outstandingBalance + creditDelta),
              updatedAt: nowIso(),
      syncStatus: 'local',
            });
          }
        } else {
          // Correction request
          if (decision === 'approved') {
            const newQty = req.requestedTotalQuantity ?? entry.totalQuantity;
            const newAlloc = req.requestedMemberAllocations ?? entry.memberAllocations;
            const newTotalAmount = entry.coveredBySubscription ? 0 : newQty * entry.priceSnapshot;
            const deltaAmount = newTotalAmount - entry.totalAmount;

            if (isFinalizedBill && room && !entry.coveredBySubscription && deltaAmount !== 0) {
              // Preserve finalized bill immutability; apply traceable adjustment
              await db.balanceAdjustments.add({
                ...makeBase(),
                roomId: room.id,
                billId: linkedBill?.id,
                action: 'adjustment',
                amount: deltaAmount,
                reason: `Correction on finalized bill ${linkedBill?.billNumber}: ${entry.mealType} (${entry.mealDate}) qty ${entry.totalQuantity} → ${newQty}`,
                date: todayIso(),
                adminUserId: actor.id,
                adminName: actor.name,
              });
              await db.rooms.update(room.id, {
                outstandingBalance: Math.max(0, room.outstandingBalance + deltaAmount),
                updatedAt: nowIso(),
      syncStatus: 'local',
              });
            }

            await db.mealEntries.update(entry.id, {
              status: 'approved',
              totalQuantity: isFinalizedBill ? entry.totalQuantity : newQty,
              memberAllocations: isFinalizedBill ? entry.memberAllocations : newAlloc,
              totalAmount: isFinalizedBill ? entry.totalAmount : newTotalAmount,
              auditTrail: [
                ...entry.auditTrail,
                buildAudit(
                  'correction_approved',
                  actor,
                  isFinalizedBill
                    ? `Adjustment created for finalized bill (${deltaAmount})`
                    : `Updated qty ${entry.totalQuantity} → ${newQty}`
                ),
              ],
              updatedAt: nowIso(),
      syncStatus: 'local',
            });
          } else {
            await db.mealEntries.update(entry.id, {
              status: 'approved',
              auditTrail: [...entry.auditTrail, buildAudit('correction_rejected', actor, reviewNotes)],
              updatedAt: nowIso(),
      syncStatus: 'local',
            });
          }
        }
      }
    );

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
    const room = await db.rooms.get(input.roomId);
    if (!room) throw new Error('Room not found');

    const roomEntries = await db.mealEntries.where('roomId').equals(input.roomId).toArray();
    const eligibleEntries = roomEntries.filter(
      (e) =>
        e.status === 'approved' &&
        !e.billId &&
        e.mealDate >= input.periodStart &&
        e.mealDate <= input.periodEnd
    );

    const subs = await db.subscriptions.where('roomId').equals(input.roomId).toArray();
    const activeSubs = subs.filter(
      (s) =>
        s.isActive &&
        !s.deletedAt &&
        s.frequency === input.frequency &&
        s.startDate <= input.periodEnd &&
        s.endDate >= input.periodStart
    );

    const lineItems: BillLineItem[] = [];
    const mealTypes: MealType[] = ['breakfast', 'lunch', 'dinner'];

    for (const mealType of mealTypes) {
      const group = eligibleEntries.filter((e) => e.mealType === mealType && !e.coveredBySubscription);
      if (group.length > 0) {
        const qty = group.reduce((s, e) => s + e.totalQuantity, 0);
        const amount = group.reduce((s, e) => s + e.totalAmount, 0);
        const avgPrice = qty > 0 ? amount / qty : 0;
        lineItems.push({
          id: crypto.randomUUID(),
          description: `${mealType.charAt(0).toUpperCase() + mealType.slice(1)} consumption`,
          mealType,
          quantity: qty,
          unitPrice: avgPrice,
          amount,
          mealEntryIds: group.map((e) => e.id),
        });
      }
    }

    let subscriptionAmount = 0;
    for (const sub of activeSubs) {
      subscriptionAmount += sub.amount;
      lineItems.push({
        id: crypto.randomUUID(),
        description: `Subscription: ${sub.planName} (${sub.mealTypes.join(', ')})`,
        quantity: 1,
        unitPrice: sub.amount,
        amount: sub.amount,
        mealEntryIds: [],
      });
    }

    const consumptionAmount = lineItems
      .filter((l) => l.mealType)
      .reduce((s, l) => s + l.amount, 0);

    const previousOutstanding = input.includePreviousOutstanding ? room.outstandingBalance : 0;
    const totalPayable = Math.max(
      0,
      consumptionAmount + subscriptionAmount + previousOutstanding + input.discountOrAdjustment
    );

    const existingBills = await db.bills.toArray();
    const billSeq = String(existingBills.length + 1).padStart(4, '0');
    const billNumber = `TF-${todayIso().slice(0, 4)}-${billSeq}`;

    const bill: Bill = {
      ...makeBase(),
      billNumber,
      roomId: room.id,
      frequency: input.frequency,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      consumptionAmount,
      subscriptionAmount,
      previousOutstanding,
      discountOrAdjustment: input.discountOrAdjustment,
      totalPayable,
      paidAmount: 0,
      remainingBalance: totalPayable,
      status: input.finalizeImmediately ? 'finalized' : 'draft',
      lineItems,
      adjustmentNotes: input.adjustmentNotes?.trim() ?? '',
      finalizedAt: input.finalizeImmediately ? nowIso() : undefined,
      finalizedByUserId: input.finalizeImmediately ? actor.id : undefined,
    };

    await db.transaction('rw', db.bills, db.mealEntries, db.rooms, async () => {
      await db.bills.add(bill);
      for (const entry of eligibleEntries) {
        await db.mealEntries.update(entry.id, {
          billId: bill.id,
          updatedAt: nowIso(),
      syncStatus: 'local',
        });
      }
      if (input.finalizeImmediately) {
        // When previous outstanding is carried into this finalized bill, the new room balance becomes remainingBalance
        // Otherwise keep existing outstanding plus this new bill's remainingBalance
        const newOutstanding = input.includePreviousOutstanding
          ? bill.remainingBalance
          : room.outstandingBalance + bill.remainingBalance;
        await db.rooms.update(room.id, {
          outstandingBalance: newOutstanding,
          updatedAt: nowIso(),
      syncStatus: 'local',
        });
      }
    });

    await emitNotification({
      recipientRole: 'customer',
      recipientRoomId: room.id,
      eventType: 'bill_generated',
      title: `New Bill ${billNumber}`,
      message: `${room.name}: ${input.frequency} bill (${input.periodStart} to ${input.periodEnd}) total ₹${totalPayable}.`,
      relatedId: bill.id,
    });

    return bill;
  },

  async finalizeDraftBill(billId: string, actor: UserAccount): Promise<void> {
    const bill = await db.bills.get(billId);
    if (!bill || bill.status !== 'draft') return;
    const room = await db.rooms.get(bill.roomId);
    if (!room) return;

    await db.transaction('rw', db.bills, db.rooms, async () => {
      await db.bills.update(billId, {
        status: 'finalized',
        finalizedAt: nowIso(),
        finalizedByUserId: actor.id,
        updatedAt: nowIso(),
      syncStatus: 'local',
      });
      const newOutstanding =
        bill.previousOutstanding > 0
          ? bill.remainingBalance
          : room.outstandingBalance + bill.remainingBalance;
      await db.rooms.update(room.id, {
        outstandingBalance: newOutstanding,
        updatedAt: nowIso(),
      syncStatus: 'local',
      });
    });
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
    if (input.amount <= 0) {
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
        await applyVerifiedPaymentEffect(payment);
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

    await db.transaction('rw', db.payments, db.bills, db.rooms, async () => {
      await db.payments.update(paymentId, {
        status: decision,
        verifiedByUserId: actor.id,
        verifiedAt: nowIso(),
        updatedAt: nowIso(),
      syncStatus: 'local',
      });
      if (decision === 'verified') {
        await applyVerifiedPaymentEffect(payment);
      }
    });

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
    const room = await db.rooms.get(input.roomId);
    if (!room) throw new Error('Room not found');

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

    await db.transaction('rw', db.balanceAdjustments, db.rooms, async () => {
      await db.balanceAdjustments.add(adj);
      if (input.action === 'waiver' || input.action === 'settlement') {
        const delta = -Math.abs(input.amount);
        await db.rooms.update(room.id, {
          outstandingBalance: Math.max(0, room.outstandingBalance + delta),
          updatedAt: nowIso(),
      syncStatus: 'local',
        });
      } else if (input.action === 'adjustment') {
        await db.rooms.update(room.id, {
          outstandingBalance: Math.max(0, room.outstandingBalance + input.amount),
          updatedAt: nowIso(),
      syncStatus: 'local',
        });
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

  async markAllNotificationsRead(): Promise<void> {
    const all = await db.notifications.toArray();
    await db.transaction('rw', db.notifications, async () => {
      for (const n of all) {
        if (!n.isRead) {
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

async function applyVerifiedPaymentEffect(payment: Payment): Promise<void> {
  const room = await db.rooms.get(payment.roomId);
  if (room) {
    await db.rooms.update(room.id, {
      outstandingBalance: Math.max(0, room.outstandingBalance - payment.amount),
      updatedAt: nowIso(),
      syncStatus: 'local',
    });
  }
  if (payment.billId) {
    const bill = await db.bills.get(payment.billId);
    if (bill) {
      const nextPaid = bill.paidAmount + payment.amount;
      const nextRemaining = Math.max(0, bill.totalPayable - nextPaid);
      const nextStatus =
        nextRemaining === 0 ? 'paid' : nextPaid > 0 ? 'partially_paid' : bill.status;
      await db.bills.update(bill.id, {
        paidAmount: nextPaid,
        remainingBalance: nextRemaining,
        status: nextStatus,
        updatedAt: nowIso(),
      syncStatus: 'local',
      });
    }
  }
}

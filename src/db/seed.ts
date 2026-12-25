import { db } from '../db/database';
import type {
  AppNotification,
  AppSettings,
  Bill,
  MealEntry,
  Payment,
  PricingRule,
  RecurringSchedule,
  Room,
  RoomMember,
  SubscriptionPlan,
  UserAccount,
} from '../types/domain';
import { addDaysIso, todayIso } from '../utils/dateUtils';

export async function seedDatabaseIfEmpty(): Promise<void> {
  const existingSettings = await db.settings.get('default');
  const freshInitialized =
    typeof localStorage !== 'undefined' &&
    localStorage.getItem('tiffin_fresh_init_v1') === '1';

  if (!existingSettings || !freshInitialized) {
    await clearAllDataFresh();
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('tiffin_fresh_init_v1', '1');
      localStorage.removeItem('tiffin_active_user_id');
    }
  }
}

/** Defaults are marked as synced so a fresh device never uploads them over real settings. */
export async function clearAllDataFresh(): Promise<void> {
  const now = new Date().toISOString();
  const adminId = crypto.randomUUID();

  const settings: AppSettings = {
    id: 'default',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'synced',
    businessName: "Aunty's Home Tiffin",
    adminName: 'Hansaben (Aunty)',
    adminPhone: '',
    upiId: '',
    billingUnit: 'bhakri',
    bhakriPrice: 25,
    tiffinPrice: 85,
    weekStartDay: 1,
    language: 'en',
    activeMealTypes: ['breakfast', 'lunch', 'dinner'],
    currencySymbol: '₹',
  };

  const adminUser: UserAccount = {
    id: adminId,
    createdAt: now,
    updatedAt: now,
    syncStatus: 'synced',
    name: 'Hansaben (Aunty)',
    phone: '',
    role: 'admin',
    isActive: true,
  };

  const defaultGlobalPricing: PricingRule[] = [
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'synced',
      scope: 'global',
      mealType: 'breakfast',
      billingUnit: 'bhakri',
      price: 25,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'synced',
      scope: 'global',
      mealType: 'lunch',
      billingUnit: 'bhakri',
      price: 25,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'synced',
      scope: 'global',
      mealType: 'dinner',
      billingUnit: 'bhakri',
      price: 25,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'synced',
      scope: 'global',
      mealType: 'breakfast',
      billingUnit: 'tiffin',
      price: 85,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'synced',
      scope: 'global',
      mealType: 'lunch',
      billingUnit: 'tiffin',
      price: 85,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'synced',
      scope: 'global',
      mealType: 'dinner',
      billingUnit: 'tiffin',
      price: 85,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
  ];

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

      await db.settings.put(settings);
      await db.users.put(adminUser);
      await db.pricingRules.bulkPut(defaultGlobalPricing);
    }
  );
}

export async function resetAndSeedDemoData(): Promise<void> {
  const now = new Date().toISOString();
  const today = todayIso();
  const yesterday = addDaysIso(today, -1);
  const twoDaysAgo = addDaysIso(today, -2);
  const threeDaysAgo = addDaysIso(today, -3);
  const weekAgo = addDaysIso(today, -7);

  const adminId = crypto.randomUUID();
  const room101Id = crypto.randomUUID();
  const room102Id = crypto.randomUUID();
  const room103Id = crypto.randomUUID();

  const jeetUserId = crypto.randomUUID();
  const rahulUserId = crypto.randomUUID();
  const ankitUserId = crypto.randomUUID();
  const priyaUserId = crypto.randomUUID();

  const jeetMemberId = crypto.randomUUID();
  const rahulMemberId = crypto.randomUUID();
  const meetMemberId = crypto.randomUUID();
  const jayMemberId = crypto.randomUUID();
  const ankitMemberId = crypto.randomUUID();
  const nehaMemberId = crypto.randomUUID();
  const priyaMemberId = crypto.randomUUID();

  const settings: AppSettings = {
    id: 'default',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    businessName: "Aunty's Home Tiffin",
    adminName: 'Hansaben (Aunty)',
    adminPhone: '+91 98250 11223',
    upiId: 'hansaben.tiffin@okaxis',
    billingUnit: 'bhakri',
    bhakriPrice: 25,
    tiffinPrice: 85,
    weekStartDay: 1, // Monday
    language: 'en',
    activeMealTypes: ['breakfast', 'lunch', 'dinner'],
    currencySymbol: '₹',
  };

  const users: UserAccount[] = [
    {
      id: adminId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      name: 'Hansaben (Aunty)',
      phone: '+91 98250 11223',
      role: 'admin',
      isActive: true,
    },
    {
      id: jeetUserId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      name: 'Jeet',
      phone: '+91 98765 43210',
      role: 'customer',
      roomId: room101Id,
      memberId: jeetMemberId,
      isActive: true,
    },
    {
      id: rahulUserId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      name: 'Rahul',
      phone: '+91 98765 43211',
      role: 'member',
      roomId: room101Id,
      memberId: rahulMemberId,
      isActive: true,
    },
    {
      id: ankitUserId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      name: 'Ankit Patel',
      phone: '+91 98980 55443',
      role: 'customer',
      roomId: room102Id,
      memberId: ankitMemberId,
      isActive: true,
    },
    {
      id: priyaUserId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      name: 'Priya Shah',
      phone: '+91 97240 88991',
      role: 'customer',
      roomId: room103Id,
      memberId: priyaMemberId,
      isActive: true,
    },
  ];

  const rooms: Room[] = [
    {
      id: room101Id,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomNumber: '101',
      name: 'Room 101',
      primaryCustomerId: jeetUserId,
      primaryCustomerName: 'Jeet',
      contactPhone: '+91 98765 43210',
      billingMode: 'consumption',
      mealPreferences: 'Less spicy, extra bhakri on weekdays',
      outstandingBalance: 1000,
      isActive: true,
    },
    {
      id: room102Id,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomNumber: '102',
      name: 'Room 102',
      primaryCustomerId: ankitUserId,
      primaryCustomerName: 'Ankit Patel',
      contactPhone: '+91 98980 55443',
      billingMode: 'consumption',
      mealPreferences: 'Jain lunch option',
      outstandingBalance: 450,
      isActive: true,
    },
    {
      id: room103Id,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomNumber: '103',
      name: 'Room 103',
      primaryCustomerId: priyaUserId,
      primaryCustomerName: 'Priya Shah',
      contactPhone: '+91 97240 88991',
      billingMode: 'subscription',
      mealPreferences: 'Lunch + Dinner monthly plan',
      outstandingBalance: 0,
      isActive: true,
    },
  ];

  const members: RoomMember[] = [
    {
      id: jeetMemberId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      name: 'Jeet',
      phone: '+91 98765 43210',
      isPrimary: true,
      canLogin: true,
      isActive: true,
    },
    {
      id: rahulMemberId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      name: 'Rahul',
      phone: '+91 98765 43211',
      isPrimary: false,
      canLogin: true,
      isActive: true,
    },
    {
      id: meetMemberId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      name: 'Meet',
      isPrimary: false,
      canLogin: false,
      isActive: true,
    },
    {
      id: jayMemberId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      name: 'Jay',
      isPrimary: false,
      canLogin: false,
      isActive: true,
    },
    {
      id: ankitMemberId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room102Id,
      name: 'Ankit Patel',
      phone: '+91 98980 55443',
      isPrimary: true,
      canLogin: true,
      isActive: true,
    },
    {
      id: nehaMemberId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room102Id,
      name: 'Neha Patel',
      isPrimary: false,
      canLogin: false,
      isActive: true,
    },
    {
      id: priyaMemberId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room103Id,
      name: 'Priya Shah',
      phone: '+91 97240 88991',
      isPrimary: true,
      canLogin: true,
      isActive: true,
    },
  ];

  const pricingRules: PricingRule[] = [
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      scope: 'global',
      mealType: 'breakfast',
      billingUnit: 'bhakri',
      price: 25,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      scope: 'global',
      mealType: 'lunch',
      billingUnit: 'bhakri',
      price: 25,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      scope: 'global',
      mealType: 'dinner',
      billingUnit: 'bhakri',
      price: 25,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      scope: 'global',
      mealType: 'breakfast',
      billingUnit: 'tiffin',
      price: 85,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      scope: 'global',
      mealType: 'lunch',
      billingUnit: 'tiffin',
      price: 85,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      scope: 'global',
      mealType: 'dinner',
      billingUnit: 'tiffin',
      price: 85,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      scope: 'room',
      roomId: room102Id,
      mealType: 'breakfast',
      billingUnit: 'bhakri',
      price: 30,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      scope: 'room',
      roomId: room102Id,
      mealType: 'lunch',
      billingUnit: 'tiffin',
      price: 90,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      scope: 'room',
      roomId: room102Id,
      mealType: 'dinner',
      billingUnit: 'tiffin',
      price: 90,
      effectiveFrom: '2026-01-01',
      isActive: true,
    },
  ];

  const subscriptions: SubscriptionPlan[] = [
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room103Id,
      planName: 'Lunch + Dinner Monthly Plan',
      mealTypes: ['lunch', 'dinner'],
      amount: 3600,
      frequency: 'monthly',
      startDate: addDaysIso(today, -15),
      endDate: addDaysIso(today, 15),
      isActive: true,
    },
  ];

  const schedules: RecurringSchedule[] = [
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      mealType: 'breakfast',
      pattern: 'daily',
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      customDates: [],
      startDate: weekAgo,
      defaultQuantity: 4,
      memberAllocations: [
        { memberId: jeetMemberId, memberName: 'Jeet', quantity: 1 },
        { memberId: rahulMemberId, memberName: 'Rahul', quantity: 1 },
        { memberId: meetMemberId, memberName: 'Meet', quantity: 1 },
        { memberId: jayMemberId, memberName: 'Jay', quantity: 1 },
      ],
      isActive: true,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room102Id,
      mealType: 'lunch',
      pattern: 'weekdays',
      weekdays: [1, 2, 3, 4, 5, 6],
      customDates: [],
      startDate: weekAgo,
      defaultQuantity: 2,
      memberAllocations: [
        { memberId: ankitMemberId, memberName: 'Ankit Patel', quantity: 1 },
        { memberId: nehaMemberId, memberName: 'Neha Patel', quantity: 1 },
      ],
      isActive: true,
    },
  ];

  const bill101Id = crypto.randomUUID();
  const meal1Id = crypto.randomUUID();
  const meal2Id = crypto.randomUUID();
  const meal3Id = crypto.randomUUID();
  const meal4Id = crypto.randomUUID();
  const meal5Id = crypto.randomUUID();

  const mealEntries: MealEntry[] = [
    {
      id: meal1Id,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      mealType: 'lunch',
      mealDate: today,
      entryMode: 'detailed',
      totalQuantity: 12,
      memberAllocations: [
        { memberId: jeetMemberId, memberName: 'Jeet', quantity: 4 },
        { memberId: rahulMemberId, memberName: 'Rahul', quantity: 3 },
        { memberId: meetMemberId, memberName: 'Meet', quantity: 2 },
        { memberId: jayMemberId, memberName: 'Jay', quantity: 3 },
      ],
      billingUnit: 'bhakri',
      notes: 'Regular Gujarati lunch tiffin',
      status: 'approved',
      priceSnapshot: 70,
      totalAmount: 840,
      coveredBySubscription: false,
      createdByUserId: jeetUserId,
      createdByRole: 'customer',
      approvedByUserId: adminId,
      approvedAt: now,
      approvalNotes: 'Delivered at 12:30 PM',
      auditTrail: [
        {
          id: crypto.randomUUID(),
          action: 'submitted_for_approval',
          actorUserId: jeetUserId,
          actorName: 'Jeet',
          actorRole: 'customer',
          timestamp: now,
        },
        {
          id: crypto.randomUUID(),
          action: 'approved',
          actorUserId: adminId,
          actorName: 'Hansaben (Aunty)',
          actorRole: 'admin',
          timestamp: now,
          notes: 'Delivered at 12:30 PM',
        },
      ],
    },
    {
      id: meal2Id,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      mealType: 'dinner',
      mealDate: today,
      entryMode: 'detailed',
      totalQuantity: 10,
      memberAllocations: [
        { memberId: jeetMemberId, memberName: 'Jeet', quantity: 3 },
        { memberId: rahulMemberId, memberName: 'Rahul', quantity: 3 },
        { memberId: meetMemberId, memberName: 'Meet', quantity: 2 },
        { memberId: jayMemberId, memberName: 'Jay', quantity: 2 },
      ],
      billingUnit: 'bhakri',
      notes: 'Please include buttermilk',
      status: 'pending',
      priceSnapshot: 70,
      totalAmount: 700,
      coveredBySubscription: false,
      createdByUserId: jeetUserId,
      createdByRole: 'customer',
      auditTrail: [
        {
          id: crypto.randomUUID(),
          action: 'submitted_for_approval',
          actorUserId: jeetUserId,
          actorName: 'Jeet',
          actorRole: 'customer',
          timestamp: now,
          notes: 'Please include buttermilk',
        },
      ],
    },
    {
      id: meal3Id,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room102Id,
      mealType: 'lunch',
      mealDate: yesterday,
      entryMode: 'quick',
      totalQuantity: 6,
      memberAllocations: [],
      billingUnit: 'bhakri',
      notes: 'Room-level quick entry',
      status: 'approved',
      priceSnapshot: 75,
      totalAmount: 450,
      coveredBySubscription: false,
      createdByUserId: adminId,
      createdByRole: 'admin',
      approvedByUserId: adminId,
      approvedAt: now,
      auditTrail: [
        {
          id: crypto.randomUUID(),
          action: 'created_and_approved',
          actorUserId: adminId,
          actorName: 'Hansaben (Aunty)',
          actorRole: 'admin',
          timestamp: now,
        },
      ],
    },
    {
      id: meal4Id,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room103Id,
      mealType: 'lunch',
      mealDate: today,
      entryMode: 'quick',
      totalQuantity: 2,
      memberAllocations: [],
      billingUnit: 'bhakri',
      notes: 'Covered under monthly subscription',
      status: 'approved',
      priceSnapshot: 70,
      totalAmount: 0,
      coveredBySubscription: true,
      createdByUserId: adminId,
      createdByRole: 'admin',
      approvedByUserId: adminId,
      approvedAt: now,
      auditTrail: [
        {
          id: crypto.randomUUID(),
          action: 'created_and_approved',
          actorUserId: adminId,
          actorName: 'Hansaben (Aunty)',
          actorRole: 'admin',
          timestamp: now,
        },
      ],
    },
    {
      id: meal5Id,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      mealType: 'lunch',
      mealDate: threeDaysAgo,
      entryMode: 'quick',
      totalQuantity: 35,
      memberAllocations: [],
      billingUnit: 'bhakri',
      notes: 'Previous week billed consumption',
      status: 'approved',
      priceSnapshot: 70,
      totalAmount: 2450,
      coveredBySubscription: false,
      createdByUserId: adminId,
      createdByRole: 'admin',
      approvedByUserId: adminId,
      approvedAt: now,
      billId: bill101Id,
      auditTrail: [
        {
          id: crypto.randomUUID(),
          action: 'created_and_approved',
          actorUserId: adminId,
          actorName: 'Hansaben (Aunty)',
          actorRole: 'admin',
          timestamp: now,
        },
      ],
    },
  ];

  const bills: Bill[] = [
    {
      id: bill101Id,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      billNumber: 'TF-2026-0001',
      roomId: room101Id,
      frequency: 'weekly',
      periodStart: weekAgo,
      periodEnd: twoDaysAgo,
      consumptionAmount: 2450,
      subscriptionAmount: 0,
      previousOutstanding: 100,
      discountOrAdjustment: -50,
      totalPayable: 2500,
      paidAmount: 1500,
      remainingBalance: 1000,
      status: 'partially_paid',
      lineItems: [
        {
          id: crypto.randomUUID(),
          description: 'Lunch consumption',
          mealType: 'lunch',
          quantity: 35,
          unitPrice: 70,
          amount: 2450,
          mealEntryIds: [meal5Id],
        },
      ],
      adjustmentNotes: 'Festival discount -₹50',
      finalizedAt: now,
      finalizedByUserId: adminId,
    },
  ];

  const payments: Payment[] = [
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      billId: bill101Id,
      amount: 1000,
      method: 'upi',
      paymentDate: twoDaysAgo,
      transactionRef: 'UPI-6354128901',
      notes: 'First partial payment',
      status: 'verified',
      submittedByRole: 'customer',
      submittedByUserId: jeetUserId,
      submittedByName: 'Jeet',
      verifiedByUserId: adminId,
      verifiedAt: now,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      billId: bill101Id,
      amount: 500,
      method: 'cash',
      paymentDate: yesterday,
      notes: 'Second partial payment in cash',
      status: 'verified',
      submittedByRole: 'admin',
      submittedByUserId: adminId,
      submittedByName: 'Hansaben (Aunty)',
      verifiedByUserId: adminId,
      verifiedAt: now,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      roomId: room101Id,
      billId: bill101Id,
      amount: 500,
      method: 'upi',
      paymentDate: today,
      transactionRef: 'UPI-9988123456',
      notes: 'Remaining installment sent via GPay',
      status: 'pending',
      submittedByRole: 'customer',
      submittedByUserId: jeetUserId,
      submittedByName: 'Jeet',
    },
  ];

  const notifications: AppNotification[] = [
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      recipientRole: 'admin',
      eventType: 'meal_submitted',
      title: 'New Meal Entry (Room 101)',
      message: `Jeet submitted 10 bhakri for dinner on ${today}.`,
      relatedId: meal2Id,
      isRead: false,
    },
    {
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
      recipientRole: 'admin',
      eventType: 'payment_submitted',
      title: 'Payment Submitted (Room 101)',
      message: 'Jeet submitted ₹500 via UPI for verification.',
      isRead: false,
    },
  ];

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

      await db.settings.put(settings);
      await db.users.bulkPut(users);
      await db.rooms.bulkPut(rooms);
      await db.members.bulkPut(members);
      await db.pricingRules.bulkPut(pricingRules);
      await db.subscriptions.bulkPut(subscriptions);
      await db.recurringSchedules.bulkPut(schedules);
      await db.mealEntries.bulkPut(mealEntries);
      await db.bills.bulkPut(bills);
      await db.payments.bulkPut(payments);
      await db.notifications.bulkPut(notifications);
    }
  );
}

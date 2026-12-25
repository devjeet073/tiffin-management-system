export type UserRole = 'admin' | 'customer' | 'member';

export type MealType = 'breakfast' | 'lunch' | 'dinner';

export type BillingUnit = 'bhakri' | 'tiffin';

export type MealEntryMode = 'quick' | 'detailed';

export type MealStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancellation_requested'
  | 'cancelled'
  | 'correction_requested';

export type RequestType = 'cancellation' | 'correction';

export type RequestStatus = 'pending' | 'approved' | 'rejected';

export type BillingFrequency = 'weekly' | 'monthly';

export type BillingMode = 'consumption' | 'subscription';

export type BillStatus =
  | 'draft'
  | 'finalized'
  | 'partially_paid'
  | 'paid'
  | 'carried_forward'
  | 'overdue'
  | 'cancelled';

export type PaymentMethod = 'cash' | 'upi';

export type PaymentStatus = 'pending' | 'verified' | 'rejected';

export type BalanceAction =
  | 'carry_forward'
  | 'keep_separate'
  | 'waiver'
  | 'adjustment'
  | 'settlement';

export type LanguageCode = 'en' | 'gu';

export interface BaseEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  syncStatus?: 'local' | 'synced';
}

/** When to remind Masi of a meal that is not written yet, as HH:mm. Null means never. */
export type MealReminders = Partial<Record<MealType, string | null>>;

export interface AppSettings extends BaseEntity {
  businessName: string;
  adminName: string;
  adminPhone: string;
  upiId: string;
  billingUnit: BillingUnit;
  bhakriPrice?: number;
  tiffinPrice?: number;
  weekStartDay: number; // 0 = Sunday, 1 = Monday, ... 6 = Saturday
  language: LanguageCode;
  activeMealTypes: MealType[];
  mealReminders?: MealReminders;
  currencySymbol: string;
}

export interface UserAccount extends BaseEntity {
  name: string;
  phone: string;
  role: UserRole;
  roomId?: string;
  memberId?: string;
  isActive: boolean;
}

export interface Room extends BaseEntity {
  roomNumber: string;
  name: string;
  primaryCustomerId?: string;
  primaryCustomerName: string;
  contactPhone: string;
  billingMode: BillingMode;
  mealPreferences: string;
  outstandingBalance: number; // below zero = the room has credit
  /** A small JPEG as data URL, empty when there is none */
  photo?: string;
  /** The server's mark for this photo, so that it is not sent again and again */
  photoHash?: string;
  isActive: boolean;
}

export interface RoomMember extends BaseEntity {
  roomId: string;
  name: string;
  phone?: string;
  isPrimary: boolean;
  canLogin: boolean;
  isActive: boolean;
}

export interface PricingRule extends BaseEntity {
  scope: 'global' | 'room';
  roomId?: string;
  mealType: MealType;
  billingUnit?: BillingUnit;
  price: number;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string; // YYYY-MM-DD
  isActive: boolean;
}

export interface SubscriptionPlan extends BaseEntity {
  roomId: string;
  planName: string;
  mealTypes: MealType[];
  amount: number;
  frequency: BillingFrequency;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  isActive: boolean;
}

export interface MemberAllocation {
  memberId: string;
  memberName: string;
  quantity: number;
}

export interface AuditRecord {
  id: string;
  action: string;
  actorUserId: string;
  actorName: string;
  actorRole: UserRole;
  timestamp: string;
  notes?: string;
}

export interface RecurringSchedule extends BaseEntity {
  roomId: string;
  mealType: MealType;
  pattern: 'daily' | 'weekdays' | 'custom_dates';
  weekdays: number[]; // 0-6
  customDates: string[]; // YYYY-MM-DD
  startDate: string;
  endDate?: string;
  defaultQuantity: number;
  memberAllocations: MemberAllocation[];
  isActive: boolean;
}

export interface MealEntry extends BaseEntity {
  roomId: string;
  mealType: MealType;
  mealDate: string; // YYYY-MM-DD
  entryMode: MealEntryMode;
  totalQuantity: number;
  memberAllocations: MemberAllocation[];
  billingUnit: BillingUnit;
  notes: string;
  status: MealStatus;
  priceSnapshot: number;
  totalAmount: number;
  coveredBySubscription: boolean;
  createdByUserId: string;
  createdByRole: UserRole;
  approvedByUserId?: string;
  approvedAt?: string;
  approvalNotes?: string;
  scheduleId?: string;
  billId?: string;
  auditTrail: AuditRecord[];
}

export interface MealRequest extends BaseEntity {
  type: RequestType;
  mealEntryId: string;
  roomId: string;
  reason: string;
  originalTotalQuantity: number;
  originalMemberAllocations: MemberAllocation[];
  requestedTotalQuantity?: number;
  requestedMemberAllocations?: MemberAllocation[];
  status: RequestStatus;
  requestedByUserId: string;
  requestedByName: string;
  reviewedByUserId?: string;
  reviewedAt?: string;
  reviewNotes?: string;
  appliesToFinalizedBillId?: string;
}

export interface BillLineItem {
  id: string;
  description: string;
  mealType?: MealType;
  /** Set on subscription charges, to bill each period only once */
  subscriptionId?: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  mealEntryIds: string[];
}

export interface Bill extends BaseEntity {
  billNumber: string;
  roomId: string;
  frequency: BillingFrequency;
  periodStart: string;
  periodEnd: string;
  consumptionAmount: number;
  subscriptionAmount: number;
  /** Whether finalizing adds the room's balance to this bill */
  includesPreviousOutstanding?: boolean;
  previousOutstanding: number;
  discountOrAdjustment: number;
  totalPayable: number;
  paidAmount: number;
  remainingBalance: number;
  status: BillStatus;
  lineItems: BillLineItem[];
  adjustmentNotes: string;
  finalizedAt?: string;
  finalizedByUserId?: string;
}

export interface Payment extends BaseEntity {
  roomId: string;
  billId?: string;
  amount: number;
  method: PaymentMethod;
  paymentDate: string; // YYYY-MM-DD
  transactionRef?: string;
  proofNote?: string;
  notes: string;
  status: PaymentStatus;
  submittedByRole: UserRole;
  submittedByUserId: string;
  submittedByName: string;
  verifiedByUserId?: string;
  verifiedAt?: string;
}

export interface BalanceAdjustment extends BaseEntity {
  roomId: string;
  billId?: string;
  action: BalanceAction;
  amount: number; // positive increases due, negative reduces due/waiver
  reason: string;
  date: string;
  adminUserId: string;
  adminName: string;
}

export interface AppNotification extends BaseEntity {
  recipientRole: UserRole | 'all';
  recipientRoomId?: string;
  eventType:
    | 'meal_submitted'
    | 'meal_approved'
    | 'meal_rejected'
    | 'cancellation_requested'
    | 'cancellation_decided'
    | 'correction_requested'
    | 'correction_decided'
    | 'bill_generated'
    | 'payment_submitted'
    | 'payment_verified'
    | 'balance_reminder';
  title: string;
  message: string;
  relatedId?: string;
  isRead: boolean;
}

export interface DatabaseBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  app: 'tiffin-management-system';
  data: {
    settings: AppSettings[];
    users: UserAccount[];
    rooms: Room[];
    members: RoomMember[];
    pricingRules: PricingRule[];
    subscriptions: SubscriptionPlan[];
    recurringSchedules: RecurringSchedule[];
    mealEntries: MealEntry[];
    mealRequests: MealRequest[];
    bills: Bill[];
    payments: Payment[];
    balanceAdjustments: BalanceAdjustment[];
    notifications: AppNotification[];
  };
}

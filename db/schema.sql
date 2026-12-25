-- PostgreSQL Schema for Tiffin Management System (Neon Serverless Postgres)
-- Note: netlify/functions/_db.ts also runs idempotent DDL automatically on first request.

CREATE TABLE IF NOT EXISTS app_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  business_name TEXT NOT NULL,
  admin_name TEXT NOT NULL,
  admin_phone TEXT NOT NULL DEFAULT '',
  upi_id TEXT NOT NULL DEFAULT '',
  billing_unit TEXT NOT NULL DEFAULT 'bhakri',
  bhakri_price NUMERIC(10, 2) NOT NULL DEFAULT 25,
  tiffin_price NUMERIC(10, 2) NOT NULL DEFAULT 85,
  week_start_day INTEGER NOT NULL DEFAULT 1,
  language TEXT NOT NULL DEFAULT 'en',
  active_meal_types JSONB NOT NULL DEFAULT '["breakfast","lunch","dinner"]'::jsonb,
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS rooms (
  id UUID PRIMARY KEY,
  room_number TEXT NOT NULL,
  name TEXT NOT NULL,
  primary_customer_id UUID,
  primary_customer_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL DEFAULT '',
  billing_mode TEXT NOT NULL DEFAULT 'consumption',
  meal_preferences TEXT NOT NULL DEFAULT '',
  outstanding_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS members (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  can_login BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('admin', 'customer', 'member')),
  room_id UUID REFERENCES rooms(id) ON DELETE SET NULL,
  member_id UUID REFERENCES members(id) ON DELETE SET NULL,
  pin_hash TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS pricing_rules (
  id UUID PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('global', 'room')),
  room_id UUID REFERENCES rooms(id) ON DELETE CASCADE,
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner')),
  billing_unit TEXT NOT NULL DEFAULT 'bhakri',
  price NUMERIC(10, 2) NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  plan_name TEXT NOT NULL,
  meal_types JSONB NOT NULL DEFAULT '[]'::jsonb,
  amount NUMERIC(12, 2) NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS recurring_schedules (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner')),
  pattern TEXT NOT NULL CHECK (pattern IN ('daily', 'weekdays', 'custom_dates')),
  weekdays JSONB NOT NULL DEFAULT '[]'::jsonb,
  custom_dates JSONB NOT NULL DEFAULT '[]'::jsonb,
  start_date TEXT NOT NULL,
  end_date TEXT,
  default_quantity INTEGER NOT NULL DEFAULT 1,
  member_allocations JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS meal_entries (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner')),
  meal_date TEXT NOT NULL,
  entry_mode TEXT NOT NULL CHECK (entry_mode IN ('quick', 'detailed')),
  total_quantity INTEGER NOT NULL,
  member_allocations JSONB NOT NULL DEFAULT '[]'::jsonb,
  billing_unit TEXT NOT NULL DEFAULT 'bhakri',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  price_snapshot NUMERIC(10, 2) NOT NULL,
  total_amount NUMERIC(12, 2) NOT NULL,
  covered_by_subscription BOOLEAN NOT NULL DEFAULT FALSE,
  created_by_user_id UUID NOT NULL,
  created_by_role TEXT NOT NULL,
  approved_by_user_id UUID,
  approved_at TIMESTAMPTZ,
  approval_notes TEXT,
  schedule_id UUID,
  bill_id UUID,
  audit_trail JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS meal_requests (
  id UUID PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('cancellation', 'correction')),
  meal_entry_id UUID NOT NULL REFERENCES meal_entries(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  original_total_quantity INTEGER NOT NULL,
  original_member_allocations JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_total_quantity INTEGER,
  requested_member_allocations JSONB,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by_user_id UUID NOT NULL,
  requested_by_name TEXT NOT NULL,
  reviewed_by_user_id UUID,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  applies_to_finalized_bill_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS bills (
  id UUID PRIMARY KEY,
  bill_number TEXT NOT NULL UNIQUE,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly')),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  consumption_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  subscription_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  previous_outstanding NUMERIC(12, 2) NOT NULL DEFAULT 0,
  includes_previous_outstanding BOOLEAN,
  discount_or_adjustment NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_payable NUMERIC(12, 2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  remaining_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  line_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  adjustment_notes TEXT NOT NULL DEFAULT '',
  finalized_at TIMESTAMPTZ,
  finalized_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  bill_id UUID REFERENCES bills(id) ON DELETE SET NULL,
  amount NUMERIC(12, 2) NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash', 'upi')),
  payment_date TEXT NOT NULL,
  transaction_ref TEXT,
  proof_note TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'rejected')),
  submitted_by_role TEXT NOT NULL,
  submitted_by_user_id UUID NOT NULL,
  submitted_by_name TEXT NOT NULL,
  verified_by_user_id UUID,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS balance_adjustments (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  bill_id UUID REFERENCES bills(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL,
  reason TEXT NOT NULL,
  date TEXT NOT NULL,
  admin_user_id UUID NOT NULL,
  admin_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY,
  recipient_role TEXT NOT NULL,
  recipient_room_id UUID,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  related_id UUID,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- Failed sign-in counters used to slow down PIN guessing
CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_ends_at TIMESTAMPTZ NOT NULL
);

-- For databases created before this column existed
ALTER TABLE bills ADD COLUMN IF NOT EXISTS includes_previous_outstanding BOOLEAN;

CREATE INDEX IF NOT EXISTS idx_meal_entries_room_date ON meal_entries(room_id, meal_date);
CREATE INDEX IF NOT EXISTS idx_bills_room ON bills(room_id);
CREATE INDEX IF NOT EXISTS idx_payments_room ON payments(room_id);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_role, recipient_room_id);

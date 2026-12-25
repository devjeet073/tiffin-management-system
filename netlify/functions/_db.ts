import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { neon } from '@neondatabase/serverless';

export interface SessionClaims {
  userId: string;
  role: 'admin' | 'customer' | 'member';
  roomId?: string | null;
  memberId?: string | null;
  name: string;
  /** Fingerprint of the PIN hash, so changing a PIN signs out older sessions */
  pinVersion: string;
  /** Signed in with the default PIN: the session can only be used to choose a new one */
  mustChangePin?: boolean;
  exp: number;
}

export const DEFAULT_PIN = '1234';

/** From .env.example: publicly known, so never usable as a key */
const EXAMPLE_AUTH_SECRET = 'change-this-to-a-long-random-secret';

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
let schemaInitialized = false;

export function hasDatabaseUrl(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

export function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL environment variable is not configured.');
  }
  return neon(url);
}

function getAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  // DATABASE_URL holds a password only the server knows, so it is a safe stand-in
  const secret =
    configured && configured !== EXAMPLE_AUTH_SECRET ? configured : process.env.DATABASE_URL;
  if (!secret) throw new Error('AUTH_SECRET environment variable is not configured.');
  return secret;
}

export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPin(pin: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  const derived = scryptSync(pin, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function signSessionToken(claims: Omit<SessionClaims, 'exp'>): string {
  const payload: SessionClaims = {
    ...claims,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', getAuthSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(authHeader: string | undefined | null): SessionClaims | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = createHmac('sha256', getAuthSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionClaims;
    if (!claims.exp || claims.exp < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

export function pinVersion(pinHash: unknown): string {
  return createHash('sha256').update(String(pinHash ?? 'unset')).digest('hex').slice(0, 16);
}

/**
 * Verifies the token and reloads the account, so deactivated users, role changes and
 * PIN changes take effect immediately instead of when the token expires.
 */
export async function authenticate(
  authHeader: string | undefined | null
): Promise<SessionClaims | null> {
  const claims = verifySessionToken(authHeader);
  if (!claims) return null;
  const sql = getSql();
  const rows = await sql`
    SELECT id, name, role, room_id, member_id, pin_hash
    FROM users WHERE id = ${claims.userId} AND is_active = TRUE AND deleted_at IS NULL
  `;
  const user = rows[0];
  if (!user || claims.pinVersion !== pinVersion(user.pin_hash)) return null;
  return {
    ...claims,
    role: user.role as SessionClaims['role'],
    roomId: user.room_id ? String(user.room_id) : null,
    memberId: user.member_id ? String(user.member_id) : null,
    name: String(user.name),
  };
}

export function jsonResponse(statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
    body: JSON.stringify(body),
  };
}

/** Details go to the server log only: database errors describe tables and hosts. */
export function errorResponse(error: unknown, message: string) {
  console.error(message, error);
  return jsonResponse(500, { error: message });
}

export async function ensureSchema(): Promise<void> {
  if (schemaInitialized) return;
  const sql = getSql();

  await sql`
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
    )
  `;

  await sql`ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS bhakri_price NUMERIC(10, 2) NOT NULL DEFAULT 25`;
  await sql`ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS meal_reminders JSONB NOT NULL DEFAULT '{}'::jsonb`;
  await sql`ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS tiffin_price NUMERIC(10, 2) NOT NULL DEFAULT 85`;

  await sql`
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
    )
  `;

  await sql`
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
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL,
      room_id UUID REFERENCES rooms(id) ON DELETE SET NULL,
      member_id UUID REFERENCES members(id) ON DELETE SET NULL,
      pin_hash TEXT,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS pricing_rules (
      id UUID PRIMARY KEY,
      scope TEXT NOT NULL,
      room_id UUID REFERENCES rooms(id) ON DELETE CASCADE,
      meal_type TEXT NOT NULL,
      billing_unit TEXT NOT NULL DEFAULT 'bhakri',
      price NUMERIC(10, 2) NOT NULL,
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ
    )
  `;

  await sql`
    ALTER TABLE pricing_rules
    ADD COLUMN IF NOT EXISTS billing_unit TEXT NOT NULL DEFAULT 'bhakri'
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS subscriptions (
      id UUID PRIMARY KEY,
      room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      plan_name TEXT NOT NULL,
      meal_types JSONB NOT NULL DEFAULT '[]'::jsonb,
      amount NUMERIC(12, 2) NOT NULL,
      frequency TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS recurring_schedules (
      id UUID PRIMARY KEY,
      room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      meal_type TEXT NOT NULL,
      pattern TEXT NOT NULL,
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
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS meal_entries (
      id UUID PRIMARY KEY,
      room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      meal_type TEXT NOT NULL,
      meal_date TEXT NOT NULL,
      entry_mode TEXT NOT NULL,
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
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS meal_requests (
      id UUID PRIMARY KEY,
      type TEXT NOT NULL,
      meal_entry_id UUID NOT NULL REFERENCES meal_entries(id) ON DELETE CASCADE,
      room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      original_total_quantity INTEGER NOT NULL,
      original_member_allocations JSONB NOT NULL DEFAULT '[]'::jsonb,
      requested_total_quantity INTEGER,
      requested_member_allocations JSONB,
      status TEXT NOT NULL,
      requested_by_user_id UUID NOT NULL,
      requested_by_name TEXT NOT NULL,
      reviewed_by_user_id UUID,
      reviewed_at TIMESTAMPTZ,
      review_notes TEXT,
      applies_to_finalized_bill_id UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS bills (
      id UUID PRIMARY KEY,
      bill_number TEXT NOT NULL UNIQUE,
      room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      frequency TEXT NOT NULL,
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
    )
  `;

  await sql`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS photo TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE bills ADD COLUMN IF NOT EXISTS includes_previous_outstanding BOOLEAN`;

  await sql`
    CREATE TABLE IF NOT EXISTS payments (
      id UUID PRIMARY KEY,
      room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      bill_id UUID REFERENCES bills(id) ON DELETE SET NULL,
      amount NUMERIC(12, 2) NOT NULL,
      method TEXT NOT NULL,
      payment_date TEXT NOT NULL,
      transaction_ref TEXT,
      proof_note TEXT,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      submitted_by_role TEXT NOT NULL,
      submitted_by_user_id UUID NOT NULL,
      submitted_by_name TEXT NOT NULL,
      verified_by_user_id UUID,
      verified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ
    )
  `;

  await sql`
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
    )
  `;

  await sql`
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
    )
  `;

  // Messages from before push existed count as already sent; new ones start empty
  await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS pushed_at TIMESTAMPTZ DEFAULT NOW()`;
  await sql`ALTER TABLE notifications ALTER COLUMN pushed_at DROP DEFAULT`;

  // The count a room was last told, 0 for a removed meal. Meals from before this existed count as
  // told, in the same step that adds the column, so it happens only once.
  await sql`
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
          AND table_name = 'meal_entries' AND column_name = 'told_quantity'
      ) THEN
        ALTER TABLE meal_entries ADD COLUMN IF NOT EXISTS told_quantity INTEGER;
        UPDATE meal_entries SET told_quantity = CASE
          WHEN deleted_at IS NOT NULL OR status IN ('cancelled', 'rejected') THEN 0
          ELSE total_quantity END
        WHERE status NOT IN ('pending', 'draft');
      END IF;
    END $$
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS meal_reminders_sent (
      meal_date TEXT NOT NULL,
      meal_type TEXT NOT NULL,
      remind_at TEXT NOT NULL,
      PRIMARY KEY (meal_date, meal_type, remind_at)
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS push_keys (
      id TEXT PRIMARY KEY,
      public_key TEXT NOT NULL,
      private_key TEXT NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS push_phones (
      endpoint TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT 'gu',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS login_attempts (
      key TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL,
      window_ends_at TIMESTAMPTZ NOT NULL
    )
  `;

  // Seed fresh defaults if database has no settings/admin yet
  const existingSettings = await sql`SELECT id FROM app_settings WHERE id = 'default'`;
  if (existingSettings.length === 0) {
    await sql`
      INSERT INTO app_settings (id, business_name, admin_name, billing_unit, week_start_day, language, active_meal_types, currency_symbol)
      VALUES ('default', 'Aunty''s Home Tiffin', 'Hansaben (Aunty)', 'bhakri', 1, 'en', '["breakfast","lunch","dinner"]'::jsonb, '₹')
      ON CONFLICT (id) DO NOTHING
    `;
  }

  const existingAdmin = await sql`SELECT id FROM users WHERE role = 'admin' LIMIT 1`;
  if (existingAdmin.length === 0) {
    // Without DEFAULT_ADMIN_PIN the admin has no PIN and cannot sign in until it is set (see auth.ts)
    const adminPin = process.env.DEFAULT_ADMIN_PIN?.trim();
    await sql`
      INSERT INTO users (id, name, phone, role, pin_hash, is_active)
      VALUES (${randomUUID()}, 'Hansaben (Aunty)', '', 'admin', ${adminPin ? hashPin(adminPin) : null}, TRUE)
    `;
  }

  const existingPrices = await sql`SELECT id FROM pricing_rules LIMIT 1`;
  if (existingPrices.length === 0) {
    await sql`
      INSERT INTO pricing_rules (id, scope, meal_type, billing_unit, price, effective_from, is_active)
      VALUES
        (${randomUUID()}, 'global', 'breakfast', 'bhakri', 25, '2026-01-01', TRUE),
        (${randomUUID()}, 'global', 'lunch', 'bhakri', 25, '2026-01-01', TRUE),
        (${randomUUID()}, 'global', 'dinner', 'bhakri', 25, '2026-01-01', TRUE),
        (${randomUUID()}, 'global', 'breakfast', 'tiffin', 85, '2026-01-01', TRUE),
        (${randomUUID()}, 'global', 'lunch', 'tiffin', 85, '2026-01-01', TRUE),
        (${randomUUID()}, 'global', 'dinner', 'tiffin', 85, '2026-01-01', TRUE)
    `;
  }

  schemaInitialized = true;
}

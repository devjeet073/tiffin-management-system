import { type SessionClaims, getSql } from './_db';
import { type EachRow, InputError, type SyncPayload, stamp } from './_syncShared';

const REQUESTED_STATUS: Record<string, string> = {
  cancellation: 'cancellation_requested',
  correction: 'correction_requested',
};

interface Allocation {
  memberId: string;
  memberName: string;
  quantity: number;
}

const MAX_BODY_LENGTH = 1_000_000;
const MAX_ROWS_PER_TABLE = 500;
const MEAL_TYPES = ['breakfast', 'lunch', 'dinner'];
const SCHEDULE_PATTERNS = ['daily', 'weekdays', 'custom_dates'];
const MAX_PAYMENT = 1_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** One room never has this much to send, so it is a fault or an attack */
export function isTooLarge(body: string | null, payload: SyncPayload): boolean {
  return (
    (body?.length ?? 0) > MAX_BODY_LENGTH ||
    Object.values(payload).some((rows) => Array.isArray(rows) && rows.length > MAX_ROWS_PER_TABLE)
  );
}

function shortText(value: unknown, maxLength = 100): string {
  return String(value ?? '').slice(0, maxLength);
}

function oneOf(value: unknown, allowed: string[], label: string): string {
  if (!allowed.includes(String(value))) throw new InputError(`Invalid ${label}.`);
  return String(value);
}

function isoDate(value: unknown, label: string): string {
  const text = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) {
    throw new InputError(`Invalid ${label}.`);
  }
  return text;
}

/** One day of room, because the phone's day can start before the server's */
function pastDate(value: unknown, label: string): string {
  const date = isoDate(value, label);
  if (Date.parse(date) > Date.now() + DAY_MS) throw new InputError(`Invalid ${label}.`);
  return date;
}

function positiveInt(value: unknown, label: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > 1000) throw new InputError(`Invalid ${label}.`);
  return n;
}

function cleanAllocations(value: unknown): Allocation[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).map((a) => ({
    memberId: shortText(a.memberId),
    memberName: shortText(a.memberName),
    quantity: positiveInt(a.quantity, 'quantity'),
  }));
}

function cleanWeekdays(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
}

function cleanDates(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 366).map((d) => isoDate(d, 'date'));
}

/**
 * Applies changes pushed by a customer or member. Nothing in the payload is trusted for
 * ownership, price, approval or role: those come from the session or the database.
 * Rows the user may not write are ignored, and the pull that follows restores the server copy.
 */
export async function pushRoomUserChanges(
  payload: SyncPayload,
  claims: SessionClaims,
  each: EachRow
): Promise<void> {
  const sql = getSql();
  const roomId = claims.roomId;
  const isCustomer = claims.role === 'customer';
  if (!roomId) return;

  // Own profile
  await each('users', payload.users, async (u) => {
    if (u.id !== claims.userId) return;
    await sql`
      UPDATE users SET
        name = ${shortText(u.name)}, phone = ${shortText(u.phone, 30)}, updated_at = ${stamp(u.updatedAt)}
      WHERE id = ${claims.userId} AND ${stamp(u.updatedAt)} >= updated_at
    `;
  });

  if (!isCustomer) {
    await each('members', payload.members, async (m) => {
      if (!claims.memberId || m.id !== claims.memberId) return;
      await sql`
        UPDATE members SET
          name = ${shortText(m.name)}, phone = ${m.phone ? shortText(m.phone, 30) : null},
          updated_at = ${stamp(m.updatedAt)}
        WHERE id = ${claims.memberId} AND ${stamp(m.updatedAt)} >= updated_at
      `;
    });
  } else {
    // updated_at stays as it is: this row also holds the room balance, and a newer timestamp
    // would make the server drop a payment the admin recorded offline a little earlier
    await each('rooms', payload.rooms, async (r) => {
      if (r.id !== roomId) return;
      await sql`
        UPDATE rooms SET
          primary_customer_name = ${shortText(r.primaryCustomerName)},
          contact_phone = ${shortText(r.contactPhone, 30)}
        WHERE id = ${roomId} AND ${stamp(r.updatedAt)} >= updated_at
      `;
    });

    await each('members', payload.members, async (m) => {
      if (m.roomId !== roomId) return;
      await sql`
        INSERT INTO members (
          id, room_id, name, phone, is_primary, can_login, is_active, created_at, updated_at
        ) VALUES (
          ${String(m.id)}, ${roomId}, ${shortText(m.name)}, ${m.phone ? shortText(m.phone, 30) : null},
          FALSE, ${Boolean(m.canLogin)}, ${Boolean(m.isActive ?? true)},
          ${stamp(m.createdAt)}, ${stamp(m.updatedAt)}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          phone = EXCLUDED.phone,
          can_login = members.is_primary OR EXCLUDED.can_login,
          is_active = members.is_primary OR EXCLUDED.is_active,
          updated_at = EXCLUDED.updated_at
        WHERE members.room_id = ${roomId} AND EXCLUDED.updated_at >= members.updated_at
      `;
    });

    // Logins for members of the customer's own room. Never touches admins or other customers.
    await each('users', payload.users, async (u) => {
      if (u.id === claims.userId || u.roomId !== roomId || u.role !== 'member' || !u.memberId) return;
      await sql`
        INSERT INTO users (
          id, name, phone, role, room_id, member_id, is_active, created_at, updated_at
        )
        SELECT
          ${String(u.id)}::uuid, ${shortText(u.name)}, ${shortText(u.phone, 30)}, 'member', m.room_id, m.id,
          ${Boolean(u.isActive ?? true)}::boolean, ${stamp(u.createdAt)}::timestamptz,
          ${stamp(u.updatedAt)}::timestamptz
        FROM members m
        WHERE m.id = ${String(u.memberId)} AND m.room_id = ${roomId} AND NOT m.is_primary
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          phone = EXCLUDED.phone,
          is_active = EXCLUDED.is_active,
          updated_at = EXCLUDED.updated_at
        WHERE users.role = 'member' AND users.room_id = ${roomId}
          AND EXCLUDED.updated_at >= users.updated_at
      `;
    });

    await each('recurringSchedules', payload.recurringSchedules, async (sch) => {
      if (sch.roomId !== roomId) return;
      await sql`
        INSERT INTO recurring_schedules (
          id, room_id, meal_type, pattern, weekdays, custom_dates, start_date, end_date,
          default_quantity, member_allocations, is_active, created_at, updated_at
        ) VALUES (
          ${String(sch.id)}, ${roomId}, ${oneOf(sch.mealType, MEAL_TYPES, 'meal')},
          ${oneOf(sch.pattern, SCHEDULE_PATTERNS, 'schedule')},
          ${JSON.stringify(cleanWeekdays(sch.weekdays))}::jsonb,
          ${JSON.stringify(cleanDates(sch.customDates))}::jsonb,
          ${isoDate(sch.startDate, 'date')}, ${sch.endDate ? isoDate(sch.endDate, 'date') : null},
          ${positiveInt(sch.defaultQuantity, 'quantity')},
          ${JSON.stringify(cleanAllocations(sch.memberAllocations))}::jsonb,
          ${Boolean(sch.isActive ?? true)}, ${stamp(sch.createdAt)}, ${stamp(sch.updatedAt)}
        )
        ON CONFLICT (id) DO UPDATE SET
          pattern = EXCLUDED.pattern,
          weekdays = EXCLUDED.weekdays,
          custom_dates = EXCLUDED.custom_dates,
          default_quantity = EXCLUDED.default_quantity,
          member_allocations = EXCLUDED.member_allocations,
          is_active = EXCLUDED.is_active,
          updated_at = EXCLUDED.updated_at
        WHERE recurring_schedules.room_id = ${roomId}
          AND EXCLUDED.updated_at >= recurring_schedules.updated_at
      `;
    });

    await each('mealEntries', payload.mealEntries, async (e) => {
      if (e.roomId !== roomId) return;
      const existing = await sql`SELECT id FROM meal_entries WHERE id = ${String(e.id)}`;
      const trail = Array.isArray(e.auditTrail) ? e.auditTrail : [];
      const auditFor = (action: string) =>
        JSON.stringify([
          {
            id: shortText(trail.at(-1)?.id ?? e.id),
            action,
            actorUserId: claims.userId,
            actorName: claims.name,
            actorRole: claims.role,
            timestamp: new Date().toISOString(),
            notes: trail.at(-1)?.notes ? shortText(trail.at(-1).notes, 500) : undefined,
          },
        ]);

      if (existing.length > 0) {
        // The only change a customer can make to a saved meal is asking to cancel or correct it
        const status = String(e.status);
        if (!Object.values(REQUESTED_STATUS).includes(status)) return;
        await sql`
          UPDATE meal_entries SET
            status = ${status}, audit_trail = audit_trail || ${auditFor(status)}::jsonb, updated_at = NOW()
          WHERE id = ${String(e.id)} AND room_id = ${roomId} AND status = 'approved'
        `;
        return;
      }

      const mealType = oneOf(e.mealType, MEAL_TYPES, 'meal');
      const mealDate = pastDate(e.mealDate, 'date');
      const allocations = e.entryMode === 'detailed' ? cleanAllocations(e.memberAllocations) : [];
      const quantity = positiveInt(
        allocations.length > 0 ? allocations.reduce((s, a) => s + a.quantity, 0) : e.totalQuantity,
        'quantity'
      );
      const unit = e.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri';
      const prices = await sql`SELECT bhakri_price, tiffin_price FROM app_settings WHERE id = 'default'`;
      const price = Number(unit === 'tiffin' ? prices[0]?.tiffin_price : prices[0]?.bhakri_price);
      if (!Number.isFinite(price)) throw new InputError('Meal price is not configured.');
      const subs = await sql`
        SELECT id FROM subscriptions
        WHERE room_id = ${roomId} AND is_active AND deleted_at IS NULL
          AND start_date <= ${mealDate} AND end_date >= ${mealDate}
          AND meal_types @> ${JSON.stringify([mealType])}::jsonb
        LIMIT 1
      `;
      const covered = subs.length > 0;
      await sql`
        INSERT INTO meal_entries (
          id, room_id, meal_type, meal_date, entry_mode, total_quantity, member_allocations,
          billing_unit, notes, status, price_snapshot, total_amount, covered_by_subscription,
          created_by_user_id, created_by_role, schedule_id, audit_trail, created_at, updated_at
        ) VALUES (
          ${String(e.id)}, ${roomId}, ${mealType}, ${mealDate},
          ${e.entryMode === 'detailed' ? 'detailed' : 'quick'}, ${quantity},
          ${JSON.stringify(allocations)}::jsonb, ${unit}, ${shortText(e.notes, 500)}, 'pending',
          ${price}, ${covered ? 0 : quantity * price}, ${covered}, ${claims.userId}, ${claims.role},
          ${e.scheduleId ? String(e.scheduleId) : null}, ${auditFor('submitted_for_approval')}::jsonb,
          ${stamp(e.createdAt)}, ${stamp(e.updatedAt)}
        )
        ON CONFLICT (id) DO NOTHING
      `;
    });

    await each('mealRequests', payload.mealRequests, async (req) => {
      const type = String(req.type);
      if (!REQUESTED_STATUS[type]) return;
      const requestedQty =
        type === 'correction' ? positiveInt(req.requestedTotalQuantity, 'quantity') : null;
      const requestedAllocations =
        type === 'correction' ? JSON.stringify(cleanAllocations(req.requestedMemberAllocations)) : null;
      await sql`
        INSERT INTO meal_requests (
          id, type, meal_entry_id, room_id, reason, original_total_quantity,
          original_member_allocations, requested_total_quantity, requested_member_allocations,
          status, requested_by_user_id, requested_by_name, created_at, updated_at
        )
        SELECT
          ${String(req.id)}::uuid, ${type}, e.id, e.room_id, ${shortText(req.reason, 500)}, e.total_quantity,
          e.member_allocations, ${requestedQty}::integer, ${requestedAllocations}::jsonb,
          'pending', ${claims.userId}::uuid, ${claims.name}, ${stamp(req.createdAt)}::timestamptz,
          ${stamp(req.updatedAt)}::timestamptz
        FROM meal_entries e
        WHERE e.id = ${String(req.mealEntryId)} AND e.room_id = ${roomId}
          AND e.status = ${REQUESTED_STATUS[type]}
          AND NOT EXISTS (
            SELECT 1 FROM meal_requests r WHERE r.meal_entry_id = e.id AND r.status = 'pending'
          )
        ON CONFLICT (id) DO NOTHING
      `;
    });

    await each('payments', payload.payments, async (p) => {
      if (p.roomId !== roomId) return;
      const amount = Number(p.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_PAYMENT) throw new InputError('Invalid payment amount.');
      await sql`
        INSERT INTO payments (
          id, room_id, bill_id, amount, method, payment_date, transaction_ref, proof_note, notes,
          status, submitted_by_role, submitted_by_user_id, submitted_by_name, created_at, updated_at
        ) VALUES (
          ${String(p.id)}, ${roomId},
          (SELECT id FROM bills WHERE id = ${p.billId ? String(p.billId) : null} AND room_id = ${roomId}),
          ${amount}, ${p.method === 'cash' ? 'cash' : 'upi'}, ${pastDate(p.paymentDate, 'date')},
          ${p.transactionRef ? shortText(p.transactionRef) : null},
          ${p.proofNote ? shortText(p.proofNote, 500) : null}, ${shortText(p.notes, 500)},
          'pending', ${claims.role}, ${claims.userId}, ${claims.name},
          ${stamp(p.createdAt)}, ${stamp(p.updatedAt)}
        )
        ON CONFLICT (id) DO NOTHING
      `;
    });
  }

  await each('notifications', payload.notifications, async (n) => {
    if (n.recipientRole === 'admin' && isCustomer) {
      await sql`
        INSERT INTO notifications (
          id, recipient_role, event_type, title, message, related_id, is_read, created_at, updated_at
        ) VALUES (
          ${String(n.id)}, 'admin', ${shortText(n.eventType)}, ${shortText(n.title, 150)},
          ${shortText(n.message, 500)},
          ${n.relatedId ? String(n.relatedId) : null}, FALSE, ${stamp(n.createdAt)}, ${stamp(n.updatedAt)}
        )
        ON CONFLICT (id) DO NOTHING
      `;
      return;
    }
    await sql`
      UPDATE notifications SET is_read = ${Boolean(n.isRead)}, updated_at = ${stamp(n.updatedAt)}
      WHERE id = ${String(n.id)} AND recipient_room_id = ${roomId}
        AND ${stamp(n.updatedAt)} >= updated_at
    `;
  });
}

import { type SessionClaims, getSql } from './_db';
import { type EachRow, type SyncPayload, iso, stamp } from './_syncShared';

const REQUESTED_STATUS: Record<string, string> = {
  cancellation: 'cancellation_requested',
  correction: 'correction_requested',
};

interface Allocation {
  memberId: string;
  memberName: string;
  quantity: number;
}

function positiveInt(value: unknown, label: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > 1000) throw new Error(`Invalid ${label}.`);
  return n;
}

function cleanAllocations(value: unknown): Allocation[] {
  if (!Array.isArray(value)) return [];
  return value.map((a) => ({
    memberId: String(a.memberId),
    memberName: String(a.memberName),
    quantity: positiveInt(a.quantity, 'quantity'),
  }));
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
        name = ${String(u.name)}, phone = ${String(u.phone || '')}, updated_at = ${stamp(u.updatedAt)}
      WHERE id = ${claims.userId} AND ${stamp(u.updatedAt)} >= updated_at
    `;
  });

  if (!isCustomer) {
    await each('members', payload.members, async (m) => {
      if (!claims.memberId || m.id !== claims.memberId) return;
      await sql`
        UPDATE members SET
          name = ${String(m.name)}, phone = ${m.phone ? String(m.phone) : null},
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
          primary_customer_name = ${String(r.primaryCustomerName)},
          contact_phone = ${String(r.contactPhone || '')}
        WHERE id = ${roomId} AND ${stamp(r.updatedAt)} >= updated_at
      `;
    });

    await each('members', payload.members, async (m) => {
      if (m.roomId !== roomId) return;
      await sql`
        INSERT INTO members (
          id, room_id, name, phone, is_primary, can_login, is_active, created_at, updated_at
        ) VALUES (
          ${String(m.id)}, ${roomId}, ${String(m.name)}, ${m.phone ? String(m.phone) : null},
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
          ${String(u.id)}::uuid, ${String(u.name)}, ${String(u.phone || '')}, 'member', m.room_id, m.id,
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
          ${String(sch.id)}, ${roomId}, ${String(sch.mealType)}, ${String(sch.pattern)},
          ${JSON.stringify(sch.weekdays || [])}::jsonb, ${JSON.stringify(sch.customDates || [])}::jsonb,
          ${String(sch.startDate)}, ${sch.endDate ? String(sch.endDate) : null},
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
            id: String(trail.at(-1)?.id ?? e.id),
            action,
            actorUserId: claims.userId,
            actorName: claims.name,
            actorRole: claims.role,
            timestamp: new Date().toISOString(),
            notes: trail.at(-1)?.notes ? String(trail.at(-1).notes) : undefined,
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

      const allocations = e.entryMode === 'detailed' ? cleanAllocations(e.memberAllocations) : [];
      const quantity = positiveInt(
        allocations.length > 0 ? allocations.reduce((s, a) => s + a.quantity, 0) : e.totalQuantity,
        'quantity'
      );
      const unit = e.billingUnit === 'tiffin' ? 'tiffin' : 'bhakri';
      const prices = await sql`SELECT bhakri_price, tiffin_price FROM app_settings WHERE id = 'default'`;
      const price = Number(unit === 'tiffin' ? prices[0]?.tiffin_price : prices[0]?.bhakri_price);
      if (!Number.isFinite(price)) throw new Error('Meal price is not configured.');
      const subs = await sql`
        SELECT id FROM subscriptions
        WHERE room_id = ${roomId} AND is_active AND deleted_at IS NULL
          AND start_date <= ${String(e.mealDate)} AND end_date >= ${String(e.mealDate)}
          AND meal_types @> ${JSON.stringify([e.mealType])}::jsonb
        LIMIT 1
      `;
      const covered = subs.length > 0;
      await sql`
        INSERT INTO meal_entries (
          id, room_id, meal_type, meal_date, entry_mode, total_quantity, member_allocations,
          billing_unit, notes, status, price_snapshot, total_amount, covered_by_subscription,
          created_by_user_id, created_by_role, schedule_id, audit_trail, created_at, updated_at
        ) VALUES (
          ${String(e.id)}, ${roomId}, ${String(e.mealType)}, ${String(e.mealDate)},
          ${e.entryMode === 'detailed' ? 'detailed' : 'quick'}, ${quantity},
          ${JSON.stringify(allocations)}::jsonb, ${unit}, ${String(e.notes || '')}, 'pending',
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
          ${String(req.id)}::uuid, ${type}, e.id, e.room_id, ${String(req.reason)}, e.total_quantity,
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
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Invalid payment amount.');
      await sql`
        INSERT INTO payments (
          id, room_id, bill_id, amount, method, payment_date, transaction_ref, proof_note, notes,
          status, submitted_by_role, submitted_by_user_id, submitted_by_name, created_at, updated_at
        ) VALUES (
          ${String(p.id)}, ${roomId},
          (SELECT id FROM bills WHERE id = ${p.billId ? String(p.billId) : null} AND room_id = ${roomId}),
          ${amount}, ${p.method === 'cash' ? 'cash' : 'upi'}, ${String(p.paymentDate)},
          ${p.transactionRef ? String(p.transactionRef) : null},
          ${p.proofNote ? String(p.proofNote) : null}, ${String(p.notes || '')},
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
          ${String(n.id)}, 'admin', ${String(n.eventType)}, ${String(n.title)}, ${String(n.message)},
          ${n.relatedId ? String(n.relatedId) : null}, FALSE, ${iso(n.createdAt)}, ${stamp(n.updatedAt)}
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

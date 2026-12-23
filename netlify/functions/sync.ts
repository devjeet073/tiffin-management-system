import type { Handler } from '@netlify/functions';
import { ensureSchema, getSql, hasDatabaseUrl, jsonResponse, verifySessionToken } from './_db';

type Row = Record<string, unknown>;

interface SyncPayload {
  settings?: Row[];
  users?: Row[];
  rooms?: Row[];
  members?: Row[];
  pricingRules?: Row[];
  subscriptions?: Row[];
  recurringSchedules?: Row[];
  mealEntries?: Row[];
  mealRequests?: Row[];
  bills?: Row[];
  payments?: Row[];
  balanceAdjustments?: Row[];
  notifications?: Row[];
}

function iso(v: unknown): string {
  if (!v) return new Date().toISOString();
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function optIso(v: unknown): string | undefined {
  if (!v) return undefined;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

export const handler: Handler = async (event) => {
  if (!hasDatabaseUrl()) {
    return jsonResponse(503, { error: 'Neon DATABASE_URL is not configured.' });
  }

  const claims = verifySessionToken(event.headers.authorization || event.headers.Authorization);
  if (!claims) {
    return jsonResponse(401, { error: 'Authentication required for Neon sync.' });
  }

  try {
    await ensureSchema();
    const sql = getSql();

    if (event.httpMethod === 'POST') {
      const payload = JSON.parse(event.body || '{}') as SyncPayload;
      const isAdmin = claims.role === 'admin';
      const userRoomId = claims.roomId;

      // 1. Settings (Admin only)
      if (isAdmin && payload.settings?.length) {
        for (const s of payload.settings) {
          await sql`
            INSERT INTO app_settings (
              id, business_name, admin_name, admin_phone, upi_id, billing_unit,
              bhakri_price, tiffin_price,
              week_start_day, language, active_meal_types, currency_symbol,
              created_at, updated_at, deleted_at
            ) VALUES (
              ${String(s.id || 'default')}, ${String(s.businessName || '')}, ${String(s.adminName || '')},
              ${String(s.adminPhone || '')}, ${String(s.upiId || '')}, ${String(s.billingUnit || 'bhakri')},
              ${Number(s.bhakriPrice ?? 25)}, ${Number(s.tiffinPrice ?? 85)},
              ${Number(s.weekStartDay ?? 1)}, ${String(s.language || 'en')},
              ${JSON.stringify(s.activeMealTypes || ['breakfast', 'lunch', 'dinner'])}::jsonb,
              ${String(s.currencySymbol || '₹')},
              ${iso(s.createdAt)}, ${iso(s.updatedAt)}, ${s.deletedAt ? iso(s.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              business_name = EXCLUDED.business_name,
              admin_name = EXCLUDED.admin_name,
              admin_phone = EXCLUDED.admin_phone,
              upi_id = EXCLUDED.upi_id,
              billing_unit = EXCLUDED.billing_unit,
              bhakri_price = EXCLUDED.bhakri_price,
              tiffin_price = EXCLUDED.tiffin_price,
              week_start_day = EXCLUDED.week_start_day,
              language = EXCLUDED.language,
              active_meal_types = EXCLUDED.active_meal_types,
              currency_symbol = EXCLUDED.currency_symbol,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= app_settings.updated_at
          `;
        }
      }

      // 2. Rooms (Admin, or Primary Customer updating own contact/name)
      if (payload.rooms?.length && (isAdmin || claims.role === 'customer')) {
        for (const r of payload.rooms) {
          if (!isAdmin) {
            if (r.id === userRoomId) {
              await sql`
                UPDATE rooms SET
                  primary_customer_name = ${String(r.primaryCustomerName)},
                  contact_phone = ${String(r.contactPhone || '')},
                  updated_at = ${iso(r.updatedAt)}
                WHERE id = ${userRoomId} AND ${iso(r.updatedAt)} >= updated_at
              `;
            }
            continue;
          }
          await sql`
            INSERT INTO rooms (
              id, room_number, name, primary_customer_id, primary_customer_name,
              contact_phone, billing_mode, meal_preferences, outstanding_balance,
              is_active, created_at, updated_at, deleted_at
            ) VALUES (
              ${String(r.id)}, ${String(r.roomNumber)}, ${String(r.name)},
              ${r.primaryCustomerId ? String(r.primaryCustomerId) : null},
              ${String(r.primaryCustomerName)}, ${String(r.contactPhone || '')},
              ${String(r.billingMode || 'consumption')}, ${String(r.mealPreferences || '')},
              ${Number(r.outstandingBalance || 0)}, ${Boolean(r.isActive ?? true)},
              ${iso(r.createdAt)}, ${iso(r.updatedAt)}, ${r.deletedAt ? iso(r.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              room_number = EXCLUDED.room_number,
              name = EXCLUDED.name,
              primary_customer_id = EXCLUDED.primary_customer_id,
              primary_customer_name = EXCLUDED.primary_customer_name,
              contact_phone = EXCLUDED.contact_phone,
              billing_mode = EXCLUDED.billing_mode,
              meal_preferences = EXCLUDED.meal_preferences,
              outstanding_balance = EXCLUDED.outstanding_balance,
              is_active = EXCLUDED.is_active,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= rooms.updated_at
          `;
        }
      }

      // 3. Members (Admin, Primary Customer for their own room, or Member updating self)
      if (payload.members?.length) {
        for (const m of payload.members) {
          if (
            !isAdmin &&
            !(claims.role === 'customer' && m.roomId === userRoomId) &&
            !(claims.role === 'member' && m.id === claims.memberId)
          ) {
            continue;
          }
          if (claims.role === 'member') {
            await sql`
              UPDATE members SET
                name = ${String(m.name)},
                phone = ${m.phone ? String(m.phone) : null},
                updated_at = ${iso(m.updatedAt)}
              WHERE id = ${String(claims.memberId)} AND ${iso(m.updatedAt)} >= updated_at
            `;
            continue;
          }
          await sql`
            INSERT INTO members (
              id, room_id, name, phone, is_primary, can_login, is_active,
              created_at, updated_at, deleted_at
            ) VALUES (
              ${String(m.id)}, ${String(m.roomId)}, ${String(m.name)},
              ${m.phone ? String(m.phone) : null}, ${Boolean(m.isPrimary)},
              ${Boolean(m.canLogin)}, ${Boolean(m.isActive ?? true)},
              ${iso(m.createdAt)}, ${iso(m.updatedAt)}, ${m.deletedAt ? iso(m.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name,
              phone = EXCLUDED.phone,
              is_primary = EXCLUDED.is_primary,
              can_login = EXCLUDED.can_login,
              is_active = EXCLUDED.is_active,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= members.updated_at
          `;
        }
      }

      // 4. Users (Admin, Customer adding room members, or any user updating own profile)
      if (payload.users?.length) {
        for (const u of payload.users) {
          if (!isAdmin && u.id === claims.userId) {
            await sql`
              UPDATE users SET
                name = ${String(u.name)},
                phone = ${String(u.phone || '')},
                updated_at = ${iso(u.updatedAt)}
              WHERE id = ${claims.userId} AND ${iso(u.updatedAt)} >= updated_at
            `;
            continue;
          }
          if (!isAdmin && !(claims.role === 'customer' && u.roomId === userRoomId && u.role === 'member')) {
            continue;
          }
          // Never insert duplicate admin rows from local placeholder seeds
          if (u.role === 'admin') {
            await sql`
              UPDATE users SET
                name = ${String(u.name)},
                phone = ${String(u.phone || '')},
                updated_at = ${iso(u.updatedAt)}
              WHERE id = ${String(u.id)} AND ${iso(u.updatedAt)} >= updated_at
            `;
            continue;
          }
          await sql`
            INSERT INTO users (
              id, name, phone, role, room_id, member_id, is_active,
              created_at, updated_at, deleted_at
            ) VALUES (
              ${String(u.id)}, ${String(u.name)}, ${String(u.phone || '')},
              ${String(u.role)}, ${u.roomId ? String(u.roomId) : null},
              ${u.memberId ? String(u.memberId) : null}, ${Boolean(u.isActive ?? true)},
              ${iso(u.createdAt)}, ${iso(u.updatedAt)}, ${u.deletedAt ? iso(u.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name,
              phone = EXCLUDED.phone,
              role = EXCLUDED.role,
              room_id = EXCLUDED.room_id,
              member_id = EXCLUDED.member_id,
              is_active = EXCLUDED.is_active,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= users.updated_at
          `;
        }
      }

      // 5. Pricing rules & Subscriptions (Admin only)
      if (isAdmin && payload.pricingRules?.length) {
        for (const p of payload.pricingRules) {
          await sql`
            INSERT INTO pricing_rules (
              id, scope, room_id, meal_type, billing_unit, price, effective_from, effective_to,
              is_active, created_at, updated_at, deleted_at
            ) VALUES (
              ${String(p.id)}, ${String(p.scope)}, ${p.roomId ? String(p.roomId) : null},
              ${String(p.mealType)}, ${String(p.billingUnit || 'bhakri')}, ${Number(p.price)}, ${String(p.effectiveFrom)},
              ${p.effectiveTo ? String(p.effectiveTo) : null}, ${Boolean(p.isActive ?? true)},
              ${iso(p.createdAt)}, ${iso(p.updatedAt)}, ${p.deletedAt ? iso(p.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              billing_unit = EXCLUDED.billing_unit,
              price = EXCLUDED.price,
              effective_from = EXCLUDED.effective_from,
              effective_to = EXCLUDED.effective_to,
              is_active = EXCLUDED.is_active,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= pricing_rules.updated_at
          `;
        }
      }

      if (isAdmin && payload.subscriptions?.length) {
        for (const s of payload.subscriptions) {
          await sql`
            INSERT INTO subscriptions (
              id, room_id, plan_name, meal_types, amount, frequency,
              start_date, end_date, is_active, created_at, updated_at, deleted_at
            ) VALUES (
              ${String(s.id)}, ${String(s.roomId)}, ${String(s.planName)},
              ${JSON.stringify(s.mealTypes || [])}::jsonb, ${Number(s.amount)},
              ${String(s.frequency)}, ${String(s.startDate)}, ${String(s.endDate)},
              ${Boolean(s.isActive ?? true)}, ${iso(s.createdAt)}, ${iso(s.updatedAt)},
              ${s.deletedAt ? iso(s.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              plan_name = EXCLUDED.plan_name,
              meal_types = EXCLUDED.meal_types,
              amount = EXCLUDED.amount,
              frequency = EXCLUDED.frequency,
              start_date = EXCLUDED.start_date,
              end_date = EXCLUDED.end_date,
              is_active = EXCLUDED.is_active,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= subscriptions.updated_at
          `;
        }
      }

      // 6. Recurring schedules (Admin or Customer for their room)
      if (payload.recurringSchedules?.length && (isAdmin || claims.role === 'customer')) {
        for (const sch of payload.recurringSchedules) {
          if (!isAdmin && sch.roomId !== userRoomId) continue;
          await sql`
            INSERT INTO recurring_schedules (
              id, room_id, meal_type, pattern, weekdays, custom_dates,
              start_date, end_date, default_quantity, member_allocations,
              is_active, created_at, updated_at, deleted_at
            ) VALUES (
              ${String(sch.id)}, ${String(sch.roomId)}, ${String(sch.mealType)},
              ${String(sch.pattern)}, ${JSON.stringify(sch.weekdays || [])}::jsonb,
              ${JSON.stringify(sch.customDates || [])}::jsonb,
              ${String(sch.startDate)}, ${sch.endDate ? String(sch.endDate) : null},
              ${Number(sch.defaultQuantity || 1)},
              ${JSON.stringify(sch.memberAllocations || [])}::jsonb,
              ${Boolean(sch.isActive ?? true)}, ${iso(sch.createdAt)}, ${iso(sch.updatedAt)},
              ${sch.deletedAt ? iso(sch.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              pattern = EXCLUDED.pattern,
              weekdays = EXCLUDED.weekdays,
              custom_dates = EXCLUDED.custom_dates,
              default_quantity = EXCLUDED.default_quantity,
              member_allocations = EXCLUDED.member_allocations,
              is_active = EXCLUDED.is_active,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= recurring_schedules.updated_at
          `;
        }
      }

      // 7. Meal entries
      if (payload.mealEntries?.length && (isAdmin || claims.role === 'customer')) {
        for (const e of payload.mealEntries) {
          if (!isAdmin && e.roomId !== userRoomId) continue;
          await sql`
            INSERT INTO meal_entries (
              id, room_id, meal_type, meal_date, entry_mode, total_quantity,
              member_allocations, billing_unit, notes, status, price_snapshot,
              total_amount, covered_by_subscription, created_by_user_id, created_by_role,
              approved_by_user_id, approved_at, approval_notes, schedule_id, bill_id,
              audit_trail, created_at, updated_at, deleted_at
            ) VALUES (
              ${String(e.id)}, ${String(e.roomId)}, ${String(e.mealType)}, ${String(e.mealDate)},
              ${String(e.entryMode)}, ${Number(e.totalQuantity)},
              ${JSON.stringify(e.memberAllocations || [])}::jsonb,
              ${String(e.billingUnit || 'bhakri')}, ${String(e.notes || '')},
              ${isAdmin ? String(e.status) : String(e.status === 'approved' ? 'pending' : e.status)},
              ${Number(e.priceSnapshot)}, ${Number(e.totalAmount)},
              ${Boolean(e.coveredBySubscription)}, ${String(e.createdByUserId)},
              ${String(e.createdByRole)},
              ${isAdmin && e.approvedByUserId ? String(e.approvedByUserId) : null},
              ${isAdmin && e.approvedAt ? iso(e.approvedAt) : null},
              ${e.approvalNotes ? String(e.approvalNotes) : null},
              ${e.scheduleId ? String(e.scheduleId) : null},
              ${e.billId ? String(e.billId) : null},
              ${JSON.stringify(e.auditTrail || [])}::jsonb,
              ${iso(e.createdAt)}, ${iso(e.updatedAt)}, ${e.deletedAt ? iso(e.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              room_id = CASE WHEN ${isAdmin} THEN EXCLUDED.room_id ELSE meal_entries.room_id END,
              meal_type = CASE WHEN ${isAdmin} THEN EXCLUDED.meal_type ELSE meal_entries.meal_type END,
              meal_date = CASE WHEN ${isAdmin} THEN EXCLUDED.meal_date ELSE meal_entries.meal_date END,
              entry_mode = CASE WHEN ${isAdmin} THEN EXCLUDED.entry_mode ELSE meal_entries.entry_mode END,
              total_quantity = EXCLUDED.total_quantity,
              member_allocations = EXCLUDED.member_allocations,
              billing_unit = CASE WHEN ${isAdmin} THEN EXCLUDED.billing_unit ELSE meal_entries.billing_unit END,
              notes = EXCLUDED.notes,
              status = EXCLUDED.status,
              price_snapshot = CASE WHEN ${isAdmin} THEN EXCLUDED.price_snapshot ELSE meal_entries.price_snapshot END,
              total_amount = EXCLUDED.total_amount,
              covered_by_subscription = CASE WHEN ${isAdmin} THEN EXCLUDED.covered_by_subscription ELSE meal_entries.covered_by_subscription END,
              approved_by_user_id = EXCLUDED.approved_by_user_id,
              approved_at = EXCLUDED.approved_at,
              approval_notes = EXCLUDED.approval_notes,
              bill_id = EXCLUDED.bill_id,
              audit_trail = EXCLUDED.audit_trail,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= meal_entries.updated_at
          `;
        }
      }

      // 8. Meal requests
      if (payload.mealRequests?.length && (isAdmin || claims.role === 'customer')) {
        for (const req of payload.mealRequests) {
          if (!isAdmin && req.roomId !== userRoomId) continue;
          await sql`
            INSERT INTO meal_requests (
              id, type, meal_entry_id, room_id, reason, original_total_quantity,
              original_member_allocations, requested_total_quantity, requested_member_allocations,
              status, requested_by_user_id, requested_by_name, reviewed_by_user_id,
              reviewed_at, review_notes, applies_to_finalized_bill_id,
              created_at, updated_at, deleted_at
            ) VALUES (
              ${String(req.id)}, ${String(req.type)}, ${String(req.mealEntryId)},
              ${String(req.roomId)}, ${String(req.reason)}, ${Number(req.originalTotalQuantity)},
              ${JSON.stringify(req.originalMemberAllocations || [])}::jsonb,
              ${req.requestedTotalQuantity != null ? Number(req.requestedTotalQuantity) : null},
              ${req.requestedMemberAllocations ? JSON.stringify(req.requestedMemberAllocations) : null}::jsonb,
              ${isAdmin ? String(req.status) : 'pending'},
              ${String(req.requestedByUserId)}, ${String(req.requestedByName)},
              ${isAdmin && req.reviewedByUserId ? String(req.reviewedByUserId) : null},
              ${isAdmin && req.reviewedAt ? iso(req.reviewedAt) : null},
              ${req.reviewNotes ? String(req.reviewNotes) : null},
              ${req.appliesToFinalizedBillId ? String(req.appliesToFinalizedBillId) : null},
              ${iso(req.createdAt)}, ${iso(req.updatedAt)}, ${req.deletedAt ? iso(req.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              status = EXCLUDED.status,
              reviewed_by_user_id = EXCLUDED.reviewed_by_user_id,
              reviewed_at = EXCLUDED.reviewed_at,
              review_notes = EXCLUDED.review_notes,
              applies_to_finalized_bill_id = EXCLUDED.applies_to_finalized_bill_id,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= meal_requests.updated_at
          `;
        }
      }

      // 9. Bills (Admin only)
      if (isAdmin && payload.bills?.length) {
        for (const b of payload.bills) {
          await sql`
            INSERT INTO bills (
              id, bill_number, room_id, frequency, period_start, period_end,
              consumption_amount, subscription_amount, previous_outstanding,
              discount_or_adjustment, total_payable, paid_amount, remaining_balance,
              status, line_items, adjustment_notes, finalized_at, finalized_by_user_id,
              created_at, updated_at, deleted_at
            ) VALUES (
              ${String(b.id)}, ${String(b.billNumber)}, ${String(b.roomId)},
              ${String(b.frequency)}, ${String(b.periodStart)}, ${String(b.periodEnd)},
              ${Number(b.consumptionAmount)}, ${Number(b.subscriptionAmount)},
              ${Number(b.previousOutstanding)}, ${Number(b.discountOrAdjustment)},
              ${Number(b.totalPayable)}, ${Number(b.paidAmount)}, ${Number(b.remainingBalance)},
              ${String(b.status)}, ${JSON.stringify(b.lineItems || [])}::jsonb,
              ${String(b.adjustmentNotes || '')},
              ${b.finalizedAt ? iso(b.finalizedAt) : null},
              ${b.finalizedByUserId ? String(b.finalizedByUserId) : null},
              ${iso(b.createdAt)}, ${iso(b.updatedAt)}, ${b.deletedAt ? iso(b.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              paid_amount = EXCLUDED.paid_amount,
              remaining_balance = EXCLUDED.remaining_balance,
              status = EXCLUDED.status,
              finalized_at = EXCLUDED.finalized_at,
              finalized_by_user_id = EXCLUDED.finalized_by_user_id,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= bills.updated_at
          `;
        }
      }

      // 10. Payments
      if (payload.payments?.length && (isAdmin || claims.role === 'customer')) {
        for (const p of payload.payments) {
          if (!isAdmin && p.roomId !== userRoomId) continue;
          await sql`
            INSERT INTO payments (
              id, room_id, bill_id, amount, method, payment_date, transaction_ref,
              proof_note, notes, status, submitted_by_role, submitted_by_user_id,
              submitted_by_name, verified_by_user_id, verified_at,
              created_at, updated_at, deleted_at
            ) VALUES (
              ${String(p.id)}, ${String(p.roomId)}, ${p.billId ? String(p.billId) : null},
              ${Number(p.amount)}, ${String(p.method)}, ${String(p.paymentDate)},
              ${p.transactionRef ? String(p.transactionRef) : null},
              ${p.proofNote ? String(p.proofNote) : null}, ${String(p.notes || '')},
              ${isAdmin ? String(p.status) : 'pending'},
              ${String(p.submittedByRole)}, ${String(p.submittedByUserId)},
              ${String(p.submittedByName)},
              ${isAdmin && p.verifiedByUserId ? String(p.verifiedByUserId) : null},
              ${isAdmin && p.verifiedAt ? iso(p.verifiedAt) : null},
              ${iso(p.createdAt)}, ${iso(p.updatedAt)}, ${p.deletedAt ? iso(p.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              status = EXCLUDED.status,
              verified_by_user_id = EXCLUDED.verified_by_user_id,
              verified_at = EXCLUDED.verified_at,
              updated_at = EXCLUDED.updated_at,
              deleted_at = EXCLUDED.deleted_at
            WHERE EXCLUDED.updated_at >= payments.updated_at
          `;
        }
      }

      // 11. Balance Adjustments (Admin only)
      if (isAdmin && payload.balanceAdjustments?.length) {
        for (const a of payload.balanceAdjustments) {
          await sql`
            INSERT INTO balance_adjustments (
              id, room_id, bill_id, action, amount, reason, date,
              admin_user_id, admin_name, created_at, updated_at, deleted_at
            ) VALUES (
              ${String(a.id)}, ${String(a.roomId)}, ${a.billId ? String(a.billId) : null},
              ${String(a.action)}, ${Number(a.amount)}, ${String(a.reason)},
              ${String(a.date)}, ${String(a.adminUserId)}, ${String(a.adminName)},
              ${iso(a.createdAt)}, ${iso(a.updatedAt)}, ${a.deletedAt ? iso(a.deletedAt) : null}
            )
            ON CONFLICT (id) DO NOTHING
          `;
        }
      }

      // 12. Notifications
      if (payload.notifications?.length) {
        for (const n of payload.notifications) {
          await sql`
            INSERT INTO notifications (
              id, recipient_role, recipient_room_id, event_type, title, message,
              related_id, is_read, created_at, updated_at, deleted_at
            ) VALUES (
              ${String(n.id)}, ${String(n.recipientRole)},
              ${n.recipientRoomId ? String(n.recipientRoomId) : null},
              ${String(n.eventType)}, ${String(n.title)}, ${String(n.message)},
              ${n.relatedId ? String(n.relatedId) : null}, ${Boolean(n.isRead)},
              ${iso(n.createdAt)}, ${iso(n.updatedAt)}, ${n.deletedAt ? iso(n.deletedAt) : null}
            )
            ON CONFLICT (id) DO UPDATE SET
              is_read = EXCLUDED.is_read,
              updated_at = EXCLUDED.updated_at
            WHERE EXCLUDED.updated_at >= notifications.updated_at
          `;
        }
      }
    }

    // Pull authoritative role-scoped state from Neon Postgres
    const isAdmin = claims.role === 'admin';
    const roomId = claims.roomId;

    const settingsRows = await sql`SELECT * FROM app_settings WHERE id = 'default'`;
    const roomsRows = isAdmin
      ? await sql`SELECT * FROM rooms ORDER BY room_number ASC`
      : await sql`SELECT * FROM rooms WHERE id = ${roomId}`;
    const membersRows = isAdmin
      ? await sql`SELECT * FROM members`
      : await sql`SELECT * FROM members WHERE room_id = ${roomId}`;
    const usersRows = isAdmin
      ? await sql`SELECT id, name, phone, role, room_id, member_id, is_active, created_at, updated_at, deleted_at FROM users`
      : await sql`SELECT id, name, phone, role, room_id, member_id, is_active, created_at, updated_at, deleted_at FROM users WHERE id = ${claims.userId}`;
    const pricingRows = isAdmin
      ? await sql`SELECT * FROM pricing_rules`
      : await sql`SELECT * FROM pricing_rules WHERE scope = 'global' OR room_id = ${roomId}`;
    const subRows = isAdmin
      ? await sql`SELECT * FROM subscriptions`
      : await sql`SELECT * FROM subscriptions WHERE room_id = ${roomId}`;
    const schRows = isAdmin
      ? await sql`SELECT * FROM recurring_schedules`
      : await sql`SELECT * FROM recurring_schedules WHERE room_id = ${roomId}`;
    const mealRows = isAdmin
      ? await sql`SELECT * FROM meal_entries ORDER BY meal_date DESC`
      : await sql`SELECT * FROM meal_entries WHERE room_id = ${roomId} ORDER BY meal_date DESC`;
    const reqRows = isAdmin
      ? await sql`SELECT * FROM meal_requests`
      : await sql`SELECT * FROM meal_requests WHERE room_id = ${roomId}`;
    const billRows = isAdmin
      ? await sql`SELECT * FROM bills ORDER BY created_at DESC`
      : await sql`SELECT * FROM bills WHERE room_id = ${roomId} ORDER BY created_at DESC`;
    const payRows = isAdmin
      ? await sql`SELECT * FROM payments ORDER BY created_at DESC`
      : await sql`SELECT * FROM payments WHERE room_id = ${roomId} ORDER BY created_at DESC`;
    const adjRows = isAdmin
      ? await sql`SELECT * FROM balance_adjustments ORDER BY created_at DESC`
      : await sql`SELECT * FROM balance_adjustments WHERE room_id = ${roomId} ORDER BY created_at DESC`;
    const notifRows = isAdmin
      ? await sql`SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100`
      : await sql`SELECT * FROM notifications WHERE recipient_role = 'all' OR recipient_room_id = ${roomId} ORDER BY created_at DESC LIMIT 100`;

    return jsonResponse(200, {
      syncedAt: new Date().toISOString(),
      data: {
        settings: settingsRows.map((s) => ({
          id: s.id,
          businessName: s.business_name,
          adminName: s.admin_name,
          adminPhone: s.admin_phone,
          upiId: s.upi_id,
          billingUnit: s.billing_unit,
          bhakriPrice: Number(s.bhakri_price ?? 25),
          tiffinPrice: Number(s.tiffin_price ?? 85),
          weekStartDay: Number(s.week_start_day),
          language: s.language,
          activeMealTypes: s.active_meal_types,
          currencySymbol: s.currency_symbol,
          createdAt: iso(s.created_at),
          updatedAt: iso(s.updated_at),
          deletedAt: optIso(s.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        rooms: roomsRows.map((r) => ({
          id: r.id,
          roomNumber: r.room_number,
          name: r.name,
          primaryCustomerId: r.primary_customer_id ?? undefined,
          primaryCustomerName: r.primary_customer_name,
          contactPhone: r.contact_phone,
          billingMode: r.billing_mode,
          mealPreferences: r.meal_preferences,
          outstandingBalance: Number(r.outstanding_balance),
          isActive: Boolean(r.is_active),
          createdAt: iso(r.created_at),
          updatedAt: iso(r.updated_at),
          deletedAt: optIso(r.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        members: membersRows.map((m) => ({
          id: m.id,
          roomId: m.room_id,
          name: m.name,
          phone: m.phone ?? undefined,
          isPrimary: Boolean(m.is_primary),
          canLogin: Boolean(m.can_login),
          isActive: Boolean(m.is_active),
          createdAt: iso(m.created_at),
          updatedAt: iso(m.updated_at),
          deletedAt: optIso(m.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        users: usersRows.map((u) => ({
          id: u.id,
          name: u.name,
          phone: u.phone,
          role: u.role,
          roomId: u.room_id ?? undefined,
          memberId: u.member_id ?? undefined,
          isActive: Boolean(u.is_active),
          createdAt: iso(u.created_at),
          updatedAt: iso(u.updated_at),
          deletedAt: optIso(u.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        pricingRules: pricingRows.map((p) => ({
          id: p.id,
          scope: p.scope,
          roomId: p.room_id ?? undefined,
          mealType: p.meal_type,
          billingUnit: p.billing_unit ?? 'bhakri',
          price: Number(p.price),
          effectiveFrom: p.effective_from,
          effectiveTo: p.effective_to ?? undefined,
          isActive: Boolean(p.is_active),
          createdAt: iso(p.created_at),
          updatedAt: iso(p.updated_at),
          deletedAt: optIso(p.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        subscriptions: subRows.map((s) => ({
          id: s.id,
          roomId: s.room_id,
          planName: s.plan_name,
          mealTypes: s.meal_types,
          amount: Number(s.amount),
          frequency: s.frequency,
          startDate: s.start_date,
          endDate: s.end_date,
          isActive: Boolean(s.is_active),
          createdAt: iso(s.created_at),
          updatedAt: iso(s.updated_at),
          deletedAt: optIso(s.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        recurringSchedules: schRows.map((sch) => ({
          id: sch.id,
          roomId: sch.room_id,
          mealType: sch.meal_type,
          pattern: sch.pattern,
          weekdays: sch.weekdays,
          customDates: sch.custom_dates,
          startDate: sch.start_date,
          endDate: sch.end_date ?? undefined,
          defaultQuantity: Number(sch.default_quantity),
          memberAllocations: sch.member_allocations,
          isActive: Boolean(sch.is_active),
          createdAt: iso(sch.created_at),
          updatedAt: iso(sch.updated_at),
          deletedAt: optIso(sch.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        mealEntries: mealRows.map((e) => ({
          id: e.id,
          roomId: e.room_id,
          mealType: e.meal_type,
          mealDate: e.meal_date,
          entryMode: e.entry_mode,
          totalQuantity: Number(e.total_quantity),
          memberAllocations: e.member_allocations,
          billingUnit: e.billing_unit,
          notes: e.notes,
          status: e.status,
          priceSnapshot: Number(e.price_snapshot),
          totalAmount: Number(e.total_amount),
          coveredBySubscription: Boolean(e.covered_by_subscription),
          createdByUserId: e.created_by_user_id,
          createdByRole: e.created_by_role,
          approvedByUserId: e.approved_by_user_id ?? undefined,
          approvedAt: optIso(e.approved_at),
          approvalNotes: e.approval_notes ?? undefined,
          scheduleId: e.schedule_id ?? undefined,
          billId: e.bill_id ?? undefined,
          auditTrail: e.audit_trail,
          createdAt: iso(e.created_at),
          updatedAt: iso(e.updated_at),
          deletedAt: optIso(e.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        mealRequests: reqRows.map((req) => ({
          id: req.id,
          type: req.type,
          mealEntryId: req.meal_entry_id,
          roomId: req.room_id,
          reason: req.reason,
          originalTotalQuantity: Number(req.original_total_quantity),
          originalMemberAllocations: req.original_member_allocations,
          requestedTotalQuantity:
            req.requested_total_quantity != null ? Number(req.requested_total_quantity) : undefined,
          requestedMemberAllocations: req.requested_member_allocations ?? undefined,
          status: req.status,
          requestedByUserId: req.requested_by_user_id,
          requestedByName: req.requested_by_name,
          reviewedByUserId: req.reviewed_by_user_id ?? undefined,
          reviewedAt: optIso(req.reviewed_at),
          reviewNotes: req.review_notes ?? undefined,
          appliesToFinalizedBillId: req.applies_to_finalized_bill_id ?? undefined,
          createdAt: iso(req.created_at),
          updatedAt: iso(req.updated_at),
          deletedAt: optIso(req.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        bills: billRows.map((b) => ({
          id: b.id,
          billNumber: b.bill_number,
          roomId: b.room_id,
          frequency: b.frequency,
          periodStart: b.period_start,
          periodEnd: b.period_end,
          consumptionAmount: Number(b.consumption_amount),
          subscriptionAmount: Number(b.subscription_amount),
          previousOutstanding: Number(b.previous_outstanding),
          discountOrAdjustment: Number(b.discount_or_adjustment),
          totalPayable: Number(b.total_payable),
          paidAmount: Number(b.paid_amount),
          remainingBalance: Number(b.remaining_balance),
          status: b.status,
          lineItems: b.line_items,
          adjustmentNotes: b.adjustment_notes,
          finalizedAt: optIso(b.finalized_at),
          finalizedByUserId: b.finalized_by_user_id ?? undefined,
          createdAt: iso(b.created_at),
          updatedAt: iso(b.updated_at),
          deletedAt: optIso(b.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        payments: payRows.map((p) => ({
          id: p.id,
          roomId: p.room_id,
          billId: p.bill_id ?? undefined,
          amount: Number(p.amount),
          method: p.method,
          paymentDate: p.payment_date,
          transactionRef: p.transaction_ref ?? undefined,
          proofNote: p.proof_note ?? undefined,
          notes: p.notes,
          status: p.status,
          submittedByRole: p.submitted_by_role,
          submittedByUserId: p.submitted_by_user_id,
          submittedByName: p.submitted_by_name,
          verifiedByUserId: p.verified_by_user_id ?? undefined,
          verifiedAt: optIso(p.verified_at),
          createdAt: iso(p.created_at),
          updatedAt: iso(p.updated_at),
          deletedAt: optIso(p.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        balanceAdjustments: adjRows.map((a) => ({
          id: a.id,
          roomId: a.room_id,
          billId: a.bill_id ?? undefined,
          action: a.action,
          amount: Number(a.amount),
          reason: a.reason,
          date: a.date,
          adminUserId: a.admin_user_id,
          adminName: a.admin_name,
          createdAt: iso(a.created_at),
          updatedAt: iso(a.updated_at),
          deletedAt: optIso(a.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
        notifications: notifRows.map((n) => ({
          id: n.id,
          recipientRole: n.recipient_role,
          recipientRoomId: n.recipient_room_id ?? undefined,
          eventType: n.event_type,
          title: n.title,
          message: n.message,
          relatedId: n.related_id ?? undefined,
          isRead: Boolean(n.is_read),
          createdAt: iso(n.created_at),
          updatedAt: iso(n.updated_at),
          deletedAt: optIso(n.deleted_at) ?? null,
          syncStatus: 'synced',
        })),
      },
    });
  } catch (error) {
    return jsonResponse(500, {
      error: error instanceof Error ? error.message : 'Sync failed',
    });
  }
};

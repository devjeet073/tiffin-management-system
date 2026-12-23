import type { Handler } from '@netlify/functions';
import {
  ensureSchema,
  getSql,
  hasDatabaseUrl,
  hashPin,
  jsonResponse,
  signSessionToken,
  verifyPin,
  verifySessionToken,
} from './_db';

interface AuthBody {
  action: 'login' | 'set_pin' | 'me';
  identifier?: string;
  pin?: string;
  targetUserId?: string;
  newPin?: string;
}

export const handler: Handler = async (event) => {
  if (!hasDatabaseUrl()) {
    return jsonResponse(503, { error: 'Neon DATABASE_URL is not configured.' });
  }

  try {
    await ensureSchema();
    const sql = getSql();

    if (event.httpMethod === 'GET') {
      const claims = verifySessionToken(event.headers.authorization || event.headers.Authorization);
      if (!claims) return jsonResponse(401, { error: 'Unauthorized' });
      return jsonResponse(200, { user: claims });
    }

    if (event.httpMethod !== 'POST') {
      return jsonResponse(405, { error: 'Method not allowed' });
    }

    const body = JSON.parse(event.body || '{}') as AuthBody;

    if (body.action === 'login') {
      const identifier = (body.identifier || '').trim().toLowerCase();
      const pin = (body.pin || '').trim();
      if (!identifier || !pin) {
        return jsonResponse(400, { error: 'Name or phone and PIN are required.' });
      }

      const digits = identifier.replace(/[^0-9]/g, '');
      const last10 = digits.length >= 10 ? digits.slice(-10) : '';

      const users = await sql`
        SELECT id, name, phone, role, room_id, member_id, pin_hash, is_active
        FROM users
        WHERE is_active = TRUE
          AND (
            LOWER(name) = ${identifier}
            OR (${digits} <> '' AND REGEXP_REPLACE(phone, '[^0-9]', '', 'g') = ${digits})
            OR (${last10} <> '' AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = ${last10})
            OR (${identifier} = 'admin' AND role = 'admin')
          )
        LIMIT 1
      `;

      if (users.length === 0) {
        return jsonResponse(401, { error: 'Account not found.' });
      }

      const user = users[0];
      // Customers created locally before PIN was assigned can use default PIN '1234' once, then change it
      const effectiveHash = (user.pin_hash as string | null) || hashPin('1234');
      if (!verifyPin(pin, effectiveHash)) {
        return jsonResponse(401, { error: 'Invalid PIN.' });
      }

      if (!user.pin_hash) {
        await sql`UPDATE users SET pin_hash = ${effectiveHash}, updated_at = NOW() WHERE id = ${user.id}`;
      }

      const token = signSessionToken({
        userId: String(user.id),
        role: user.role as 'admin' | 'customer' | 'member',
        roomId: user.room_id ? String(user.room_id) : null,
        memberId: user.member_id ? String(user.member_id) : null,
        name: String(user.name),
      });

      return jsonResponse(200, {
        token,
        user: {
          id: user.id,
          name: user.name,
          phone: user.phone,
          role: user.role,
          roomId: user.room_id,
          memberId: user.member_id,
        },
      });
    }

    if (body.action === 'set_pin') {
      const claims = verifySessionToken(event.headers.authorization || event.headers.Authorization);
      if (!claims) return jsonResponse(401, { error: 'Unauthorized' });

      const newPin = (body.newPin || '').trim();
      if (newPin.length < 4) {
        return jsonResponse(400, { error: 'PIN must be at least 4 characters.' });
      }

      const targetId = body.targetUserId || claims.userId;
      if (targetId !== claims.userId && claims.role !== 'admin') {
        return jsonResponse(403, { error: 'Only Admin can change another user PIN.' });
      }

      await sql`
        UPDATE users
        SET pin_hash = ${hashPin(newPin)}, updated_at = NOW()
        WHERE id = ${targetId}
      `;
      return jsonResponse(200, { ok: true });
    }

    return jsonResponse(400, { error: 'Unsupported auth action.' });
  } catch (error) {
    return jsonResponse(500, {
      error: error instanceof Error ? error.message : 'Auth request failed',
    });
  }
};

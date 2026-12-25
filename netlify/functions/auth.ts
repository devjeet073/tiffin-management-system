import type { Handler } from '@netlify/functions';
import { minPinLength, pinProblem } from '../../src/utils/pinRules';
import {
  DEFAULT_PIN,
  authenticate,
  ensureSchema,
  errorResponse,
  getSql,
  hasDatabaseUrl,
  hashPin,
  jsonResponse,
  pinVersion,
  signSessionToken,
  verifyPin,
} from './_db';

interface AuthBody {
  action: 'login' | 'set_pin' | 'me';
  identifier?: string;
  pin?: string;
  targetUserId?: string;
  newPin?: string;
}

const ATTEMPT_WINDOW_MINUTES = 15;
const MAX_ATTEMPTS_PER_DEVICE = 5;
const MAX_ATTEMPTS_PER_ACCOUNT = 50;
/** All accounts together. Generous, because mobile networks put many phones behind one address. */
const MAX_ATTEMPTS_PER_ADDRESS = 60;
/** Checked when there is no such account, so the answer takes equally long */
const UNKNOWN_ACCOUNT_HASH = hashPin('no such account');

/** Counts this attempt before the PIN is checked, so parallel guesses cannot slip through. */
async function countAttempt(key: string): Promise<number> {
  const sql = getSql();
  const rows = await sql`
    INSERT INTO login_attempts (key, attempts, window_ends_at)
    VALUES (${key}, 1, NOW() + ${ATTEMPT_WINDOW_MINUTES}::int * INTERVAL '1 minute')
    ON CONFLICT (key) DO UPDATE SET
      attempts = CASE WHEN login_attempts.window_ends_at < NOW() THEN 1 ELSE login_attempts.attempts + 1 END,
      window_ends_at = CASE
        WHEN login_attempts.window_ends_at < NOW() THEN EXCLUDED.window_ends_at
        ELSE login_attempts.window_ends_at
      END
    RETURNING attempts
  `;
  return Number(rows[0].attempts);
}

export const handler: Handler = async (event) => {
  if (!hasDatabaseUrl()) {
    return jsonResponse(503, { error: 'Neon DATABASE_URL is not configured.' });
  }

  try {
    await ensureSchema();
    const sql = getSql();

    if (event.httpMethod === 'GET') {
      const claims = await authenticate(event.headers.authorization || event.headers.Authorization);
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
        ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'customer' THEN 1 ELSE 2 END, created_at
        LIMIT 5
      `;

      const invalid = { error: 'Name, phone or PIN is incorrect.' };
      const ip = event.headers['x-nf-client-connection-ip'] || 'unknown';
      // Unknown names are counted too, otherwise only real accounts would ever be locked
      const accountKey = users.length > 0 ? String(users[0].id) : `unknown:${pinVersion(identifier)}`;
      const deviceKey = `${accountKey}|${ip}`;
      const deviceAttempts = await countAttempt(deviceKey);
      // Attempts already blocked per device do not count towards the account-wide limit
      if (
        deviceAttempts > MAX_ATTEMPTS_PER_DEVICE ||
        (await countAttempt(accountKey)) > MAX_ATTEMPTS_PER_ACCOUNT ||
        (await countAttempt(`address:${ip}`)) > MAX_ATTEMPTS_PER_ADDRESS
      ) {
        return jsonResponse(429, {
          error: `Too many attempts. Try again in ${ATTEMPT_WINDOW_MINUTES} minutes.`,
        });
      }

      if (users.length === 0) {
        verifyPin(pin, UNKNOWN_ACCOUNT_HASH);
        return jsonResponse(401, invalid);
      }

      // Names and phones are not unique, so the PIN decides between accounts that share one.
      // Accounts without a PIN use the default one until first sign-in, except the admin.
      const user = users.find((u) => {
        if (u.pin_hash) return verifyPin(pin, String(u.pin_hash));
        const firstPin = u.role === 'admin' ? process.env.DEFAULT_ADMIN_PIN?.trim() : DEFAULT_PIN;
        return Boolean(firstPin) && pin === firstPin;
      });
      if (!user) {
        if (users[0].role === 'admin' && !users[0].pin_hash && !process.env.DEFAULT_ADMIN_PIN) {
          return jsonResponse(401, {
            error: 'Set DEFAULT_ADMIN_PIN in Netlify environment variables to sign in as admin.',
          });
        }
        return jsonResponse(401, invalid);
      }
      // Only the counted account may clear its count. Otherwise a customer who takes the admin's
      // name could keep resetting it with their own PIN and guess the admin PIN forever.
      if (user.id === users[0].id) {
        await sql`DELETE FROM login_attempts WHERE key IN (${deviceKey}, ${accountKey})`;
      }
      await sql`DELETE FROM login_attempts WHERE window_ends_at < NOW()`;

      const mustChangePin = pin === DEFAULT_PIN;
      const token = signSessionToken({
        userId: String(user.id),
        role: user.role as 'admin' | 'customer' | 'member',
        roomId: user.room_id ? String(user.room_id) : null,
        memberId: user.member_id ? String(user.member_id) : null,
        name: String(user.name),
        pinVersion: pinVersion(user.pin_hash),
        mustChangePin,
      });

      return jsonResponse(200, {
        token,
        mustChangePin,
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
      const claims = await authenticate(event.headers.authorization || event.headers.Authorization);
      if (!claims) return jsonResponse(401, { error: 'Unauthorized' });

      const targetId = body.targetUserId || claims.userId;
      if (targetId !== claims.userId && (claims.role !== 'admin' || claims.mustChangePin)) {
        return jsonResponse(403, { error: 'Only Admin can change another user PIN.' });
      }

      const targets = await sql`SELECT role FROM users WHERE id = ${targetId}`;
      if (targets.length === 0) return jsonResponse(404, { error: 'Account not found.' });

      const newPin = (body.newPin || '').trim();
      const isAdminPin = targets[0].role === 'admin';
      const problem = pinProblem(newPin, isAdminPin);
      if (problem === 'short') {
        return jsonResponse(400, {
          error: `PIN must be at least ${minPinLength(isAdminPin)} digits.`,
        });
      }
      if (problem === 'easy') {
        return jsonResponse(400, { error: 'Choose a PIN other than 1234, 0000 or similar.' });
      }

      const pinHash = hashPin(newPin);
      await sql`UPDATE users SET pin_hash = ${pinHash} WHERE id = ${targetId}`;
      if (targetId !== claims.userId) return jsonResponse(200, { ok: true });

      // Other sessions of this user stop working; this device continues with a new token
      const token = signSessionToken({
        userId: claims.userId,
        role: claims.role,
        roomId: claims.roomId,
        memberId: claims.memberId,
        name: claims.name,
        pinVersion: pinVersion(pinHash),
      });
      return jsonResponse(200, { ok: true, token });
    }

    return jsonResponse(400, { error: 'Unsupported auth action.' });
  } catch (error) {
    return errorResponse(error, 'Something went wrong. Please try again.');
  }
};

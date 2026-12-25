import { generateVAPIDKeys, sendNotification } from 'web-push';
import { type SessionClaims, getSql } from './_db';
import { InputError, type Row } from './_syncShared';

const SEND_TIMEOUT_MS = 5000;
/** How long the push service keeps trying a phone that is switched off */
const KEEP_SECONDS = 3 * 24 * 60 * 60;
const MAX_PHONES_PER_USER = 5;
/** One room has little to say at once, so more is a fault or an attack */
const MAX_FROM_ROOM_USER = 5;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The server posts to these addresses, so only the browsers' own push services are allowed */
const PUSH_HOSTS = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
];

type Lang = 'gu' | 'en';
type Texts = Record<Lang, { title: string; body: string }>;
export interface Message {
  to: 'admin' | 'room';
  roomId?: string;
  /** Page to open on tap */
  view: 'money' | 'today' | 'home';
  /** The meal to open on the Today page */
  meal?: { mealType: string; date: string };
  /** A newer message with the same tag replaces the older one on the phone */
  tag?: string;
  texts: Texts;
}

/** Made once and kept in the database, so there is nothing to set up in Netlify. */
async function getKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const sql = getSql();
  const read = () => sql`SELECT public_key, private_key FROM push_keys WHERE id = 'default'`;
  let rows = await read();
  if (rows.length === 0) {
    const fresh = generateVAPIDKeys();
    await sql`
      INSERT INTO push_keys (id, public_key, private_key)
      VALUES ('default', ${fresh.publicKey}, ${fresh.privateKey})
      ON CONFLICT (id) DO NOTHING
    `;
    rows = await read();
  }
  return { publicKey: String(rows[0].public_key), privateKey: String(rows[0].private_key) };
}

export async function getPublicKey(): Promise<string> {
  return (await getKeys()).publicKey;
}

function isPushAddress(endpoint: string): boolean {
  try {
    const { protocol, hostname, port, username } = new URL(endpoint);
    return (
      protocol === 'https:' &&
      port === '' &&
      username === '' &&
      PUSH_HOSTS.some((h) => (h.startsWith('.') ? hostname.endsWith(h) : hostname === h))
    );
  } catch {
    return false;
  }
}

export async function savePhone(input: Row, claims: SessionClaims): Promise<void> {
  const endpoint = String(input.subscription?.endpoint ?? '');
  const p256dh = String(input.subscription?.keys?.p256dh ?? '');
  const auth = String(input.subscription?.keys?.auth ?? '');
  const isKey = (text: string, bytes: number) =>
    /^[\w-]+=*$/.test(text) && Buffer.from(text, 'base64url').length === bytes;
  if (endpoint.length > 1000 || !isPushAddress(endpoint) || !isKey(p256dh, 65) || !isKey(auth, 16)) {
    throw new InputError('This browser cannot receive notifications.');
  }
  const sql = getSql();
  // A phone belongs to whoever signed in on it last
  await sql`
    INSERT INTO push_phones (endpoint, user_id, p256dh, auth, lang)
    VALUES (${endpoint}, ${claims.userId}, ${p256dh}, ${auth}, ${input.lang === 'en' ? 'en' : 'gu'})
    ON CONFLICT (endpoint) DO UPDATE SET
      user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
      lang = EXCLUDED.lang, updated_at = NOW()
  `;
  await sql`
    DELETE FROM push_phones WHERE user_id = ${claims.userId} AND endpoint NOT IN (
      SELECT endpoint FROM push_phones WHERE user_id = ${claims.userId}
      ORDER BY updated_at DESC LIMIT ${MAX_PHONES_PER_USER}
    )
  `;
}

export async function removePhone(endpoint: unknown, claims: SessionClaims): Promise<void> {
  const sql = getSql();
  await sql`DELETE FROM push_phones WHERE endpoint = ${String(endpoint)} AND user_id = ${claims.userId}`;
}

/**
 * Sends a push for the important messages in a sync, each at most once. Never throws: the data is
 * already saved, and the message can still be read in the app.
 */
export async function pushNewMessages(
  notifications: Row[] | undefined,
  claims: SessionClaims
): Promise<void> {
  try {
    const ids = (notifications ?? []).map((n) => String(n?.id)).filter((id) => UUID.test(id));
    if (ids.length === 0) return;
    const sql = getSql();
    // Marked before sending, so two syncs at the same time cannot send it twice. Older messages
    // are skipped: they come from a restored backup.
    const claimed = await sql`
      UPDATE notifications SET pushed_at = NOW()
      WHERE id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)
        AND pushed_at IS NULL AND created_at > NOW() - INTERVAL '2 days'
      RETURNING id, event_type, recipient_role, recipient_room_id, related_id
    `;
    const rows = claims.role === 'admin' ? claimed : claimed.slice(0, MAX_FROM_ROOM_USER);
    await Promise.all(
      rows.map(async (row) => {
        if (!row.related_id || (await wasSent(row))) return;
        const message = await buildMessage(row, claims);
        if (message) await sendToPhones(message, claims.userId);
      })
    );
  } catch (error) {
    console.error('Could not send push notifications', error);
  }
}

/**
 * Tells a room that Masi wrote, changed or removed a meal. The meal itself is on the customer's
 * page, so it needs no message in the app. Never throws, like pushNewMessages.
 */
export async function pushMealChanges(
  meals: Row[] | undefined,
  claims: SessionClaims
): Promise<void> {
  if (claims.role !== 'admin') return;
  try {
    const ids = (meals ?? []).map((m) => String(m?.id)).filter((id) => UUID.test(id));
    if (ids.length === 0) return;
    const sql = getSql();
    // Locked and marked before sending, so two syncs at the same time cannot send it twice
    const rows = await sql`
      UPDATE meal_entries e SET told_quantity = c.quantity
      FROM (
        SELECT id, told_quantity, CASE
          WHEN deleted_at IS NOT NULL OR status IN ('cancelled', 'rejected') THEN 0
          ELSE total_quantity END AS quantity
        FROM meal_entries
        WHERE id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)
          AND status NOT IN ('pending', 'draft')
        FOR UPDATE
      ) c
      WHERE e.id = c.id AND c.told_quantity IS DISTINCT FROM c.quantity
      RETURNING e.id, e.room_id, e.meal_type, e.billing_unit, c.quantity,
        c.told_quantity AS before, to_char(e.meal_date::date, 'DD/MM') AS day,
        -- Filling in an old week, or restoring a backup, should not ring for every meal
        e.created_by_role = 'admin' AND e.created_at > NOW() - INTERVAL '2 days'
          AND e.meal_date::date >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - 1 AS is_new
    `;
    await Promise.all(
      rows.map((m) => {
        const isToldBefore = Number(m.before) > 0;
        if (!isToldBefore && (!m.is_new || Number(m.quantity) === 0)) return;
        return sendToPhones(
          {
            to: 'room',
            roomId: String(m.room_id),
            view: 'home',
            tag: `meal-${m.id}`,
            texts: mealTexts(m, isToldBefore),
          },
          claims.userId
        );
      })
    );
  } catch (error) {
    console.error('Could not send meal notifications', error);
  }
}

function mealTexts(m: Row, isToldBefore: boolean): Texts {
  const meal = MEALS[m.meal_type] ?? { gu: '', en: '' };
  const isTiffin = m.billing_unit === 'tiffin';
  const count = (quantity: unknown) => ({
    gu: `${quantity} ${isTiffin ? 'ટિફિન' : 'ભાખરી'}`,
    en: `${quantity} ${isTiffin ? 'tiffin' : 'bhakri'}`,
  });
  const now = count(m.quantity);
  const before = count(m.before);
  if (!isToldBefore) {
    return {
      gu: { title: `${meal.gu}: ${now.gu}`, body: `માસીએ ${m.day} માટે લખ્યું. ભૂલ હોય તો જણાવો.` },
      en: { title: `${meal.en}: ${now.en}`, body: `Masi wrote this for ${m.day}. Tap if it is wrong.` },
    };
  }
  if (Number(m.quantity) === 0) {
    return {
      gu: { title: `${meal.gu}: કાઢી નાખ્યું`, body: `માસીએ ${m.day} માટે કાઢી નાખ્યું. પહેલાં: ${before.gu}.` },
      en: { title: `${meal.en} removed`, body: `Masi removed this for ${m.day}. Before: ${before.en}.` },
    };
  }
  return {
    gu: { title: `${meal.gu}: હવે ${now.gu}`, body: `માસીએ ${m.day} માટે બદલ્યું. પહેલાં: ${before.gu}.` },
    en: { title: `${meal.en} changed: ${now.en}`, body: `Masi changed this for ${m.day}. Before: ${before.en}.` },
  };
}

/** The same news under a new id. Reminders may be repeated, but not by a double tap. */
async function wasSent(row: Row): Promise<boolean> {
  const sql = getSql();
  const isReminder = row.event_type === 'balance_reminder';
  const earlier = await sql`
    SELECT 1 FROM notifications
    WHERE event_type = ${row.event_type} AND related_id = ${row.related_id} AND id <> ${row.id}
      AND (NOT ${isReminder}::boolean OR pushed_at > NOW() - INTERVAL '1 hour')
      AND (pushed_at, id) < (SELECT pushed_at, id FROM notifications WHERE id = ${row.id})
      AND created_at > NOW() - INTERVAL '30 days'
    LIMIT 1
  `;
  return earlier.length > 0;
}

const rupees = (amount: unknown) => `₹${Number(amount).toLocaleString('en-IN')}`;
export const MEALS: Record<string, Record<Lang, string>> = {
  breakfast: { gu: 'નાસ્તો', en: 'Breakfast' },
  lunch: { gu: 'બપોરનું ભોજન', en: 'Lunch' },
  dinner: { gu: 'રાત્રિભોજન', en: 'Dinner' },
};

/**
 * Writes the text from the stored records, not from the text that was sent along: otherwise a
 * customer could make Masi's phone show anything.
 */
async function buildMessage(row: Row, claims: SessionClaims): Promise<Message | null> {
  const sql = getSql();
  const id = String(row.related_id);
  const isFromAdmin = claims.role === 'admin';

  if (row.recipient_role === 'admin') {
    if (row.event_type === 'payment_submitted') {
      const [p] = await sql`
        SELECT p.amount, p.method, r.room_number, r.primary_customer_name AS person
        FROM payments p JOIN rooms r ON r.id = p.room_id
        WHERE p.id = ${id} AND p.status = 'pending'
          AND (${isFromAdmin}::boolean OR p.room_id = ${claims.roomId}::uuid)
      `;
      if (!p) return null;
      const who = `${p.room_number} · ${p.person}`;
      const how = { gu: p.method === 'cash' ? 'રોકડા' : 'UPI', en: p.method === 'cash' ? 'cash' : 'UPI' };
      return {
        to: 'admin',
        view: 'money',
        texts: {
          gu: { title: `${who}: ${rupees(p.amount)} ચૂકવ્યા`, body: `${how.gu}. મળ્યા હોય તો "હા" દબાવો.` },
          en: { title: `${who} says they paid ${rupees(p.amount)}`, body: `By ${how.en}. Did you get it?` },
        },
      };
    }
    if (['cancellation_requested', 'correction_requested'].includes(row.event_type)) {
      const [m] = await sql`
        SELECT e.meal_type, to_char(e.meal_date::date, 'DD/MM') AS day, r.room_number,
          r.primary_customer_name AS person
        FROM meal_requests q
        JOIN meal_entries e ON e.id = q.meal_entry_id
        JOIN rooms r ON r.id = q.room_id
        WHERE q.id = ${id} AND q.status = 'pending'
          AND (${isFromAdmin}::boolean OR q.room_id = ${claims.roomId}::uuid)
      `;
      if (!m) return null;
      const who = `${m.room_number} · ${m.person}`;
      const meal = MEALS[m.meal_type];
      return {
        to: 'admin',
        view: 'today',
        texts: {
          gu: { title: `${who}: ભૂલ જણાવી છે`, body: `${meal?.gu ?? ''} ${m.day}` },
          en: { title: `${who} reported a mistake`, body: `${meal?.en ?? ''} ${m.day}` },
        },
      };
    }
    return null;
  }

  if (!isFromAdmin || !row.recipient_room_id) return null;
  const toRoom = (texts: Texts): Message => ({
    to: 'room',
    roomId: String(row.recipient_room_id),
    view: 'home',
    texts,
  });
  if (row.event_type === 'bill_generated') {
    const [b] = await sql`
      SELECT total_payable FROM bills
      WHERE id = ${id} AND room_id = ${row.recipient_room_id} AND status NOT IN ('draft', 'cancelled')
    `;
    if (!b) return null;
    return toRoom({
      gu: { title: `નવું બિલ: ${rupees(b.total_payable)}`, body: 'જોવા માટે દબાવો.' },
      en: { title: `New bill: ${rupees(b.total_payable)}`, body: 'Tap to see it.' },
    });
  }
  if (row.event_type === 'payment_verified') {
    const [p] = await sql`
      SELECT amount, status FROM payments
      WHERE id = ${id} AND room_id = ${row.recipient_room_id} AND status IN ('verified', 'rejected')
    `;
    if (!p) return null;
    return p.status === 'verified'
      ? toRoom({
          gu: { title: `માસીને ${rupees(p.amount)} મળ્યા`, body: 'આભાર!' },
          en: { title: `Masi got your ${rupees(p.amount)}`, body: 'Thank you!' },
        })
      : toRoom({
          gu: { title: `માસીને ${rupees(p.amount)} મળ્યા નથી`, body: 'માસી સાથે વાત કરો.' },
          en: { title: `Masi did not get ${rupees(p.amount)}`, body: 'Please talk to Masi.' },
        });
  }
  if (row.event_type === 'balance_reminder') {
    return toRoom({
      gu: { title: 'માસીના પૈસા બાકી છે', body: 'કેટલા બાકી છે તે જોવા દબાવો.' },
      en: { title: 'Payment reminder from Masi', body: 'Tap to see how much is left.' },
    });
  }
  return null;
}

/** `exceptUserId` is the person who caused the news and knows it already */
export async function sendToPhones(message: Message, exceptUserId: string | null): Promise<void> {
  const sql = getSql();
  const phones = await sql`
    SELECT p.endpoint, p.p256dh, p.auth, p.lang
    FROM push_phones p JOIN users u ON u.id = p.user_id
    WHERE u.is_active AND u.deleted_at IS NULL AND u.id IS DISTINCT FROM ${exceptUserId}::uuid
      AND CASE WHEN ${message.to === 'admin'}::boolean THEN u.role = 'admin'
        ELSE u.role <> 'admin' AND u.room_id = ${message.roomId ?? null}::uuid END
  `;
  if (phones.length === 0) return;
  const keys = await getKeys();
  await Promise.all(
    phones.map(async (phone) => {
      const text = message.texts[phone.lang === 'en' ? 'en' : 'gu'];
      try {
        await sendNotification(
          { endpoint: phone.endpoint, keys: { p256dh: phone.p256dh, auth: phone.auth } },
          JSON.stringify({ ...text, view: message.view, tag: message.tag, ...message.meal }),
          {
            vapidDetails: { subject: process.env.URL || 'https://netlify.app', ...keys },
            TTL: KEEP_SECONDS,
            // Otherwise a sleeping Android phone may show it hours later
            urgency: 'high',
            timeout: SEND_TIMEOUT_MS,
          }
        );
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // The app was removed or notifications were switched off on that phone
          await sql`DELETE FROM push_phones WHERE endpoint = ${phone.endpoint}`;
        } else {
          console.error('Push service refused a notification', status ?? error);
        }
      }
    })
  );
}

// @vitest-environment node
import { randomBytes, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const pg = new PGlite();
const sql = async (strings: TemplateStringsArray, ...values: unknown[]) =>
  (await pg.query(strings.reduce((a, s, i) => a + (i ? `$${i}` : '') + s, ''), values))
    .rows as Record<string, any>[];
vi.mock('@neondatabase/serverless', () => ({ neon: () => sql }));

const sent: { endpoint: string; title: string; body: string; view: string }[] = [];
let answer: () => void = () => undefined;
// Only the sending is replaced, so a wrong import still fails here
vi.mock('web-push', async (original) => {
  const real = await original<typeof import('web-push')>();
  return {
    ...real,
    sendNotification: async (sub: any, payload: string, options: any) => {
      // The real library checks the keys and encrypts the text here
      real.generateRequestDetails(sub, payload, options);
      answer();
      sent.push({ endpoint: sub.endpoint, ...JSON.parse(payload) });
    },
  };
});

process.env.DATABASE_URL = 'postgres://test';
process.env.AUTH_SECRET = 'a-long-random-test-secret-0123456789';
const { ensureSchema, hashPin, pinVersion, signSessionToken } = await import('../netlify/functions/_db');
const { handler: push } = await import('../netlify/functions/push');
const { handler: sync } = await import('../netlify/functions/sync');
const { generateVAPIDKeys } = await import('web-push');

const room = randomUUID(), otherRoom = randomUUID();
const people: Record<string, { id: string; token: string }> = {};
const call = async (handler: unknown, who: string, body?: unknown) => {
  const res = await (handler as any)(
    {
      httpMethod: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${people[who]?.token}` },
      body: JSON.stringify(body),
    },
    {}
  );
  return { status: res.statusCode, body: JSON.parse(res.body) };
};
const phone = (name: string, host = 'fcm.googleapis.com') => ({
  endpoint: `https://${host}/${name}`,
  keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') },
});
const on = (who: string, name = who, lang = 'en') =>
  call(push, who, { action: 'on', subscription: phone(name), lang });
const note = (eventType: string, relatedId: string, extra = {}) => ({
  id: randomUUID(), eventType, relatedId, recipientRole: 'admin', title: 'FAKE', message: 'FAKE',
  isRead: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...extra,
});
const toRoom = { recipientRole: 'customer', recipientRoomId: room };
const payment = (extra = {}) => ({
  id: randomUUID(), roomId: room, amount: 450, method: 'upi', paymentDate: '2026-01-05', status: 'pending',
  notes: '', submittedByRole: 'customer', submittedByUserId: people.cust.id, submittedByName: 'x',
  createdAt: '2026-01-05T10:00:00Z', updatedAt: '2026-01-05T10:00:00Z', ...extra,
});
const got = () => sent.map((s) => `${s.endpoint.split('/').at(-1)}: ${s.title}`).sort();

beforeAll(async () => {
  await ensureSchema();
  for (const [id, number, person] of [[room, '101', 'Ramesh'], [otherRoom, '102', 'Priya']]) {
    await sql`INSERT INTO rooms (id, room_number, name, primary_customer_name) VALUES (${id}, ${number}, 'R', ${person})`;
  }
  const pinHash = hashPin('908172');
  for (const [name, role, roomId] of [
    ['masi', 'admin', null], ['cust', 'customer', room], ['kid', 'member', room], ['other', 'customer', otherRoom],
  ] as const) {
    const id = randomUUID();
    await sql`INSERT INTO users (id, name, role, room_id, pin_hash) VALUES (${id}, ${name}, ${role}, ${roomId}, ${pinHash})`;
    people[name] = { id, token: signSessionToken({ userId: id, role, name, pinVersion: pinVersion(pinHash) }) };
  }
});
beforeEach(async () => {
  await sql`DELETE FROM push_phones`;
  sent.length = 0;
  answer = () => undefined;
});

describe('switching on', () => {
  it('gives one public key, never the private one, and only to signed-in people', async () => {
    const [a, b] = await Promise.all([call(push, 'masi'), call(push, 'cust')]);
    expect(a.body).toEqual(b.body);
    expect(Object.keys(a.body)).toEqual(['publicKey']);
    expect((await call(push, 'nobody')).status).toBe(401);
  });

  it('refuses addresses that are not a push service', async () => {
    for (const host of ['evil.example', '127.0.0.1', 'fcm.googleapis.com.evil.example', 'fcm.googleapis.com:8080', 'a@localhost']) {
      const res = await call(push, 'cust', { action: 'on', subscription: phone('x', host) });
      expect(res.status).toBe(400);
    }
    const plain = { ...phone('x'), endpoint: 'http://fcm.googleapis.com/x' };
    expect((await call(push, 'cust', { action: 'on', subscription: plain })).status).toBe(400);
    expect((await call(push, 'cust', { action: 'on', subscription: phone('x', 'web.push.apple.com') })).status).toBe(200);
  });

  it('gives a shared phone to the last person, and lets only the owner switch it off', async () => {
    await on('masi', 'shared');
    await on('cust', 'shared');
    const owner = async () => (await sql`SELECT user_id FROM push_phones`).map((r) => r.user_id);
    expect(await owner()).toEqual([people.cust.id]);
    const off = { action: 'off', endpoint: 'https://fcm.googleapis.com/shared' };
    await call(push, 'masi', off);
    expect(await owner()).toHaveLength(1);
    await call(push, 'cust', off);
    expect(await owner()).toHaveLength(0);
  });
});

describe('what is sent', () => {
  beforeEach(async () => {
    for (const who of ['masi', 'cust', 'kid', 'other']) await on(who);
  });

  it('tells only Masi about a reported payment, once, in our own words', async () => {
    const p = payment();
    const n = note('payment_submitted', p.id);
    await call(sync, 'cust', { payments: [p], notifications: [n] });
    await call(sync, 'cust', { notifications: [n] });
    await call(sync, 'cust', { notifications: [note('payment_submitted', p.id)] });
    expect(got()).toEqual(['masi: 101 · Ramesh says they paid ₹450']);
    expect(sent[0].view).toBe('money');
    expect(JSON.stringify(sent)).not.toContain('FAKE');
  });

  it('sends nothing for made-up news', async () => {
    const p = payment({ roomId: otherRoom });
    await call(sync, 'other', { payments: [{ ...p }] });
    await call(sync, 'cust', {
      notifications: [
        note('payment_submitted', p.id), note('payment_submitted', randomUUID()),
        note('balance_reminder', room, toRoom), note('meal_submitted', p.id),
      ],
    });
    expect(sent).toEqual([]);
  });

  it('tells Masi about a reported mistake', async () => {
    const meal = randomUUID(), req = randomUUID();
    await sql`INSERT INTO meal_entries (id, room_id, meal_type, meal_date, entry_mode, total_quantity, billing_unit, status, price_snapshot, total_amount, created_by_user_id, created_by_role)
      VALUES (${meal}, ${room}, 'lunch', '2026-01-05', 'quick', 4, 'bhakri', 'approved', 25, 100, ${people.masi.id}, 'admin')`;
    await call(sync, 'cust', {
      mealEntries: [{ id: meal, roomId: room, status: 'correction_requested' }],
      mealRequests: [{ id: req, type: 'correction', mealEntryId: meal, requestedTotalQuantity: 3, reason: 'x' }],
      notifications: [note('correction_requested', req)],
    });
    expect(got()).toEqual(['masi: 101 · Ramesh reported a mistake']);
    expect(sent[0]).toMatchObject({ body: 'Lunch 05/01', view: 'today' });
  });

  describe('meals', () => {
    const day = (back: number) =>
      new Date(Date.now() - back * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
    let clock = Date.now();
    const meal = (extra = {}) => ({
      id: randomUUID(), roomId: room, mealType: 'lunch', mealDate: day(0), entryMode: 'quick', totalQuantity: 2,
      memberAllocations: [], billingUnit: 'bhakri', notes: '', status: 'approved', priceSnapshot: 25, totalAmount: 50,
      createdByUserId: people.masi.id, createdByRole: 'admin', auditTrail: [],
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...extra,
    });
    /** What the customer's phone gets when Masi saves these */
    const save = async (...meals: object[]) => {
      sent.length = 0;
      const updatedAt = new Date((clock += 10)).toISOString();
      await call(sync, 'masi', { mealEntries: meals.map((m) => ({ ...m, updatedAt })) });
      return sent.filter((s) => s.endpoint.endsWith('/cust'));
    };

    it('tells only that room, once, about a new, changed and removed meal', async () => {
      const m = meal();
      const [first] = await save(m);
      expect(got()).toEqual(['cust: Lunch: 2 bhakri', 'kid: Lunch: 2 bhakri']);
      expect(first).toMatchObject({ view: 'home', tag: `meal-${m.id}` });
      expect(await save({ ...m, notes: 'x' })).toEqual([]);
      expect(await save({ ...m, status: 'correction_requested' })).toEqual([]);

      const changed = await save({ ...m, totalQuantity: 3 });
      expect(changed).toMatchObject([{ title: 'Lunch changed: 3 bhakri', tag: first.tag }]);
      expect(changed[0].body).toMatch(/Before: 2 bhakri\.$/);
      expect(await save({ ...m, totalQuantity: 3 })).toEqual([]);

      const removed = await save({ ...m, totalQuantity: 3, status: 'cancelled' });
      expect(removed).toMatchObject([{ title: 'Lunch removed' }]);
      expect(removed[0].body).toMatch(/Before: 3 bhakri\.$/);
      expect(await save({ ...m, totalQuantity: 3, status: 'cancelled' })).toEqual([]);
    });

    it('stays quiet about old days filled in, but not when one is changed later', async () => {
      const old = meal({ mealDate: day(5) });
      expect(await save(old, meal({ status: 'cancelled' }))).toEqual([]);
      expect(await save({ ...old, totalQuantity: 1 })).toMatchObject([{ title: 'Lunch changed: 1 bhakri' }]);
    });

    it('sends it once when two syncs arrive together', async () => {
      const m = meal();
      sent.length = 0;
      await Promise.all([1, 2].map(() => call(sync, 'masi', { mealEntries: [m] })));
      expect(got()).toHaveLength(2);
    });

    it("does not announce a customer's own entry as Masi's", async () => {
      const m = meal({ mealType: 'dinner' });
      await call(sync, 'cust', { mealEntries: [m] });
      expect(sent).toEqual([]);
      expect(await save({ ...m, createdByRole: 'customer' })).toEqual([]);
    });

    it('counts meals from before this version as told', async () => {
      const m = meal();
      await save(m);
      await sql`ALTER TABLE meal_entries DROP COLUMN told_quantity`;
      vi.resetModules();
      await (await import('../netlify/functions/_db')).ensureSchema();
      expect(await save(m)).toEqual([]);
      expect(await save({ ...m, totalQuantity: 4 })).toMatchObject([{ title: 'Lunch changed: 4 bhakri' }]);
    });
  });

  it('tells the room about bills, payments and reminders, but not about unfinished bills', async () => {
    const p = payment({ status: 'verified' });
    const bill = (status: string) => ({
      id: randomUUID(), billNumber: status, roomId: room, frequency: 'monthly', periodStart: '2026-01-01',
      periodEnd: '2026-01-05', consumptionAmount: 1320, subscriptionAmount: 0, previousOutstanding: 0,
      discountOrAdjustment: 0, totalPayable: 1320, paidAmount: 0, remainingBalance: 1320, status,
      createdAt: '2026-01-05T10:00:00Z', updatedAt: '2026-01-05T10:00:00Z',
    });
    const [draft, final] = [bill('draft'), bill('finalized')];
    await call(sync, 'masi', {
      bills: [draft, final], payments: [p],
      notifications: [
        note('bill_generated', draft.id, toRoom), note('bill_generated', final.id, toRoom),
        note('payment_verified', p.id, toRoom), note('balance_reminder', room, toRoom),
      ],
    });
    await call(sync, 'masi', { notifications: [note('balance_reminder', room, toRoom)] });
    const texts = ['Masi got your ₹450', 'New bill: ₹1,320', 'Payment reminder from Masi'];
    expect(got()).toEqual(['cust', 'kid'].flatMap((who) => texts.map((t) => `${who}: ${t}`)).sort());
  });

  it("uses each phone's language, skips switched-off accounts and old messages", async () => {
    await on('cust', 'cust', 'gu');
    await sql`UPDATE users SET is_active = FALSE WHERE id = ${people.kid.id}`;
    await sql`UPDATE notifications SET pushed_at = NOW() - INTERVAL '2 hours'`;
    const old = new Date(Date.now() - 5 * 864e5).toISOString();
    await call(sync, 'masi', {
      notifications: [note('balance_reminder', room, { ...toRoom, createdAt: old })],
    });
    expect(sent).toEqual([]);
    await call(sync, 'masi', { notifications: [note('balance_reminder', room, toRoom)] });
    expect(got()).toEqual(['cust: માસીના પૈસા બાકી છે']);
  });

  it('forgets phones that are gone, and never fails the sync', async () => {
    const phones = async () => (await sql`SELECT 1 FROM push_phones WHERE user_id = ${people.masi.id}`).length;
    const report = async () => {
      const p = payment();
      return call(sync, 'cust', { payments: [p], notifications: [note('payment_submitted', p.id)] });
    };
    answer = () => { throw Object.assign(new Error('busy'), { statusCode: 500 }); };
    expect((await report()).status).toBe(200);
    expect(await phones()).toBe(1);
    answer = () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); };
    expect((await report()).body.rejected).toEqual([]);
    expect(await phones()).toBe(0);
  });
});

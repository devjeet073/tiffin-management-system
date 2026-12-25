// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const pg = new PGlite();
const sql = async (strings: TemplateStringsArray, ...values: unknown[]) =>
  (await pg.query(strings.reduce((a, s, i) => a + (i ? `$${i}` : '') + s, ''), values))
    .rows as Record<string, any>[];
vi.mock('@neondatabase/serverless', () => ({ neon: () => sql }));

process.env.DATABASE_URL = 'postgres://test';
process.env.AUTH_SECRET = 'a-long-random-test-secret-0123456789';
process.env.DEFAULT_ADMIN_PIN = '908172';

const { handler: auth } = await import('../netlify/functions/auth');
const { handler: sync } = await import('../netlify/functions/sync');
const { handler: health } = await import('../netlify/functions/health');

type Result = { status: number; body: any; headers: Record<string, string> };
const call = async (
  handler: unknown,
  body?: unknown,
  { token, ip = '1.1.1.1' }: { token?: string; ip?: string } = {}
): Promise<Result> => {
  const res = await (handler as any)(
    {
      httpMethod: body === undefined ? 'GET' : 'POST',
      headers: {
        'x-nf-client-connection-ip': ip,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    },
    {}
  );
  return { status: res.statusCode, body: JSON.parse(res.body), headers: res.headers };
};
const login = (identifier: string, pin: string, ip?: string) =>
  call(auth, { action: 'login', identifier, pin }, { ip });

const roomId = randomUUID();
const otherRoomId = randomUUID();
const customerId = randomUUID();
const PHONE = '9999999999';
let customerToken = '';

beforeAll(async () => {
  await call(health);
  for (const id of [roomId, otherRoomId]) {
    await sql`INSERT INTO rooms (id, room_number, name, primary_customer_name) VALUES (${id}, '1', 'R', 'C')`;
  }
  await sql`INSERT INTO users (id, name, phone, role, room_id) VALUES (${customerId}, 'Cust', ${PHONE}, 'customer', ${roomId})`;
  const first = await login(PHONE, '1234');
  expect(first.body.mustChangePin).toBe(true);
  const changed = await call(auth, { action: 'set_pin', newPin: '7531' }, { token: first.body.token });
  customerToken = changed.body.token;
});
beforeEach(async () => {
  await sql`DELETE FROM login_attempts`;
});

describe('guessing PINs', () => {
  it('stops after 5 wrong tries, even with the right PIN next', async () => {
    for (let i = 0; i < 5; i++) expect((await login('admin', `11${i}`)).status).toBe(401);
    expect((await login('admin', '908172')).status).toBe(429);
  });

  it("cannot be reset by signing in to one's own account under the admin's name", async () => {
    const [admin] = await sql`SELECT name FROM users WHERE role = 'admin'`;
    await sql`UPDATE users SET name = ${admin.name} WHERE id = ${customerId}`;
    const results: number[] = [];
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 4; i++) results.push((await login(admin.name, `55${round}${i}`)).status);
      await login(admin.name, '7531');
    }
    await sql`UPDATE users SET name = 'Cust' WHERE id = ${customerId}`;
    expect(results).toContain(429);
  });

  it('limits unknown names the same way, so accounts cannot be discovered', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await login('nobody', '4444')).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('limits one device trying many accounts', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 70; i++) statuses.push((await login(`name ${i}`, '1234')).status);
    expect(statuses.at(-1)).toBe(429);
  });

  it('refuses easy PINs, and short ones for the admin', async () => {
    for (const newPin of ['1234', '0000', '4321', '123']) {
      expect((await call(auth, { action: 'set_pin', newPin }, { token: customerToken })).status).toBe(400);
    }
    const admin = await login('admin', '908172');
    const set = (newPin: string) => call(auth, { action: 'set_pin', newPin }, { token: admin.body.token });
    expect((await set('8642')).status).toBe(400);
    expect((await set('864209')).status).toBe(200);
    await sql`UPDATE users SET pin_hash = NULL WHERE role = 'admin'`;
  });
});

describe('what the server gives away', () => {
  it('hides internal errors', async () => {
    const broken = await call(auth, '{not json');
    expect(broken.body.error).not.toMatch(/JSON|token|position/i);
    const bad = await call(
      sync,
      { payments: [{ id: 'not-a-uuid', roomId, amount: 5, method: 'upi', paymentDate: '2026-01-01' }] },
      { token: customerToken }
    );
    expect(bad.body.rejected).toHaveLength(1);
    expect(JSON.stringify(bad.body.rejected)).not.toMatch(/uuid"?:|syntax|column|relation/i);
  });

  it('marks API answers as private and not to be sniffed', async () => {
    const res = await call(health);
    expect(res.headers).toMatchObject({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  });

  it('does not accept the example AUTH_SECRET as the signing key', async () => {
    const { createHmac } = await import('node:crypto');
    const { verifySessionToken } = await import('../netlify/functions/_db');
    const saved = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = 'change-this-to-a-long-random-secret';
    const claims = Buffer.from(JSON.stringify({ userId: 'x', exp: Date.now() + 1e6 })).toString('base64url');
    const forged = `${claims}.${createHmac('sha256', process.env.AUTH_SECRET).update(claims).digest('base64url')}`;
    expect(verifySessionToken(`Bearer ${forged}`)).toBeNull();
    process.env.AUTH_SECRET = saved;
  });
});

describe('what a customer can send', () => {
  const meal = (extra = {}) => ({
    id: randomUUID(), roomId, mealType: 'lunch', mealDate: '2026-01-05', entryMode: 'quick',
    totalQuantity: 2, memberAllocations: [], billingUnit: 'bhakri', notes: '', status: 'pending', ...extra,
  });
  const push = (payload: unknown) => call(sync, payload, { token: customerToken });

  it('accepts a normal meal but not made-up meal types or dates', async () => {
    const good = meal();
    expect((await push({ mealEntries: [good] })).body.rejected).toEqual([]);
    const res = await push({ mealEntries: [meal({ mealType: 'party' }), meal({ mealDate: 'soon' }), meal({ mealDate: '2099-01-01' })] });
    expect(res.body.rejected).toHaveLength(3);
    expect(await sql`SELECT id FROM meal_entries`).toHaveLength(1);
  });

  it('cannot write to another room', async () => {
    await push({ mealEntries: [meal({ roomId: otherRoomId })], rooms: [{ id: otherRoomId, primaryCustomerName: 'X', updatedAt: '2099-01-01' }] });
    expect(await sql`SELECT id FROM meal_entries WHERE room_id = ${otherRoomId}`).toHaveLength(0);
    expect((await sql`SELECT primary_customer_name n FROM rooms WHERE id = ${otherRoomId}`)[0].n).toBe('C');
  });

  it('is cut short when texts are huge, and refused when there is far too much', async () => {
    const long = meal({ notes: 'x'.repeat(50_000) });
    await push({ mealEntries: [long] });
    expect((await sql`SELECT LENGTH(notes) n FROM meal_entries WHERE id = ${long.id}`)[0].n).toBeLessThanOrEqual(500);
    expect((await push({ mealEntries: Array.from({ length: 2000 }, () => meal()) })).status).toBe(413);
  });
});

describe('room photos', () => {
  const PHOTO = 'data:image/jpeg;base64,AAAA';
  const NEWER = 'data:image/jpeg;base64,BBBB';
  const room = (extra: object) => ({
    id: roomId, roomNumber: '1', name: 'R', primaryCustomerName: 'C', isActive: true,
    updatedAt: new Date().toISOString(), ...extra,
  });
  const pull = async (token: string, known = '') => {
    const res = await (sync as any)(
      { httpMethod: 'GET', headers: { authorization: `Bearer ${token}`, 'x-known-photos': known } }, {}
    );
    return JSON.parse(res.body).data.rooms.find((r: { id: string }) => r.id === roomId);
  };
  const stored = async () => (await sql`SELECT photo FROM rooms WHERE id = ${roomId}`)[0].photo;

  it('are saved by the admin only, and stay when an older app sends the room', async () => {
    const { token } = (await login('admin', '908172')).body;
    const save = (extra: object) => call(sync, { rooms: [room(extra)] }, { token });
    await save({ photo: PHOTO });
    expect(await stored()).toBe(PHOTO);
    await save({});
    await save({ photo: 'data:image/svg+xml;base64,AAAA' });
    await call(sync, { rooms: [room({ photo: NEWER })] }, { token: customerToken });
    expect(await stored()).toBe(PHOTO);
    await save({ photo: '' });
    expect(await stored()).toBe('');
  });

  it('are sent once, and again after a change', async () => {
    const { token } = (await login('admin', '908172')).body;
    await call(sync, { rooms: [room({ photo: PHOTO })] }, { token });
    const first = await pull(token);
    expect(first.photo).toBe(PHOTO);
    const second = await pull(token, `x,${first.photoHash}`);
    expect(second).toMatchObject({ photoHash: first.photoHash });
    expect(second).not.toHaveProperty('photo');
    await call(sync, { rooms: [room({ photo: NEWER })] }, { token });
    expect((await pull(token, first.photoHash)).photo).toBe(NEWER);
  });
});

// @vitest-environment node
import { randomBytes, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanReminders } from '../src/utils/mealReminders';

const pg = new PGlite();
const sql = async (strings: TemplateStringsArray, ...values: unknown[]) =>
  (await pg.query(strings.reduce((a, s, i) => a + (i ? `$${i}` : '') + s, ''), values))
    .rows as Record<string, any>[];
vi.mock('@neondatabase/serverless', () => ({ neon: () => sql }));
const sent: Record<string, string>[] = [];
vi.mock('web-push', async (original) => ({
  ...(await original<typeof import('web-push')>()),
  sendNotification: async (sub: any, payload: string) => {
    sent.push({ to: sub.endpoint, ...JSON.parse(payload) });
  },
}));

process.env.DATABASE_URL = 'postgres://test';
const { ensureSchema, hashPin, pinVersion, signSessionToken } = await import('../netlify/functions/_db');
const { remindAboutMeals } = await import('../netlify/functions/_mealReminder');
const { handler: sync } = await import('../netlify/functions/sync');

const DAY = '2026-01-07'; // a Wednesday
const at = (time: string, day = DAY) => remindAboutMeals(new Date(`${day}T${time}:00+05:30`));
const rooms: Record<string, string> = {};
const admin = randomUUID();
let token = '';
const meal = (room: string, date: string, type = 'lunch', status = 'approved') =>
  sql`INSERT INTO meal_entries (id, room_id, meal_type, meal_date, entry_mode, total_quantity, billing_unit, status, price_snapshot, total_amount, created_by_user_id, created_by_role)
    VALUES (${randomUUID()}, ${rooms[room]}, ${type}, ${date}, 'quick', 2, 'bhakri', ${status}, 25, 50, ${admin}, 'admin')`;

beforeAll(async () => {
  await ensureSchema();
  const pinHash = hashPin('908172');
  await sql`INSERT INTO users (id, name, role, pin_hash) VALUES (${admin}, 'masi', 'admin', ${pinHash})`;
  token = signSessionToken({ userId: admin, role: 'admin', name: 'masi', pinVersion: pinVersion(pinHash) });
  for (const [number, name] of [['101', 'Ramesh'], ['102', 'Priya'], ['103', 'Kiran']]) {
    rooms[number] = randomUUID();
    await sql`INSERT INTO rooms (id, room_number, name, primary_customer_name) VALUES (${rooms[number]}, ${number}, 'R', ${name})`;
  }
  const customer = randomUUID();
  await sql`INSERT INTO users (id, name, role, room_id) VALUES (${customer}, 'cust', 'customer', ${rooms['101']})`;
  for (const [who, id] of [['masi', admin], ['cust', customer]]) {
    await sql`INSERT INTO push_phones (endpoint, user_id, p256dh, auth, lang) VALUES (${who}, ${id}, 'x', ${randomBytes(4).toString('hex')}, 'en')`;
  }
});
beforeEach(async () => {
  await sql`DELETE FROM meal_entries`;
  await sql`DELETE FROM recurring_schedules`;
  await sql`DELETE FROM meal_reminders_sent`;
  await sql`UPDATE app_settings SET meal_reminders = '{}'::jsonb`;
  await sql`UPDATE rooms SET is_active = TRUE`;
  for (const room of ['101', '102', '103']) await meal(room, '2026-01-06');
  sent.length = 0;
});

it('reminds only Masi, once, at the chosen time in India', async () => {
  await at('14:59');
  expect(sent).toEqual([]);
  await at('15:00');
  await Promise.all([at('15:30'), at('15:30')]);
  expect(sent).toMatchObject([
    { to: 'masi', title: 'Lunch is not written yet', body: 'No room is written for today.', view: 'today', mealType: 'lunch', date: DAY },
  ]);
});

it('names the rooms that were forgotten', async () => {
  await meal('102', DAY);
  await at('15:00');
  expect(sent[0].body).toMatch(/^101 Ramesh, 103 Kiran\. /);
});

it('stays quiet when everything is written, or Masi already removed the meal', async () => {
  await meal('101', DAY);
  await meal('102', DAY, 'lunch', 'cancelled');
  await meal('103', DAY);
  await at('15:00');
  expect(sent).toEqual([]);
});

it('leaves out closed rooms and rooms that do not take this meal', async () => {
  await sql`DELETE FROM meal_entries`;
  await meal('101', '2026-01-06', 'dinner');
  await meal('102', '2025-12-20');
  await meal('103', '2026-01-06');
  await sql`UPDATE rooms SET is_active = FALSE WHERE room_number = '103'`;
  await at('15:00');
  expect(sent).toEqual([]);
});

it('includes new rooms and rooms with a regular schedule for this weekday', async () => {
  await sql`DELETE FROM meal_entries`;
  for (const room of ['101', '102']) await meal(room, '2026-01-06', 'dinner');
  for (const [room, day] of [['101', 3], ['102', 4]] as const) {
    await sql`INSERT INTO recurring_schedules (id, room_id, meal_type, pattern, weekdays, start_date, default_quantity)
      VALUES (${randomUUID()}, ${rooms[room]}, 'lunch', 'weekdays', ${JSON.stringify([day])}::jsonb, '2026-01-01', 2)`;
  }
  await meal('102', DAY, 'breakfast');
  await at('15:00');
  // 101 by schedule, 103 because nothing was ever written for it
  expect(sent).toHaveLength(1);
  sent.length = 0;
  await sql`DELETE FROM meal_reminders_sent`;
  await sql`INSERT INTO rooms (id, room_number, name, primary_customer_name) VALUES (${randomUUID()}, '104', 'R', 'New')`;
  await meal('101', DAY);
  await at('15:00');
  expect(sent[0].body).toMatch(/^103 Kiran, 104 New\. /);
  await sql`DELETE FROM rooms WHERE room_number = '104'`;
});

it('does not come hours late', async () => {
  await at('17:00');
  expect(sent).toEqual([]);
});

it('follows the times Masi chose, and an older app does not reset them', async () => {
  const save = (extra: object) =>
    (sync as any)({
      httpMethod: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ settings: [{ id: 'default', businessName: 'x', updatedAt: new Date().toISOString(), ...extra }] }),
    }, {});
  const res = await save({ mealReminders: { lunch: '16:30', dinner: null, breakfast: 'nonsense' } });
  expect(JSON.parse(res.body).data.settings[0].mealReminders).toEqual({ breakfast: '11:00', lunch: '16:30', dinner: null });
  await save({});
  await at('15:00');
  await at('22:00');
  expect(sent).toEqual([]);
  await at('16:30');
  expect(sent).toHaveLength(1);
});

it('has usable default times', () => {
  expect(cleanReminders(undefined)).toEqual({ breakfast: '11:00', lunch: '15:00', dinner: '22:00' });
});

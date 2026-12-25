import { cleanReminders } from '../../src/utils/mealReminders';
import type { MealType } from '../../src/types/domain';
import { getSql } from './_db';
import { MEALS, sendToPhones } from './_push';
import type { Row } from './_syncShared';

/** Everyone who uses this app is in India */
const TIME_ZONE = 'Asia/Kolkata';
/** The timer may run late, but a reminder hours later helps nobody */
const LATEST_MINUTES = 90;
/** A room that had this meal within these days is expected to have it today */
const USUAL_DAYS = 7;
const NAMES_SHOWN = 4;

function indianClock(now: Date): { date: string; weekday: number; minutes: number } {
  const text = now.toLocaleString('sv-SE', { timeZone: TIME_ZONE });
  const [date, time] = text.split(' ');
  const [hour, minute] = time.split(':').map(Number);
  return { date, weekday: new Date(`${date}T00:00:00Z`).getUTCDay(), minutes: hour * 60 + minute };
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Reminds the admin of meals that were not written down, once for each meal and day. */
export async function remindAboutMeals(now = new Date()): Promise<void> {
  const sql = getSql();
  const phones = await sql`
    SELECT 1 FROM push_phones p JOIN users u ON u.id = p.user_id
    WHERE u.role = 'admin' AND u.is_active AND u.deleted_at IS NULL LIMIT 1
  `;
  if (phones.length === 0) return;

  const [settings] = await sql`
    SELECT meal_reminders, active_meal_types FROM app_settings WHERE id = 'default'
  `;
  if (!settings) return;
  const clock = indianClock(now);
  const reminders = cleanReminders(settings.meal_reminders);
  for (const mealType of settings.active_meal_types as MealType[]) {
    const time = reminders[mealType];
    if (!time) continue;
    const late = clock.minutes - toMinutes(time);
    if (late < 0 || late > LATEST_MINUTES) continue;

    // The time is part of it, so a reminder moved to later today still comes
    const first = await sql`
      INSERT INTO meal_reminders_sent (meal_date, meal_type, remind_at)
      VALUES (${clock.date}, ${mealType}, ${time})
      ON CONFLICT DO NOTHING RETURNING meal_date
    `;
    if (first.length === 0) continue;
    const { missing, isNoneWritten } = await findMissingRooms(mealType, clock);
    if (missing.length > 0) await remind(mealType, clock.date, missing, isNoneWritten);
  }
}

async function findMissingRooms(
  mealType: MealType,
  { date, weekday }: { date: string; weekday: number }
): Promise<{ missing: Row[]; isNoneWritten: boolean }> {
  const sql = getSql();
  // Any entry counts, also a cancelled one: then Masi already decided about this room
  const rooms = await sql`
    SELECT r.id, r.room_number, r.primary_customer_name AS person,
      EXISTS (
        SELECT 1 FROM meal_entries e WHERE e.room_id = r.id AND e.deleted_at IS NULL
          AND e.meal_type = ${mealType} AND e.meal_date = ${date}
      ) AS is_written,
      EXISTS (
        SELECT 1 FROM meal_entries e WHERE e.room_id = r.id AND e.deleted_at IS NULL
          AND e.meal_type = ${mealType} AND e.status NOT IN ('cancelled', 'rejected')
          AND e.meal_date < ${date} AND e.meal_date::date >= ${date}::date - ${USUAL_DAYS}::integer
      ) AS is_usual,
      NOT EXISTS (SELECT 1 FROM meal_entries e WHERE e.room_id = r.id) AS is_new
    FROM rooms r WHERE r.is_active AND r.deleted_at IS NULL
  `;
  const schedules = await sql`
    SELECT room_id, pattern, weekdays, custom_dates FROM recurring_schedules
    WHERE is_active AND deleted_at IS NULL AND meal_type = ${mealType}
      AND start_date <= ${date} AND (end_date IS NULL OR end_date >= ${date})
  `;
  const scheduled = new Set(
    schedules
      .filter(
        (s) =>
          s.pattern === 'daily' ||
          (s.pattern === 'weekdays' && s.weekdays.includes(weekday)) ||
          (s.pattern === 'custom_dates' && s.custom_dates.includes(date))
      )
      .map((s) => s.room_id)
  );
  const missing = rooms
    .filter((r) => !r.is_written && (r.is_usual || r.is_new || scheduled.has(r.id)))
    .sort((a, b) => String(a.room_number).localeCompare(String(b.room_number), undefined, { numeric: true }));
  return { missing, isNoneWritten: rooms.every((r) => !r.is_written) };
}

async function remind(
  mealType: MealType,
  date: string,
  missing: Row[],
  isNoneWritten: boolean
): Promise<void> {
  const names = missing.slice(0, NAMES_SHOWN).map((r) => `${r.room_number} ${r.person}`).join(', ');
  const others = missing.length - NAMES_SHOWN;
  const meal = MEALS[mealType];
  await sendToPhones(
    {
      to: 'admin',
      view: 'today',
      meal: { mealType, date },
      texts: {
        gu: {
          title: `${meal.gu} લખવાનું બાકી છે`,
          body: isNoneWritten
            ? 'આજે હજુ કોઈ રૂમનું લખ્યું નથી.'
            : `${names}${others > 0 ? ` અને બીજા ${others}` : ''}. ન લીધું હોય તો કંઈ કરવાનું નથી.`,
        },
        en: {
          title: `${meal.en} is not written yet`,
          body: isNoneWritten
            ? 'No room is written for today.'
            : `${names}${others > 0 ? ` and ${others} more` : ''}. If they took none, there is nothing to do.`,
        },
      },
    },
    null
  );
}

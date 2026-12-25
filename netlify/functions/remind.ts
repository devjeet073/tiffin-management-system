import type { Handler } from '@netlify/functions';
import { ensureSchema, errorResponse, hasDatabaseUrl, jsonResponse } from './_db';
import { remindAboutMeals } from './_mealReminder';

/** Run by Netlify's timer (see netlify.toml). Harmless to call more often: each reminder goes once. */
export const handler: Handler = async () => {
  if (!hasDatabaseUrl()) return jsonResponse(503, { error: 'Reminders are not available.' });
  try {
    await ensureSchema();
    await remindAboutMeals();
    return jsonResponse(200, { ok: true });
  } catch (error) {
    return errorResponse(error, 'Could not send reminders.');
  }
};

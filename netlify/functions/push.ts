import type { Handler } from '@netlify/functions';
import { authenticate, ensureSchema, errorResponse, hasDatabaseUrl, jsonResponse } from './_db';
import { getPublicKey, removePhone, savePhone } from './_push';
import { InputError } from './_syncShared';

const MAX_BODY_LENGTH = 5000;

/** Switches push notifications on or off for the phone of the signed-in user. */
export const handler: Handler = async (event) => {
  if (!hasDatabaseUrl()) return jsonResponse(503, { error: 'Notifications are not available.' });
  try {
    await ensureSchema();
    const claims = await authenticate(event.headers.authorization || event.headers.Authorization);
    if (!claims || claims.mustChangePin) return jsonResponse(401, { error: 'Please sign in.' });
    if (event.httpMethod === 'GET') return jsonResponse(200, { publicKey: await getPublicKey() });
    if (event.httpMethod !== 'POST') return jsonResponse(405, { error: 'Not allowed.' });
    if ((event.body?.length ?? 0) > MAX_BODY_LENGTH) return jsonResponse(413, { error: 'Too much data.' });

    const body = JSON.parse(event.body || '{}');
    if (body.action === 'on') await savePhone(body, claims);
    else if (body.action === 'off') await removePhone(body.endpoint, claims);
    else return jsonResponse(400, { error: 'Unknown action.' });
    return jsonResponse(200, { ok: true });
  } catch (error) {
    if (error instanceof InputError) return jsonResponse(400, { error: error.message });
    return errorResponse(error, 'Something went wrong. Please try again.');
  }
};

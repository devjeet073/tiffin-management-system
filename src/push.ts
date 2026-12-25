import { getSavedSession } from './services/syncService';
import { isInstalled, isIos } from './pwa';
import type { LanguageCode } from './types/domain';

/**
 * unavailable: this browser cannot do it. needsInstall: an iPhone allows it only for apps on the
 * home screen. blocked: the user said no, and only the phone's settings can undo that.
 */
export type PushState = 'unavailable' | 'needsInstall' | 'blocked' | 'off' | 'on';

let state: PushState = 'unavailable';
const listeners = new Set<() => void>();

function setState(next: PushState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

export const pushStatus = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: () => state,
};

const isSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function callServer(body?: object): Promise<{ publicKey?: string }> {
  const session = getSavedSession();
  if (!session) throw new Error('Not signed in');
  const res = await fetch('/api/push', {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${session.token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(`Push request failed (${res.status})`);
  return res.json();
}

function toBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

/**
 * Finds out whether this phone gets notifications. When it does, the server is told again who
 * uses the phone and in which language, because both can have changed.
 */
export async function refreshPush(lang: LanguageCode): Promise<void> {
  if (!isSupported()) {
    setState(isIos() && !isInstalled() ? 'needsInstall' : 'unavailable');
    return;
  }
  const { pushManager } = await navigator.serviceWorker.ready;
  if (Notification.permission === 'denied') {
    setState('blocked');
    return;
  }
  const subscription = await pushManager.getSubscription();
  setState(subscription ? 'on' : 'off');
  if (subscription) await callServer({ action: 'on', subscription, lang });
}

/** Call directly from a tap: browsers only show their question then. */
export async function turnPushOn(lang: LanguageCode): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    setState(permission === 'denied' ? 'blocked' : 'off');
    return;
  }
  const { publicKey } = await callServer();
  if (!publicKey) throw new Error('No public key');
  const { pushManager } = await navigator.serviceWorker.ready;
  // One made with another key cannot be reused
  await (await pushManager.getSubscription())?.unsubscribe();
  const subscription = await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: toBytes(publicKey),
  });
  try {
    await callServer({ action: 'on', subscription, lang });
  } catch (err) {
    await subscription.unsubscribe();
    throw err;
  }
  setState('on');
}

/** Also used at sign-out, so the next person on this phone does not get these messages. */
export async function turnPushOff(): Promise<void> {
  if (!isSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  // Offline this fails, but the server forgets the phone when its next message is refused
  await callServer({ action: 'off', endpoint: subscription.endpoint }).catch(() => undefined);
  await subscription.unsubscribe();
  setState(Notification.permission === 'denied' ? 'blocked' : 'off');
}

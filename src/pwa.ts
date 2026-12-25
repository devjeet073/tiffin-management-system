import { registerSW } from 'virtual:pwa-register';

const UPDATE_CHECK_MS = 60 * 60 * 1000;

let isTouched = false;
let isUpdateReady = false;
const listeners = new Set<() => void>();

/**
 * Keeps the installed app up to date. An update found while the app is opening is used at once;
 * after the first touch it waits for the user, because restarting would lose unsaved numbers.
 */
export function startPwa(): void {
  for (const type of ['pointerdown', 'keydown'] as const) {
    window.addEventListener(type, () => (isTouched = true), { once: true, capture: true });
  }
  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh() {
      if (!isTouched) {
        void applyUpdate();
        return;
      }
      isUpdateReady = true;
      listeners.forEach((listener) => listener());
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => {
        if (navigator.onLine) void registration.update().catch(() => undefined);
      };
      window.setInterval(check, UPDATE_CHECK_MS);
      // Phones pause timers of apps in the background
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
  });
}

let applyUpdate: () => Promise<void> = async () => undefined;

export const appUpdate = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  isReady: () => isUpdateReady,
  apply: () => void applyUpdate(),
};

/** Asks the browser not to clear the ledger when the phone runs low on space. */
export async function keepDataOnPhone(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    // Not supported here; the data is still stored as usual
  }
}

export function isInstalled(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in navigator && navigator.standalone === true)
  );
}

/** iPhones and iPads never offer to install; the user adds the app from the Share menu */
export function isIos(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  );
}

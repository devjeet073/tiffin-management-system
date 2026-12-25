/** Shared by the app and the server, so both refuse the same PINs */
export const MIN_PIN_LENGTH = 4;
/** The admin account sees every room, and its sign-in name is easy to guess */
export const MIN_ADMIN_PIN_LENGTH = 6;

export function minPinLength(isAdmin: boolean): number {
  return isAdmin ? MIN_ADMIN_PIN_LENGTH : MIN_PIN_LENGTH;
}

export function pinProblem(pin: string, isAdmin: boolean): 'short' | 'easy' | null {
  if (pin.length < minPinLength(isAdmin)) return 'short';
  const steps = new Set([...pin].slice(1).map((c, i) => c.charCodeAt(0) - pin.charCodeAt(i)));
  // 0000, 1234 and 4321 are the first ones anybody tries
  const isEasy = steps.size === 1 && [0, 1, -1].includes([...steps][0]);
  return isEasy ? 'easy' : null;
}

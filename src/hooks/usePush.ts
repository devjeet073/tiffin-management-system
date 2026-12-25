import { useSyncExternalStore } from 'react';
import { useApp } from '../context/useApp';
import { pushStatus, turnPushOff, turnPushOn } from '../push';
import { useAction } from './useAction';

/** Whether this phone gets notifications, and switching them on or off */
export function usePush() {
  const { lang } = useApp();
  const state = useSyncExternalStore(pushStatus.subscribe, pushStatus.get);
  const action = useAction();
  return {
    state,
    ...action,
    toggle: () => void action.run(() => (state === 'on' ? turnPushOff() : turnPushOn(lang))),
  };
}

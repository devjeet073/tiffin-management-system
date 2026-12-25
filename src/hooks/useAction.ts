import { useRef, useState } from 'react';

/** Runs one action at a time, so a double tap cannot save twice, and remembers a failure. */
export function useAction() {
  const isRunning = useRef(false);
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  const run = async (action: () => Promise<unknown>, then?: () => void) => {
    if (isRunning.current) return;
    isRunning.current = true;
    setIsBusy(true);
    setHasFailed(false);
    try {
      await action();
      then?.();
    } catch (err) {
      console.error('Action failed', err);
      setHasFailed(true);
    } finally {
      isRunning.current = false;
      setIsBusy(false);
    }
  };
  return { run, isBusy, hasFailed };
}

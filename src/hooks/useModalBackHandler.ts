import { useEffect, useId, useRef } from 'react';

const modalStack: string[] = [];

/**
 * Integrates a modal/drawer with browser history so pressing the mobile
 * hardware/gesture Back button closes the topmost open popup instead of
 * exiting the PWA.
 */
export function useModalBackHandler(isOpen: boolean, onClose: () => void): void {
  const modalId = useId();
  const onCloseRef = useRef(onClose);
  const pushedRef = useRef(false);
  const closedByPopstateRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    closedByPopstateRef.current = false;
    modalStack.push(modalId);
    window.history.pushState({ tiffinModalId: modalId }, '');
    pushedRef.current = true;

    const handlePopState = () => {
      const topId = modalStack[modalStack.length - 1];
      if (topId !== modalId) return;

      modalStack.pop();
      pushedRef.current = false;
      closedByPopstateRef.current = true;
      onCloseRef.current();
    };

    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      const idx = modalStack.lastIndexOf(modalId);
      if (idx !== -1) {
        modalStack.splice(idx, 1);
      }
      if (pushedRef.current && !closedByPopstateRef.current) {
        pushedRef.current = false;
        window.history.back();
      }
    };
  }, [isOpen, modalId]);
}

export function hasOpenModal(): boolean {
  return modalStack.length > 0;
}

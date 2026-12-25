import { useEffect } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { getT } from '../i18n/translations';
import { Bi } from './Bi';

const SHOW_MS = 5000;

export type SimpleTextKey = keyof ReturnType<typeof getT>['simple'];

/** Says for a moment that something was saved, wherever the page is scrolled to */
export function DoneNotice({ textKey, onHide }: { textKey: SimpleTextKey | null; onHide: () => void }) {
  useEffect(() => {
    if (!textKey) return;
    const timer = window.setTimeout(onHide, SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [textKey, onHide]);

  return (
    <div
      aria-live="polite"
      className="fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 px-4 pointer-events-none"
    >
      {textKey && (
        <p className="max-w-2xl mx-auto bg-leaf text-white text-base font-semibold rounded-2xl px-4 py-3 flex items-center gap-2 shadow-lg">
          <CheckCircle2 className="w-6 h-6 shrink-0" aria-hidden="true" />
          <Bi text={(x) => x.simple[textKey]} smallClass="text-white" />
        </p>
      )}
    </div>
  );
}

export function FailedNotice({ textKey }: { textKey: SimpleTextKey }) {
  return (
    <div role="alert" className="text-base font-semibold text-rose-800">
      <Bi text={(x) => x.simple[textKey]} smallClass="text-inherit" />
    </div>
  );
}

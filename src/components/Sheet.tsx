import { useId, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/useApp';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

/** A question or small form that slides over the page. Mount it only while it is open. */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useApp();
  const titleId = useId();
  useModalBackHandler(true, onClose);
  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-ink/45 flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="glass-modal w-full sm:max-w-md rounded-t-[26px] sm:rounded-[26px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-xl font-bold text-ink">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.simple.close}
            className="w-11 h-11 -mt-1 rounded-2xl glass-btn-light flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

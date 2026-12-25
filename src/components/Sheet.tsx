import { useId, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/useApp';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

/**
 * A question or small form that slides over the page. Mount it only while it is open. The title,
 * the close button and the footer stay in place while a long content scrolls.
 */
export function Sheet({
  title,
  onClose,
  children,
  footer,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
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
        className="glass-modal w-full sm:max-w-md rounded-t-[26px] sm:rounded-[26px] pb-[env(safe-area-inset-bottom)] max-h-[88vh] flex flex-col overflow-hidden"
      >
        <div className="shrink-0 px-5 pt-5 pb-3 flex items-start justify-between gap-3">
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
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pt-1 pb-5 space-y-4">
          {children}
        </div>
        {footer && <div className="shrink-0 border-t border-line px-5 pt-3 pb-4">{footer}</div>}
      </div>
    </div>
  );
}

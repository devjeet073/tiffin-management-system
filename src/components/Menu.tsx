import type { ReactNode } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import type { getT } from '../i18n/translations';
import { Bi } from './Bi';

export function MenuGroup({ children }: { children: ReactNode }) {
  return <div className="soft-card overflow-hidden divide-y divide-line">{children}</div>;
}

export function MenuItem({
  icon: Icon,
  text,
  onClick,
  isOn,
  children,
}: {
  icon: LucideIcon;
  text: (t: ReturnType<typeof getT>) => string;
  onClick: () => void;
  /** Shows the item as a switch */
  isOn?: boolean;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      role={isOn === undefined ? undefined : 'switch'}
      aria-checked={isOn}
      className="w-full min-h-16 px-4 py-2.5 flex items-center gap-4 text-left active:bg-turmeric"
    >
      <span className="w-11 h-11 rounded-2xl bg-turmeric text-terracotta-dark flex items-center justify-center shrink-0">
        <Icon className="w-6 h-6" aria-hidden="true" />
      </span>
      <span className="flex-1 text-lg font-semibold">
        <Bi text={text} />
      </span>
      {children}
      {isOn === undefined ? (
        <ChevronRight className="w-5 h-5 text-soft-ink shrink-0" aria-hidden="true" />
      ) : (
        <span
          className={`w-13 h-8 p-1 rounded-full shrink-0 flex ${isOn ? 'bg-leaf justify-end' : 'bg-slate-400'}`}
        >
          <span className="w-6 h-6 rounded-full bg-white" />
        </span>
      )}
    </button>
  );
}

import { ChevronRight } from 'lucide-react';
import { Bi } from './Bi';

/** Opens the days and meals behind an owed amount */
export function WhichDaysButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-12 px-3 py-1.5 rounded-2xl border border-line flex items-center justify-between gap-3 text-left text-base font-semibold text-terracotta-dark"
    >
      <Bi text={(x) => x.simple.whichDays} />
      <ChevronRight className="w-5 h-5 shrink-0" aria-hidden="true" />
    </button>
  );
}

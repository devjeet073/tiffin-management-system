import { Minus, Plus } from 'lucide-react';
import { useApp } from '../context/useApp';

const MAX_QUANTITY = 999;

export function Stepper({
  label,
  value,
  onChange,
  muted = false,
}: {
  /** Whose number this is, for screen readers */
  label: string;
  value: number;
  onChange: (value: number) => void;
  muted?: boolean;
}) {
  const { t } = useApp();
  const button =
    'w-12 h-12 rounded-2xl glass-btn-light flex items-center justify-center shrink-0 disabled:opacity-40';
  return (
    <div className="flex items-center gap-1 shrink-0">
      <button
        type="button"
        aria-label={`${label}: ${t.simple.less}`}
        disabled={value === 0}
        onClick={() => onChange(Math.max(0, value - 1))}
        className={button}
      >
        <Minus className="w-6 h-6" />
      </button>
      <span
        key={value}
        aria-live="polite"
        className={`bump min-w-10 text-center text-[1.625rem] font-bold tabular-nums ${muted ? 'text-slate-400' : 'text-ink'}`}
      >
        {value}
      </span>
      <button
        type="button"
        aria-label={`${label}: ${t.simple.moreOne}`}
        onClick={() => onChange(Math.min(MAX_QUANTITY, value + 1))}
        className={button}
      >
        <Plus className="w-6 h-6" />
      </button>
    </div>
  );
}

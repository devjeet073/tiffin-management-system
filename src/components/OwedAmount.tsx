import { useApp } from '../context/useApp';
import { formatCurrency } from '../utils/dateUtils';

export function OwedAmount({ owed }: { owed: number }) {
  const { t } = useApp();
  if (owed === 0) {
    return <span className="text-lg font-bold text-leaf text-right">{t.simple.paidUp}</span>;
  }
  return (
    <span className="text-right shrink-0">
      <span
        className={`block text-[1.625rem] leading-tight font-bold tabular-nums ${owed > 0 ? 'text-ink' : 'text-leaf'}`}
      >
        {formatCurrency(Math.abs(owed))}
      </span>
      <span className="block text-base text-soft-ink leading-tight">
        {owed > 0 ? t.simple.owes : t.simple.inAdvance}
      </span>
    </span>
  );
}

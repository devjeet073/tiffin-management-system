import { useApp } from '../context/useApp';
import { mealLabel } from '../i18n/translations';
import type { BillLineItem } from '../types/domain';
import { formatCurrency, formatDisplayDate } from '../utils/dateUtils';
import { Bi } from './Bi';

/** The dates, meals and total of a bill, before it is made or afterwards */
export function BillDetails({
  bill,
}: {
  bill: {
    periodStart: string;
    periodEnd: string;
    lineItems: BillLineItem[];
    previousOutstanding: number;
    discountOrAdjustment: number;
    /** Below zero when an advance covers more than this bill */
    net: number;
  };
}) {
  const { lang, t } = useApp();
  const old = bill.previousOutstanding;
  return (
    <div className="space-y-3">
      <p className="text-lg font-semibold">
        {formatDisplayDate(bill.periodStart, lang)} – {formatDisplayDate(bill.periodEnd, lang)}
      </p>
      <dl className="soft-card px-4 py-1 divide-y divide-line text-lg">
        {bill.lineItems.map((line) => (
          <Row
            key={line.id}
            label={
              line.mealType ? `${mealLabel(line.mealType, lang)} × ${line.quantity}` : line.description
            }
            amount={line.amount}
          />
        ))}
        {old !== 0 && (
          <Row label={old > 0 ? t.simple.oldBalance : t.simple.inAdvance} amount={old} />
        )}
        {bill.discountOrAdjustment !== 0 && (
          <Row label={t.simple.discountOrExtra} amount={bill.discountOrAdjustment} />
        )}
      </dl>
      <div className="rounded-2xl bg-turmeric p-4 flex items-center justify-between gap-3">
        <span className="text-lg font-bold">
          <Bi text={(x) => (bill.net < 0 ? x.simple.stillInAdvance : x.simple.total)} />
        </span>
        <strong className="text-[1.75rem] tabular-nums">{formatCurrency(Math.abs(bill.net))}</strong>
      </div>
    </div>
  );
}

function Row({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="py-2.5 flex items-center justify-between gap-3">
      <dt className="min-w-0 break-words">{label}</dt>
      <dd className="font-semibold tabular-nums shrink-0">{formatCurrency(amount)}</dd>
    </div>
  );
}

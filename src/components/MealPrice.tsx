import { useApp } from '../context/useApp';
import { unitLabel } from '../i18n/translations';
import type { CustomerMeal } from '../repositories/customerHome';
import { formatCurrency } from '../utils/dateUtils';

/** What a meal costs, with how that is worked out: ₹75, 3 bhakri × ₹25 */
export function MealPrice({ meal }: { meal: CustomerMeal }) {
  const { lang } = useApp();
  const { entry, quantity, price } = meal;
  return (
    <span className="block text-right">
      {/* Masi can still change or refuse a meal that waits for her */}
      {entry.status !== 'pending' && (
        <strong className="block text-2xl leading-snug tabular-nums text-terracotta-dark">
          {formatCurrency(price)}
        </strong>
      )}
      <span className="block text-base text-soft-ink">
        {quantity} {unitLabel(entry.billingUnit, lang)}
        {price > 0 && ` × ${formatCurrency(entry.priceSnapshot)}`}
      </span>
    </span>
  );
}

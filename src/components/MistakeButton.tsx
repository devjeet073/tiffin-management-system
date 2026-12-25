import { Clock } from 'lucide-react';
import { useApp } from '../context/useApp';
import type { CustomerMeal } from '../repositories/customerHome';
import type { MealEntry } from '../types/domain';

/** Below a meal: ask for a change, or that Masi still has to look at it */
export function MistakeButton({
  meal,
  onMistake,
}: {
  meal: CustomerMeal;
  onMistake?: (entry: MealEntry) => void;
}) {
  const { t } = useApp();
  if (meal.entry.status !== 'approved') {
    return (
      <p className="text-base font-semibold text-terracotta-dark flex items-center justify-end gap-1.5 min-h-11">
        <Clock className="w-5 h-5 shrink-0" aria-hidden="true" /> {t.simple.masiWillCheck}
      </p>
    );
  }
  if (!onMistake) return null;
  return (
    <button
      type="button"
      onClick={() => onMistake(meal.entry)}
      className="ml-auto min-h-11 pl-4 flex items-center text-base font-semibold text-terracotta underline underline-offset-4"
    >
      {t.simple.somethingWrong}
    </button>
  );
}

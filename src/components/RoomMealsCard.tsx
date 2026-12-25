import { CheckCircle2, Coffee, CookingPot, Repeat2, Soup } from 'lucide-react';
import { useApp } from '../context/useApp';
import { mealLabel, unitLabel } from '../i18n/translations';
import type { RowChange } from '../repositories/todaySheet';
import type { BillingUnit, MealType, Room } from '../types/domain';
import { roomPerson } from '../utils/roomUtils';
import { Stepper } from './Stepper';

const MEAL_ICONS = { breakfast: Coffee, lunch: Soup, dinner: CookingPot };

export type RowEdit = { quantity?: number; unit?: BillingUnit };
export interface MealRowView {
  change: RowChange;
  isChanged: boolean;
  failure?: 'changed' | 'error';
  onEdit: (edit: RowEdit) => void;
  onOpen: () => void;
}

/** One room with all its meals of the day */
export function RoomMealsCard({
  room,
  rows,
  mealNow,
}: {
  room: Room;
  rows: MealRowView[];
  /** The meal of this moment, which is marked */
  mealNow: MealType | null;
}) {
  const isSaved = rows.some((r) => r.change.row.state === 'saved');
  return (
    <li className="soft-card px-3 pt-3 pb-1">
      <div className="flex items-center gap-3 pb-2">
        <span
          className={`min-w-12 max-w-24 h-12 px-2 rounded-2xl flex items-center justify-center text-base font-bold shrink-0 overflow-hidden ${
            isSaved ? 'bg-leaf-tint text-leaf' : 'bg-turmeric text-terracotta-dark'
          }`}
        >
          {room.roomNumber}
        </span>
        <h2 className="min-w-0 text-xl font-bold leading-tight break-words">{roomPerson(room)}</h2>
      </div>
      <ul>
        {rows.map((row) => (
          <MealRow
            key={row.change.row.mealType}
            {...row}
            isNow={row.change.row.mealType === mealNow}
          />
        ))}
      </ul>
    </li>
  );
}

function MealRow({
  change,
  isChanged,
  failure,
  onEdit,
  onOpen,
  isNow,
}: MealRowView & { isNow: boolean }) {
  const { lang, t } = useApp();
  const { row, quantity, unit } = change;
  const { lock, usual } = row;
  const Icon = MEAL_ICONS[row.mealType];
  const meal = mealLabel(row.mealType, lang);

  let status = '';
  if (lock === 'request') status = t.simple.answerAbove;
  else if (lock === 'multiple') status = t.simple.twice;
  else if (lock === 'billed') status = t.simple.onBill;
  else if (lock === 'split') {
    status = row.state === 'pending' ? `${t.simple.split} · ${t.simple.waiting}` : t.simple.split;
  } else if (row.state === 'pending') status = t.simple.waiting;
  const canOpen = lock && lock !== 'request';

  const name = (
    <>
      <span
        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
          isNow ? 'bg-terracotta text-white' : 'bg-turmeric text-terracotta-dark'
        }`}
      >
        <Icon className="w-5 h-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-[17px] font-semibold leading-tight">{meal}</span>
        {lock && (
          <span className="block text-base text-soft-ink leading-tight">
            {unitLabel(unit, lang)} · {status}
          </span>
        )}
        {canOpen && (
          <span className="block text-base font-semibold text-terracotta leading-tight">
            {t.simple.tapToChange}
          </span>
        )}
      </span>
    </>
  );

  return (
    <li
      data-meal={row.mealType}
      className={`border-t py-2 ${failure ? 'border-rose-600' : 'border-line'}`}
    >
      {lock ? (
        <button
          type="button"
          disabled={!canOpen}
          onClick={onOpen}
          className="w-full min-h-12 flex items-center gap-2.5"
        >
          {name}
          <span className="w-12 text-center text-[26px] font-bold tabular-nums mr-12">{quantity}</span>
        </button>
      ) : (
        <>
          <div className="flex items-center gap-2.5">
            {name}
            <Stepper
              label={`${roomPerson(row.room)}, ${meal}`}
              value={quantity}
              muted={quantity === 0}
              onChange={(value) => onEdit({ quantity: value })}
            />
          </div>
          <div className="mt-1 pl-11.5 flex items-center justify-between gap-2 text-base">
            {row.state === 'new' ? (
              <button
                type="button"
                title={t.simple.switchUnit}
                onClick={() => onEdit({ unit: unit === 'bhakri' ? 'tiffin' : 'bhakri' })}
                className="min-h-11 inline-flex items-center gap-1.5 font-semibold text-terracotta-dark"
              >
                {unitLabel(unit, lang)}
                <Repeat2 className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <span className="text-soft-ink">{unitLabel(unit, lang)}</span>
            )}
            {row.state === 'new' && usual && usual.quantity > 0 ? (
              // Keeps its place when used, so the rows below do not jump under the finger
              <button
                type="button"
                onClick={() => onEdit({ quantity: usual.quantity, unit: row.unit })}
                className={`min-h-11 px-3 rounded-2xl border border-line font-semibold text-terracotta-dark ${
                  quantity === 0 ? '' : 'invisible'
                }`}
              >
                {usual.source === 'schedule' ? t.simple.schedule : t.simple.lastTime}{' '}
                {usual.quantity}
              </button>
            ) : row.state === 'saved' && !isChanged ? (
              <span className="inline-flex items-center gap-1 font-semibold text-leaf">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" /> {t.simple.saved}
              </span>
            ) : (
              <span className="text-soft-ink">{status}</span>
            )}
          </div>
        </>
      )}
      {failure && (
        <p className="text-base font-semibold text-rose-800">
          {failure === 'changed' ? t.simple.failedChanged : t.simple.failedError}
        </p>
      )}
    </li>
  );
}

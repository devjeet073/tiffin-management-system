import { useLiveQuery } from 'dexie-react-hooks';
import { useApp } from '../context/useApp';
import { mealLabel, unitLabel } from '../i18n/translations';
import { loadOwedDetails, type OwedItem } from '../repositories/owedDetails';
import type { Room } from '../types/domain';
import { formatCurrency, formatShortDate } from '../utils/dateUtils';
import { roomPerson } from '../utils/roomUtils';
import { Bi } from './Bi';
import { Sheet } from './Sheet';

/** Which days and meals the owed amount is for */
export function OwedSheet({ room, onClose }: { room: Room; onClose: () => void }) {
  const { lang, t } = useApp();
  const details = useLiveQuery(() => loadOwedDetails(room.id), [room.id]);
  return (
    <Sheet
      title={
        <>
          <Bi text={(x) => x.simple.whichDays} />
          <span className="block text-lg font-semibold">
            {room.roomNumber} · {roomPerson(room)}
          </span>
        </>
      }
      onClose={onClose}
      footer={
        details && (
        <div className="rounded-2xl bg-terracotta text-white px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-lg font-bold">
            <Bi
              text={(x) => (details.owed < 0 ? x.simple.inAdvance : x.simple.total)}
              smallClass="text-white"
            />
          </span>
          <strong className="text-[1.75rem] tabular-nums">
            {formatCurrency(Math.abs(details.owed))}
          </strong>
        </div>
        )
      }
    >
      {details && (
        <>
          {details.days.map((day) => (
            <section key={day.date} className="soft-card overflow-hidden">
              <h3 className="bg-turmeric text-terracotta-dark px-4 py-2 flex justify-between gap-3 text-lg font-bold">
                <span>{formatShortDate(day.date, lang)}</span>
                <span className="tabular-nums">{formatCurrency(day.left)}</span>
              </h3>
              <ul className="px-4 divide-y divide-line">
                {day.items.map((item) => (
                  <Item key={item.id} item={item} />
                ))}
              </ul>
            </section>
          ))}
          {details.older > 0 && (
            <div className="soft-card px-4 py-3 flex justify-between gap-3 text-lg font-semibold">
              <Bi text={(x) => x.simple.oldBalance} />
              <span className="tabular-nums">{formatCurrency(details.older)}</span>
            </div>
          )}
          {details.hasPaid && (
            <p className="text-base text-soft-ink text-center">{t.simple.olderPaid}</p>
          )}
        </>
      )}
    </Sheet>
  );
}

function Item({ item }: { item: OwedItem }) {
  const { lang, t } = useApp();
  const paid = item.amount - item.left;
  return (
    <li className="py-2.5 flex items-center justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-lg font-semibold leading-snug">
          {item.kind === 'meal' ? mealLabel(item.entry.mealType, lang) : t.simple.extra}
        </span>
        {item.kind === 'meal' && (
          <span className="block text-base text-soft-ink">
            {item.entry.totalQuantity} {unitLabel(item.entry.billingUnit, lang)} ×{' '}
            {formatCurrency(item.entry.priceSnapshot)}
          </span>
        )}
        {paid > 0 && (
          <span className="block text-base font-semibold text-leaf">
            {formatCurrency(item.amount)} · {t.simple.paid} {formatCurrency(paid)}
          </span>
        )}
      </span>
      <strong className="text-xl tabular-nums shrink-0">{formatCurrency(item.left)}</strong>
    </li>
  );
}

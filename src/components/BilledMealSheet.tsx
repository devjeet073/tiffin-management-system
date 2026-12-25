import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useApp } from '../context/useApp';
import { db } from '../db/database';
import { unitLabel } from '../i18n/translations';
import { roundMoney } from '../repositories/ledger';
import { tiffinRepository } from '../repositories/tiffinRepository';
import type { MealEntry } from '../types/domain';
import { formatCurrency } from '../utils/dateUtils';
import { Bi } from './Bi';
import { Sheet } from './Sheet';
import { Stepper } from './Stepper';

/** Changes a meal that is already on a bill, for the whole room or person by person. */
export function BilledMealSheet({
  roomName,
  entry,
  onClose,
}: {
  roomName: string;
  entry: MealEntry;
  onClose: (isSaved: boolean) => void;
}) {
  const { currentUser, lang } = useApp();
  const isSplit = entry.entryMode === 'detailed';
  const [total, setTotal] = useState(entry.totalQuantity);
  const [people, setPeople] = useState(entry.memberAllocations);
  const [hasFailed, setHasFailed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const bill = useLiveQuery(
    async () => (entry.billId ? await db.bills.get(entry.billId) : undefined),
    [entry.billId]
  );

  const quantity = isSplit ? people.reduce((sum, p) => sum + p.quantity, 0) : total;
  const difference = entry.coveredBySubscription
    ? 0
    : roundMoney(quantity * entry.priceSnapshot - entry.totalAmount);

  const save = async () => {
    setIsBusy(true);
    try {
      await tiffinRepository.changeBilledMeal(
        entry.id,
        { totalQuantity: quantity, memberAllocations: isSplit ? people : [] },
        currentUser
      );
      onClose(true);
    } catch (err) {
      console.error('Could not change billed meal', err);
      setHasFailed(true);
      setIsBusy(false);
    }
  };

  return (
    <Sheet title={<Bi text={(x) => x.simple.changeTo} />} onClose={() => onClose(false)}>
      {isSplit ? (
        people.map((person, index) => (
          <div key={person.memberId} className="flex items-center justify-between gap-3">
            <span className="text-lg font-semibold min-w-0 break-words">{person.memberName}</span>
            <Stepper
              label={person.memberName}
              value={person.quantity}
              onChange={(value) =>
                setPeople((prev) =>
                  prev.map((p, i) => (i === index ? { ...p, quantity: value } : p))
                )
              }
            />
          </div>
        ))
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span className="text-lg font-semibold min-w-0 break-words">
            {roomName}
            <span className="block text-base font-normal text-soft-ink">
              {unitLabel(entry.billingUnit, lang)}
            </span>
          </span>
          <Stepper label={roomName} value={total} onChange={setTotal} />
        </div>
      )}

      <div className="rounded-2xl bg-turmeric p-4 text-base space-y-2">
        <Bi text={(x) => (bill?.status === 'draft' ? x.simple.draftChanges : x.simple.billStays)} />
        {difference !== 0 && bill?.status !== 'draft' && (
          <div className="flex items-end justify-between gap-3">
            <Bi text={(x) => (difference > 0 ? x.simple.balanceUp : x.simple.balanceDown)} />
            <strong className="text-2xl">{formatCurrency(Math.abs(difference))}</strong>
          </div>
        )}
      </div>

      {hasFailed && (
        <p role="alert" className="text-base font-semibold text-rose-800">
          <Bi text={(x) => x.simple.failedError} smallClass="text-inherit" />
        </p>
      )}
      <button
        type="button"
        disabled={isBusy}
        onClick={save}
        className="w-full min-h-14 rounded-2xl glass-btn-dark text-lg font-bold"
      >
        <Bi text={(x) => x.simple.save} smallClass="text-white" />
      </button>
    </Sheet>
  );
}

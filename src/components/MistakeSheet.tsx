import { useState } from 'react';
import { useApp } from '../context/useApp';
import { useAction } from '../hooks/useAction';
import { mealLabel, unitLabel } from '../i18n/translations';
import { reportMistake } from '../repositories/customerHome';
import type { MealEntry, MemberAllocation } from '../types/domain';
import { formatDisplayDate } from '../utils/dateUtils';
import { ActionButton } from './ActionButton';
import { Bi } from './Bi';
import { FailedNotice } from './Notice';
import { Sheet } from './Sheet';
import { Stepper } from './Stepper';

/** A customer tells Masi the right number, for the room or person by person. */
export function MistakeSheet({
  entry,
  people: startPeople,
  onClose,
  onDone,
}: {
  entry: MealEntry;
  /** Everyone in the room when the meal is split by person, else empty */
  people: MemberAllocation[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { currentUser, lang } = useApp();
  const { run, isBusy, hasFailed } = useAction();
  const [total, setTotal] = useState(entry.totalQuantity);
  const [people, setPeople] = useState(startPeople);
  const isSplit = entry.entryMode === 'detailed';
  const quantity = isSplit ? people.reduce((sum, p) => sum + p.quantity, 0) : total;
  const isChanged = isSplit
    ? people.some((p, i) => p.quantity !== startPeople[i].quantity)
    : total !== entry.totalQuantity;

  const send = (right: number) =>
    void run(() => reportMistake(entry.id, { quantity: right, people }, currentUser), onDone);

  return (
    <Sheet title={<Bi text={(x) => x.simple.rightNumber} />} onClose={onClose}>
      <p className="text-lg text-soft-ink">
        {mealLabel(entry.mealType, lang)} · {formatDisplayDate(entry.mealDate, lang)}
      </p>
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
          <span className="text-lg font-semibold">{unitLabel(entry.billingUnit, lang)}</span>
          <Stepper label={mealLabel(entry.mealType, lang)} value={total} onChange={setTotal} />
        </div>
      )}
      {hasFailed && <FailedNotice textKey="failedAgain" />}
      <ActionButton
        text={(x) => x.simple.tellMasi}
        disabled={isBusy || !isChanged}
        onClick={() => send(quantity)}
      />
      <ActionButton
        look="light"
        text={(x) => x.simple.iDidNotTake}
        disabled={isBusy}
        onClick={() => send(0)}
      />
    </Sheet>
  );
}

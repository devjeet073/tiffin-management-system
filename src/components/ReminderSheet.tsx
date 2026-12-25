import { useId } from 'react';
import { useApp } from '../context/useApp';
import { useAction } from '../hooks/useAction';
import { usePush } from '../hooks/usePush';
import { mealLabel } from '../i18n/translations';
import { tiffinRepository } from '../repositories/tiffinRepository';
import type { MealType } from '../types/domain';
import { cleanReminders, reminderTimes } from '../utils/mealReminders';
import { Bi } from './Bi';
import { MenuGroup } from './Menu';
import { FailedNotice } from './Notice';
import { PushMenuItem } from './PushSwitch';
import { Sheet } from './Sheet';

/** "15:30" as people say it: "3:30 PM" */
function clockText(time: string): string {
  const hour = Number(time.slice(0, 2));
  return `${hour % 12 || 12}:${time.slice(3)} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** Masi chooses when to be reminded of a meal that is not written yet. */
export function ReminderSheet({ onClose }: { onClose: () => void }) {
  const { settings, lang, t } = useApp();
  const { state } = usePush();
  const { run, hasFailed } = useAction();
  const id = useId();
  const reminders = cleanReminders(settings.mealReminders);

  const choose = (mealType: MealType, time: string) =>
    void run(() =>
      tiffinRepository.updateSettings({ mealReminders: { ...reminders, [mealType]: time || null } })
    );

  return (
    <Sheet title={<Bi text={(x) => x.simple.reminder} />} onClose={onClose}>
      <div className="text-base">
        <Bi text={(x) => x.simple.reminderHelp} />
      </div>
      {state !== 'on' && (
        <>
          <div className="rounded-2xl bg-turmeric p-3 text-base font-semibold">
            <Bi text={(x) => x.simple.reminderNeedsPush} smallClass="text-inherit" />
          </div>
          {state !== 'unavailable' && (
            <MenuGroup>
              <PushMenuItem />
            </MenuGroup>
          )}
        </>
      )}
      {settings.activeMealTypes.map((mealType) => (
        <div key={mealType} className="flex items-center justify-between gap-3">
          <label htmlFor={`${id}-${mealType}`} className="text-lg font-semibold">
            <Bi text={(x) => x.meals[mealType]} />
          </label>
          <select
            id={`${id}-${mealType}`}
            aria-label={mealLabel(mealType, lang)}
            value={reminders[mealType] ?? ''}
            onChange={(e) => choose(mealType, e.target.value)}
            className="w-44 h-14 rounded-2xl glass-input px-3 text-lg font-semibold"
          >
            <option value="">{t.simple.reminderOff}</option>
            {reminderTimes(mealType).map((time) => (
              <option key={time} value={time}>
                {clockText(time)}
              </option>
            ))}
          </select>
        </div>
      ))}
      {hasFailed && <FailedNotice textKey="failedAgain" />}
    </Sheet>
  );
}

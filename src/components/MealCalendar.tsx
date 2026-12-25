import { useState, type PointerEvent, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApp } from '../context/useApp';
import { useHold } from '../hooks/useHold';
import type { getT } from '../i18n/translations';
import {
  daysOfBill,
  loadCalendarBills,
  loadMealCalendar,
  sumDays,
  type CalendarBill,
  type MealsByDate,
} from '../repositories/mealCalendar';
import type { LanguageCode, MealType } from '../types/domain';
import { monthDates, monthGrid, stepDate, weekDates, type CalendarView } from '../utils/calendar';
import { formatCurrency, formatDisplayDate, formatMonth } from '../utils/dateUtils';
import { Bi } from './Bi';
import { BillBorders } from './BillBorders';
import { MealPrice } from './MealPrice';

const VIEWS: CalendarView[] = ['day', 'week', 'month'];
const MEAL_ORDER: MealType[] = ['breakfast', 'lunch', 'dinner'];
const NO_MEALS: MealsByDate = new Map();
const NO_BILLS: CalendarBill[] = [];

type Texts = ReturnType<typeof getT>;

const dayNumber = (dateIso: string) => Number(dateIso.slice(8));

function datePart(dateIso: string, lang: LanguageCode, options: Intl.DateTimeFormatOptions) {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(lang === 'gu' ? 'gu-IN' : 'en-IN', options);
}

function titleText(view: CalendarView, date: string, week: string[], lang: LanguageCode): string {
  const month = (d: string, length: 'long' | 'short') => datePart(d, lang, { month: length });
  const year = date.slice(0, 4);
  if (view === 'month') return formatMonth(date, lang);
  if (view === 'day') return `${dayNumber(date)} ${month(date, 'long')} ${year}`;
  const [first, last] = [week[0], week[6]];
  return first.slice(0, 7) === last.slice(0, 7)
    ? `${dayNumber(first)} – ${dayNumber(last)} ${month(last, 'long')}`
    : `${dayNumber(first)} ${month(first, 'short')} – ${dayNumber(last)} ${month(last, 'short')}`;
}

/** What the customer took and what it costs, by day, week or month */
export function MealCalendar({ today }: { today: string }) {
  const { currentUser, settings, t } = useApp();
  const [view, setView] = useState<CalendarView>('month');
  const [date, setDate] = useState(today);
  const loaded = useLiveQuery(
    async () => {
      const byDate = await loadMealCalendar(currentUser);
      return { meals: byDate, bills: await loadCalendarBills(currentUser, byDate) };
    },
    [currentUser.id, currentUser.roomId, currentUser.memberId]
  );
  const meals = loaded?.meals ?? NO_MEALS;
  const bills = loaded?.bills ?? NO_BILLS;
  const [heldBillId, setHeldBillId] = useState<string | null>(null);
  const heldBill = view === 'month' ? bills.find((b) => b.id === heldBillId) : undefined;
  const hold = useHold();

  const week = weekDates(date, settings.weekStartDay);
  const shown = view === 'day' ? [date] : view === 'week' ? week : monthDates(date);
  // A bill can also have days outside this month
  const { total, days } = heldBill
    ? sumDays(heldBill.meals, [...heldBill.meals.keys()])
    : sumDays(meals, shown);
  const hasBilledDay = shown.some((day) => bills.some((b) => b.meals.has(day)));
  const openDay = (day: string) => {
    setDate(day);
    setView('day');
  };
  const props = { date, today, meals, onOpen: openDay };

  return (
    <section
      aria-label={t.simple.calendar}
      {...hold.area}
      onClick={() => setHeldBillId(null)}
      className="h-full overflow-y-auto overscroll-contain"
    >
      <div className="min-h-full max-w-2xl mx-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-3">
        <div className="grid grid-cols-3 gap-1 p-1 bg-turmeric rounded-[18px]">
          {VIEWS.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={view === item}
              onClick={() => setView(item)}
              className={`min-h-13 rounded-[14px] text-[1.0625rem] font-semibold ${
                view === item ? 'bg-terracotta text-white' : 'text-terracotta-dark'
              }`}
            >
              <Bi text={(x) => x.simple[item]} smallClass="text-inherit" />
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <StepButton label={t.simple.earlier} onClick={() => setDate(stepDate(date, view, -1))}>
            <ChevronLeft className="w-6 h-6" aria-hidden="true" />
          </StepButton>
          <h2 aria-live="polite" className="text-center text-[1.3125rem] font-bold">
            <Bi text={(_, lang) => titleText(view, date, week, lang)} />
          </h2>
          <StepButton label={t.simple.later} onClick={() => setDate(stepDate(date, view, 1))}>
            <ChevronRight className="w-6 h-6" aria-hidden="true" />
          </StepButton>
        </div>

        {view === 'month' && (
          <MonthView
            {...props}
            onOpen={heldBill ? () => setHeldBillId(null) : openDay}
            bills={bills}
            heldBill={heldBill}
            onPress={(e, bill) => hold.start(e, () => setHeldBillId(bill.id))}
          />
        )}
        {view === 'week' && <WeekView {...props} week={week} />}
        {view === 'day' && <DayView {...props} week={week} />}

        {view === 'month' && hasBilledDay && (
          <p className="text-center text-base text-soft-ink">
            {heldBill ? t.simple.tapToGoBack : t.simple.holdForBill}
          </p>
        )}

        <div className="flex gap-2">
          <div
            aria-live="polite"
            className="flex-1 min-w-0 min-h-18 px-4 rounded-[20px] bg-turmeric text-terracotta-dark flex items-center justify-between gap-2"
          >
            <div className="text-[1.0625rem] font-semibold">
              <Bi
                text={(x) =>
                  view === 'day'
                    ? x.simple.dayTotal
                    : heldBill
                      ? x.simple.mealsInBill
                      : `${x.simple.total} · ${days} ${days === 1 ? x.simple.oneDay : x.simple.manyDays}`
                }
                smallClass="text-inherit"
              />
            </div>
            <strong className="text-[1.75rem] leading-tight tabular-nums whitespace-nowrap">
              {loaded && formatCurrency(total)}
            </strong>
          </div>
          <button
            type="button"
            onClick={() => setDate(today)}
            className="w-18 min-h-18 shrink-0 rounded-[20px] bg-white border border-line text-[1.0625rem] font-semibold text-terracotta-dark"
          >
            <Bi text={(x) => x.simple.today} />
          </button>
        </div>
      </div>
    </section>
  );
}

function StepButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="w-12 h-12 shrink-0 rounded-2xl bg-white border border-line text-terracotta-dark flex items-center justify-center"
    >
      {children}
    </button>
  );
}

interface ViewProps {
  /** The chosen day */
  date: string;
  today: string;
  meals: MealsByDate;
  onOpen: (date: string) => void;
}

/** The price to show with a date, empty when nothing was taken */
function priceOf(meals: MealsByDate, date: string): string {
  const { total, days } = sumDays(meals, [date]);
  return days > 0 ? formatCurrency(total) : '';
}

function useDayLabel(meals: MealsByDate) {
  const { lang } = useApp();
  return (date: string) =>
    [datePart(date, lang, { weekday: 'long' }), formatDisplayDate(date, lang), priceOf(meals, date)]
      .filter(Boolean)
      .join(', ');
}

function MonthView({
  date,
  today,
  meals,
  onOpen,
  bills,
  heldBill,
  onPress,
}: ViewProps & {
  bills: CalendarBill[];
  /** While set, only the days of this bill are clear */
  heldBill?: CalendarBill;
  onPress: (e: PointerEvent, bill: CalendarBill) => void;
}) {
  const { settings, t } = useApp();
  const label = useDayLabel(meals);
  const grid = monthGrid(date, settings.weekStartDay);
  // A day goes to its newest bill. While one is held, all its days show, also of other months.
  const billOfDay = new Map<string, CalendarBill>();
  for (const bill of heldBill ? [heldBill] : bills) {
    const days = heldBill ? grid : grid.filter((day) => day.slice(0, 7) === date.slice(0, 7));
    for (const day of daysOfBill(bill, meals, days)) {
      const other = billOfDay.get(day);
      if (!other || (!other.meals.has(day) && bill.meals.has(day))) billOfDay.set(day, bill);
    }
  }
  const borders = [...new Set(billOfDay.values())].map(
    (bill) => new Set(grid.flatMap((day, i) => (billOfDay.get(day) === bill ? [i] : [])))
  );
  return (
    <div className="flex-1 flex flex-col gap-px bg-line border border-line rounded-[20px] overflow-hidden">
      <div className="grid grid-cols-7 bg-turmeric text-terracotta-dark">
        {grid.slice(0, 7).map((day) => (
          <div key={day} className="py-1.5 text-center text-[0.9375rem] font-semibold">
            <Bi
              text={(_, lang) => datePart(day, lang, { weekday: 'short' })}
              smallClass="text-inherit"
            />
          </div>
        ))}
      </div>
      <div className="relative flex-1 grid grid-cols-7 auto-rows-[minmax(4rem,1fr)] gap-px">
        {grid.map((day) => {
          const isInside = day.slice(0, 7) === date.slice(0, 7);
          const bill = billOfDay.get(day);
          const isHeld = heldBill && bill;
          const look = heldBill && !isHeld ? 'blur-[3px] opacity-40' : '';
          const price = isHeld
            ? priceOf(heldBill.meals, day)
            : isInside && priceOf(meals, day);
          return (
            <button
              key={day}
              type="button"
              aria-label={bill?.meals.has(day) ? `${label(day)}, ${t.simple.inBill}` : label(day)}
              aria-current={day === today ? 'date' : undefined}
              data-bill={bill?.id}
              onPointerDown={bill && ((e) => onPress(e, bill))}
              onClick={() => onOpen(day)}
              className={`min-w-0 pt-1 flex flex-col items-center gap-0.5 transition-[filter,opacity] duration-300 focus-visible:-outline-offset-3 ${look} ${
                day === date ? 'bg-turmeric' : isInside ? 'bg-white' : 'bg-cream'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-full flex items-center justify-center text-[1.1875rem] leading-none ${
                  day === today
                    ? 'bg-terracotta text-white font-bold'
                    : isInside
                      ? 'font-semibold'
                      : 'text-soft-ink'
                }`}
              >
                {dayNumber(day)}
              </span>
              <span
                className={`leading-tight tracking-tight text-terracotta-dark ${
                  isHeld ? 'text-base sm:text-xl font-bold' : 'text-sm font-semibold'
                }`}
              >
                {price}
              </span>
            </button>
          );
        })}
        <BillBorders bills={borders} rows={grid.length / 7} />
      </div>
    </div>
  );
}

function WeekView({ date, today, meals, onOpen, week }: ViewProps & { week: string[] }) {
  const label = useDayLabel(meals);
  return (
    <div className="flex-1 grid auto-rows-[minmax(4rem,1fr)] gap-px bg-line border border-line rounded-[20px] overflow-hidden">
      {week.map((day) => (
        <button
          key={day}
          type="button"
          aria-label={label(day)}
          aria-current={day === today ? 'date' : undefined}
          onClick={() => onOpen(day)}
          className={`px-4 flex items-center gap-4 text-left focus-visible:-outline-offset-3 ${
            day === date ? 'bg-turmeric' : 'bg-white'
          }`}
        >
          <span
            className={`w-12 h-12 shrink-0 rounded-full flex items-center justify-center text-2xl font-bold ${
              day === today ? 'bg-terracotta text-white' : ''
            }`}
          >
            {dayNumber(day)}
          </span>
          <span className="flex-1 text-lg font-semibold">
            <Bi text={(_, lang) => datePart(day, lang, { weekday: 'long' })} />
          </span>
          <span className="text-[1.375rem] font-bold tabular-nums text-terracotta-dark">
            {priceOf(meals, day)}
          </span>
          <ChevronRight className="w-5 h-5 shrink-0 text-soft-ink" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

function DayView({ date, today, meals, onOpen, week }: ViewProps & { week: string[] }) {
  const { settings, lang, t } = useApp();
  const label = useDayLabel(meals);
  const taken = meals.get(date) ?? [];
  // A meal Masi has since switched off still belongs to its day
  const mealTypes = MEAL_ORDER.filter(
    (type) => settings.activeMealTypes.includes(type) || taken.some((m) => m.entry.mealType === type)
  );
  return (
    <>
      <div className="grid grid-cols-7 gap-1">
        {week.map((day) => (
          <button
            key={day}
            type="button"
            aria-label={label(day)}
            aria-pressed={day === date}
            aria-current={day === today ? 'date' : undefined}
            onClick={() => onOpen(day)}
            className={`min-w-0 min-h-17 rounded-2xl flex flex-col items-center justify-center gap-1 ${
              day === date ? 'bg-terracotta text-white' : day === today ? 'bg-turmeric' : ''
            }`}
          >
            <span className="text-sm leading-tight">{datePart(day, lang, { weekday: 'short' })}</span>
            <span className="text-xl leading-tight font-bold">{dayNumber(day)}</span>
          </button>
        ))}
      </div>
      <div className="flex-1 soft-card overflow-hidden flex flex-col">
        <div className="px-4 py-2 bg-terracotta text-white flex items-center justify-center gap-4">
          <span className="text-7xl leading-[1.1] font-bold tracking-tighter">{dayNumber(date)}</span>
          <span className="text-[1.625rem] font-bold">
            <Bi
              text={(_, language) => datePart(date, language, { weekday: 'long' })}
              smallClass="text-inherit text-[1.0625rem]"
            />
          </span>
        </div>
        <ul className="flex-1 grid auto-rows-[minmax(4.5rem,1fr)] divide-y divide-line">
          {mealTypes.map((type) => {
            const ofType = taken.filter((m) => m.entry.mealType === type);
            return (
              <li key={type} className="px-4 py-2 flex items-center justify-between gap-3">
                <span className="text-lg font-semibold">
                  <Bi text={(x) => x.meals[type]} />
                </span>
                <span className="text-right">
                  {ofType.map((meal) => (
                    <span key={meal.entry.id} className="block">
                      <MealPrice meal={meal} />
                      {meal.entry.status !== 'approved' && (
                        <span className="block text-base text-terracotta-dark">
                          {t.simple.masiWillCheck}
                        </span>
                      )}
                    </span>
                  ))}
                  {ofType.length === 0 && (
                    <span className="text-base text-soft-ink">{emptyText(date, today, t)}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

function emptyText(date: string, today: string, t: Texts): string {
  if (date > today) return '';
  return date === today ? t.simple.notEntered : t.simple.notTaken;
}

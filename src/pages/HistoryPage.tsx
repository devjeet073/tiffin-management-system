import { useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ChevronLeft,
  CookingPot,
  IndianRupee,
  ReceiptText,
  Scale,
  type LucideIcon,
} from 'lucide-react';
import { ActionButton } from '../components/ActionButton';
import { Bi } from '../components/Bi';
import { BillSheet } from '../components/BillSheet';
import { MealPrice } from '../components/MealPrice';
import { MistakeButton } from '../components/MistakeButton';
import { PaymentAnswer } from '../components/PaymentAnswer';
import { useApp } from '../context/useApp';
import { useMistake } from '../hooks/useMistake';
import type { getT } from '../i18n/translations';
import {
  groupHistory,
  loadHistory,
  type HistoryItem,
  type HistoryMonth,
} from '../repositories/customerHistory';
import type { Bill, MealEntry } from '../types/domain';
import { formatCurrency, formatMonth, formatShortDate } from '../utils/dateUtils';

type Filter = 'all' | 'meals' | 'bills' | 'money';
type Texts = ReturnType<typeof getT>;

const FILTERS: { key: Filter; text: (x: Texts) => string; kinds: HistoryItem['kind'][] }[] = [
  { key: 'all', text: (x) => x.simple.all, kinds: ['meal', 'bill', 'payment', 'change'] },
  { key: 'meals', text: (x) => x.simple.mealsWord, kinds: ['meal'] },
  { key: 'bills', text: (x) => x.simple.bills, kinds: ['bill'] },
  { key: 'money', text: (x) => x.simple.money, kinds: ['payment', 'change'] },
];
const MONTHS_AT_ONCE = 2;

/** Every meal, bill and payment of the customer's room, month by month */
export function HistoryPage({ onBack }: { onBack: () => void }) {
  const { currentUser, t } = useApp();
  const [filter, setFilter] = useState<Filter>('all');
  const [shown, setShown] = useState(MONTHS_AT_ONCE);
  const [openBill, setOpenBill] = useState<Bill | null>(null);
  const { onMistake, mistakeDialog } = useMistake();
  const items = useLiveQuery(
    () => loadHistory(currentUser),
    [currentUser.id, currentUser.roomId, currentUser.memberId]
  );
  const months = useMemo(() => {
    const kinds = FILTERS.find((f) => f.key === filter)!.kinds;
    return groupHistory((items ?? []).filter((item) => kinds.includes(item.kind)));
  }, [items, filter]);

  if (items === undefined) return null;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.simple.back}
          className="w-12 h-12 shrink-0 rounded-2xl glass-btn-light flex items-center justify-center"
        >
          <ChevronLeft className="w-6 h-6" aria-hidden="true" />
        </button>
        <h1 className="text-2xl font-bold">
          <Bi text={(x) => x.simple.allHistory} />
        </h1>
      </div>

      <div className="grid grid-cols-4 gap-1 p-1 bg-turmeric rounded-[18px]">
        {FILTERS.map(({ key, text }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => {
              setFilter(key);
              setShown(MONTHS_AT_ONCE);
            }}
            className={`min-w-0 min-h-13 rounded-[14px] text-[1.0625rem] font-semibold ${
              filter === key ? 'bg-terracotta text-white' : 'text-terracotta-dark'
            }`}
          >
            <Bi text={text} smallClass="text-inherit" />
          </button>
        ))}
      </div>

      {months.length === 0 && (
        <div className="soft-card p-6 text-center text-lg font-semibold">
          <Bi text={(x) => x.simple.nothingYet} />
        </div>
      )}
      {months.slice(0, shown).map((month) => (
        <Month key={month.month} month={month} onOpenBill={setOpenBill} onMistake={onMistake} />
      ))}
      {months.length > shown && (
        <ActionButton
          look="light"
          text={(x) => x.simple.showMore}
          onClick={() => setShown((n) => n + MONTHS_AT_ONCE)}
        />
      )}
      {mistakeDialog}
      {openBill && <BillSheet bill={openBill} onClose={() => setOpenBill(null)} />}
    </div>
  );
}

interface Actions {
  onOpenBill: (bill: Bill) => void;
  onMistake?: (entry: MealEntry) => void;
}

function Month({ month, ...actions }: { month: HistoryMonth } & Actions) {
  const { lang, t } = useApp();
  const sums = [
    month.meals > 0 && `${t.simple.mealsWord} ${formatCurrency(month.meals)}`,
    month.paid > 0 && `${t.simple.paid} ${formatCurrency(month.paid)}`,
  ].filter(Boolean);
  return (
    <section className="soft-card overflow-hidden">
      <header className="bg-turmeric text-terracotta-dark px-4 py-3">
        <h2 className="text-xl font-bold">
          <Bi
            text={(_, language) => formatMonth(`${month.month}-01`, language)}
            smallClass="text-inherit"
          />
        </h2>
        {sums.length > 0 && <p className="text-base font-semibold mt-0.5">{sums.join(' · ')}</p>}
      </header>
      {month.days.map((day) => (
        <div key={day.date} className="border-t border-line px-4 pt-3 pb-1">
          <h3 className="text-base font-semibold text-soft-ink">{formatShortDate(day.date, lang)}</h3>
          <ul className="divide-y divide-line">
            {day.items.map((item) => (
              <li key={item.id}>
                <Item item={item} {...actions} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function Item({ item, onOpenBill, onMistake }: { item: HistoryItem } & Actions) {
  const { t } = useApp();
  switch (item.kind) {
    case 'meal': {
      const { entry } = item.meal;
      return (
        <>
          <Row icon={CookingPot} title={(x) => x.meals[entry.mealType]}>
            <MealPrice meal={item.meal} />
          </Row>
          <MistakeButton meal={item.meal} onMistake={onMistake} />
        </>
      );
    }
    case 'bill':
      return (
        <button type="button" onClick={() => onOpenBill(item.bill)} className="w-full text-left">
          <Row icon={ReceiptText} title={(x) => x.simple.bill}>
            <Amount amount={formatCurrency(item.bill.totalPayable)} />
            <span className="block text-base font-semibold text-right text-terracotta underline underline-offset-4">
              {t.simple.seeBill}
            </span>
          </Row>
        </button>
      );
    case 'payment':
      return (
        <Row
          icon={IndianRupee}
          title={(x) => `${x.simple.payment} · ${x.simple[item.payment.method]}`}
        >
          <Amount amount={formatCurrency(item.payment.amount)} />
          <PaymentAnswer status={item.payment.status} />
        </Row>
      );
    case 'change':
      return (
        <Row
          icon={Scale}
          title={(x) => (item.amount < 0 ? x.simple.masiTookOff : x.simple.masiAdded)}
        >
          <Amount amount={`${item.amount < 0 ? '−' : '+'}${formatCurrency(Math.abs(item.amount))}`} />
        </Row>
      );
  }
}

function Row({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: (x: Texts) => string;
  children: ReactNode;
}) {
  return (
    <span className="flex items-center gap-3 py-2.5">
      <span className="w-11 h-11 rounded-2xl bg-turmeric text-terracotta-dark flex items-center justify-center shrink-0">
        <Icon className="w-5 h-5" aria-hidden="true" />
      </span>
      <span className="flex-1 min-w-0 text-lg font-semibold">
        <Bi text={title} />
      </span>
      <span className="shrink-0 max-w-[50%]">{children}</span>
    </span>
  );
}

function Amount({ amount }: { amount: string }) {
  return (
    <strong className="block text-right text-2xl leading-snug tabular-nums text-terracotta-dark">
      {amount}
    </strong>
  );
}

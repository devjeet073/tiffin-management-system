import { useCallback, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coffee,
  CookingPot,
  Copy,
  Languages,
  LogOut,
  RefreshCw,
  Soup,
  UserRound,
} from 'lucide-react';
import { ActionButton } from '../components/ActionButton';
import { Bi } from '../components/Bi';
import { BillDetails } from '../components/BillDetails';
import { MenuGroup, MenuItem } from '../components/Menu';
import { MistakeSheet } from '../components/MistakeSheet';
import { DoneNotice, type SimpleTextKey } from '../components/Notice';
import { PaymentForm } from '../components/PaymentForm';
import { PushMenuItem } from '../components/PushSwitch';
import { Sheet } from '../components/Sheet';
import { useApp } from '../context/useApp';
import { useToday } from '../hooks/useToday';
import { owedParts } from '../i18n/moneyText';
import { mealLabel, unitLabel, type getT } from '../i18n/translations';
import {
  loadCustomerHome,
  loadSplitPeople,
  reportPayment,
  type CustomerHome,
  type CustomerMeal,
} from '../repositories/customerHome';
import type { Bill, LanguageCode, MealEntry, MemberAllocation, Payment } from '../types/domain';
import { formatCurrency, formatDisplayDate } from '../utils/dateUtils';

const MEAL_ICONS = { breakfast: Coffee, lunch: Soup, dinner: CookingPot };
const PAGE_SIZE = 20;

type Texts = ReturnType<typeof getT>;
type Open =
  | { kind: 'pay' }
  | { kind: 'mistake'; entry: MealEntry; people: MemberAllocation[] }
  | { kind: 'bill'; bill: Bill };

export function CustomerPage({
  unreadCount,
  onOpenMessages,
  onOpenProfile,
}: {
  unreadCount: number;
  onOpenMessages: () => void;
  onOpenProfile: () => void;
}) {
  const { currentUser, settings, lang, setLanguage, signOut, syncNow, isSyncing, syncError, cloudSession } =
    useApp();
  const today = useToday();
  const mealTypes = settings.activeMealTypes;
  const home = useLiveQuery(
    () => loadCustomerHome(currentUser, mealTypes, today),
    [currentUser.id, currentUser.roomId, currentUser.memberId, mealTypes.join(), today]
  );
  const [open, setOpen] = useState<Open | null>(null);
  const [done, setDone] = useState<SimpleTextKey | null>(null);
  const hideDone = useCallback(() => setDone(null), []);
  const canReport = currentUser.role === 'customer';

  if (home === undefined) return null;
  const close = () => setOpen(null);
  const finish = () => {
    close();
    setDone('sentToMasi');
  };
  const openMistake = canReport
    ? async (entry: MealEntry) => {
        const people = entry.entryMode === 'detailed' ? await loadSplitPeople(entry) : [];
        setOpen({ kind: 'mistake', entry, people });
      }
    : undefined;

  return (
    <div className="space-y-4">
      {home === null ? (
        <div className="soft-card p-6 text-center text-lg font-semibold">
          <Bi text={(x) => x.simple.noRoomYet} />
        </div>
      ) : (
        <>
          <TodayCard home={home} today={today} onMistake={openMistake} />
          <OwedCard home={home} onPay={canReport ? () => setOpen({ kind: 'pay' }) : undefined} />
          <History
            home={home}
            onMistake={openMistake}
            onOpenBill={(bill) => setOpen({ kind: 'bill', bill })}
          />
        </>
      )}

      <MenuGroup>
        <MenuItem icon={Bell} text={(x) => x.simple.messages} onClick={onOpenMessages}>
          {unreadCount > 0 && (
            <span className="min-w-7 h-7 px-2 rounded-full bg-terracotta text-white text-base font-bold flex items-center justify-center">
              {unreadCount}
            </span>
          )}
        </MenuItem>
        <PushMenuItem />
        <MenuItem icon={UserRound} text={(x) => x.simple.profile} onClick={onOpenProfile} />
        <MenuItem
          icon={Languages}
          text={(x) => x.simple.language}
          onClick={() => void setLanguage(lang === 'en' ? 'gu' : 'en')}
          isOn={lang === 'en'}
        />
        {cloudSession && (
          <MenuItem
            icon={RefreshCw}
            text={(x) =>
              isSyncing ? x.simple.syncing : syncError ? x.simple.syncProblem : x.simple.syncNow
            }
            onClick={() => void syncNow()}
          />
        )}
        <MenuItem icon={LogOut} text={(x) => x.simple.signOut} onClick={() => void signOut()} />
      </MenuGroup>

      {open?.kind === 'mistake' && (
        <MistakeSheet entry={open.entry} people={open.people} onClose={close} onDone={finish} />
      )}
      {open?.kind === 'pay' && home && <PaySheet home={home} onClose={close} onDone={finish} />}
      {open?.kind === 'bill' && (
        <Sheet
          title={
            <>
              <Bi text={(x) => x.simple.bill} />
              <span className="block text-base font-normal text-soft-ink">{open.bill.billNumber}</span>
            </>
          }
          onClose={close}
        >
          <BillDetails bill={{ ...open.bill, net: open.bill.totalPayable }} />
        </Sheet>
      )}
      <DoneNotice textKey={done} onHide={hideDone} />
    </div>
  );
}

function TodayCard({
  home,
  today,
  onMistake,
}: {
  home: CustomerHome;
  today: string;
  onMistake?: (entry: MealEntry) => void;
}) {
  const { lang, t } = useApp();
  return (
    <section className="soft-card overflow-hidden">
      <h1 className="bg-terracotta text-white px-4 py-3 text-2xl font-bold">
        <Bi text={(x) => x.simple.today} smallClass="text-white text-base" />
        <span className="block text-base font-normal">{formatDisplayDate(today, lang)}</span>
      </h1>
      <ul className="divide-y divide-line">
        {home.today.map(({ mealType, meals }) => {
          const Icon = MEAL_ICONS[mealType];
          return (
            <li key={mealType} className="px-4 py-3">
              <div className="flex items-start gap-3">
                <span className="w-12 h-12 rounded-2xl bg-turmeric text-terracotta-dark flex items-center justify-center shrink-0">
                  <Icon className="w-6 h-6" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0 min-h-12 flex items-center text-lg font-semibold">
                  <Bi text={(x) => x.meals[mealType]} />
                </span>
                {meals.length === 0 && (
                  <span className="min-h-12 flex items-center text-base text-soft-ink text-right">
                    {t.simple.notEntered}
                  </span>
                )}
                {meals.length > 0 && (
                  <span className="text-right">
                    {meals.map((meal) => (
                      <MealNumber key={meal.entry.id} meal={meal} />
                    ))}
                  </span>
                )}
              </div>
              {meals.map((meal) => (
                <MistakeButton key={meal.entry.id} meal={meal} onMistake={onMistake} />
              ))}
            </li>
          );
        })}
      </ul>
      {home.lastMistake && <MistakeAnswer mistake={home.lastMistake} />}
    </section>
  );
}

function MealNumber({ meal }: { meal: CustomerMeal }) {
  const { lang } = useApp();
  return (
    <span className="block">
      <strong className="text-[28px] leading-none tabular-nums">{meal.quantity}</strong>{' '}
      <span className="text-base">{unitLabel(meal.entry.billingUnit, lang)}</span>
    </span>
  );
}

/** Below a meal: ask for a change, or that Masi still has to look at it */
function MistakeButton({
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

function MistakeAnswer({ mistake }: { mistake: NonNullable<CustomerHome['lastMistake']> }) {
  const { request, entry } = mistake;
  if (request.status === 'pending') return null;
  // The room's total says little to people who each have their own number
  const isSplit = entry.entryMode === 'detailed';
  const result = (x: Texts) => {
    if (request.status === 'rejected') {
      return isSplit ? x.simple.masiNoChange : `${x.simple.masiKept} ${request.originalTotalQuantity}`;
    }
    if (request.type === 'cancellation') return x.simple.masiRemoved;
    return isSplit
      ? x.simple.masiChangedIt
      : `${x.simple.masiChanged} ${request.requestedTotalQuantity}`;
  };
  const text = (x: Texts, language: LanguageCode) =>
    `${mealLabel(entry.mealType, language)}, ${formatDisplayDate(entry.mealDate, language)}: ${result(x)}`;
  return <Answer isGood={request.status === 'approved'} text={text} />;
}

function Answer({
  isGood,
  text,
}: {
  isGood: boolean;
  text: (x: Texts, lang: LanguageCode) => string;
}) {
  return (
    <div
      className={`px-4 py-3 text-base font-semibold ${isGood ? 'bg-leaf-tint text-leaf' : 'bg-rose-50 text-rose-800'}`}
    >
      <Bi text={text} smallClass="text-inherit" />
    </div>
  );
}

function OwedCard({ home, onPay }: { home: CustomerHome; onPay?: () => void }) {
  const { t } = useApp();
  const { money, lastReport } = home;
  const { owed, reported } = money;
  const parts = owedParts(money, t);
  return (
    <section className="soft-card overflow-hidden">
      <div className="p-4 space-y-3">
        <div>
          <h2 className="text-lg font-semibold">
            <Bi
              text={(x) =>
                owed > 0 ? x.simple.youOwe : owed < 0 ? x.simple.inAdvance : x.simple.paidUp
              }
            />
          </h2>
          <p
            className={`text-4xl font-bold tabular-nums mt-1 flex items-center gap-2 ${owed > 0 ? '' : 'text-leaf'}`}
          >
            {formatCurrency(Math.abs(owed))}
            {owed === 0 && <CheckCircle2 className="w-8 h-8" aria-hidden="true" />}
          </p>
          {parts && <p className="text-base text-soft-ink mt-1">{parts}</p>}
        </div>
        {reported.map((payment) => (
          <div key={payment.id} className="rounded-2xl bg-turmeric p-3 flex items-center gap-3">
            <Clock className="w-6 h-6 shrink-0 text-terracotta-dark" aria-hidden="true" />
            <div className="text-base font-semibold">
              <Bi
                text={(x) => `${paymentText(payment, x)}: ${x.simple.masiWillCheck}`}
                smallClass="text-inherit"
              />
            </div>
          </div>
        ))}
        {onPay && reported.length === 0 && (
          <ActionButton
            look={owed > 0 ? 'main' : 'light'}
            text={(x) => x.simple.iHavePaid}
            onClick={onPay}
          />
        )}
      </div>
      {lastReport && lastReport.status !== 'pending' && (
        <Answer
          isGood={lastReport.status === 'verified'}
          text={(x, language) =>
            `${paymentText(lastReport, x)}, ${formatDisplayDate(lastReport.paymentDate, language)}: ${
              lastReport.status === 'verified' ? x.simple.masiGotIt : x.simple.masiDidNotGet
            }`
          }
        />
      )}
    </section>
  );
}

function paymentText(payment: Payment, x: Texts): string {
  return `${formatCurrency(payment.amount)} ${x.simple[payment.method]}`;
}

function PaySheet({
  home,
  onClose,
  onDone,
}: {
  home: CustomerHome;
  onClose: () => void;
  onDone: () => void;
}) {
  const { currentUser, settings, t } = useApp();
  const [isCopied, setIsCopied] = useState(false);
  const { money } = home;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(settings.upiId);
      setIsCopied(true);
    } catch {
      // Not allowed here; the ID can still be selected by hand
    }
  };
  return (
    <Sheet title={<Bi text={(x) => x.simple.iHavePaid} />} onClose={onClose}>
      {settings.upiId && (
        <div className="rounded-2xl bg-turmeric p-3 pl-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-base">{t.simple.masiUpi}</p>
            <p className="text-lg font-bold break-all select-text">{settings.upiId}</p>
          </div>
          <button
            type="button"
            onClick={() => void copy()}
            className="min-h-11 px-3 rounded-2xl bg-white border border-line text-base font-semibold inline-flex items-center gap-1.5 shrink-0"
          >
            <Copy className="w-5 h-5" aria-hidden="true" />
            {isCopied ? t.simple.copied : t.simple.copy}
          </button>
        </div>
      )}
      <PaymentForm
        owed={money.owed}
        startMethod={settings.upiId ? 'upi' : 'cash'}
        withReference
        buttonText={(x) => x.simple.tellMasi}
        onSave={(amount, method, reference) =>
          reportPayment(money.room.id, { amount, method, reference }, currentUser)
        }
        onDone={onDone}
      />
    </Sheet>
  );
}

function History({
  home,
  onMistake,
  onOpenBill,
}: {
  home: CustomerHome;
  onMistake?: (entry: MealEntry) => void;
  onOpenBill: (bill: Bill) => void;
}) {
  const { lang, t } = useApp();
  return (
    <div className="soft-card overflow-hidden divide-y divide-line">
      <Folded title={(x) => x.simple.earlierMeals} items={home.earlier}>
        {(meal) => (
          <li key={meal.entry.id} className="py-2.5">
            <div className="flex items-center justify-between gap-3">
              <span>
                <span className="block text-lg font-semibold">
                  {mealLabel(meal.entry.mealType, lang)}
                </span>
                <span className="block text-base text-soft-ink">
                  {formatDisplayDate(meal.entry.mealDate, lang)}
                </span>
              </span>
              <MealNumber meal={meal} />
            </div>
            <MistakeButton meal={meal} onMistake={onMistake} />
          </li>
        )}
      </Folded>
      <Folded title={(x) => x.simple.bills} items={home.bills}>
        {(bill) => (
          <li key={bill.id}>
            <button
              type="button"
              onClick={() => onOpenBill(bill)}
              className="w-full min-h-14 py-2.5 flex items-center justify-between gap-3 text-left"
            >
              <span className="text-base">
                {formatDisplayDate(bill.periodStart, lang)} – {formatDisplayDate(bill.periodEnd, lang)}
                <span className="block font-semibold text-terracotta">{t.simple.seeBill}</span>
              </span>
              <strong className="text-xl tabular-nums shrink-0">
                {formatCurrency(bill.totalPayable)}
              </strong>
            </button>
          </li>
        )}
      </Folded>
      <Folded title={(x) => x.simple.payments} items={home.payments}>
        {(payment) => (
          <li key={payment.id} className="py-2.5 flex items-center justify-between gap-3">
            <span>
              <span className="block text-lg font-semibold">{paymentText(payment, t)}</span>
              <span className="block text-base text-soft-ink">
                {formatDisplayDate(payment.paymentDate, lang)}
              </span>
            </span>
            <span
              className={`text-base font-semibold text-right ${
                payment.status === 'verified'
                  ? 'text-leaf'
                  : payment.status === 'rejected'
                    ? 'text-rose-800'
                    : 'text-terracotta-dark'
              }`}
            >
              {payment.status === 'verified'
                ? t.simple.masiGotIt
                : payment.status === 'rejected'
                  ? t.simple.masiDidNotGet
                  : t.simple.masiWillCheck}
            </span>
          </li>
        )}
      </Folded>
    </div>
  );
}

/** A list that starts closed and grows a page at a time */
function Folded<T>({
  title,
  items,
  children,
}: {
  title: (t: Texts) => string;
  items: T[];
  children: (item: T) => ReactNode;
}) {
  const [shown, setShown] = useState(PAGE_SIZE);
  return (
    <details className="group">
      <summary className="min-h-16 px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <span className="text-lg font-semibold">
          <Bi text={title} />
        </span>
        <ChevronDown
          className="w-6 h-6 text-soft-ink shrink-0 group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="px-4 pb-3">
        {items.length === 0 ? (
          <div className="py-2 text-base text-soft-ink">
            <Bi text={(x) => x.simple.nothingYet} />
          </div>
        ) : (
          <ul className="divide-y divide-line">{items.slice(0, shown).map(children)}</ul>
        )}
        {items.length > shown && (
          <ActionButton
            look="light"
            text={(x) => x.simple.showMore}
            onClick={() => setShown((n) => n + PAGE_SIZE)}
          />
        )}
      </div>
    </details>
  );
}

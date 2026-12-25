import { useCallback, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bell,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coffee,
  CookingPot,
  Copy,
  History as HistoryIcon,
  Languages,
  LogOut,
  RefreshCw,
  Soup,
  UserRound,
} from 'lucide-react';
import { ActionButton } from '../components/ActionButton';
import { Bi } from '../components/Bi';
import { MenuGroup, MenuItem } from '../components/Menu';
import { OwedSheet } from '../components/OwedSheet';
import { WhichDaysButton } from '../components/WhichDaysButton';
import { MistakeButton } from '../components/MistakeButton';
import { DoneNotice, type SimpleTextKey } from '../components/Notice';
import { PaymentForm } from '../components/PaymentForm';
import { PushMenuItem } from '../components/PushSwitch';
import { Sheet } from '../components/Sheet';
import { TextSizeItem } from '../components/TextSizeItem';
import { useApp } from '../context/useApp';
import { useMistake } from '../hooks/useMistake';
import { useToday } from '../hooks/useToday';
import { owedParts } from '../i18n/moneyText';
import { mealLabel, unitLabel, type getT } from '../i18n/translations';
import {
  loadCustomerHome,
  reportPayment,
  type CustomerHome,
  type CustomerMeal,
} from '../repositories/customerHome';
import type { LanguageCode, MealEntry, Payment } from '../types/domain';
import { formatCurrency, formatDisplayDate } from '../utils/dateUtils';

const MEAL_ICONS = { breakfast: Coffee, lunch: Soup, dinner: CookingPot };

type Texts = ReturnType<typeof getT>;
export function CustomerPage({
  unreadCount,
  onOpenHistory,
  onOpenMessages,
  onOpenProfile,
}: {
  unreadCount: number;
  onOpenHistory: () => void;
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
  const isCustomer = currentUser.role === 'customer';
  const [isPaying, setIsPaying] = useState(false);
  const [isShowingDays, setIsShowingDays] = useState(false);
  const { onMistake, mistakeDialog } = useMistake();
  const [done, setDone] = useState<SimpleTextKey | null>(null);
  const hideDone = useCallback(() => setDone(null), []);

  if (home === undefined) return null;
  return (
    <div className="space-y-4">
      {home === null ? (
        <div className="soft-card p-6 text-center text-lg font-semibold">
          <Bi text={(x) => x.simple.noRoomYet} />
        </div>
      ) : (
        <>
          <TodayCard home={home} today={today} onMistake={onMistake} />
          <OwedCard
            home={home}
            onPay={isCustomer ? () => setIsPaying(true) : undefined}
            onWhichDays={isCustomer ? () => setIsShowingDays(true) : undefined}
          />
          <button
            type="button"
            onClick={onOpenHistory}
            className="soft-card w-full min-h-16 px-4 py-2.5 flex items-center gap-3 text-left"
          >
            <HistoryIcon className="w-6 h-6 shrink-0 text-terracotta" aria-hidden="true" />
            <span className="flex-1 text-lg font-semibold">
              <Bi text={(x) => x.simple.allHistory} />
            </span>
            <ChevronRight className="w-6 h-6 text-soft-ink shrink-0" aria-hidden="true" />
          </button>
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
        <TextSizeItem />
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

      {isPaying && home && (
        <PaySheet
          home={home}
          onClose={() => setIsPaying(false)}
          onDone={() => {
            setIsPaying(false);
            setDone('sentToMasi');
          }}
        />
      )}
      {isShowingDays && home && (
        <OwedSheet room={home.money.room} onClose={() => setIsShowingDays(false)} />
      )}
      {mistakeDialog}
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
      <strong className="text-[1.75rem] leading-none tabular-nums">{meal.quantity}</strong>{' '}
      <span className="text-base">{unitLabel(meal.entry.billingUnit, lang)}</span>
    </span>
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

function OwedCard({
  home,
  onPay,
  onWhichDays,
}: {
  home: CustomerHome;
  onPay?: () => void;
  /** Missing for family members, who only see their own part of a shared meal */
  onWhichDays?: () => void;
}) {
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
        {onWhichDays && owed > 0 && <WhichDaysButton onClick={onWhichDays} />}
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

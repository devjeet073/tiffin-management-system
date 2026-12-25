import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ChevronLeft,
  House,
  IndianRupee,
  Menu,
  UtensilsCrossed,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { InstallNotice, UpdateNotice } from './components/AppNotices';
import { Bi } from './components/Bi';
import { ChangePinScreen } from './components/ChangePinScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { ProfileModal } from './components/ProfileModal';
import { CustomerTopBar } from './components/CustomerTopBar';
import { LanguageButton } from './components/LanguageButton';
import { PushNotice } from './components/PushSwitch';
import { AppProvider } from './context/AppContext';
import { useApp } from './context/useApp';
import { db } from './db/database';
import { hasOpenModal } from './hooks/useModalBackHandler';
import { useStaggerEntrance } from './hooks/useMotion';
import type { getT } from './i18n/translations';
import { BillingPage } from './pages/BillingPage';
import { HistoryPage } from './pages/HistoryPage';
import { CustomerPage } from './pages/CustomerPage';
import { MealsPage, type MealFocus } from './pages/MealsPage';
import { MoneyPage } from './pages/MoneyPage';
import { MorePage } from './pages/MorePage';
import { RoomsPage } from './pages/RoomsPage';
import { SetupPage, type SetupSection } from './pages/SetupPage';
import { TodayPage, type LeaveGuard } from './pages/TodayPage';
import { refreshPush } from './push';
import { keepDataOnPhone } from './pwa';
import type { MealType } from './types/domain';
import { formatShortDate, todayIso } from './utils/dateUtils';
import { useToday } from './hooks/useToday';

type ViewKey = 'home' | 'history' | 'today' | 'money' | 'more' | 'rooms' | 'meals' | 'billing' | 'settings';

const NARROW_VIEWS: ViewKey[] = ['home', 'history', 'today', 'money', 'more'];

interface NavItem {
  key: ViewKey;
  text: (t: ReturnType<typeof getT>) => string;
  icon: LucideIcon;
}

const ADMIN_NAV: NavItem[] = [
  { key: 'today', text: (t) => t.simple.today, icon: House },
  { key: 'money', text: (t) => t.simple.money, icon: IndianRupee },
  { key: 'more', text: (t) => t.simple.more, icon: Menu },
];

/** Customers and members have one page, so they need no tabs */
const CUSTOMER_NAV: NavItem[] = [];

function AppShell() {
  const { ready, isAuthenticated, cloudSession, currentUser } = useApp();

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-16 h-16 rounded-3xl bg-terracotta text-white flex items-center justify-center mx-auto">
            <UtensilsCrossed className="w-8 h-8" aria-hidden="true" />
          </div>
          <p className="text-lg font-semibold text-terracotta-dark">ટિફિન · Tiffin</p>
        </div>
      </div>
    );
  }
  if (!isAuthenticated) return <LoginScreen />;
  if (cloudSession?.mustChangePin) return <ChangePinScreen />;
  // A new key per person, so the next sign-in starts on that person's first page
  return <MainScreen key={currentUser.id} />;
}

interface RequestedMeal {
  mealType: MealType;
  date: string;
}

/** The meal a tapped reminder is about. The values come from outside, so they are checked. */
function readMeal(mealType: unknown, date: unknown): RequestedMeal | undefined {
  const isMeal = mealType === 'breakfast' || mealType === 'lunch' || mealType === 'dinner';
  const isDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= todayIso();
  return isMeal && isDate ? { mealType, date } : undefined;
}

/** What a tapped notification asks for, or the first page */
function readRequest(isAdmin: boolean): { view: ViewKey; meal?: RequestedMeal } {
  if (!isAdmin) return { view: 'home' };
  const query = new URLSearchParams(window.location.search);
  if (query.get('view') === 'money') return { view: 'money' };
  return { view: 'today', meal: readMeal(query.get('mealType'), query.get('date')) };
}

function MainScreen() {
  const {
    settings,
    currentUser,
    lang,
    t,
    isOnline,
    cloudSession,
    syncNow,
  } = useApp();
  const isAdmin = currentUser.role === 'admin';
  const nav = isAdmin ? ADMIN_NAV : CUSTOMER_NAV;

  const today = useToday();
  const [request] = useState(() => readRequest(isAdmin));
  const [view, setView] = useState<ViewKey>(request.view);
  /** A new id opens the Today page afresh on that meal */
  const [reminder, setReminder] = useState({ id: 0, meal: request.meal });
  const [mealFocus, setMealFocus] = useState<MealFocus | null>(null);
  const [billRoomId, setBillRoomId] = useState('');
  const [setupSection, setSetupSection] = useState<SetupSection | undefined>();
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [openAddRoomTrigger, setOpenAddRoomTrigger] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const viewRef = useRef<ViewKey>(view);
  const leaveGuardRef = useRef<LeaveGuard | null>(null);
  const setLeaveGuard = useCallback((guard: LeaveGuard | null) => {
    leaveGuardRef.current = guard;
  }, []);

  useEffect(() => {
    void keepDataOnPhone();
  }, []);

  useStaggerEntrance(mainRef, view);

  const showView = useCallback((next: ViewKey) => {
    viewRef.current = next;
    setView(next);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    // Without ?view=, so a reload does not jump back to it
    window.history.replaceState({ tiffinView: viewRef.current }, '', window.location.pathname);
    const onPopState = (e: PopStateEvent) => {
      if (hasOpenModal()) return;
      const next = e.state?.tiffinView as ViewKey | undefined;
      if (!next || next === viewRef.current) return;
      if (leaveGuardRef.current?.(() => {
        window.history.pushState({ tiffinView: next }, '');
        showView(next);
      })) {
        // Stay here until the question about unsaved numbers is answered
        window.history.pushState({ tiffinView: viewRef.current }, '');
        return;
      }
      showView(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [showView]);

  const goTo = (next: ViewKey) => {
    if (next === viewRef.current) return;
    const go = () => {
      setReminder((prev) => ({ ...prev, meal: undefined }));
      window.history.pushState({ tiffinView: next }, '');
      showView(next);
    };
    if (!leaveGuardRef.current?.(go)) go();
  };

  const openReminder = (meal: RequestedMeal) => {
    const open = () => {
      setReminder((prev) => ({ id: prev.id + 1, meal }));
      if (viewRef.current === 'today') return;
      window.history.pushState({ tiffinView: 'today' }, '');
      showView('today');
    };
    if (!leaveGuardRef.current?.(open)) open();
  };

  // Messages from the service worker: news arrived, or a notification was tapped
  const onWorkerMessage = useEffectEvent((e: MessageEvent) => {
    if (e.data?.type === 'tiffin-sync') void syncNow();
    if (e.data?.type === 'tiffin-open') {
      void syncNow();
      if (!isAdmin) return;
      const meal = readMeal(e.data.mealType, e.data.date);
      if (e.data.view === 'money') goTo('money');
      else if (e.data.view === 'today' && meal) openReminder(meal);
      else if (e.data.view === 'today') goTo('today');
    }
  });
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const listener = (e: MessageEvent) => onWorkerMessage(e);
    navigator.serviceWorker.addEventListener('message', listener);
    return () => navigator.serviceWorker.removeEventListener('message', listener);
  }, []);

  const isCloud = Boolean(cloudSession);
  useEffect(() => {
    if (!isCloud) return;
    refreshPush(lang).catch((err) => console.error('Could not check notifications', err));
  }, [isCloud, lang]);

  const openMeals = (focus: MealFocus | null) => {
    setMealFocus(focus);
    goTo('meals');
  };

  const openBills = (roomId: string) => {
    setBillRoomId(roomId);
    goTo('billing');
  };

  const openAddRoom = () => {
    setOpenAddRoomTrigger(true);
    goTo('rooms');
  };

  const notifications = useLiveQuery(() => db.notifications.toArray(), []) ?? [];
  const unreadCount = notifications.filter((n) => {
    if (n.isRead) return false;
    if (isAdmin) {
      return n.recipientRole === 'admin' || n.recipientRole === 'all';
    }
    return (
      n.recipientRole === 'all' ||
      (n.recipientRoomId === currentUser.roomId &&
        (n.recipientRole === currentUser.role || n.recipientRole === 'customer'))
    );
  }).length;
  const reportedPayments =
    useLiveQuery(() => db.payments.filter((p) => p.status === 'pending').count(), []) ?? 0;

  const badges: Partial<Record<ViewKey, number>> = isAdmin
    ? { money: reportedPayments, more: unreadCount }
    : {};
  const isSubPage = isAdmin && !nav.some((item) => item.key === view);
  const currentTab = isSubPage ? 'more' : view;

  const offline = !isOnline && (
    <p className="bg-turmeric text-terracotta-dark text-base font-semibold px-4 py-2 flex items-center justify-center gap-2">
      <WifiOff className="w-5 h-5 shrink-0" aria-hidden="true" /> {t.simple.offline}
    </p>
  );

  return (
    <div className="min-h-screen pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
      {isAdmin ? (
        <header className="sticky top-0 z-30 bg-cream border-b border-line print:hidden">
          {/* On a phone the date goes under the name, because there is no room beside it */}
          <div
            className={`max-w-5xl mx-auto px-4 sm:px-6 py-2 min-h-15 grid items-center gap-x-2 sm:grid-cols-[1fr_auto_1fr] ${
              isSubPage ? 'grid-cols-[1fr_auto_1fr]' : 'grid-cols-[1fr_auto]'
            }`}
          >
            {isSubPage ? (
              <button
                type="button"
                onClick={() => goTo('more')}
                className="min-h-11 pr-3 -ml-1 justify-self-start inline-flex items-center gap-1 text-lg font-semibold text-terracotta-dark"
              >
                <ChevronLeft className="w-6 h-6" aria-hidden="true" /> {t.simple.back}
              </button>
            ) : (
              <p className="font-bold text-lg leading-tight min-w-0 truncate">
                {settings.businessName}
              </p>
            )}

            <time
              dateTime={today}
              className={`text-base sm:text-lg font-semibold leading-tight text-terracotta-dark whitespace-nowrap ${
                isSubPage ? '' : 'row-start-2 sm:row-start-auto'
              }`}
            >
              {formatShortDate(today, lang)}
            </time>

            <div
              className={`justify-self-end ${isSubPage ? '' : 'col-start-2 row-start-1 row-span-2 sm:col-start-auto sm:row-start-auto sm:row-span-1'}`}
            >
              <LanguageButton />
            </div>
          </div>
          {offline}
        </header>
      ) : (
        <CustomerTopBar today={today} isOpen={calendarOpen} onOpenChange={setCalendarOpen}>
          {offline}
        </CustomerTopBar>
      )}

      <main
        ref={mainRef}
        inert={calendarOpen}
        className={`${NARROW_VIEWS.includes(view) ? 'max-w-2xl' : 'max-w-5xl'} mx-auto px-4 sm:px-6 pt-4 pb-6`}
      >
        <div className="space-y-3 mb-3 empty:hidden print:hidden">
          <UpdateNotice />
          {!isSubPage && view !== 'history' && <InstallNotice otherwise={<PushNotice />} />}
        </div>
        <ErrorBoundary key={view}>
          {view === 'home' && (
            <CustomerPage
              unreadCount={unreadCount}
              onOpenHistory={() => goTo('history')}
              onOpenMessages={() => setNotifOpen(true)}
              onOpenProfile={() => setProfileOpen(true)}
            />
          )}
          {view === 'history' && <HistoryPage onBack={() => window.history.back()} />}
          {view === 'today' && (
            <TodayPage
              key={reminder.id}
              start={reminder.meal}
              setLeaveGuard={setLeaveGuard}
              onAddRoom={openAddRoom}
              onOpenMeal={openMeals}
            />
          )}
          {view === 'money' && <MoneyPage onAddRoom={openAddRoom} onOpenBillForm={openBills} />}
          {view === 'more' && (
            <MorePage
              unreadCount={unreadCount}
              onOpenMessages={() => setNotifOpen(true)}
              onOpenProfile={() => setProfileOpen(true)}
              onOpenRooms={() => goTo('rooms')}
              onOpenMeals={() => openMeals(null)}
              onOpenBills={() => openBills('')}
              onOpenSetup={(section) => {
                setSetupSection(section);
                goTo('settings');
              }}
            />
          )}
          {view === 'rooms' && (
            <RoomsPage
              initialOpenAddRoom={openAddRoomTrigger}
              onClearInitialOpenAddRoom={() => setOpenAddRoomTrigger(false)}
            />
          )}
          {view === 'meals' && (
            <MealsPage onRedirectToAddRoom={openAddRoom} focus={mealFocus} />
          )}
          {view === 'billing' && <BillingPage startRoomId={billRoomId} />}
          {view === 'settings' && <SetupPage section={setupSection} />}
        </ErrorBoundary>
      </main>

      {nav.length > 0 && (
        <nav className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-line pb-[env(safe-area-inset-bottom)] print:hidden">
          <div className="max-w-2xl mx-auto px-2 h-19 flex items-stretch gap-1">
            {nav.map((item) => {
              const isCurrent = currentTab === item.key;
              const badge = badges[item.key] ?? 0;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={() => goTo(item.key)}
                  className={`flex-1 min-w-0 my-1.5 rounded-2xl flex flex-col items-center justify-center text-base text-center leading-tight ${
                    isCurrent
                      ? 'bg-turmeric text-terracotta-dark font-bold'
                      : 'text-soft-ink font-semibold'
                  }`}
                >
                  <span className="relative">
                    <item.icon className="w-6 h-6" aria-hidden="true" />
                    {badge > 0 && <CountBadge count={badge} />}
                  </span>
                  <Bi text={item.text} smallClass="text-inherit" />
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <NotificationsDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />
      {profileOpen && <ProfileModal onClose={() => setProfileOpen(false)} />}
    </div>
  );
}

function CountBadge({ count }: { count: number }) {
  return (
    <span
      className="absolute -top-1 -right-4 min-w-5 h-5 px-1 rounded-full bg-terracotta text-white text-xs font-bold flex items-center justify-center"
    >
      {count}
    </span>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

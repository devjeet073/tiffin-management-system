import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bell,
  Building2,
  ChevronLeft,
  House,
  IndianRupee,
  Languages,
  LogOut,
  Menu,
  ReceiptIndianRupee,
  RefreshCw,
  Settings,
  UtensilsCrossed,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { Bi } from './components/Bi';
import { ChangePinScreen } from './components/ChangePinScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { ProfileModal } from './components/ProfileModal';
import { AppProvider } from './context/AppContext';
import { useApp } from './context/useApp';
import { db } from './db/database';
import { hasOpenModal } from './hooks/useModalBackHandler';
import { useStaggerEntrance } from './hooks/useMotion';
import type { getT } from './i18n/translations';
import { BillingPage } from './pages/BillingPage';
import { MealsPage, type MealFocus } from './pages/MealsPage';
import { MorePage } from './pages/MorePage';
import { RoomsPage } from './pages/RoomsPage';
import { SetupPage, type SetupSection } from './pages/SetupPage';
import { TodayPage, type LeaveGuard } from './pages/TodayPage';

type ViewKey = 'today' | 'more' | 'rooms' | 'meals' | 'billing' | 'settings';

interface NavItem {
  key: ViewKey;
  text: (t: ReturnType<typeof getT>) => string;
  icon: LucideIcon;
}

const ADMIN_NAV: NavItem[] = [
  { key: 'today', text: (t) => t.simple.today, icon: House },
  { key: 'billing', text: (t) => t.simple.money, icon: IndianRupee },
  { key: 'more', text: (t) => t.simple.more, icon: Menu },
];

const CUSTOMER_NAV: NavItem[] = [
  { key: 'rooms', text: (t) => t.nav.rooms, icon: Building2 },
  { key: 'meals', text: (t) => t.nav.meals, icon: UtensilsCrossed },
  { key: 'billing', text: (t) => t.nav.billing, icon: ReceiptIndianRupee },
  { key: 'settings', text: (t) => t.nav.settings, icon: Settings },
];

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

function MainScreen() {
  const {
    settings,
    currentUser,
    lang,
    setLanguage,
    t,
    isOnline,
    cloudSession,
    isSyncing,
    signOut,
    syncNow,
  } = useApp();
  const isAdmin = currentUser.role === 'admin';
  const nav = isAdmin ? ADMIN_NAV : CUSTOMER_NAV;

  const [view, setView] = useState<ViewKey>(nav[0].key);
  const [mealFocus, setMealFocus] = useState<MealFocus | null>(null);
  const [setupSection, setSetupSection] = useState<SetupSection | undefined>();
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [openAddRoomTrigger, setOpenAddRoomTrigger] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const viewRef = useRef<ViewKey>(view);
  const leaveGuardRef = useRef<LeaveGuard | null>(null);
  const setLeaveGuard = useCallback((guard: LeaveGuard | null) => {
    leaveGuardRef.current = guard;
  }, []);

  useStaggerEntrance(mainRef, view);

  const showView = useCallback((next: ViewKey) => {
    viewRef.current = next;
    setView(next);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    window.history.replaceState({ tiffinView: viewRef.current }, '');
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
      window.history.pushState({ tiffinView: next }, '');
      showView(next);
    };
    if (!leaveGuardRef.current?.(go)) go();
  };

  const openMeals = (focus: MealFocus | null) => {
    setMealFocus(focus);
    goTo('meals');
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
    ? { billing: reportedPayments, more: unreadCount }
    : {};
  const isSubPage = isAdmin && !nav.some((item) => item.key === view);
  const currentTab = isSubPage ? 'more' : view;

  return (
    <div className="min-h-screen pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
      <header className="sticky top-0 z-30 bg-cream border-b border-line print:hidden">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2 min-h-15 flex items-center justify-between gap-2">
          {isSubPage ? (
            <button
              type="button"
              onClick={() => goTo('more')}
              className="min-h-11 pr-3 -ml-1 inline-flex items-center gap-1 text-lg font-semibold text-terracotta-dark"
            >
              <ChevronLeft className="w-6 h-6" aria-hidden="true" /> {t.simple.back}
            </button>
          ) : (
            <p className="font-bold text-lg leading-tight min-w-0 truncate">
              {isAdmin ? settings.businessName : currentUser.name}
            </p>
          )}

          <div className="flex items-center gap-2 shrink-0">
            {!isAdmin && (
              <>
                {cloudSession && (
                  <HeaderButton
                    label={t.simple.syncNow}
                    onClick={() => void syncNow()}
                    disabled={isSyncing}
                  >
                    <RefreshCw className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} />
                  </HeaderButton>
                )}
                <HeaderButton label={t.common.notifications} onClick={() => setNotifOpen(true)}>
                  <Bell className="w-5 h-5" />
                  {unreadCount > 0 && <CountBadge count={unreadCount} />}
                </HeaderButton>
                <HeaderButton label={t.simple.signOut} onClick={() => void signOut()}>
                  <LogOut className="w-5 h-5" />
                </HeaderButton>
              </>
            )}
            <button
              type="button"
              onClick={() => void setLanguage(lang === 'en' ? 'gu' : 'en')}
              className="min-h-11 px-3 rounded-2xl glass-btn-light text-base font-semibold inline-flex items-center gap-1.5"
            >
              <Languages className="w-5 h-5" aria-hidden="true" />
              {lang === 'en' ? 'ગુજરાતી' : 'English'}
            </button>
          </div>
        </div>
        {!isOnline && (
          <p className="bg-turmeric text-terracotta-dark text-base font-semibold px-4 py-2 flex items-center justify-center gap-2">
            <WifiOff className="w-5 h-5 shrink-0" aria-hidden="true" /> {t.simple.offline}
          </p>
        )}
      </header>

      <main
        ref={mainRef}
        className={`${view === 'today' || view === 'more' ? 'max-w-2xl' : 'max-w-5xl'} mx-auto px-4 sm:px-6 pt-4 pb-6`}
      >
        <ErrorBoundary key={view}>
          {view === 'today' && (
            <TodayPage
              setLeaveGuard={setLeaveGuard}
              onAddRoom={openAddRoom}
              onOpenMeal={openMeals}
            />
          )}
          {view === 'more' && (
            <MorePage
              unreadCount={unreadCount}
              onOpenMessages={() => setNotifOpen(true)}
              onOpenProfile={() => setProfileOpen(true)}
              onOpenRooms={() => goTo('rooms')}
              onOpenMeals={() => openMeals(null)}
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
            <MealsPage onRedirectToAddRoom={openAddRoom} focus={isAdmin ? mealFocus : null} />
          )}
          {view === 'billing' && <BillingPage />}
          {view === 'settings' && <SetupPage section={isAdmin ? setupSection : undefined} />}
        </ErrorBoundary>
      </main>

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
                {isAdmin ? <Bi text={item.text} smallClass="text-inherit" /> : item.text(t)}
              </button>
            );
          })}
        </div>
      </nav>

      <NotificationsDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />
      {profileOpen && <ProfileModal onClose={() => setProfileOpen(false)} />}
    </div>
  );
}

function CountBadge({ count }: { count: number }) {
  return (
    <span className="absolute -top-1 -right-4 min-w-5 h-5 px-1 rounded-full bg-terracotta text-white text-xs font-bold flex items-center justify-center">
      {count}
    </span>
  );
}

function HeaderButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="relative w-11 h-11 rounded-2xl glass-btn-light flex items-center justify-center disabled:opacity-60"
    >
      {children}
    </button>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

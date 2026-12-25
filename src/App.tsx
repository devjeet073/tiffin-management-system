import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bell,
  Building2,
  DownloadCloud,
  Edit3,
  Languages,
  LogOut,
  ReceiptIndianRupee,
  RefreshCw,
  Settings,
  UtensilsCrossed,
  WifiOff,
} from 'lucide-react';
import { AmbientBackdrop } from './components/AmbientBackdrop';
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
import { BillingPage } from './pages/BillingPage';
import { MealsPage } from './pages/MealsPage';
import { RoomsPage } from './pages/RoomsPage';
import { SetupPage } from './pages/SetupPage';

type TabKey = 'rooms' | 'meals' | 'billing' | 'settings';

function AppShell() {
  const {
    ready,
    isAuthenticated,
    settings,
    currentUser,
    lang,
    setLanguage,
    t,
    isOnline,
    canInstall,
    triggerInstall,
    cloudMode,
    cloudSession,
    isSyncing,
    signOut,
    syncNow,
  } = useApp();

  const [activeTab, setActiveTab] = useState<TabKey>('rooms');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [openAddRoomTrigger, setOpenAddRoomTrigger] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  useStaggerEntrance(mainRef, activeTab);

  useEffect(() => {
    if (!window.history.state?.tiffinTab) {
      window.history.replaceState({ tiffinTab: 'rooms' }, '');
    }
    const onPopState = (e: PopStateEvent) => {
      if (hasOpenModal()) return;
      const tab = e.state?.tiffinTab as TabKey | undefined;
      if (tab && (tab === 'rooms' || tab === 'meals' || tab === 'billing' || tab === 'settings')) {
        setActiveTab(tab);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToTab = (tab: TabKey) => {
    if (tab !== activeTab) {
      window.history.pushState({ tiffinTab: tab }, '');
      setActiveTab(tab);
    }
  };

  const redirectToCreateRoom = () => {
    setOpenAddRoomTrigger(true);
    navigateToTab('rooms');
  };

  const notifications = useLiveQuery(() => db.notifications.toArray(), []) ?? [];
  const unreadCount = notifications.filter((n) => {
    if (n.isRead) return false;
    if (currentUser.role === 'admin') {
      return n.recipientRole === 'admin' || n.recipientRole === 'all';
    }
    return (
      n.recipientRole === 'all' ||
      (n.recipientRoomId === currentUser.roomId &&
        (n.recipientRole === currentUser.role || n.recipientRole === 'customer'))
    );
  }).length;

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EAF2FF] text-[#0F1B2D]">
        <div className="text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-[#1E5BB8] text-white flex items-center justify-center mx-auto shadow-md animate-pulse">
            <UtensilsCrossed className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-[#1E5BB8]">Loading Tiffin Ledger...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  if (cloudSession?.mustChangePin) {
    return <ChangePinScreen />;
  }

  const navItems: { key: TabKey; label: string; icon: typeof Building2 }[] = [
    { key: 'rooms', label: t.nav.rooms, icon: Building2 },
    { key: 'meals', label: t.nav.meals, icon: UtensilsCrossed },
    { key: 'billing', label: t.nav.billing, icon: ReceiptIndianRupee },
    { key: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const avatarInitials = currentUser.name
    .replace(/[()]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
    .toUpperCase();

  const subtitle =
    currentUser.role === 'admin'
      ? settings.businessName
      : currentUser.name;

  return (
    <div className="min-h-screen text-[#0F1B2D] pb-16 md:pb-10 relative">
      <AmbientBackdrop />
      {/* Frosted Glass Top Header */}
      <header className="sticky top-0 z-30 bg-[#EAF2FF]/58 backdrop-blur-2xl border-b border-white/65 shadow-[0_6px_24px_-12px_rgba(18,42,76,0.14)] print:hidden">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-2.5 pb-2 flex items-center justify-between gap-2">
          {/* Avatar + App/Account Name (Tap to Edit Profile) */}
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            title="Edit Profile"
            className="flex items-center gap-2.5 min-w-0 text-left group"
          >
            <div className="w-9 h-9 rounded-full bg-[#1E5BB8]/88 backdrop-blur-md text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-sm ring-2 ring-white/85 group-hover:scale-105 transition">
              {avatarInitials}
            </div>
            <div className="min-w-0">
              <p className="font-bold text-sm text-[#0F1B2D] truncate leading-tight flex items-center gap-1">
                <span className="truncate">{subtitle}</span>
                <Edit3 className="w-3 h-3 text-[#1E5BB8] shrink-0 opacity-75" />
              </p>
              {!isOnline && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-100/80 text-amber-800 text-[10px] font-semibold">
                  <WifiOff className="w-3 h-3" /> {t.offlineMode}
                </span>
              )}
            </div>
          </button>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden sm:inline-flex px-2.5 py-1 rounded-full glass-pill text-[11px] font-semibold text-[#1E5BB8]">
              {currentUser.role === 'admin'
                ? t.adminRole
                : currentUser.role === 'customer'
                  ? t.customerRole
                  : t.memberRole}
            </span>

            {cloudMode && cloudSession && (
              <button
                onClick={() => syncNow()}
                disabled={isSyncing}
                title="Sync with Neon Postgres"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full glass-btn-sage text-xs font-semibold disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isSyncing ? 'Syncing' : 'Sync'}</span>
              </button>
            )}

            <button
              onClick={signOut}
              title="Sign Out"
              aria-label="Sign Out"
              className="p-2 rounded-full glass-btn-light text-[#4B607D] hover:text-rose-600"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setLanguage(lang === 'en' ? 'gu' : 'en')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full glass-btn-light text-xs font-semibold text-[#1E5BB8]"
              title="Switch English / Gujarati"
            >
              <Languages className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{lang === 'en' ? 'ગુજરાતી' : 'EN'}</span>
              <span className="sm:hidden">{lang === 'en' ? 'ગુ' : 'EN'}</span>
            </button>

            {canInstall && (
              <button
                onClick={triggerInstall}
                className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 rounded-full glass-btn-dark text-xs font-semibold"
              >
                <DownloadCloud className="w-3.5 h-3.5" />
                {t.common.installApp}
              </button>
            )}

            <button
              onClick={() => setNotifOpen(true)}
              className="relative w-9 h-9 rounded-full glass-btn-light flex items-center justify-center text-[#0F1B2D]"
              aria-label={t.common.notifications}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#1E5BB8] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[#EAF2FF]">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Mobile Liquid Glass Pill Navigation (Rooms, Meals, Bills & Pay, Setup) */}
        <nav className="md:hidden px-4 pb-2.5">
          <div className="w-full liquid-glass-nav rounded-full p-1.5 grid grid-cols-4 gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => navigateToTab(item.key)}
                  className={`flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-full transition-all duration-300 ease-out ${
                    active
                      ? 'liquid-glass-active text-[#133A73] font-bold'
                      : 'text-[#3E5573] hover:text-[#133A73] font-medium'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="text-[10px] leading-tight truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Desktop Liquid Glass Pill Navigation */}
        <nav className="hidden md:block max-w-5xl mx-auto px-6 pb-2.5">
          <div className="inline-flex items-center gap-1 liquid-glass-nav p-1.5 rounded-full">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => navigateToTab(item.key)}
                  className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs transition-all duration-300 ease-out ${
                    active
                      ? 'liquid-glass-active text-[#133A73] font-bold'
                      : 'text-[#3E5573] hover:text-[#133A73] font-semibold'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Main Content */}
      <main ref={mainRef} className="max-w-5xl mx-auto px-4 sm:px-6 pt-3 pb-6">
        <ErrorBoundary key={activeTab}>
          {activeTab === 'rooms' && (
            <RoomsPage
              initialOpenAddRoom={openAddRoomTrigger}
              onClearInitialOpenAddRoom={() => setOpenAddRoomTrigger(false)}
            />
          )}
          {activeTab === 'meals' && (
            <MealsPage onRedirectToAddRoom={redirectToCreateRoom} />
          )}
          {activeTab === 'billing' && <BillingPage />}
          {activeTab === 'settings' && <SetupPage />}
        </ErrorBoundary>
      </main>

      <NotificationsDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />
      {profileOpen && <ProfileModal onClose={() => setProfileOpen(false)} />}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

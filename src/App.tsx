import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bell,
  Building2,
  Cloud,
  DownloadCloud,
  Home,
  Languages,
  LogOut,
  ReceiptIndianRupee,
  RefreshCw,
  Settings,
  UtensilsCrossed,
  WifiOff,
} from 'lucide-react';
import { CloudLoginModal } from './components/CloudLoginModal';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { AppProvider } from './context/AppContext';
import { useApp } from './context/useApp';
import { db } from './db/database';
import { BillingPage } from './pages/BillingPage';
import { DashboardPage } from './pages/DashboardPage';
import { MealsPage } from './pages/MealsPage';
import { RoomsPage } from './pages/RoomsPage';
import { SetupPage } from './pages/SetupPage';
import type { MealType } from './types/domain';

type TabKey = 'dashboard' | 'meals' | 'rooms' | 'billing' | 'settings';

function getGreeting(lang: 'en' | 'gu'): string {
  const hr = new Date().getHours();
  if (lang === 'gu') {
    if (hr < 12) return 'શુભ સવાર';
    if (hr < 17) return 'શુભ બપોર';
    return 'શુભ સાંજ';
  }
  if (hr < 12) return 'Good Morning';
  if (hr < 17) return 'Good Afternoon';
  return 'Good Evening';
}

function AppShell() {
  const {
    ready,
    settings,
    users,
    currentUser,
    setCurrentUserId,
    lang,
    setLanguage,
    t,
    isOnline,
    canInstall,
    triggerInstall,
    neonHealth,
    cloudSession,
    isSyncing,
    signOutNeon,
    syncNow,
  } = useApp();

  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  const [notifOpen, setNotifOpen] = useState(false);
  const [cloudLoginOpen, setCloudLoginOpen] = useState(false);
  const [quickMealModalType, setQuickMealModalType] = useState<MealType | null>(null);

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
      <div className="min-h-screen flex items-center justify-center bg-[#EEF4EF] text-[#191B18]">
        <div className="text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-[#3B5E3C] text-white flex items-center justify-center mx-auto shadow-md animate-pulse">
            <UtensilsCrossed className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-[#3B5E3C]">Loading Tiffin Ledger...</p>
        </div>
      </div>
    );
  }

  const navItems: { key: TabKey; label: string; icon: typeof Home }[] = [
    { key: 'dashboard', label: t.nav.dashboard, icon: Home },
    { key: 'meals', label: t.nav.meals, icon: UtensilsCrossed },
    { key: 'rooms', label: t.nav.rooms, icon: Building2 },
    { key: 'billing', label: t.nav.billing, icon: ReceiptIndianRupee },
    { key: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const firstName = currentUser.name.split(' ')[0];
  const avatarInitials = currentUser.name
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  const subtitle =
    currentUser.role === 'admin'
      ? `${settings.businessName} • Kitchen Ledger`
      : currentUser.role === 'customer'
        ? lang === 'gu'
          ? 'રૂમનો દૈનિક હિસાબ સરળ રાખો'
          : 'Manage your room meals effortlessly'
        : lang === 'gu'
          ? 'તમારો ભોજન વપરાશ જુઓ'
          : 'View your personal meal history';

  const openMealComposer = (mealType?: MealType) => {
    setQuickMealModalType(mealType ?? 'lunch');
    setActiveTab('meals');
  };

  return (
    <div className="min-h-screen bg-[#EEF4EF] text-[#191B18] pb-28 md:pb-10">
      {/* Calm Top Header */}
      <header className="sticky top-0 z-30 bg-[#EEF4EF]/90 backdrop-blur-md print:hidden">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-3 pb-2.5 flex items-center justify-between gap-2">
          {/* Greeting + Avatar */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#3B5E3C] to-[#233D25] text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-sm ring-2 ring-white">
              {avatarInitials}
            </div>
            <div className="min-w-0">
              <h1 className="font-bold text-base sm:text-lg text-[#191B18] truncate leading-tight">
                {getGreeting(lang)}, {firstName}!
              </h1>
              <div className="flex items-center gap-2 text-xs text-[#5E6E60] truncate">
                <span className="truncate">{subtitle}</span>
                {!isOnline && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-semibold shrink-0">
                    <WifiOff className="w-3 h-3" /> {t.offlineMode}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {neonHealth.databaseConnected ? (
              cloudSession ? (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => syncNow()}
                    disabled={isSyncing}
                    title="Sync with Neon Postgres"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#3B5E3C] text-white text-xs font-semibold hover:bg-[#2E4F32] disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">{isSyncing ? 'Syncing' : 'Neon Sync'}</span>
                  </button>
                  <button
                    onClick={signOutNeon}
                    title="Sign out of Neon"
                    className="p-1.5 rounded-full border border-[#D4E0D5] bg-white text-[#5E6E60] hover:text-rose-600"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setCloudLoginOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#191B18] text-white text-xs font-semibold hover:bg-[#2E322D]"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>Sign In</span>
                </button>
              )
            ) : (
              <select
                aria-label={t.roleLabel}
                value={currentUser.id}
                onChange={(e) => setCurrentUserId(e.target.value)}
                className="max-w-[118px] sm:max-w-[190px] rounded-full border border-[#D4E0D5] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#191B18] shadow-2xs"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.role === 'admin'
                      ? t.adminRole
                      : `${u.name} (${u.role === 'customer' ? t.customerRole : t.memberRole})`}
                  </option>
                ))}
              </select>
            )}

            <button
              onClick={() => setLanguage(lang === 'en' ? 'gu' : 'en')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-[#D4E0D5] bg-white text-xs font-semibold text-[#3B5E3C] hover:bg-[#F7FAF7] shadow-2xs"
              title="Switch English / Gujarati"
            >
              <Languages className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{lang === 'en' ? 'ગુજરાતી' : 'EN'}</span>
              <span className="sm:hidden">{lang === 'en' ? 'ગુ' : 'EN'}</span>
            </button>

            {canInstall && (
              <button
                onClick={triggerInstall}
                className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#191B18] text-white text-xs font-semibold hover:bg-[#2F332E]"
              >
                <DownloadCloud className="w-3.5 h-3.5" />
                {t.common.installApp}
              </button>
            )}

            <button
              onClick={() => setNotifOpen(true)}
              className="relative w-9 h-9 rounded-full bg-white border border-[#D4E0D5] flex items-center justify-center text-[#191B18] hover:bg-[#F7FAF7] shadow-2xs"
              aria-label={t.common.notifications}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#3B5E3C] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[#EEF4EF]">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Desktop Pill Navigation */}
        <nav className="hidden md:block max-w-5xl mx-auto px-6 pb-2">
          <div className="inline-flex items-center gap-1 bg-white/80 p-1 rounded-full border border-[#DCE6DD] shadow-2xs">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => setActiveTab(item.key)}
                  className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold transition ${
                    active
                      ? 'bg-[#191B18] text-white shadow-xs'
                      : 'text-[#526054] hover:text-[#191B18] hover:bg-white'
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
      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-2 pb-6">
        {activeTab === 'dashboard' && (
          <DashboardPage
            onNavigate={(tab) => setActiveTab(tab)}
            onQuickLogMeal={(mealType) => openMealComposer(mealType)}
          />
        )}
        {activeTab === 'meals' && (
          <MealsPage
            initialComposerMealType={quickMealModalType}
            onClearInitialComposer={() => setQuickMealModalType(null)}
          />
        )}
        {activeTab === 'rooms' && <RoomsPage />}
        {activeTab === 'billing' && <BillingPage />}
        {activeTab === 'settings' && <SetupPage />}
      </main>

      {/* Signature Floating Dark Pill Bottom Dock (Mobile) */}
      <div className="md:hidden fixed bottom-4 inset-x-4 z-30 flex justify-center pointer-events-none print:hidden">
        <nav className="pointer-events-auto w-full max-w-md bg-[#191B18] text-white rounded-[28px] px-2.5 py-2 shadow-[0_16px_36px_-8px_rgba(25,27,24,0.45)] flex items-center justify-around">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => setActiveTab(item.key)}
                className={`relative flex flex-col items-center gap-0.5 px-3 py-1 rounded-2xl transition ${
                  active ? 'text-white' : 'text-[#8C948A] hover:text-white/80'
                }`}
              >
                <div
                  className={`p-1.5 rounded-xl transition ${
                    active ? 'bg-white text-[#191B18]' : 'bg-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <span className="text-[10px] font-medium tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <NotificationsDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />
      <CloudLoginModal open={cloudLoginOpen} onClose={() => setCloudLoginOpen(false)} />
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

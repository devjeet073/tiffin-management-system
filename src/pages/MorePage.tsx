import {
  Bell,
  CalendarClock,
  ChevronRight,
  DownloadCloud,
  HardDriveDownload,
  History,
  IndianRupee,
  Languages,
  LogOut,
  RefreshCw,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Bi } from '../components/Bi';
import { useApp } from '../context/useApp';
import type { getT } from '../i18n/translations';
import type { SetupSection } from './SetupPage';

export function MorePage({
  unreadCount,
  onOpenMessages,
  onOpenProfile,
  onOpenRooms,
  onOpenMeals,
  onOpenSetup,
}: {
  unreadCount: number;
  onOpenMessages: () => void;
  onOpenProfile: () => void;
  onOpenRooms: () => void;
  onOpenMeals: () => void;
  onOpenSetup: (section: SetupSection) => void;
}) {
  const {
    lang,
    setLanguage,
    signOut,
    syncNow,
    isSyncing,
    syncError,
    cloudSession,
    canInstall,
    triggerInstall,
  } = useApp();

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">
        <Bi text={(x) => x.simple.more} />
      </h1>

      <Group>
        <Item icon={Users} text={(x) => x.simple.roomsPeople} onClick={onOpenRooms} />
        <Item icon={IndianRupee} text={(x) => x.simple.prices} onClick={() => onOpenSetup('prices')} />
        <Item icon={History} text={(x) => x.simple.oldMeals} onClick={onOpenMeals} />
        <Item
          icon={CalendarClock}
          text={(x) => x.simple.regular}
          onClick={() => onOpenSetup('schedule')}
        />
        <Item icon={Bell} text={(x) => x.simple.messages} onClick={onOpenMessages}>
          {unreadCount > 0 && (
            <span className="min-w-7 h-7 px-2 rounded-full bg-terracotta text-white text-base font-bold flex items-center justify-center">
              {unreadCount}
            </span>
          )}
        </Item>
      </Group>

      <Group>
        <Item icon={UserRound} text={(x) => x.simple.profile} onClick={onOpenProfile} />
        <Item
          icon={Languages}
          text={(x) => x.simple.language}
          onClick={() => void setLanguage(lang === 'en' ? 'gu' : 'en')}
          isOn={lang === 'en'}
        />
        <Item
          icon={HardDriveDownload}
          text={(x) => x.simple.backup}
          onClick={() => onOpenSetup('backup')}
        />
        {cloudSession && (
          <Item
            icon={RefreshCw}
            text={(x) =>
              isSyncing
                ? x.simple.syncing
                : syncError
                  ? x.simple.syncProblem
                  : x.simple.syncNow
            }
            onClick={() => void syncNow()}
          />
        )}
        {canInstall && (
          <Item
            icon={DownloadCloud}
            text={(x) => x.simple.install}
            onClick={() => void triggerInstall()}
          />
        )}
        <Item icon={LogOut} text={(x) => x.simple.signOut} onClick={() => void signOut()} />
      </Group>
    </div>
  );
}

function Group({ children }: { children: ReactNode }) {
  return <div className="soft-card overflow-hidden divide-y divide-line">{children}</div>;
}

function Item({
  icon: Icon,
  text,
  onClick,
  isOn,
  children,
}: {
  icon: LucideIcon;
  text: (t: ReturnType<typeof getT>) => string;
  onClick: () => void;
  /** Shows the item as a switch */
  isOn?: boolean;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      role={isOn === undefined ? undefined : 'switch'}
      aria-checked={isOn}
      className="w-full min-h-16 px-4 py-2.5 flex items-center gap-4 text-left active:bg-turmeric"
    >
      <span className="w-11 h-11 rounded-2xl bg-turmeric text-terracotta-dark flex items-center justify-center shrink-0">
        <Icon className="w-6 h-6" aria-hidden="true" />
      </span>
      <span className="flex-1 text-lg font-semibold">
        <Bi text={text} />
      </span>
      {children}
      {isOn === undefined ? (
        <ChevronRight className="w-5 h-5 text-soft-ink shrink-0" aria-hidden="true" />
      ) : (
        <span
          className={`w-13 h-8 p-1 rounded-full shrink-0 flex ${isOn ? 'bg-leaf justify-end' : 'bg-slate-400'}`}
        >
          <span className="w-6 h-6 rounded-full bg-white" />
        </span>
      )}
    </button>
  );
}

import {
  AlarmClock,
  Bell,
  CalendarClock,
  DownloadCloud,
  HardDriveDownload,
  History,
  IndianRupee,
  Languages,
  LogOut,
  ReceiptIndianRupee,
  RefreshCw,
  UserRound,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { IosInstallSteps } from '../components/AppNotices';
import { Bi } from '../components/Bi';
import { MenuGroup, MenuItem } from '../components/Menu';
import { ReminderSheet } from '../components/ReminderSheet';
import { PushMenuItem } from '../components/PushSwitch';
import { TextSizeItem } from '../components/TextSizeItem';
import { useApp } from '../context/useApp';
import { isInstalled, isIos } from '../pwa';
import type { SetupSection } from './SetupPage';

export function MorePage({
  unreadCount,
  onOpenMessages,
  onOpenProfile,
  onOpenRooms,
  onOpenMeals,
  onOpenBills,
  onOpenSetup,
}: {
  unreadCount: number;
  onOpenMessages: () => void;
  onOpenProfile: () => void;
  onOpenRooms: () => void;
  onOpenMeals: () => void;
  onOpenBills: () => void;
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
  const [showSteps, setShowSteps] = useState(false);
  const [showReminders, setShowReminders] = useState(false);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">
        <Bi text={(x) => x.simple.more} />
      </h1>

      <MenuGroup>
        <MenuItem icon={Users} text={(x) => x.simple.roomsPeople} onClick={onOpenRooms} />
        <MenuItem icon={IndianRupee} text={(x) => x.simple.prices} onClick={() => onOpenSetup('prices')} />
        <MenuItem icon={History} text={(x) => x.simple.oldMeals} onClick={onOpenMeals} />
        <MenuItem icon={ReceiptIndianRupee} text={(x) => x.simple.billsHistory} onClick={onOpenBills} />
        <MenuItem
          icon={CalendarClock}
          text={(x) => x.simple.regular}
          onClick={() => onOpenSetup('schedule')}
        />
        <MenuItem icon={Bell} text={(x) => x.simple.messages} onClick={onOpenMessages}>
          {unreadCount > 0 && (
            <span className="min-w-7 h-7 px-2 rounded-full bg-terracotta text-white text-base font-bold flex items-center justify-center">
              {unreadCount}
            </span>
          )}
        </MenuItem>
        <PushMenuItem />
        {cloudSession && (
          <MenuItem
            icon={AlarmClock}
            text={(x) => x.simple.reminder}
            onClick={() => setShowReminders(true)}
          />
        )}
      </MenuGroup>

      <MenuGroup>
        <MenuItem icon={UserRound} text={(x) => x.simple.profile} onClick={onOpenProfile} />
        <MenuItem
          icon={Languages}
          text={(x) => x.simple.language}
          onClick={() => void setLanguage(lang === 'en' ? 'gu' : 'en')}
          isOn={lang === 'en'}
        />
        <TextSizeItem />
        <MenuItem
          icon={HardDriveDownload}
          text={(x) => x.simple.backup}
          onClick={() => onOpenSetup('backup')}
        />
        {cloudSession && (
          <MenuItem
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
        {(canInstall || (isIos() && !isInstalled())) && (
          <MenuItem
            icon={DownloadCloud}
            text={(x) => x.simple.install}
            onClick={() => (canInstall ? void triggerInstall() : setShowSteps(true))}
          />
        )}
        <MenuItem icon={LogOut} text={(x) => x.simple.signOut} onClick={() => void signOut()} />
      </MenuGroup>
      {showReminders && <ReminderSheet onClose={() => setShowReminders(false)} />}
      {showSteps && <IosInstallSteps onClose={() => setShowSteps(false)} />}
    </div>
  );
}

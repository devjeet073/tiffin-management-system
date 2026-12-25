import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { DownloadCloud, RefreshCw, X } from 'lucide-react';
import { useApp } from '../context/useApp';
import { appUpdate, isInstalled, isIos } from '../pwa';
import { Bi } from './Bi';
import { Sheet } from './Sheet';

const HIDE_INSTALL_KEY = 'tiffin_hide_install_v1';

export function UpdateNotice() {
  const isReady = useSyncExternalStore(appUpdate.subscribe, appUpdate.isReady);
  if (!isReady) return null;
  return (
    <button
      type="button"
      onClick={appUpdate.apply}
      className="w-full soft-card p-4 flex items-center gap-3 text-left border-2! border-terracotta!"
    >
      <RefreshCw className="w-6 h-6 shrink-0 text-terracotta" aria-hidden="true" />
      <span className="text-lg font-semibold">
        <Bi text={(x) => x.simple.updateReady} />
      </span>
    </button>
  );
}

/** Offers to put the app on the home screen, until it is installed or the offer is closed.
 * Shows `otherwise` when there is nothing to offer, so the page never starts with two offers. */
export function InstallNotice({ otherwise = null }: { otherwise?: ReactNode }) {
  const { canInstall, triggerInstall, t } = useApp();
  const [isHidden, setIsHidden] = useState(
    () => isInstalled() || localStorage.getItem(HIDE_INSTALL_KEY) === '1'
  );
  const [showSteps, setShowSteps] = useState(false);
  if (isHidden || !(canInstall || isIos())) return otherwise;

  return (
    <div className="soft-card p-2 pl-4 flex items-center gap-2">
      <button
        type="button"
        onClick={() => (canInstall ? void triggerInstall() : setShowSteps(true))}
        className="flex-1 min-h-14 flex items-center gap-3 text-left"
      >
        <DownloadCloud className="w-6 h-6 shrink-0 text-terracotta" aria-hidden="true" />
        <span className="text-lg font-semibold">
          <Bi text={(x) => x.simple.install} />
        </span>
      </button>
      <button
        type="button"
        aria-label={t.simple.close}
        onClick={() => {
          localStorage.setItem(HIDE_INSTALL_KEY, '1');
          setIsHidden(true);
        }}
        className="w-11 h-11 flex items-center justify-center shrink-0 text-soft-ink"
      >
        <X className="w-5 h-5" />
      </button>
      {showSteps && <IosInstallSteps onClose={() => setShowSteps(false)} />}
    </div>
  );
}

export function IosInstallSteps({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title={<Bi text={(x) => x.simple.install} />} onClose={onClose}>
      <ol className="space-y-4 text-lg list-decimal pl-6">
        <li>
          <Bi text={(x) => x.simple.iosStep1} />
        </li>
        <li>
          <Bi text={(x) => x.simple.iosStep2} />
        </li>
        <li>
          <Bi text={(x) => x.simple.iosStep3} />
        </li>
      </ol>
    </Sheet>
  );
}

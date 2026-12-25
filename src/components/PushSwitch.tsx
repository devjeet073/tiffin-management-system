import { useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { useApp } from '../context/useApp';
import { usePush } from '../hooks/usePush';
import { IosInstallSteps } from './AppNotices';
import { Bi } from './Bi';
import { MenuItem } from './Menu';
import { FailedNotice } from './Notice';
import { Sheet } from './Sheet';

const HIDE_KEY = 'tiffin_hide_push_v1';

/** The switch in the menu */
export function PushMenuItem() {
  const { state, isBusy, hasFailed, toggle } = usePush();
  const [help, setHelp] = useState(false);
  if (state === 'unavailable') return null;
  const canToggle = state === 'on' || state === 'off';
  return (
    <>
      <MenuItem
        icon={BellRing}
        text={(x) =>
          isBusy ? x.simple.pushWait : hasFailed ? x.simple.pushFailed : x.simple.push
        }
        onClick={() => (canToggle ? toggle() : setHelp(true))}
        isOn={state === 'on'}
      />
      {help && state === 'needsInstall' && <IosInstallSteps onClose={() => setHelp(false)} />}
      {help && state === 'blocked' && (
        <Sheet title={<Bi text={(x) => x.simple.push} />} onClose={() => setHelp(false)}>
          <div className="text-lg">
            <Bi text={(x) => x.simple.pushBlocked} />
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Offers notifications once, until they are on or the offer is closed */
export function PushNotice() {
  const { currentUser, t } = useApp();
  const { state, isBusy, hasFailed, toggle } = usePush();
  const [isHidden, setIsHidden] = useState(() => localStorage.getItem(HIDE_KEY) === '1');
  if (isHidden || state !== 'off') return null;
  const isAdmin = currentUser.role === 'admin';
  return (
    <div className="soft-card p-2 pl-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={isBusy}
          onClick={toggle}
          className="flex-1 min-h-14 flex items-center gap-3 text-left"
        >
          <BellRing className="w-6 h-6 shrink-0 text-terracotta" aria-hidden="true" />
          <span className="text-lg font-semibold">
            <Bi
              text={(x) =>
                isBusy ? x.simple.pushWait : isAdmin ? x.simple.pushOfferMasi : x.simple.pushOffer
              }
            />
          </span>
        </button>
        <button
          type="button"
          aria-label={t.simple.close}
          onClick={() => {
            localStorage.setItem(HIDE_KEY, '1');
            setIsHidden(true);
          }}
          className="w-11 h-11 flex items-center justify-center shrink-0 text-soft-ink"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      {hasFailed && <FailedNotice textKey="pushFailed" />}
    </div>
  );
}

import { Bell, CheckCheck, X } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useApp } from '../context/useApp';
import { db } from '../db/database';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { tiffinRepository } from '../repositories/tiffinRepository';

export function NotificationsDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { currentUser, t } = useApp();
  useModalBackHandler(open, onClose);
  const notifications =
    useLiveQuery(() => db.notifications.orderBy('createdAt').reverse().toArray(), []) ?? [];

  if (!open) return null;

  const visible = notifications.filter((n) => {
    if (currentUser.role === 'admin') return n.recipientRole === 'admin' || n.recipientRole === 'all';
    return (
      n.recipientRole === 'all' ||
      (n.recipientRoomId === currentUser.roomId &&
        (n.recipientRole === currentUser.role || n.recipientRole === 'customer'))
    );
  });

  const enableBrowserPush = async () => {
    if ('Notification' in window) {
      await Notification.requestPermission();
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-sm"
    >
      <div className="w-full max-w-md glass-modal border-l border-white/75 h-full flex flex-col">
        <div className="px-4 py-3.5 border-b border-white/60 flex items-center justify-between bg-white/40 backdrop-blur-md">
          <div className="flex items-center gap-2 font-bold text-[#191B18]">
            <Bell className="w-5 h-5 text-[#3B5E3C]" />
            <span>{t.common.notifications}</span>
          </div>
          <div className="flex items-center gap-2">
            {'Notification' in window && Notification.permission === 'default' && (
              <button
                onClick={enableBrowserPush}
                className="text-xs px-2 py-1 rounded-md bg-orange-100 text-orange-700 font-medium hover:bg-orange-200"
              >
                Enable Push
              </button>
            )}
            <button
              onClick={() => tiffinRepository.markAllNotificationsRead()}
              className="text-xs text-slate-600 hover:text-orange-600 flex items-center gap-1"
            >
              <CheckCheck className="w-4 h-4" />
              {t.common.markAllRead}
            </button>
            <button
              onClick={onClose}
              className="p-1 rounded-lg hover:bg-slate-200 text-slate-500"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {visible.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-10">{t.common.noData}</p>
          ) : (
            visible.map((n) => (
              <div
                key={n.id}
                onClick={() => tiffinRepository.markNotificationRead(n.id)}
                className={`p-3.5 rounded-2xl cursor-pointer transition duration-300 ${
                  n.isRead
                    ? 'glass-subcard opacity-75'
                    : 'glass-subcard bg-white/75 border-[#94B897] shadow-sm'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-[#191B18]">{n.title}</p>
                  {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#3B5E3C] mt-1.5 shrink-0" />}
                </div>
                <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                <p className="text-[11px] text-slate-400 mt-1.5">
                  {new Date(n.createdAt).toLocaleString()}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

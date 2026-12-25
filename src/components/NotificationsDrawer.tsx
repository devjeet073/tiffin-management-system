import {
  Bell,
  BellRing,
  CheckCheck,
  CircleCheck,
  CircleX,
  MessageCircleWarning,
  ReceiptIndianRupee,
  Soup,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useApp } from '../context/useApp';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { mealLabel, unitLabel, type getT } from '../i18n/translations';
import { loadMessages, type Message } from '../repositories/messages';
import { tiffinRepository } from '../repositories/tiffinRepository';
import type { LanguageCode, MealEntry } from '../types/domain';
import { addDaysIso, formatCurrency, formatShortDate, todayIso } from '../utils/dateUtils';
import { roomPerson } from '../utils/roomUtils';
import { Bi } from './Bi';
import { RoomBadge } from './RoomBadge';

type Texts = ReturnType<typeof getT>;

const TONES = {
  plain: 'bg-turmeric text-terracotta-dark',
  good: 'bg-leaf-tint text-leaf',
  bad: 'bg-rose-100 text-rose-800',
};

interface Look {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  title: string;
  detail?: string;
}

/** The message in plain words. What it is about may be gone; then the stored text is shown. */
function lookOf(message: Message, t: Texts, lang: LanguageCode): Look {
  const { notification: n, entry, request, payment, bill, room } = message;
  const s = t.simple;
  const who = room ? `${roomPerson(room)}: ` : '';
  const day = (date: string) => formatShortDate(date, lang);
  const count = (e: MealEntry, quantity = e.totalQuantity) =>
    `${quantity} ${unitLabel(e.billingUnit, lang)}`;
  const mealOf = (e: MealEntry) => `${mealLabel(e.mealType, lang)} · ${day(e.mealDate)}`;

  switch (n.eventType) {
    case 'meal_submitted':
      if (!entry) break;
      return { icon: Soup, tone: 'plain', title: `${who}${count(entry)}`, detail: mealOf(entry) };
    case 'meal_approved':
    case 'meal_rejected': {
      if (!entry) break;
      const isYes = n.eventType === 'meal_approved';
      return {
        icon: isYes ? CircleCheck : CircleX,
        tone: isYes ? 'good' : 'bad',
        title: isYes ? s.masiSaidYes : s.masiSaidNo,
        detail: `${count(entry)} · ${mealOf(entry)}`,
      };
    }
    case 'cancellation_requested':
    case 'correction_requested': {
      if (!entry || !request) break;
      const wanted =
        request.type === 'cancellation' ? 0 : (request.requestedTotalQuantity ?? 0);
      return {
        icon: MessageCircleWarning,
        tone: 'bad',
        title: `${who}${s.reportedMistake}`,
        detail: `${mealOf(entry)} · ${request.originalTotalQuantity}\u00a0→\u00a0${count(entry, wanted)}`,
      };
    }
    case 'cancellation_decided':
    case 'correction_decided': {
      if (!entry || !request) break;
      const isYes = request.status === 'approved';
      return {
        icon: isYes ? CircleCheck : CircleX,
        tone: isYes ? 'good' : 'bad',
        title: isYes ? s.masiFixedIt : s.masiSaidNo,
        detail: mealOf(entry),
      };
    }
    case 'bill_generated':
      if (!bill) break;
      return {
        icon: ReceiptIndianRupee,
        tone: 'plain',
        title: `${s.newBill}: ${formatCurrency(bill.totalPayable)}`,
        detail: `${day(bill.periodStart)} – ${day(bill.periodEnd)}`,
      };
    case 'payment_submitted':
      if (!payment) break;
      return {
        icon: Wallet,
        tone: 'good',
        title: `${who}${formatCurrency(payment.amount)}`,
        detail: `${s.saysPaid} · ${payment.method === 'upi' ? s.upi : s.cash}`,
      };
    case 'payment_verified': {
      if (!payment) break;
      const isYes = payment.status === 'verified';
      return {
        icon: isYes ? CircleCheck : CircleX,
        tone: isYes ? 'good' : 'bad',
        title: `${isYes ? s.masiGotMoney : s.masiGotNoMoney}: ${formatCurrency(payment.amount)}`,
        detail: isYes ? undefined : s.talkToMasi,
      };
    }
    case 'balance_reminder':
      return {
        icon: BellRing,
        tone: 'plain',
        title: s.masiAsksMoney,
        detail: n.message.match(/₹[\d,.]*\d/)?.[0],
      };
  }
  return { icon: Bell, tone: 'plain', title: n.title, detail: n.message };
}

/** Mount it only while it is open */
export function NotificationsDrawer({ onClose }: { onClose: () => void }) {
  const { currentUser, lang, t } = useApp();
  useModalBackHandler(true, onClose);
  const days = useLiveQuery(
    () => loadMessages(currentUser),
    [currentUser.id, currentUser.role, currentUser.roomId]
  );
  const hasUnread = days?.some((d) => d.messages.some((m) => !m.notification.isRead));
  const today = todayIso();
  const dayName = (date: string, x: Texts, language: LanguageCode) => {
    if (date === today) return x.simple.today;
    if (date === addDaysIso(today, -1)) return x.simple.yesterday;
    return formatShortDate(date, language);
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-ink/45"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.simple.messages}
        className="w-full max-w-md h-full bg-cream flex flex-col"
      >
        <div className="shrink-0 px-4 py-3 border-b border-line flex items-center justify-between gap-3">
          <h2 className="text-2xl font-bold">
            <Bi text={(x) => x.simple.messages} />
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.simple.close}
            className="w-12 h-12 rounded-2xl glass-btn-light flex items-center justify-center shrink-0"
          >
            <X className="w-6 h-6" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4">
          {hasUnread && (
            <button
              type="button"
              onClick={() => void tiffinRepository.markAllNotificationsRead(currentUser)}
              className="w-full min-h-12 rounded-2xl glass-btn-light text-base font-semibold flex items-center justify-center gap-2"
            >
              <CheckCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
              {t.common.markAllRead}
            </button>
          )}
          {days?.length === 0 && (
            <div className="pt-20 flex flex-col items-center gap-4 text-center text-lg font-semibold">
              <span className="w-20 h-20 rounded-full bg-turmeric text-terracotta-dark flex items-center justify-center">
                <Bell className="w-9 h-9" aria-hidden="true" />
              </span>
              <Bi text={(x) => x.simple.noMessages} />
            </div>
          )}
          {days?.map(({ date, messages }) => (
            <section key={date} className="space-y-2">
              <h3 className="px-1 text-base font-bold text-terracotta-dark">
                {dayName(date, t, lang)}
              </h3>
              <ul className="soft-card overflow-hidden divide-y divide-line">
                {messages.map((message) => (
                  <MessageRow
                    key={message.notification.id}
                    message={message}
                    showRoom={currentUser.role === 'admin'}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function MessageRow({ message, showRoom }: { message: Message; showRoom: boolean }) {
  const { lang, t } = useApp();
  const { notification: n, room } = message;
  const { icon: Icon, tone, title, detail } = lookOf(message, t, lang);
  const time = new Date(n.createdAt).toLocaleTimeString(lang === 'gu' ? 'gu-IN' : 'en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <li>
      <button
        type="button"
        onClick={() => {
          if (!n.isRead) void tiffinRepository.markNotificationRead(n.id);
        }}
        className={`w-full px-3 py-3 flex items-center gap-3 text-left ${n.isRead ? '' : 'bg-[#fff6e6]'}`}
      >
        {showRoom && room ? (
          <span className="relative shrink-0">
            <RoomBadge room={room} />
            <span
              className={`absolute -right-1.5 -bottom-1.5 w-7 h-7 rounded-full border-2 border-white flex items-center justify-center ${TONES[tone]}`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
          </span>
        ) : (
          <span
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${TONES[tone]}`}
          >
            <Icon className="w-6 h-6" aria-hidden="true" />
          </span>
        )}
        <span className="flex-1 min-w-0">
          <span className={`block text-lg leading-snug break-words ${n.isRead ? 'font-medium' : 'font-bold'}`}>
            {title}
          </span>
          {detail && <span className="block text-base text-soft-ink leading-snug break-words">{detail}</span>}
          <span className="block text-sm text-soft-ink leading-snug">{time}</span>
        </span>
        {!n.isRead && (
          <span className="w-3 h-3 rounded-full bg-terracotta shrink-0">
            <span className="sr-only">{t.simple.newMessage}</span>
          </span>
        )}
      </button>
    </li>
  );
}

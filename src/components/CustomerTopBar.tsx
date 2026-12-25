import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { CalendarDays, ChevronDown, ChevronUp } from 'lucide-react';
import { useApp } from '../context/useApp';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { formatShortDate } from '../utils/dateUtils';
import { LanguageButton } from './LanguageButton';
import { MealCalendar } from './MealCalendar';

/** The customer's top bar. The calendar in the middle drops down over the whole page. */
export function CustomerTopBar({
  today,
  isOpen,
  onOpenChange,
  children,
}: {
  today: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Shown under the bar */
  children?: ReactNode;
}) {
  const { currentUser, lang, t } = useApp();
  const [isLeaving, setIsLeaving] = useState(false);

  const close = () => {
    // Without the movement there is no end of it to wait for
    setIsLeaving(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    onOpenChange(false);
  };
  const open = () => {
    setIsLeaving(false);
    onOpenChange(true);
  };
  useModalBackHandler(isOpen, close);

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  });
  useEffect(() => {
    if (!isOpen) return;
    const listener = (e: KeyboardEvent) => onKeyDown(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [isOpen]);

  const Arrow = isOpen ? ChevronUp : ChevronDown;
  return (
    <header className="sticky top-0 z-30 print:hidden">
      <div className="h-18 bg-terracotta text-white">
        <div className="h-full max-w-5xl mx-auto px-4 sm:px-6 grid grid-cols-[1fr_auto_1fr] items-center gap-1">
          <div className="min-w-0 leading-tight">
            <p className="font-bold text-lg leading-tight truncate">{currentUser.name}</p>
            <time dateTime={today} className="block text-base whitespace-nowrap">
              {formatShortDate(today, lang)}
            </time>
          </div>
          <button
            type="button"
            onClick={isOpen ? close : open}
            aria-expanded={isOpen}
            aria-label={isOpen ? t.simple.closeCalendar : t.simple.openCalendar}
            className="w-20 h-17 flex flex-col items-center justify-center focus-visible:outline-cream focus-visible:-outline-offset-4"
          >
            <CalendarDays className="w-8 h-8" aria-hidden="true" />
            <Arrow
              className={`w-6 h-6 ${isOpen ? '' : 'cal-arrow'}`}
              strokeWidth={3}
              aria-hidden="true"
            />
          </button>
          <div className="justify-self-end">
            <LanguageButton iconClass="hidden min-[400px]:block" />
          </div>
        </div>
      </div>
      {children}
      {(isOpen || isLeaving) && (
        // Cuts off the part that is still above the bar's lower edge
        <div inert={!isOpen} className="fixed inset-x-0 top-18 bottom-0 overflow-hidden">
          <div
            className={`h-full bg-cream ${isOpen ? 'cal-drop' : 'cal-lift'}`}
            onAnimationEnd={(e) => {
              if (e.animationName === 'cal-lift') setIsLeaving(false);
            }}
          >
            <MealCalendar today={today} />
          </div>
        </div>
      )}
    </header>
  );
}

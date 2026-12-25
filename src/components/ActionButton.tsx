import type { ReactNode } from 'react';
import type { getT } from '../i18n/translations';
import { Bi } from './Bi';

const LOOKS = {
  main: ['glass-btn-dark font-bold', 'text-white'],
  light: ['glass-btn-light font-semibold', 'text-inherit'],
  whatsapp: ['bg-leaf text-white font-bold', 'text-white'],
  danger: ['bg-rose-700 text-white font-bold', 'text-white'],
} as const;

/** The large button of the simple screens */
export function ActionButton({
  text,
  onClick,
  isSubmit = false,
  look = 'main',
  disabled,
  icon,
}: {
  text: (t: ReturnType<typeof getT>) => string;
  onClick?: () => void;
  isSubmit?: boolean;
  look?: keyof typeof LOOKS;
  disabled?: boolean;
  icon?: ReactNode;
}) {
  const [buttonClass, smallClass] = LOOKS[look];
  return (
    <button
      type={isSubmit ? 'submit' : 'button'}
      disabled={disabled}
      onClick={onClick}
      className={`w-full min-h-14 px-3 py-1.5 rounded-2xl text-lg flex items-center justify-center gap-2 disabled:opacity-50 ${buttonClass}`}
    >
      {icon}
      <Bi text={text} smallClass={smallClass} />
    </button>
  );
}

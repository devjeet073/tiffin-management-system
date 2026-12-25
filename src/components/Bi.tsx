import { useApp } from '../context/useApp';
import { getT } from '../i18n/translations';
import type { LanguageCode } from '../types/domain';

type Texts = ReturnType<typeof getT>;

/** Gujarati with small English below, or English alone when this phone chose English. */
export function Bi({
  text,
  smallClass = 'text-soft-ink',
}: {
  text: (t: Texts, lang: LanguageCode) => string;
  smallClass?: string;
}) {
  const { t, lang } = useApp();
  return (
    <span className="block leading-snug">
      {text(t, lang)}
      {lang === 'gu' && (
        <span lang="en" className={`block text-xs font-normal leading-snug ${smallClass}`}>
          {text(getT('en'), 'en')}
        </span>
      )}
    </span>
  );
}

import { Languages } from 'lucide-react';
import { useApp } from '../context/useApp';

/** Changes this phone between Gujarati and English */
export function LanguageButton({ iconClass = '' }: { iconClass?: string }) {
  const { lang, setLanguage } = useApp();
  return (
    <button
      type="button"
      onClick={() => void setLanguage(lang === 'en' ? 'gu' : 'en')}
      className="min-h-11 px-3 rounded-2xl glass-btn-light text-base font-semibold inline-flex items-center gap-1.5"
    >
      <Languages className={`w-5 h-5 ${iconClass}`} aria-hidden="true" />
      {lang === 'en' ? 'ગુજરાતી' : 'English'}
    </button>
  );
}

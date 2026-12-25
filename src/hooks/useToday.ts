import { useEffect, useState } from 'react';
import { todayIso } from '../utils/dateUtils';

/** Today's date, also after the app was left open overnight */
export function useToday(): string {
  const [today, setToday] = useState(todayIso);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setToday(todayIso());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  return today;
}

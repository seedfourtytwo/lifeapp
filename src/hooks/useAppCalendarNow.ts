import { useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { currentAppCalendarDate, msUntilNextAppDay } from '../utils/dayRollover';

/**
 * A `Date` that advances when the app calendar day changes (at midnight, on
 * foreground, and on a minute tick that also catches a changed clock or timezone).
 * Use for “today” note/journal queries without re-rendering every minute.
 */
export function useAppCalendarNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const tick = () => {
      setNow((prev) => {
        const next = new Date();
        return currentAppCalendarDate(prev) === currentAppCalendarDate(next) ? prev : next;
      });
    };
    const timer = setInterval(tick, 60_000);
    // The stores reload at midnight sharp; waiting for the minute tick would
    // show yesterday's plan against today's empty day until then.
    let midnight: ReturnType<typeof setTimeout>;
    const armMidnight = () => {
      midnight = setTimeout(() => {
        tick();
        armMidnight();
      }, msUntilNextAppDay());
    };
    armMidnight();
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      clearTimeout(midnight);
      sub.remove();
    };
  }, []);

  return now;
}

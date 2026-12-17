import { useEffect, useRef } from 'react';
import { syncMorningNudge } from 'life-widget';
import { useSettingsStore } from '../store/settingsStore';

/**
 * Hands the morning nudge to the widget's process, which reads the setting and
 * the day itself: only it knows, with the app closed, what was ticked on the
 * lock screen. Asked at every start, because with no widget placed nothing
 * else sets the alarm again after a restart of the phone.
 */
export function useMorningNudgeSync(): void {
  const loaded = useSettingsStore((s) => s.isLoaded);
  const enabled = useSettingsStore((s) => s.morningNudgeEnabled);
  const time = useSettingsStore((s) => s.morningNudgeTime);
  const wasEnabled = useRef(false);

  useEffect(() => {
    if (!loaded) return;
    // Off and never on since the start: there is no alarm to take back.
    if (enabled || wasEnabled.current) syncMorningNudge();
    wasEnabled.current = enabled;
  }, [loaded, enabled, time]);
}

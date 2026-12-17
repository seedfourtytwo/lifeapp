import { stopWidgetTimer } from 'life-widget';
import { i18n } from '../../i18n';
import {
  pauseHabitSound,
  playHabitSound,
  resumeHabitSound,
  stopHabitSound,
} from '../../audio/habitTimerSound';
import {
  getHabitTimerPlaybackMode,
  hasHabitTimerSound,
  isActiveTimerPaused,
  parseHabitConfig,
  type ActiveTimerSession,
  type HabitConfig,
} from '../../protocol';
import { refreshTodayFromDb } from '../../hooks/refreshAllDailyData';
import { useElementStore } from '../../store/elementStore';
import {
  isTimerRunningInWidget,
  useEventStore,
  whenActiveTimersReady,
} from '../../store/eventStore';
import { currentAppCalendarDate } from '../../utils/dayRollover';
import {
  setFocusedHabitId,
} from './habitLockScreenQueue';
import {
  lockScreenMetaFor,
  refreshLockScreenTicker,
} from './habitTimerPresentation';
import { stopHabitTimerLockScreenTicker } from './habitTimerLockScreen';
import { confirm, notify } from '../../components/sheet/confirm';

function playSoundForConfig(
  elementId: string,
  config: HabitConfig,
  onFinish: (elementId: string, config: HabitConfig, trackCompleted?: boolean) => void,
): Promise<void> {
  setFocusedHabitId(elementId);
  const hasSecondsTarget =
    config.dailyTargetSeconds !== undefined && config.dailyTargetSeconds > 0;
  // play_once without a minutes target: track end completes the habit.
  // With a minutes target, let the session keep running (overtime / finish via Done).
  const finishOnTrackEnd =
    hasHabitTimerSound(config.timerSound) &&
    getHabitTimerPlaybackMode(config.timerSound) === 'play_once' &&
    !hasSecondsTarget;
  return playHabitSound(config.timerSound, {
    lockScreen: lockScreenMetaFor(elementId, config),
    onEnded: finishOnTrackEnd
      ? () => {
          onFinish(elementId, config, true);
        }
      : undefined,
  }).then(() => {
    refreshLockScreenTicker();
  });
}

async function finalizeOtherTimers(exceptElementId: string): Promise<void> {
  const sessions = useEventStore.getState().activeTimerSessions;
  const otherIds = Object.keys(sessions).filter((id) => id !== exceptElementId);
  if (otherIds.length === 0) return;

  await stopHabitSound();
  stopHabitTimerLockScreenTicker();
  const stopHabitTimer = useEventStore.getState().stopHabitTimer;
  const discardHabitTimer = useEventStore.getState().discardHabitTimer;
  const elements = useElementStore.getState().elements;

  for (const id of otherIds) {
    const element = elements.find((item) => item.id === id && item.kind === 'habit');
    if (element) {
      try {
        await stopHabitTimer(id, parseHabitConfig(element.config));
      } catch (error) {
        console.warn('Failed to finalize previous timer', error);
        discardHabitTimer(id);
      }
    } else {
      discardHabitTimer(id);
    }
  }
}

/** One activity at a time, whoever started it: the widget ends its other timers the same way. */
async function finalizeOtherWidgetTimers(exceptElementId: string): Promise<void> {
  await useEventStore.getState().loadWidgetTimerSessions();
  const otherIds = Object.keys(useEventStore.getState().widgetTimerSessions).filter(
    (id) => id !== exceptElementId,
  );
  if (otherIds.length === 0) return;
  // The widget's process stops each one and logs its time, so what this screen
  // shows for them is read again.
  for (const id of otherIds) await stopWidgetTimer(id);
  void refreshTodayFromDb();
}

let timerStartChain: Promise<void> = Promise.resolve();

function enqueueTimerStart(work: () => Promise<void>): Promise<void> {
  const next = timerStartChain.catch(() => undefined).then(work);
  timerStartChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/**
 * Log the session and end playback. Nothing is lined up after it: the player
 * used to stay on the lock screen holding the next habit, which the widget
 * does better and nobody asked to be led to.
 */
export async function finishHabitTimer(
  elementId: string,
  config: HabitConfig,
  trackCompleted = false,
  options?: { playChime?: boolean },
): Promise<void> {
  const date = currentAppCalendarDate();
  stopHabitTimerLockScreenTicker();
  await stopHabitSound();
  await useEventStore.getState().stopHabitTimer(elementId, config, date, {
    trackCompleted,
    playChime: options?.playChime,
  });
}

function alertCouldNotStart(error: unknown): void {
  void notify({
    title: i18n.t('trackers:habitWidget.couldNotStartTimerTitle'),
    message: error instanceof Error ? error.message : i18n.t('common:errors.somethingWentWrong'),
  });
}

function alertTimerRunningInWidget(): void {
  void notify({
    title: i18n.t('trackers:habitWidget.timerRunningInWidgetTitle'),
    message: i18n.t('trackers:habitWidget.timerRunningInWidgetMessage'),
  });
}

/** The widget's timer is stale or forgotten: let the user end it and carry on here. */
async function offerWidgetTakeover(elementId: string, config: HabitConfig): Promise<void> {
  const takeOver = await confirm({
    title: i18n.t('trackers:habitWidget.timerRunningInWidgetTitle'),
    message: i18n.t('trackers:habitWidget.timerRunningInWidgetTakeOverMessage'),
    confirmLabel: i18n.t('trackers:habitWidget.timerRunningInWidgetTakeOver'),
  });
  if (!takeOver) return;
  void enqueueTimerStart(async () => {
    try {
      await stopWidgetTimer(elementId);
    } catch (error) {
      alertCouldNotStart(error);
      return;
    }
    await startFromIdle(elementId, config, true);
  });
}

async function startFromIdle(
  elementId: string,
  config: HabitConfig,
  afterWidgetStop: boolean,
): Promise<void> {
  try {
    // Wait for persisted-session hydrate + day totals so starts/finishes are consistent.
    await whenActiveTimersReady();
    const existing = useEventStore.getState().activeTimerSessions[elementId];
    if (existing) {
      if (isActiveTimerPaused(existing)) {
        resumeHabitTimerSession(elementId, config);
      }
      return;
    }
    // One stopwatch per habit: two would log the same minutes twice.
    if (await isTimerRunningInWidget(elementId)) {
      // A stop that changed nothing (older build): never start a second timer.
      if (afterWidgetStop) alertTimerRunningInWidget();
      else void offerWidgetTakeover(elementId, config);
      return;
    }
    await finalizeOtherTimers(elementId);
    await finalizeOtherWidgetTimers(elementId);
    if (useEventStore.getState().activeTimerSessions[elementId]) return;
    setFocusedHabitId(elementId);
    useEventStore.getState().startHabitTimer(elementId);
    playSoundForConfig(elementId, config, (id, cfg, trackCompleted) => {
      void finishHabitTimer(id, cfg, trackCompleted, {
        playChime: trackCompleted === true,
      }).catch((error) => {
        void notify({
          title: i18n.t('trackers:habitWidget.couldNotFinishTimerTitle'),
          message: error instanceof Error ? error.message : i18n.t('common:errors.somethingWentWrong'),
        });
      });
    });
  } catch (error) {
    alertCouldNotStart(error);
  }
}

export function startHabitTimerSession(elementId: string, config: HabitConfig): void {
  void enqueueTimerStart(() => startFromIdle(elementId, config, false));
}

export function pauseHabitTimerSession(elementId: string, _config: HabitConfig): void {
  useEventStore.getState().pauseHabitTimer(elementId);
  void pauseHabitSound();
  refreshLockScreenTicker();
}

export function resumeHabitTimerSession(elementId: string, config: HabitConfig): void {
  useEventStore.getState().resumeHabitTimer(elementId);
  const lockScreen = lockScreenMetaFor(elementId, config);
  if (hasHabitTimerSound(config.timerSound)) {
    const playbackMode = getHabitTimerPlaybackMode(config.timerSound);
    const hasSecondsTarget =
      config.dailyTargetSeconds !== undefined && config.dailyTargetSeconds > 0;
    void resumeHabitSound(config.timerSound, {
      lockScreen,
      onEnded:
        playbackMode === 'play_once' && !hasSecondsTarget
          ? () => {
              void finishHabitTimer(elementId, config, true, { playChime: true }).catch(
                (error) => {
                  void notify({
                    title: i18n.t('trackers:habitWidget.couldNotFinishTimerTitle'),
                    message: error instanceof Error
                      ? error.message
                      : i18n.t('common:errors.somethingWentWrong'),
                  });
                },
              );
            }
          : undefined,
    }).then(() => refreshLockScreenTicker());
  } else {
    playSoundForConfig(elementId, config, (id, cfg, trackCompleted) => {
      void finishHabitTimer(id, cfg, trackCompleted, {
        playChime: trackCompleted === true,
      }).catch((error) => {
        void notify({
          title: i18n.t('trackers:habitWidget.couldNotFinishTimerTitle'),
          message: error instanceof Error ? error.message : i18n.t('common:errors.somethingWentWrong'),
        });
      });
    });
  }
}

export function pressHabitTimer(elementId: string, config: HabitConfig): void {
  const session: ActiveTimerSession | undefined =
    useEventStore.getState().activeTimerSessions[elementId];
  if (!session) {
    startHabitTimerSession(elementId, config);
    return;
  }
  if (isActiveTimerPaused(session)) {
    resumeHabitTimerSession(elementId, config);
    return;
  }
  pauseHabitTimerSession(elementId, config);
}

/** Clears today's time; resolves to an Undo that puts it back. */
export async function resetHabitTimerToday(
  elementId: string,
  config: HabitConfig,
): Promise<() => Promise<void>> {
  const date = currentAppCalendarDate();
  stopHabitTimerLockScreenTicker();
  await stopHabitSound();
  const removed = await useEventStore.getState().resetHabitToday(elementId, config, date);
  return () => useEventStore.getState().restoreHabitDay(elementId, config, removed, date);
}

export { playSoundForConfig };

import { z } from 'zod';
import { toDateString } from './event';

export const ActiveTimerSessionSchema = z.object({
  startedAt: z.string().datetime(),
  pausedAt: z.string().datetime().nullable().default(null),
  pauseOffsetMs: z.number().int().nonnegative().default(0),
  /** Local calendar day the session belongs to (captured at start for midnight-safe finalize). */
  calendarDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export type ActiveTimerSession = z.infer<typeof ActiveTimerSessionSchema>;

/**
 * A stopwatch the Android widget is running on a habit. The widget owns these
 * (it starts, stops and logs them); the app only reads them, to refuse starting
 * a second timer on the same habit.
 */
export const WidgetTimerSessionSchema = z.object({
  startedAt: z.string().datetime(),
  calendarDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Written only while paused / once it has been paused: a habit with a sound can pause. */
  pausedAt: z.string().datetime().nullable().default(null),
  pauseOffsetMs: z.number().int().nonnegative().default(0),
});

export type WidgetTimerSession = z.infer<typeof WidgetTimerSessionSchema>;

export function createActiveTimerSession(now = new Date()): ActiveTimerSession {
  return {
    startedAt: now.toISOString(),
    pausedAt: null,
    pauseOffsetMs: 0,
    calendarDate: toDateString(now),
  };
}

export function isActiveTimerPaused(session: ActiveTimerSession | null | undefined): boolean {
  return Boolean(session?.pausedAt);
}

/** Elapsed active time in ms, excluding paused intervals. */
export function activeTimerElapsedMs(
  session: ActiveTimerSession,
  nowMs = Date.now(),
): number {
  const startedMs = new Date(session.startedAt).getTime();
  let pausedMs = session.pauseOffsetMs;
  if (session.pausedAt) {
    pausedMs += nowMs - new Date(session.pausedAt).getTime();
  }
  return Math.max(0, nowMs - startedMs - pausedMs);
}

/**
 * What a finished session is worth, in seconds: its active time, but no more
 * than what was left of the day it started on, which is the day it is logged
 * against. Without the ceiling a timer forgotten overnight logs the night.
 * The widget's `cappedSessionSeconds` (TodayRules.kt) is the same rule.
 */
export function activeTimerLoggableSeconds(session: ActiveTimerSession, endedAtMs: number): number {
  const [year, month, day] = session.calendarDate.split('-').map(Number);
  const startOfNextDay = new Date(year, month - 1, day + 1).getTime();
  const leftInDay = Math.max(0, startOfNextDay - new Date(session.startedAt).getTime());
  return Math.floor(Math.min(activeTimerElapsedMs(session, endedAtMs), leftInDay) / 1000);
}

export function activeTimerElapsedSeconds(
  session: ActiveTimerSession,
  nowMs = Date.now(),
): number {
  return Math.floor(activeTimerElapsedMs(session, nowMs) / 1000);
}

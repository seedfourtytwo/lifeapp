/* eslint-disable import/first -- jest mocks must load before module imports */
/**
 * Stopping a timer against real SQL (node:sqlite): one session is one row,
 * worth no more than the day it started on, and never lost or written twice.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase } from '../src/db/client';
import { resetDataGenerationsForTests } from '../src/db/dataGeneration';
import { PERSISTED_CONCEPTS } from '../src/db/persistedConcepts';
import { WIDGET_TAKEN_TIMERS_KEY } from '../src/db/repositories/activeTimerRepository';
import { finalizeTimersForPreviousDay } from '../src/hooks/useDayRolloverRefresh';
import { parseHabitConfig, PROTOCOL_VERSION, type ElementDefinition } from '../src/protocol';
import { useElementStore } from '../src/store/elementStore';
import { useEventStore } from '../src/store/eventStore';
import { loadHabitStreakForElement } from '../src/store/habitStreakFetch';
import { resetWriteEpochsForTests } from '../src/store/writeEpoch';
import { currentAppCalendarDate } from '../src/utils/dayRollover';

jest.mock('../src/db/client', () => ({ getDatabase: jest.fn() }));
jest.mock('../src/store/habitStreakFetch', () => ({
  loadHabitStreakForElement: jest.fn(async () => ({ streak: 0, failureStreak: 0, score: 40 })),
  loadHabitStreakMaps: jest.fn(async () => ({ streaks: {}, failureStreaks: {}, scores: {} })),
}));
jest.mock('../src/utils/habitHaptics', () => ({
  playHabitCompleteHaptic: jest.fn(async () => undefined),
}));
jest.mock('../src/audio/habitCompleteSound', () => ({
  playHabitCompleteChime: jest.fn(async () => undefined),
}));
jest.mock('../src/audio/habitTimerSound', () => ({
  stopHabitSound: jest.fn(async () => undefined),
}));
jest.mock('../src/kinds/habit/habitTimerLockScreen', () => ({
  stopHabitTimerLockScreenTicker: jest.fn(),
}));

type Bind = null | number | string;

function wrap(raw: DatabaseSync): SQLiteDatabase {
  return {
    execAsync: async (sql: string) => {
      raw.exec(sql);
    },
    runAsync: async (sql: string, ...params: Bind[]) => raw.prepare(sql).run(...params),
    getAllAsync: async (sql: string, ...params: Bind[]) => raw.prepare(sql).all(...params),
    getFirstAsync: async (sql: string, ...params: Bind[]) =>
      raw.prepare(sql).get(...params) ?? null,
  } as unknown as SQLiteDatabase;
}

const ddl = (name: string) => PERSISTED_CONCEPTS.find((concept) => concept.name === name)!.ddl;
const HABIT = '00000000-0000-4000-8000-00000000000a';
const config = parseHabitConfig({ trackingMode: 'timer', dailyTargetSeconds: 1800 });

let dir: string;
let raw: DatabaseSync;

interface Row {
  date: string;
  value: number;
  meta_json: string;
}
const rows = () =>
  raw.prepare('SELECT date, value, meta_json FROM events ORDER BY rowid').all() as unknown as Row[];

function dateString(daysAgo: number): string {
  const day = new Date();
  day.setDate(day.getDate() - daysAgo);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/** A session begun at `hour` local time, `daysAgo` days back. */
function sessionAt(daysAgo: number, hour: number) {
  const start = new Date();
  start.setDate(start.getDate() - daysAgo);
  start.setHours(hour, 0, 0, 0);
  return {
    startedAt: start.toISOString(),
    pausedAt: null,
    pauseOffsetMs: 0,
    calendarDate: dateString(daysAgo),
  };
}

/** A session on today that has been running for `minutes`. */
function runningFor(minutes: number) {
  return {
    startedAt: new Date(Date.now() - minutes * 60_000).toISOString(),
    pausedAt: null,
    pauseOffsetMs: 0,
    calendarDate: currentAppCalendarDate(),
  };
}

beforeEach(() => {
  // Midday, so "running for 20 minutes" never reaches back over midnight.
  jest.useFakeTimers({
    doNotFake: ['setImmediate', 'setTimeout', 'clearTimeout', 'nextTick', 'queueMicrotask'],
    now: new Date(2026, 11, 17, 12, 0, 0),
  });
  dir = mkdtempSync(join(tmpdir(), 'timer-stop-'));
  raw = new DatabaseSync(join(dir, 'lifeapp.db'), { enableForeignKeyConstraints: false });
  raw.exec(ddl('events'));
  raw.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);');
  (getDatabase as jest.Mock).mockResolvedValue(wrap(raw));
  resetDataGenerationsForTests();
  resetWriteEpochsForTests();
  useElementStore.setState({
    elements: [
      {
        id: HABIT,
        kind: 'habit',
        name: 'Study',
        config,
        protocolVersion: PROTOCOL_VERSION,
        createdAt: '2026-01-01T00:00:00.000Z',
      } as ElementDefinition,
    ],
  });
  useEventStore.setState({ dailyTotals: {}, habitDoneToday: {}, skipRowToday: {}, activeTimerSessions: {} });
});

afterEach(() => {
  raw.close();
  rmSync(dir, { recursive: true, force: true });
  jest.useRealTimers();
});

describe('stopping a timer', () => {
  it('credits a forgotten timer with no more than the rest of its own day', async () => {
    useEventStore.setState({ activeTimerSessions: { [HABIT]: sessionAt(1, 22) } });

    await useEventStore.getState().stopHabitTimer(HABIT, config);

    expect(rows()).toMatchObject([{ date: dateString(1), value: 2 * 3600 }]);
  });

  it('logs once and lets go of the session when only the streak read fails', async () => {
    useEventStore.setState({ activeTimerSessions: { [HABIT]: runningFor(20) } });
    (loadHabitStreakForElement as jest.Mock).mockRejectedValueOnce(new Error('busy'));

    await useEventStore.getState().stopHabitTimer(HABIT, config);

    expect(rows()).toHaveLength(1);
    expect(useEventStore.getState().activeTimerSessions).toEqual({});
    expect(useEventStore.getState().dailyTotals[HABIT]).toBe(20 * 60);
  });

  it('keeps the minutes when a skip is tapped in the same moment', async () => {
    useEventStore.setState({ activeTimerSessions: { [HABIT]: runningFor(20) } });

    const stop = useEventStore.getState().stopHabitTimer(HABIT, config);
    const skip = useEventStore.getState().setSkipToday(HABIT, { kind: 'habit', config }, true);
    await Promise.all([stop, skip]);

    expect(rows().filter((row) => row.value === 1200)).toHaveLength(1);
  });

  it('takes the skip off a day that time was then logged on, as the widget does', async () => {
    await useEventStore.getState().setSkipToday(HABIT, { kind: 'habit', config }, true);
    useEventStore.setState({ activeTimerSessions: { [HABIT]: runningFor(20) } });

    await useEventStore.getState().stopHabitTimer(HABIT, config);

    expect(rows()).toMatchObject([{ value: 1200 }]);
    expect(useEventStore.getState().skipRowToday[HABIT]).toBe(false);
  });

  it('does not log at rollover a session the widget took over and logged itself', async () => {
    const session = { ...sessionAt(1, 20), pausedAt: sessionAt(1, 21).startedAt };
    useEventStore.setState({ activeTimerSessions: { [HABIT]: session } });
    raw
      .prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)')
      .run(WIDGET_TAKEN_TIMERS_KEY, JSON.stringify({ [HABIT]: session.startedAt }));

    await finalizeTimersForPreviousDay(dateString(1));

    expect(rows()).toEqual([]);
    expect(useEventStore.getState().activeTimerSessions).toEqual({});
  });
});

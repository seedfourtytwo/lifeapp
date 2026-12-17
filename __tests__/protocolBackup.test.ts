/* eslint-disable import/first -- jest mocks must load before module imports */
import { getDatabase } from '../src/db/client';
import { readAppSettings, writeAppSettings } from '../src/db/appSettingsBackup';
import { clearAppData } from '../src/db/resetAppData';
import { importProtocolBundle, serializeBundle } from '../src/db/export';
import * as elementRepo from '../src/db/repositories/elementRepository';
import * as settingsRepo from '../src/db/repositories/settingsRepository';
import {
  createProtocolBundle,
  HabitConfigSchema,
  parseProtocolBundle,
  PROTOCOL_VERSION,
} from '../src/protocol';

jest.mock('../src/db/client', () => ({
  getDatabase: jest.fn(),
}));

jest.mock('../src/db/repositories/elementRepository', () => ({
  getAllElements: jest.fn(),
  insertElement: jest.fn(),
}));

jest.mock('../src/db/repositories/dashboardRepository', () => ({
  getDashboardItems: jest.fn(),
  insertDashboardItem: jest.fn(),
}));

jest.mock('../src/db/repositories/eventRepository', () => ({
  getAllEvents: jest.fn(),
  insertEvent: jest.fn(),
}));

jest.mock('../src/db/repositories/dayNoteRepository', () => ({
  getAllNotes: jest.fn(async () => []),
  insertNote: jest.fn(async () => undefined),
  deleteAllNotes: jest.fn(async () => undefined),
  deleteNotesBeforeDate: jest.fn(async () => undefined),
}));

jest.mock('../src/db/repositories/dailyJournalRepository', () => ({
  getAllJournals: jest.fn(async () => []),
  insertJournal: jest.fn(async () => undefined),
  deleteAllJournals: jest.fn(async () => undefined),
  deleteJournalsBeforeDate: jest.fn(async () => undefined),
}));

jest.mock('../src/db/repositories/journalNotebookRepository', () => ({
  getAllNotebooks: jest.fn(async () => []),
  insertNotebook: jest.fn(async () => undefined),
  ensureDefaultNotebook: jest.fn(async () => ({
    id: '550e8400-e29b-41d4-a716-446655440030',
    name: 'Journal',
    color: '#64748B',
    sortOrder: 0,
    createdAt: '2025-01-01T00:00:00.000Z',
    protocolVersion: 1,
  })),
}));

jest.mock('../src/db/repositories/settingsRepository', () => ({
  getSetting: jest.fn(),
  getSettings: jest.fn(),
  setSetting: jest.fn(),
  deleteSetting: jest.fn(),
}));

jest.mock('../src/db/repositories/calendarRepository', () => ({
  getAllCalendars: jest.fn(async () => []),
  getAllEvents: jest.fn(async () => []),
  getAllReminders: jest.fn(async () => []),
  getAllOccurrenceClears: jest.fn(async () => []),
  clearCalendarData: jest.fn(async () => undefined),
  importCalendarData: jest.fn(async () => undefined),
  ensureDefaultCalendar: jest.fn(async () => ({
    id: '550e8400-e29b-41d4-a716-446655440201',
    name: 'Personal',
    color: '#3D7EA6',
    source: 'local',
  })),
}));

jest.mock('../src/db/repositories/todoRepository', () => ({
  getAllTodos: jest.fn(async () => []),
  insertTodo: jest.fn(async () => undefined),
  deleteAllTodos: jest.fn(async () => undefined),
  deleteCompletedTodos: jest.fn(async () => undefined),
  deleteCompletedTodosBeforeDate: jest.fn(async () => undefined),
}));

jest.mock('../src/db/repositories/weatherRepository', () => ({
  clearWeatherDaily: jest.fn(async () => undefined),
}));

const habitElement = {
  id: '550e8400-e29b-41d4-a716-446655440010',
  kind: 'habit' as const,
  name: 'Meditate',
  config: HabitConfigSchema.parse({
    timeSlot: 'anytime',
    trackingMode: 'boolean',
  }),
  protocolVersion: PROTOCOL_VERSION,
  createdAt: '2025-01-01T00:00:00.000Z',
  archivedAt: null,
};

describe('protocol backup settings', () => {
  const db = {
    withTransactionAsync: jest.fn(async (fn: () => Promise<void>) => fn()),
    runAsync: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (getDatabase as jest.Mock).mockResolvedValue(db);
    (settingsRepo.getSettings as jest.Mock).mockResolvedValue(new Map());
    (settingsRepo.getSetting as jest.Mock).mockResolvedValue(null);
  });

  it('includes validated app settings in export bundles', () => {
    const bundle = createProtocolBundle({
      elements: [habitElement],
      dashboard: [],
      events: [],
      settings: {
        themeMode: 'dark',
        eveningCheckInEnabled: true,
        eveningCheckInTime: '21:30',
      },
    });

    expect(parseProtocolBundle(bundle)).toEqual(bundle);
    expect(JSON.parse(serializeBundle(bundle)).settings).toEqual({
      themeMode: 'dark',
      eveningCheckInEnabled: true,
      eveningCheckInTime: '21:30',
    });
  });

  it('maps legacy habitRemindersEnabled on import parse', () => {
    const legacy = {
      protocolVersion: PROTOCOL_VERSION,
      exportedAt: '2025-01-01T00:00:00.000Z',
      elements: [habitElement],
      dashboard: [],
      events: [],
      settings: {
        themeMode: 'light' as const,
        habitRemindersEnabled: true,
      },
    };

    expect(parseProtocolBundle(legacy).settings).toEqual({
      themeMode: 'light',
      eveningCheckInEnabled: true,
    });
  });

  it('imports a backup made under the retired cartoon theme as system', () => {
    const legacy = {
      protocolVersion: PROTOCOL_VERSION,
      exportedAt: '2025-01-01T00:00:00.000Z',
      elements: [habitElement],
      dashboard: [],
      events: [],
      settings: { themeMode: 'cartoon' },
    };

    const parsed = parseProtocolBundle(legacy);
    expect(parsed.settings).toEqual({ themeMode: 'system' });
    expect(parsed.elements).toHaveLength(1);
  });

  it('strips unknown legacy settings keys', () => {
    const legacy = {
      protocolVersion: PROTOCOL_VERSION,
      exportedAt: '2025-01-01T00:00:00.000Z',
      elements: [habitElement],
      dashboard: [],
      events: [],
      settings: {
        themeMode: 'light' as const,
        dailyViewFilter: 'remaining',
        dailyArrangeMode: 'order',
      },
    };

    expect(parseProtocolBundle(legacy).settings).toEqual({ themeMode: 'light' });
  });

  it('accepts older backups without settings', () => {
    const legacy = {
      protocolVersion: PROTOCOL_VERSION,
      exportedAt: '2025-01-01T00:00:00.000Z',
      elements: [habitElement],
      dashboard: [],
      events: [],
    };

    expect(parseProtocolBundle(legacy).settings).toBeUndefined();
  });

  it('reads theme and evening check-in settings from SQLite', async () => {
    const values: Record<string, string | null> = {
      theme_mode: 'dark',
      evening_check_in_enabled: 'true',
      evening_check_in_time: '19:45',
      morning_nudge_enabled: 'true',
      morning_nudge_time: '08:30',
    };
    (settingsRepo.getSettings as jest.Mock).mockImplementation(
      async (_db: unknown, keys: readonly string[]) => {
        const map = new Map<string, string | null>();
        for (const key of keys) {
          map.set(key, values[key] ?? null);
        }
        return map;
      },
    );

    await expect(readAppSettings(db as never)).resolves.toEqual({
      themeMode: 'dark',
      eveningCheckInEnabled: true,
      eveningCheckInTime: '19:45',
      morningNudgeEnabled: true,
      morningNudgeTime: '08:30',
    });
  });

  it('falls back to legacy habit_reminders_enabled when reading settings', async () => {
    const values: Record<string, string | null> = {
      theme_mode: 'dark',
      habit_reminders_enabled: 'true',
    };
    (settingsRepo.getSettings as jest.Mock).mockImplementation(
      async (_db: unknown, keys: readonly string[]) => {
        const map = new Map<string, string | null>();
        for (const key of keys) {
          map.set(key, values[key] ?? null);
        }
        return map;
      },
    );

    await expect(readAppSettings(db as never)).resolves.toEqual({
      themeMode: 'dark',
      eveningCheckInEnabled: true,
    });
  });

  it('reads a phone still set to the retired cartoon theme as system', async () => {
    (settingsRepo.getSettings as jest.Mock).mockImplementation(
      async (_db: unknown, keys: readonly string[]) =>
        new Map(keys.map((key) => [key, key === 'theme_mode' ? 'cartoon' : null])),
    );

    await expect(readAppSettings(db as never)).resolves.toEqual({ themeMode: 'system' });
  });

  it('writes settings during import', async () => {
    await writeAppSettings(db as never, {
      themeMode: 'light',
      eveningCheckInEnabled: false,
      eveningCheckInTime: '20:00',
    });

    expect(settingsRepo.setSetting).toHaveBeenCalledWith(db, 'theme_mode', 'light');
    expect(settingsRepo.setSetting).toHaveBeenCalledWith(
      db,
      'evening_check_in_enabled',
      'false',
    );
    expect(settingsRepo.setSetting).toHaveBeenCalledWith(
      db,
      'evening_check_in_time',
      '20:00',
    );
  });

  it('restores the morning nudge', async () => {
    await writeAppSettings(db as never, { morningNudgeEnabled: true, morningNudgeTime: '08:30' });
    expect(settingsRepo.setSetting).toHaveBeenCalledWith(db, 'morning_nudge_enabled', 'true');
    expect(settingsRepo.setSetting).toHaveBeenCalledWith(db, 'morning_nudge_time', '08:30');
  });

  it('imports settings together with protocol data', async () => {
    const bundle = createProtocolBundle({
      elements: [habitElement],
      dashboard: [],
      events: [],
      settings: {
        themeMode: 'dark',
        eveningCheckInEnabled: true,
        eveningCheckInTime: '21:00',
      },
    });

    await importProtocolBundle(bundle);

    expect(settingsRepo.setSetting).toHaveBeenCalledWith(db, 'theme_mode', 'dark');
    expect(settingsRepo.setSetting).toHaveBeenCalledWith(
      db,
      'evening_check_in_enabled',
      'true',
    );
    expect(settingsRepo.setSetting).toHaveBeenCalledWith(
      db,
      'evening_check_in_time',
      '21:00',
    );
    expect(elementRepo.insertElement).toHaveBeenCalledWith(db, habitElement);
  });

  it('imports day notes with protocol data', async () => {
    const dayNoteRepo = jest.requireMock('../src/db/repositories/dayNoteRepository') as {
      insertNote: jest.Mock;
    };
    const note = {
      id: '550e8400-e29b-41d4-a716-446655440030',
      elementId: habitElement.id,
      date: '2025-01-02',
      body: 'Felt focused',
      updatedAt: '2025-01-02T18:00:00.000Z',
      protocolVersion: PROTOCOL_VERSION,
    };
    const bundle = createProtocolBundle({
      elements: [habitElement],
      dashboard: [],
      events: [],
      dayNotes: [note],
    });

    await importProtocolBundle(bundle);

    expect(dayNoteRepo.insertNote).toHaveBeenCalledWith(db, note);
  });

  it('imports daily journals with protocol data', async () => {
    const dailyJournalRepo = jest.requireMock(
      '../src/db/repositories/dailyJournalRepository',
    ) as {
      insertJournal: jest.Mock;
    };
    const journal = {
      id: '550e8400-e29b-41d4-a716-446655440040',
      notebookId: '550e8400-e29b-41d4-a716-446655440030',
      date: '2025-01-02',
      body: 'Quiet morning',
      sortOrder: 0,
      createdAt: '2025-01-02T21:00:00.000Z',
      updatedAt: '2025-01-02T21:00:00.000Z',
      protocolVersion: PROTOCOL_VERSION,
    };
    const notebook = {
      id: '550e8400-e29b-41d4-a716-446655440030',
      name: 'Journal',
      color: '#64748B' as const,
      sortOrder: 0,
      createdAt: '2025-01-01T00:00:00.000Z',
      protocolVersion: PROTOCOL_VERSION,
    };
    const bundle = createProtocolBundle({
      elements: [],
      dashboard: [],
      events: [],
      journalNotebooks: [notebook],
      dailyJournals: [journal],
    });

    await importProtocolBundle(bundle);

    const notebookRepo = jest.requireMock(
      '../src/db/repositories/journalNotebookRepository',
    ) as { insertNotebook: jest.Mock };
    expect(notebookRepo.insertNotebook).toHaveBeenCalled();
    expect(dailyJournalRepo.insertJournal).toHaveBeenCalledWith(db, journal);
  });

  it('clears protocol tables, calendar, and app settings', async () => {
    await clearAppData({
      activityHistory: true,
      activityPeriod: { kind: 'all' },
      calendar: true,
      weather: true,
      preferences: true,
      definitions: true,
    });

    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM daily_journals');
    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM journal_notebooks');
    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM day_notes');
    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM events');
    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM dashboard_items');
    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM elements');
    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM app_settings');
  });

  it('replaces every todo on import, open ones included', async () => {
    const todoRepo = jest.requireMock('../src/db/repositories/todoRepository') as {
      deleteAllTodos: jest.Mock;
      insertTodo: jest.Mock;
    };
    const imported = {
      id: '550e8400-e29b-41d4-a716-446655440050',
      title: 'Imported todo',
      note: null,
      dueDate: null,
      sortOrder: 0,
      createdAt: '2026-08-20T09:00:00.000Z',
      completedAt: null,
      protocolVersion: PROTOCOL_VERSION,
    };
    const bundle = createProtocolBundle({
      elements: [],
      dashboard: [],
      events: [],
      todos: [imported],
    });

    await importProtocolBundle(bundle);

    expect(todoRepo.deleteAllTodos).toHaveBeenCalled();
    expect(todoRepo.insertTodo).toHaveBeenCalledWith(db, imported);
  });

  it('keeps open todos when only habits and counters are removed', async () => {
    const todoRepo = jest.requireMock('../src/db/repositories/todoRepository') as {
      deleteAllTodos: jest.Mock;
      deleteCompletedTodos: jest.Mock;
    };

    await clearAppData({
      activityHistory: true,
      activityPeriod: { kind: 'all' },
      calendar: false,
      weather: false,
      preferences: false,
      definitions: true,
    });

    expect(todoRepo.deleteCompletedTodos).toHaveBeenCalled();
    expect(todoRepo.deleteAllTodos).not.toHaveBeenCalled();
  });

  it('clears preferences before importing a backup', async () => {
    const bundle = createProtocolBundle({
      elements: [],
      dashboard: [],
      events: [],
      settings: { themeMode: 'light' },
    });

    await importProtocolBundle(bundle);

    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM app_settings');
    expect(settingsRepo.setSetting).toHaveBeenCalledWith(db, 'theme_mode', 'light');
  });
});

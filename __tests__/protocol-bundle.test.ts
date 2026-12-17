import {
  createProtocolBundle,
  CounterConfigSchema,
  HabitConfigSchema,
  parseProtocolBundle,
  PROTOCOL_VERSION,
  validateEventForElement,
  validateBundleEventLinks,
  chartPlotValue,
  chartUnitLabel,
  getDailyValueSemantics,
  isElementDayComplete,
} from '../src/protocol';

describe('Life Protocol bundle', () => {
  const habitElement = {
    id: '550e8400-e29b-41d4-a716-446655440010',
    kind: 'habit' as const,
    name: 'Meditate',
    config: HabitConfigSchema.parse({
      timeSlot: 'anytime',
      trackingMode: 'timer',
      dailyTargetSeconds: 900,
    }),
    protocolVersion: PROTOCOL_VERSION,
    createdAt: '2025-01-01T00:00:00.000Z',
  };

  it('validates a complete export bundle', () => {
    const bundle = createProtocolBundle({
      elements: [habitElement],
      dashboard: [],
      events: [
        {
          id: '550e8400-e29b-41d4-a716-446655440011',
          elementId: habitElement.id,
          timestamp: '2025-01-02T10:00:00.000Z',
          date: '2025-01-02',
          value: 900,
          meta: {
            source: 'timer_session',
            startedAt: '2025-01-02T09:45:00.000Z',
            endedAt: '2025-01-02T10:00:00.000Z',
            durationSeconds: 900,
          },
          protocolVersion: PROTOCOL_VERSION,
        },
      ],
    });

    expect(bundle.protocolVersion).toBe(1);
    expect(parseProtocolBundle(bundle)).toEqual(bundle);
  });

  it('round-trips a times-a-week habit and skip rows for a habit and a counter', () => {
    const weekly = {
      ...habitElement,
      id: '550e8400-e29b-41d4-a716-446655440020',
      config: HabitConfigSchema.parse({
        trackingMode: 'boolean',
        schedule: { type: 'times_per_week', times: 3 },
      }),
    };
    const counter = {
      id: '550e8400-e29b-41d4-a716-446655440021',
      kind: 'counter' as const,
      name: 'Push-ups',
      config: CounterConfigSchema.parse({ unit: 'reps', quickIncrements: [10], dailyTarget: 50 }),
      protocolVersion: PROTOCOL_VERSION,
      createdAt: '2025-01-01T00:00:00.000Z',
    };
    const skipRow = (id: string, elementId: string) => ({
      id,
      elementId,
      timestamp: '2025-01-02T10:00:00.000Z',
      date: '2025-01-02',
      value: 0,
      meta: { source: 'skip' },
      protocolVersion: PROTOCOL_VERSION,
    });
    const bundle = createProtocolBundle({
      elements: [habitElement, weekly, counter],
      dashboard: [],
      events: [
        skipRow('550e8400-e29b-41d4-a716-446655440022', habitElement.id),
        skipRow('550e8400-e29b-41d4-a716-446655440023', weekly.id),
        skipRow('550e8400-e29b-41d4-a716-446655440024', counter.id),
      ],
    });
    expect(parseProtocolBundle(JSON.parse(JSON.stringify(bundle)))).toEqual(bundle);
  });

  it('rejects a times-a-week schedule outside 1–6', () => {
    for (const times of [0, 7]) {
      expect(() =>
        HabitConfigSchema.parse({ schedule: { type: 'times_per_week', times } }),
      ).toThrow();
    }
  });

  it('rejects a skip row that carries a value', () => {
    expect(() =>
      validateEventForElement(habitElement, {
        id: '550e8400-e29b-41d4-a716-446655440025',
        elementId: habitElement.id,
        timestamp: '2025-01-02T10:00:00.000Z',
        date: '2025-01-02',
        value: 1,
        meta: { source: 'skip' },
        protocolVersion: PROTOCOL_VERSION,
      }),
    ).toThrow(/value 0/);
  });

  it('rejects events that reference missing elements', () => {
    expect(() =>
      createProtocolBundle({
        elements: [],
        dashboard: [],
        events: [
          {
            id: '550e8400-e29b-41d4-a716-446655440012',
            elementId: habitElement.id,
            timestamp: '2025-01-02T10:00:00.000Z',
            date: '2025-01-02',
            value: 1,
            protocolVersion: PROTOCOL_VERSION,
          },
        ],
      }),
    ).toThrow(/unknown element/);
  });

  // A habit can be switched between check-off and timer after it has history.
  // The old rows are legitimate, and a backup must never be refused over them.
  it.each([
    [
      'timer sessions on a habit that is now a check-off',
      'boolean' as const,
      60,
      {
        source: 'timer_session',
        startedAt: '2025-01-02T09:45:00.000Z',
        endedAt: '2025-01-02T10:00:00.000Z',
        durationSeconds: 60,
      },
    ],
    ['ticks on a habit that is now a timer', 'timer' as const, 1, { source: 'habit_tick' }],
  ])('accepts %s', (_label, trackingMode, value, meta) => {
    const habit = {
      ...habitElement,
      id: '550e8400-e29b-41d4-a716-446655440013',
      config: HabitConfigSchema.parse({ timeSlot: 'anytime', trackingMode }),
    };
    const event = {
      id: '550e8400-e29b-41d4-a716-446655440014',
      elementId: habit.id,
      timestamp: '2025-01-02T10:00:00.000Z',
      date: '2025-01-02',
      value,
      meta,
      protocolVersion: PROTOCOL_VERSION,
    };

    const bundle = createProtocolBundle({ elements: [habit], dashboard: [], events: [event] });
    expect(parseProtocolBundle(JSON.parse(JSON.stringify(bundle))).events).toHaveLength(1);
  });
});

describe('daily value semantics', () => {
  it('describes timer habits in seconds', () => {
    const semantics = getDailyValueSemantics({
      id: '550e8400-e29b-41d4-a716-446655440020',
      kind: 'habit',
      name: 'Meditate',
      config: HabitConfigSchema.parse({ timeSlot: 'anytime', trackingMode: 'timer' }),
      protocolVersion: PROTOCOL_VERSION,
      createdAt: '2025-01-01T00:00:00.000Z',
    });
    expect(semantics.unit).toBe('seconds');
  });

  it('marks timer habit complete when goal is met', () => {
    const element = {
      id: '550e8400-e29b-41d4-a716-446655440021',
      kind: 'habit' as const,
      name: 'Meditate',
      config: HabitConfigSchema.parse({
        timeSlot: 'anytime',
        trackingMode: 'timer',
        dailyTargetSeconds: 900,
      }),
      protocolVersion: PROTOCOL_VERSION,
      createdAt: '2025-01-01T00:00:00.000Z',
    };
    expect(isElementDayComplete(element, 900)).toBe(true);
    expect(isElementDayComplete(element, 899)).toBe(false);
  });
});

describe('chart plot value + unit label', () => {
  const counterElement = {
    id: '550e8400-e29b-41d4-a716-446655440030',
    kind: 'counter' as const,
    name: 'Pushups',
    config: CounterConfigSchema.parse({ unit: 'reps', quickIncrements: [1, 5, 10] }),
    protocolVersion: PROTOCOL_VERSION,
    createdAt: '2025-01-01T00:00:00.000Z',
  };

  const booleanHabitElement = {
    id: '550e8400-e29b-41d4-a716-446655440031',
    kind: 'habit' as const,
    name: 'Read',
    config: HabitConfigSchema.parse({ timeSlot: 'anytime', trackingMode: 'boolean' }),
    protocolVersion: PROTOCOL_VERSION,
    createdAt: '2025-01-01T00:00:00.000Z',
  };

  const timerHabitElement = {
    id: '550e8400-e29b-41d4-a716-446655440032',
    kind: 'habit' as const,
    name: 'Meditate',
    config: HabitConfigSchema.parse({
      timeSlot: 'anytime',
      trackingMode: 'timer',
      dailyTargetSeconds: 900,
    }),
    protocolVersion: PROTOCOL_VERSION,
    createdAt: '2025-01-01T00:00:00.000Z',
  };

  it('plots a counter total as-is, labeled with its configured unit', () => {
    expect(chartPlotValue(counterElement, 12)).toBe(12);
    expect(chartUnitLabel(counterElement)).toBe('reps');
  });

  it('plots a boolean habit as 0/1, labeled "done"', () => {
    expect(chartPlotValue(booleanHabitElement, 1)).toBe(1);
    expect(chartPlotValue(booleanHabitElement, 0)).toBe(0);
    expect(chartUnitLabel(booleanHabitElement)).toBe('done');
  });

  it('plots a timer habit in rounded minutes, labeled "min"', () => {
    expect(chartPlotValue(timerHabitElement, 90)).toBe(2);
    expect(chartPlotValue(timerHabitElement, 89)).toBe(1);
    expect(chartUnitLabel(timerHabitElement)).toBe('min');
  });
});

describe('validateBundleEventLinks', () => {
  it('validates linked events in bulk', () => {
    const element = {
      id: '550e8400-e29b-41d4-a716-446655440030',
      kind: 'habit' as const,
      name: 'Read',
      config: HabitConfigSchema.parse({ timeSlot: 'evening', trackingMode: 'boolean' }),
      protocolVersion: PROTOCOL_VERSION,
      createdAt: '2025-01-01T00:00:00.000Z',
    };

    expect(() =>
      validateBundleEventLinks([element], [
        {
          id: '550e8400-e29b-41d4-a716-446655440031',
          elementId: element.id,
          timestamp: '2025-01-02T21:00:00.000Z',
          date: '2025-01-02',
          value: 1,
          meta: { source: 'habit_tick' },
          protocolVersion: PROTOCOL_VERSION,
        },
      ]),
    ).not.toThrow();
  });
});

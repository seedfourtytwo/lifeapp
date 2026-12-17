/**
 * A todo write that fails says so and keeps the words; a todo ticked by mistake
 * on an earlier day can be put back from the finished list.
 */
import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { PaperProvider } from 'react-native-paper';
import '../src/i18n';
import { attachConfirmHost, settleConfirm, type SheetRequest } from '../src/components/sheet/confirm';
import type { Todo } from '../src/protocol';
import TodoHistoryScreen from '../src/screens/TodoHistoryScreen';
import { useTodayTodos, type TodayTodos } from '../src/screens/today/useTodayTodos';
import { useTodoStore } from '../src/store/todoStore';
import * as todoRepo from '../src/db/repositories/todoRepository';

jest.mock('../src/db/client', () => ({ getDatabase: jest.fn(async () => ({})) }));
jest.mock('../src/utils/habitHaptics', () => ({ playHabitCompleteHaptic: jest.fn() }));
jest.mock('../src/db/repositories/todoRepository', () => ({
  getOpenTodos: jest.fn(async () => []),
  getCompletedTodos: jest.fn(async () => []),
}));

let asked: SheetRequest[] = [];
let detach: () => void;
let tree: ReactTestRenderer;
const original = useTodoStore.getState();

beforeEach(() => {
  asked = [];
  detach = attachConfirmHost((request) => {
    if (request) asked.push(request);
  });
});

afterEach(() => {
  act(() => tree.unmount());
  detach();
  useTodoStore.setState(original);
});

it('gives the typed words back when a quick-add fails', async () => {
  useTodoStore.setState({ create: jest.fn(async () => Promise.reject(new Error('disk full'))) });
  let todos!: TodayTodos;
  const bar = { offer: jest.fn() } as never;
  function Probe() {
    todos = useTodayTodos('2026-12-17', bar);
    return null;
  }
  await act(async () => {
    tree = TestRenderer.create(React.createElement(Probe));
  });
  act(() => todos.setDraftTitle('buy kefir grains'));
  await act(async () => {
    todos.submitDraft();
  });
  expect(todos.draftTitle).toBe('buy kefir grains');
  expect(asked).toMatchObject([{ kind: 'notify', message: 'disk full' }]);
});

it('puts a finished todo back after asking', async () => {
  const setCompleted = jest.fn(async () => undefined);
  useTodoStore.setState({ setCompleted });
  const done = {
    id: 't1',
    title: 'Call the garage',
    completedAt: '2026-12-10T09:00:00.000Z',
  } as Todo;
  (todoRepo.getCompletedTodos as jest.Mock).mockResolvedValue([done]);
  await act(async () => {
    tree = TestRenderer.create(
      React.createElement(PaperProvider, null, React.createElement(TodoHistoryScreen)),
    );
  });
  const row = tree.root
    .findAll((node) => typeof node.props.onPress === 'function')
    .find((node) => String(node.props.accessibilityLabel).includes('Call the garage'));
  await act(async () => {
    (row?.props.onPress as () => void)();
  });
  expect(setCompleted).not.toHaveBeenCalled();
  expect(asked).toHaveLength(1);
  await act(async () => {
    settleConfirm(true);
  });
  expect(setCompleted).toHaveBeenCalledWith('t1', false);
});

/**
 * The note sheet, rendered.
 *
 * It is a Paper modal in a portal, which sits above the navigation stack: a
 * screen pushed over it does not cover it, so it closes itself when its own
 * screen loses focus. Android draws edge to edge, so the window no longer
 * shrinks for the keyboard — the sheet lifts itself by the keyboard's height.
 * A quick dictation (opened by a mic glyph) is filed by Done, without a second
 * tap on Save.
 */
import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { AppState, Keyboard, StyleSheet } from 'react-native';
import { IconButton, Modal, PaperProvider, TouchableRipple } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import '../src/i18n';
import { sheetBottomPadding } from '../src/components/sheet/sheetGesture';
import { useNoteEditorPersist } from '../src/notes/useNoteEditorPersist';
import { getThemeDecorations } from '../src/theme/decorations';

const mockFocus = { current: true };
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => mockFocus.current,
}));

const mockField = {
  supported: true,
  listening: false,
  capturing: false,
  starting: false,
  finishing: false,
  sessionOpen: false,
  busy: false,
  live: null,
  liveChars: 0,
  notice: null,
  error: null,
  status: null,
  micDisabled: false,
  start: jest.fn(),
  finish: jest.fn(),
  cancel: jest.fn(),
  clearNotices: jest.fn(),
  reset: jest.fn(),
};
const mockOptions = { current: null as null | { onChangeText: (t: string) => void; onFinished?: () => void } };
jest.mock('../src/dictation/useDictationField', () => ({
  useDictationField: (options: { onChangeText: (t: string) => void; onFinished?: () => void }) => {
    mockOptions.current = options;
    return mockField;
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires */
const NoteEditorSheet = require('../src/notes/NoteEditorSheet').default;
const NoteEditorChapterBar = require('../src/notes/NoteEditorChapterBar').default;
const { NoteEditorActions } = require('../src/notes/NoteEditorActions');
/* eslint-enable @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires */

type Listener = (event: { endCoordinates: { height: number } }) => void;
const listeners = new Map<string, Listener[]>();
let addListener: jest.SpyInstance;

const mounted: ReactTestRenderer[] = [];

function wrap(child: React.ReactElement) {
  return React.createElement(
    SafeAreaProvider,
    {
      initialMetrics: {
        frame: { x: 0, y: 0, width: 400, height: 800 },
        insets: { top: 24, left: 0, right: 0, bottom: 48 },
      },
    },
    React.createElement(PaperProvider, null, child),
  );
}

function renderSheet(props: Record<string, unknown> = {}) {
  const onDismiss = jest.fn();
  const onSave = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      wrap(
        React.createElement(NoteEditorSheet, {
          visible: true,
          date: '2026-11-04',
          trackerName: 'Meditate',
          initialBody: '',
          sessionKey: 'tracker:1:2026-11-04',
          onDismiss,
          onSave,
          ...props,
        }),
      ),
    );
  });
  mounted.push(tree);
  return { tree, onDismiss, onSave };
}

beforeEach(() => {
  listeners.clear();
  addListener = jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: Listener) => {
    listeners.set(name, [...(listeners.get(name) ?? []), fn]);
    return { remove: () => listeners.set(name, (listeners.get(name) ?? []).filter((l) => l !== fn)) };
  }) as never);
});

afterEach(() => {
  act(() => {
    while (mounted.length) mounted.pop()?.unmount();
  });
  addListener.mockRestore();
  mockFocus.current = true;
  jest.clearAllMocks();
});

function emit(names: string[], height: number) {
  act(() => {
    for (const name of names) for (const fn of listeners.get(name) ?? []) fn({ endCoordinates: { height } });
  });
}

type SheetBox = {
  paddingBottom?: number;
  borderTopLeftRadius?: number;
  borderTopRightRadius?: number;
};

function sheetStyle(tree: ReactTestRenderer): SheetBox {
  return StyleSheet.flatten(tree.root.findByType(Modal).props.contentContainerStyle) as SheetBox;
}

/** The safe-area bottom inset `wrap` gives every render. */
const SAFE_BOTTOM = 48;

describe('note sheet and the keyboard', () => {
  it('pads itself over the keyboard, and settles back on the nav bar when it hides', () => {
    const { tree } = renderSheet();
    const resting = sheetBottomPadding({ keyboardHeight: 0, safeBottom: SAFE_BOTTOM });
    expect(sheetStyle(tree).paddingBottom).toBe(resting);
    emit(['keyboardWillShow', 'keyboardDidShow'], 300);
    expect(sheetStyle(tree).paddingBottom).toBe(
      sheetBottomPadding({ keyboardHeight: 300, safeBottom: SAFE_BOTTOM }),
    );
    emit(['keyboardWillHide', 'keyboardDidHide'], 0);
    expect(sheetStyle(tree).paddingBottom).toBe(resting);
  });
});

describe('note sheet frame', () => {
  it('rises from the bottom edge like every other sheet: grabber, sheet radius', () => {
    const { tree } = renderSheet();
    const radius = getThemeDecorations('light').radius.xl;
    expect(sheetStyle(tree)).toMatchObject({
      borderTopLeftRadius: radius,
      borderTopRightRadius: radius,
    });
    const grabber = tree.root.findAll((node) => node.props.testID === 'note-sheet-grabber')[0];
    expect(StyleSheet.flatten(grabber.props.style)).toMatchObject({ width: 36, height: 4 });
    const wrap = StyleSheet.flatten(tree.root.findByType(Modal).props.style) as {
      justifyContent?: string;
    };
    expect(wrap.justifyContent).toBe('flex-end');
  });
});

describe('note sheet and navigation', () => {
  it('closes when its screen loses focus', () => {
    const { tree, onDismiss } = renderSheet();
    expect(onDismiss).not.toHaveBeenCalled();
    mockFocus.current = false;
    act(() => {
      tree.update(
        wrap(
          React.createElement(NoteEditorSheet, {
            visible: true,
            date: '2026-11-04',
            trackerName: 'Meditate',
            initialBody: '',
            sessionKey: 'tracker:1:2026-11-04',
            onDismiss,
            onSave: jest.fn(),
          }),
        ),
      );
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('does nothing when closed and out of focus', () => {
    mockFocus.current = false;
    const { onDismiss } = renderSheet({ visible: false });
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

describe('closing while dictating', () => {
  function close(tree: ReactTestRenderer) {
    act(() => {
      (tree.root.findByType(Modal).props.onDismiss as () => void)();
    });
  }

  afterEach(() => {
    mockField.sessionOpen = false;
  });

  it('commits what was said before it closes', () => {
    mockField.sessionOpen = true;
    const onPersist = jest.fn(async () => true);
    const { tree, onDismiss } = renderSheet({ onPersist });

    close(tree);
    expect(mockField.finish).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => {
      mockOptions.current?.onChangeText('said before closing');
    });
    act(() => {
      mockOptions.current?.onFinished?.();
    });
    expect(onPersist).toHaveBeenCalledWith('said before closing');
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('closes at once on a second press, so a stuck take never traps the sheet', () => {
    mockField.sessionOpen = true;
    const { tree, onDismiss } = renderSheet();
    close(tree);
    close(tree);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('typed text and leaving the app', () => {
  it('writes a pending autosave when the app goes to the background', () => {
    const changes: ((state: string) => void)[] = [];
    // Once only: React Native's own jest stub must be back for the next mount.
    (AppState.addEventListener as jest.Mock).mockImplementationOnce(
      (_type: string, fn: (state: string) => void) => {
        changes.push(fn);
        return { remove: () => undefined };
      },
    );
    let hook!: ReturnType<typeof useNoteEditorPersist>;
    const onPersist = jest.fn(async () => true);
    function Probe() {
      hook = useNoteEditorPersist({
        visible: true,
        date: '2026-11-04',
        sessionKey: 'k',
        initialBody: '',
        onPersist,
      });
      return null;
    }
    act(() => {
      mounted.push(TestRenderer.create(React.createElement(Probe)));
    });
    act(() => {
      hook.draftRef.current = 'half a thought';
      hook.schedulePersist();
    });
    expect(onPersist).not.toHaveBeenCalled();
    act(() => {
      for (const change of changes) change('background');
    });
    expect(onPersist).toHaveBeenCalledWith('half a thought');
  });

  it('offers the same text again after a save that failed', async () => {
    let hook!: ReturnType<typeof useNoteEditorPersist>;
    const onPersist = jest.fn(async () => false);
    function Probe() {
      hook = useNoteEditorPersist({
        visible: true,
        date: '2026-11-04',
        sessionKey: 'k',
        initialBody: '',
        onPersist,
      });
      return null;
    }
    act(() => {
      mounted.push(TestRenderer.create(React.createElement(Probe)));
    });
    await act(async () => {
      hook.draftRef.current = 'kept';
      hook.flushPendingPersist();
    });
    await act(async () => {
      hook.flushPendingPersist();
    });
    expect(onPersist).toHaveBeenCalledTimes(2);
  });
});

describe('Done on a quick dictation', () => {
  function sayAndPressDone(tree: ReactTestRenderer, words: string) {
    act(() => {
      mockOptions.current?.onChangeText(words);
    });
    act(() => {
      (tree.root.findByType(NoteEditorActions).props.onDone as () => void)();
    });
    act(() => {
      mockOptions.current?.onFinished?.();
    });
  }

  it('files the note without a second tap on Save', () => {
    const { tree, onSave } = renderSheet({ autoStartDictation: true });
    sayAndPressDone(tree, 'Calm, ten minutes');
    expect(mockField.finish).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('Calm, ten minutes');
  });

  it('keeps the sheet open when the take ended on its own', () => {
    const { onSave } = renderSheet({ autoStartDictation: true });
    act(() => {
      mockOptions.current?.onChangeText('cut off');
    });
    act(() => {
      mockOptions.current?.onFinished?.();
    });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('keeps the sheet open in a note opened to write in', () => {
    const { tree, onSave } = renderSheet({ autoStartDictation: false });
    sayAndPressDone(tree, 'one more take to come');
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('chapter bar', () => {
  it('gives every control a 48dp target', () => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        wrap(
          React.createElement(NoteEditorChapterBar, {
            chapters: [
              { id: 'a', body: 'Morning walk' },
              { id: 'b', body: 'Evening' },
            ],
            activeId: 'a',
            index: 0,
            total: 2,
            isDraft: false,
            locked: false,
            onSelect: jest.fn(),
            onAdd: jest.fn(),
            onDelete: jest.fn(),
          }),
        ),
      );
    });
    mounted.push(tree);
    type Box = { width?: number; height?: number; minHeight?: number };
    const box = (style: unknown) => StyleSheet.flatten(style) as Box;
    const steps = tree.root.findAllByType(IconButton);
    expect(steps).toHaveLength(4);
    for (const step of steps) {
      expect(box(step.props.style).width).toBeGreaterThanOrEqual(48);
      expect(box(step.props.style).height).toBeGreaterThanOrEqual(48);
    }
    // The jump control is the one ripple that is not inside an icon button.
    const [jump] = tree.root
      .findAllByType(TouchableRipple)
      .filter((node) => !steps.some((step) => step.findAll((inner) => inner === node).length > 0));
    expect(box(jump.props.style).minHeight).toBeGreaterThanOrEqual(48);
  });
});

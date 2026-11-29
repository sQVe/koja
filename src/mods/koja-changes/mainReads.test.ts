import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

import {
  chainable,
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from '../../../tests/moduleFakes.ts';
import { clearSharedScans } from './scans.ts';

interface Watch {
  pending: boolean;
  cancelled: boolean;
  resolve: (paths: string[]) => void;
}

interface RenderedList {
  files: { path: string }[];
  line: { kind: string; text: string } | null;
}

interface ChangesView {
  init: (props: unknown, cx: unknown) => void;
  render: (cx: unknown) => unknown;
  refresh: (cx: unknown, force?: boolean) => void;
}

interface TaskRecord {
  done: boolean;
  cancelled: boolean;
}

let cwd = '/repo/a';

let terminal: string | null = null;

let windowVisible: boolean | null = true;

let failIdentity: string | null = null;

let statusText = ' M a.ts\0 M b.ts\0';

let statusThrows: unknown = null;

let blockIdentity = false;

let identityGate: (() => void) | null = null;

let statusReads = 0;

let numstatReads = 0;

let rendering = false;

let timerHandler: ((cx: unknown) => void) | null = null;

let renderedList: RenderedList | null = null;

const clock = { now: 1000000 };

const realNow = Date.now;

const watchers: Watch[] = [];

const spawnErrors: unknown[] = [];

const spawned: TaskRecord[] = [];

const inputValue = { text: '' };

const input = {
  on: () => undefined,
  value: () => inputValue.text,
  set_value: (next: string) => {
    inputValue.text = next;
  },
};

const notify = (): void => {
  if (rendering) {
    throw new Error('cx.notify() is not allowed during the `render` phase');
  }
};

const sleepFor =
  (task: TaskRecord) =>
  async (milliseconds = 0): Promise<void> => {
    if (task.cancelled) {
      await new Promise<void>(() => {
        // A cancelled task never settles, so its body stops here.
      });
    }

    clock.now += milliseconds;
  };

const context: {
  notify: () => void;
  focus_handle: () => { focus: () => void };
  sleep: (milliseconds?: number) => Promise<void>;
  spawn: (callback: (cx: unknown) => Promise<void>) => {
    is_done: () => boolean;
    cancel: () => void;
  };
} = {
  notify,
  focus_handle: () => ({ focus: () => undefined }),
  sleep: sleepFor({ done: false, cancelled: false }),
  spawn: (callback) => {
    const record: TaskRecord = { done: false, cancelled: false };

    spawned.push(record);

    const taskContext = { ...context, sleep: sleepFor(record) };

    void callback(taskContext)
      .catch((error: unknown) => {
        spawnErrors.push(error);
      })
      .finally(() => {
        record.done = true;
      });

    return {
      is_done: () => record.done,
      cancel: () => {
        record.cancelled = true;
        record.done = true;
      },
    };
  },
};

await mock.module('gpui-base', () =>
  gpuiBaseFake({
    InputState: { new: () => input },
    v_flex: chainable,
  }),
);

await mock.module('gpui-kit', () => gpuiKitFake());

await mock.module('herdr', () =>
  herdrFake({
    checking: () => false,
    exec: async (_command: string, args: string[]) => {
      if (args.includes('--is-bare-repository')) {
        if (failIdentity !== null) {
          return { code: 128, stdout: '', stderr: failIdentity };
        }

        if (blockIdentity) {
          await new Promise<void>((resolve) => {
            identityGate = resolve;
          });
        }

        return { code: 0, stdout: 'false\nfalse\n/repo/.git\n/repo/.git\n', stderr: '' };
      }

      if (args.includes('--show-toplevel')) {
        return { code: 0, stdout: '/repo\n', stderr: '' };
      }

      if (args[0] === 'symbolic-ref') {
        return { code: 0, stdout: 'main\n', stderr: '' };
      }

      if (args.includes('status')) {
        statusReads += 1;

        if (statusThrows !== null) {
          // The scan boundary expects an Error, and this fake deliberately throws a bare string.
          throw statusThrows as Error;
        }

        return { code: 0, stdout: statusText, stderr: '' };
      }

      if (args.includes('--numstat')) {
        numstatReads += 1;

        return { code: 0, stdout: '1\t0\ta.ts\0', stderr: '' };
      }

      if (args.includes('diff')) {
        return { code: 0, stdout: '@@ -1 +1 @@\n-old\n+new', stderr: '' };
      }

      return { code: 0, stdout: '', stderr: '' };
    },
    focused: () => ({ pane: null, cwd, terminal }),
    readTextFile: () => 'one\ntwo\n',
    window: () => (windowVisible === null ? null : { visible: windowVisible }),
    watchFolder: () => {
      let settle: Pick<Watch, 'resolve'> | null = null;

      const promise = new Promise<string[]>((resolve) => {
        settle = { resolve };
      });

      const watch: Watch = {
        pending: true,
        cancelled: false,
        resolve: (paths) => {
          watch.pending = false;
          settle?.resolve(paths);
        },
      };

      watchers.push(watch);

      return Object.assign(promise, {
        cancel: () => {
          if (watch.pending) {
            watch.cancelled = true;
            watch.resolve([]);
          }
        },
      });
    },
  }),
);

const realKit = await realKitIndexFake(['window']);

await mock.module('../../kit/index.ts', () => ({
  ...realKit,
  colors: () => ({}),
  diffSize: { minimumWidth: 300, characterWidth: 7, widthPadding: 50 },
  repeat: (_context: unknown, _milliseconds: number, handler: (cx: unknown) => void) => {
    timerHandler = handler;
  },
  terminalFontSize: () => 13,
  withTextRole: (element: unknown) => element,
}));

await mock.module('./rows.ts', () => ({
  commitBar: chainable,
  diffArea: chainable,
  fileList: (options: RenderedList) => {
    renderedList = options;

    return chainable();
  },
  headerRow: chainable,
  limitedNotice: chainable,
  noteRow: chainable,
}));

const modulePath = './main.ts';

const loadView = async (): Promise<ChangesView> => {
  const loaded = (await import(modulePath)) as { default: new () => ChangesView };

  const view = new loaded.default();
  const render = view.render.bind(view);

  view.render = (cx) => {
    rendering = true;
    renderedList = null;

    try {
      return render(cx);
    } finally {
      rendering = false;
    }
  };

  return view;
};

const settle = async (): Promise<void> => {
  for (let index = 0; index < 100; index += 1) {
    await Promise.resolve();
  }

  expect(spawnErrors).toEqual([]);
};

const boot = async (): Promise<ChangesView> => {
  const view = await loadView();

  view.init(null, context);
  await settle();
  view.render(context);

  return view;
};

afterEach(() => {
  Date.now = realNow;

  for (const task of spawned) {
    task.cancelled = true;
    task.done = true;
  }

  spawned.length = 0;
});

afterAll(() => {
  mock.restore();
});

beforeEach(() => {
  Date.now = () => clock.now;
  cwd = '/repo/a';
  terminal = null;
  windowVisible = true;
  statusText = ' M a.ts\0 M b.ts\0';
  statusThrows = null;
  failIdentity = null;
  blockIdentity = false;
  identityGate = null;
  statusReads = 0;
  numstatReads = 0;
  rendering = false;
  timerHandler = null;
  renderedList = null;
  clock.now = 1000000;
  clearSharedScans();
  watchers.length = 0;
  spawnErrors.length = 0;
  inputValue.text = '';
});

describe('Changes view reads', () => {
  test('a view with no watch catches up with one read when the window is shown again', async () => {
    terminal = 'build/host';

    const view = await boot();

    expect(watchers).toHaveLength(0);
    expect(statusReads).toBe(1);

    windowVisible = false;
    clock.now += 1000;
    timerHandler?.(context);
    await settle();

    expect(statusReads).toBe(1);

    statusText = ' M a.ts\0?? shown.ts\0';
    windowVisible = true;
    clock.now += 1000;
    timerHandler?.(context);
    await settle();
    view.render(context);

    expect(statusReads).toBe(2);
    expect(renderedList?.files.map((file) => file.path)).toEqual(['a.ts', 'shown.ts']);
  });

  test('a status read that throws a string shows its own message', async () => {
    // A status read can reject with a bare string, which the scan boundary keeps.
    statusThrows = 'exec refused';

    await boot();

    expect(renderedList?.line).toEqual({ kind: 'error', text: 'Error: exec refused' });
  });

  test('an identity failure after a good read keeps the files and reads nothing', async () => {
    const view = await boot();
    const readsBefore = statusReads;
    const countsBefore = numstatReads;

    failIdentity = 'fatal: detected dubious ownership in repository at /repo';
    view.refresh(context, true);
    await settle();
    view.render(context);

    expect(statusReads).toBe(readsBefore);
    expect(numstatReads).toBe(countsBefore);
    expect(renderedList?.line?.kind).toBe('error');
    expect(renderedList?.files.map((file) => file.path)).toEqual(['a.ts', 'b.ts']);
  });

  test('a missing repository after a good read keeps the files and reads nothing', async () => {
    const view = await boot();
    const readsBefore = statusReads;
    const countsBefore = numstatReads;

    failIdentity = 'fatal: not a git repository';
    view.refresh(context, true);
    await settle();
    view.render(context);

    expect(statusReads).toBe(readsBefore);
    expect(numstatReads).toBe(countsBefore);
    expect(renderedList?.line?.kind).toBe('error');
    expect(renderedList?.files.map((file) => file.path)).toEqual(['a.ts', 'b.ts']);
  });

  test('a due tick with no window state still reads', async () => {
    await boot();

    const readsBefore = statusReads;

    windowVisible = null;
    clock.now += 11000;
    timerHandler?.(context);
    await settle();

    expect(statusReads).toBe(readsBefore + 1);
  });

  test('a location change during the identity read does not watch the folder it left', async () => {
    const view = await boot();
    const readsBefore = statusReads;

    cwd = '/repo/b';
    blockIdentity = true;
    view.refresh(context);
    await settle();

    expect(identityGate).not.toBeNull();
    expect(watchers).toHaveLength(1);
    expect(watchers[0]?.cancelled).toBe(true);

    cwd = '/repo/c';
    blockIdentity = false;
    identityGate?.();
    await settle();

    expect(statusReads).toBe(readsBefore);
    expect(watchers).toHaveLength(1);
  });
});

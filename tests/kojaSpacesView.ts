import { mock } from 'bun:test';

import type { ExecResult, FolderWatch, PaneInfo, SpaceInfo, Status, TabInfo } from 'herdr';

import { placeOf, repositoryOf, worktreeOf } from '../src/data/gitIdentity.ts';
import { heartbeatKey, leaseKey } from '../src/data/lease.ts';
import type { Facts, PlaceGit, RepositoryPulls, WorktreeGit } from '../src/data/snapshot.ts';
import { emptyFacts, snapshotKey, snapshotVersion } from '../src/data/snapshot.ts';
import { writeSection } from '../src/kit/section.ts';
import { rowHeight } from '../src/kit/size.ts';
import type * as selectedFooterModule from '../src/mods/koja-spaces/selectedFooter.ts';
import type * as spaceMenuModule from '../src/mods/koja-spaces/spaceMenu.ts';
import {
  drawn,
  drawnTexts,
  elementsWithBorder,
  elementsWithId,
  elementsWithSizeHandler,
} from './drawn.ts';
import type { DrawnElement } from './drawn.ts';
import { gpuiBaseFake, gpuiKitFake, herdrFake, realKitIndexFake } from './moduleFakes.ts';
import type { SavedGlobals } from './savedGlobals.ts';
import { restoreGlobals, saveGlobals } from './savedGlobals.ts';

export type MouseHandler = (event: unknown, cx: unknown) => void;

type SpaceMenuModule = typeof spaceMenuModule;

interface RunCall {
  command: string;
  args: Record<string, unknown> | undefined;
}

interface ExecCall {
  command: string;
  args: string[];
  cwd: string | null;
  on: string | null;
}

interface ExecAnswer {
  command: string;
  args?: string[];
  result: ExecResult;
}

interface Timer {
  milliseconds: number;
  handler: (cx: unknown) => void;
}

export interface FakeView {
  init: (props: unknown, cx: unknown) => void;
  render: () => DrawnElement;
  close: () => void;
}

export interface Checkout {
  folder: string;
  machine?: string | null;
  commonDirectory: string;
  linked: boolean;
  branch?: string;
}

interface SpaceFixture {
  project: string;
  machine: string | null;
  linked: boolean;
}

interface UseSpacesOptions {
  unread?: readonly string[];
  remoteProjects?: readonly string[];
}

export const themeColors = {
  accent: '#0a0a0a',
  foreground: '#111111',
  muted: '#222222',
  selected: '#333333',
  border: '#444444',
  hover: '#555555',
  dim: '#666666',
  blocked: '#777777',
  chrome: '#888888',
};

export const rowHeightSmall = rowHeight.small;

const realRandomUuid = crypto.randomUUID;

const sameArgs = (left: string[], right: string[]): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

const recordSpawnError = (error: unknown): void => {
  const failure = error instanceof Error ? error : new Error(String(error));

  state.spawnErrors.push(failure);
};

const timerHarnessContext = {
  notify: () => {
    state.notifyCalls += 1;
  },
  spawn: (body: (cx: unknown) => Promise<void>) => {
    body(timerHarnessContext).catch(recordSpawnError);
  },
};

const commandQueue: string[] = [];
const commandWaiters: { resolve: (command: string) => void; reject: (error: Error) => void }[] = [];

const nextCommand = (): Promise<string> => {
  const queued = commandQueue.shift();

  if (queued !== undefined) {
    return Promise.resolve(queued);
  }

  return new Promise((resolve, reject) => {
    commandWaiters.push({ resolve, reject });
  });
};

const deliverCommand = (command: string): void => {
  const waiter = commandWaiters.shift();

  if (waiter !== undefined) {
    waiter.resolve(command);

    return;
  }

  commandQueue.push(command);
};

export const rejectCommandWait = (): void => {
  const waiter = commandWaiters.shift();

  waiter?.reject(new Error('command wait rejected'));
};

class HostView {
  render(): unknown {
    return null;
  }
}

export const state = {
  runCalls: [] as RunCall[],
  execCalls: [] as ExecCall[],
  execAnswers: [] as ExecAnswer[],
  execThrow: null as Error | null,
  notifyPosts: [] as unknown[],
  agentList: [] as unknown[],
  checkingNow: false,
  overlayCalls: [] as unknown[],
  notifyCalls: 0,
  runError: null as Error | null,
  scrollCalls: [] as number[],
  spawnErrors: [] as Error[],
  sharedValues: {} as Record<string, unknown>,
  sharedWrites: [] as string[],
  sidebarWidth: null as number | null,
  zoom: 1,
  paneList: [] as PaneInfo[],
  spaceList: [] as SpaceInfo[],
  timers: [] as Timer[],
  store: new Map<string, string>(),
};

const tab = (id: string): TabInfo => ({
  id: `tab-${id}`,
  index: 1,
  name: '1',
  named: false,
  active: true,
  status: null,
  panes: 1,
  zoomed: false,
  settled: false,
  settled_at: null,
  changed_at: null,
  working_since: null,
});

const pane = (id: string, status: Status | null): PaneInfo => ({
  pane: `pane-${id}`,
  terminal: `terminal-${id}`,
  tab: `tab-${id}`,
  title: id,
  name: null,
  cwd: '/code/notes',
  branch: null,
  status,
  app: null,
  program: {
    key: 'agent',
    name: 'Agent',
    icon: null,
    tint: false,
    tile: null,
    color: null,
    shell: false,
    agent: true,
  },
  focused: false,
  zoomed: false,
  movable: false,
});

export const space = (
  id: string,
  active: boolean,
  folder = '/code/notes',
  machine: string | null = null,
): SpaceInfo => ({
  id,
  index: 1,
  name: `name-${id}`,
  named: true,
  folder,
  machine,
  branch: null,
  active,
  status: null,
  tabs: [],
});

export const showSpaces = (statuses: Record<string, Status | null>, active: string): void => {
  state.spaceList = Object.entries(statuses).map(([id]) => {
    const shown = space(id, id === active);

    shown.tabs = [tab(id)];

    return shown;
  });

  state.paneList = Object.entries(statuses).map(([id, status]) => pane(id, status));
};

export const storedFacts = (
  checkouts: readonly Checkout[],
  pulls: Record<string, RepositoryPulls> = {},
): Facts => {
  const places: Record<string, PlaceGit> = {};
  const worktrees: Record<string, WorktreeGit> = {};

  for (const checkout of checkouts) {
    const machine = checkout.machine ?? null;
    const worktree = worktreeOf(machine, checkout.folder);

    places[placeOf(machine, checkout.folder).key] = {
      kind: 'repository',
      worktree: worktree.key,
    };

    worktrees[worktree.key] = {
      repository: repositoryOf(machine, checkout.commonDirectory),
      root: checkout.folder,
      branch: checkout.branch ?? 'main',
      linked: checkout.linked,
      bare: false,
    };
  }

  return { ...emptyFacts(), git: { places, worktrees }, pulls };
};

export const showFacts = (facts: Facts): void => {
  state.sharedValues[snapshotKey] = { version: snapshotVersion, revision: 1, facts };
};

const spaceFixture = (id: string, remoteProjects: readonly string[]): SpaceFixture => {
  // An id is `<project>` for a main checkout or `<project>-<n>` for a linked worktree, so a project
  // name must not contain a hyphen.
  const [project = id, worktree] = id.split('-');

  return {
    project,
    machine: remoteProjects.includes(project) ? 'remote' : null,
    linked: worktree !== undefined,
  };
};

// The facts hold only the spaces whose reads answered; a space named in `unread` is skipped.
export const useSpaces = (ids: string[], options: UseSpacesOptions = {}): void => {
  const unread = options.unread ?? [];
  const remoteProjects = options.remoteProjects ?? [];
  const fixtures = ids.map((id) => ({ id, ...spaceFixture(id, remoteProjects) }));
  const checkouts: Checkout[] = [];

  for (const { id, project, machine, linked } of fixtures) {
    if (unread.includes(id)) {
      continue;
    }

    checkouts.push({
      folder: `/code/${id}`,
      machine,
      commonDirectory: `/code/${project}/.git`,
      linked,
    });
  }

  showFacts(storedFacts(checkouts));

  state.spaceList = fixtures.map(({ id, machine }) => space(id, false, `/code/${id}`, machine));
};

export const anotherOwner = (): void => {
  const lease = { version: 1, owner: 'window-b', generation: 1 };

  state.sharedValues[leaseKey] = lease;
  state.sharedValues[heartbeatKey] = { ...lease, at: Date.now() };
};

const installedGlobals = ['kojaModName', 'localStorage'] as const;
let savedGlobals: SavedGlobals = new Map();

const installGlobals = (): void => {
  savedGlobals = saveGlobals(installedGlobals);

  Object.assign(globalThis, {
    kojaModName: 'koja',
    localStorage: {
      getItem: (key: string) => state.store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        state.store.set(key, value);
      },
    },
  });
};

// A folder watch reports only when files change, so the fake must not resolve on its own.
const neverChanges = (): FolderWatch => {
  const settled = Promise.withResolvers<string[]>();

  return Object.assign(settled.promise, {
    cancel: () => {
      settled.resolve([]);
    },
  });
};

const mockHostModules = async (): Promise<void> => {
  await mock.module('gpui-base', () =>
    gpuiBaseFake({
      h_flex: () => drawn(),
      v_flex: () => drawn(),
      ScrollHandle: {
        new: () => ({
          scroll_to_item: (index: number) => {
            state.scrollCalls.push(index);
          },
        }),
      },
    }),
  );

  await mock.module('gpui-kit', () =>
    gpuiKitFake({ div: () => drawn(), svg: (path: string) => drawn(path), View: HostView }),
  );

  await mock.module('herdr', () =>
    herdrFake({
      checking: () => state.checkingNow,
      exec: async (
        command: string,
        args: string[],
        options?: { cwd?: string; on?: string | null },
      ) => {
        state.execCalls.push({
          command,
          args,
          cwd: options?.cwd ?? null,
          on: options?.on ?? null,
        });

        if (state.execThrow !== null) {
          throw state.execThrow;
        }

        const index = state.execAnswers.findIndex((answer) => {
          const argsMatch = answer.args === undefined || sameArgs(answer.args, args);

          return answer.command === command && argsMatch;
        });

        const answer = state.execAnswers[index];

        if (answer !== undefined) {
          state.execAnswers.splice(index, 1);
        }

        return (
          answer?.result ?? {
            code: 128,
            stdout: '',
            stderr: 'fatal: not a git repository',
          }
        );
      },
      agents: () => state.agentList,
      notify: (notification: unknown) => {
        state.notifyPosts.push(notification);

        return 'toast';
      },
      layout: () => ({ id: 'sidebar', size: { px: state.sidebarWidth } }),
      nextCommand,
      panes: () => state.paneList,
      openOverlay: (options: unknown) => {
        state.overlayCalls.push(options);

        return null;
      },
      run: (command: string, args?: Record<string, unknown>) => {
        if (state.runError !== null) {
          throw state.runError;
        }

        state.runCalls.push({ command, args });

        return null;
      },
      settings: () => ({ zoom: state.zoom }),
      setShared: (key: string, value: unknown) => {
        state.sharedWrites.push(key);
        state.sharedValues[key] = value;

        return null;
      },
      shared: (key: string) => state.sharedValues[key],
      spaces: () => state.spaceList,
      theme: () => themeColors,
      watchFolder: neverChanges,
    }),
  );
};

const kitParts = [
  'button',
  'fields',
  'hoverTarget',
  'icon',
  'layout',
  'listRow',
  'overlay/place',
  'projectHeader',
  'section',
  'sectionHeader',
  'size',
  'spaceFooter',
  'stackCard',
  'stackProgress',
  'stateLine',
  'statusMark',
  'statusRollup',
  'text',
  'textRole',
  'theme',
  'timer',
  'viewSwitch',
  'workIcon',
];

const mockKit = async (): Promise<void> => {
  const kitFake = await realKitIndexFake(kitParts);

  await mock.module('../src/kit/index.ts', () => kitFake);
};

// The drawn tree of the fake view is not the element type the module declares.
export const loadSelectedFooter = async (): Promise<
  (...args: Parameters<typeof selectedFooterModule.selectedFooter>) => DrawnElement | null
> => {
  const loaded = (await import('../src/mods/koja-spaces/selectedFooter.ts')) as unknown as {
    selectedFooter: (
      ...args: Parameters<typeof selectedFooterModule.selectedFooter>
    ) => DrawnElement | null;
  };

  return loaded.selectedFooter;
};

// The menu module imports herdr, so a test loads it after the host mocks are installed.
export const loadSpaceMenu = async (): Promise<SpaceMenuModule> =>
  import('../src/mods/koja-spaces/spaceMenu.ts');

export const setupKojaSpaces = async (): Promise<void> => {
  if (savedGlobals.size > 0) {
    return;
  }

  installGlobals();
  await mockHostModules();
  await mockKit();
};

export const restoreKojaSpaces = (): void => {
  restoreGlobals(savedGlobals);
  crypto.randomUUID = realRandomUuid;
  mock.restore();
};

export const mark = (section: 'sidebar' | 'panes'): void => {
  writeSection((key, value) => {
    state.sharedValues[key] = value;
  }, section);
};

export const resetKojaSpaces = (): void => {
  state.runCalls = [];
  state.execCalls = [];
  state.execAnswers = [];
  state.execThrow = null;
  state.notifyPosts = [];
  state.agentList = [];
  state.checkingNow = false;
  state.overlayCalls = [];
  state.notifyCalls = 0;
  state.runError = null;
  state.scrollCalls = [];
  state.spawnErrors = [];
  state.sharedValues = {};
  state.sharedWrites = [];
  state.sidebarWidth = null;
  state.zoom = 1;
  commandQueue.length = 0;
  commandWaiters.length = 0;
  state.store.clear();
  state.paneList = [];
  state.spaceList = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => space(id, id === 'b'));
  state.timers = [];
  crypto.randomUUID = realRandomUuid;
  mark('sidebar');
};

export const loadView = async (): Promise<FakeView> => {
  const modulePath = '../src/mods/koja-spaces/main.ts';

  const loaded = (await import(modulePath)) as {
    default: new () => FakeView;
  };

  const view = new loaded.default();

  const context = {
    notify: () => {
      state.notifyCalls += 1;
    },
    spawn: (body: (cx: unknown) => Promise<void>) => {
      body(context).catch(recordSpawnError);
    },
    timer: {
      every: (milliseconds: number, handler: (cx: unknown) => void) => {
        state.timers.push({ milliseconds, handler });
      },
    },
  };

  view.init({}, context);
  view.render();
  // A view that starts marked shows its cursor row in its first draw, which no test here counts.
  state.scrollCalls = [];

  return view;
};

export const flush = async (): Promise<void> => {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
};

export const runTimers = (milliseconds: number): void => {
  for (const timer of state.timers) {
    if (timer.milliseconds === milliseconds) {
      timer.handler(timerHarnessContext);
    }
  }
};

export const runTimersUntil = (milliseconds: number): void => {
  for (const timer of state.timers) {
    if (timer.milliseconds <= 0) {
      continue;
    }

    for (let at = timer.milliseconds; at <= milliseconds; at += timer.milliseconds) {
      timer.handler(timerHarnessContext);
    }
  }
};

export const send = async (command: string): Promise<void> => {
  deliverCommand(command);

  await flush();
};

export const redrawsOf = async (command: string): Promise<number> => {
  await flush();

  const before = state.notifyCalls;

  await send(command);

  return state.notifyCalls - before;
};

export const selected = (): unknown[] =>
  state.runCalls.filter((call) => call.command === 'space.select').map((call) => call.args?.['id']);

export const cursorNames = (view: FakeView): string[] =>
  elementsWithBorder(view.render(), themeColors.accent).flatMap(drawnTexts);

// The direct children of the scrolling list.
export const listChildren = (view: FakeView): DrawnElement[] =>
  elementsWithSizeHandler(view.render())[0]?.kids ?? [];

export const spaceNames = (view: FakeView): string[] =>
  listChildren(view)
    .flatMap(drawnTexts)
    .filter((text) => text.startsWith('name-'));

// The place of the outlined row among the direct children of the scrolling list.
export const cursorChildIndex = (view: FakeView): number =>
  listChildren(view).findIndex((child) => elementsWithBorder(child, themeColors.accent).length > 0);

export const spaceChildIndex = (view: FakeView, id: string): number =>
  listChildren(view).findIndex((child) => elementsWithId(child, `space-${id}`).length > 0);

export const reportSize = (view: FakeView, width: number, height: number): void => {
  for (const element of elementsWithSizeHandler(view.render())) {
    element.sizeHandlers[0]?.({ width, height }, {});
  }
};

export const reportHeight = (view: FakeView, height: number): void => {
  reportSize(view, 200, height);
};

export const pressable = (element: DrawnElement): boolean =>
  element.mouseHandlers['on_mouse_down:left'] !== undefined;

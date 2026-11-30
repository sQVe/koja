import { mock } from 'bun:test';

import type { DrawnElement } from './drawn.ts';
import { drawn } from './drawn.ts';
import {
  chainable,
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from './moduleFakes.ts';
import type { SavedGlobals } from './savedGlobals.ts';
import { restoreGlobals, saveGlobals } from './savedGlobals.ts';

interface Action {
  name: string;
  args: unknown;
}

interface SharedWrite {
  key: string;
  value: unknown;
}

interface TabsView {
  init: (props: unknown, cx: unknown) => void;
  render: () => DrawnElement;
}

export type TabsViewClass = new () => TabsView;

export const themeColors = {
  accent: '#336699',
  ansi2: '#00aa00',
  blocked: '#aa0000',
  border: '#777777',
  chrome: '#cccccc',
  dim: '#666666',
  foreground: '#000000',
  hover: '#dddddd',
  muted: '#555555',
  popover: '#eeeeee',
  raised: '#999999',
  selected: '#888888',
  solid: '#222222',
  solid_foreground: '#ffffff',
};

export const state = {
  storage: new Map<string, string>(),
  activePanel: 'files',
  actions: [] as Action[],
  shownTabs: [] as string[],
  overlaySpecs: [] as Record<string, unknown>[],
  sharedWrites: [] as SharedWrite[],
  sharedValues: {} as Record<string, unknown>,
  zoom: 1,
  plusButton: null as DrawnElement | null,
  toggleStates: [] as boolean[],
  layoutReads: 0,
  tabList: [{ id: 'tab-1', active: true }] as Record<string, unknown>[],
  scrollCalls: [] as number[],
  tabElements: [] as DrawnElement[],
  notifies: 0,
};

export const context = {
  notify: (): void => {
    state.notifies += 1;
  },
  stop_propagation: (): undefined => undefined,
};

const tabsHost = {
  setShared: (key: string, value: unknown): null => {
    state.sharedWrites.push({ key, value });
    state.sharedValues[key] = value;

    return null;
  },
  shared: (key: string): unknown => state.sharedValues[key],
};

const scrollHandle = {
  scroll_to_item: (index: number) => {
    state.scrollCalls.push(index);
  },
};

const installedGlobals = ['kojaModName', 'localStorage'] as const;

let savedGlobals: SavedGlobals = new Map();

const installGlobals = (): void => {
  savedGlobals = saveGlobals(installedGlobals);

  Object.assign(globalThis, {
    kojaModName: 'koja',
    localStorage: {
      getItem: (key: string) => state.storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        state.storage.set(key, value);
      },
    },
  });
};

const kitParts = ['button', 'fields', 'icon', 'newMenu', 'normalRun', 'size', 'theme'];

const kitOverrides = {
  findLayoutNode: (id: string) => {
    if (id === 'panel') {
      return { hidden: false };
    }

    if (id === 'panel-body') {
      return { active: state.activePanel, children: [{ id: 'files' }, { id: 'changes' }] };
    }

    return null;
  },
  iconToggle: (options: { active: boolean }) => {
    state.toggleStates.push(options.active);
    state.plusButton = drawn();

    return state.plusButton;
  },
  keycap: (key: string) => {
    const cap = drawn();

    cap.texts.push(key);

    return cap;
  },
  layoutRoot: () => {
    state.layoutReads += 1;

    return {};
  },
  tab: ({ label }: { label: string }) => {
    state.shownTabs.push(label);

    const element = drawn();

    state.tabElements.push(element);

    return element;
  },
  tabLabel: (tab: { id: string }) => tab.id,
  tabProgram: () => null,
  toggleButton: chainable,
  trafficLightsPadding: () => 0,
};

const mockHostModules = async (): Promise<void> => {
  await mock.module('gpui-base', () =>
    gpuiBaseFake({ h_flex: () => drawn(), ScrollHandle: { new: () => scrollHandle } }),
  );

  await mock.module('gpui-kit', () =>
    gpuiKitFake({ div: chainable, svg: (path: string) => drawn(path) }),
  );

  await mock.module('herdr', () =>
    herdrFake({
      ...tabsHost,
      openOverlay: (spec: Record<string, unknown>) => {
        state.overlaySpecs.push(spec);

        return 'overlay-1';
      },
      run: (name: string, args: unknown) => {
        state.actions.push({ name, args });
      },
      settings: () => ({ zoom: state.zoom }),
      spaces: () => [{ id: 'space-1', active: true, tabs: state.tabList }],
      theme: () => themeColors,
    }),
  );
};

const mockKit = async (): Promise<void> => {
  const kitFake = await realKitIndexFake(kitParts);

  await mock.module('../src/kit/index.ts', () => ({ ...kitFake, ...kitOverrides }));
};

const loadTabsView = async (): Promise<TabsViewClass> => {
  const modulePath = '../src/mods/koja-tabs/main.ts';

  const loaded = (await import(modulePath)) as { default: TabsViewClass };

  return loaded.default;
};

export const setupKojaTabs = async (): Promise<TabsViewClass> => {
  if (savedGlobals.size === 0) {
    installGlobals();
    await mockHostModules();
    await mockKit();
  }

  return loadTabsView();
};

export const restoreKojaTabs = (): void => {
  restoreGlobals(savedGlobals);
  mock.restore();
};

export const resetKojaTabs = (): void => {
  state.storage.clear();
  state.activePanel = 'files';
  state.actions = [];
  state.shownTabs = [];
  state.overlaySpecs = [];
  state.sharedWrites = [];
  state.sharedValues = {};
  state.zoom = 1;
  state.plusButton = null;
  state.toggleStates = [];
  state.layoutReads = 0;
  state.tabList = [{ id: 'tab-1', active: true }];
  state.scrollCalls = [];
  state.tabElements = [];
  state.notifies = 0;
};

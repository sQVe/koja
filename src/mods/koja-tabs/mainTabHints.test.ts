import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { descendants, drawn, drawnTexts } from '../../../tests/drawn.ts';
import {
  chainable,
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  kitIndexFake,
} from '../../../tests/moduleFakes.ts';
import { listOf, numberOf, recordOf, stringOf } from '../../kit/fields.ts';
import { normalModeKey } from '../../kit/normalRun.ts';
import { overlaySize, spacing } from '../../kit/size.ts';

interface TabOptions {
  hint?: DrawnElement;
  status?: string | null;
}

const storage = new Map<string, string>();

let sharedValues: Record<string, unknown> = {};
let shownTabs: Record<string, unknown>[] = [{ id: 'tab-1', active: true }];
let tabOptions: TabOptions[] = [];
let caps: string[] = [];
let openSpace = true;
let tabStatuses: Record<string, string> = {};

Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
  },
});

await mock.module('gpui-base', () =>
  gpuiBaseFake({ h_flex: () => drawn(), ScrollHandle: { new: () => chainable() } }),
);

await mock.module('gpui-kit', () => gpuiKitFake({ div: chainable }));

await mock.module('herdr', () =>
  herdrFake({
    panes: () => [],
    run: () => null,
    setShared: () => null,
    settings: () => ({}),
    shared: (key: string) => sharedValues[key],
    spaces: () => (openSpace ? [{ id: 'space-1', active: true, tabs: shownTabs }] : []),
    terminals: () => [],
  }),
);

await mock.module('../../kit/index.ts', () =>
  kitIndexFake({
    colors: () => ({}),
    findLayoutNode: () => null,
    icon: chainable,
    iconButton: chainable,
    iconToggle: chainable,
    indicator: chainable,
    keycap: (key: string) => {
      const cap = drawn();

      caps.push(key);
      cap.texts.push(key);

      return cap;
    },
    layoutRoot: () => ({}),
    listOf,
    numberOf,
    overlaySize,
    recordOf,
    rollupStatuses: () => ({ spaces: {}, tabs: tabStatuses }),
    spacing,
    stringOf,
    tab: (options: TabOptions) => {
      tabOptions.push(options);

      return drawn();
    },
    toggleButton: chainable,
    trafficLightsPadding: () => 0,
  }),
);

const modulePath = './main.ts';

const loaded = (await import(modulePath)) as {
  default: new () => { render: () => DrawnElement };
};

afterAll(() => {
  mock.restore();
});

beforeEach(() => {
  storage.clear();
  sharedValues = {};
  shownTabs = [{ id: 'tab-1', active: true }];
  tabOptions = [];
  caps = [];
  openSpace = true;
  tabStatuses = {};
});

const rendered = (): DrawnElement => new loaded.default().render();

// The strip draws the start spacer, the tab scroller, then the controls row.
const controlsRow = (root: DrawnElement): DrawnElement => root.kids.at(-1) ?? drawn();

const hintTexts = (): (string[] | null)[] =>
  tabOptions.map((options) => (options.hint === undefined ? null : drawnTexts(options.hint)));

const tabbed = (count: number): Record<string, unknown>[] =>
  Array.from({ length: count }, (_unused, index) => ({ id: `tab-${index + 1}` }));

describe('tab select keys', () => {
  test('each tab draws its select key while normal mode is on', () => {
    sharedValues[normalModeKey] = true;
    shownTabs = tabbed(3);

    rendered();

    expect(hintTexts()).toEqual([['t1'], ['t2'], ['t3']]);
  });

  test('a tab past the table’s last digit draws no key', () => {
    sharedValues[normalModeKey] = true;
    shownTabs = tabbed(10);

    rendered();

    expect(hintTexts()[8]).toEqual(['t9']);
    expect(hintTexts()[9]).toBeNull();
  });

  test('a settled tab draws no key and holds no place in the count', () => {
    sharedValues[normalModeKey] = true;
    shownTabs = [{ id: 'tab-1' }, { id: 'tab-2', settled: true }, { id: 'tab-3' }];

    rendered();

    expect(hintTexts()).toEqual([['t1'], null, ['t2']]);
  });

  test('insert mode draws no tab keys', () => {
    shownTabs = tabbed(2);

    rendered();

    expect(hintTexts()).toEqual([null, null]);
  });

  test('draws no tab keys while no space is open', () => {
    sharedValues[normalModeKey] = true;
    openSpace = false;

    rendered();

    expect(hintTexts()).toEqual([]);
    expect(caps).toEqual(['?']);
  });

  test('gives each tab the status its rollup holds', () => {
    shownTabs = tabbed(2);
    tabStatuses = { 'tab-2': 'blocked' };

    rendered();

    expect(tabOptions.map((options) => options.status)).toEqual([null, 'blocked']);
  });
});

describe('the key help cap', () => {
  test('draws the help key with its tooltip while normal mode is on', () => {
    sharedValues[normalModeKey] = true;
    shownTabs = [];

    const cap = descendants(rendered()).find((part) => part.texts.includes('?'));

    expect(caps).toEqual(['?']);
    expect(cap?.tooltipText).toBe('Key help');
  });

  test('puts the help key first in the controls row', () => {
    sharedValues[normalModeKey] = true;
    shownTabs = [];

    const row = controlsRow(rendered());

    expect(drawnTexts(row.kids[0] ?? drawn())).toEqual(['?']);
  });

  test('draws no help key in insert mode', () => {
    shownTabs = [];

    const root = rendered();
    const cap = descendants(root).find((part) => part.texts.includes('?'));

    expect(cap).toBeUndefined();
    expect(drawnTexts(controlsRow(root))).toEqual([]);
  });
});

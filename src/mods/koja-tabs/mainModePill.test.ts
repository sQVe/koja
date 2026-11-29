import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { descendants, drawn, textColorOf } from '../../../tests/drawn.ts';
import {
  chainable,
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  kitIndexFake,
} from '../../../tests/moduleFakes.ts';
import { listOf, numberOf, recordOf, stringOf } from '../../kit/fields.ts';
import { inNormalMode, normalModeKey } from '../../kit/normalRun.ts';
import { toPalette } from '../../kit/palette.ts';
import { overlaySize, spacing } from '../../kit/size.ts';

const themeColors = {
  accent: '#336699',
  ansi2: '#00aa00',
  blocked: '#aa0000',
  chrome: '#cccccc',
  foreground: '#000000',
  selected: '#888888',
};

const palette = toPalette(themeColors);

const modeLabels = new Set(['Insert', 'Normal']);

let sharedValues: Record<string, unknown> = {};

const storage = new Map<string, string>();

Object.assign(globalThis, {
  kojaModName: 'koja',
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
  },
});

await mock.module('gpui-base', () => gpuiBaseFake({ h_flex: () => drawn() }));

await mock.module('gpui-kit', () => gpuiKitFake({ div: chainable }));

await mock.module('herdr', () =>
  herdrFake({
    shared: (key: string) => sharedValues[key],
    spaces: () => [{ id: 'space-1', active: true, tabs: [{ id: 'tab-1', active: true }] }],
    theme: () => themeColors,
  }),
);

const buttonPath = '../../kit/button.ts';

const { modePill } = (await import(buttonPath)) as {
  modePill: (options: { label: string; tone: keyof typeof palette }) => DrawnElement;
};

await mock.module('../../kit/index.ts', () =>
  kitIndexFake({
    colors: () => palette,
    findLayoutNode: (id: string) => {
      if (id === 'panel') {
        return { hidden: false };
      }

      if (id === 'panel-body') {
        return { active: 'files', children: [{ id: 'files' }, { id: 'changes' }] };
      }

      return null;
    },
    icon: chainable,
    iconButton: chainable,
    iconToggle: chainable,
    inNormalMode,
    layoutRoot: () => ({}),
    listOf,
    modePill,
    numberOf,
    overlaySize,
    recordOf,
    spacing,
    stringOf,
    tab: chainable,
    tabLabel: (tab: { id: string }) => tab.id,
    tabProgram: () => null,
    toggleButton: chainable,
    trafficLightsPadding: () => 0,
  }),
);

const modulePath = './main.ts';

const loaded = (await import(modulePath)) as {
  default: new () => { render: () => unknown };
};

afterAll(() => {
  mock.restore();
});

beforeEach(() => {
  storage.clear();
  sharedValues = {};
});

const rendered = (): DrawnElement => new loaded.default().render() as DrawnElement;

const modePills = (root: DrawnElement): DrawnElement[] =>
  descendants(root).filter((part) => part.texts.some((text) => modeLabels.has(text)));

describe('the mode pill in the tab bar', () => {
  test('names insert mode in its ansi2 ink', () => {
    const root = rendered();
    const pills = modePills(root);

    expect(pills).toHaveLength(1);
    expect(pills[0]?.texts).toContain('Insert');
    expect(pills[0]?.borderColors).toContain(palette.selected);
    expect(textColorOf(root, 'Insert')).toBe(palette.ansi2);
  });

  test('names normal mode in its blocked ink', () => {
    sharedValues[normalModeKey] = true;

    const root = rendered();
    const pills = modePills(root);

    expect(pills).toHaveLength(1);
    expect(pills[0]?.texts).toContain('Normal');
    expect(pills[0]?.borderColors).toContain(palette.selected);
    expect(textColorOf(root, 'Normal')).toBe(palette.blocked);
  });
});

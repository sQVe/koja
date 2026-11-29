import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { descendants, textColorOf } from '../../../tests/drawn.ts';
import {
  resetKojaTabs,
  restoreKojaTabs,
  setupKojaTabs,
  state,
  themeColors,
} from '../../../tests/kojaTabsView.ts';
import { normalModeKey } from '../../kit/normalRun.ts';

const tabsViewClass = await setupKojaTabs();

afterAll(() => {
  restoreKojaTabs();
});

beforeEach(() => {
  resetKojaTabs();
});

const modeLabels = new Set(['Insert', 'Normal']);

const rendered = (): DrawnElement => new tabsViewClass().render();

const modePills = (root: DrawnElement): DrawnElement[] =>
  descendants(root).filter((part) => part.texts.some((text) => modeLabels.has(text)));

describe('the mode pill in the tab bar', () => {
  test('names insert mode in its ansi2 ink', () => {
    const root = rendered();
    const pills = modePills(root);

    expect(pills).toHaveLength(1);
    expect(pills[0]?.texts).toContain('Insert');
    expect(pills[0]?.borderColors).toContain(themeColors.selected);
    expect(textColorOf(root, 'Insert')).toBe(themeColors.ansi2);
  });

  test('names normal mode in its blocked ink', () => {
    state.sharedValues[normalModeKey] = true;

    const root = rendered();
    const pills = modePills(root);

    expect(pills).toHaveLength(1);
    expect(pills[0]?.texts).toContain('Normal');
    expect(pills[0]?.borderColors).toContain(themeColors.selected);
    expect(textColorOf(root, 'Normal')).toBe(themeColors.blocked);
  });
});

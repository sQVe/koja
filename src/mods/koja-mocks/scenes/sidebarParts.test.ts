import { afterAll, expect, mock, test } from 'bun:test';

import type { DrawnElement } from '../../../../tests/drawn.ts';
import { descendants, drawn, drawnTexts, drawnTooltips } from '../../../../tests/drawn.ts';
import {
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from '../../../../tests/moduleFakes.ts';

Object.assign(globalThis, { kojaModName: 'koja-mocks' });

await mock.module('gpui-base', () =>
  gpuiBaseFake({ h_flex: () => drawn(), v_flex: () => drawn() }),
);

await mock.module('gpui-kit', () =>
  gpuiKitFake({ div: () => drawn(), svg: (path: string) => drawn(path, 'svg') }),
);

await mock.module('herdr', () => herdrFake());

const kitParts = [
  'listRow',
  'projectHeader',
  'size',
  'spaceFooter',
  'statusMark',
  'stackCard',
  'stackProgress',
  'text',
  'textRole',
  'theme',
  'viewSwitch',
  'workIcon',
] as const;

const kitFake = await realKitIndexFake(kitParts);

await mock.module('../../../kit/index.ts', () => kitFake);

const { sidebarPartsScene } = await import('./sidebarParts.ts');

afterAll(() => {
  mock.restore();
});

const stackTooltipsIn = (part: DrawnElement): string[] =>
  drawnTooltips(part).filter((tooltip) => tooltip.startsWith('Stack: '));

// The deepest subtree that holds both the selected title and a stack need, which is its row.
const selectedRow = (scene: DrawnElement): DrawnElement | undefined =>
  descendants(scene).findLast(
    (part) => drawnTexts(part).includes('Design the sidebar') && stackTooltipsIn(part).length > 0,
  );

test('the selected row mark and its footer name the same failing stack PR', () => {
  const scene = sidebarPartsScene() as unknown as DrawnElement;
  const row = selectedRow(scene);

  if (row === undefined) {
    throw new Error('The scene draws no selected row with a stack need.');
  }

  const marks = stackTooltipsIn(row);
  const footerLine = drawnTexts(scene).find((text) => text.startsWith('Stack: '));

  expect(marks).toEqual(['Stack: #39 · CI failing']);
  expect(footerLine).toBe(marks[0]);
});

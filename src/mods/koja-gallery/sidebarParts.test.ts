import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import {
  descendants,
  drawnTexts,
  elementAroundText,
  elementWithText,
  numberStyle,
} from '../../../tests/drawn.ts';
import { mockGalleryModules, sampleNamed } from '../../../tests/gallery.ts';
import { controlSize } from '../../kit/size.ts';

Object.assign(globalThis, { kojaModName: 'koja' });

const kitFake = await mockGalleryModules({ shared: () => undefined });

await mock.module('../../kit/index.ts', () => kitFake);

const { sidebarParts } = await import('./sidebarParts.ts');

afterAll(() => {
  mock.restore();
});

const label = 'Fact lines: a short value, a long cut value, and a row with no facts';

const longValue = 'me-1181-find-a-space-by-pr-ticket-or-branch-in-the-picker';

const specimen = (): DrawnElement =>
  sampleNamed(sidebarParts() as unknown as DrawnElement[], label);

const factRowOf = (part: DrawnElement, value: string): DrawnElement => {
  const row = elementAroundText(part, value);

  if (row === null) {
    throw new Error(`The specimen draws no fact row for ${value}.`);
  }

  return row;
};

const separatorsIn = (part: DrawnElement, value: string): number =>
  descendants(factRowOf(part, value)).filter((element) => element.texts.includes('·')).length;

describe('gallery fact line specimen', () => {
  test('draws the three values with the long one capped', () => {
    const part = specimen();
    const texts = drawnTexts(part);
    const long = elementWithText(part, longValue);

    expect(texts).toContain('add-search');
    expect(texts).toContain(longValue);
    expect(texts).toContain('fix-crash');
    expect(numberStyle(long ?? undefined, 'max_w')).toBe(controlSize.factValueMaxWidth);
  });

  test('draws the value without facts after the values that have them', () => {
    const part = specimen();
    const texts = drawnTexts(part);

    expect(texts).toContain(longValue);
    expect(texts).toContain('fix-crash');
    expect(texts.indexOf('fix-crash')).toBeGreaterThan(texts.indexOf(longValue));
  });

  test('gives each specimen row its own facts', () => {
    const part = specimen();

    expect(separatorsIn(part, 'add-search')).toBe(2);
    expect(separatorsIn(part, longValue)).toBe(2);
    expect(separatorsIn(part, 'fix-crash')).toBe(0);
  });
});

describe('gallery stack progress specimens', () => {
  test('the row, its footer, and its card draw the same stack progress', () => {
    const parts = sidebarParts() as unknown as DrawnElement[];

    const rows = sampleNamed(
      parts,
      'Space rows: cursor with a need, selected, and a row with no need',
    );

    const footer = sampleNamed(parts, 'Selected-space footer with a stack, then with none');
    const card = sampleNamed(parts, 'Stack card with its arrow at the middle');

    expect(drawnTexts(rows)).toContain('1/8');
    expect(drawnTexts(footer)).toContain('1/8 merged');
    expect(drawnTexts(card)).toContain('1/8 merged');
  });
});

describe('gallery selected footer specimen', () => {
  test('draws the own PR status above a distinct stack PR', () => {
    const part = sampleNamed(
      sidebarParts() as unknown as DrawnElement[],
      'Selected-space footer with a stack, then with none',
    );

    const texts = drawnTexts(part);

    expect(texts).toContain('#504');
    expect(texts).toContain('· Checks passing');
    expect(texts).toContain('Stack: #503 · CI failing');
    expect(texts).toContain('ME-1175');
  });
});

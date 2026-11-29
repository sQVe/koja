import { afterAll, describe, expect, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { drawnTexts, elementsWithStyle } from '../../../tests/drawn.ts';
import {
  palette,
  restoreKojaAsksView,
  rows,
  setupKojaAsksView,
} from '../../../tests/kojaAsksView.ts';
import type { CardActions } from './view.ts';

const { listElement } = await setupKojaAsksView();

const marked = rows[1]?.ask;

if (marked === undefined) {
  throw new Error('The fixture draws no second row.');
}

const actions: CardActions = {
  goToAsk: () => undefined,
  dismiss: () => undefined,
  openList: () => undefined,
  goToRow: () => undefined,
  dismissList: () => undefined,
};

const rowOf = (list: DrawnElement, spaceName: string): DrawnElement => {
  const found = elementsWithStyle(list, 'cursor_pointer').find((part) =>
    drawnTexts(part).includes(spaceName),
  );

  if (found === undefined) {
    throw new Error(`The list draws no row for ${spaceName}.`);
  }

  return found;
};

const titleLineOf = (row: DrawnElement): DrawnElement => {
  const line = row.kids[0];

  if (line === undefined) {
    throw new Error('The row draws no title line.');
  }

  return line;
};

afterAll(restoreKojaAsksView);

describe('the ask list mark', () => {
  test('fills the marked row and leaves the other rows unfilled', () => {
    const list = listElement(rows, actions, marked.identity);
    const filled = rowOf(list, marked.spaceName);
    const other = rowOf(list, 'Build window shell');

    expect(filled.backgroundColors).toEqual([palette.selected]);
    expect(other.backgroundColors).toEqual([]);
  });

  test('draws the jump key at the end of the marked row title line', () => {
    const list = listElement(rows, actions, marked.identity);
    const filled = titleLineOf(rowOf(list, marked.spaceName));
    const other = titleLineOf(rowOf(list, 'Build window shell'));

    const key = filled.kids.at(-1);
    const keyTexts = key === undefined ? [] : drawnTexts(key);

    expect(keyTexts).toEqual([')']);
    expect(drawnTexts(other)).not.toContain(')');
  });

  test('keeps the marked fill instead of the hover fill', () => {
    const list = listElement(rows, actions, marked.identity);
    const filled = rowOf(list, marked.spaceName);
    const other = rowOf(list, 'Build window shell');

    expect(filled.styles['hover']).toBeUndefined();
    expect(other.styles['hover']).toBeDefined();
  });

  test('marks no row when the mark names no listed ask', () => {
    const list = listElement(rows, actions, 't9:question:gone');

    expect(drawnTexts(list)).not.toContain(')');
    expect(rowOf(list, 'Build window shell').backgroundColors).toEqual([]);
    expect(rowOf(list, marked.spaceName).backgroundColors).toEqual([]);
  });
});

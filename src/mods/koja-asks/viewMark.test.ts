import { afterAll, describe, expect, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { drawnTexts, elementsWithStyle } from '../../../tests/drawn.ts';
import {
  cardActions,
  palette,
  restoreKojaAsksView,
  rows,
  setupKojaAsksView,
} from '../../../tests/kojaAsksView.ts';
import type { Ask } from '../../data/asks.ts';

const { listElement } = await setupKojaAsksView();

const markedAsk = (): Ask => {
  const row = rows[1];

  if (row === undefined) {
    throw new Error('The fixture draws no second row.');
  }

  return row.ask;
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
    const list = listElement(rows, cardActions, markedAsk().identity);
    const filled = rowOf(list, markedAsk().spaceName);
    const other = rowOf(list, 'Build window shell');

    expect(filled.backgroundColors).toEqual([palette.selected]);
    expect(other.backgroundColors).toEqual([]);
  });

  test('draws the jump key at the end of the marked row title line', () => {
    const list = listElement(rows, cardActions, markedAsk().identity);
    const filled = titleLineOf(rowOf(list, markedAsk().spaceName));
    const other = titleLineOf(rowOf(list, 'Build window shell'));

    const key = filled.kids.at(-1);
    const keyTexts = key === undefined ? [] : drawnTexts(key);

    expect(keyTexts).toEqual([')']);
    expect(drawnTexts(other)).not.toContain(')');
  });

  test('keeps the marked fill instead of the hover fill', () => {
    const list = listElement(rows, cardActions, markedAsk().identity);
    const filled = rowOf(list, markedAsk().spaceName);
    const other = rowOf(list, 'Build window shell');

    expect(filled.styles['hover']).toBeUndefined();
    expect(other.styles['hover']).toBeDefined();
  });

  test('marks no row when the mark names no listed ask', () => {
    const list = listElement(rows, cardActions, 't9:question:gone');

    expect(drawnTexts(list)).not.toContain(')');
    expect(rowOf(list, 'Build window shell').backgroundColors).toEqual([]);
    expect(rowOf(list, markedAsk().spaceName).backgroundColors).toEqual([]);
  });
});

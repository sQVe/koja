import { afterAll, describe, expect, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { drawnTexts, elementsWithId } from '../../../tests/drawn.ts';
import {
  ask,
  chevronIndex,
  cueWordIn,
  palette,
  restoreKojaAsksView,
  rows,
  rowWith,
  setupKojaAsksView,
} from '../../../tests/kojaAsksView.ts';
import { askCardSize, paneHeaderWidth, spacing } from '../../kit/size.ts';
import type { AskRow } from './card.ts';
import { moreText, rowMeta } from './card.ts';
import type { CardActions } from './view.ts';

const { cardElement, listElement } = await setupKojaAsksView();

const actions: CardActions = {
  goToAsk: () => undefined,
  dismiss: () => undefined,
  openList: () => undefined,
  goToRow: () => undefined,
  dismissList: () => undefined,
};

const firstRow = (): AskRow => {
  const row = rows[0];

  if (row === undefined) {
    throw new Error('The fixture draws no first row.');
  }

  return row;
};

const drawnSize = (element: DrawnElement): number => {
  const size = element.styles['size']?.[0];

  return typeof size === 'number' ? size : 0;
};

// The narrowest card that fits the title row's fixed parts: the card's inset, each sized child, one
// gap between every pair of children, and the cue's word.
const narrowestCueWidth = (row: DrawnElement): number => {
  const word = cueWordIn(row).texts.join('');
  const children = row.kids.reduce((width, kid) => width + drawnSize(kid), 0);
  const gaps = (row.kids.length - 1) * spacing.small;

  return askCardSize.cardInset + children + word.length * paneHeaderWidth.glyph + gaps;
};

const textChildren = (row: DrawnElement): DrawnElement[] =>
  row.kids.filter((kid) => kid.texts.length > 0);

afterAll(restoreKojaAsksView);

describe('cardElement', () => {
  test('draws the cue word in the muted detail ink on the card and a row title', () => {
    const card = cardElement(ask, null, null, actions, askCardSize.maximumWidth);
    const cardCue = cueWordIn(rowWith(card, ask.agent, 'chevron-right.svg'));
    const list = listElement(rows, actions);
    const rowCue = cueWordIn(rowWith(list, firstRow().ask.spaceName, 'chevron-right.svg'));

    expect(cardCue.texts).toHaveLength(1);
    expect(cardCue.styles['text_color']).toEqual([palette.muted]);
    expect(rowCue.texts).toHaveLength(1);
    expect(rowCue.styles['text_color']).toEqual([palette.muted]);
  });

  test('keeps the cue word whole so the agent label truncates first', () => {
    const card = cardElement(ask, null, null, actions, askCardSize.maximumWidth);
    const row = rowWith(card, ask.agent, 'chevron-right.svg');
    const cue = cueWordIn(row);
    const agent = row.kids.find((kid) => drawnTexts(kid).includes(ask.agent));

    expect(cue.styles['flex_none']).toEqual([]);
    expect(agent?.styles['flex_1']).toEqual([]);
    expect(agent?.styles['truncate']).toBeDefined();
  });

  test('draws the cue only from the width its fixed parts and gaps need', () => {
    const wide = rowWith(
      cardElement(ask, null, null, actions, askCardSize.maximumWidth),
      ask.agent,
      'chevron-right.svg',
    );

    const fits = Math.ceil(narrowestCueWidth(wide));

    const below = rowWith(cardElement(ask, null, null, actions, fits - 1), ask.agent, 'x.svg');
    const at = rowWith(cardElement(ask, null, null, actions, fits), ask.agent, 'x.svg');

    expect(chevronIndex(below)).toBe(-1);
    expect(chevronIndex(at)).toBeGreaterThan(-1);
  });

  test('keeps the more line to its own text and a bare chevron', () => {
    const more = { count: 2, space: 'Hill-climb' };
    const card = cardElement(ask, more, null, actions, askCardSize.maximumWidth);
    const line = elementsWithId(card, 'koja-ask-more')[0];

    expect(line).toBeDefined();

    if (line !== undefined) {
      const chevron = chevronIndex(line);
      const texts = textChildren(line);

      expect(texts).toHaveLength(1);
      expect(texts[0]).toBe(line.kids[chevron - 1]);
      expect(chevron).toBe(line.kids.length - 1);
      expect(drawnTexts(line)).toEqual([moreText(more)]);
    }
  });
});

describe('listElement', () => {
  test('keeps the cue word whole so the row meta truncates first', () => {
    const row = firstRow();
    const list = listElement(rows, actions);
    const title = rowWith(list, row.ask.spaceName, 'chevron-right.svg');
    const cue = cueWordIn(title);
    const meta = title.kids.find((kid) => drawnTexts(kid).includes(rowMeta(row)));

    expect(cue.styles['flex_none']).toEqual([]);
    expect(meta?.styles['flex_shrink']).toEqual([1]);
    expect(meta?.styles['truncate']).toBeDefined();
  });
});

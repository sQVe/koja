import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import {
  descendants,
  drawn,
  drawnIcons,
  drawnTexts,
  elementsWithId,
} from '../../../tests/drawn.ts';
import {
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from '../../../tests/moduleFakes.ts';
import type { Ask } from '../../data/asks.ts';
import { askCardSize, spacing } from '../../kit/size.ts';
import type { AskRow } from './card.ts';
import { bodyGlyph, moreText, rowMeta } from './card.ts';
import type { CardActions } from './view.ts';

const palette = {
  blocked: '#a81e26',
  border: '#b6bbc4',
  dim: '#43464e',
  foreground: '#1e2028',
  hover: '#eef0f3',
  muted: '#383b43',
  popover: '#e6e8eb',
} as const;

Object.assign(globalThis, { kojaModName: 'koja-asks' });

await mock.module('gpui-base', () =>
  gpuiBaseFake({ h_flex: () => drawn(), v_flex: () => drawn() }),
);

await mock.module('gpui-kit', () =>
  gpuiKitFake({ div: () => drawn(), svg: (path: string) => drawn(path) }),
);

await mock.module('herdr', () => herdrFake({ settings: () => ({}), theme: () => palette }));

const kitParts = [
  'button',
  'icon',
  'keycap',
  'overlay/card',
  'overlay/lines',
  'size',
  'text',
  'textRole',
  'theme',
  'font',
];

const kitFake = await realKitIndexFake(kitParts);

await mock.module('../../kit/index.ts', () => kitFake);

const modulePath = './view.ts';

const { cardElement, listElement } = (await import(modulePath)) as {
  cardElement: (
    ask: Ask,
    more: { count: number; space: string } | null,
    hint: null,
    actions: CardActions,
    width: number,
  ) => DrawnElement;
  listElement: (rows: readonly AskRow[], actions: CardActions) => DrawnElement;
};

const ask: Ask = {
  identity: 't1:permission:bun run sandbox up',
  address: 't1',
  spaceId: 's1',
  spaceName: 'Build window shell',
  project: 'koja',
  tabId: 'k1',
  paneId: 'p1',
  agent: 'Claude Code',
  kind: 'permission',
  question: 'Allow this command?',
  command: 'bun run sandbox up',
  seq: 1,
};

const secondAsk: Ask = {
  identity: 't2:question:Which judge model for round 2?',
  address: 't2',
  spaceId: 's2',
  spaceName: 'Hill-climb mode for judges',
  project: 'tau',
  tabId: 'k3',
  paneId: 'p2',
  agent: 'Pi',
  kind: 'question',
  question: 'Which judge model for round 2?',
  command: null,
  seq: 2,
};

const rows: AskRow[] = [
  { ask, age: '2m' },
  { ask: secondAsk, age: '5m' },
];

// A card this wide fits the title row's mark, its labels, the chevron, the dismiss control and
// their gaps, but not the cue's word.
const widthWithoutTheCueWord = 100;

const actions: CardActions = {
  goToAsk: () => undefined,
  dismiss: () => undefined,
  openList: () => undefined,
  goToRow: () => undefined,
  dismissList: () => undefined,
};

// The innermost row that holds the label and the icon as its direct children.
const rowWith = (element: DrawnElement, label: string, iconName: string): DrawnElement => {
  const holders = descendants(element).filter(
    (part) =>
      part.kids.some((kid) => drawnTexts(kid).includes(label)) &&
      part.kids.some((kid) => drawnIcons(kid).includes(iconName)),
  );

  const row = holders.at(-1);

  if (row === undefined) {
    throw new Error(`No row holds ${label} and ${iconName}.`);
  }

  return row;
};

const chevronIndex = (row: DrawnElement): number =>
  row.kids.findIndex((kid) => drawnIcons(kid).includes('chevron-right.svg'));

// The child the cue draws its word in: the one just before the chevron.
const cueWord = (row: DrawnElement): DrawnElement | undefined => row.kids[chevronIndex(row) - 1];

const drawnSize = (element: DrawnElement): number => {
  const size = element.styles['size']?.[0];

  return typeof size === 'number' ? size : 0;
};

// The narrowest card that fits the title row's fixed parts: the card's inset, each sized child, one
// gap between every pair of children, and the cue's word.
const narrowestCueWidth = (row: DrawnElement): number => {
  const word = cueWord(row)?.texts.join('') ?? '';
  const children = row.kids.reduce((width, kid) => width + drawnSize(kid), 0);
  const gaps = (row.kids.length - 1) * spacing.small;

  return askCardSize.cardInset + children + word.length * bodyGlyph + gaps;
};

const textChildren = (row: DrawnElement): DrawnElement[] =>
  row.kids.filter((kid) => kid.texts.length > 0);

const indexOfIcon = (row: DrawnElement, name: string): number =>
  row.kids.findIndex((kid) => drawnIcons(kid).includes(name));

const indexOfText = (row: DrawnElement, text: string): number =>
  row.kids.findIndex((kid) => drawnTexts(kid).includes(text));

afterAll(() => {
  mock.restore();
});

describe('cardElement', () => {
  test('draws the cue word in the title row before the chevron, in the muted detail ink', () => {
    const card = cardElement(ask, null, null, actions, askCardSize.maximumWidth);
    const row = rowWith(card, ask.agent, 'chevron-right.svg');
    const chevron = chevronIndex(row);
    const cue = cueWord(row);
    const dismiss = indexOfIcon(row, 'x.svg');

    expect(cue).toBeDefined();
    expect(cue?.texts).toHaveLength(1);
    expect(cue?.styles['text_color']).toEqual([palette.muted]);
    expect(indexOfText(row, ask.agent)).toBeLessThan(chevron - 1);
    expect(chevron).toBeLessThan(dismiss);
  });

  test('drops the cue word and the chevron on a card below the compact width', () => {
    const narrow = rowWith(cardElement(ask, null, null, actions, 75), ask.agent, 'x.svg');

    const wide = rowWith(
      cardElement(ask, null, null, actions, askCardSize.maximumWidth),
      ask.agent,
      'x.svg',
    );

    expect(chevronIndex(narrow)).toBe(-1);
    expect(textChildren(narrow)).toHaveLength(2);
    expect(drawnIcons(narrow)).toContain('x.svg');
    expect(chevronIndex(wide)).toBeGreaterThan(-1);
    expect(textChildren(wide)).toHaveLength(3);
  });

  test('keeps the cue word whole so the agent label truncates first', () => {
    const card = cardElement(ask, null, null, actions, askCardSize.maximumWidth);
    const row = rowWith(card, ask.agent, 'chevron-right.svg');
    const cue = cueWord(row);
    const agent = row.kids.find((kid) => drawnTexts(kid).includes(ask.agent));

    expect(cue?.styles['flex_none']).toEqual([]);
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

  test('counts the cue word in the compact width so a narrow card drops the whole cue', () => {
    const row = rowWith(
      cardElement(ask, null, null, actions, widthWithoutTheCueWord),
      ask.agent,
      'x.svg',
    );

    expect(chevronIndex(row)).toBe(-1);
    expect(textChildren(row)).toHaveLength(2);
    expect(drawnIcons(row)).toContain('x.svg');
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
    const list = listElement(rows, actions);
    const row = rows[0];

    if (row === undefined) {
      throw new Error('The fixture draws no first row.');
    }

    const title = rowWith(list, row.ask.spaceName, 'chevron-right.svg');
    const cue = cueWord(title);
    const meta = title.kids.find((kid) => drawnTexts(kid).includes(rowMeta(row)));

    expect(cue?.styles['flex_none']).toEqual([]);
    expect(meta?.styles['flex_shrink']).toEqual([1]);
    expect(meta?.styles['truncate']).toBeDefined();
  });

  test('draws the cue word at the end of every list row title line, after the meta', () => {
    const list = listElement(rows, actions);

    for (const row of rows) {
      const title = rowWith(list, row.ask.spaceName, 'chevron-right.svg');
      const chevron = chevronIndex(title);
      const cue = cueWord(title);

      expect(cue).toBeDefined();
      expect(cue?.texts).toHaveLength(1);
      expect(cue?.styles['text_color']).toEqual([palette.muted]);
      expect(indexOfText(title, rowMeta(row))).toBeLessThan(chevron - 1);
      expect(chevron).toBe(title.kids.length - 1);
    }
  });
});

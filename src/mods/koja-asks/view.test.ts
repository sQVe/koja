import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import {
  click,
  clickablesWithText,
  descendants,
  drawn,
  drawnIcons,
  drawnTexts,
  elementWithText,
  elementsWithId,
  elementsWithStyle,
} from '../../../tests/drawn.ts';
import {
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from '../../../tests/moduleFakes.ts';
import type { Ask } from '../../data/asks.ts';
import type { NeedsYouHint } from '../../kit/needsYou.ts';
import { needsYouHint } from '../../kit/needsYou.ts';
import { askCardSize } from '../../kit/size.ts';
import type { AskRow } from './card.ts';
import { cardHintOf, rowMeta } from './card.ts';
import type { CardActions } from './view.ts';

type HoverLook = (box: DrawnElement) => DrawnElement;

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
    hint: NeedsYouHint | null,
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

const questionAsk: Ask = {
  ...ask,
  identity: 't1:question:Which judge model?',
  kind: 'question',
  question: 'Which judge model?',
  command: null,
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

const isShiftedFullBox = (box: DrawnElement): boolean =>
  box.styles['w_full'] !== undefined && box.styles['ml'] !== undefined;

const leftInsetOf = (box: DrawnElement): unknown => box.styles['pl']?.[0] ?? box.styles['ml']?.[0];

const kidLabel = (kid: DrawnElement): string => drawnIcons(kid).at(-1) ?? kid.texts.join('');

const cueWordIn = (row: DrawnElement): DrawnElement | undefined => {
  const chevron = row.kids.findIndex((kid) => drawnIcons(kid).includes('chevron-right.svg'));

  return row.kids[chevron - 1];
};

// Every drawn text but the cue's own word, so a content case can check the rest without pinning it.
const textsWithoutCue = (
  element: DrawnElement,
  cueWords: readonly (DrawnElement | undefined)[],
): string[] => {
  const skipped = new Set(cueWords);

  return descendants(element)
    .filter((part) => !skipped.has(part))
    .flatMap((part) => part.texts);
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

const lineBoxes = (element: DrawnElement, texts: readonly string[]): DrawnElement[] =>
  texts.map((text) => {
    const box = elementWithText(element, text);

    if (box === null) {
      throw new Error(`The element draws no ${text} line.`);
    }

    return box;
  });

// The drawn fake records the hover callback without running it, so run it on a fresh element.
const hoverFill = (part: DrawnElement): string[] => {
  const look = part.styles['hover']?.[0] as HoverLook | undefined;
  const box = drawn();

  if (look !== undefined) {
    look(box);
  }

  return box.backgroundColors;
};

let calls: string[] = [];

const actions: CardActions = {
  goToAsk: () => {
    calls.push('go');
  },
  dismiss: () => {
    calls.push('dismiss');
  },
  openList: () => {
    calls.push('open');
  },
  goToRow: (rowAsk) => {
    calls.push(`row:${rowAsk.address}`);
  },
  dismissList: () => {
    calls.push('dismissList');
  },
};

afterAll(() => {
  mock.restore();
});

beforeEach(() => {
  calls = [];
});

describe('listElement', () => {
  test('draws a Dismiss all button in the title row without an x', () => {
    const list = listElement(rows, actions);
    const dismiss = elementsWithId(list, 'koja-ask-list-dismiss')[0];
    const label = 'Dismiss all';

    expect(dismiss).toBeDefined();

    if (dismiss !== undefined) {
      expect(drawnTexts(dismiss)).toEqual([label]);
      expect(drawnIcons(dismiss)).toEqual([]);
      expect(dismiss.styles['accessibility_label']).toEqual([label]);
    }
  });

  test('lets a long project and age label shrink so the row cue keeps its slot', () => {
    const first = rows[0];

    if (first === undefined) {
      throw new Error('The fixture draws no first row.');
    }

    const list = listElement(rows, actions);
    const row = rowWith(list, first.ask.spaceName, 'chevron-right.svg');
    const meta = elementWithText(row, rowMeta(first));
    const cue = descendants(row).find((part) => part.path?.endsWith('chevron-right.svg') === true);

    expect(meta?.styles['min_w']).toEqual([0]);
    expect(meta?.styles['truncate']).toBeDefined();
    expect(meta?.styles['flex_shrink']).toEqual([1]);
    expect(meta?.styles['flex_none']).toBeUndefined();
    expect(cue?.styles['flex_none']).toEqual([]);
  });

  test('ends every row title line with the go-to cue after the meta', () => {
    const list = listElement(rows, actions);

    for (const row of rows) {
      const rowTitle = rowWith(list, row.ask.spaceName, 'message-circle-question.svg');
      const labels = rowTitle.kids.map(kidLabel);
      const chevron = labels.indexOf('chevron-right.svg');

      expect(chevron).toBe(labels.length - 1);
      expect(labels.indexOf(rowMeta(row))).toBeLessThan(chevron - 1);
      expect(rowTitle.kids[chevron - 1]?.texts).toHaveLength(1);
    }
  });

  test('draws the count and every ask with its space, project, age, agent, question, and command', () => {
    const list = listElement(rows, actions);

    const cues = rows.map((row) =>
      cueWordIn(rowWith(list, row.ask.spaceName, 'chevron-right.svg')),
    );

    expect(textsWithoutCue(list, cues)).toEqual([
      '2 asks in other spaces',
      'Dismiss all',
      'Build window shell',
      'koja · 2m',
      'Claude Code · Allow this command?',
      'bun run sandbox up',
      'Hill-climb mode for judges',
      'tau · 5m',
      'Pi · Which judge model for round 2?',
    ]);

    expect(drawnIcons(list)).toEqual([
      'message-circle-question.svg',
      'chevron-right.svg',
      'message-circle-question.svg',
      'chevron-right.svg',
    ]);
  });

  test('puts the rows in a scrolling body under the title', () => {
    const list = listElement(rows, actions);
    const body = elementsWithStyle(list, 'overflow_y_scrollbar')[0];

    expect(body).toBeDefined();

    if (body !== undefined) {
      expect(drawnTexts(body)).toContain('Build window shell');
      expect(drawnTexts(body)).not.toContain('2 asks in other spaces');
    }
  });

  test('a click on a row goes to that ask', () => {
    const list = listElement(rows, actions);

    const row = clickablesWithText(list, 'Hill-climb mode for judges').at(-1);

    if (row !== undefined) {
      click(row);
    }

    expect(calls).toEqual(['row:t2']);
  });

  test('a row fills on hover and is clickable', () => {
    const list = listElement(rows, actions);
    const clickable = new Set(elementsWithStyle(list, 'cursor_pointer'));

    const rowNames = rows.map((row) => row.ask.spaceName);

    const rowsWithHover = elementsWithStyle(list, 'hover').filter(
      (part) => clickable.has(part) && rowNames.some((name) => drawnTexts(part).includes(name)),
    );

    const fills = rowsWithHover.map((part) => hoverFill(part));

    expect(rowsWithHover.map((part) => drawnTexts(part)[0])).toEqual([
      'Build window shell',
      'Hill-climb mode for judges',
    ]);

    expect(fills).toEqual([[palette.hover], [palette.hover]]);
  });

  test('lets the dismiss label shrink so the control stays inside a narrow card', () => {
    const list = listElement(rows, actions);
    const dismiss = elementsWithId(list, 'koja-ask-list-dismiss')[0];

    expect(dismiss).toBeDefined();

    if (dismiss !== undefined) {
      const label = dismiss.kids.find((kid) => drawnTexts(kid).includes('Dismiss all'));

      expect(dismiss.styles['min_w']).toEqual([0]);
      expect(dismiss.styles['flex_shrink']).toEqual([1]);
      expect(dismiss.styles['accessibility_label']).toEqual(['Dismiss all']);
      expect(label?.styles['min_w']).toEqual([0]);
      expect(label?.styles['truncate']).toBeDefined();
    }
  });

  test('the list dismiss control dismisses every ask without a jump', () => {
    const list = listElement(rows, actions);

    const dismiss = elementsWithStyle(list, 'id').find(
      (part) => part.styles['id']?.[0] === 'koja-ask-list-dismiss',
    );

    expect(dismiss).toBeDefined();

    if (dismiss !== undefined) {
      click(dismiss);
    }

    expect(calls).toEqual(['dismissList']);
  });
});

describe('wrapped lines', () => {
  test('draws the card question and command inside the width the height model uses', () => {
    const card = cardElement(ask, null, null, actions, askCardSize.maximumWidth);
    const boxes = lineBoxes(card, ['Allow this command?', 'bun run sandbox up']);

    for (const box of boxes) {
      expect(isShiftedFullBox(box)).toBe(false);
      expect(leftInsetOf(box)).toBe(askCardSize.textInset);
    }
  });

  test('draws a row detail and command inside the width the height model uses', () => {
    const list = listElement(rows, actions);
    const boxes = lineBoxes(list, ['Claude Code · Allow this command?', 'bun run sandbox up']);

    for (const box of boxes) {
      expect(isShiftedFullBox(box)).toBe(false);
      expect(leftInsetOf(box)).toBe(askCardSize.textInset);
    }
  });
});

describe('cardElement', () => {
  test('shows the go-to cue in the title row at rest, before the dismiss control', () => {
    const card = cardElement(ask, null, null, actions, askCardSize.maximumWidth);
    const row = rowWith(card, ask.agent, 'x.svg');
    const labels = row.kids.map(kidLabel);
    const chevron = labels.indexOf('chevron-right.svg');

    expect(chevron).toBeGreaterThan(labels.indexOf(ask.agent));
    expect(chevron).toBeLessThan(labels.indexOf('x.svg'));
    expect(row.kids[chevron - 1]?.texts).toHaveLength(1);
  });

  test('hides the go-to cue below the title row width so the dismiss control keeps its slot', () => {
    const narrow = rowWith(cardElement(ask, null, null, actions, 75), ask.agent, 'x.svg');

    const wide = rowWith(
      cardElement(ask, null, null, actions, askCardSize.maximumWidth),
      ask.agent,
      'x.svg',
    );

    const narrowLabels = narrow.kids.map(kidLabel);
    const wideLabels = wide.kids.map(kidLabel);

    expect(narrowLabels).not.toContain('chevron-right.svg');
    expect(narrowLabels).toContain('x.svg');
    expect(narrow.kids.filter((kid) => kid.texts.length > 0)).toHaveLength(2);
    expect(wideLabels).toContain('chevron-right.svg');
  });

  test('lets a long space name shrink so the dismiss control keeps its slot', () => {
    const card = cardElement(ask, null, null, actions, askCardSize.maximumWidth);
    const label = elementWithText(card, ask.spaceName);
    const dismiss = elementsWithId(card, 'koja-ask-dismiss')[0];
    const cue = descendants(card).find((part) => part.path?.endsWith('chevron-right.svg') === true);

    expect(label?.styles['min_w']).toEqual([0]);
    expect(label?.styles['truncate']).toBeDefined();
    expect(label?.styles['flex_shrink']).toEqual([1]);
    expect(label?.styles['flex_none']).toBeUndefined();
    expect(cue?.styles['flex_none']).toEqual([]);
    expect(dismiss?.styles['flex_none']).toEqual([]);
  });

  test('draws the space, the agent, the question, and the command', () => {
    const card = cardElement(ask, null, null, actions, askCardSize.maximumWidth);
    const cue = cueWordIn(rowWith(card, ask.agent, 'chevron-right.svg'));

    expect(textsWithoutCue(card, [cue])).toEqual([
      'Build window shell',
      'Claude Code',
      'Allow this command?',
      'bun run sandbox up',
    ]);

    expect(drawnIcons(card)).toEqual(['message-circle-question.svg', 'chevron-right.svg', 'x.svg']);
  });

  test('draws a question ask without a command line', () => {
    const card = cardElement(questionAsk, null, null, actions, askCardSize.maximumWidth);
    const cue = cueWordIn(rowWith(card, questionAsk.agent, 'chevron-right.svg'));

    expect(textsWithoutCue(card, [cue])).toEqual([
      'Build window shell',
      'Claude Code',
      'Which judge model?',
    ]);
  });

  test('draws the jump key and its hint under the question', () => {
    const card = cardElement(ask, null, needsYouHint, actions, askCardSize.maximumWidth);
    const cue = cueWordIn(rowWith(card, ask.agent, 'chevron-right.svg'));
    const texts = textsWithoutCue(card, [cue]);

    expect(texts).toEqual([
      'Build window shell',
      'Claude Code',
      'Allow this command?',
      'bun run sandbox up',
      ...needsYouHint.keys,
      needsYouHint.text,
    ]);
  });

  test('draws the jump key and a hint that says it goes to this ask', () => {
    const hint = cardHintOf({
      target: { space: ask.spaceId, tab: ask.tabId, pane: ask.paneId },
      askPane: ask.paneId,
      spaceName: ask.spaceName,
    });

    const card = cardElement(ask, null, hint, actions, askCardSize.maximumWidth);

    expect(drawnTexts(card)).toContain('Go to this ask');
    expect(drawnTexts(card)).toContain(')');
  });

  test('marks the hint row and its text as shrinkable', () => {
    const card = cardElement(ask, null, needsYouHint, actions, askCardSize.maximumWidth);
    const text = elementWithText(card, needsYouHint.text);

    const row = elementsWithId(card, 'koja-ask-hint')[0];

    expect(text?.styles['truncate']).toBeDefined();
    expect(row?.styles['min_w']).toEqual([0]);
  });

  test('shows a default cursor on the hint row so it does not offer the card click', () => {
    const card = cardElement(ask, null, needsYouHint, actions, askCardSize.maximumWidth);
    const row = elementsWithId(card, 'koja-ask-hint')[0];

    expect(row?.styles['cursor_default']).toBeDefined();
    expect(row?.styles['cursor_pointer']).toBeUndefined();
  });

  test('a click on the hint line stops at the hint instead of going to the ask', () => {
    const hint = { keys: [')'], text: 'Go to Hill-climb' };
    const card = cardElement(ask, null, hint, actions, askCardSize.maximumWidth);
    const row = elementsWithId(card, 'koja-ask-hint')[0];

    expect(row).toBeDefined();

    let stopped = 0;

    if (row !== undefined) {
      click(row, {
        stop_propagation: () => {
          stopped += 1;
        },
      });
    }

    expect(stopped).toBe(1);
    expect(calls).toEqual([]);
  });

  test('draws one more line naming the next ask space', () => {
    const without = drawnTexts(cardElement(ask, null, null, actions, askCardSize.maximumWidth));

    const withMore = drawnTexts(
      cardElement(ask, { count: 2, space: 'Hill-climb' }, null, actions, askCardSize.maximumWidth),
    );

    expect(withMore).toEqual([...without, '2 more asks in Hill-climb']);
  });

  test('a click on the card goes to the ask', () => {
    const card = cardElement(ask, null, null, actions, askCardSize.maximumWidth);

    const clickable = elementsWithStyle(card, 'cursor_pointer')[0];

    expect(clickable).toBeDefined();

    if (clickable !== undefined) {
      click(clickable);
    }

    expect(calls).toEqual(['go']);
  });

  test('a click on the more line opens the list without going to the ask', () => {
    const card = cardElement(
      ask,
      { count: 2, space: 'Hill-climb' },
      null,
      actions,
      askCardSize.maximumWidth,
    );

    const more = elementsWithStyle(card, 'id').find(
      (part) => part.styles['id']?.[0] === 'koja-ask-more',
    );

    expect(more).toBeDefined();

    let stopped = 0;

    if (more !== undefined) {
      click(more, {
        stop_propagation: () => {
          stopped += 1;
        },
      });
    }

    expect(stopped).toBe(1);
    expect(calls).toEqual(['open']);
  });

  test('the dismiss control marks the ask dismissed without going to it', () => {
    const card = cardElement(ask, null, null, actions, askCardSize.maximumWidth);

    const dismiss = elementsWithId(card, 'koja-ask-dismiss')[0];

    expect(dismiss).toBeDefined();

    let stopped = 0;

    if (dismiss !== undefined) {
      click(dismiss, {
        stop_propagation: () => {
          stopped += 1;
        },
      });
    }

    expect(stopped).toBe(1);
    expect(calls).toEqual(['dismiss']);
  });
});

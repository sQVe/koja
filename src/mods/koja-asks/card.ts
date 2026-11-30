import type { Ask } from '../../data/asks.ts';
import { listOf, numberOf, recordOf, stringOf } from '../../kit/fields.ts';
import type { NeedsYouHint } from '../../kit/needsYou.ts';
import type { JumpTarget } from '../../kit/needsYou/needsYouJump.ts';
import { nextNeedsYouKey } from '../../kit/normalKeys.ts';
import { askCardSize, controlSize, keycapSize, spacing, textSize } from '../../kit/size.ts';

export interface CardMore {
  count: number;
  space: string;
}

export interface AskRow {
  ask: Ask;
  age: string;
}

export interface CardText {
  question: string;
  command: string | null;
  more: string | null;
  hint: NeedsYouHint | null;
}

export interface SignatureContent {
  text: CardText;
  rows: readonly AskRow[] | null;
  // The identity of the row the jump key lands on, which the list marks with its keycap.
  mark: string | null;
}

export interface CardBox {
  sizePx: number | null;
  hidden: boolean;
}

export interface WindowBounds {
  width: number;
  height: number;
  maximized: boolean;
}

export interface CardWindow extends WindowBounds {
  zoom: number;
}

export interface CardGeometrySources {
  window: CardWindow | null;
  sidebar: CardBox | null;
  panel: CardBox | null;
}

export interface CardGeometry {
  width: number;
  height: number;
  at: { x: number; y: number } | null;
}

export interface CardHintFacts {
  target: JumpTarget | null;
  askPane: string;
  spaceName: string | null;
}

export interface ListMarkFacts {
  normalMode: boolean;
  rows: readonly AskRow[];
  target: JumpTarget | null;
}

const {
  maximumWidth,
  paneClearance,
  cardInset,
  textInset,
  bodyLineHeight,
  terminalLineHeight,
  detailLineHeight,
  listLineHeight,
  listGap,
  rowPaddingX,
  rowPaddingY,
  rowGap,
} = askCardSize;

// The card's live band is a fixed reserve of terminal rows in a windowed window, not one that
// follows the prompt: reading the cursor row would replace the user's selection.
const liveBand = askCardSize.liveRows * terminalLineHeight;

// The title row and the question's first line. The floor wins over clipping the question while the
// window can hold it; a shorter window fits the card to the window instead.
const minimumCardHeight = cardInset + controlSize.button + spacing.small + bodyLineHeight;

// A conservative advance per character, so the estimate never falls below the height GPUI draws.
const bodyGlyph = 7.5;

// The terminal font's advance is about 0.6 em at the body size.
const terminalGlyphShare = 0.6;

const terminalGlyph = textSize.default * terminalGlyphShare;

export const moreText = (more: CardMore): string => {
  const asks = more.count === 1 ? 'ask' : 'asks';

  return `${more.count} more ${asks} in ${more.space}`;
};

export const listTitle = (count: number): string => `${count} asks in other spaces`;

export const rowDetail = (row: AskRow): string => `${row.ask.agent} · ${row.ask.question}`;

export const rowMeta = (row: AskRow): string => `${row.ask.project} · ${row.age}`;

const targetsAsk = (target: JumpTarget | null, pane: string): boolean => target?.pane === pane;

// The card's hint and the list's mark read the jump key's landing pane through one test, so the two
// surfaces can never name different panes.
export const listMarkOf = (facts: ListMarkFacts): string | null => {
  if (!facts.normalMode) {
    return null;
  }

  const row = facts.rows.find((candidate) => targetsAsk(facts.target, candidate.ask.paneId));

  return row?.ask.identity ?? null;
};

export const cardHintOf = (facts: CardHintFacts): NeedsYouHint | null => {
  const target = facts.target;

  if (target === null) {
    return null;
  }

  const keys = nextNeedsYouKey.keys;

  if (targetsAsk(target, facts.askPane)) {
    return { keys, text: 'Go to this ask' };
  }

  if (facts.spaceName === null) {
    return null;
  }

  return { keys, text: `Go to ${facts.spaceName}` };
};

export const cardTextOf = (
  ask: Ask,
  more: CardMore | null,
  hint: NeedsYouHint | null,
): CardText => ({
  question: ask.question,
  command: ask.command,
  more: more === null ? null : moreText(more),
  hint,
});

const wrapLineCount = (text: string, width: number, glyph: number): number => {
  const maximum = Math.max(1, Math.floor(width / glyph));
  const words = text.split(/\s+/u).filter((word) => word !== '');

  let lines = 1;
  let current = 0;

  for (const word of words) {
    if (current === 0) {
      current = word.length;
    } else if (current + 1 + word.length <= maximum) {
      current += 1 + word.length;
    } else {
      lines += 1;
      current = word.length;
    }

    while (current > maximum) {
      lines += 1;
      current -= maximum;
    }
  }

  return lines;
};

const textWidthOf = (width: number): number => Math.max(1, width - cardInset - textInset);

export const cardHeight = (text: CardText, width: number): number => {
  const textWidth = textWidthOf(width);

  let height = cardInset + controlSize.button;

  height += spacing.small;
  height += wrapLineCount(text.question, textWidth, bodyGlyph) * bodyLineHeight;

  if (text.command !== null) {
    height += spacing.small;
    height += wrapLineCount(text.command, textWidth, terminalGlyph) * terminalLineHeight;
  }

  if (text.more !== null) {
    height += spacing.small + detailLineHeight;
  }

  if (text.hint !== null) {
    height += spacing.small + Math.max(keycapSize.height, detailLineHeight);
  }

  return height;
};

const rowHeight = (row: AskRow, width: number): number => {
  const textWidth = width - textInset;

  let height = 2 * rowPaddingY + listLineHeight + rowGap;

  height += wrapLineCount(rowDetail(row), textWidth, bodyGlyph) * bodyLineHeight;

  if (row.ask.command !== null) {
    height += rowGap;
    height += wrapLineCount(row.ask.command, textWidth, terminalGlyph) * terminalLineHeight;
  }

  return height;
};

export const listHeight = (rows: readonly AskRow[], width: number): number => {
  const contentWidth = width - cardInset;

  let height = cardInset + listLineHeight;

  for (const row of rows) {
    height += listGap;
    height += rowHeight(row, contentWidth - 2 * rowPaddingX);
  }

  return height;
};

const boxWidth = (box: CardBox | null): number => {
  if (box === null || box.hidden || box.sizePx === null) {
    return 0;
  }

  return box.sizePx;
};

export const cardGeometry = (
  sources: CardGeometrySources,
  heightAt: (width: number) => number,
): CardGeometry => {
  const width = maximumWidth;

  if (sources.window === null || sources.window.maximized) {
    return { width, height: heightAt(width), at: null };
  }

  const zoom = sources.window.zoom > 0 ? sources.window.zoom : 1;
  const left = boxWidth(sources.sidebar);
  const panel = boxWidth(sources.panel);
  const mainWidth = Math.max(0, sources.window.width / zoom - left - panel);
  const cardWidth = Math.min(maximumWidth, Math.max(0, mainWidth - 2 * paneClearance));

  const windowHeight = sources.window.height / zoom;
  const availableHeight = windowHeight - spacing.small - paneClearance - liveBand;

  const height = Math.min(
    heightAt(cardWidth),
    Math.max(minimumCardHeight, availableHeight),
    windowHeight,
  );

  const x = (left + (mainWidth - cardWidth) / 2) * zoom;

  const y = Math.max(
    0,
    sources.window.height - (spacing.small + paneClearance + liveBand + height) * zoom,
  );

  return { width: cardWidth, height, at: { x: Math.round(x), y: Math.round(y) } };
};

const askSignature = (ask: Ask): Record<string, unknown> => ({
  space: ask.spaceName,
  agent: ask.agent,
  spaceId: ask.spaceId,
  tabId: ask.tabId,
  paneId: ask.paneId,
});

// The age stays out on purpose: it changes every minute, and a new signature would recreate the
// overlay and reset the list's scroll.
const rowSignature = (row: AskRow): Record<string, unknown> => ({
  ...askSignature(row.ask),
  identity: row.ask.identity,
  question: row.ask.question,
  command: row.ask.command,
  project: row.ask.project,
});

export const cardSignature = (
  ask: Ask,
  content: SignatureContent,
  geometry: CardGeometry,
): string =>
  JSON.stringify({
    ...askSignature(ask),
    text: content.text,
    rows: content.rows?.map(rowSignature) ?? null,
    mark: content.mark,
    geometry,
  });

export const windowBoundsOf = (value: unknown): WindowBounds | null => {
  const record = recordOf(value);
  const bounds = listOf(record['bounds']);
  const width = numberOf(bounds[2]);
  const height = numberOf(bounds[3]);

  if (width === null || height === null) {
    return null;
  }

  if (width <= 0 || height <= 0) {
    return null;
  }

  const state = stringOf(record['state']);

  return { width, height, maximized: state === 'maximized' || state === 'fullscreen' };
};

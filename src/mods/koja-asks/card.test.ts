import { describe, expect, test } from 'bun:test';

import type { Ask } from '../../data/asks.ts';
import { needsYouHint } from '../../kit/needsYou.ts';
import type { JumpFacts } from '../../kit/needsYou/needsYouJump.ts';
import { needsYouTarget } from '../../kit/needsYou/needsYouJump.ts';
import { askCardSize, controlSize, spacing } from '../../kit/size.ts';
import type { AskRow, CardGeometry, CardText, CardWindow } from './card.ts';
import {
  cardGeometry,
  cardHeight,
  cardHintOf,
  cardSignature,
  listHeight,
  listMarkOf,
  moreText,
  windowBoundsOf,
} from './card.ts';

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

const row = (overrides: Partial<Ask> = {}, age = '2m'): AskRow => ({
  ask: { ...ask, ...overrides },
  age,
});

const text: CardText = {
  question: 'Allow this command?',
  command: 'bun run sandbox up',
  more: null,
  hint: null,
};

const sources = (
  width: number,
  height: number,
  panelHidden = true,
  zoom = 1,
  maximized = false,
): {
  window: CardWindow;
  sidebar: { sizePx: number; hidden: boolean };
  panel: { sizePx: number; hidden: boolean };
} => ({
  window: { width, height, maximized, zoom },
  sidebar: { sizePx: 268, hidden: false },
  panel: { sizePx: 368, hidden: panelHidden },
});

const liveBand = askCardSize.liveRows * askCardSize.terminalLineHeight;

const bottomEdge = (geometry: CardGeometry, zoom: number): number =>
  (geometry.at?.y ?? 0) + geometry.height * zoom;

const heightAt =
  (card: CardText) =>
  (width: number): number =>
    cardHeight(card, width);

const listHeightAt =
  (rows: readonly AskRow[]) =>
  (width: number): number =>
    listHeight(rows, width);

describe('moreText', () => {
  test('counts one ask and several asks', () => {
    expect(moreText({ count: 1, space: 'Hill-climb' })).toBe('1 more ask in Hill-climb');
    expect(moreText({ count: 2, space: 'Hill-climb' })).toBe('2 more asks in Hill-climb');
  });
});

describe('cardHintOf', () => {
  test('names this ask when the jump key lands on the ask pane', () => {
    const hint = cardHintOf({
      target: { space: 's1', tab: 'k1', pane: 'p1' },
      askPane: 'p1',
      spaceName: 'Build window shell',
    });

    expect(hint).toEqual({ keys: [')'], text: 'Go to this ask' });
  });

  test('names the other ask space when the jump key leaves the shown newest ask', () => {
    const facts: JumpFacts = {
      step: 1,
      visibleSpaces: ['s1', 's2'],
      spaces: [
        { id: 's1', tabs: [{ id: 'k1' }] },
        { id: 's2', tabs: [{ id: 'k3' }] },
      ],
      panes: [
        { pane: 'p1', tab: 'k1', status: 'idle' },
        { pane: 'p2', tab: 'k1', status: 'blocked' },
        { pane: 'p3', tab: 'k3', status: 'blocked' },
      ],
      focusedPane: 'p1',
    };

    const newest = { ...ask, paneId: 'p3', spaceId: 's2', spaceName: 'Hill-climb' };

    const hint = cardHintOf({
      target: needsYouTarget(facts),
      askPane: newest.paneId,
      spaceName: 'Build window shell',
    });

    expect(hint).toEqual({ keys: [')'], text: 'Go to Build window shell' });
  });

  test('draws no hint without a pane to jump to', () => {
    expect(cardHintOf({ target: null, askPane: 'p1', spaceName: null })).toBeNull();
  });
});

describe('listMarkOf', () => {
  const rows = [row(), row({ identity: 't2:question:x', paneId: 'p2' }, '5m')];

  test('marks the row the jump key lands on', () => {
    const target = { space: 's1', tab: 'k1', pane: 'p2' };

    expect(listMarkOf({ normalMode: true, rows, target })).toBe('t2:question:x');
  });

  test('marks the row the card hint names as this ask', () => {
    const target = { space: 's1', tab: 'k1', pane: 'p1' };
    const marked = listMarkOf({ normalMode: true, rows, target });

    const hint = cardHintOf({ target, askPane: 'p1', spaceName: 'Build window shell' });

    expect(hint?.text).toBe('Go to this ask');
    expect(marked).toBe('t1:permission:bun run sandbox up');
  });

  test('marks no row when the jump key lands outside the list', () => {
    const target = { space: 's3', tab: 'k9', pane: 'p9' };

    expect(listMarkOf({ normalMode: true, rows, target })).toBeNull();
  });

  test('marks no row in insert mode', () => {
    const target = { space: 's1', tab: 'k1', pane: 'p2' };

    expect(listMarkOf({ normalMode: false, rows, target })).toBeNull();
  });

  test('marks no row without a pane to jump to', () => {
    expect(listMarkOf({ normalMode: true, rows, target: null })).toBeNull();
  });
});

describe('cardHeight', () => {
  test('grows with the command and the more line', () => {
    const base = cardHeight({ ...text, command: null }, askCardSize.maximumWidth);

    expect(cardHeight(text, askCardSize.maximumWidth)).toBeGreaterThan(base);

    expect(
      cardHeight({ ...text, more: '1 more ask in X' }, askCardSize.maximumWidth),
    ).toBeGreaterThan(cardHeight(text, askCardSize.maximumWidth));
  });

  test('grows with the jump hint', () => {
    const withHint = cardHeight({ ...text, hint: needsYouHint }, askCardSize.maximumWidth);

    expect(withHint).toBeGreaterThan(cardHeight(text, askCardSize.maximumWidth));
  });
});

describe('listHeight', () => {
  test('adds a row for each ask and a line for a command', () => {
    const one = listHeight([row()], askCardSize.maximumWidth);

    const two = listHeight(
      [row(), row({ identity: 't2:question:x', project: 'tau' }, '5m')],
      askCardSize.maximumWidth,
    );

    expect(two).toBeGreaterThan(one);
    expect(one).toBeGreaterThan(listHeight([row({ command: null })], askCardSize.maximumWidth));
  });

  test('caps a long list to the height above the pane bottom', () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      row({ identity: `t${index}:permission:bun run up` }),
    );

    const geometry = cardGeometry(sources(1280, 820), listHeightAt(many));
    const available = 820 - spacing.small - askCardSize.paneClearance - liveBand;

    expect(listHeight(many, askCardSize.maximumWidth)).toBeGreaterThan(available);
    expect(geometry.height).toBe(available);
  });

  test('grows when a question wraps in a narrower card', () => {
    const long = { question: 'a'.repeat(400) };
    const wide = listHeight([row(long)], askCardSize.maximumWidth);
    const narrow = listHeight([row(long)], 200);

    expect(narrow).toBeGreaterThan(wide);
  });
});

describe('cardGeometry', () => {
  test('centers the card in the main column and leaves the clearance above the pane bottom', () => {
    const geometry = cardGeometry(sources(1280, 820), heightAt(text));
    const height = cardHeight(text, askCardSize.maximumWidth);

    expect(geometry.width).toBe(askCardSize.maximumWidth);
    expect(geometry.height).toBe(height);

    expect(geometry.at).toEqual({
      x: 564,
      y: 820 - spacing.small - askCardSize.paneClearance - liveBand - height,
    });
  });

  test('keeps the main column between the sidebar and a shown panel', () => {
    const geometry = cardGeometry(sources(1280, 820, false), heightAt(text));

    expect(geometry.at?.x).toBe(268 + (1280 - 268 - 368 - askCardSize.maximumWidth) / 2);
  });

  test('shrinks the card to the main column less its two insets', () => {
    const geometry = cardGeometry(sources(640, 820), heightAt(text));

    expect(geometry.width).toBe(640 - 268 - 2 * askCardSize.paneClearance);
  });

  test('places the card in physical pixels at a non-default zoom', () => {
    const geometry = cardGeometry(sources(2560, 1640, true, 2), heightAt(text));
    const height = cardHeight(text, askCardSize.maximumWidth);

    expect(geometry.width).toBe(askCardSize.maximumWidth);

    expect(geometry.at).toEqual({
      x: (268 + (1280 - 268 - askCardSize.maximumWidth) / 2) * 2,
      y: 1640 - (spacing.small + askCardSize.paneClearance + liveBand + height) * 2,
    });
  });

  test('keeps three terminal rows clear above the window bottom at zoom 1 and zoom 2', () => {
    for (const zoom of [1, 2]) {
      const windowHeight = 820 * zoom;

      const geometry = cardGeometry(sources(1280 * zoom, windowHeight, true, zoom), heightAt(text));

      const height = cardHeight(text, askCardSize.maximumWidth);

      // 51 px is three 17 px terminal rows, pinned here so a smaller reserve fails the test.
      const clearance = (spacing.small + askCardSize.paneClearance + 51) * zoom;

      expect(geometry.height).toBe(height);
      expect(bottomEdge(geometry, zoom)).toBe(windowHeight - clearance);
    }
  });

  test('clamps a long list to the height above the band at a non-default zoom', () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      row({ identity: `t${index}:permission:bun run up` }),
    );

    const geometry = cardGeometry(sources(2560, 400, true, 2), listHeightAt(many));
    const available = 400 / 2 - spacing.small - askCardSize.paneClearance - liveBand;

    expect(listHeight(many, askCardSize.maximumWidth)).toBeGreaterThan(available);
    expect(geometry.height).toBe(available);
  });

  test('keeps the floor height and a non-negative y when the window is too short for the band', () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      row({ identity: `t${index}:permission:bun run up` }),
    );

    const geometry = cardGeometry(sources(1280, 100), listHeightAt(many));

    const floor =
      askCardSize.cardInset + controlSize.button + spacing.small + askCardSize.bodyLineHeight;

    expect(geometry.height).toBe(floor);
    expect(geometry.at?.y).toBe(0);
  });

  test('fits the card to a window shorter than the floor', () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      row({ identity: `t${index}:permission:bun run up` }),
    );

    const geometry = cardGeometry(sources(1280, 40), listHeightAt(many));

    expect(geometry.height).toBe(40);
    expect(geometry.at?.y).toBe(0);
    expect(bottomEdge(geometry, 1)).toBeLessThanOrEqual(40);
  });

  test('fits the card to a short window at a non-default zoom', () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      row({ identity: `t${index}:permission:bun run up` }),
    );

    const geometry = cardGeometry(sources(2560, 80, true, 2), listHeightAt(many));

    expect(geometry.height).toBe(40);
    expect(geometry.at?.y).toBe(0);
    expect(bottomEdge(geometry, 2)).toBeLessThanOrEqual(80);
  });

  test('opens centered when the window size is unknown', () => {
    const geometry = cardGeometry({ ...sources(0, 0), window: null }, heightAt(text));

    expect(geometry.at).toBeNull();
    expect(geometry.width).toBe(askCardSize.maximumWidth);
  });

  test('opens centered when the window is maximized and its bounds are stale', () => {
    const geometry = cardGeometry(sources(1280, 820, true, 1, true), heightAt(text));

    expect(geometry.at).toBeNull();
  });
});

describe('cardSignature', () => {
  test('changes when the geometry changes and stays the same for identical inputs', () => {
    const geometry = cardGeometry(sources(1280, 820), heightAt(text));
    const content = { text, rows: null, mark: null };
    const signature = cardSignature(ask, content, geometry);
    const moved = cardSignature(ask, content, { ...geometry, at: { x: 1, y: 2 } });

    expect(cardSignature(ask, content, { ...geometry })).toBe(signature);
    expect(moved).not.toBe(signature);
  });

  test('stays the same when only the ages of a listed queue change', () => {
    const rows = [row(), row({ identity: 't2:question:x' }, '5m')];
    const geometry = cardGeometry(sources(1280, 820), listHeightAt(rows));
    const signature = cardSignature(ask, { text, rows, mark: null }, geometry);

    const aged = [row({}, '3m'), row({ identity: 't2:question:x' }, '6m')];

    expect(cardSignature(ask, { text, rows: aged, mark: null }, geometry)).toBe(signature);
  });

  test('changes when a listed ask is replaced', () => {
    const rows = [row(), row({ identity: 't2:question:x' }, '5m')];
    const geometry = cardGeometry(sources(1280, 820), listHeightAt(rows));
    const signature = cardSignature(ask, { text, rows, mark: null }, geometry);

    const replaced = [row(), row({ identity: 't3:question:y' }, '5m')];
    const replacedGeometry = cardGeometry(sources(1280, 820), listHeightAt(replaced));

    expect(cardSignature(ask, { text, rows: replaced, mark: null }, replacedGeometry)).not.toBe(
      signature,
    );
  });

  test('changes when the jump target moves to another space', () => {
    const geometry = cardGeometry(sources(1280, 820), heightAt(text));
    const here = { ...text, hint: { keys: [')'], text: 'Go to this ask' } };
    const there = { ...text, hint: { keys: [')'], text: 'Go to Hill-climb' } };

    expect(cardSignature(ask, { text: here, rows: null, mark: null }, geometry)).not.toBe(
      cardSignature(ask, { text: there, rows: null, mark: null }, geometry),
    );
  });

  test('changes when the list mark moves to another row', () => {
    const rows = [row(), row({ identity: 't2:question:x' }, '5m')];
    const geometry = cardGeometry(sources(1280, 820), listHeightAt(rows));
    const unmarked = cardSignature(ask, { text, rows, mark: null }, geometry);

    const here = cardSignature(
      ask,
      { text, rows, mark: 't1:permission:bun run sandbox up' },
      geometry,
    );

    const there = cardSignature(ask, { text, rows, mark: 't2:question:x' }, geometry);

    expect(here).not.toBe(unmarked);
    expect(there).not.toBe(here);
  });

  test('changes when the jump hint appears', () => {
    const geometry = cardGeometry(sources(1280, 820), heightAt(text));
    const plain = cardSignature(ask, { text, rows: null, mark: null }, geometry);

    const hinted = cardSignature(
      ask,
      { text: { ...text, hint: needsYouHint }, rows: null, mark: null },
      geometry,
    );

    expect(hinted).not.toBe(plain);
  });
});

describe('windowBoundsOf', () => {
  test('reads the width and height from the window bounds', () => {
    expect(windowBoundsOf({ state: 'windowed', bounds: [0, 0, 1280, 820] })).toEqual({
      width: 1280,
      height: 820,
      maximized: false,
    });
  });

  test('marks maximized and fullscreen bounds as stale', () => {
    expect(windowBoundsOf({ state: 'maximized', bounds: [0, 0, 1280, 820] })?.maximized).toBe(true);

    expect(windowBoundsOf({ state: 'fullscreen', bounds: [0, 0, 1280, 820] })?.maximized).toBe(
      true,
    );
  });

  test('rejects a missing or empty size', () => {
    expect(windowBoundsOf(null)).toBeNull();
    expect(windowBoundsOf({ bounds: [0, 0] })).toBeNull();
    expect(windowBoundsOf({ bounds: [0, 0, 0, 820] })).toBeNull();
  });
});

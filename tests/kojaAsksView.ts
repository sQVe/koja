import { mock } from 'bun:test';

import type { Ask } from '../src/data/asks.ts';
import type { AskRow } from '../src/mods/koja-asks/card.ts';
import type { CardActions } from '../src/mods/koja-asks/view.ts';
import type * as viewModule from '../src/mods/koja-asks/view.ts';
import type { DrawnElement } from './drawn.ts';
import { descendants, drawn, drawnIcons, drawnTexts } from './drawn.ts';
import { gpuiBaseFake, gpuiKitFake, herdrFake, realKitIndexFake } from './moduleFakes.ts';
import type { SavedGlobals } from './savedGlobals.ts';
import { restoreGlobals, saveGlobals } from './savedGlobals.ts';

interface AskView {
  cardElement: (...args: Parameters<typeof viewModule.cardElement>) => DrawnElement;
  listElement: (...args: Parameters<typeof viewModule.listElement>) => DrawnElement;
}

export const palette = {
  blocked: '#a81e26',
  border: '#b6bbc4',
  dim: '#43464e',
  foreground: '#1e2028',
  hover: '#eef0f3',
  muted: '#383b43',
  popover: '#e6e8eb',
  selected: '#dfe3ea',
} as const;

export const ask: Ask = {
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

export const questionAsk: Ask = {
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

export const rows: AskRow[] = [
  { ask, age: '2m' },
  { ask: secondAsk, age: '5m' },
];

// The drawn view's actions, for a case that reads what a card or a row draws rather than what it
// does.
export const cardActions: CardActions = {
  goToAsk: () => undefined,
  dismiss: () => undefined,
  openList: () => undefined,
  goToRow: () => undefined,
  dismissList: () => undefined,
};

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

let savedGlobals: SavedGlobals = new Map();

const mockModules = async (): Promise<void> => {
  if (savedGlobals.size > 0) {
    return;
  }

  savedGlobals = saveGlobals(['kojaModName']);
  Object.assign(globalThis, { kojaModName: 'koja-asks' });

  await mock.module('gpui-base', () =>
    gpuiBaseFake({ h_flex: () => drawn(), v_flex: () => drawn() }),
  );

  await mock.module('gpui-kit', () =>
    gpuiKitFake({ div: () => drawn(), svg: (path: string) => drawn(path) }),
  );

  await mock.module('herdr', () => herdrFake({ settings: () => ({}), theme: () => palette }));

  const kitFake = await realKitIndexFake(kitParts);

  await mock.module('../src/kit/index.ts', () => kitFake);
};

// The drawn fake draws a different element type than the view module declares.
export const setupKojaAsksView = async (): Promise<AskView> => {
  await mockModules();

  return (await import('../src/mods/koja-asks/view.ts')) as unknown as AskView;
};

export const restoreKojaAsksView = (): void => {
  restoreGlobals(savedGlobals);
  mock.restore();
};

export const chevronIndex = (row: DrawnElement): number =>
  row.kids.findIndex((kid) => drawnIcons(kid).includes('chevron-right.svg'));

export const cueWordIn = (row: DrawnElement): DrawnElement => {
  const chevron = chevronIndex(row);
  const cue = chevron === -1 ? undefined : row.kids[chevron - 1];

  if (cue === undefined) {
    throw new Error('The row draws no cue word before its chevron.');
  }

  return cue;
};

// The innermost row that holds the label and the icon as its direct children.
export const rowWith = (element: DrawnElement, label: string, iconName: string): DrawnElement => {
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

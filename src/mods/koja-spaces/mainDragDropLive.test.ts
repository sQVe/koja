import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import { drawnTexts, elementsWithMouseHandlers } from '../../../tests/drawn.ts';
import type { DrawnElement } from '../../../tests/drawn.ts';
import {
  loadView,
  pressable,
  resetKojaSpaces,
  restoreKojaSpaces,
  selected,
  setupKojaSpaces,
  showFacts,
  space,
  state,
  storedFacts,
} from '../../../tests/kojaSpacesView.ts';
import type { Checkout, FakeView, MouseHandler } from '../../../tests/kojaSpacesView.ts';

await setupKojaSpaces();

beforeEach(() => {
  resetKojaSpaces();
});

afterAll(() => {
  restoreKojaSpaces();
});

const context = { notify: () => undefined, stop_propagation: () => undefined };

const handlersOf = (element: DrawnElement, name: string): MouseHandler[] =>
  element.mouseHandlers[name] ?? [];

const rowOf = (view: FakeView, id: string): DrawnElement => {
  const label = id.includes('-') ? `name-${id}` : id;

  const found = elementsWithMouseHandlers(view.render())
    .filter(pressable)
    .find((element) => drawnTexts(element).includes(label));

  if (found === undefined) {
    throw new Error(`No row for ${id}`);
  }

  return found;
};

const pressDown = (element: DrawnElement): void => {
  for (const handler of handlersOf(element, 'on_mouse_down:left')) {
    handler({}, context);
  }
};

const moveOver = (element: DrawnElement): void => {
  const handler = element.styles['on_mouse_move']?.[0] as MouseHandler | undefined;

  handler?.({}, context);
};

const release = (element: DrawnElement): void => {
  for (const handler of handlersOf(element, 'on_mouse_up:left')) {
    handler({}, context);
  }
};

const moves = (): unknown[] =>
  state.runCalls.filter((call) => call.command === 'space.move').map((call) => call.args);

// Applies the moves as Herdr does: each index is the one-based final place in the whole order.
const orderAfterMoves = (): string[] => {
  const order = state.spaceList.map((candidate) => candidate.id);

  for (const move of moves() as { id: string; index: number }[]) {
    const rest = order.filter((id) => id !== move.id);

    rest.splice(move.index - 1, 0, move.id);
    order.splice(0, order.length, ...rest);
  }

  return order;
};

const checkout = (folder: string, commonDirectory: string, linked: boolean): Checkout => ({
  folder,
  commonDirectory,
  linked,
});

const alphaCheckout = (folder: string, linked: boolean): Checkout =>
  checkout(folder, '/code/alpha/.git', linked);

const alphaSpaces = (ids: readonly string[]): void => {
  showFacts(storedFacts(ids.map((id) => alphaCheckout(`/code/${id}`, id !== 'alpha'))));

  state.spaceList = ids.map((id) => space(id, false, `/code/${id}`));
};

const twoProjects = (): void => {
  showFacts(
    storedFacts([
      alphaCheckout('/code/alpha', false),
      alphaCheckout('/code/alpha-1', true),
      alphaCheckout('/code/alpha-2', true),
      checkout('/code/beta', '/code/beta/.git', false),
      checkout('/code/beta-1', '/code/beta/.git', true),
    ]),
  );

  state.spaceList = [
    space('alpha', false, '/code/alpha'),
    space('alpha-1', false, '/code/alpha-1'),
    space('alpha-2', false, '/code/alpha-2'),
    space('beta', false, '/code/beta'),
    space('beta-1', false, '/code/beta-1'),
  ];
};

describe('koja-spaces drag and drop with a changing space list', () => {
  test('a space drop after a space arrived mid-drag moves by the live order', async () => {
    alphaSpaces(['alpha', 'alpha-1', 'alpha-2', 'alpha-3']);

    const view = await loadView();

    const source = rowOf(view, 'alpha-1');
    const target = rowOf(view, 'alpha-3');

    pressDown(source);

    showFacts(
      storedFacts([
        alphaCheckout('/code/alpha', false),
        alphaCheckout('/code/alpha-1', true),
        alphaCheckout('/code/alpha-2', true),
        alphaCheckout('/code/alpha-new', true),
        alphaCheckout('/code/alpha-3', true),
      ]),
    );

    state.spaceList.splice(3, 0, space('alpha-new', false, '/code/alpha-new'));

    moveOver(target);
    release(target);

    expect(orderAfterMoves()).toEqual(['alpha', 'alpha-2', 'alpha-new', 'alpha-3', 'alpha-1']);
  });

  test('a project drop after a space closed mid-drag plans from the live children', async () => {
    twoProjects();

    const view = await loadView();

    const source = rowOf(view, 'alpha');
    const target = rowOf(view, 'beta');

    pressDown(source);

    state.spaceList = state.spaceList.filter((row) => row.id !== 'alpha-2');

    moveOver(target);
    release(target);

    expect(orderAfterMoves()).toEqual(['beta', 'beta-1', 'alpha', 'alpha-1']);
  });

  test('a project drop selects the live main space of the project', async () => {
    showFacts(
      storedFacts([alphaCheckout('/code/alpha', false), alphaCheckout('/code/alpha-1', true)]),
    );

    state.spaceList = [
      space('alpha', false, '/code/alpha'),
      space('alpha-1', false, '/code/alpha-1'),
    ];

    const view = await loadView();

    const header = rowOf(view, 'alpha');

    pressDown(header);

    showFacts(
      storedFacts([alphaCheckout('/code/alpha-root', false), alphaCheckout('/code/alpha-1', true)]),
    );

    state.spaceList = [
      space('alpha-root', false, '/code/alpha-root'),
      space('alpha-1', false, '/code/alpha-1'),
    ];

    release(header);

    expect(selected()).toEqual(['alpha-root']);
  });
});

import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import { drawnTooltips } from '../../../tests/drawn.ts';
import {
  context,
  dragAndDrop,
  dragOver,
  handlersOf,
  moveOver,
  moves,
  orderAfterMoves,
  rowOf,
  showsDropLine,
} from '../../../tests/kojaSpacesDrag.ts';
import {
  loadView,
  resetKojaSpaces,
  restoreKojaSpaces,
  setupKojaSpaces,
  showFacts,
  space,
  state,
  storedFacts,
} from '../../../tests/kojaSpacesView.ts';
import type { Checkout } from '../../../tests/kojaSpacesView.ts';

await setupKojaSpaces();

beforeEach(() => {
  resetKojaSpaces();
});

afterAll(() => {
  restoreKojaSpaces();
});

const reading = 'Still reading Git facts. Drop again in a moment.';

// The facts hold only the spaces whose reads answered; a space named in `unread` is skipped.
const useSpaces = (
  ids: string[],
  unread: readonly string[] = [],
  remoteProjects: readonly string[] = [],
): void => {
  const checkouts: Checkout[] = [];

  for (const id of ids) {
    const [project = id] = id.split('-');
    const machine = remoteProjects.includes(project) ? 'remote' : null;

    if (unread.includes(id)) {
      continue;
    }

    checkouts.push({
      folder: `/code/${id}`,
      machine,
      commonDirectory: `/code/${project}/.git`,
      linked: id.includes('-'),
    });
  }

  showFacts(storedFacts(checkouts));

  state.spaceList = ids.map((id) => {
    const [project = id] = id.split('-');
    const machine = remoteProjects.includes(project) ? 'remote' : null;

    return space(id, false, `/code/${id}`, machine);
  });
};

describe('koja-spaces drag and drop while a project reads', () => {
  test('a drop on a project still reading its facts runs no move', async () => {
    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1'], ['beta', 'beta-1']);

    const view = await loadView();
    const before = orderAfterMoves();

    dragOver(view, 'alpha', 'beta');

    const target = rowOf(view, 'beta');

    expect(showsDropLine(target)).toBe(false);
    expect(target.styles['cursor_not_allowed']).toBeDefined();

    dragAndDrop(view, 'alpha', 'beta');

    expect(moves()).toEqual([]);
    expect(orderAfterMoves()).toEqual(before);
  });

  test('the same drop reorders once the facts arrive', async () => {
    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1'], ['beta', 'beta-1']);

    const view = await loadView();

    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1']);

    dragAndDrop(view, 'alpha', 'beta');

    expect(orderAfterMoves()).toEqual(['beta', 'beta-1', 'alpha', 'alpha-1']);
  });

  test('a drop whose source project is still reading runs no move', async () => {
    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1'], ['alpha', 'alpha-1']);

    const view = await loadView();
    const before = orderAfterMoves();

    dragOver(view, 'alpha', 'beta');

    const target = rowOf(view, 'beta');

    expect(showsDropLine(target)).toBe(false);
    expect(target.styles['cursor_not_allowed']).toBeDefined();
    expect(drawnTooltips(target)).toEqual([reading]);
    expect(drawnTooltips(rowOf(view, 'alpha'))).toEqual(['alpha']);

    dragAndDrop(view, 'alpha', 'beta');

    expect(moves()).toEqual([]);
    expect(orderAfterMoves()).toEqual(before);

    dragOver(view, 'alpha', 'beta');
    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1']);

    expect(drawnTooltips(rowOf(view, 'beta'))).toEqual(['beta']);
  });

  test('a home space can move onto a project that read its facts', async () => {
    useSpaces(['beta', 'beta-1']);

    state.spaceList.unshift(space('home-1', false, ''));

    const view = await loadView();

    dragAndDrop(view, 'home-1', 'beta');

    expect(orderAfterMoves()).toEqual(['beta', 'beta-1', 'home-1']);
  });

  test('a drop from a still-reading source is refused among three projects', async () => {
    useSpaces(['alpha', 'beta', 'gamma'], ['beta']);

    const view = await loadView();
    const before = orderAfterMoves();

    dragOver(view, 'beta', 'gamma');

    const target = rowOf(view, 'gamma');

    expect(showsDropLine(target)).toBe(false);
    expect(target.styles['cursor_not_allowed']).toBeDefined();

    dragAndDrop(view, 'beta', 'gamma');

    expect(moves()).toEqual([]);
    expect(orderAfterMoves()).toEqual(before);
  });

  test('a refused header accepts the drop once its facts arrive without a pointer move', async () => {
    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1'], ['beta', 'beta-1']);

    const view = await loadView();

    dragOver(view, 'alpha', 'beta');

    expect(rowOf(view, 'beta').styles['cursor_not_allowed']).toBeDefined();

    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1']);

    const target = rowOf(view, 'beta');

    expect(target.styles['cursor_not_allowed']).toBeUndefined();
    expect(showsDropLine(target)).toBe(true);

    for (const handler of handlersOf(target, 'on_mouse_up:left')) {
      handler({}, context);
    }

    expect(orderAfterMoves()).toEqual(['beta', 'beta-1', 'alpha', 'alpha-1']);
  });

  test('a drag whose source facts arrive before any hover still reorders', async () => {
    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1'], ['alpha', 'alpha-1']);

    const view = await loadView();

    for (const handler of handlersOf(rowOf(view, 'alpha'), 'on_mouse_down:left')) {
      handler({}, context);
    }

    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1']);

    moveOver(rowOf(view, 'beta'));

    const target = rowOf(view, 'beta');

    expect(target.styles['cursor_not_allowed']).toBeUndefined();
    expect(showsDropLine(target)).toBe(true);

    for (const handler of handlersOf(target, 'on_mouse_up:left')) {
      handler({}, context);
    }

    expect(orderAfterMoves()).toEqual(['beta', 'beta-1', 'alpha', 'alpha-1']);
  });

  test('a refused read header keeps the reason while its source still reads', async () => {
    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1'], ['alpha', 'alpha-1', 'beta', 'beta-1']);

    const view = await loadView();

    dragOver(view, 'alpha', 'beta');

    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1'], ['alpha', 'alpha-1']);

    const target = rowOf(view, 'beta');

    expect(target.styles['cursor_not_allowed']).toBeDefined();
    expect(showsDropLine(target)).toBe(false);
    expect(drawnTooltips(target)).toEqual([reading]);

    for (const handler of handlersOf(target, 'on_mouse_up:left')) {
      handler({}, context);
    }

    expect(moves()).toEqual([]);
  });

  test('a cross-machine refusal shows no reason while its target still reads', async () => {
    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1'], ['beta', 'beta-1'], ['beta']);

    const view = await loadView();

    dragOver(view, 'alpha', 'beta');

    const target = rowOf(view, 'beta');

    expect(target.styles['cursor_not_allowed']).toBeDefined();
    expect(showsDropLine(target)).toBe(false);
    expect(drawnTooltips(target)).toEqual(['beta']);
  });

  test('a refused fold header names the reason until its facts arrive', async () => {
    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1'], ['beta', 'beta-1']);

    const view = await loadView();

    dragOver(view, 'alpha', 'beta');

    expect(drawnTooltips(rowOf(view, 'beta'))).toEqual([reading]);

    useSpaces(['alpha', 'alpha-1', 'beta', 'beta-1']);

    expect(drawnTooltips(rowOf(view, 'beta'))).toEqual(['beta']);
  });
});

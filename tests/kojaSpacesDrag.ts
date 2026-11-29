import { drawnTexts, elementsWithMouseHandlers } from './drawn.ts';
import type { DrawnElement } from './drawn.ts';
import { pressable, state, themeColors } from './kojaSpacesView.ts';
import type { FakeView, MouseHandler } from './kojaSpacesView.ts';

interface SpaceMove extends Record<string, unknown> {
  id: string;
  index: number;
}

const doNothing = (): void => undefined;

export const context = { notify: doNothing, stop_propagation: doNothing };

export const handlersOf = (element: DrawnElement, name: string): MouseHandler[] =>
  element.mouseHandlers[name] ?? [];

export const rowOf = (view: FakeView, id: string): DrawnElement => {
  const label = id.includes('-') ? `name-${id}` : id;

  const found = elementsWithMouseHandlers(view.render())
    .filter(pressable)
    .find((element) => drawnTexts(element).includes(label));

  if (found === undefined) {
    throw new Error(`No row for ${id}`);
  }

  return found;
};

export const moveOver = (element: DrawnElement): void => {
  const handler = element.styles['on_mouse_move']?.[0] as MouseHandler | undefined;

  handler?.({}, context);
};

export const dragOver = (view: FakeView, source: string, target: string): void => {
  for (const handler of handlersOf(rowOf(view, source), 'on_mouse_down:left')) {
    handler({}, context);
  }

  moveOver(rowOf(view, target));
};

export const dragAndDrop = (view: FakeView, source: string, target: string): void => {
  dragOver(view, source, target);

  for (const handler of handlersOf(rowOf(view, target), 'on_mouse_up:left')) {
    handler({}, context);
  }
};

export const showsDropLine = (element: DrawnElement): boolean =>
  element.kids.some((kid) => kid.backgroundColors.includes(themeColors.accent));

export const moves = (): SpaceMove[] =>
  state.runCalls
    .filter((call) => call.command === 'space.move')
    .map((call) => {
      if (call.args === undefined) {
        throw new Error('space.move was called without args');
      }

      return call.args as SpaceMove;
    });

// Applies the moves as Herdr does: each index is the one-based final place in the whole order.
export const orderAfterMoves = (): string[] => {
  const order = state.spaceList.map((candidate) => candidate.id);

  for (const move of moves()) {
    const rest = order.filter((id) => id !== move.id);

    rest.splice(move.index - 1, 0, move.id);
    order.splice(0, order.length, ...rest);
  }

  return order;
};

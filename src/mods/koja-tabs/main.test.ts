import { afterAll, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { click, drawn, elementsWithId } from '../../../tests/drawn.ts';
import {
  context,
  resetKojaTabs,
  restoreKojaTabs,
  setupKojaTabs,
  state,
} from '../../../tests/kojaTabsView.ts';
import { newMenuOpenKey } from '../../kit/newMenu.ts';
import { overlaySize, spacing } from '../../kit/size.ts';

const tabsViewClass = await setupKojaTabs();

afterAll(() => {
  setSystemTime();
  restoreKojaTabs();
});

beforeEach(() => {
  resetKojaTabs();
});

const fireTabSizeChange = (index: number): void => {
  const element = state.tabElements[index];

  if (element === undefined) {
    throw new Error(`The tab at ${index} was never drawn.`);
  }

  if (element.sizeHandlers.length === 0) {
    throw new Error(`The tab at ${index} draws no size handler.`);
  }

  for (const handler of element.sizeHandlers) {
    handler({ width: 120, height: 28 }, context);
  }
};

describe('tabs layout reads', () => {
  test('parses the layout once for one render', () => {
    const view = new tabsViewClass();

    view.render();

    expect(state.layoutReads).toBe(1);
  });
});

describe('the active tab in view', () => {
  test('reveals the active tab when another one is selected', () => {
    state.tabList = [
      { id: 'tab-1', active: false },
      { id: 'tab-2', active: true },
    ];

    new tabsViewClass().render();

    expect(state.scrollCalls).toEqual([1]);
  });

  test('leaves the strip alone while the active tab stays put', () => {
    const view = new tabsViewClass();

    view.render();
    state.scrollCalls = [];
    view.render();

    expect(state.scrollCalls).toEqual([]);
  });

  test('reveals the active tab again when a tab before it changes size', () => {
    state.tabList = [
      { id: 'tab-1', active: false },
      { id: 'tab-2', active: true },
    ];

    new tabsViewClass().render();

    state.scrollCalls = [];

    fireTabSizeChange(0);

    expect(state.scrollCalls).toEqual([1]);
  });

  test('reveals the active tab again when the active tab itself changes size', () => {
    state.tabList = [
      { id: 'tab-1', active: false },
      { id: 'tab-2', active: true },
    ];

    new tabsViewClass().render();

    state.scrollCalls = [];

    fireTabSizeChange(1);

    expect(state.scrollCalls).toEqual([1]);
  });

  test('draws no size handler on a tab after the active one', () => {
    state.tabList = [
      { id: 'tab-1', active: true },
      { id: 'tab-2', active: false },
    ];

    new tabsViewClass().render();

    expect(state.tabElements[1]?.sizeHandlers).toEqual([]);
  });

  test('asks for a redraw when a tab changes size', () => {
    new tabsViewClass().render();

    fireTabSizeChange(0);

    expect(state.notifies).toBe(1);
  });

  test('leaves the strip alone when no tab is active', () => {
    state.tabList = [
      { id: 'tab-1', active: false },
      { id: 'tab-2', active: false },
    ];

    const view = new tabsViewClass();

    view.render();

    expect(state.scrollCalls).toEqual([]);

    state.tabList = [{ id: 'tab-1', active: true }];
    view.render();

    state.scrollCalls = [];

    state.tabList = [{ id: 'tab-1', active: false }];
    view.render();

    expect(state.scrollCalls).toEqual([]);
  });

  test('reveals the active tab again when a different tab takes its index', () => {
    const view = new tabsViewClass();

    view.render();
    state.scrollCalls = [];

    state.tabList = [{ id: 'tab-2', active: true }];
    view.render();

    expect(state.scrollCalls).toEqual([0]);
  });

  test('reveals the active tab again when the same tab moves to another index', () => {
    const view = new tabsViewClass();

    view.render();
    state.scrollCalls = [];

    state.tabList = [
      { id: 'tab-2', active: false },
      { id: 'tab-1', active: true },
    ];

    view.render();

    expect(state.scrollCalls).toEqual([1]);
  });

  test('reveals the active tab when the strip itself changes size', () => {
    const view = new tabsViewClass();
    const [scroller] = elementsWithId(view.render(), 'tab-scroll');

    state.scrollCalls = [];

    for (const handler of scroller?.sizeHandlers ?? []) {
      handler({ width: 80, height: 28 }, context);
    }

    expect(state.scrollCalls).toEqual([0]);
  });
});

describe('tabs saved panels', () => {
  test('recovers from invalid saved JSON and persists the current panel', () => {
    state.storage.set('panels', '{{{not json');

    const view = new tabsViewClass();

    view.render();

    expect(state.shownTabs).toEqual(['tab-1']);
    expect(state.actions).toEqual([]);
    expect(state.storage.get('panels')).toBe('{"space-1":"files"}');

    state.activePanel = 'changes';
    view.render();

    expect(state.storage.get('panels')).toBe('{"space-1":"changes"}');
  });

  test('restores a valid saved panel', () => {
    state.storage.set('panels', '{"space-1":"changes"}');

    const view = new tabsViewClass();

    view.render();

    expect(state.shownTabs).toEqual(['tab-1']);

    expect(state.actions).toEqual([
      { name: 'layout.select', args: { stack: 'panel-body', child: 'changes' } },
      { name: 'layout.show', args: { id: 'panel' } },
    ]);

    expect(state.storage.get('panels')).toBe('{"space-1":"changes"}');
  });
});

const pressedPlus = (): DrawnElement => {
  expect(state.plusButton).not.toBeNull();

  return state.plusButton ?? drawn();
};

// A press in the middle of a 22 px button whose right edge sits at x 212 and bottom at y 32.
const pressPlus = (event: Record<string, unknown> = {}): void => {
  const plus = pressedPlus();

  for (const handler of plus.mouseHandlers['on_mouse_down:left'] ?? []) {
    handler(
      {
        position: { x: 212 - 11, y: 32 - 11 },
        local_position: { x: 11, y: 11 },
        bounds: { width: 22, height: 22 },
        ...event,
      },
      context,
    );
  }
};

const clickPlus = (): void => {
  click(pressedPlus());
};

describe('the new menu button', () => {
  test('opens the menu under the plus at its own size', () => {
    const view = new tabsViewClass();

    view.render();
    pressPlus();
    clickPlus();

    expect(state.overlaySpecs).toEqual([
      {
        mod: 'koja-new-menu',
        kind: 'popup',
        frame: 'none',
        width: overlaySize.newMenuWidth,
        height: overlaySize.wideMenuHeight,
        at: { x: 212 - overlaySize.newMenuWidth, y: 32 + spacing.xsmall },
      },
    ]);
  });

  test('opens the menu under the plus at twice the zoom', () => {
    state.zoom = 2;

    const view = new tabsViewClass();

    view.render();
    pressPlus();
    clickPlus();

    const [opened] = state.overlaySpecs;

    expect(opened?.['at']).toEqual({
      x: 212 - 2 * overlaySize.newMenuWidth,
      y: 32 + 2 * spacing.xsmall,
    });
  });

  test('opens the menu at the pointer when the press carried no box', () => {
    const view = new tabsViewClass();

    view.render();
    pressPlus({ bounds: undefined, local_position: undefined });
    clickPlus();

    expect(state.overlaySpecs).toEqual([
      {
        mod: 'koja-new-menu',
        kind: 'popup',
        frame: 'none',
        width: overlaySize.newMenuWidth,
        height: overlaySize.wideMenuHeight,
      },
    ]);
  });

  test('draws the plus pressed while the menu is open', () => {
    state.sharedValues[newMenuOpenKey] = true;

    new tabsViewClass().render();

    expect(state.toggleStates).toEqual([true]);
  });

  test('clears a pressed plus left by a session that ended with the menu open', () => {
    state.sharedValues[newMenuOpenKey] = true;

    new tabsViewClass().init(null, context);

    expect(state.sharedWrites).toEqual([{ key: newMenuOpenKey, value: false }]);
  });

  test('draws the plus unpressed after init clears the menu flag', () => {
    state.sharedValues[newMenuOpenKey] = true;

    const view = new tabsViewClass();

    view.init(null, context);
    view.render();

    expect(state.toggleStates).toEqual([false]);
  });

  test('leaves the shared state alone when no menu was open at the last end', () => {
    new tabsViewClass().init(null, context);

    expect(state.sharedWrites).toEqual([]);
  });
});

const wheelHandlerOf = (view: { render: () => unknown }): ((event: unknown) => void) => {
  const root = view.render() as DrawnElement;
  const [handler] = (root.styles['on_scroll_wheel'] ?? []) as ((event: unknown) => void)[];

  if (handler === undefined) {
    throw new Error('The tab strip draws no wheel handler.');
  }

  return handler;
};

const wheelOver = (view: { render: () => unknown }, y: number): void => {
  wheelHandlerOf(view)({ delta: { y }, touch_phase: 'moved' });
};

describe('the wheel over the tab strip', () => {
  test('switches to the tab before on a downward wheel and to the tab after on an upward one', () => {
    wheelOver(new tabsViewClass(), 20);

    expect(state.actions).toEqual([{ name: 'tab.prev', args: undefined }]);

    state.actions = [];

    wheelOver(new tabsViewClass(), -20);

    expect(state.actions).toEqual([{ name: 'tab.next', args: undefined }]);
  });

  test('switches nothing on a second wheel event inside the step interval', () => {
    setSystemTime(new Date(1_000));

    const view = new tabsViewClass();

    wheelOver(view, 20);
    wheelOver(view, 60);

    expect(state.actions).toEqual([{ name: 'tab.prev', args: undefined }]);
  });
});

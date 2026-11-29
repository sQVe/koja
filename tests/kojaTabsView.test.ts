import { beforeEach, describe, expect, test } from 'bun:test';

import { resetKojaTabs, state, tabsHost } from './kojaTabsView.ts';

beforeEach(() => {
  resetKojaTabs();
});

describe('the tabs host fake', () => {
  test('a shared write is visible to its reader', () => {
    tabsHost.setShared('koja-modal', true);

    expect(tabsHost.shared('koja-modal')).toBe(true);
    expect(state.sharedWrites).toEqual([{ key: 'koja-modal', value: true }]);
  });
});

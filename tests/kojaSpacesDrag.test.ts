import { afterEach, expect, test } from 'bun:test';

import { moves } from './kojaSpacesDrag.ts';
import { state } from './kojaSpacesView.ts';

afterEach(() => {
  state.runCalls = [];
});

test('moves returns every space.move call', () => {
  state.runCalls.push(
    { command: 'space.move', args: { id: 'alpha', index: 1 } },
    { command: 'space.select', args: { id: 'beta' } },
    { command: 'space.move', args: { id: 'beta', index: 2 } },
  );

  expect(moves()).toEqual([
    { id: 'alpha', index: 1 },
    { id: 'beta', index: 2 },
  ]);
});

test('moves throws when a space.move call has no args', () => {
  state.runCalls.push({ command: 'space.move', args: undefined });

  expect(() => moves()).toThrow('space.move was called without args');
});

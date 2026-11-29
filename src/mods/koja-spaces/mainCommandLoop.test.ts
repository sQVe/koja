import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import {
  cursorNames,
  flush,
  loadView,
  rejectCommandWait,
  resetKojaSpaces,
  restoreKojaSpaces,
  send,
  setupKojaSpaces,
  state,
} from '../../../tests/kojaSpacesView.ts';

await setupKojaSpaces();

beforeEach(() => {
  resetKojaSpaces();
});

afterAll(() => {
  restoreKojaSpaces();
});

describe('koja-spaces command loop', () => {
  test('a rejected command wait does not end the command loop', async () => {
    const view = await loadView();

    rejectCommandWait();
    await flush();

    await send('list-down');

    expect(cursorNames(view)).toEqual(['name-c']);
  });

  test('a command whose run throws reaches the spawn and a later command still applies', async () => {
    const view = await loadView();
    const failure = new Error('run failed');

    state.runError = failure;
    await send('list-open');
    state.runError = null;

    await send('list-down');

    expect(state.spawnErrors).toContain(failure);
    expect(cursorNames(view)).toEqual(['name-c']);
  });
});

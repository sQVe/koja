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
});

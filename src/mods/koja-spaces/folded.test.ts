import { describe, expect, test } from 'bun:test';

import { keyValueStore } from '../../../tests/keyValueStore.ts';
import { foldedSet } from './folded.ts';

describe('foldedSet', () => {
  test('toggles an item on and off, persisting each time', () => {
    const { values, store: storage } = keyValueStore();
    const folded = foldedSet('machines.folded', storage);

    expect(folded.has('work')).toBe(false);

    folded.toggle('work');

    expect(folded.has('work')).toBe(true);
    expect(values['machines.folded']).toBe('["work"]');

    folded.toggle('work');

    expect(folded.has('work')).toBe(false);
    expect(values['machines.folded']).toBe('[]');
  });

  test('recovers from invalid saved JSON and persists a later toggle', () => {
    const { values, store: storage } = keyValueStore();

    storage.set('repos.folded', '{{{not json');

    const folded = foldedSet('repos.folded', storage);

    expect(folded.has('a')).toBe(false);

    folded.toggle('a');

    expect(folded.has('a')).toBe(true);
    expect(values['repos.folded']).toBe('["a"]');
  });

  test('reads an existing folded set', () => {
    const { store: storage } = keyValueStore();

    storage.set('repos.folded', '["a","b"]');

    const folded = foldedSet('repos.folded', storage);

    expect(folded.has('b')).toBe(true);
    expect(folded.has('c')).toBe(false);
  });

  test('keeps the folds of two sets built over one store', () => {
    const { values, store: storage } = keyValueStore();
    const first = foldedSet('repos.folded', storage);
    const second = foldedSet('repos.folded', storage);

    first.toggle('a');
    second.toggle('b');

    expect(values['repos.folded']).toBe('["a","b"]');
  });

  test('sees a fold another set wrote and keeps it on a later toggle', () => {
    const { values, store: storage } = keyValueStore();
    const first = foldedSet('repos.folded', storage);
    const second = foldedSet('repos.folded', storage);

    second.toggle('b');

    expect(first.has('b')).toBe(true);

    first.toggle('a');

    expect(values['repos.folded']).toBe('["b","a"]');
  });

  test('leaves an item unfolded when the store rejects the write', () => {
    const storage = {
      get: (): string | null => null,
      set: (): void => {
        throw new Error('rejected');
      },
    };

    const folded = foldedSet('repos.folded', storage);

    expect(() => {
      folded.toggle('a');
    }).toThrow('rejected');

    expect(folded.has('a')).toBe(false);
  });

  test('drops saved items that are not strings', () => {
    const { values, store: storage } = keyValueStore();

    storage.set('repos.folded', '["a",1,null,{"b":true},["c"],"d"]');

    const folded = foldedSet('repos.folded', storage);

    expect(folded.has('a')).toBe(true);
    expect(folded.has('d')).toBe(true);

    folded.toggle('e');

    expect(values['repos.folded']).toBe('["a","d","e"]');
  });
});

import { parsedJson } from '../../kit/parsedJson.ts';
import type { KeyValueStore } from './storage.ts';

export interface FoldedSet {
  has: (item: string) => boolean;
  toggle: (item: string) => void;
}

const readStrings = (value: string | null): Set<string> => {
  const stored: unknown = parsedJson(value);

  const strings = Array.isArray(stored)
    ? stored.filter((item): item is string => typeof item === 'string')
    : [];

  return new Set(strings);
};

const toggled = (set: Set<string>, item: string): void => {
  if (set.has(item)) {
    set.delete(item);
  } else {
    set.add(item);
  }
};

export const foldedSet = (key: string, store: KeyValueStore): FoldedSet => {
  let raw = store.get(key);

  let items = readStrings(raw);

  const read = (): Set<string> => {
    const stored = store.get(key);

    if (stored !== raw) {
      raw = stored;
      items = readStrings(stored);
    }

    return items;
  };

  return {
    has: (item) => read().has(item),
    toggle: (item) => {
      const stored = new Set(read());

      toggled(stored, item);

      const next = JSON.stringify([...stored]);

      store.set(key, next);

      raw = next;
      items = stored;
    },
  };
};

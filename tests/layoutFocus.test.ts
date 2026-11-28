import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';

import { recordOf, stringOf } from '../src/kit/fields.ts';
import { paletteFromTheme, readTheme } from './themeFixture.ts';

type ColorFields = Record<string, unknown>;

const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, 'utf8')) as unknown;

const colorOf = (value: unknown): string | null => stringOf(recordOf(value)['color']);

const isColor = (color: string | null): color is string => color !== null;

const colorsIn = (value: unknown, leaf: (fields: ColorFields) => string[]): string[] => {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => colorsIn(entry, leaf));
  }

  const fields = recordOf(value);

  return [...leaf(fields), ...Object.values(fields).flatMap((entry) => colorsIn(entry, leaf))];
};

const namedColors = (fields: ColorFields): string[] =>
  [stringOf(fields['background']), colorOf(fields['border']), colorOf(fields['focus'])].filter(
    isColor,
  );

const focusColors = (fields: ColorFields): string[] => [colorOf(fields['focus'])].filter(isColor);

const layoutColors = async (leaf: (fields: ColorFields) => string[]): Promise<string[]> =>
  colorsIn(await readJson('config/layouts/koja.json'), leaf);

test('the layout names only colors its theme defines', async () => {
  const tokens = new Set(Object.keys(paletteFromTheme(await readTheme())));
  const missing = (await layoutColors(namedColors)).filter((color) => !tokens.has(color));

  expect(missing).toEqual([]);
});

test('the pane focus outline draws in the accent', async () => {
  const focus = await layoutColors(focusColors);

  expect(new Set(focus)).toEqual(new Set(['accent']));
});

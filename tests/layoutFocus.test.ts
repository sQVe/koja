import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';

import { listOf, recordOf, stringOf } from '../src/kit/fields.ts';
import { paletteFromTheme, readTheme } from './themeFixture.ts';

const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, 'utf8')) as unknown;

const colorOf = (value: unknown): string | null => stringOf(recordOf(value)['color']);

const namedColors = (value: unknown): string[] => {
  const fields = recordOf(value);
  const background = stringOf(fields['background']);
  const borders = ['border', 'focus'].flatMap((key) => colorOf(fields[key]) ?? []);

  const own = background === null ? borders : [background, ...borders];

  return [
    ...own,
    ...listOf(value).flatMap(namedColors),
    ...Object.values(fields).flatMap(namedColors),
  ];
};

const focusColors = (value: unknown): string[] => {
  const fields = recordOf(value);
  const focus = colorOf(fields['focus']);

  const own = focus === null ? [] : [focus];

  return [
    ...own,
    ...listOf(value).flatMap(focusColors),
    ...Object.values(fields).flatMap(focusColors),
  ];
};

const layoutColors = async (): Promise<string[]> =>
  namedColors(await readJson('config/layouts/koja.json'));

test('the layout names only colors its theme defines', async () => {
  const tokens = new Set(Object.keys(paletteFromTheme(await readTheme())));
  const missing = (await layoutColors()).filter((color) => !tokens.has(color));

  expect(missing).toEqual([]);
});

test('the pane focus outline draws in the accent', async () => {
  const focus = focusColors(await readJson('config/layouts/koja.json'));

  expect(new Set(focus)).toEqual(new Set(['accent']));
});

import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';

import { listOf, recordOf, stringOf } from '../src/kit/fields.ts';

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

const themeColorTokens = async (): Promise<Set<string>> => {
  const settings = recordOf(await readJson('config/settings.json'));
  const theme = stringOf(settings['theme']);

  if (theme === null) {
    throw new TypeError('config/settings.json names no theme');
  }

  const fields = recordOf(await readJson(`config/themes/${theme}.json`));
  const topLevel = Object.entries(fields).filter(([, value]) => stringOf(value) !== null);

  return new Set([...Object.keys(recordOf(fields['colors'])), ...topLevel.map(([key]) => key)]);
};

test('the layout names only colors its theme defines', async () => {
  const tokens = await themeColorTokens();
  const layout = await readJson('config/layouts/koja.json');
  const missing = namedColors(layout).filter((color) => !tokens.has(color));

  expect(missing).toEqual([]);
});

test('the pane focus outline draws in the accent', async () => {
  const layout = await readJson('config/layouts/koja.json');

  expect(new Set(focusColors(layout))).toEqual(new Set(['accent']));
});

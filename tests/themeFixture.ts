import { readFile } from 'node:fs/promises';

import { isRecord, recordOf, stringOf } from '../src/kit/fields.ts';

export interface ThemeFile {
  ansi: string[];
  background?: string;
  colors: Record<string, string>;
  selection?: string;
}

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string');

const isStringRecord = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string');

export const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, 'utf8')) as unknown;

const themePath = async (): Promise<string> => {
  const settings = recordOf(await readJson('config/settings.json'));
  const name = stringOf(settings['theme']);

  if (name === null) {
    throw new TypeError('config/settings.json names no theme');
  }

  return `config/themes/${name}.json`;
};

export const readTheme = async (): Promise<ThemeFile> => {
  const path = await themePath();
  const theme = await readJson(path);

  if (!isRecord(theme) || !isStringList(theme['ansi']) || !isStringRecord(theme['colors'])) {
    throw new TypeError(`${path} has no ansi list or colors record`);
  }

  const background = stringOf(theme['background']);
  const selection = stringOf(theme['selection']);

  return {
    ansi: theme['ansi'],
    colors: theme['colors'],
    ...(background === null ? {} : { background }),
    ...(selection === null ? {} : { selection }),
  };
};

export const paletteFromTheme = (theme: ThemeFile): Record<string, string> => {
  const palette: Record<string, string> = { ...theme.colors };

  if (theme.background !== undefined) {
    palette['background'] = theme.background;
  }

  if (theme.selection !== undefined) {
    palette['selection'] = theme.selection;
  }

  theme.ansi.forEach((color, index) => {
    palette[`ansi${index}`] = color;
  });

  return palette;
};

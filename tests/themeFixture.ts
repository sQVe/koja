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

const stringField = (fields: Record<string, unknown>, key: string, path: string): string | null => {
  const value = fields[key];

  if (value === undefined) {
    return null;
  }

  const text = stringOf(value);

  if (text === null) {
    throw new TypeError(`${path} has a non-string ${key}`);
  }

  return text;
};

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

  if (!isRecord(theme)) {
    throw new TypeError(`${path} is not a JSON object`);
  }

  const ansi = theme['ansi'];

  if (!Array.isArray(ansi)) {
    throw new TypeError(`${path} has no ansi list`);
  }

  if (!isStringList(ansi)) {
    throw new TypeError(`${path} has a non-string ansi entry`);
  }

  const colors = theme['colors'];

  if (!isRecord(colors)) {
    throw new TypeError(`${path} has no colors record`);
  }

  if (!isStringRecord(colors)) {
    throw new TypeError(`${path} has a non-string colors value`);
  }

  const background = stringField(theme, 'background', path);
  const selection = stringField(theme, 'selection', path);

  return {
    ansi,
    colors,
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

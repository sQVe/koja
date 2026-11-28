import { readFile } from 'node:fs/promises';

import { recordOf, stringOf } from '../src/kit/fields.ts';

export interface ThemeFile {
  ansi: string[];
  background?: string;
  colors: Record<string, string>;
}

const readJson = async (path: string): Promise<unknown> =>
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
  const theme = await readJson(await themePath());

  // SAFETY: the theme file is config data whose shape paletteFromTheme reads.
  return theme as ThemeFile;
};

export const paletteFromTheme = (theme: ThemeFile): Record<string, string> => {
  const palette: Record<string, string> = { ...theme.colors };

  if (theme.background !== undefined) {
    palette['background'] = theme.background;
  }

  theme.ansi.forEach((color, index) => {
    palette[`ansi${index}`] = color;
  });

  return palette;
};

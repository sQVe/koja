import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { DrawnElement } from '../../tests/drawn.ts';
import { drawn, drawnTexts, elementWithText } from '../../tests/drawn.ts';
import { gpuiBaseFake, gpuiKitFake, herdrFake } from '../../tests/moduleFakes.ts';

interface SpaceFooterOptions {
  title: string;
  progress?: { merged: number; total: number };
  pull?: { link: DrawnElement; status: string; muted?: boolean };
  stack?: { work: 'conflict' | 'failing' | 'review' | 'restack' | 'merge'; pull: number | null };
  links: DrawnElement[];
}

const palette = { border: '#1a1a1a', dim: '#2b2b3b', foreground: '#3c3c4c' } as const;

Object.assign(globalThis, { kojaModName: 'koja' });

await mock.module('gpui-base', () =>
  gpuiBaseFake({ h_flex: () => drawn(), v_flex: () => drawn() }),
);

await mock.module('gpui-kit', () => gpuiKitFake({ div: () => drawn() }));

await mock.module('herdr', () => herdrFake({ theme: () => palette }));

const modulePath = './spaceFooter.ts';

const { spaceFooter } = (await import(modulePath)) as {
  spaceFooter: (options: SpaceFooterOptions) => DrawnElement;
};

afterAll(() => {
  mock.restore();
});

const textElement = (text: string): DrawnElement => {
  const element = drawn();

  element.texts.push(text);

  return element;
};

const footerOf = (progress?: SpaceFooterOptions['progress']): DrawnElement =>
  spaceFooter({
    title: 'Tau workflow sidebar',
    ...(progress === undefined ? {} : { progress }),
    links: [textElement('ME-1175'), textElement('#504')],
  });

const needFooterOf = (pull: number | null): DrawnElement =>
  spaceFooter({
    title: 'Tau workflow sidebar',
    stack: { work: 'failing', pull },
    links: [textElement('ME-1175'), textElement('#504')],
  });

const ownFooterOf = (): DrawnElement =>
  spaceFooter({
    title: 'Fixture PR 505',
    pull: { link: textElement('#505'), status: 'Checks passing' },
    stack: { work: 'failing', pull: 503 },
    links: [textElement('qa-stack-top')],
  });

describe('spaceFooter', () => {
  test('a space with a stack draws its title, merged progress, links, and end link', () => {
    const footer = footerOf({ merged: 3, total: 8 });

    expect(drawnTexts(footer)).toEqual([
      'Tau workflow sidebar',
      '3/8 merged',
      'ME-1175',
      '·',
      '#504',
    ]);
  });

  test('the title carries its full text as a tooltip', () => {
    const title = elementWithText(footerOf(), 'Tau workflow sidebar');

    expect(title?.tooltipText).toBe('Tau workflow sidebar');
  });

  test('a space with no stack draws no progress', () => {
    expect(drawnTexts(footerOf())).toEqual(['Tau workflow sidebar', 'ME-1175', '·', '#504']);
  });

  test('a footer with no links draws only the title line', () => {
    const footer = spaceFooter({ title: 'Notes', links: [] });

    expect(drawnTexts(footer)).toEqual(['Notes']);
    expect(footer.kids).toHaveLength(2);
  });

  test('a footer need names the PR that raises it under the title', () => {
    const footer = needFooterOf(503);

    expect(drawnTexts(footer)).toEqual([
      'Tau workflow sidebar',
      'Stack: #503 · CI failing',
      'ME-1175',
      '·',
      '#504',
    ]);
  });

  test('a footer need with no known PR names the need alone', () => {
    expect(drawnTexts(needFooterOf(null))).toContain('CI failing');
  });

  test('a footer draws the own PR above the stack line and the links', () => {
    expect(drawnTexts(ownFooterOf())).toEqual([
      'Fixture PR 505',
      '#505',
      '· Checks passing',
      'Stack: #503 · CI failing',
      'qa-stack-top',
    ]);
  });
});

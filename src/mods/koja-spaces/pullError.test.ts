import { afterAll, describe, expect, mock, test } from 'bun:test';

import type { DrawnElement } from '../../../tests/drawn.ts';
import { clickablesWithText, drawn, textColorOf } from '../../../tests/drawn.ts';
import {
  gpuiBaseFake,
  gpuiKitFake,
  herdrFake,
  realKitIndexFake,
} from '../../../tests/moduleFakes.ts';

const themeColors = {
  blocked: '#444444',
  border: '#888888',
  dim: '#666666',
  foreground: '#111111',
  hover: '#999999',
  muted: '#222222',
  selected: '#777777',
};

Object.assign(globalThis, { kojaModName: 'koja' });

await mock.module('gpui-base', () =>
  gpuiBaseFake({ h_flex: () => drawn(), v_flex: () => drawn() }),
);

await mock.module('gpui-kit', () =>
  gpuiKitFake({ div: () => drawn(), svg: (path: string) => drawn(path) }),
);

await mock.module('herdr', () => herdrFake({ theme: () => themeColors }));

const kitParts = ['button', 'icon', 'size', 'stateLine', 'text', 'textRole', 'theme'];

await mock.module('../../kit/index.ts', () => realKitIndexFake(kitParts));

const loaded = (await import('./pullError.ts')) as unknown as {
  pullErrorRow: (
    start: 'project' | 'group',
    onRetry: () => void,
    projects?: string[],
  ) => DrawnElement;
};

afterAll(() => {
  mock.restore();
});

describe('pullErrorRow', () => {
  test('draws Retry as an outline dialog button', () => {
    const row = loaded.pullErrorRow('project', () => undefined);
    const retry = clickablesWithText(row, 'Retry')[0];

    if (retry === undefined) {
      throw new Error('The failed read line draws no Retry control.');
    }

    expect(retry.borderColors.at(-1)).toBe(themeColors.border);
    expect(textColorOf(retry, 'Retry')).toBe(themeColors.muted);
  });
});

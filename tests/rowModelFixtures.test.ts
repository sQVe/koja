import { expect, test } from 'bun:test';

import { checkedOutStack, rowModelOf } from './rowModelFixtures.ts';

test('a checked-out pull with no URL keeps its recorded number', () => {
  const row = rowModelOf({
    id: 'w',
    branch: 'me-11-eleven',
    stack: checkedOutStack({ branch: 'me-11-eleven', number: 11, url: null }),
  });

  expect(row.ownPull).toEqual({ number: 11, url: null, pull: null });
  expect(row.ownStatus).toBe('Checks unknown');
});

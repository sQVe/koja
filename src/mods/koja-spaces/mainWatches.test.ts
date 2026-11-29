import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import type { Checkout, FakeView } from '../../../tests/kojaSpacesView.ts';
import {
  anotherOwner,
  flush,
  loadView,
  resetKojaSpaces,
  restoreKojaSpaces,
  runTimers,
  setupKojaSpaces,
  showFacts,
  space,
  state,
  storedFacts,
} from '../../../tests/kojaSpacesView.ts';
import { readyPull } from '../../../tests/pullFacts.ts';
import { repositoryOf } from '../../data/gitIdentity.ts';
import type { WatchAction } from '../../kit/space/watches.ts';
import { spaceWatchesKey } from '../../kit/space/watches.ts';

await setupKojaSpaces();

beforeEach(() => {
  resetKojaSpaces();
});

afterAll(() => {
  restoreKojaSpaces();
});

const repository = repositoryOf(null, '/code/koja/.git');

const checkout: Checkout = {
  folder: '/code/koja',
  commonDirectory: '/code/koja/.git',
  linked: false,
  branch: 'me-1185-watch',
};

const ready = (overrides: Parameters<typeof readyPull>[0] = {}): ReturnType<typeof readyPull> =>
  readyPull({ number: 505, headRefName: 'me-1185-watch', ...overrides });

const showReady = (pull = ready(), failed = false): void => {
  showFacts(storedFacts([checkout], { [repository.key]: { pulls: [pull], failed } }));

  state.spaceList = [space('a', true, '/code/koja')];
};

const watch = (action: WatchAction, spaceId = 'a', pull = 505): void => {
  state.sharedValues[spaceWatchesKey] = {
    version: 1,
    watches: { [spaceId]: { pull, action } },
  };
};

const watched = (): unknown => {
  const stored = state.sharedValues[spaceWatchesKey] as
    | { watches?: Record<string, unknown> }
    | undefined;

  return stored?.watches ?? null;
};

const openView = async (): Promise<FakeView> => {
  const view = await loadView();

  return view;
};

describe('space watches fire once', () => {
  test('a ready pull runs the notify watch once and clears it', async () => {
    showReady();
    watch('notify');

    await openView();
    runTimers(250);

    expect(state.notifyPosts).toEqual([
      {
        title: 'PR #505 is ready to merge',
        action: { name: 'space.select', args: { id: 'a' } },
      },
    ]);

    expect(watched()).toEqual({});

    runTimers(250);

    expect(state.notifyPosts).toHaveLength(1);
    expect(state.spawnErrors).toEqual([]);
  });

  test('only the copy that holds the data lease fires', async () => {
    showReady();
    anotherOwner();
    watch('notify');

    await openView();
    runTimers(250);

    expect(state.notifyPosts).toEqual([]);
    expect(watched()).toEqual({ a: { pull: 505, action: 'notify' } });
  });

  test('two shown copies fire one watch once', async () => {
    showReady();
    watch('notify');

    await openView();
    await openView();
    runTimers(250);

    expect(state.notifyPosts).toHaveLength(1);
    expect(watched()).toEqual({});
  });

  test('a failed PR read never fires and keeps the watch', async () => {
    showReady(ready(), true);
    watch('notify');

    await openView();
    runTimers(250);

    expect(state.notifyPosts).toEqual([]);
    expect(watched()).toEqual({ a: { pull: 505, action: 'notify' } });
  });

  test('a pull merged by other means clears the watch without firing', async () => {
    showReady(ready({ state: 'MERGED' }));
    watch('notify');

    await openView();
    runTimers(250);

    expect(state.notifyPosts).toEqual([]);
    expect(watched()).toEqual({});
  });

  test('a pull that is not ready keeps the watch', async () => {
    showReady(ready({ review: 'reviewRequired' }));
    watch('notify');

    await openView();
    runTimers(250);

    expect(state.notifyPosts).toEqual([]);
    expect(watched()).toEqual({ a: { pull: 505, action: 'notify' } });
  });

  test('a closed space clears its watch', async () => {
    showReady();
    watch('notify', 'gone');

    await openView();
    runTimers(250);

    expect(state.notifyPosts).toEqual([]);
    expect(watched()).toEqual({});
  });

  test('a merge watch merges the pull in the space folder', async () => {
    showReady();
    watch('merge');

    state.execAnswers = [
      {
        command: 'gh',
        args: [
          'repo',
          'view',
          '--json',
          'squashMergeAllowed,rebaseMergeAllowed,mergeCommitAllowed',
        ],
        result: { code: 0, stdout: JSON.stringify({ squashMergeAllowed: true }), stderr: '' },
      },
      {
        command: 'gh',
        args: ['pr', 'merge', '505', '--squash'],
        result: { code: 0, stdout: '', stderr: '' },
      },
    ];

    await openView();
    runTimers(250);
    await flush();

    const merges = state.execCalls.filter((call) => call.command === 'gh');
    const mergeArgs = merges.map((call) => call.args);

    expect(mergeArgs).toEqual([
      ['repo', 'view', '--json', 'squashMergeAllowed,rebaseMergeAllowed,mergeCommitAllowed'],
      ['pr', 'merge', '505', '--squash'],
    ]);

    expect(merges.map((call) => call.cwd)).toEqual(['/code/koja', '/code/koja']);
    expect(state.notifyPosts).toEqual([]);
    expect(state.spawnErrors).toEqual([]);
  });

  test('a tell watch sends the pull to the space agent', async () => {
    showReady();
    watch('tell');

    state.agentList = [{ address: 'tty-1', space: 'a' }];

    state.execAnswers = [
      {
        command: 'hc',
        args: [
          'send',
          'tty-1',
          'PR #505 is ready to merge: https://github.com/example/example/pull/505',
        ],
        result: { code: 0, stdout: '', stderr: '' },
      },
    ];

    await openView();
    runTimers(250);
    await flush();

    const sends = state.execCalls.filter((call) => call.command === 'hc');

    expect(sends.map((call) => call.args)).toEqual([
      ['send', 'tty-1', 'PR #505 is ready to merge: https://github.com/example/example/pull/505'],
    ]);

    expect(sends[0]?.on).toBeNull();
    expect(state.notifyPosts).toEqual([]);
    expect(state.spawnErrors).toEqual([]);
  });

  test('a rejected action reports it once and clears the watch', async () => {
    showReady();
    watch('merge');

    state.execThrow = new Error('could not start gh');

    await openView();
    runTimers(250);
    await flush();

    expect(state.notifyPosts).toEqual([
      {
        title: 'Watch on PR #505 failed',
        body: 'could not start gh',
        level: 'error',
      },
    ]);

    expect(watched()).toEqual({});
    expect(state.spawnErrors).toEqual([]);
  });

  test('a herdr-app check never fires the watch', async () => {
    showReady();
    watch('notify');

    await openView();

    state.checkingNow = true;
    runTimers(250);

    expect(state.notifyPosts).toEqual([]);
    expect(watched()).toEqual({ a: { pull: 505, action: 'notify' } });
  });
});

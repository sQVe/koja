import { describe, expect, test } from 'bun:test';

import type { AgentInfo, ExecResult } from 'herdr';

import type { WatchTarget } from './spaceWatches.ts';
import type { WatchActionHost } from './watchActions.ts';
import { mergeFlagOf, runWatch } from './watchActions.ts';

interface ExecCall {
  command: string;
  args: string[];
  options?: { cwd?: string; on?: string | null };
}

interface Notification {
  title: string;
  body?: string;
  level?: string;
  action?: { name: string; args?: Record<string, unknown> };
}

interface Recorder {
  host: WatchActionHost;
  calls: ExecCall[];
  notifications: Notification[];
}

const answered = (answers: ExecResult[], agentList: AgentInfo[] = []): Recorder => {
  const calls: ExecCall[] = [];
  const notifications: Notification[] = [];

  const host: WatchActionHost = {
    exec: async (command, args, options) => {
      calls.push({ command, args, ...(options === undefined ? {} : { options }) });

      return answers.shift() ?? { code: 0, stdout: '', stderr: '' };
    },
    notify: (notification) => {
      notifications.push(notification);
    },
    agents: () => agentList,
  };

  return { host, calls, notifications };
};

const target: WatchTarget = {
  spaceId: 'space-1',
  pull: 505,
  url: 'https://example.invalid/koja/pull/505',
  title: 'The watched pull',
  folder: '/code/koja',
  machine: null,
};

const repositoryView = (allowed: Record<string, boolean>): ExecResult => ({
  code: 0,
  stdout: JSON.stringify(allowed),
  stderr: '',
});

const agent = (space: string, address: string): AgentInfo => ({ address, space }) as AgentInfo;

describe('ready to merge notifications', () => {
  test('the notify action posts the pull with an action that shows its space', async () => {
    const { host, notifications, calls } = answered([]);

    await runWatch(host, target, 'notify');

    expect(calls).toEqual([]);

    expect(notifications).toEqual([
      {
        title: 'PR #505 is ready to merge',
        body: 'The watched pull',
        action: { name: 'space.select', args: { id: 'space-1' } },
      },
    ]);
  });
});

describe('merge watches', () => {
  test('the merge reads the allowed methods and merges with the first one', async () => {
    const { host, calls, notifications } = answered([
      repositoryView({
        squashMergeAllowed: true,
        rebaseMergeAllowed: true,
        mergeCommitAllowed: true,
      }),
      { code: 0, stdout: '', stderr: '' },
    ]);

    await runWatch(host, target, 'merge');

    expect(calls).toEqual([
      {
        command: 'gh',
        args: [
          'repo',
          'view',
          '--json',
          'squashMergeAllowed,rebaseMergeAllowed,mergeCommitAllowed',
        ],
        options: { cwd: '/code/koja', on: null },
      },
      {
        command: 'gh',
        args: ['pr', 'merge', '505', '--squash'],
        options: { cwd: '/code/koja', on: null },
      },
    ]);

    expect(notifications).toEqual([]);
  });

  test('a repository without squash merges with rebase', async () => {
    const { host, calls } = answered([
      repositoryView({ squashMergeAllowed: false, rebaseMergeAllowed: true }),
    ]);

    await runWatch(host, target, 'merge');

    expect(calls[1]?.args).toEqual(['pr', 'merge', '505', '--rebase']);
  });

  test('a repository that only allows merge commits merges with a merge commit', async () => {
    const { host, calls } = answered([
      repositoryView({
        squashMergeAllowed: false,
        rebaseMergeAllowed: false,
        mergeCommitAllowed: true,
      }),
    ]);

    await runWatch(host, target, 'merge');

    expect(calls[1]?.args).toEqual(['pr', 'merge', '505', '--merge']);
  });

  test('a repository that allows no method reports it and merges nothing', async () => {
    const { host, calls, notifications } = answered([repositoryView({})]);

    await runWatch(host, target, 'merge');

    expect(calls.map((call) => call.args)).toEqual([
      ['repo', 'view', '--json', 'squashMergeAllowed,rebaseMergeAllowed,mergeCommitAllowed'],
    ]);

    expect(notifications).toEqual([
      {
        title: 'Could not merge PR #505',
        body: 'The repository allows no merge method.',
        level: 'error',
      },
    ]);
  });

  test('a failed method read reports the error gh printed', async () => {
    const { host, calls, notifications } = answered([
      { code: 1, stdout: '', stderr: 'gh: not logged in\n' },
    ]);

    await runWatch(host, target, 'merge');

    expect(calls).toHaveLength(1);

    expect(notifications).toEqual([
      { title: 'Could not merge PR #505', body: 'gh: not logged in', level: 'error' },
    ]);
  });

  test('a failed merge reports the error gh printed', async () => {
    const { host, notifications } = answered([
      repositoryView({ squashMergeAllowed: true }),
      { code: 1, stdout: '', stderr: 'GraphQL: merge conflict' },
    ]);

    await runWatch(host, target, 'merge');

    expect(notifications).toEqual([
      { title: 'Could not merge PR #505', body: 'GraphQL: merge conflict', level: 'error' },
    ]);
  });

  test.each([
    [{ squashMergeAllowed: true }, '--squash'],
    [{ rebaseMergeAllowed: true }, '--rebase'],
    [{ mergeCommitAllowed: true }, '--merge'],
    [{}, null],
    [{ squashMergeAllowed: 'true' }, null],
  ])('the merge flag of %o is %s', (fields, flag) => {
    expect(mergeFlagOf(fields)).toBe(flag);
  });
});

describe('tell the agent watches', () => {
  test("the tell action sends the pull to the space's agent on this computer", async () => {
    const { host, calls, notifications } = answered(
      [{ code: 0, stdout: '', stderr: '' }],
      [agent('space-2', 'tty-other'), agent('space-1', 'tty-mine')],
    );

    await runWatch(host, target, 'tell');

    expect(calls).toEqual([
      {
        command: 'hc',
        args: [
          'send',
          'tty-mine',
          'PR #505 is ready to merge: https://example.invalid/koja/pull/505',
        ],
      },
    ]);

    expect(notifications).toEqual([]);
  });

  test('a space without an agent is notified instead', async () => {
    const { host, calls, notifications } = answered([], [agent('space-2', 'tty-other')]);

    await runWatch(host, target, 'tell');

    expect(calls).toEqual([]);

    expect(notifications).toEqual([
      {
        title: 'PR #505 is ready to merge',
        body: 'The watched pull',
        action: { name: 'space.select', args: { id: 'space-1' } },
      },
    ]);
  });

  test('a pull without a URL sends the number alone', async () => {
    const { host, calls } = answered([], [agent('space-1', 'tty-mine')]);

    await runWatch(host, { ...target, url: null }, 'tell');

    expect(calls[0]?.args).toEqual(['send', 'tty-mine', 'PR #505 is ready to merge']);
  });

  test('a failed send reports the error hc printed', async () => {
    const { host, notifications } = answered(
      [{ code: 1, stdout: '', stderr: 'no such terminal' }],
      [agent('space-1', 'tty-mine')],
    );

    await runWatch(host, target, 'tell');

    expect(notifications).toEqual([
      {
        title: 'Could not tell the agent about PR #505',
        body: 'no such terminal',
        level: 'error',
      },
    ]);
  });
});

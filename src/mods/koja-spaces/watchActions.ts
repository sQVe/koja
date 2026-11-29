import type { AgentInfo, ExecResult } from 'herdr';

import { recordOf } from '../../kit/fields.ts';
import type { WatchAction } from '../../kit/space/watches.ts';
import type { WatchTarget } from './spaceWatches.ts';

interface WatchNotification {
  title: string;
  body?: string;
  level?: 'info' | 'success' | 'warning' | 'error';
  action?: { name: string; args?: Record<string, unknown> };
}

export interface WatchActionHost {
  exec: (
    command: string,
    args: string[],
    options?: { cwd?: string; on?: string | null },
  ) => Promise<ExecResult>;
  notify: (notification: WatchNotification) => unknown;
  agents: () => AgentInfo[];
}

// The order GitHub's own settings answer in, so a repository that allows several merges the way
// Koja's pull requests merge.
const mergeFlags: readonly (readonly [string, string])[] = [
  ['squashMergeAllowed', '--squash'],
  ['rebaseMergeAllowed', '--rebase'],
  ['mergeCommitAllowed', '--merge'],
];

const mergeFields = mergeFlags.map(([field]) => field).join(',');

const optionsOf = (target: WatchTarget): { cwd: string; on: string | null } => ({
  cwd: target.folder,
  on: target.machine,
});

const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const errorTextOf = (result: ExecResult): string | null => {
  const text = result.stderr.trim() || result.stdout.trim();

  return text === '' ? null : text;
};

export const mergeFlagOf = (value: unknown): string | null => {
  const fields = recordOf(value);

  for (const [field, flag] of mergeFlags) {
    if (fields[field] === true) {
      return flag;
    }
  }

  return null;
};

const readyNotification = (target: WatchTarget): WatchNotification => ({
  title: `PR #${target.pull} is ready to merge`,
  ...(target.title === '' ? {} : { body: target.title }),
  action: { name: 'space.select', args: { id: target.spaceId } },
});

const failureNotification = (
  title: string,
  error: string | null,
  fallback: string,
): WatchNotification => ({
  title,
  body: error ?? fallback,
  level: 'error',
});

const mergePull = async (host: WatchActionHost, target: WatchTarget): Promise<void> => {
  const view = await host.exec('gh', ['repo', 'view', '--json', mergeFields], optionsOf(target));

  if (view.code !== 0) {
    host.notify(
      failureNotification(
        `Could not merge PR #${target.pull}`,
        errorTextOf(view),
        'gh repo view failed.',
      ),
    );

    return;
  }

  const flag = mergeFlagOf(jsonOf(view.stdout));

  if (flag === null) {
    host.notify(
      failureNotification(
        `Could not merge PR #${target.pull}`,
        null,
        'The repository allows no merge method.',
      ),
    );

    return;
  }

  const merged = await host.exec(
    'gh',
    ['pr', 'merge', String(target.pull), flag],
    optionsOf(target),
  );

  if (merged.code !== 0) {
    host.notify(
      failureNotification(
        `Could not merge PR #${target.pull}`,
        errorTextOf(merged),
        'gh pr merge failed.',
      ),
    );
  }
};

const agentTextOf = (target: WatchTarget): string => {
  const text = `PR #${target.pull} is ready to merge`;

  return target.url === null ? text : `${text}: ${target.url}`;
};

const tellAgent = async (host: WatchActionHost, target: WatchTarget): Promise<void> => {
  const agent = host.agents().find((candidate) => candidate.space === target.spaceId);

  if (agent === undefined) {
    host.notify(readyNotification(target));

    return;
  }

  const sent = await host.exec('hc', ['send', agent.address, agentTextOf(target)]);

  if (sent.code !== 0) {
    host.notify(
      failureNotification(
        `Could not tell the agent about PR #${target.pull}`,
        errorTextOf(sent),
        'hc send failed.',
      ),
    );
  }
};

export const runWatch = async (
  host: WatchActionHost,
  target: WatchTarget,
  action: WatchAction,
): Promise<void> => {
  switch (action) {
    case 'notify': {
      host.notify(readyNotification(target));

      return;
    }

    case 'tell': {
      await tellAgent(host, target);

      return;
    }

    case 'merge': {
      await mergePull(host, target);

      return;
    }

    default: {
      const unhandled: never = action;

      throw new Error(`Unhandled watch action: ${String(unhandled)}`);
    }
  }
};

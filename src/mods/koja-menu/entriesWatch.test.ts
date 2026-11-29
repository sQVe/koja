import { describe, expect, test } from 'bun:test';

import type { SpaceWatch, WatchAction } from '../../kit/space/watches.ts';
import type { MenuAction, MenuHost, MenuProps } from './entries.ts';
import { isAction, menuEntries, readMenuProps } from './entries.ts';

interface Recorder {
  host: MenuHost;
  writes: { spaceId: string; watch: SpaceWatch | null }[];
}

const recorder = (): Recorder => {
  const writes: { spaceId: string; watch: SpaceWatch | null }[] = [];

  const host: MenuHost = {
    run: () => undefined,
    openWorktreeDialog: () => undefined,
    openGroveDialog: () => undefined,
    setWatch: (spaceId, watch) => {
      writes.push({ spaceId, watch });
    },
    terminals: () => [],
    panes: () => [],
    themes: () => [],
  };

  return { host, writes };
};

const pull = { number: 505, url: 'https://example.invalid/koja/pull/505' };

const defaultLinks = { pull, branch: 'me-1185-watch' };

const menu = (
  watch: WatchAction | null,
  links: Record<string, unknown> = defaultLinks,
): MenuProps => ({
  ...readMenuProps({ tab: 'space', target: { id: 'space-1' }, ...links }),
  watch,
});

const actionsOf = (props: MenuProps, host: MenuHost): MenuAction[] =>
  menuEntries(props, null, host).filter(isAction);

const labelsOf = (props: MenuProps, host: MenuHost): string[] =>
  actionsOf(props, host).map((entry) => entry.label);

const actionOf = (props: MenuProps, host: MenuHost, label: string): MenuAction => {
  const entry = actionsOf(props, host).find((candidate) => candidate.label === label);

  if (entry === undefined) {
    throw new Error(`The space menu draws no ${label} entry.`);
  }

  return entry;
};

const watchLabels = ['Notify when ready', 'Merge when ready', 'Tell the agent when ready'];

describe('space menu watches', () => {
  test('a space with a pull offers the three ready-to-merge watches after Open PR on GitHub', () => {
    const { host } = recorder();

    expect(labelsOf(menu(null), host)).toEqual([
      'Rename',
      'Open PR on GitHub',
      ...watchLabels,
      'Copy branch name',
      'Close space',
    ]);
  });

  test('a space without a pull offers no watch', () => {
    const { host } = recorder();

    expect(labelsOf(menu(null, { branch: 'me-1185-watch' }), host)).toEqual([
      'Rename',
      'Copy branch name',
      'Close space',
    ]);
  });

  test('each watch entry draws the eye icon', () => {
    const { host } = recorder();

    for (const label of watchLabels) {
      expect(actionOf(menu(null), host, label).icon).toBe('eye');
    }
  });

  test('the watch entries stay inside the group the first link starts', () => {
    const { host } = recorder();
    const entries = actionsOf(menu(null), host);

    expect(entries.find((entry) => entry.label === 'Open PR on GitHub')?.group).toBe(true);
    expect(entries.find((entry) => entry.label === 'Notify when ready')?.group).toBe(false);
  });

  test('a space with a merge watch marks only the merge entry as on', () => {
    const { host } = recorder();

    expect(watchLabels.map((label) => actionOf(menu('merge'), host, label).state)).toEqual([
      undefined,
      'on',
      undefined,
    ]);
  });

  test('choosing a watch sets it on the space pull', () => {
    const { host, writes } = recorder();

    actionOf(menu(null), host, 'Tell the agent when ready').action({} as never);

    expect(writes).toEqual([{ spaceId: 'space-1', watch: { pull: 505, action: 'tell' } }]);
  });

  test('choosing a different watch replaces the space watch', () => {
    const { host, writes } = recorder();

    actionOf(menu('notify'), host, 'Merge when ready').action({} as never);

    expect(writes).toEqual([{ spaceId: 'space-1', watch: { pull: 505, action: 'merge' } }]);
  });

  test('choosing the watch already on clears it', () => {
    const { host, writes } = recorder();

    actionOf(menu('merge'), host, 'Merge when ready').action({} as never);

    expect(writes).toEqual([{ spaceId: 'space-1', watch: null }]);
  });
});

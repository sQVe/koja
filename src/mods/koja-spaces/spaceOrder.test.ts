import { describe, expect, test } from 'bun:test';

import type { SpaceInfo } from 'herdr';

import { placeOf, repositoryOf, worktreeOf } from '../../data/gitIdentity.ts';
import { clearSpaceOrder, readSpaceOrder, writeSpaceOrder } from '../../kit/spaceOrder.ts';
import type { Project } from './projects.ts';
import { groupProjects } from './projects.ts';
import { createOrderPublisher } from './spaceOrder.ts';
import type { GitInfo, ListedSpace } from './tree.ts';

const repoPath = '/code/koja/.git';

const spaceOf = (id: string): SpaceInfo => ({
  id,
  index: 1,
  name: id,
  named: false,
  folder: '',
  machine: null,
  branch: null,
  active: false,
  status: null,
  tabs: [],
});

const gitOf = (linked: boolean): GitInfo => ({
  branch: 'main',
  worktreeKey: worktreeOf(null, '/code/koja').key,
  repo: repositoryOf(null, repoPath),
  root: '/code/koja',
  linked,
});

const listed = (id: string, git: GitInfo | null): ListedSpace => ({
  space: spaceOf(id),
  git,
  status: null,
  place: placeOf(null, git?.root ?? '/notes'),
});

const memoryStore = () => {
  const values: Record<string, unknown> = {};
  const writes: string[] = [];

  return {
    values,
    writes,
    get: (key: string): unknown => values[key],
    set: (key: string, value: unknown): void => {
      writes.push(key);
      values[key] = value;
    },
  };
};

const projectsOf = (list: ListedSpace[], folded: string[] = []): Project[] =>
  groupProjects(list, { has: (key: string) => folded.includes(key) });

const repoList = (): ListedSpace[] => [
  listed('notes', null),
  listed('koja', gitOf(false)),
  listed('first-worktree', gitOf(true)),
  listed('second-worktree', gitOf(true)),
];

const allIds = (list: ListedSpace[]): string[] => list.map((row) => row.space.id);

describe('sidebar order publishing', () => {
  test('publishes the shown spaces top to bottom, project by project', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();

    expect(readSpaceOrder(store.get)).toEqual({
      shown: ['notes', 'koja', 'first-worktree', 'second-worktree'],
      hidden: [],
      roots: ['notes', 'koja'],
    });
  });

  test('keeps the main space of a folded project shown and publishes its other spaces as hidden', () => {
    const store = memoryStore();
    const folded = [repositoryOf(null, repoPath).key];
    const order = createOrderPublisher(store);

    order.plan(projectsOf(repoList(), folded), allIds(repoList()));
    order.flush();

    expect(readSpaceOrder(store.get)).toEqual({
      shown: ['notes', 'koja'],
      hidden: ['first-worktree', 'second-worktree'],
      roots: ['notes', 'koja'],
    });
  });

  test('publishes the main space once, at its header, and as the root of its project', () => {
    const store = memoryStore();
    const otherRepo = { ...gitOf(false), repo: repositoryOf(null, '/code/tau/.git') };

    const list = [
      listed('koja', gitOf(false)),
      listed('koja-worktree', gitOf(true)),
      listed('tau-worktree', { ...otherRepo, linked: true }),
      listed('tau', otherRepo),
    ];

    const order = createOrderPublisher(store);

    order.plan(projectsOf(list), allIds(list));
    order.flush();

    expect(readSpaceOrder(store.get)).toEqual({
      shown: ['koja', 'koja-worktree', 'tau', 'tau-worktree'],
      hidden: [],
      roots: ['koja', 'tau'],
    });
  });

  test('publishes the first shown space as the root of a project without a main space', () => {
    const store = memoryStore();
    const list = [listed('first-worktree', gitOf(true)), listed('second-worktree', gitOf(true))];

    const order = createOrderPublisher(store);

    order.plan(projectsOf(list), allIds(list));
    order.flush();

    expect(readSpaceOrder(store.get)).toEqual({
      shown: ['first-worktree', 'second-worktree'],
      hidden: [],
      roots: ['first-worktree'],
    });
  });

  test('does not publish again while the projects stay the same', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();
    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();

    expect(store.writes).toHaveLength(1);
  });

  test('publishes again when a project is folded', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);
    const folded = [repositoryOf(null, repoPath).key];

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();
    order.plan(projectsOf(repoList(), folded), allIds(repoList()));
    order.flush();

    expect(readSpaceOrder(store.get)).toEqual({
      shown: ['notes', 'koja'],
      hidden: ['first-worktree', 'second-worktree'],
      roots: ['notes', 'koja'],
    });
  });

  test('publishes again when the shown list changes length', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);
    const shorter = repoList().filter((row) => row.space.id !== 'second-worktree');

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();
    order.plan(projectsOf(shorter), allIds(shorter));
    order.flush();

    expect(readSpaceOrder(store.get)).toEqual({
      shown: ['notes', 'koja', 'first-worktree'],
      hidden: [],
      roots: ['notes', 'koja'],
    });
  });

  test('publishes again when only the hidden list changes', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);
    const folded = [repositoryOf(null, repoPath).key];
    const shorter = repoList().filter((row) => row.space.id !== 'second-worktree');

    order.plan(projectsOf(repoList(), folded), allIds(repoList()));
    order.flush();
    order.plan(projectsOf(repoList(), folded), allIds(shorter));
    order.flush();

    expect(readSpaceOrder(store.get)).toEqual({
      shown: ['notes', 'koja'],
      hidden: ['first-worktree'],
      roots: ['notes', 'koja'],
    });
  });

  test('reports no order before the first publish and after clear', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);

    expect(readSpaceOrder(store.get)).toBeNull();

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();
    order.clear();

    expect(readSpaceOrder(store.get)).toBeNull();
  });

  test('reports the order the last publish wrote', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);

    const planned = order.plan(projectsOf(repoList()), allIds(repoList()));

    order.flush();

    expect(readSpaceOrder(store.get)).toEqual(planned);
  });

  test('reports the planned order when the store already holds it before the first flush', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);

    const planned = order.plan(projectsOf(repoList()), allIds(repoList()));

    writeSpaceOrder(store.set, planned);

    const writesBeforeFlush = store.writes.length;

    order.flush();

    expect(store.writes).toHaveLength(writesBeforeFlush);
    expect(readSpaceOrder(store.get)).toEqual(planned);
  });

  test('clears the published order when the sidebar closes', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();
    order.clear();

    expect(readSpaceOrder(store.get)).toBeNull();
  });

  test('publishes the same order again after it was cleared', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();
    order.clear();
    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();

    expect(readSpaceOrder(store.get)).toEqual({
      shown: ['notes', 'koja', 'first-worktree', 'second-worktree'],
      hidden: [],
      roots: ['notes', 'koja'],
    });
  });

  test('publishes the same order again after another window cleared the key', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();

    clearSpaceOrder(store.set);

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();

    expect(readSpaceOrder(store.get)).toEqual({
      shown: ['notes', 'koja', 'first-worktree', 'second-worktree'],
      hidden: [],
      roots: ['notes', 'koja'],
    });
  });

  test('planning an order writes nothing', () => {
    const store = memoryStore();

    createOrderPublisher(store).plan(projectsOf(repoList()), allIds(repoList()));

    expect(store.values['spaces.order']).toBeUndefined();
  });

  test('a flush writes the planned order once', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();

    expect(store.writes).toHaveLength(1);
  });

  test('does not report an order as published when the write throws', () => {
    const store = memoryStore();

    let firstWriteFails = true;

    const order = createOrderPublisher({
      get: store.get,
      set: (key: string, value: unknown): void => {
        if (firstWriteFails) {
          firstWriteFails = false;

          throw new Error('write failed');
        }

        store.set(key, value);
      },
    });

    order.plan(projectsOf(repoList()), allIds(repoList()));

    expect(() => {
      order.flush();
    }).toThrow('write failed');

    expect(readSpaceOrder(store.get)).toBeNull();

    order.flush();

    expect(readSpaceOrder(store.get)).toEqual({
      shown: ['notes', 'koja', 'first-worktree', 'second-worktree'],
      hidden: [],
      roots: ['notes', 'koja'],
    });
  });

  test('a second flush writes nothing', () => {
    const store = memoryStore();
    const order = createOrderPublisher(store);

    order.plan(projectsOf(repoList()), allIds(repoList()));
    order.flush();
    order.flush();

    expect(store.writes).toHaveLength(1);
  });
});

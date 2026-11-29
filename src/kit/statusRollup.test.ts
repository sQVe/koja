import { describe, expect, test } from 'bun:test';

import type { PaneInfo, Program, SpaceInfo, Status, TabInfo } from 'herdr';

import { readTerminals, rollupOwners, rollupStatuses, statusRank } from './statusRollup.ts';

const shell: Program = {
  key: 'shell',
  name: 'zsh',
  icon: null,
  tint: false,
  tile: null,
  color: null,
  shell: true,
  agent: false,
};

const tabOf = (id: string, index: number): TabInfo => ({
  id,
  index,
  name: String(index),
  named: false,
  active: index === 1,
  status: null,
  panes: 1,
  zoomed: false,
  settled: false,
  settled_at: null,
  changed_at: null,
  working_since: null,
});

const spaceOf = (id: string, tabs: TabInfo[]): SpaceInfo => ({
  id,
  index: 1,
  name: id,
  named: true,
  folder: `/home/me/${id}`,
  machine: null,
  branch: null,
  active: false,
  status: null,
  tabs,
});

const paneOf = (pane: string, tab: string, status: Status | null = null): PaneInfo => ({
  pane,
  terminal: `t-${pane}`,
  tab,
  title: pane,
  name: null,
  cwd: null,
  branch: null,
  status,
  app: null,
  program: shell,
  focused: false,
  zoomed: false,
  movable: true,
});

const terminalOf = (
  address: string,
  parent: string | null,
  status: string | null,
  turns?: { turn: number; seen: number },
): unknown => ({
  address,
  parent,
  status,
  turn: turns?.turn ?? 0,
  labels: { 'herdr.seen': String(turns?.seen ?? 0) },
});

const fixtures = (): { spaces: SpaceInfo[]; panes: PaneInfo[] } => ({
  spaces: [spaceOf('s1', [tabOf('k1', 1), tabOf('k2', 2)])],
  panes: [paneOf('p1', 'k1', 'idle'), paneOf('p2', 'k2')],
});

const roll = (terminals: unknown[]): ReturnType<typeof rollupStatuses> => {
  const { spaces, panes } = fixtures();

  return rollupStatuses(spaces, panes, terminals);
};

describe('statusRank', () => {
  test('orders blocked above working above done above idle above null', () => {
    expect(statusRank('blocked')).toBeGreaterThan(statusRank('working'));
    expect(statusRank('working')).toBeGreaterThan(statusRank('done'));
    expect(statusRank('done')).toBeGreaterThan(statusRank('idle'));
    expect(statusRank(null)).toBeLessThan(statusRank('idle'));
  });
});

describe('readTerminals', () => {
  test('reads address, parent, and status from each record', () => {
    expect(readTerminals([terminalOf('t7', 't1', 'working'), { address: 5 }])).toEqual([
      { address: 't7', parent: 't1', status: 'working', turn: 0, seenTurn: 0 },
      { address: '', parent: null, status: null, turn: 0, seenTurn: 0 },
    ]);
  });

  test('reads the finished turn and the turn the person looked at', () => {
    expect(readTerminals([terminalOf('t7', 't1', 'done', { turn: 12, seen: 11 })])).toEqual([
      { address: 't7', parent: 't1', status: 'done', turn: 12, seenTurn: 11 },
    ]);
  });

  test('reads a malformed turn or seen label as zero', () => {
    const records = [
      { address: 't7', turn: '2abc', labels: { 'herdr.seen': 'many' } },
      { address: 't8', turn: 1.5, labels: { 'herdr.seen': '0x10' } },
      { address: 't9', turn: 2, labels: { 'herdr.seen': '9'.repeat(400) } },
    ];

    expect(readTerminals(records)).toEqual([
      { address: 't7', parent: null, status: null, turn: 0, seenTurn: 0 },
      { address: 't8', parent: null, status: null, turn: 0, seenTurn: 0 },
      { address: 't9', parent: null, status: null, turn: 2, seenTurn: 0 },
    ]);
  });

  test('reads a negative turn as zero', () => {
    expect(readTerminals([{ address: 't9', turn: -1 }])).toEqual([
      { address: 't9', parent: null, status: null, turn: 0, seenTurn: 0 },
    ]);
  });
});

describe('rollupStatuses', () => {
  test('a working background child beats an idle pane', () => {
    const result = roll([
      terminalOf('t-p1', null, 'idle'),
      terminalOf('t-child', 't-p1', 'working'),
    ]);

    expect(result.tabs['k1']).toBe('working');
    expect(result.spaces['s1']).toBe('working');
  });

  test('a working background child beats a done pane', () => {
    const { spaces } = fixtures();
    const panes = [paneOf('p1', 'k1', 'done'), paneOf('p2', 'k2')];
    const result = rollupStatuses(spaces, panes, [terminalOf('t-child', 't-p1', 'working')]);

    expect(result.tabs['k1']).toBe('working');
    expect(result.spaces['s1']).toBe('working');
  });

  test('a blocked pane beats a done pane in the same tab', () => {
    const { spaces } = fixtures();
    const panes = [paneOf('p1', 'k1', 'blocked'), paneOf('p2', 'k1', 'done')];
    const result = rollupStatuses(spaces, panes, []);

    expect(result.tabs['k1']).toBe('blocked');
  });

  test('a grandchild counts for its top pane tab and its space', () => {
    const result = roll([
      terminalOf('t-child', 't-p1', 'idle'),
      terminalOf('t-grandchild', 't-child', 'working'),
    ]);

    expect(result.tabs['k1']).toBe('working');
    expect(result.spaces['s1']).toBe('working');
  });

  test('a parent cycle with no pane contributes nothing', () => {
    const result = roll([terminalOf('t-a', 't-b', 'working'), terminalOf('t-b', 't-a', 'working')]);

    expect(result.tabs['k1']).toBe('idle');
    expect(result.spaces['s1']).toBe('idle');
  });

  test('a terminal that is its own parent contributes nothing', () => {
    const result = roll([terminalOf('t-self', 't-self', 'working')]);

    expect(result.tabs['k1']).toBe('idle');
    expect(result.spaces['s1']).toBe('idle');
  });

  test('a blocked child beats a working one', () => {
    const result = roll([
      terminalOf('t-child', 't-p1', 'working'),
      terminalOf('t-blocked', 't-p1', 'error'),
    ]);

    expect(result.tabs['k1']).toBe('blocked');
  });

  test('a blocked child anywhere blocks its space', () => {
    const result = roll([terminalOf('t-blocked', 't-p2', 'blocked')]);

    expect(result.tabs['k2']).toBe('blocked');
    expect(result.spaces['s1']).toBe('blocked');
  });

  test('a done pane sets its tab and space to done', () => {
    const { spaces } = fixtures();
    const panes = [paneOf('p1', 'k1', 'done'), paneOf('p2', 'k2')];
    const result = rollupStatuses(spaces, panes, []);

    expect(result.tabs['k1']).toBe('done');
    expect(result.spaces['s1']).toBe('done');
  });

  test('a child that is done or idle adds nothing', () => {
    const done = roll([terminalOf('t-child', 't-p1', 'done')]);
    const idle = roll([terminalOf('t-child', 't-p1', 'idle')]);

    expect(done.tabs['k1']).toBe('idle');
    expect(idle.tabs['k1']).toBe('idle');
    expect(done.spaces['s1']).toBe('idle');
  });

  test('a finished turn nobody has looked at sets its tab and space to done', () => {
    const result = roll([terminalOf('t-child', 't-p1', 'done', { turn: 2, seen: 1 })]);

    expect(result.tabs['k1']).toBe('done');
    expect(result.spaces['s1']).toBe('done');
  });

  test('a finished turn the person has looked at adds nothing', () => {
    const result = roll([terminalOf('t-child', 't-p1', 'done', { turn: 2, seen: 2 })]);

    expect(result.tabs['k1']).toBe('idle');
    expect(result.spaces['s1']).toBe('idle');
  });

  test('a finished turn counts as done even when the program said idle', () => {
    const result = roll([terminalOf('t-child', 't-p1', 'idle', { turn: 1, seen: 0 })]);

    expect(result.tabs['k1']).toBe('done');
  });

  test('a finished turn counts as done after the program dropped its word', () => {
    const result = roll([terminalOf('t-child', 't-p1', null, { turn: 1, seen: 0 })]);

    expect(result.tabs['k1']).toBe('done');
  });

  test('a working turn in a child outranks a finished one', () => {
    const result = roll([
      terminalOf('t-finished', 't-p1', 'done', { turn: 1, seen: 0 }),
      terminalOf('t-working', 't-p1', 'working', { turn: 2, seen: 2 }),
    ]);

    expect(result.tabs['k1']).toBe('working');
  });

  test('a terminal under no pane is ignored', () => {
    const result = roll([terminalOf('t-orphan', 't-missing', 'working')]);

    expect(result.tabs['k1']).toBe('idle');
    expect(result.spaces['s1']).toBe('idle');
  });

  test('a descendant that is itself a pane counts only in its own tab', () => {
    const { spaces } = fixtures();
    const panes = [paneOf('p1', 'k1', 'idle'), paneOf('p2', 'k2', 'blocked')];
    const result = rollupStatuses(spaces, panes, [terminalOf('t-p2', 't-p1', null)]);

    expect(result.tabs['k1']).toBe('idle');
    expect(result.tabs['k2']).toBe('blocked');
  });

  test('answers null when no agent contributes', () => {
    const result = roll([]);

    expect(result.tabs['k2']).toBeNull();
    expect(result.spaces['s1']).toBe('idle');
  });

  test('keeps a space and tab whose id is an object key as own keys', () => {
    const spaces = [spaceOf('__proto__', [tabOf('__proto__', 1)])];
    const result = rollupStatuses(spaces, [], []);

    expect(Object.hasOwn(result.tabs, '__proto__')).toBe(true);
    expect(Object.hasOwn(result.spaces, '__proto__')).toBe(true);
    expect(result.tabs['__proto__']).toBeNull();
  });
});

describe('rollupOwners', () => {
  test('gives a tab and space whose status comes only from a background descendant the owning pane', () => {
    const { spaces } = fixtures();
    const panes = [paneOf('p1', 'k1', 'idle'), paneOf('p2', 'k1', 'idle')];

    const owners = rollupOwners(spaces, panes, [
      terminalOf('t-child', 't-p1', 'idle'),
      terminalOf('t-grandchild', 't-child', 'working'),
    ]);

    expect(owners.tabs['k1']?.pane).toBe('p1');
    expect(owners.spaces['s1']?.pane).toBe('p1');
  });

  test('gives a tab whose blocked descendant sits under a later pane the blocked pane', () => {
    const { spaces } = fixtures();
    const panes = [paneOf('p1', 'k1'), paneOf('p2', 'k1')];

    const owners = rollupOwners(spaces, panes, [
      terminalOf('t-working', 't-p1', 'working'),
      terminalOf('t-blocked', 't-p2', 'error'),
    ]);

    expect(owners.tabs['k1']?.pane).toBe('p2');
  });

  test("gives a space whose blocked status comes from a later tab that tab's owner", () => {
    const { spaces } = fixtures();
    const panes = [paneOf('p1', 'k1'), paneOf('p2', 'k2')];

    const owners = rollupOwners(spaces, panes, [
      terminalOf('t-working', 't-p1', 'working'),
      terminalOf('t-blocked', 't-p2', 'error'),
    ]);

    expect(owners.spaces['s1']?.pane).toBe('p2');
  });

  test('gives a tab whose finished descendant sits under the second pane that pane', () => {
    const { spaces } = fixtures();
    const panes = [paneOf('p1', 'k1', 'idle'), paneOf('p2', 'k1', 'idle')];

    const owners = rollupOwners(spaces, panes, [
      terminalOf('t-child', 't-p2', 'done', { turn: 1, seen: 0 }),
    ]);

    expect(owners.tabs['k1']?.pane).toBe('p2');
    expect(owners.spaces['s1']?.pane).toBe('p2');
  });

  test('gives no owner when a pane itself holds the status', () => {
    const { spaces } = fixtures();
    const panes = [paneOf('p1', 'k1', 'working'), paneOf('p2', 'k1', 'idle')];
    const owners = rollupOwners(spaces, panes, [terminalOf('t-child', 't-p2', 'working')]);

    expect(owners.tabs['k1']).toBeNull();
    expect(owners.spaces['s1']).toBeNull();
  });

  test('gives no space owner when a pane in another tab holds the status', () => {
    const { spaces } = fixtures();
    const panes = [paneOf('p1', 'k1', 'idle'), paneOf('p2', 'k2', 'working')];
    const owners = rollupOwners(spaces, panes, [terminalOf('t-child', 't-p1', 'working')]);

    expect(owners.tabs['k1']?.pane).toBe('p1');
    expect(owners.tabs['k2']).toBeNull();
    expect(owners.spaces['s1']).toBeNull();
  });

  test('takes the first owning pane by tab order then pane order', () => {
    const { spaces } = fixtures();

    const panes = [
      paneOf('p3', 'k2', 'idle'),
      paneOf('p1', 'k1', 'idle'),
      paneOf('p2', 'k1', 'idle'),
    ];

    const owners = rollupOwners(spaces, panes, [
      terminalOf('t-a', 't-p2', 'working'),
      terminalOf('t-b', 't-p1', 'working'),
      terminalOf('t-c', 't-p3', 'working'),
    ]);

    expect(owners.tabs['k1']?.pane).toBe('p1');
    expect(owners.spaces['s1']?.pane).toBe('p1');
  });

  test('gives no owner when no background descendant contributes', () => {
    const { spaces, panes } = fixtures();
    const owners = rollupOwners(spaces, panes, []);

    expect(owners.tabs['k1']).toBeNull();
    expect(owners.spaces['s1']).toBeNull();
  });
});

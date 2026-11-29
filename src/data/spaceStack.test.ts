import { describe, expect, test } from 'bun:test';

import { pullFacts, readyPull } from '../../tests/pullFacts.ts';
import { placeOf, repositoryOf, worktreeOf } from './gitIdentity.ts';
import { ticketIdOf } from './linearTickets.ts';
import type { Pull } from './pulls.ts';
import type { Facts, TicketFacts } from './snapshot.ts';
import { spaceNeedOf, spaceStackOf, worktreeStackFactsOf } from './spaceStack.ts';
import type { StackBranch } from './stacks.ts';

interface Fixture {
  stack: string[];
  branch: string | null;
  pulls?: Pull[];
  pullNumbers?: Record<string, number | null>;
  restacks?: Record<string, StackBranch['restack']>;
  parents?: Record<string, string>;
  readParent?: boolean;
}

const folder = '/code/me-1-one';
const repository = repositoryOf(null, `${folder}/.git`);
const worktree = worktreeOf(null, folder);

const ticketFacts = (id: string, parent: string | null): TicketFacts => ({
  id,
  title: `Title of ${id}`,
  state: 'In Progress',
  url: `https://linear.app/sqve/issue/${id}`,
  parent,
});

const factsOf = (fixture: Fixture): Facts => {
  const place = placeOf(null, folder);
  const tickets: Record<string, TicketFacts> = {};

  for (const branch of fixture.stack) {
    const id = ticketIdOf(branch, '');

    if (id !== null) {
      tickets[id] = ticketFacts(id, fixture.parents?.[id] ?? null);
    }
  }

  if (fixture.readParent !== false) {
    for (const parent of Object.values(fixture.parents ?? {})) {
      tickets[parent] = ticketFacts(parent, null);
    }
  }

  const branches = fixture.stack.map((branch): StackBranch => ({
    branch,
    pullNumber: fixture.pullNumbers?.[branch] ?? null,
    restack: fixture.restacks?.[branch] ?? 'none',
  }));

  return {
    git: {
      places: { [place.key]: { kind: 'repository', worktree: worktree.key } },
      worktrees: {
        [worktree.key]: {
          repository,
          root: folder,
          branch: fixture.branch,
          linked: false,
          bare: false,
        },
      },
    },
    pulls: { [repository.key]: { pulls: fixture.pulls ?? [], failed: false } },
    trackers: {
      [repository.key]: {
        workspace: 'sqve',
        tickets,
        failed: false,
      },
    },
    stacks: {
      [repository.key]: {
        stacks: [{ trunk: 'main', branches }],
        failed: false,
      },
    },
  };
};

const pullOf = (branch: string, number: number, state: string, isDraft = false): Pull =>
  pullFacts({ number, headRefName: branch, title: `Title of ${number}`, state, isDraft });

describe('spaceStackOf', () => {
  test("a space's stack counts merged PRs", () => {
    const facts = factsOf({
      stack: ['me-1-one', 'me-2-two', 'me-3-three'],
      branch: 'me-2-two',
      pulls: [pullOf('me-1-one', 11, 'MERGED'), pullOf('me-2-two', 12, 'OPEN')],
      pullNumbers: { 'me-3-three': 13 },
    });

    expect(spaceStackOf(facts, worktree.key)).toEqual({
      pulls: [
        {
          branch: 'me-1-one',
          ticket: 'ME-1',
          number: 11,
          url: 'https://github.com/example/example/pull/11',
          title: 'Title of 11',
          state: 'merged',
          checkedOut: false,
          restack: 'none',
          need: null,
        },
        {
          branch: 'me-2-two',
          ticket: 'ME-2',
          number: 12,
          url: 'https://github.com/example/example/pull/12',
          title: 'Title of 12',
          state: 'open',
          checkedOut: true,
          restack: 'none',
          need: null,
        },
        {
          branch: 'me-3-three',
          ticket: 'ME-3',
          number: 13,
          url: null,
          title: null,
          state: 'unknown',
          checkedOut: false,
          restack: 'none',
          need: null,
        },
      ],
      merged: 1,
      total: 3,
    });
  });

  test('a live pull whose number the stack records gives its title and state', () => {
    const facts = factsOf({
      stack: ['me-1-one'],
      branch: 'me-1-one',
      pulls: [pullOf('me-1-one', 11, 'MERGED')],
      pullNumbers: { 'me-1-one': 11 },
    });

    expect(spaceStackOf(facts, worktree.key)?.pulls).toEqual([
      {
        branch: 'me-1-one',
        ticket: 'ME-1',
        number: 11,
        url: 'https://github.com/example/example/pull/11',
        title: 'Title of 11',
        state: 'merged',
        checkedOut: true,
        restack: 'none',
        need: null,
      },
    ]);
  });

  test('a live pull with another number keeps the recorded number and hides its state', () => {
    const facts = factsOf({
      stack: ['me-1-one'],
      branch: 'me-1-one',
      pulls: [pullOf('me-1-one', 99, 'MERGED')],
      pullNumbers: { 'me-1-one': 11 },
      restacks: { 'me-1-one': 'needed' },
    });

    expect(spaceStackOf(facts, worktree.key)?.pulls).toEqual([
      {
        branch: 'me-1-one',
        ticket: 'ME-1',
        number: 11,
        url: null,
        title: null,
        state: 'unknown',
        checkedOut: true,
        restack: 'needed',
        need: null,
      },
    ]);
  });

  test('a fork pull beside the recorded pull keeps the recorded title and merged state', () => {
    // The entry's branch was renamed after pull 11 opened, so the live read lists that pull under
    // another head branch while the fork's pull 99 takes the entry's branch.
    const facts = factsOf({
      stack: ['me-1-one'],
      branch: 'me-1-one',
      pulls: [pullOf('me-1-old', 11, 'MERGED'), pullOf('me-1-one', 99, 'OPEN')],
      pullNumbers: { 'me-1-one': 11 },
    });

    expect(spaceStackOf(facts, worktree.key)?.pulls).toEqual([
      {
        branch: 'me-1-one',
        ticket: 'ME-1',
        number: 11,
        url: 'https://github.com/example/example/pull/11',
        title: 'Title of 11',
        state: 'merged',
        checkedOut: true,
        restack: 'none',
        need: null,
      },
    ]);
  });

  test('a branch with no PR facts has unknown state', () => {
    const facts = factsOf({
      stack: ['me-1-one'],
      branch: 'me-1-one',
      pullNumbers: { 'me-1-one': 7 },
    });

    expect(spaceStackOf(facts, worktree.key)?.pulls).toEqual([
      {
        branch: 'me-1-one',
        ticket: 'ME-1',
        number: 7,
        url: null,
        title: null,
        state: 'unknown',
        checkedOut: true,
        restack: 'none',
        need: null,
      },
    ]);
  });

  test('a draft and a closed PR map to draft and closed', () => {
    const facts = factsOf({
      stack: ['me-1-one', 'me-2-two'],
      branch: 'me-1-one',
      pulls: [pullOf('me-1-one', 11, 'OPEN', true), pullOf('me-2-two', 12, 'CLOSED')],
    });

    const states = spaceStackOf(facts, worktree.key)?.pulls.map((pull) => pull.state);

    expect(states).toEqual(['draft', 'closed']);
  });

  test('a worktree key the facts do not hold has no stack', () => {
    const facts = factsOf({ stack: ['me-1-one'], branch: 'me-1-one' });
    const unknown = worktreeOf(null, '/code/absent');

    expect(spaceStackOf(facts, unknown.key)).toBeNull();
  });
});

describe('spaceNeedOf', () => {
  test('a stack with a failing PR and a mergeable PR needs CI fixed', () => {
    const facts = factsOf({
      stack: ['me-1-one', 'me-2-two'],
      branch: 'me-2-two',
      pulls: [
        pullFacts({
          number: 11,
          headRefName: 'me-1-one',
          checks: { kind: 'read', value: 'failing' },
        }),
        readyPull({ number: 12, headRefName: 'me-2-two' }),
      ],
    });

    expect(spaceNeedOf(facts, worktree.key)).toBe('failing');

    const needs = spaceStackOf(facts, worktree.key)?.pulls.map((pull) => pull.need);

    expect(needs).toEqual(['failing', 'merge']);
  });

  test('a stack whose strongest need sits on a later PR needs that PR fixed', () => {
    const facts = factsOf({
      stack: ['me-1-one', 'me-2-two'],
      branch: 'me-1-one',
      pulls: [
        readyPull({ number: 11, headRefName: 'me-1-one' }),
        pullFacts({
          number: 12,
          headRefName: 'me-2-two',
          mergeable: 'conflicting',
          mergeState: 'dirty',
        }),
      ],
    });

    expect(spaceNeedOf(facts, worktree.key)).toBe('conflict');

    const needs = spaceStackOf(facts, worktree.key)?.pulls.map((pull) => pull.need);

    expect(needs).toEqual(['merge', 'conflict']);
  });

  test("a space without a stack takes its own PR's need", () => {
    const facts = factsOf({
      stack: [],
      branch: 'me-1-one',
      pulls: [pullFacts({ number: 11, headRefName: 'me-1-one', review: 'changesRequested' })],
    });

    expect(spaceNeedOf(facts, worktree.key)).toBe('review');
  });

  test('a ready PR whose branch needs a restack needs the restack', () => {
    const facts = factsOf({
      stack: ['me-1-one'],
      branch: 'me-1-one',
      pulls: [readyPull({ number: 11, headRefName: 'me-1-one' })],
      restacks: { 'me-1-one': 'needed' },
    });

    expect(spaceStackOf(facts, worktree.key)?.pulls[0]?.need).toBe('restack');
    expect(spaceNeedOf(facts, worktree.key)).toBe('restack');
  });

  test('a stack whose PRs are all merged needs nothing', () => {
    const facts = factsOf({
      stack: ['me-1-one', 'me-2-two'],
      branch: 'me-1-one',
      pulls: [pullOf('me-1-one', 11, 'MERGED'), pullOf('me-2-two', 12, 'MERGED')],
    });

    expect(spaceNeedOf(facts, worktree.key)).toBeNull();
  });

  test('a stack of ready PRs needs a merge', () => {
    const facts = factsOf({
      stack: ['me-1-one', 'me-2-two'],
      branch: 'me-1-one',
      pulls: [
        readyPull({ number: 11, headRefName: 'me-1-one' }),
        readyPull({ number: 12, headRefName: 'me-2-two' }),
      ],
    });

    expect(spaceNeedOf(facts, worktree.key)).toBe('merge');
  });

  test('a worktree key the facts do not hold needs nothing', () => {
    const facts = factsOf({ stack: ['me-1-one'], branch: 'me-1-one' });
    const unknown = worktreeOf(null, '/code/absent');

    expect(spaceNeedOf(facts, unknown.key)).toBeNull();
  });
});

describe('worktreeStackFactsOf', () => {
  test('a stack whose tickets share a parent takes the parent title', () => {
    const facts = factsOf({
      stack: ['me-1-one', 'me-2-two'],
      branch: 'me-1-one',
      parents: { 'ME-1': 'ME-9', 'ME-2': 'ME-9' },
    });

    expect(worktreeStackFactsOf(facts, worktree.key)?.title).toBe('Title of ME-9');
  });

  test('a stack with mixed parents keeps the ticket title', () => {
    const facts = factsOf({
      stack: ['me-1-one', 'me-2-two'],
      branch: 'me-1-one',
      parents: { 'ME-1': 'ME-9', 'ME-2': 'ME-8' },
    });

    expect(worktreeStackFactsOf(facts, worktree.key)?.title).toBeNull();
  });

  test('a parent whose facts were not read keeps the ticket title', () => {
    const facts = factsOf({
      stack: ['me-1-one'],
      branch: 'me-1-one',
      parents: { 'ME-1': 'ME-9' },
      readParent: false,
    });

    expect(worktreeStackFactsOf(facts, worktree.key)?.title).toBeNull();
  });

  test('gives the branch need for a worktree outside any stack', () => {
    const pull = pullFacts({ number: 11, headRefName: 'me-1-one', review: 'changesRequested' });

    const facts = factsOf({ stack: [], branch: 'me-1-one', pulls: [pull] });

    expect(worktreeStackFactsOf(facts, worktree.key)).toEqual({
      stack: null,
      title: null,
      need: 'review',
      ownPull: { number: 11, url: pull.url, pull },
    });
  });

  test('prefers the open pull request on the branch', () => {
    const facts = factsOf({
      stack: [],
      branch: 'main',
      pulls: [pullOf('main', 1, 'MERGED'), pullOf('main', 2, 'OPEN')],
    });

    expect(worktreeStackFactsOf(facts, worktree.key)?.ownPull?.number).toBe(2);
  });

  test('falls back to the newest when none is open', () => {
    const facts = factsOf({
      stack: [],
      branch: 'main',
      pulls: [pullOf('main', 1, 'MERGED'), pullOf('main', 2, 'CLOSED')],
    });

    expect(worktreeStackFactsOf(facts, worktree.key)?.ownPull?.number).toBe(1);
  });

  test('ignores a pull request on another branch', () => {
    const facts = factsOf({
      stack: [],
      branch: 'main',
      pulls: [pullOf('other', 1, 'OPEN'), pullOf('main', 2, 'OPEN')],
    });

    expect(worktreeStackFactsOf(facts, worktree.key)?.ownPull?.number).toBe(2);
  });

  test('answers null when only another branch has a pull request', () => {
    const facts = factsOf({ stack: [], branch: 'main', pulls: [pullOf('other', 1, 'OPEN')] });

    expect(worktreeStackFactsOf(facts, worktree.key)?.ownPull).toBeNull();
  });

  test('answers null without a branch', () => {
    const facts = factsOf({ stack: [], branch: null, pulls: [pullOf('main', 1, 'OPEN')] });

    expect(worktreeStackFactsOf(facts, worktree.key)?.ownPull).toBeNull();
  });

  test('answers null for a repository with no PR facts', () => {
    const facts = { ...factsOf({ stack: [], branch: 'main' }), pulls: {} };

    expect(worktreeStackFactsOf(facts, worktree.key)?.ownPull).toBeNull();
  });

  test('the own pull prefers the recorded number over a live fork', () => {
    const fork = pullFacts({
      number: 99,
      headRefName: 'me-1-one',
      checks: { kind: 'read', value: 'passing' },
    });

    const recorded = pullFacts({
      number: 11,
      headRefName: 'me-1-one',
      checks: { kind: 'read', value: 'failing' },
    });

    const facts = factsOf({
      stack: ['me-1-one'],
      branch: 'me-1-one',
      pulls: [fork, recorded],
      pullNumbers: { 'me-1-one': 11 },
    });

    expect(worktreeStackFactsOf(facts, worktree.key)?.ownPull).toEqual({
      number: 11,
      url: recorded.url,
      pull: recorded,
    });
  });

  test('the own pull falls back to the recorded number when no head branch matches', () => {
    const recorded = pullFacts({ number: 11, headRefName: 'me-1-old' });

    const facts = factsOf({
      stack: ['me-1-one'],
      branch: 'me-1-one',
      pulls: [recorded],
      pullNumbers: { 'me-1-one': 11 },
    });

    expect(worktreeStackFactsOf(facts, worktree.key)?.ownPull?.number).toBe(11);
  });

  test('the own pull keeps the recorded number when no pull carries it', () => {
    const facts = factsOf({
      stack: ['me-1-one'],
      branch: 'me-1-one',
      pullNumbers: { 'me-1-one': 11 },
    });

    expect(worktreeStackFactsOf(facts, worktree.key)?.ownPull).toEqual({
      number: 11,
      url: null,
      pull: null,
    });
  });

  test('a stack branch with no pull has no own pull', () => {
    const facts = factsOf({ stack: ['me-1-one'], branch: 'me-1-one' });

    expect(worktreeStackFactsOf(facts, worktree.key)?.ownPull).toBeNull();
  });
});

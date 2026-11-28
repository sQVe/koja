import { afterAll, describe, expect, test } from 'bun:test';

import {
  clickablesWithText,
  drawnTexts,
  elementWithText,
  openedUrls,
  textColorOf,
} from '../../../tests/drawn.ts';
import {
  loadSelectedFooter,
  restoreKojaSpaces,
  setupKojaSpaces,
  themeColors,
} from '../../../tests/kojaSpacesView.ts';
import { stackPullOf as stackPull } from '../../../tests/pickerFixtures.ts';
import { pullFacts } from '../../../tests/pullFacts.ts';
import {
  checkedOutStack,
  liveState,
  modelOf,
  rowModelOf as rowModel,
} from '../../../tests/rowModelFixtures.ts';
import type { TicketFacts } from '../../data/snapshot.ts';
import type { SpaceStack } from '../../data/spaceStack.ts';

await setupKojaSpaces();

const selectedFooter = await loadSelectedFooter();

afterAll(() => {
  restoreKojaSpaces();
});

describe('selectedFooter', () => {
  test("clicking the footer's PR link opens the pull's URL", () => {
    const pull = pullFacts({
      number: 505,
      headRefName: 'me-505-top',
      url: 'https://example.invalid/koja/pull/505',
    });

    const footer = selectedFooter(liveState, modelOf([rowModel({ id: 'w', pull })]), 'w');

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(openedUrls(footer, '#505')).toEqual(['https://example.invalid/koja/pull/505']);
  });

  test("clicking the footer's ticket link opens the ticket's URL", () => {
    const ticket: TicketFacts = {
      id: 'ME-1180',
      title: 'The ticket title',
      state: 'In Progress',
      url: 'https://linear.app/sqve/issue/ME-1180',
      parent: null,
    };

    const footer = selectedFooter(liveState, modelOf([rowModel({ id: 'w', ticket })]), 'w');

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(openedUrls(footer, 'ME-1180')).toEqual(['https://linear.app/sqve/issue/ME-1180']);
    expect(drawnTexts(footer)).toContain('koja');
  });

  test("a stack footer links the PR its card shows, not the branch's other pull", () => {
    const cardPull = pullFacts({
      number: 11,
      headRefName: 'me-11-eleven',
      url: 'https://example.invalid/koja/pull/11',
    });

    const branchPull = pullFacts({
      number: 99,
      headRefName: 'me-11-eleven',
      url: 'https://example.invalid/koja/pull/99',
    });

    const footer = selectedFooter(
      liveState,
      modelOf([
        rowModel({
          id: 'w',
          branch: 'me-11-eleven',
          pull: branchPull,
          stack: checkedOutStack({ branch: 'me-11-eleven', number: 11, url: cardPull.url }),
        }),
      ]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(openedUrls(footer, '#11')).toEqual(['https://example.invalid/koja/pull/11']);
    expect(clickablesWithText(footer, '#99')).toEqual([]);
  });

  test('a stack footer links the pull the stack resolved when two pulls share its number', () => {
    const cardPull = pullFacts({
      number: 11,
      headRefName: 'me-11-eleven',
      url: 'https://example.invalid/koja/pull/11',
    });

    const otherPull = pullFacts({
      number: 11,
      headRefName: 'me-11-fork',
      url: 'https://example.invalid/koja/fork/pull/11',
    });

    const footer = selectedFooter(
      liveState,
      modelOf([
        rowModel({
          id: 'w',
          branch: 'me-11-eleven',
          pull: otherPull,
          stack: checkedOutStack({ branch: 'me-11-eleven', number: 11, url: cardPull.url }),
        }),
      ]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(openedUrls(footer, '#11')).toEqual(['https://example.invalid/koja/pull/11']);
  });

  test('a stack footer draws no PR link when its checked-out PR is not in the snapshot', () => {
    const branchPull = pullFacts({
      number: 99,
      headRefName: 'me-11-eleven',
      url: 'https://example.invalid/koja/pull/99',
    });

    const footer = selectedFooter(
      liveState,
      modelOf([
        rowModel({
          id: 'w',
          branch: 'me-11-eleven',
          pull: branchPull,
          stack: checkedOutStack({ branch: 'me-11-eleven', number: 11, url: null }),
        }),
      ]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(clickablesWithText(footer, '#11')).toEqual([]);
    expect(clickablesWithText(footer, '#99')).toEqual([]);
    expect(drawnTexts(footer)).not.toContain('· Checks unknown');
  });

  test("a selected stack space's footer shows merged over total merged", () => {
    const stack: SpaceStack = {
      pulls: [
        stackPull({
          branch: 'me-9-nine',
          number: 9,
          url: 'https://example.invalid/koja/pull/9',
          title: 'The merged pull',
          state: 'merged',
        }),
        stackPull({
          branch: 'me-10-ten',
          number: 10,
          url: 'https://example.invalid/koja/pull/10',
          title: 'The checked-out pull',
          state: 'open',
          checkedOut: true,
        }),
        stackPull({
          branch: 'me-11-eleven',
          number: null,
          url: null,
          title: null,
          state: 'unknown',
        }),
      ],
      merged: 1,
      total: 3,
    };

    const footer = selectedFooter(liveState, modelOf([rowModel({ id: 'w', stack })]), 'w');

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).toContain('1/3 merged');
  });

  test('a failed PR read draws the merged progress in muted ink', () => {
    const stack: SpaceStack = {
      pulls: [
        stackPull({
          branch: 'me-9-nine',
          number: 9,
          url: 'https://example.invalid/koja/pull/9',
          title: 'The merged pull',
          state: 'merged',
        }),
        stackPull({
          branch: 'me-10-ten',
          number: 10,
          url: 'https://example.invalid/koja/pull/10',
          title: 'The checked-out pull',
          state: 'open',
          checkedOut: true,
        }),
      ],
      merged: 1,
      total: 2,
    };

    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', stack, failed: true })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(textColorOf(footer, '1/2 merged')).toBe(themeColors.muted);
  });

  test('a selected space outside any stack shows its title without a bar', () => {
    const footer = selectedFooter(liveState, modelOf([rowModel({ id: 'w' })]), 'w');

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).toEqual(['name-w', 'koja']);
  });

  test('an active space with no row model draws no footer', () => {
    expect(selectedFooter(liveState, modelOf([rowModel({ id: 'w' })]), 'missing')).toBeNull();
  });

  test('no active space, or no data, gives no footer', () => {
    const model = modelOf([rowModel({ id: 'w' })]);

    expect(selectedFooter(liveState, model, null)).toBeNull();
    expect(selectedFooter({ kind: 'unavailable' }, model, 'w')).toBeNull();
  });

  test('a selected project main space shows the project name', () => {
    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', linked: false, title: 'koja', folder: '/code/koja' })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    const texts = drawnTexts(footer);

    expect(texts).toContain('koja / name-w');
    expect(texts.filter((text) => text === 'koja')).toHaveLength(1);
  });

  test('the footer place line names the project and the space beside the ticket', () => {
    const ticket: TicketFacts = {
      id: 'ME-1180',
      title: 'The ticket title',
      state: 'In Progress',
      url: 'https://linear.app/sqve/issue/ME-1180',
      parent: null,
    };

    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', title: 'Fixture 505', ticket })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).toEqual(['Fixture 505', 'koja / name-w', '·', 'ME-1180']);
  });

  test('the footer place line leaves out the space name the title gives', () => {
    const ticket: TicketFacts = {
      id: 'ME-1180',
      title: 'The ticket title',
      state: 'In Progress',
      url: 'https://linear.app/sqve/issue/ME-1180',
      parent: null,
    };

    const footer = selectedFooter(liveState, modelOf([rowModel({ id: 'w', ticket })]), 'w');

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).toEqual(['name-w', 'koja', '·', 'ME-1180']);
  });

  test('the footer place line cuts and gives its full text as a tooltip', () => {
    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', title: 'Fixture 505' })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    const place = elementWithText(footer, 'koja / name-w');

    expect(place?.styles['truncate']).toBeDefined();
    expect(place?.tooltipText).toBe('koja / name-w');
  });

  test('the footer keeps the ticket link at the end of the place line', () => {
    const ticket: TicketFacts = {
      id: 'ME-1180',
      title: 'The ticket title',
      state: 'In Progress',
      url: 'https://linear.app/sqve/issue/ME-1180',
      parent: null,
    };

    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', title: 'Fixture 505', ticket })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    const [link] = clickablesWithText(footer, 'ME-1180');

    expect(link?.styles['flex_none']).toEqual([]);
    expect(link?.styles['truncate']).toBeUndefined();
  });

  test('the footer links line leads with the project name', () => {
    const ticket: TicketFacts = {
      id: 'ME-1180',
      title: 'The ticket title',
      state: 'In Progress',
      url: 'https://linear.app/sqve/issue/ME-1180',
      parent: null,
    };

    const pull = pullFacts({
      number: 505,
      headRefName: 'me-505-top',
      url: 'https://example.invalid/koja/pull/505',
    });

    const footer = selectedFooter(liveState, modelOf([rowModel({ id: 'w', ticket, pull })]), 'w');

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).toEqual([
      'name-w',
      '#505',
      '· Checks unknown',
      'koja',
      '·',
      'ME-1180',
    ]);
  });

  test('the footer need line names the PR the shown need comes from', () => {
    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', need: 'failing', needPull: 503 })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).toContain('Stack: #503 · CI failing');
  });

  test('the footer names the own PR status above a need from a lower stack PR', () => {
    const pull = pullFacts({
      number: 505,
      headRefName: 'me-505-top',
      url: 'https://example.invalid/koja/pull/505',
      checks: { kind: 'read', value: 'passing' },
    });

    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', pull, need: 'failing', needPull: 503 })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).toEqual([
      'name-w',
      '#505',
      '· Checks passing',
      'Stack: #503 · CI failing',
      'koja',
    ]);

    expect(textColorOf(footer, '· Checks passing')).toBe(themeColors.dim);
    expect(textColorOf(footer, 'Stack: #503 · CI failing')).toBe(themeColors.dim);
    expect(openedUrls(footer, '#505')).toEqual(['https://example.invalid/koja/pull/505']);
  });

  test('a need with no known PR draws no stack line', () => {
    const pull = pullFacts({
      number: 505,
      headRefName: 'me-505-top',
      checks: { kind: 'read', value: 'passing' },
    });

    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', pull, need: 'restack' })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).not.toContain('Restack needed');
  });

  test('a need raised by the own PR draws no stack line', () => {
    const pull = pullFacts({
      number: 505,
      headRefName: 'me-505-top',
      checks: { kind: 'read', value: 'failing' },
    });

    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', pull, need: 'failing', needPull: 505 })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    const texts = drawnTexts(footer);

    expect(texts).toContain('· CI failing');
    expect(texts.some((text) => text.startsWith('Stack:'))).toBe(false);
  });

  test('a restack need on the own PR keeps the stack line when the own status names another need', () => {
    const pull = pullFacts({
      number: 505,
      headRefName: 'me-505-top',
      checks: { kind: 'read', value: 'passing' },
    });

    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', pull, need: 'restack', needPull: 505 })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    const texts = drawnTexts(footer);

    expect(texts).toContain('· Checks passing');
    expect(texts).toContain('Stack: #505 · Restack needed');
  });

  test('a checked-out PR with no URL still names its own restack need', () => {
    const footer = selectedFooter(
      liveState,
      modelOf([
        rowModel({
          id: 'w',
          branch: 'me-11-eleven',
          stack: checkedOutStack({ branch: 'me-11-eleven', number: 11, url: null }),
          need: 'restack',
          needPull: 11,
        }),
      ]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).toContain('Stack: #11 · Restack needed');
  });

  test('a failed PR read draws the need line and the PR number in muted ink', () => {
    const pull = pullFacts({
      number: 505,
      headRefName: 'me-505-top',
      url: 'https://example.invalid/koja/pull/505',
    });

    const footer = selectedFooter(
      liveState,
      modelOf([
        rowModel({
          id: 'w',
          pull,
          need: 'failing',
          needPull: 503,
          failed: true,
        }),
      ]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(textColorOf(footer, 'Last known: #505')).toBe(themeColors.muted);
    expect(textColorOf(footer, '· Checks unknown')).toBe(themeColors.muted);
    expect(textColorOf(footer, 'Stack: Last known: #503 · CI failing')).toBe(themeColors.muted);
  });

  test('a failed PR read starts the footer line with the last known facts', () => {
    const pull = pullFacts({
      number: 505,
      headRefName: 'me-505-top',
      url: 'https://example.invalid/koja/pull/505',
    });

    const footer = selectedFooter(
      liveState,
      modelOf([rowModel({ id: 'w', pull, failed: true })]),
      'w',
    );

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).toEqual(['name-w', 'Last known: #505', '· Checks unknown', 'koja']);

    expect(textColorOf(footer, 'Last known: #505')).toBe(themeColors.muted);
  });

  test('a linked worktree with a PR and no ticket keeps the project on the links line', () => {
    const pull = pullFacts({
      number: 505,
      headRefName: 'me-505-top',
      checks: { kind: 'read', value: 'passing' },
    });

    const footer = selectedFooter(liveState, modelOf([rowModel({ id: 'w', pull })]), 'w');

    if (footer === null) {
      throw new Error('The selected space draws no footer.');
    }

    expect(drawnTexts(footer)).toEqual(['name-w', '#505', '· Checks passing', 'koja']);
  });
});

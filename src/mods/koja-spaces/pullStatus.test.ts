import { describe, expect, test } from 'bun:test';

import { pullFacts } from '../../../tests/pullFacts.ts';
import type { PullChecks } from '../../data/pullAnswer.ts';
import type { Pull } from '../../data/pulls.ts';
import { ownPullStatus } from './pullStatus.ts';

const pullWithChecks = (checks: PullChecks): Pull =>
  pullFacts({
    number: 505,
    headRefName: 'me-505-top',
    checks: { kind: 'read', value: checks },
  });

describe('ownPullStatus', () => {
  test("names the own pull's most blocking need before its checks", () => {
    const pull = pullFacts({
      number: 505,
      headRefName: 'me-505-top',
      checks: { kind: 'read', value: 'failing' },
      review: 'changesRequested',
    });

    expect(ownPullStatus(pull)).toBe('CI failing');
  });

  test('says the checks pass when the own pull has no need', () => {
    expect(ownPullStatus(pullWithChecks('passing'))).toBe('Checks passing');
  });

  test('says the checks run when the own pull has no need', () => {
    expect(ownPullStatus(pullWithChecks('running'))).toBe('Checks running');
  });

  test('says the own pull has no checks when it has none', () => {
    expect(ownPullStatus(pullWithChecks('none'))).toBe('No checks');
  });

  test('says the checks are unknown when they were not read', () => {
    expect(
      ownPullStatus(
        pullFacts({ number: 505, headRefName: 'me-505-top', checks: { kind: 'unread' } }),
      ),
    ).toBe('Checks unknown');
  });

  test('says the checks are unknown when the own PR facts are missing', () => {
    expect(ownPullStatus(null)).toBe('Checks unknown');
  });
});

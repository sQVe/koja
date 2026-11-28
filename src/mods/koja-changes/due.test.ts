import { describe, expect, test } from 'bun:test';

import { pick, seededRandom } from '../../../tests/seeded.ts';
import type { DueState, DueWorld, ReadRequest } from './due.ts';
import {
  afterScan,
  answersRequest,
  emptyDue,
  markDirty,
  pollMilliseconds,
  readDue,
  readRequest,
  skipDue,
  tickDue,
} from './due.ts';

const world = (changes: Partial<DueWorld> = {}): DueWorld => ({
  visible: true,
  shownAgain: false,
  loading: false,
  busy: false,
  now: 1000,
  ...changes,
});

const due = (changes: Partial<DueState> = {}): DueState => ({ ...emptyDue('a'), ...changes });

const asked = (changes: Partial<ReadRequest> = {}): ReadRequest => ({
  after: 901,
  urgent: false,
  allowHidden: false,
  ...changes,
});

describe('tickDue', () => {
  test('catches up when the window is shown again after an edit a watch could not report', () => {
    const state = tickDue(due({ dirtyAt: 500 }), world({ shownAgain: true }), true);

    expect(state.catchUp).toBe(true);
  });

  test('catches up when the window is shown again with no watch running', () => {
    const state = tickDue(due(), world({ shownAgain: true }), false);

    expect(state.catchUp).toBe(true);
  });

  test('catches nothing up when the window stayed shown', () => {
    const state = tickDue(due({ dirtyAt: 500 }), world(), true);

    expect(state.catchUp).toBe(false);
  });

  test('catches nothing up when a watch already runs and no edit is pending', () => {
    const state = tickDue(due(), world({ shownAgain: true }), true);

    expect(state.catchUp).toBe(false);
  });
});

describe('readDue', () => {
  test('reads nothing while the window is hidden', () => {
    expect(readDue(due({ pollAt: 1 }), world({ visible: false }))).toBe(false);
  });

  test('reads nothing during a load or a commit', () => {
    expect(readDue(due({ pollAt: 1 }), world({ loading: true }))).toBe(false);
    expect(readDue(due({ pollAt: 1 }), world({ busy: true }))).toBe(false);
  });

  test('reads at once when the window was shown again', () => {
    expect(readDue(due({ catchUp: true, pollAt: 9000 }), world())).toBe(true);
  });

  test('waits for the watch delay after an edit', () => {
    const state = due({ dirtyAt: 900, watchAt: 1500, pollAt: 9000 });

    expect(readDue(state, world({ now: 1400 }))).toBe(false);
    expect(readDue(state, world({ now: 1500 }))).toBe(true);
  });

  test('reads again once the poll time passes', () => {
    expect(readDue(due({ pollAt: 2000 }), world({ now: 1999 }))).toBe(false);
    expect(readDue(due({ pollAt: 2000 }), world({ now: 2000 }))).toBe(true);
  });
});

describe('readRequest', () => {
  test('a visit reads at once, even from a hidden window', () => {
    const { request } = readRequest(due(), 1000, true, false);

    expect(request).toEqual({ after: 1001, urgent: true, allowHidden: true });
  });

  test('a repeat read asks for a scan newer than the last one', () => {
    const { request } = readRequest(due({ lastStatus: 700 }), 1000, false, false);

    expect(request.after).toBe(701);
    expect(request.urgent).toBe(false);
  });

  test('a watch read asks for a scan newer than the edit it answers', () => {
    const { request } = readRequest(due({ dirtyAt: 901, lastStatus: 700 }), 1000, false, false);

    expect(request.after).toBe(901);
    expect(request.urgent).toBe(false);
    expect(request.allowHidden).toBe(false);
  });

  test('a forced read arms an edit so the scan it starts cannot answer it', () => {
    const { due: armed, request } = readRequest(due(), 1000, false, true);

    expect(armed.dirtyAt).toBe(1001);
    expect(request.after).toBe(1001);
    expect(request.urgent).toBe(true);
    expect(request.allowHidden).toBe(true);
  });

  test('a request clears the catch-up it used and waits a poll before the next read', () => {
    const { due: next } = readRequest(due({ catchUp: true }), 1000, false, false);

    expect(next.catchUp).toBe(false);
    expect(next.pollAt).toBe(11000);
    expect(next.watchAt).toBe(11000);
  });
});

describe('afterScan', () => {
  const timing = { started: 1200, pollAt: 11200, watchAt: 5200 };

  test('keeps the poll times the scan measured', () => {
    const next = afterScan(due({ dirtyAt: 900 }), timing, asked());

    expect(next.pollAt).toBe(11200);
    expect(next.watchAt).toBe(5200);
    expect(next.lastStatus).toBe(1200);
  });

  test('clears the edit a scan already saw', () => {
    const next = afterScan(due({ dirtyAt: 900 }), timing, asked());

    expect(next.dirtyAt).toBe(0);
  });

  test('keeps an edit that arrived after the scan started', () => {
    const next = afterScan(due({ dirtyAt: 1300 }), timing, asked({ after: 1301, urgent: true }));

    expect(next.dirtyAt).toBe(1300);
  });

  test('asks for another read when the scan started before the request', () => {
    const next = afterScan(due(), timing, asked({ after: 1300, urgent: true }));

    expect(next.catchUp).toBe(true);
  });

  test('asks for no second read when the scan answered the request', () => {
    const next = afterScan(due(), timing, asked({ urgent: true }));

    expect(next.catchUp).toBe(false);
  });

  test('keeps a catch-up raised while the scan was in flight', () => {
    const next = afterScan(due({ catchUp: true }), timing, asked({ urgent: true }));

    expect(next.catchUp).toBe(true);
  });
});

describe('answersRequest', () => {
  test('a scan that started before the request asked cannot answer it', () => {
    const timing = { started: 900, pollAt: 1900, watchAt: 900 };

    expect(answersRequest(timing, asked({ after: 901, urgent: true }))).toBe(false);
    expect(answersRequest(timing, asked({ after: 900, urgent: true }))).toBe(true);
  });

  test('a routine request takes any scan, however old', () => {
    const timing = { started: 900, pollAt: 1900, watchAt: 900 };

    expect(answersRequest(timing, asked({ after: 1000, urgent: false }))).toBe(true);
  });
});

describe('skipDue', () => {
  test('polls again later and forgets the edit and the catch-up', () => {
    const next = skipDue(due({ dirtyAt: 900, catchUp: true }), 1000);

    expect(next).toEqual({ ...emptyDue('a'), pollAt: 11000 });
  });
});

describe('markDirty', () => {
  test('marks the edit one tick ahead so a scan started now cannot see it', () => {
    expect(markDirty(due(), 1000).dirtyAt).toBe(1001);
  });
});

describe('a sequence of reads', () => {
  test('an edit made in a millisecond survives a scan that starts in it', () => {
    const random = seededRandom(20_260_213);

    for (let round = 0; round < 300; round += 1) {
      const now = Math.floor(random() * 5000);
      const lastStatus = random() < 0.5 ? null : Math.floor(random() * 5000);
      const editing = markDirty(due({ lastStatus }), now);
      const visiting = random() < 0.5;
      const force = random() < 0.5;
      const read = readRequest(editing, now, visiting, force);

      const next = afterScan(
        read.due,
        { started: now, pollAt: now + pollMilliseconds, watchAt: now },
        read.request,
      );

      expect(next.dirtyAt, `round ${round} lost the edit made at ${now}`).toBe(now + 1);

      if (read.request.urgent) {
        expect(next.catchUp, `round ${round} answered an urgent request with its own scan`).toBe(
          true,
        );
      }
    }
  });

  test('keeps an edit until a scan starts after it, or a skip clears it', () => {
    const random = seededRandom(20_260_214);

    for (let run = 0; run < 40; run += 1) {
      let state = emptyDue('a');
      let now = 1000;
      let editAt: number | null = null;

      for (let step = 0; step < 40; step += 1) {
        now += Math.floor(random() * 5);

        const action = pick(['edit', 'edit', 'read', 'read', 'scan', 'scan', 'skip'], random);

        if (action === 'edit') {
          state = markDirty(state, now);
          editAt = now;
        }

        if (action === 'read') {
          const read = readRequest(state, now, random() < 0.5, random() < 0.5);

          if (read.due.dirtyAt !== state.dirtyAt) {
            editAt = now;
          }

          state = read.due;
        }

        if (action === 'scan') {
          const started = now + Math.floor(random() * 3);

          state = afterScan(
            state,
            { started, pollAt: started + pollMilliseconds, watchAt: started },
            asked({ after: started }),
          );

          if (editAt !== null && started > editAt) {
            editAt = null;
          }
        }

        if (action === 'skip') {
          state = skipDue(state, now);
          editAt = null;
        }

        const expected = editAt === null ? 0 : editAt + 1;

        expect(state.dirtyAt, `run ${run} step ${step} kept the wrong edit`).toBe(expected);
      }
    }
  });
});

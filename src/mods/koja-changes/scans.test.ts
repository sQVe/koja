import { beforeEach, describe, expect, test } from 'bun:test';

import type { AsyncContext, Task } from 'gpui-kit';
import type { ExecResult } from 'herdr';

import { seededRandom } from '../../../tests/seeded.ts';
import type { ReadRequest } from './due.ts';
import type { RepoScan, ScanHost, ScanRead } from './scans.ts';
import { clearSharedScans, repoStatus } from './scans.ts';

interface Harness {
  host: ScanHost;
  context: AsyncContext;
  clock: { now: number };
  reads: number;
  peak: number;
  owners: unknown[];
  failSleep: boolean;
  settle: () => Promise<void>;
  block: boolean;
  pending: (() => void) | null;
  releaseAll: boolean;
  current: { value: boolean };
}

const request = (changes: Partial<ReadRequest> = {}): ReadRequest => ({
  after: 0,
  urgent: false,
  allowHidden: false,
  ...changes,
});

const ok = (stdout: string): ExecResult => ({ code: 0, stdout, stderr: '' });

const harness = (): Harness => {
  const clock = { now: 1000 };
  const current = { value: true };
  const records: { done: boolean }[] = [];
  const blocked: (() => void)[] = [];
  let inFlight = 0;

  const state: Harness = {
    clock,
    current,
    reads: 0,
    peak: 0,
    owners: [],
    failSleep: false,
    block: false,
    pending: null,
    releaseAll: false,
    settle: async () => undefined,
    context: null as unknown as AsyncContext,
    host: null as unknown as ScanHost,
  };

  const task = (body: (cx: AsyncContext) => Promise<void>): Task => {
    const record = { done: false };

    records.push(record);

    void body(state.context)
      .catch(() => undefined)
      .finally(() => {
        record.done = true;
      });

    return { is_done: () => record.done, cancel: () => undefined };
  };

  state.context = {
    notify: () => undefined,
    spawn: (body: (cx: AsyncContext) => unknown, options?: unknown) => {
      state.owners.push(options);

      return task(body as (cx: AsyncContext) => Promise<void>);
    },
    sleep: async () => {
      if (state.failSleep) {
        throw new Error('sleep refused');
      }

      await Promise.resolve();
    },
  } as unknown as AsyncContext;

  state.settle = async () => {
    let previous = -1;

    for (let round = 0; round < 100; round += 1) {
      for (let step = 0; step < 20; step += 1) {
        await Promise.resolve();
      }

      const progress = state.reads + records.filter((record) => record.done).length;

      if (progress === previous) {
        return;
      }

      previous = progress;
    }
  };

  state.host = {
    now: () => clock.now,
    visible: () => true,
    status: async () => {
      state.reads += 1;
      inFlight += 1;
      state.peak = Math.max(state.peak, inFlight);

      try {
        await Promise.resolve();

        if (!state.block || state.releaseAll) {
          return ok(' M a.ts\0');
        }

        return await new Promise<ExecResult>((resolve) => {
          blocked.push(() => {
            resolve(ok(' M a.ts\0'));
          });
        });
      } finally {
        inFlight -= 1;
      }
    },
  };

  state.pending = () => {
    state.releaseAll = true;

    const waiting = blocked.splice(0);

    for (const resolve of waiting) {
      resolve();
    }
  };

  return state;
};

const read = (h: Harness, changes: Partial<ScanRead> = {}): Promise<RepoScan | null> =>
  repoStatus({
    host: h.host,
    root: '/repo',
    on: null,
    request: request(),
    taskCx: h.context,
    isCurrent: () => true,
    ...changes,
  });

beforeEach(() => {
  clearSharedScans();
});

describe('repoStatus', () => {
  test('runs one status read and reports when to watch and poll next', async () => {
    const h = harness();

    const scan = await read(h, { request: request({ after: 900 }) });

    expect(h.reads).toBe(1);
    const status = scan?.kind === 'completed' ? scan.status : null;

    expect(status).toEqual(ok(' M a.ts\0'));
    expect(scan?.started).toBe(1000);
    expect(scan?.pollAt).toBe(11000);
    expect(scan?.watchAt).toBe(1000);
  });

  test('polls five scan lengths later, and no later than a minute', async () => {
    const h = harness();

    const slow = {
      ...h.host,
      status: async () => {
        h.reads += 1;
        h.clock.now += 4000;

        return ok('');
      },
    };

    const scan = await read(h, { host: slow });

    expect(scan?.pollAt).toBe(1000 + 4000 + 20000);
    expect(scan?.watchAt).toBe(1000 + 4000 + 20000);
  });

  test('caps the wait at a minute for a very slow scan', async () => {
    const h = harness();

    const slow = {
      ...h.host,
      status: async () => {
        h.reads += 1;
        h.clock.now += 60000;

        return ok('');
      },
    };

    const scan = await read(h, { host: slow });

    expect(scan?.pollAt).toBe(1000 + 60000 + 60000);
  });

  test('reuses a good scan newer than the request', async () => {
    const h = harness();

    await read(h, { request: request({ after: 900 }) });

    const again = await read(h, { request: request({ after: 900 }) });

    expect(h.reads).toBe(1);
    expect(again?.started).toBe(1000);
  });

  test('runs a new scan when the request is newer than the last one', async () => {
    const h = harness();

    await read(h, { request: request({ after: 900 }) });

    h.clock.now = 1200;

    await read(h, { request: request({ after: 1100, urgent: true }) });

    expect(h.reads).toBe(2);
  });

  test('runs a new scan once the poll time passes', async () => {
    const h = harness();

    await read(h, { request: request({ after: 900 }) });

    h.clock.now = 12000;

    await read(h, { request: request({ after: 900 }) });

    expect(h.reads).toBe(2);
  });

  test('a second panel joins the scan the first one runs', async () => {
    const h = harness();

    h.block = true;

    const first = read(h, { request: request({ urgent: true }) });

    await h.settle();

    expect(h.reads).toBe(1);

    const second = read(h, { request: request({ after: 500 }) });

    await h.settle();

    expect(h.reads).toBe(1);

    h.pending?.();

    await h.settle();

    const [a, b] = await Promise.all([first, second]);

    expect(h.reads).toBe(1);
    expect(a?.started).toBe(1000);
    expect(b?.started).toBe(1000);
  });

  test('a visit that arrives during a scan joins it instead of starting a second one', async () => {
    const h = harness();

    const host = {
      ...h.host,
      status: async () => {
        h.clock.now += 40;

        return h.host.status('/repo', null);
      },
    };

    h.block = true;

    const first = read(h, { host, request: request({ after: 900 }) });

    await h.settle();

    expect(h.reads).toBe(1);

    const visit = read(h, {
      host,
      request: request({ after: 1001, urgent: true, allowHidden: true }),
    });

    await h.settle();

    expect(h.reads).toBe(1);

    h.pending?.();

    await h.settle();

    const [joined, visited] = await Promise.all([first, visit]);

    expect(h.peak).toBe(1);
    expect(h.reads).toBe(2);
    expect(joined?.started).toBe(1000);
    expect(visited?.started).toBe(1040);
    expect(h.owners).toEqual([{ owner: null }, { owner: null }]);
  });

  test('starts no scan while the window is hidden, unless a visit asks for one', async () => {
    const h = harness();
    const hidden = { ...h.host, visible: () => false };

    const skipped = await read(h, { host: hidden, request: request({ after: 1 }) });

    expect(skipped).toBeNull();
    expect(h.reads).toBe(0);

    const visited = await read(h, {
      host: hidden,
      request: request({ after: 1, urgent: true, allowHidden: true }),
    });

    expect(h.reads).toBe(1);
    expect(visited?.started).toBe(1000);
  });

  test('runs no git when the window hides before the task starts', async () => {
    const h = harness();
    let visible = true;
    const host = { ...h.host, visible: () => visible };

    const pendingRead = read(h, { host, request: request({ after: 900 }) });

    visible = false;

    const scan = await pendingRead;

    expect(scan).toBeNull();
    expect(h.reads).toBe(0);
  });

  test('a failed scan is not reused', async () => {
    const h = harness();

    const failing = {
      ...h.host,
      status: async (): Promise<ExecResult> => {
        h.reads += 1;

        return { code: 128, stdout: '', stderr: 'no' };
      },
    };

    await read(h, { host: failing, request: request({ after: 900 }) });

    h.clock.now = 1200;

    await read(h, { host: failing, request: request({ after: 900 }) });

    expect(h.reads).toBe(2);
  });

  test('keeps the error of a status call that throws', async () => {
    const h = harness();

    const failing = {
      ...h.host,
      status: async (): Promise<ExecResult> => {
        throw new Error('exec refused');
      },
    };

    const scan = await read(h, { host: failing });

    const error = scan?.kind === 'failed' ? String(scan.error) : null;

    expect(scan?.kind).toBe('failed');
    expect(error).toBe('Error: exec refused');
  });

  test('returns null and runs no change read when the folder changed after the identity read', async () => {
    const h = harness();

    const scan = await read(h, {
      request: request({ after: 900 }),
      isCurrent: () => false,
    });

    expect(scan).toBeNull();
    expect(h.reads).toBe(0);
  });

  test('reports no scan once the panel has left the folder', async () => {
    const h = harness();

    h.block = true;

    const pendingRead = read(h, { isCurrent: () => h.current.value });

    await h.settle();

    h.current.value = false;
    h.pending?.();

    await h.settle();

    expect(await pendingRead).toBeNull();
  });

  test('reports a task that fails before it starts instead of starting another', async () => {
    const h = harness();

    h.failSleep = true;

    const scan = read(h, { request: request({ after: 900 }) });
    let refusal: unknown = null;

    try {
      await scan;
    } catch (error) {
      refusal = error;
    }

    expect(String(refusal)).toBe('Error: sleep refused');
    expect(h.reads).toBe(0);
    expect(h.owners).toHaveLength(1);
  });

  test('never runs two status reads at once for one repository', async () => {
    const random = seededRandom(20_260_214);

    for (let round = 0; round < 25; round += 1) {
      clearSharedScans();

      const h = harness();

      h.block = true;

      const later = Array.from({ length: Math.floor(random() * 4) }, () =>
        request({
          after: Math.floor(random() * 2000),
          urgent: random() < 0.5,
          allowHidden: random() < 0.5,
        }),
      );

      const first = read(h, { request: request({ after: Math.floor(random() * 2000) }) });

      await h.settle();

      expect(h.reads, `round ${round} ran no status read before the panels arrived`).toBe(1);

      const joined = later.map((panel) => read(h, { request: panel }));

      await h.settle();

      h.pending?.();

      await h.settle();

      const scans = await Promise.all([first, ...joined]);

      expect(h.peak, `round ${round} ran two status reads at once`).toBe(1);

      expect(
        scans.every((scan) => scan !== null),
        `round ${round} lost a panel's scan`,
      ).toBe(true);
    }
  });
});

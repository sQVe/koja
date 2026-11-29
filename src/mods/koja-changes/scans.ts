import type { AsyncContext, Task } from 'gpui-kit';
import type { ExecResult } from 'herdr';

import type { ReadRequest, ScanTiming } from './due.ts';
import { answersRequest, pollMilliseconds } from './due.ts';

export type RepoScan = (
  | { kind: 'completed'; status: ExecResult }
  | { kind: 'failed'; error: Error }
) &
  ScanTiming;

export interface ScanHost {
  now: () => number;
  visible: () => boolean;
  status: (root: string, on: string | null) => Promise<ExecResult>;
}

export interface ScanRead {
  host: ScanHost;
  root: string;
  on: string | null;
  request: ReadRequest;
  taskCx: AsyncContext;
  isCurrent: () => boolean;
}

interface ScanProgress {
  started: number | null;
  status: ExecResult | null;
  error: unknown;
  failed: boolean;
  watchAt: number | null;
  pollAt: number | null;
}

interface ScanEntry {
  task: Task;
  timing: ScanProgress;
  settled: Promise<void>;
}

interface ScanScope {
  host: ScanHost;
  key: string;
  root: string;
  on: string | null;
  taskCx: AsyncContext;
}

const scans = new Map<string, ScanEntry>();

export const clearSharedScans = (): void => {
  scans.clear();
};

// Lets both listeners of one watch batch join before Git starts.
const sleepMilliseconds = 25;

const slowScanMilliseconds = 500;

const maximumPollMilliseconds = 60000;

const slowScanFactor = 5;

const scanKey = (root: string, on: string | null): string => JSON.stringify([on, root]);

const failureOf = (error: unknown): Error => {
  if (error instanceof Error) {
    return error;
  }

  if (typeof error === 'string') {
    return new Error(error);
  }

  return new Error('the scan task failed');
};

const isPending = (scan: ScanEntry): boolean => scan.timing.pollAt === null && !scan.task.is_done();

const reusable = (scan: ScanEntry | null, request: ReadRequest, now: number): boolean => {
  if (scan === null) {
    return false;
  }

  const { status, started, watchAt, pollAt } = scan.timing;

  if (status?.code !== 0 || pollAt === null || now >= pollAt) {
    return false;
  }

  if ((started ?? 0) >= request.after) {
    return true;
  }

  return !request.urgent && now < (watchAt ?? 0);
};

// A scan already in flight is joined, never replaced, so one repository runs one status at a time.
const canStart = (scan: ScanEntry | null): boolean => scan === null || !isPending(scan);

const prune = (now: number): void => {
  for (const [key, scan] of scans) {
    const { pollAt } = scan.timing;
    const expired = pollAt !== null && pollAt <= now;
    const abandoned = pollAt === null && scan.task.is_done();

    if (expired || abandoned) {
      scans.delete(key);
    }
  }
};

const finishTiming = (timing: ScanProgress, host: ScanHost): void => {
  const finished = host.now();
  const duration = finished - (timing.started ?? finished);

  const slow = duration >= slowScanMilliseconds;
  const delay = slow ? Math.min(maximumPollMilliseconds, slowScanFactor * duration) : 0;

  timing.watchAt = finished + delay;
  timing.pollAt = finished + Math.max(pollMilliseconds, delay);
};

// Records the status read and the timing it implies. A status failure is part of the scan's result,
// while a failure of the task itself reaches the read.
const measure = async (scope: ScanScope, timing: ScanProgress): Promise<void> => {
  try {
    timing.status = await scope.host.status(scope.root, scope.on);
  } catch (error) {
    timing.error = error;
  } finally {
    finishTiming(timing, scope.host);

    if (timing.status?.code !== 0 && scans.get(scope.key)?.timing === timing) {
      scans.delete(scope.key);
    }
  }
};

const startScan = (scope: ScanScope, request: ReadRequest): ScanEntry => {
  const timing: ScanProgress = {
    started: null,
    status: null,
    error: null,
    failed: false,
    watchAt: null,
    pollAt: null,
  };

  let settle!: () => void;

  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });

  // The scan belongs to the cache, not to the panel that started it: a joining panel must still be
  // woken when the starter closes, so the task outlives every view.
  const task = scope.taskCx.spawn(
    async (scanCx) => {
      try {
        await scanCx.sleep(sleepMilliseconds);

        if (request.allowHidden || scope.host.visible()) {
          timing.started = scope.host.now();

          await measure(scope, timing);
        }
      } catch (error) {
        timing.error = error;
        timing.failed = true;
      } finally {
        settle();
      }
    },
    { owner: null },
  );

  return { task, timing, settled };
};

const finishedScan = (scan: ScanEntry): RepoScan | null => {
  const { started, status, error, watchAt, pollAt } = scan.timing;

  if (started === null || watchAt === null || pollAt === null) {
    return null;
  }

  const timing: ScanTiming = { started, pollAt, watchAt };

  if (status === null) {
    return { kind: 'failed', error: failureOf(error), ...timing };
  }

  return { kind: 'completed', status, ...timing };
};

const chooseScan = (scope: ScanScope, request: ReadRequest, now: number): ScanEntry | null => {
  const existing = scans.get(scope.key) ?? null;

  if (reusable(existing, request, now) || !canStart(existing)) {
    return existing;
  }

  if (!request.allowHidden && !scope.host.visible()) {
    return null;
  }

  const scan = startScan(scope, request);

  scans.set(scope.key, scan);

  return scan;
};

// A panel waits for the copy that started the scan, which another panel may own. It waits on the
// task's own end rather than polling, so a scan that never ends costs no turns.
const waitForScan = async (scan: ScanEntry, isCurrent: () => boolean): Promise<boolean> => {
  await scan.settled;

  return isCurrent();
};

// A read joins the scan in flight. When that scan cannot answer the request, the read runs one more
// scan after it settles, so an urgent read never settles for a result older than its own cutoff.
// The follow-up starts after the first scan ends, so one repository still runs one status at a time.
const readScan = async (
  scope: ScanScope,
  read: ScanRead,
  followedUp: boolean,
): Promise<RepoScan | null> => {
  prune(read.host.now());

  if (!read.isCurrent()) {
    return null;
  }

  const scan = chooseScan(scope, read.request, read.host.now());

  if (scan === null) {
    return null;
  }

  const settled = await waitForScan(scan, read.isCurrent);

  if (!settled) {
    return null;
  }

  // A scan that ends without a measurement leaves nothing to wait for, so this drops the entry
  // rather than joining it again. A task that failed reports its error instead.
  if (scan.timing.pollAt === null) {
    if (scans.get(scope.key) === scan) {
      scans.delete(scope.key);
    }

    if (scan.timing.failed) {
      throw failureOf(scan.timing.error);
    }

    if (followedUp) {
      return null;
    }

    return readScan(scope, read, true);
  }

  const finished = finishedScan(scan);

  if (finished === null) {
    throw new Error('the scan ended without a full measurement');
  }

  if (followedUp || answersRequest(finished, read.request)) {
    return finished;
  }

  // The joined scan started before this read asked, so its result, and any failure in it, cannot
  // answer the read. The follow-up starts its own scan, because a finished entry that misses the
  // cutoff is not reusable, and the entry stays cached for the panels it can still answer.
  return readScan(scope, read, true);
};

export const repoStatus = (read: ScanRead): Promise<RepoScan | null> =>
  readScan(
    {
      host: read.host,
      key: scanKey(read.root, read.on),
      root: read.root,
      on: read.on,
      taskCx: read.taskCx,
    },
    read,
    false,
  );

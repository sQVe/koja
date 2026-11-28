export interface DueState {
  key: string;
  dirtyAt: number;
  catchUp: boolean;
  pollAt: number;
  watchAt: number;
  lastStatus: number | null;
}

export interface DueWorld {
  visible: boolean;
  shownAgain: boolean;
  loading: boolean;
  busy: boolean;
  now: number;
}

export interface ReadRequest {
  after: number;
  urgent: boolean;
  allowHidden: boolean;
}

export interface ScanTiming {
  started: number;
  pollAt: number;
  watchAt: number;
}

export const pollMilliseconds = 10000;

// An edit stamp and a visit threshold sit one millisecond after the moment they are made, so a scan
// that starts in that same millisecond counts as not having seen them.
const nextMillisecond = (now: number): number => now + 1;

export const emptyDue = (key: string): DueState => ({
  key,
  dirtyAt: 0,
  catchUp: false,
  pollAt: 0,
  watchAt: 0,
  lastStatus: null,
});

export const tickDue = (due: DueState, world: DueWorld, watched: boolean): DueState => {
  const missed = due.dirtyAt > 0 || !watched;
  const catchingUp = world.shownAgain && missed;

  return catchingUp ? { ...due, catchUp: true } : due;
};

export const readDue = (due: DueState, world: DueWorld): boolean => {
  if (!world.visible || world.loading || world.busy) {
    return false;
  }

  if (due.catchUp) {
    return true;
  }

  if (due.dirtyAt > 0 && world.now >= due.watchAt) {
    return true;
  }

  return world.now >= due.pollAt;
};

export const markDirty = (due: DueState, now: number): DueState => ({
  ...due,
  dirtyAt: nextMillisecond(now),
});

export const readRequest = (
  due: DueState,
  now: number,
  visiting: boolean,
  force: boolean,
): { due: DueState; request: ReadRequest } => {
  const catchingUp = due.catchUp && due.dirtyAt === 0;
  const armed = force || catchingUp ? markDirty(due, now) : due;
  const readsHidden = force || visiting;
  const unseenEdit = armed.dirtyAt > 0;

  const statusAfter = (armed.lastStatus ?? -1) + 1;
  const editAfter = unseenEdit ? armed.dirtyAt : statusAfter;
  const after = visiting ? nextMillisecond(now) : editAfter;

  const request: ReadRequest = {
    after,
    urgent: readsHidden || armed.catchUp,
    allowHidden: readsHidden,
  };

  return {
    due: {
      ...armed,
      catchUp: false,
      pollAt: now + pollMilliseconds,
      watchAt: now + pollMilliseconds,
    },
    request,
  };
};

// Only an urgent request cares about its cutoff. A routine read takes the newest scan there is.
export const answersRequest = (scan: ScanTiming, request: ReadRequest): boolean =>
  !request.urgent || scan.started >= request.after;

export const afterScan = (due: DueState, scan: ScanTiming, request: ReadRequest): DueState => {
  const unanswered = !answersRequest(scan, request);
  const dirtyAt = due.dirtyAt > scan.started ? due.dirtyAt : 0;

  return {
    ...due,
    lastStatus: scan.started,
    pollAt: scan.pollAt,
    watchAt: scan.watchAt,
    dirtyAt,
    catchUp: due.catchUp || unanswered,
  };
};

export const skipDue = (due: DueState, now: number): DueState => ({
  ...due,
  catchUp: false,
  dirtyAt: 0,
  pollAt: now + pollMilliseconds,
});

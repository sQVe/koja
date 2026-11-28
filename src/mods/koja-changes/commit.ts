export interface CommitRequest {
  message: string;
  busy: boolean;
  loading: boolean;
  contextCurrent: boolean;
  stale: boolean;
}

// What a read left behind: a published result, no scan at all, a result the catch-up read answers,
// or an end without a result.
export type ScanOutcome = 'published' | 'skipped' | 'deferred' | 'ended';

export type QueuedCommit = 'dispatch' | 'keep' | 'drop';

export const hasText = (text: string): boolean => text.trim() !== '';

const isIdle = (request: CommitRequest): boolean => !request.busy && !request.loading;

const isReady = (request: CommitRequest): boolean =>
  isIdle(request) && request.contextCurrent && !request.stale;

export const canCommit = (request: CommitRequest): boolean =>
  hasText(request.message) && isReady(request);

// A read in flight can settle the message's eligibility; it cannot change which repository the pane shows.
export const canQueueCommit = (request: CommitRequest): boolean =>
  hasText(request.message) && request.contextCurrent;

// A deferred read has a catch-up read that dispatches the queue. A read that ended without a result
// has none, so its queue must not reach a later poll or retry.
export const queuedCommitAfterRead = (outcome: ScanOutcome): QueuedCommit => {
  if (outcome === 'published' || outcome === 'skipped') {
    return 'dispatch';
  }

  if (outcome === 'deferred') {
    return 'keep';
  }

  return 'drop';
};

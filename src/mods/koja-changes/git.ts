import type { ExecResult } from 'herdr';

import type { RunCommand } from '../../data/gitIdentity.ts';
import { readGitIdentity } from '../../data/gitIdentity.ts';
import type { ChangeFile } from './status.ts';
import { mergeNumstat, parseStatus } from './status.ts';

export interface ChangesSnapshot {
  root: string;
  on: string | null;
  diffAgainstHead: boolean;
  files: ChangeFile[];
  limited: boolean;
}

export type ReadOutcome = { snapshot: ChangesSnapshot } | { failure: string };

export type Repository =
  | { kind: 'root'; root: string }
  | { kind: 'missing' }
  | { kind: 'failed'; error: string };

export const readFlags = [
  '--no-optional-locks',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'diff.autoRefreshIndex=false',
];

const statusArguments = ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'];

const headCountArguments = ['diff', 'HEAD', '--numstat', '-z', '--no-renames'];

const stagedCountArguments = ['diff', '--cached', '--numstat', '-z', '--no-renames'];

const unstagedCountArguments = ['diff', '--numstat', '-z', '--no-renames'];

const fileLimit = 1000;

export const readRepository = async (
  run: RunCommand,
  cwd: string,
  on: string | null,
): Promise<Repository> => {
  const identity = await readGitIdentity(run, on, cwd);

  if (identity.kind === 'failed') {
    return { kind: 'failed', error: identity.error };
  }

  if (identity.kind === 'none' || identity.kind === 'bare') {
    return { kind: 'missing' };
  }

  return { kind: 'root', root: identity.worktree.top };
};

const readGit =
  (run: RunCommand, root: string, on: string | null) =>
  (args: string[]): Promise<ExecResult> =>
    run('git', [...readFlags, ...args], { cwd: root, on });

export const statusCommand = (
  run: RunCommand,
  root: string,
  on: string | null,
): Promise<ExecResult> => readGit(run, root, on)(statusArguments);

const readCount = async (
  git: (args: string[]) => Promise<ExecResult>,
  args: string[],
): Promise<string> => {
  const result = await git(args);

  if (result.code !== 0) {
    throw new Error(result.stderr);
  }

  return result.stdout;
};

const countOutputs = async (
  git: (args: string[]) => Promise<ExecResult>,
  diffAgainstHead: boolean,
): Promise<string[]> => {
  if (diffAgainstHead) {
    const head = await readCount(git, headCountArguments);

    return [head];
  }

  const staged = await readCount(git, stagedCountArguments);
  const unstaged = await readCount(git, unstagedCountArguments);

  return [staged, unstaged];
};

export const changeSnapshot = async (
  run: RunCommand,
  root: string,
  on: string | null,
  statusText: string,
): Promise<ChangesSnapshot> => {
  const git = readGit(run, root, on);

  const entries = parseStatus(statusText);
  const shown = entries.slice(0, fileLimit);
  const tracked = shown.some((entry) => !entry.fresh);
  const head = tracked ? await git(['rev-parse', '--verify', 'HEAD']) : null;
  const diffAgainstHead = head?.code === 0;
  const outputs = tracked ? await countOutputs(git, diffAgainstHead) : [];

  return {
    root,
    on,
    diffAgainstHead,
    files: mergeNumstat(shown, outputs),
    limited: entries.length > fileLimit,
  };
};

export const commitAll = async (
  run: RunCommand,
  root: string,
  on: string | null,
  message: string,
): Promise<void> => {
  const add = await run('git', ['add', '-A'], { cwd: root, on });

  if (add.code !== 0) {
    throw new Error((add.stderr || add.stdout).trim());
  }

  const commit = await run('git', ['commit', '-m', message], { cwd: root, on });

  if (commit.code !== 0) {
    throw new Error((commit.stderr || commit.stdout).trim());
  }
};

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { withoutGitEnvironment } from './gitEnvironment.ts';

interface RunResult {
  exitCode: number;
  stderr: string;
  stdout: string;
}

interface EnclosingSnapshot {
  config: Buffer;
  head: Buffer;
}

type EntrySnapshot =
  | { kind: 'file'; bytes: Buffer }
  | { kind: 'link'; target: string }
  | { kind: 'directory'; files: Record<string, Buffer> };

const checkout = resolve(import.meta.dir, '..');
const script = join(checkout, 'scripts', 'sandbox-fixture-repo');
const url = 'https://example.invalid/qa/fixture.git';

let root: string;
let enclosing: string;
let fixture: string;

const environmentFor = (overrides: Record<string, string> = {}): Record<string, string> => ({
  ...withoutGitEnvironment(Bun.env),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  ...overrides,
});

const run = async (
  program: string[],
  overrides: Record<string, string> = {},
  cwd = checkout,
): Promise<RunResult> => {
  const child = Bun.spawn(program, {
    cwd,
    env: environmentFor(overrides),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { exitCode, stderr, stdout };
};

const runFixture = (
  argv: string[],
  overrides: Record<string, string> = {},
  cwd = checkout,
): Promise<RunResult> => run(['bash', script, ...argv], overrides, cwd);

const runGit = (argv: string[]): Promise<RunResult> => run(['git', ...argv]);

const fixtureGit = (): string => join(fixture, '.git');

const enclosingGit = (): string => join(enclosing, '.git');

const realGitPath = (): string => {
  const path = Bun.which('git');

  if (path === null) {
    throw new Error('git is not on PATH');
  }

  return path;
};

const pathWith = (folder: string): string => `${folder}:${Bun.env['PATH'] ?? ''}`;

const writeGitShim = async (body: string, preamble = ''): Promise<string> => {
  const folder = join(root, 'shim');
  const path = join(folder, 'git');

  const source = [
    '#!/bin/sh',
    preamble,
    'if [ "$1" = init ]; then',
    body,
    'fi',
    `exec '${realGitPath()}' "$@"`,
    '',
  ].join('\n');

  await mkdir(folder, { recursive: true });
  await writeFile(path, source, { mode: 0o755 });
  await chmod(path, 0o755);

  return folder;
};

const snapshotEnclosing = async (): Promise<EnclosingSnapshot> => ({
  config: await readFile(join(enclosingGit(), 'config')),
  head: await readFile(join(enclosingGit(), 'HEAD')),
});

const expectEnclosingUnchanged = async (snapshot: EnclosingSnapshot): Promise<void> => {
  expect(Buffer.compare(await readFile(join(enclosingGit(), 'config')), snapshot.config)).toBe(0);
  expect(Buffer.compare(await readFile(join(enclosingGit(), 'HEAD')), snapshot.head)).toBe(0);

  const index = await runGit(['--git-dir', enclosingGit(), 'ls-files']);

  expect(index.exitCode).toBe(0);
  expect(index.stdout).toBe('');
};

const configIn = (gitDirectory: string, key: string): Promise<RunResult> =>
  runGit(['config', '--file', join(gitDirectory, 'config'), '--get', key]);

const snapshotEntry = async (path: string): Promise<EntrySnapshot> => {
  const entry = await lstat(path);

  if (entry.isSymbolicLink()) {
    return { kind: 'link', target: await readlink(path) };
  }

  if (entry.isDirectory()) {
    const files: Record<string, Buffer> = {};

    for (const name of await readdir(path)) {
      const childPath = join(path, name);
      const child = await lstat(childPath);

      if (!child.isFile()) {
        throw new Error(`${childPath} is not a regular file`);
      }

      files[name] = await readFile(childPath);
    }

    return { kind: 'directory', files };
  }

  return { kind: 'file', bytes: await readFile(path) };
};

const expectEntryUnchanged = async (path: string, snapshot: EntrySnapshot): Promise<void> => {
  const entry = await lstat(path);

  if (snapshot.kind === 'link') {
    expect(entry.isSymbolicLink()).toBe(true);
    expect(await readlink(path)).toBe(snapshot.target);

    return;
  }

  if (snapshot.kind === 'directory') {
    expect(entry.isDirectory()).toBe(true);

    const names = (await readdir(path)).toSorted();
    const expectedNames = Object.keys(snapshot.files).toSorted();

    expect(names).toEqual(expectedNames);

    for (const [name, bytes] of Object.entries(snapshot.files)) {
      const childPath = join(path, name);
      const child = await lstat(childPath);

      expect(child.isFile()).toBe(true);
      expect(Buffer.compare(await readFile(childPath), bytes)).toBe(0);
    }

    return;
  }

  expect(entry.isFile()).toBe(true);
  expect(Buffer.compare(await readFile(path), snapshot.bytes)).toBe(0);
};

const expectFixtureRepository = async (): Promise<void> => {
  const entry = await lstat(fixtureGit());

  expect(entry.isDirectory()).toBe(true);
  expect((await configIn(fixtureGit(), 'user.name')).stdout.trim()).toBe('QA Fixture');
  expect((await configIn(fixtureGit(), 'user.email')).stdout.trim()).toBe('qa@example.invalid');
  expect((await configIn(fixtureGit(), 'commit.gpgsign')).stdout.trim()).toBe('false');
  expect((await configIn(fixtureGit(), 'remote.origin.url')).stdout.trim()).toBe(url);

  const branch = await runGit(['--git-dir', fixtureGit(), 'symbolic-ref', '--short', 'HEAD']);

  expect(branch.stdout.trim()).toBe('fixture-branch');
};

const preInitShapes: [string, () => Promise<void>][] = [
  [
    'a gitfile pointing at the enclosing repository',
    async () => {
      await mkdir(fixture, { recursive: true });
      await writeFile(fixtureGit(), `gitdir: ${enclosingGit()}\n`);
    },
  ],
  [
    'a symlink to the enclosing repository',
    async () => {
      await mkdir(fixture, { recursive: true });
      await symlink(enclosingGit(), fixtureGit());
    },
  ],
  [
    'a plain directory holding a commondir file',
    async () => {
      await mkdir(fixtureGit(), { recursive: true });
      await writeFile(join(fixtureGit(), 'commondir'), `${enclosingGit()}\n`);
      await writeFile(join(fixtureGit(), 'HEAD'), 'ref: refs/heads/main\n');
    },
  ],
  [
    'a dangling symlink',
    async () => {
      await mkdir(fixture, { recursive: true });
      await symlink(join(root, 'missing-target'), fixtureGit());
    },
  ],
];

const usageRows: [string, (folder: string) => string[]][] = [
  ['the branch is missing', (folder) => [folder]],
  ['four arguments are given', (folder) => [folder, 'fixture-branch', url, 'extra']],
  ['the folder is empty', () => ['', 'fixture-branch']],
  ['the branch is empty', (folder) => [folder, '']],
];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'koja-fixture-repo-'));
  enclosing = join(root, 'enclosing');
  fixture = join(enclosing, 'fixture');

  await mkdir(enclosing);

  const initialized = await runGit(['init', '-q', enclosing]);

  if (initialized.exitCode !== 0) {
    throw new Error(`git init failed: ${initialized.stderr}`);
  }
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('scripts/sandbox-fixture-repo', () => {
  test('creates its own repository inside an enclosing one', async () => {
    const snapshot = await snapshotEnclosing();
    const result = await runFixture([fixture, 'fixture-branch', url]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');

    await expectFixtureRepository();
    await expectEnclosingUnchanged(snapshot);
  });

  test('keeps the local Git variables of the caller from redirecting it', async () => {
    const snapshot = await snapshotEnclosing();

    const result = await runFixture([fixture, 'fixture-branch', url], {
      GIT_DIR: enclosingGit(),
      GIT_WORK_TREE: enclosing,
      GIT_COMMON_DIR: enclosingGit(),
      GIT_INDEX_FILE: join(enclosingGit(), 'index'),
    });

    expect(result.exitCode).toBe(0);

    await expectFixtureRepository();
    await expectEnclosingUnchanged(snapshot);
  });

  test('configures the physical repository when the folder path holds a symlink and ..', async () => {
    const physical = join(root, 'physical');
    const inner = join(physical, 'inner');
    const lexical = join(root, 'lexical');
    const lexicalFixture = join(lexical, 'fixture');
    const physicalFixture = join(physical, 'fixture');

    await mkdir(inner, { recursive: true });
    await mkdir(lexicalFixture, { recursive: true });
    await symlink(inner, join(lexical, 'link'));

    expect((await runGit(['init', '-q', lexicalFixture])).exitCode).toBe(0);

    expect((await runGit(['-C', lexicalFixture, 'config', 'user.name', 'Owner'])).exitCode).toBe(0);

    const lexicalBranch = await runGit(['-C', lexicalFixture, 'symbolic-ref', '--short', 'HEAD']);

    const result = await runFixture([`${join(lexical, 'link')}/../fixture`, 'fixture-branch', url]);

    expect(result.exitCode).toBe(0);

    const physicalGit = join(physicalFixture, '.git');

    const physicalHead = await runGit([
      '--git-dir',
      physicalGit,
      'symbolic-ref',
      '--short',
      'HEAD',
    ]);

    expect((await configIn(physicalGit, 'user.name')).stdout.trim()).toBe('QA Fixture');
    expect((await configIn(physicalGit, 'remote.origin.url')).stdout.trim()).toBe(url);
    expect(physicalHead.stdout.trim()).toBe('fixture-branch');

    const lexicalGit = join(lexicalFixture, '.git');
    const lexicalHead = await runGit(['-C', lexicalFixture, 'symbolic-ref', '--short', 'HEAD']);

    expect((await configIn(lexicalGit, 'user.name')).stdout.trim()).toBe('Owner');
    expect((await configIn(lexicalGit, 'remote.origin.url')).exitCode).toBe(1);
    expect(lexicalHead.stdout).toBe(lexicalBranch.stdout);
  });

  test.each(preInitShapes)('refuses a folder whose .git is %s', async (_shape, prepare) => {
    await prepare();

    const entry = await snapshotEntry(fixtureGit());
    const snapshot = await snapshotEnclosing();
    const result = await runFixture([fixture, 'fixture-branch', url]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(await realpath(fixture));

    await expectEntryUnchanged(fixtureGit(), entry);
    await expectEnclosingUnchanged(snapshot);
  });

  test('creates its own repository without an origin', async () => {
    const result = await runFixture([fixture, 'fixture-branch']);

    expect(result.exitCode).toBe(0);
    expect((await configIn(fixtureGit(), 'remote.origin.url')).exitCode).toBe(1);
  });

  test('keeps a trailing newline in the folder name', async () => {
    const odd = join(enclosing, 'odd\n');
    const result = await runFixture([odd, 'fixture-branch']);

    expect(result.exitCode).toBe(0);
    expect(existsSync(join(odd, '.git'))).toBe(true);
    expect(existsSync(join(enclosing, 'odd'))).toBe(false);
  });

  test('refuses an invalid branch name before creating anything', async () => {
    const snapshot = await snapshotEnclosing();
    const result = await runFixture([fixture, 'feature..x', url]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('feature..x');
    expect(existsSync(fixture)).toBe(false);

    await expectEnclosingUnchanged(snapshot);
  });

  test('refuses a checkout history branch name before creating anything', async () => {
    const history = join(root, 'history');

    await mkdir(history);

    expect((await runGit(['init', '-q', '-b', 'main', '--template=', history])).exitCode).toBe(0);

    expect(
      (
        await runGit([
          '-C',
          history,
          '-c',
          'user.name=Fixture',
          '-c',
          'user.email=fixture@example.invalid',
          '-c',
          'commit.gpgsign=false',
          'commit',
          '-q',
          '--allow-empty',
          '-m',
          'First',
        ])
      ).exitCode,
    ).toBe(0);

    expect((await runGit(['-C', history, 'checkout', '-q', '-b', 'second'])).exitCode).toBe(0);
    expect((await runGit(['-C', history, 'checkout', '-q', '-b', 'third'])).exitCode).toBe(0);

    const snapshot = await snapshotEnclosing();
    const result = await runFixture([fixture, '@{-1}', url], {}, history);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('@{-1}');
    expect(existsSync(fixture)).toBe(false);

    await expectEnclosingUnchanged(snapshot);
  });

  test('refuses a folder whose git init creates no .git', async () => {
    const shim = await writeGitShim('exit 0');
    const snapshot = await snapshotEnclosing();

    const result = await runFixture([fixture, 'fixture-branch', url], {
      PATH: pathWith(shim),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(await realpath(fixture));

    await expectEnclosingUnchanged(snapshot);
  });

  test('refuses a folder whose git init leaves a .git symlink', async () => {
    const shim = await writeGitShim(
      [`ln -s '${enclosingGit()}' '${fixtureGit()}'`, 'exit 0'].join('\n'),
    );

    const snapshot = await snapshotEnclosing();

    const result = await runFixture([fixture, 'fixture-branch', url], {
      PATH: pathWith(shim),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(await realpath(fixture));

    await expectEnclosingUnchanged(snapshot);
  });

  test('refuses a folder whose .git uses the enclosing common directory', async () => {
    const shim = await writeGitShim(
      [
        `'${realGitPath()}' "$@"`,
        `printf '%s\\n' '${enclosingGit()}' > '${fixtureGit()}/commondir'`,
        'exit 0',
      ].join('\n'),
    );

    const snapshot = await snapshotEnclosing();

    const result = await runFixture([fixture, 'fixture-branch', url], {
      PATH: pathWith(shim),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(await realpath(enclosingGit()));

    await expectEnclosingUnchanged(snapshot);
  });

  test('fails when git cannot list the local environment variables', async () => {
    const shim = await writeGitShim(
      'exit 1',
      'if [ "$1" = rev-parse ] && [ "$2" = --local-env-vars ]; then exit 3; fi',
    );

    const snapshot = await snapshotEnclosing();

    const result = await runFixture([fixture, 'fixture-branch', url], {
      PATH: pathWith(shim),
    });

    expect(result.exitCode).toBe(3);
    expect(existsSync(fixture)).toBe(false);

    await expectEnclosingUnchanged(snapshot);
  });

  test.each(usageRows)('exits 2 with the usage line when %s', async (_case, argv) => {
    const snapshot = await snapshotEnclosing();
    const result = await runFixture(argv(fixture));

    expect(result.exitCode).toBe(2);
    expect(result.stderr).not.toBe('');

    expect(existsSync(fixture)).toBe(false);
    expect(readdirSync(root)).toEqual(['enclosing']);

    await expectEnclosingUnchanged(snapshot);
  });
});

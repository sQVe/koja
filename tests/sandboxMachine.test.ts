import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import type { Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { spawn } from 'bun';
import type { Subprocess } from 'bun';

import { withoutGitEnvironment } from './gitEnvironment.ts';
import { replaceOnce } from './scriptCopy.ts';

const checkout = resolve(import.meta.dir, '..');
const script = join(checkout, 'scripts', 'sandbox-machine');
const fixtureRepoScript = join(checkout, 'scripts', 'sandbox-fixture-repo');
const sandbox = join(checkout, 'scripts', 'sandbox');
const userId = process.getuid?.() ?? 1000;

const cgroupFor = (service: string): string =>
  `/user.slice/user-${userId}.slice/user@${userId}.service/app.slice/${service}`;

const outsideCgroupFor = (service: string): string =>
  `/user.slice/user-${userId}.slice/user@${userId}.service/other.slice/${service}`;

let name: string;
let root: string;
let guards: string;
let machineScript: string;
let machine: string;
let fixture: string;
let stateFile: string;
let receiptFile: string;
let bootId: string;
let temporaryFolders: string[];
let children: Subprocess[];

const newTemporaryFolder = async (prefix: string): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), prefix));

  temporaryFolders.push(folder);

  return folder;
};

const pathWith = (...folders: string[]): string =>
  [...folders, guards, '/usr/bin', '/bin', Bun.env['PATH'] ?? ''].join(':');

const copyFixtureRepoScript = async (folder: string): Promise<void> => {
  const helper = join(folder, 'sandbox-fixture-repo');

  await writeFile(helper, await readFile(fixtureRepoScript, 'utf8'), { mode: 0o755 });
  await chmod(helper, 0o755);
};

const writeMachineScriptBeside = async (folder: string): Promise<string> => {
  const path = join(folder, 'sandbox-machine');

  const source = replaceOnce(
    await readFile(script, 'utf8'),
    'root=/var/tmp/ruta-$name',
    `root='${root}'`,
  );

  await writeFile(path, source, { mode: 0o755 });
  await chmod(path, 0o755);
  await copyFixtureRepoScript(folder);

  return path;
};

const writeInstrumentedMachineScript = async (): Promise<string> => {
  const folder = await newTemporaryFolder('koja-machine-scripts-');

  return writeMachineScriptBeside(folder);
};

const writeProgram = async (path: string, body: string): Promise<void> => {
  await writeFile(path, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  await chmod(path, 0o755);
};

const serviceName = (): string => `koja-fixture-${randomBytes(6).toString('hex')}.service`;

const launchId = 'c'.repeat(32);

const ownership = (service: string, overrides: Record<string, unknown> = {}) => ({
  version: 2,
  service,
  bootId,
  port: 23456,
  launchId,
  invocationId: 'a'.repeat(32),
  cgroup: cgroupFor(service),
  ...overrides,
});

const writeOwnership = async (state: Record<string, unknown>): Promise<void> => {
  await mkdir(machine, { recursive: true });
  await writeFile(stateFile, JSON.stringify(state), { mode: 0o600 });
};

const receipt = (service: string, overrides: Record<string, unknown> = {}) => ({
  version: 1,
  launchId,
  invocationId: 'a'.repeat(32),
  cgroup: cgroupFor(service),
  ...overrides,
});

const writeReceipt = async (value: Record<string, unknown>): Promise<void> => {
  await mkdir(machine, { recursive: true });
  await writeFile(receiptFile, JSON.stringify(value), { mode: 0o600 });
};

const fixtureRecord = async (fileName: string): Promise<string> =>
  (
    await readFile(join(import.meta.dir, 'fixtures', 'sandbox-machine', fileName), 'utf8')
  ).replaceAll('@USER_ID@', String(userId));

const writeRawRecord = async (path: string, contents: string): Promise<void> => {
  await mkdir(machine, { recursive: true });
  await writeFile(path, contents, { mode: 0o600 });
};

const unitProperties = (service: string, overrides: Record<string, string> = {}) => ({
  LoadState: 'loaded',
  ActiveState: 'active',
  SubState: 'running',
  InvocationID: 'a'.repeat(32),
  ControlGroup: cgroupFor(service),
  MainPID: '1234',
  Transient: 'yes',
  Type: 'exec',
  ExitType: 'cgroup',
  KillMode: 'control-group',
  Restart: 'no',
  SendSIGKILL: 'yes',
  TimeoutStopUSec: '5s',
  ...overrides,
});

const writeUnit = async (
  folder: string,
  service: string,
  properties: Record<string, string>,
): Promise<void> => {
  await writeFile(join(folder, `${service}.json`), JSON.stringify(properties));
};

const writeFakeSystemctl = async (folder: string): Promise<void> => {
  await writeProgram(
    join(folder, 'systemctl'),
    `dir=\${FAKE_MANAGER_DIR:?}
command=$1
shift
if [ "$command" = "--user" ]; then
  command=$1
  shift
fi
case $command in
  show)
    if [ -n "\${FAKE_SHOW_MARKER:-}" ]; then
      : >"$FAKE_SHOW_MARKER"
    fi
    unit=
    property=
    for argument in "$@"; do
      case $argument in
        --property=*) property=\${argument#--property=} ;;
        --value|--no-pager) ;;
        -*) ;;
        *) unit=$argument ;;
      esac
    done
    if [ -z "$unit" ]; then
      if [ "$property" = Version ]; then
        echo 262
      fi
      exit 0
    fi
    if [ "\${FAKE_SHOW_RESULT:-ok}" = fail ]; then
      exit 1
    fi
    if [ -f "$dir/$unit.json" ]; then
      jq -r --arg property "$property" '.[$property] // ""' "$dir/$unit.json"
    elif [ "$property" = LoadState ]; then
      echo not-found
    fi
    exit 0
    ;;
  list-jobs)
    if [ -n "\${FAKE_JOB_MARKER:-}" ] && [ -e "$FAKE_JOB_MARKER" ]; then
      if [ -n "\${FAKE_JOB_SEEN:-}" ]; then
        : >"$FAKE_JOB_SEEN"
      fi
      printf '1 job start\\n'
      exit 0
    fi
    if [ "\${FAKE_JOB_RESULT:-none}" = present ]; then
      printf '1 job start\\n'
    fi
    if [ "\${FAKE_JOB_RESULT:-none}" = fail ]; then
      exit 1
    fi
    exit 0
    ;;
  stop)
    unit=$1
    printf 'stop %s\\n' "$unit" >>"$dir/calls"
    if [ -n "\${FAKE_STOP_RECORD:-}" ]; then
      printf 'start\\n' >>"$FAKE_STOP_RECORD"
      sleep 0.3
      printf 'end\\n' >>"$FAKE_STOP_RECORD"
    fi
    if [ "\${FAKE_STOP_RESULT:-ok}" = fail ]; then
      exit 1
    fi
    if [ "\${FAKE_STOP_REPLACE:-0}" = 1 ]; then
      jq '.InvocationID = "b" * 32' "$dir/$unit.json" >"$dir/$unit.json.new"
      mv "$dir/$unit.json.new" "$dir/$unit.json"
    elif [ "\${FAKE_STOP_LEAVES_UNIT:-0}" != 1 ]; then
      /usr/bin/rm -f "$dir/$unit.json"
    fi
    exit 0
    ;;
esac
exit 0
`,
  );
};

const cleanEnvironment = (): Record<string, string> => {
  const environment = withoutGitEnvironment(Bun.env);

  delete environment['RUTA_NAME'];
  delete environment['SANDBOX_FIXTURE_ORIGIN'];
  delete environment['TAU_VERIFICATION_RUN'];

  return environment;
};

const environmentFor = (overrides: Record<string, string> = {}): Record<string, string> => {
  const environment: Record<string, string> = {
    ...cleanEnvironment(),
    RUTA_NAME: name,
    PATH: pathWith(),
    ...overrides,
  };

  delete environment['TAU_VERIFICATION_RUN'];

  return environment;
};

const run = async (
  program: string[],
  environment: Record<string, string> = {},
): Promise<{ exitCode: number; output: string }> => {
  const child = spawn(program, {
    cwd: checkout,
    env: environmentFor(environment),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { exitCode, output: stderr + stdout };
};

const runBash = (body: string, environment: Record<string, string> = {}) =>
  run(['bash', '-c', body], environment);

const runDown = (environment: Record<string, string> = {}) =>
  run(['bash', machineScript, 'down'], environment);

const runDownWithFakeHc = (environment: Record<string, string> = {}) =>
  runBash(
    `
      set -euo pipefail
      source '${machineScript}'
      sandbox() {
        if [ "$1" = hc ]; then
          shift
          PATH="$root/bin:$PATH" hc "$@"
        else
          return 1
        fi
      }
      down
    `,
    environment,
  );

const openCoreSocket = async (): Promise<Server> => {
  const socketFolder = join(root, 'run', 'herdr-core');
  const server = createServer();

  await mkdir(socketFolder, { recursive: true });
  await mkdir(join(root, 'bin'), { recursive: true });
  await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');

  server.listen(join(socketFolder, 'default.sock'));
  await once(server, 'listening');

  return server;
};

const registeredMachines =
  '{"machines":[{"name":"qa-remote","state":"connected","temporary":false}]}';

const writeFakeHc = async (body: string): Promise<string> => {
  const calls = join(await newTemporaryFolder('koja-machine-hc-'), 'calls');

  await mkdir(join(root, 'bin'), { recursive: true });
  await writeProgram(join(root, 'bin', 'hc'), `printf '%s\\n' "$*" >>'${calls}'\n${body}`);

  return calls;
};

const listMachines = (machines: string): string =>
  `if [ "$1" = machine ] && [ "$2" = ls ]; then
  printf '%s\\n' '${machines}'
  exit 0
fi`;

const removeMachine = (failFlag: string): string =>
  `if [ "$1" = machine ] && [ "$2" = rm ]; then
  if [ -e '${failFlag}' ]; then
    printf 'fake rm failure 7\\n' >&2
    exit 7
  fi
  exit 0
fi`;

const listMachinesFails = `if [ "$1" = machine ] && [ "$2" = ls ]; then
  exit 1
fi`;

const readProofFiles = async (folder: string): Promise<Buffer[]> =>
  Promise.all([
    readFile(join(folder, 'ownership.json')),
    readFile(join(folder, 'launch-receipt.json')),
    readFile(join(folder, 'fixture-proof')),
  ]);

const readFixtureFiles = async (): Promise<Buffer[]> => readProofFiles(machine);

const readState = async (): Promise<{ launchId: string }> =>
  JSON.parse(await readFile(stateFile, 'utf8')) as { launchId: string };

const pathExists = async (path: string): Promise<boolean> => {
  try {
    await lstat(path);

    return true;
  } catch (error) {
    const code = (error as { code?: string }).code;

    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return false;
    }

    throw error;
  }
};

const writeFakeRm = async (folder: string): Promise<string> => {
  const calls = join(folder, 'calls');

  await writeProgram(
    join(folder, 'rm'),
    `printf '%s\\n' "$*" >>'${calls}'
if [ "$1" = -rf ]; then
  exit 1
fi
exit 0`,
  );

  return calls;
};

const writeInterruptingRm = async (folder: string, deleteOne: boolean): Promise<void> => {
  const removeFirst = deleteOne
    ? `first=$(/usr/bin/find '${root}/machine.removing' -mindepth 1 -type f -print -quit)
if [ -n "$first" ]; then
  /usr/bin/rm -f "$first"
fi
`
    : '';

  await writeProgram(join(folder, 'rm'), `${removeFirst}exit 130`);
};

const replacementSteps: Record<string, string> = {
  require_up: 'return 0',
  check_capability: 'return 0',
  free_port: 'echo 23456',
  copy_core: 'return 0',
  start_service: 'return 0',
  wait_for_ssh: 'return 0',
  make_fixture: 'return 0',
  add_machine: 'return 0',
};

const upCommand = (interruptedStep: string | null): string => {
  const steps = Object.entries(replacementSteps).map(([step, body]) =>
    step === interruptedStep ? `${step}() { exit 130; }` : `${step}() { ${body}; }`,
  );

  return ['set -euo pipefail', `source '${machineScript}'`, ...steps, 'up'].join('\n');
};

const downCommand = (overrides: Record<string, string> = {}): string => {
  const definitions = Object.entries(overrides).map(([step, body]) => `${step}() { ${body}; }`);

  return ['set -euo pipefail', `source '${machineScript}'`, ...definitions, 'down'].join('\n');
};

const writeGoneServiceFixture = async (): Promise<string> => {
  const service = serviceName();
  const manager = await newTemporaryFolder('koja-machine-manager-');

  await writeFakeSystemctl(manager);
  await writeOwnership(ownership(service));
  await writeReceipt(receipt(service));
  await writeFile(join(machine, 'sshd_config'), 'Port 23456\n');
  await writeFile(join(machine, 'fixture-proof'), 'kept\n');

  return manager;
};

const writeLiveServiceFixture = async (
  properties: Record<string, string> = {},
): Promise<string> => {
  const service = serviceName();
  const manager = await newTemporaryFolder('koja-machine-manager-');

  await writeFakeSystemctl(manager);
  await writeUnit(manager, service, unitProperties(service, properties));
  await writeOwnership(ownership(service));
  await writeReceipt(receipt(service));
  await writeFile(join(machine, 'fixture-proof'), 'kept\n');

  return manager;
};

const expectNoSetupWithoutRecord = async (): Promise<void> => {
  const result = await runBash(`
    set -euo pipefail
    source '${machineScript}'
    if [[ -e $state_file ]]; then
      exit 0
    fi

    if fixture_has_artifacts; then
      status=0
    else
      status=$?
    fi
    if (( status != 1 )); then
      exit 1
    fi
  `);

  expect(result.exitCode).toBe(0);
};

const writeInstrumentedSandboxScripts = async (): Promise<string> => {
  const folder = await newTemporaryFolder('koja-machine-scripts-');
  const scripts = join(folder, 'scripts');

  await mkdir(scripts, { recursive: true });

  const sandboxSource = replaceOnce(
    replaceOnce(await readFile(sandbox, 'utf8'), 'root=/var/tmp/ruta-$name', `root='${root}'`),
    'checkout=$(dirname "$here")',
    `checkout='${checkout}'`,
  );

  await writeFile(join(scripts, 'sandbox'), sandboxSource, { mode: 0o755 });
  await chmod(join(scripts, 'sandbox'), 0o755);
  await writeMachineScriptBeside(scripts);

  return join(scripts, 'sandbox');
};

const spawnShell = (command: string, environment: Record<string, string> = {}): Subprocess => {
  const child = spawn(['sh', '-c', command], {
    cwd: checkout,
    env: environmentFor({ PATH: pathWith(), ...environment }),
    stdout: 'ignore',
    stderr: 'ignore',
  });

  children.push(child);

  return child;
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

beforeEach(async () => {
  name = `koja-machine-test-${randomBytes(6).toString('hex')}`;
  temporaryFolders = [];
  root = await mkdtemp(join(tmpdir(), 'koja-machine-root-'));
  guards = await newTemporaryFolder('koja-machine-guards-');
  machineScript = await writeInstrumentedMachineScript();
  machine = join(root, 'machine');
  fixture = join(machine, 'home', 'remote-fixture');
  stateFile = join(machine, 'ownership.json');
  receiptFile = join(machine, 'launch-receipt.json');
  bootId = (await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim();
  children = [];

  for (const command of ['systemctl', 'systemd-run', 'ruta', 'herdr-app', 'hc']) {
    await writeProgram(join(guards, command), 'exit 127');
  }
});

afterEach(async () => {
  for (const child of children) {
    try {
      child.kill('SIGKILL');
      await child.exited;
    } catch {
      // The process already ended.
    }
  }

  await rm(root, { recursive: true, force: true });

  for (const folder of temporaryFolders) {
    await rm(folder, { recursive: true, force: true });
  }
});

describe('scripts/sandbox-machine test isolation', () => {
  test('resolves the fixture commands only inside the test folders', async () => {
    const result = await runBash(`
      set -euo pipefail
      for command in systemctl systemd-run ruta herdr-app hc; do
        path=$(command -v "$command")
        case $path in
          '${guards}'/*) ;;
          *) printf '%s=%s\\n' "$command" "$path"; exit 1 ;;
        esac
      done
    `);

    expect(result.exitCode).toBe(0);
  });

  test('ignores an inherited verification run and keeps the root in the temporary folder', async () => {
    const result = await runBash(
      `set -euo pipefail
source '${machineScript}'
printf '%s\\n%s\\n' "$name" "$root"`,
      { TAU_VERIFICATION_RUN: 'decoy-run' },
    );

    expect(result.output).toBe(`${name}\n${root}\n`);
  });
});

describe('scripts/sandbox-machine down ownership', () => {
  test('keeps a process that only names the fixture in an unrelated environment value', async () => {
    const child = spawnShell('while :; do sleep 1; done', { PWD: fixture });
    const pid = child.pid;

    await Bun.sleep(100);

    const down = await runDown();

    expect(down.exitCode).toBe(0);
    expect(alive(pid)).toBe(true);
  }, 30_000);

  test('keeps a process whose argument names the fixture folder', async () => {
    const named = spawn(
      [
        'sh',
        '-c',
        'while :; do sleep 1; done',
        'sh',
        `{"folder":"${fixture}","machine":"qa-remote"}`,
      ],
      {
        cwd: checkout,
        env: environmentFor({ PATH: pathWith() }),
        stdout: 'ignore',
        stderr: 'ignore',
      },
    );

    children.push(named);
    await Bun.sleep(100);

    const down = await runDown();

    expect(down.exitCode).toBe(0);
    expect(alive(named.pid)).toBe(true);
  }, 30_000);
});

describe('scripts/sandbox-machine capability', () => {
  test('fails the capability probe when its disposable service cannot start', async () => {
    const folder = await newTemporaryFolder('koja-machine-probe-fail-');

    await writeFakeSystemctl(folder);
    await writeProgram(join(folder, 'systemd-run'), 'exit 1');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        if check_capability; then exit 1; fi
      `,
      { FAKE_MANAGER_DIR: folder, PATH: pathWith(folder) },
    );

    expect(result.exitCode).toBe(0);
  });

  test('does not stop a probe service when its start fails', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeProgram(join(manager, 'systemd-run'), 'exit 1');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        if check_capability; then exit 1; fi
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) },
    );

    expect(result.exitCode).toBe(0);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('does not start or stop a probe when its name is not absent', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await writeFakeSystemctl(manager);
    await writeProgram(join(manager, 'systemd-run'), 'touch "$STARTED"; exit 1');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        service_property() { echo loaded; }
        if check_capability; then exit 1; fi
        [ ! -e "$STARTED" ] || exit 1
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager), STARTED: started },
    );

    expect(result.exitCode).toBe(0);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('does not stop a probe when its verification mismatches', async () => {
    const stopped = join(await newTemporaryFolder('koja-machine-stopped-'), 'stopped');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        service_property() {
          case "$2" in
            LoadState) echo not-found ;;
            ControlGroup) echo /user.slice/user-1000.slice/user@1000.service/app.slice/koja-fixture-aaaaaaaaaaaa.service ;;
            Transient) echo yes ;;
            Type) echo exec ;;
            ExitType) echo cgroup ;;
            KillMode) echo control-group ;;
            Restart) echo no ;;
            SendSIGKILL) echo no ;;
            TimeoutStopUSec) echo 3s ;;
            InvocationID) echo aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa ;;
          esac
        }
        user_systemd_run() { return 0; }
        cgroup_procs() { echo 12345; }
        process_cgroup_path() {
          if [ "$1" = "$$" ]; then echo /caller; else echo /user.slice/user-1000.slice/user@1000.service/app.slice/koja-fixture-aaaaaaaaaaaa.service; fi
        }
        stop_verified_service() { touch "$STOPPED"; }
        if check_capability; then exit 1; fi
        [ ! -e "$STOPPED" ] || exit 1
      `,
      { STOPPED: stopped },
    );

    expect(result.exitCode).toBe(0);
  });

  test('starts no listener when the capability probe fails', async () => {
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        check_capability() { return 1; }
        start_service() { touch "$STARTED"; }
        start_sshd() { touch "$STARTED"; }
        wait_for_ssh() { return 0; }
        make_fixture() { return 0; }
        add_machine() { return 0; }
        copy_core() { return 0; }
        if up; then exit 1; fi
        [ ! -e "$STARTED" ] || exit 1
      `,
      { STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });
});

describe('scripts/sandbox-machine ownership', () => {
  test('writes the intent before starting the service', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await writeFakeSystemctl(manager);

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        check_capability() { return 0; }
        free_port() { echo 23456; }
        copy_core() { return 0; }
        start_sshd() { return 0; }
        start_service() {
          [ -f "$state_file" ] || exit 1
          boot=$(cat /proc/sys/kernel/random/boot_id)
          jq -e --arg boot "$boot" '
            .version == 2 and
            (.service | length > 0) and
            .bootId == $boot and
            .port == 23456 and
            .invocationId == "" and
            .cgroup == ""
          ' "$state_file" >/dev/null || exit 1
          [ "$(stat -c %a "$state_file")" = 600 ] || exit 1
          touch "$STARTED"
        }
        wait_for_ssh() { return 0; }
        make_fixture() { return 0; }
        add_machine() { return 0; }
        up
        [ -e "$STARTED" ]
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager), STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });

  test('does not start a fixture service when its name is not absent', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await writeFakeSystemctl(manager);
    await writeProgram(join(manager, 'systemd-run'), 'touch "$STARTED"; exit 0');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        check_capability() { return 0; }
        free_port() { echo 23456; }
        copy_core() { return 0; }
        start_sshd() { return 0; }
        wait_for_ssh() { return 0; }
        make_fixture() { return 0; }
        add_machine() { return 0; }
        service_property() { echo loaded; }
        if up; then exit 1; fi
        [ ! -e "$STARTED" ] || exit 1
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager), STARTED: started },
    );

    expect(result.exitCode).toBe(0);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('refuses to start when the intent record cannot be written', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await writeFakeSystemctl(manager);
    await writeProgram(join(manager, 'jq'), 'exit 1');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        check_capability() { return 0; }
        free_port() { echo 23456; }
        copy_core() { return 0; }
        start_service() { touch "$STARTED"; }
        start_sshd() { touch "$STARTED"; }
        wait_for_ssh() { return 0; }
        make_fixture() { return 0; }
        add_machine() { return 0; }
        if up; then exit 1; fi
        [ ! -e "$STARTED" ] || exit 1
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager), STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });

  test('starts a new service after an intent-only partial setup', async () => {
    const oldService = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(oldService, { invocationId: '', cgroup: '' }));

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        check_capability() { return 0; }
        free_port() { echo 34567; }
        copy_core() { return 0; }
        wait_for_ssh() { return 0; }
        make_fixture() { return 0; }
        add_machine() { return 0; }
        start_service() {
          jq -e '.service != "${oldService}" and .port == 34567 and .invocationId == "" and .cgroup == ""' "$state_file" >/dev/null || exit 1
          touch "$STARTED"
        }
        up
        [ -e "$STARTED" ]
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager), STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });

  test('reuses the live invocation and port on repeated up', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');
    const invocation = 'a'.repeat(32);

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { port: 34567 }));

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        check_capability() { exit 1; }
        copy_core() { return 0; }
        start_service() { touch "$STARTED"; }
        wait_for_ssh() { return 0; }
        make_fixture() { return 0; }
        add_machine() { return 0; }
        up
        [ ! -e "$STARTED" ] || exit 1
        jq -e '.service == "${service}" and .port == 34567 and .invocationId == "${invocation}"' "$state_file" >/dev/null
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager), STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });

  test('recovers an invocation that was not recorded after start when its receipt matches', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const invocation = 'b'.repeat(32);

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service, { InvocationID: invocation }));
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service, { invocationId: invocation }));

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        read_and_verify_state
        jq -e '.invocationId == "${invocation}" and .cgroup == "${cgroupFor(service)}"' "$state_file" >/dev/null
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) },
    );

    expect(result.exitCode).toBe(0);
  });

  test('does not adopt a live service from a pending record without a receipt', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('keeps an invalid ownership record and stops nothing', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await mkdir(machine, { recursive: true });
    await writeFile(stateFile, '{ not json\n', { mode: 0o600 });

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('keeps a half-record and stops nothing', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { cgroup: '' }));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('keeps an unsafe cgroup path and stops nothing', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(service, { cgroup: `/user.slice/../../etc/${service}` }));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('keeps a record when the manager reports an unsafe cgroup', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);

    await writeUnit(
      manager,
      service,
      unitProperties(service, {
        ControlGroup: `/user.slice/../../etc/${service}`,
      }),
    );

    await writeOwnership(ownership(service));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('does not stop a service with unexpected stop properties', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service, { SendSIGKILL: 'no' }));
    await writeOwnership(ownership(service));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('keeps the record when the manager read times out', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeProgram(join(manager, 'systemctl'), 'sleep 5\nexit 0');
    await writeOwnership(ownership(service));

    const down = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        manager_timeout=1
        down
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) },
    );

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
  });

  test('refuses to stop a service whose invocation does not match', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service, { InvocationID: 'b'.repeat(32) }));
    await writeOwnership(ownership(service));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('stops only the verified service and removes the record after drain', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).toBe(0);
    expect(await pathExists(stateFile)).toBe(false);
    expect(await readFile(join(manager, 'calls'), 'utf8')).toBe(`stop ${service}\n`);
  });

  test('keeps the record when the manager cannot be read', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      FAKE_SHOW_RESULT: 'fail',
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
  });

  test('keeps the record when the service stop fails', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      FAKE_STOP_RESULT: 'fail',
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
  });

  test('keeps the record when the cgroup remains populated', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const cgroupRoot = await newTemporaryFolder('koja-machine-cgroup-');
    const cgroup = cgroupFor(service);

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));
    await mkdir(join(cgroupRoot, cgroup), { recursive: true });
    await writeFile(join(cgroupRoot, cgroup, 'cgroup.events'), 'populated 1\n');

    const down = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        cgroup_root='${cgroupRoot}'
        down
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) },
    );

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
  });

  test('removes the record when the service is absent and the cgroup is empty', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(service));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).toBe(0);
    expect(await pathExists(stateFile)).toBe(false);
  });

  test('serializes two downs on the same fixture', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const record = join(manager, 'stops');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));

    const environment = {
      FAKE_MANAGER_DIR: manager,
      FAKE_STOP_RECORD: record,
      FAKE_STOP_RESULT: 'fail',
      PATH: pathWith(manager),
    };

    const first = spawn(['bash', machineScript, 'down'], {
      cwd: checkout,
      env: environmentFor(environment),
      stdout: 'ignore',
      stderr: 'ignore',
    });

    const second = spawn(['bash', machineScript, 'down'], {
      cwd: checkout,
      env: environmentFor(environment),
      stdout: 'ignore',
      stderr: 'ignore',
    });

    const exitCodes = await Promise.all([first.exited, second.exited]);
    const lines = (await readFile(record, 'utf8')).trim().split('\n');

    expect(exitCodes).not.toEqual([0, 0]);
    expect(lines).toEqual(['start', 'end', 'start', 'end']);
  });

  test('runs down again after a completed down', async () => {
    const first = await runDown();
    const second = await runDown();

    expect(first.exitCode).toBe(0);
    expect(second.exitCode).toBe(0);
  });

  test('runs down when there is no fixture', async () => {
    const down = await runDown();

    expect(down.exitCode).toBe(0);
  });

  test('scripts/sandbox down keeps the record when the fixture stop fails', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const calls = join(manager, 'ruta-calls');
    const instrumentedSandbox = await writeInstrumentedSandboxScripts();

    await writeFakeSystemctl(manager);
    await writeProgram(join(manager, 'ruta'), `printf '%s\\n' "$*" >>'${calls}'`);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));

    const down = await run(['bash', instrumentedSandbox, 'down'], {
      FAKE_MANAGER_DIR: manager,
      FAKE_STOP_RESULT: 'fail',
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(calls)).toBe(false);
  });
});

const invalidRecords = (service: string): [string, Record<string, unknown>][] => {
  const withoutLaunchId: Record<string, unknown> = { ...ownership(service) };
  delete withoutLaunchId['launchId'];
  const withoutCgroup: Record<string, unknown> = { ...ownership(service) };
  delete withoutCgroup['cgroup'];

  return [
    ['missing launch ID', withoutLaunchId],
    ['missing cgroup', withoutCgroup],
    ['null invocation', ownership(service, { invocationId: null })],
    ['null cgroup', ownership(service, { cgroup: null })],
    ['mixed pair', ownership(service, { invocationId: '', cgroup: cgroupFor(service) })],
    ['string port', ownership(service, { port: '23456' })],
    ['zero port', ownership(service, { port: 0 })],
  ];
};

const checkInvalidRecord = (label: string, record: Record<string, unknown>): void => {
  test(`keeps a record with a ${label} and stops nothing`, async () => {
    const service = record['service'] as string;
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(record);

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });
};

describe('scripts/sandbox-machine ownership record shape', () => {
  for (const [label, record] of invalidRecords(serviceName())) {
    checkInvalidRecord(label, record);
  }
});

describe('scripts/sandbox-machine record formats', () => {
  test('reads the frozen current ownership and receipt records', async () => {
    await writeRawRecord(stateFile, await fixtureRecord('ownership-v2.json'));
    await writeRawRecord(receiptFile, await fixtureRecord('launch-receipt-v1.json'));

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        state_record_read
        receipt_record_read "$state_service" "$state_launch_id" yes
      `,
    );

    expect(result.exitCode).toBe(0);
  });

  test('writes the current ownership and receipt formats', async () => {
    const service = serviceName();

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        mkdir -p "$machine"
        write_state '${service}' '${bootId}' 23456 '${launchId}' '' ''
        jq -e 'keys == ["bootId","cgroup","invocationId","launchId","port","service","version"] and .version == 2 and .service == "${service}" and .invocationId == "" and .cgroup == ""' "$state_file" >/dev/null
        sshd_bin=/bin/true
        write_start_wrapper
        INVOCATION_ID='${'d'.repeat(32)}' '${machine}/start-fixture' '${launchId}'
        jq -e 'keys == ["cgroup","invocationId","launchId","version"] and .version == 1' "$receipt_file" >/dev/null
      `,
    );

    expect(result.exitCode).toBe(0);
  });
});

const malformedOwnershipRecords = (service: string): [string, string][] => [
  ['an unknown field', JSON.stringify({ ...ownership(service), extra: true })],
  ['a nonobject value', JSON.stringify([ownership(service)])],
  [
    'multiple JSON values',
    `${JSON.stringify(ownership(service))}\n${JSON.stringify(ownership(service))}`,
  ],
  [
    'a cgroup with a trailing newline',
    JSON.stringify(ownership(service, { cgroup: `${cgroupFor(service)}\n` })),
  ],
  [
    'an incomplete pair',
    JSON.stringify(ownership(service, { invocationId: '', cgroup: cgroupFor(service) })),
  ],
  ['a fractional port', JSON.stringify(ownership(service, { port: 23456.5 }))],
  ['an invalid launch encoding', JSON.stringify(ownership(service, { launchId: 'C'.repeat(32) }))],
  [
    'a service with a trailing newline',
    JSON.stringify(ownership(service, { service: `${service}\n` })),
  ],
  [
    'a boot ID with a trailing newline',
    JSON.stringify(ownership(service, { bootId: `${bootId}\n` })),
  ],
  [
    'a launch ID with a trailing newline',
    JSON.stringify(ownership(service, { launchId: `${launchId}\n` })),
  ],
];

const malformedReceiptRecords = (service: string): [string, string][] => [
  ['an unknown field', JSON.stringify({ ...receipt(service), extra: true })],
  ['a nonobject value', JSON.stringify([receipt(service)])],
  [
    'multiple JSON values',
    `${JSON.stringify(receipt(service))}\n${JSON.stringify(receipt(service))}`,
  ],
  [
    'a cgroup with a trailing newline',
    JSON.stringify(receipt(service, { cgroup: `${cgroupFor(service)}\n` })),
  ],
  ['an incomplete record', JSON.stringify({ version: 1, launchId })],
  ['a fractional version', JSON.stringify(receipt(service, { version: 1.5 }))],
  [
    'an invalid invocation encoding',
    JSON.stringify(receipt(service, { invocationId: 'A'.repeat(32) })),
  ],
  [
    'a launch ID with a trailing newline',
    JSON.stringify(receipt(service, { launchId: `${launchId}\n` })),
  ],
  [
    'an invocation ID with a trailing newline',
    JSON.stringify(receipt(service, { invocationId: `${'a'.repeat(32)}\n` })),
  ],
];

const checkMalformedOwnership = (label: string, contents: string): void => {
  test(`rejects an ownership record with ${label}`, async () => {
    await writeRawRecord(stateFile, contents);

    const result = await runBash(
      `
          set -euo pipefail
          source '${machineScript}'
          if state_valid; then exit 1; fi
        `,
    );

    expect(result.exitCode).toBe(0);
  });
};

describe('scripts/sandbox-machine strict record parsing', () => {
  for (const [label, contents] of malformedOwnershipRecords(serviceName())) {
    checkMalformedOwnership(label, contents);
  }

  const receiptService = serviceName();

  const checkMalformedReceipt = (label: string, contents: string): void => {
    test(`rejects a receipt with ${label}`, async () => {
      await writeRawRecord(receiptFile, contents);

      const result = await runBash(
        `
          set -euo pipefail
          source '${machineScript}'
          if receipt_valid '${receiptService}' '${launchId}'; then exit 1; fi
        `,
      );

      expect(result.exitCode).toBe(0);
    });
  };

  for (const [label, contents] of malformedReceiptRecords(receiptService)) {
    checkMalformedReceipt(label, contents);
  }

  const checkLateReceipt = (
    label: string,
    makeCandidate: (service: string, invocation: string) => Record<string, unknown>,
  ): void => {
    test(`does not load a ${label} receipt that appears during a manager observation`, async () => {
      const service = serviceName();
      const invocation = 'a'.repeat(32);
      const candidate = makeCandidate(service, invocation);
      const manager = await newTemporaryFolder('koja-machine-manager-');
      const base = await newTemporaryFolder('koja-machine-systemctl-');

      const candidateFile = join(
        await newTemporaryFolder('koja-machine-candidate-'),
        'receipt.json',
      );

      const marker = join(await newTemporaryFolder('koja-machine-marker-'), 'created');

      await writeFakeSystemctl(base);
      await writeUnit(manager, service, unitProperties(service, { InvocationID: invocation }));
      await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
      await writeFile(candidateFile, JSON.stringify(candidate), { mode: 0o600 });

      await writeProgram(
        join(manager, 'systemctl'),
        `if [ ! -e '${marker}' ]; then
  : > '${marker}'
  cp '${candidateFile}' '${receiptFile}'
  chmod 600 '${receiptFile}'
fi
exec '${base}/systemctl' "$@"`,
      );

      const stateBefore = await readFile(stateFile, 'utf8');

      const down = await runDown({
        FAKE_MANAGER_DIR: manager,
        PATH: pathWith(manager),
      });

      expect(down.exitCode).not.toBe(0);
      expect(await Bun.file(marker).exists()).toBe(true);
      expect(await readFile(stateFile, 'utf8')).toBe(stateBefore);
      expect(await readFile(receiptFile, 'utf8')).toBe(JSON.stringify(candidate));
      expect(await pathExists(join(manager, 'calls'))).toBe(false);
    });
  };

  checkLateReceipt('retired', (service, invocation) => ({
    launchId,
    invocationId: invocation,
    cgroup: cgroupFor(service),
  }));

  checkLateReceipt('malformed', (service, invocation) => ({
    version: 1,
    launchId,
    invocationId: invocation,
    cgroup: cgroupFor(service),
    extra: true,
  }));

  test('does not recover a pending record whose receipt cgroup ends with a newline', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service, { cgroup: `${cgroupFor(service)}\n` }));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await Bun.file(receiptFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('does not stop a service whose ownership cgroup ends with a newline', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { cgroup: `${cgroupFor(service)}\n` }));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });
});

const refuseBothPaths = async (): Promise<void> => {
  const manager = await newTemporaryFolder('koja-machine-manager-');
  const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');
  const stateBefore = await readFile(stateFile, 'utf8');
  const receiptBefore = await readFile(receiptFile, 'utf8');

  await writeFakeSystemctl(manager);

  const down = await runDown({
    FAKE_MANAGER_DIR: manager,
    PATH: pathWith(manager),
  });

  expect(down.exitCode).not.toBe(0);
  expect(await readFile(stateFile, 'utf8')).toBe(stateBefore);
  expect(await readFile(receiptFile, 'utf8')).toBe(receiptBefore);
  expect(await pathExists(join(manager, 'calls'))).toBe(false);

  const up = await runBash(
    `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        check_capability() { return 0; }
        free_port() { echo 23456; }
        copy_core() { return 0; }
        start_service() { touch "$STARTED"; }
        wait_for_ssh() { return 0; }
        make_fixture() { return 0; }
        add_machine() { return 0; }
        up
      `,
    { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager), STARTED: started },
  );

  expect(up.exitCode).not.toBe(0);
  expect(await readFile(stateFile, 'utf8')).toBe(stateBefore);
  expect(await readFile(receiptFile, 'utf8')).toBe(receiptBefore);
  expect(await pathExists(join(manager, 'calls'))).toBe(false);
  expect(await pathExists(started)).toBe(false);
};

const refuseReceiptWithoutOwnership = (label: string, contents: Record<string, unknown>): void => {
  test(`refuses ${label} without an ownership record`, async () => {
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await writeReceipt(contents);
    const receiptBefore = await readFile(receiptFile, 'utf8');

    const down = await runDown();

    expect(down.exitCode).not.toBe(0);
    expect(await readFile(receiptFile, 'utf8')).toBe(receiptBefore);

    const up = await runBash(
      `
          set -euo pipefail
          source '${machineScript}'
          require_up() { return 0; }
          start_service() { touch "$STARTED"; }
          up
        `,
      { STARTED: started },
    );

    expect(up.exitCode).not.toBe(0);
    expect(await readFile(receiptFile, 'utf8')).toBe(receiptBefore);
    expect(await pathExists(started)).toBe(false);
  });
};

describe('scripts/sandbox-machine record format refusals', () => {
  const receiptOnlyService = serviceName();
  const retiredReceipt: Record<string, unknown> = receipt(receiptOnlyService);
  delete retiredReceipt['version'];

  refuseReceiptWithoutOwnership('a retired launch receipt', retiredReceipt);

  refuseReceiptWithoutOwnership(
    'a newer launch receipt',
    receipt(receiptOnlyService, { version: 2 }),
  );

  refuseReceiptWithoutOwnership(
    'a malformed launch receipt',
    receipt(receiptOnlyService, { extra: true }),
  );

  test('refuses a retired ownership record on up and down', async () => {
    const service = serviceName();

    await writeOwnership(ownership(service, { version: 1, invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service));
    await refuseBothPaths();
  });

  test('refuses a newer ownership record on up and down', async () => {
    const service = serviceName();

    await writeOwnership(ownership(service, { version: 3, invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service));
    await refuseBothPaths();
  });

  test('refuses a malformed ownership record on up and down', async () => {
    const service = serviceName();

    await writeOwnership(ownership(service, { extra: true }));
    await writeReceipt(receipt(service));
    await refuseBothPaths();
  });

  test('refuses a retired launch receipt on up and down', async () => {
    const service = serviceName();
    const oldReceipt: Record<string, unknown> = receipt(service);
    delete oldReceipt['version'];

    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(oldReceipt);
    await refuseBothPaths();
  });

  test('refuses a newer launch receipt on up and down', async () => {
    const service = serviceName();

    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service, { version: 2 }));
    await refuseBothPaths();
  });

  test('refuses a malformed launch receipt on up and down', async () => {
    const service = serviceName();

    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service, { extra: true }));
    await refuseBothPaths();
  });
});

describe('scripts/sandbox-machine missing ownership', () => {
  test('up refuses to launch when setup artifacts remain without a record', async () => {
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await mkdir(machine, { recursive: true });
    await writeFile(join(machine, 'sshd_config'), 'Port 23456\n');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        check_capability() { touch "$STARTED"; return 0; }
        start_service() { touch "$STARTED"; return 0; }
        if up; then exit 1; fi
        [ ! -e "$STARTED" ] || exit 1
        [ -f "$machine/sshd_config" ] || exit 1
      `,
      { STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });

  test('down leaves an empty setup directory alone', async () => {
    await mkdir(join(machine, 'home'), { recursive: true });
    await mkdir(join(machine, 'run'), { recursive: true });
    await mkdir(join(machine, 'bin'), { recursive: true });

    const down = await runDown();

    expect(down.exitCode).toBe(0);
  });

  test('down refuses a setup path that is not a directory', async () => {
    await writeFile(machine, 'not a directory');

    const down = await runDown();

    expect(down.exitCode).not.toBe(0);
    expect(await readFile(machine, 'utf8')).toBe('not a directory');
  });

  test('down refuses to unregister or delete setup artifacts without a record', async () => {
    await mkdir(machine, { recursive: true });
    await writeFile(join(machine, 'sshd_config'), 'Port 23456\n');

    const down = await runDown();

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(join(machine, 'sshd_config')).exists()).toBe(true);
  });

  test('scripts/sandbox down keeps artifacts and does not stop the sandbox without a record', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const calls = join(manager, 'ruta-calls');
    const instrumentedSandbox = await writeInstrumentedSandboxScripts();

    await writeProgram(join(manager, 'ruta'), `printf '%s\\n' "$*" >>'${calls}'`);
    await mkdir(machine, { recursive: true });
    await writeFile(join(machine, 'sshd_config'), 'Port 23456\n');

    const down = await run(['bash', instrumentedSandbox, 'down'], {
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(join(machine, 'sshd_config')).exists()).toBe(true);
    expect(await pathExists(calls)).toBe(false);
  });

  test('up refuses a registered fixture without a record', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await mkdir(join(root, 'bin'), { recursive: true });
    await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');

    await writeProgram(
      join(root, 'bin', 'hc'),
      `if [ "$1" = machine ] && [ "$2" = ls ]; then
  printf '{"machines":[{"name":"qa-remote","state":"connected","temporary":false}]}\n'
fi`,
    );

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        sandbox() {
          if [ "$1" = hc ]; then
            shift
            PATH="$root/bin:$PATH" hc "$@"
          else
            return 1
          fi
        }
        check_capability() { touch "$STARTED"; }
        start_service() { touch "$STARTED"; }
        if up; then exit 1; fi
        [ ! -e "$STARTED" ] || exit 1
      `,
      { PATH: pathWith(manager), STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });

  test('down refuses a registered fixture without a record and does not unregister it', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const calls = join(manager, 'hc-calls');

    await mkdir(join(root, 'bin'), { recursive: true });
    await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');

    await writeProgram(
      join(root, 'bin', 'hc'),
      `printf '%s\\n' "$*" >>'${calls}'
if [ "$1" = machine ] && [ "$2" = ls ]; then
  printf '{"machines":[{"name":"qa-remote","state":"connected","temporary":false}]}\\n'
fi`,
    );

    const down = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        sandbox() {
          if [ "$1" = hc ]; then
            shift
            PATH="$root/bin:$PATH" hc "$@"
          else
            return 1
          fi
        }
        down
      `,
      { PATH: pathWith(manager) },
    );

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(calls).exists()).toBe(true);
    expect(await readFile(calls, 'utf8')).not.toContain('machine rm');
  });
});

describe('scripts/sandbox-machine fixture registration shape', () => {
  test('up starts when the machine list is an empty envelope', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');
    const added = join(await newTemporaryFolder('koja-machine-added-'), 'added');

    await writeFakeSystemctl(manager);
    await mkdir(join(root, 'bin'), { recursive: true });
    await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');
    await writeProgram(join(root, 'bin', 'hc'), `printf '{"machines":[]}\\n'`);

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        sandbox() {
          if [ "$1" = hc ]; then
            shift
            PATH="$root/bin:$PATH" hc "$@"
          else
            return 1
          fi
        }
        check_capability() { return 0; }
        free_port() { echo 23456; }
        copy_core() { return 0; }
        start_service() { touch "$STARTED"; }
        wait_for_ssh() { return 0; }
        make_fixture() { return 0; }
        add_machine() { touch "$ADDED"; }
        up
        [ -e "$STARTED" ] && [ -e "$ADDED" ]
      `,
      { ADDED: added, FAKE_MANAGER_DIR: manager, PATH: pathWith(manager), STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });

  test('up refuses a flat machine array without starting', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await mkdir(join(root, 'bin'), { recursive: true });
    await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');
    await writeProgram(join(root, 'bin', 'hc'), `printf '[{"name":"other-machine"}]\\n'`);

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        sandbox() {
          if [ "$1" = hc ]; then
            shift
            PATH="$root/bin:$PATH" hc "$@"
          else
            return 1
          fi
        }
        check_capability() { touch "$STARTED"; }
        start_service() { touch "$STARTED"; }
        if up; then exit 1; fi
        [ ! -e "$STARTED" ] || exit 1
      `,
      { PATH: pathWith(manager), STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });

  test('down exits cleanly when the machine list is an empty envelope', async () => {
    const calls = join(await newTemporaryFolder('koja-machine-calls-'), 'calls');

    await mkdir(join(root, 'bin'), { recursive: true });
    await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');

    await writeProgram(
      join(root, 'bin', 'hc'),
      `printf '%s\\n' "$*" >>'${calls}'
printf '{"machines":[]}\\n'`,
    );

    const down = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        sandbox() {
          if [ "$1" = hc ]; then
            shift
            PATH="$root/bin:$PATH" hc "$@"
          else
            return 1
          fi
        }
        down
      `,
    );

    expect(down.exitCode).toBe(0);
    expect(await readFile(calls, 'utf8')).not.toContain('machine rm');
  });

  test('down refuses a bare machine array without unregistering', async () => {
    const calls = join(await newTemporaryFolder('koja-machine-calls-'), 'calls');

    await mkdir(join(root, 'bin'), { recursive: true });
    await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');

    await writeProgram(
      join(root, 'bin', 'hc'),
      `printf '%s\\n' "$*" >>'${calls}'
printf '[]\\n'`,
    );

    const down = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        sandbox() {
          if [ "$1" = hc ]; then
            shift
            PATH="$root/bin:$PATH" hc "$@"
          else
            return 1
          fi
        }
        down
      `,
    );

    expect(down.exitCode).not.toBe(0);
    expect(await readFile(calls, 'utf8')).not.toContain('machine rm');
  });

  test('down refuses a machine list whose entries are not named objects', async () => {
    const calls = join(await newTemporaryFolder('koja-machine-calls-'), 'calls');

    await mkdir(join(root, 'bin'), { recursive: true });
    await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');

    await writeProgram(
      join(root, 'bin', 'hc'),
      `printf '%s\\n' "$*" >>'${calls}'
printf '{"machines":[null,{"name":5}]}\\n'`,
    );

    const down = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        sandbox() {
          if [ "$1" = hc ]; then
            shift
            PATH="$root/bin:$PATH" hc "$@"
          else
            return 1
          fi
        }
        down
      `,
    );

    expect(down.exitCode).not.toBe(0);
    expect(await readFile(calls, 'utf8')).not.toContain('machine rm');
  });

  test('down refuses an empty machine list without unregistering', async () => {
    const calls = join(await newTemporaryFolder('koja-machine-calls-'), 'calls');

    await mkdir(join(root, 'bin'), { recursive: true });
    await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');
    await writeProgram(join(root, 'bin', 'hc'), `printf '%s\\n' "$*" >>'${calls}'`);

    const down = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        sandbox() {
          if [ "$1" = hc ]; then
            shift
            PATH="$root/bin:$PATH" hc "$@"
          else
            return 1
          fi
        }
        down
      `,
    );

    expect(down.exitCode).not.toBe(0);
    expect(await readFile(calls, 'utf8')).not.toContain('machine rm');
  });
});

const checkUnreadableRegistration = (label: string, body: string): void => {
  test(`keeps the record when the machine registration ${label}`, async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const core = await openCoreSocket();
    const calls = await writeFakeHc(body);

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(service));
    await writeReceipt(receipt(service));
    await writeFile(join(machine, 'fixture-proof'), 'kept\n');

    const before = await readFixtureFiles();

    try {
      const down = await runDownWithFakeHc({
        FAKE_MANAGER_DIR: manager,
        PATH: pathWith(manager),
      });

      expect(down.exitCode).not.toBe(0);
      expect(down.output).toContain('qa-remote');
      expect(await readFixtureFiles()).toEqual(before);
      expect(await readFile(calls, 'utf8')).not.toContain('machine rm');
    } finally {
      core.close();
    }
  });
};

describe('scripts/sandbox-machine fixture unregistration', () => {
  test('keeps the record and artifacts when unregistering fails after a verified stop', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const failFlag = join(await newTemporaryFolder('koja-machine-hc-'), 'rm-fails');
    const core = await openCoreSocket();

    const calls = await writeFakeHc(
      `${listMachines(registeredMachines)}\n${removeMachine(failFlag)}`,
    );

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));
    await writeReceipt(receipt(service));
    await writeFile(join(machine, 'fixture-proof'), 'kept\n');
    await writeFile(failFlag, '');

    const before = await readFixtureFiles();

    try {
      const down = await runDownWithFakeHc({
        FAKE_MANAGER_DIR: manager,
        PATH: pathWith(manager),
      });

      expect(down.exitCode).not.toBe(0);
      expect(down.output).toContain('qa-remote');
      expect(down.output).toContain('fake rm failure 7');
      expect(await readFixtureFiles()).toEqual(before);
      expect(await readFile(join(manager, 'calls'), 'utf8')).toBe(`stop ${service}\n`);
      expect(await readFile(calls, 'utf8')).toContain('machine rm qa-remote');

      await rm(failFlag);

      const retry = await runDownWithFakeHc({
        FAKE_MANAGER_DIR: manager,
        PATH: pathWith(manager),
      });

      expect(retry.exitCode).toBe(0);
      expect(await pathExists(stateFile)).toBe(false);
      expect(await pathExists(receiptFile)).toBe(false);
      expect(await pathExists(join(machine, 'fixture-proof'))).toBe(false);
      expect(await readFile(join(manager, 'calls'), 'utf8')).toBe(`stop ${service}\n`);
    } finally {
      core.close();
    }
  });

  test('keeps the record and artifacts when unregistering fails while the service is already absent', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const failFlag = join(await newTemporaryFolder('koja-machine-hc-'), 'rm-fails');
    const core = await openCoreSocket();

    const calls = await writeFakeHc(
      `${listMachines(registeredMachines)}\n${removeMachine(failFlag)}`,
    );

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(service));
    await writeReceipt(receipt(service));
    await writeFile(join(machine, 'fixture-proof'), 'kept\n');
    await writeFile(failFlag, '');

    const before = await readFixtureFiles();

    try {
      const down = await runDownWithFakeHc({
        FAKE_MANAGER_DIR: manager,
        PATH: pathWith(manager),
      });

      expect(down.exitCode).not.toBe(0);
      expect(down.output).toContain('qa-remote');
      expect(down.output).toContain('fake rm failure 7');
      expect(await readFixtureFiles()).toEqual(before);
      expect(await pathExists(join(manager, 'calls'))).toBe(false);
      expect(await readFile(calls, 'utf8')).toContain('machine rm qa-remote');

      await rm(failFlag);

      const retry = await runDownWithFakeHc({
        FAKE_MANAGER_DIR: manager,
        PATH: pathWith(manager),
      });

      expect(retry.exitCode).toBe(0);
      expect(await pathExists(stateFile)).toBe(false);
      expect(await pathExists(receiptFile)).toBe(false);
      expect(await pathExists(join(machine, 'fixture-proof'))).toBe(false);
      expect(await pathExists(join(manager, 'calls'))).toBe(false);
    } finally {
      core.close();
    }
  });

  test('sets the machine aside and keeps its proofs when the discard cannot be removed', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const rmFolder = await newTemporaryFolder('koja-machine-rm-');
    const calls = await writeFakeRm(rmFolder);
    const launched = join(manager, 'launched');

    await writeFakeSystemctl(manager);
    await writeProgram(join(manager, 'systemd-run'), `touch '${launched}'`);
    await writeOwnership(ownership(service));
    await writeReceipt(receipt(service));
    await writeFile(join(machine, 'fixture-proof'), 'kept\n');

    const before = await readFixtureFiles();

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(rmFolder, manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
    expect(await pathExists(launched)).toBe(false);
    expect(await pathExists(machine)).toBe(false);
    expect(await pathExists(join(root, 'machine.removing'))).toBe(true);
    expect(await readProofFiles(join(root, 'machine.removing'))).toEqual(before);
    expect(await readFile(calls, 'utf8')).toContain('-rf');

    const retry = await runDown({ FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) });

    expect(retry.exitCode).toBe(0);
    expect(await pathExists(join(root, 'machine.removing'))).toBe(false);
  });

  test('treats a reachable valid empty machine list as already unregistered', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const core = await openCoreSocket();
    const calls = await writeFakeHc(listMachines('{"machines":[]}'));

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(service));
    await writeReceipt(receipt(service));
    await writeFile(join(machine, 'fixture-proof'), 'kept\n');

    try {
      const down = await runDownWithFakeHc({
        FAKE_MANAGER_DIR: manager,
        PATH: pathWith(manager),
      });

      expect(down.exitCode).toBe(0);
      expect(await pathExists(stateFile)).toBe(false);
      expect(await pathExists(receiptFile)).toBe(false);
      expect(await pathExists(join(machine, 'fixture-proof'))).toBe(false);
      expect(await readFile(calls, 'utf8')).not.toContain('machine rm');
    } finally {
      core.close();
    }
  });

  for (const [label, body] of [
    ['cannot be read', listMachinesFails],
    ['is not a valid list', listMachines('[]')],
  ] as const) {
    checkUnreadableRegistration(label, body);
  }

  test('removes the record after a reachable core unregisters the fixture', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const core = await openCoreSocket();

    const calls = await writeFakeHc(
      `${listMachines(registeredMachines)}\n${removeMachine(join(manager, 'rm-fails'))}`,
    );

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(service));
    await writeReceipt(receipt(service));
    await writeFile(join(machine, 'fixture-proof'), 'kept\n');

    try {
      const down = await runDownWithFakeHc({
        FAKE_MANAGER_DIR: manager,
        PATH: pathWith(manager),
      });

      expect(down.exitCode).toBe(0);
      expect(await pathExists(stateFile)).toBe(false);
      expect(await pathExists(receiptFile)).toBe(false);
      expect(await pathExists(join(machine, 'fixture-proof'))).toBe(false);
      expect(await readFile(calls, 'utf8')).toContain('machine rm qa-remote');
    } finally {
      core.close();
    }
  });
});

describe('scripts/sandbox-machine launch receipt', () => {
  test('a pending record with a live unit and a receipt for another launch is a conflict', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service, { launchId: 'd'.repeat(32) }));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('a pending record with a live unit and a receipt for another invocation is a conflict', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service, { invocationId: 'b'.repeat(32) }));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('a pending record with an incomplete receipt and a live unit is a conflict', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt({ version: 1, launchId });

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('a pending record with an incomplete start job is a conflict', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));

    const down = await runDown({
      FAKE_JOB_RESULT: 'present',
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('cleans an abandoned pending record when no unit, job or cgroup remains', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).toBe(0);
    expect(await pathExists(stateFile)).toBe(false);
    expect(await pathExists(receiptFile)).toBe(false);
  });

  test('up refuses a generated service name with an incomplete start job', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await writeFakeSystemctl(manager);

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        check_capability() { return 0; }
        free_port() { echo 23456; }
        start_service() { touch "$STARTED"; }
        if up; then exit 1; fi
        [ ! -e "$STARTED" ] || exit 1
      `,
      {
        FAKE_JOB_RESULT: 'present',
        FAKE_MANAGER_DIR: manager,
        PATH: pathWith(manager),
        STARTED: started,
      },
    );

    expect(result.exitCode).toBe(0);
  });

  test('writes a one-shot launch receipt before execing sshd', async () => {
    const service = serviceName();
    const executed = join(await newTemporaryFolder('koja-machine-exec-'), 'executed');
    const fakeSshd = join(await newTemporaryFolder('koja-machine-sshd-'), 'sshd');

    await writeProgram(fakeSshd, `touch '${executed}'`);
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));

    const first = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        sshd_bin='${fakeSshd}'
        write_start_wrapper
        INVOCATION_ID='${'d'.repeat(32)}' '${machine}/start-fixture' '${launchId}'
      `,
    );

    expect(first.exitCode).toBe(0);
    expect(await Bun.file(executed).exists()).toBe(true);

    const saved = JSON.parse(await readFile(receiptFile, 'utf8')) as Record<string, string>;
    expect(saved['launchId']).toBe(launchId);
    expect(saved['invocationId']).toBe('d'.repeat(32));
    expect(saved['cgroup']).toStartWith('/');

    const second = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        sshd_bin='${fakeSshd}'
        write_start_wrapper
        INVOCATION_ID='${'e'.repeat(32)}' '${machine}/start-fixture' '${launchId}'
      `,
    );

    const secondSaved = JSON.parse(await readFile(receiptFile, 'utf8')) as Record<string, string>;
    expect(second.exitCode).not.toBe(0);
    expect(secondSaved['invocationId']).toBe('d'.repeat(32));
  });

  test('does not report success when a different invocation appears after stop', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      FAKE_STOP_REPLACE: '1',
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
  });
});

describe('scripts/sandbox-machine strict proof boundaries', () => {
  test('keeps a record whose cgroup is outside the user-manager subtree', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const cgroup = outsideCgroupFor(service);

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service, { ControlGroup: cgroup }));
    await writeOwnership(ownership(service, { cgroup }));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('does not recover a pending record whose receipt cgroup is outside the subtree', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const cgroup = outsideCgroupFor(service);

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service, { cgroup }));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('down refuses when artifact observation fails', async () => {
    await mkdir(machine, { recursive: true });

    const down = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        find() { return 1; }
        down
      `,
    );

    expect(down.exitCode).not.toBe(0);
  });

  test('up refuses when artifact observation fails', async () => {
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await mkdir(machine, { recursive: true });

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        find() { return 1; }
        require_up() { return 0; }
        check_capability() { touch "$STARTED"; }
        start_service() { touch "$STARTED"; }
        if up; then exit 1; fi
        [ ! -e "$STARTED" ] || exit 1
      `,
      { STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });

  test('down refuses a registration that is not valid JSON', async () => {
    const calls = join(await newTemporaryFolder('koja-machine-calls-'), 'calls');

    await mkdir(join(root, 'bin'), { recursive: true });
    await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');

    await writeProgram(
      join(root, 'bin', 'hc'),
      `printf '%s\\n' "$*" >>'${calls}'
printf "not-json\\n"`,
    );

    const down = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        sandbox() {
          if [ "$1" = hc ]; then
            shift
            PATH="$root/bin:$PATH" hc "$@"
          else
            return 1
          fi
        }
        down
      `,
    );

    expect(down.exitCode).not.toBe(0);
    expect(await readFile(calls, 'utf8')).not.toContain('machine rm');
  });

  test('up refuses a registration that is not valid JSON', async () => {
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');

    await mkdir(join(root, 'bin'), { recursive: true });
    await writeProgram(join(root, 'bin', 'herdr-app'), 'exit 0');
    await writeProgram(join(root, 'bin', 'hc'), 'printf "not-json\\n"');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        sandbox() {
          if [ "$1" = hc ]; then
            shift
            PATH="$root/bin:$PATH" hc "$@"
          else
            return 1
          fi
        }
        require_up() { return 0; }
        check_capability() { touch "$STARTED"; }
        start_service() { touch "$STARTED"; }
        if up; then exit 1; fi
        [ ! -e "$STARTED" ] || exit 1
      `,
      { PATH: pathWith(manager), STARTED: started },
    );

    expect(result.exitCode).toBe(0);
  });

  test('refuses to publish a receipt over a directory before launching sshd', async () => {
    const service = serviceName();
    const executed = join(await newTemporaryFolder('koja-machine-exec-'), 'executed');
    const fakeSshd = join(await newTemporaryFolder('koja-machine-sshd-'), 'sshd');

    await writeProgram(fakeSshd, `touch '${executed}'`);
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await mkdir(receiptFile, { recursive: true });

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        sshd_bin='${fakeSshd}'
        write_start_wrapper
        INVOCATION_ID='${'d'.repeat(32)}' '${machine}/start-fixture' '${launchId}'
      `,
    );

    expect(result.exitCode).not.toBe(0);
    expect(await pathExists(executed)).toBe(false);
  });

  test('keeps a record whose state file is not owner-only', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));
    await chmod(stateFile, 0o644);

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('keeps a record with an invalid boot ID', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { bootId: 'not-a-boot-id' }));

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('keeps a matching record from another boot and stops nothing', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const oldBoot = '00000000-0000-4000-8000-000000000000';
    const record = ownership(service, { bootId: oldBoot });

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(record);

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(JSON.parse(await readFile(stateFile, 'utf8'))).toEqual(record);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('keeps a pending record whose receipt is not owner-only', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service));
    await chmod(receiptFile, 0o644);

    const down = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(join(manager, 'calls'))).toBe(false);
  });

  test('does not report success when a start job remains after stop', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));

    const down = await runDown({
      FAKE_JOB_RESULT: 'present',
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
  });

  test('does not report success when post-stop job observation fails', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service));
    await writeOwnership(ownership(service));

    const down = await runDown({
      FAKE_JOB_RESULT: 'fail',
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).not.toBe(0);
    expect(await Bun.file(stateFile).exists()).toBe(true);
  });
});

describe('scripts/sandbox-machine unexpected app readiness success', () => {
  test('unwinds without waiting on the lock it already holds', async () => {
    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      lock_machine
      run_bounded() { return 0; }
      sandbox() {
        timeout 1 flock "$lock_file" true
      }
      set +e
      wait_for_app $(( $(now_ms) + 1000 ))
      status=$?
      set -e
      printf 'status=%s\\n' "$status"
      exit "$status"
    `);

    expect(result.exitCode).toBe(2);
    expect(result.output).toContain('unwinding');
  });

  test('aborts an unguarded setup failure before later setup and cleanup', async () => {
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');
    const later = join(await newTemporaryFolder('koja-machine-later-'), 'later');
    const cleanup = join(await newTemporaryFolder('koja-machine-cleanup-'), 'log');

    await mkdir(machine, { recursive: true });
    await writeFile(join(machine, 'host_key'), 'host');
    await writeFile(join(machine, 'client_key'), 'client');
    await writeFile(join(machine, 'client_key.pub'), 'public');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        fixture_has_artifacts() { return 1; }
        fixture_registered() { return 1; }
        check_capability() { return 0; }
        free_port() { echo 23456; }
        service_property() { echo not-found; }
        service_has_pending_job() { return 1; }
        write_state() { return 0; }
        write_sshd_config() { return 0; }
        write_login() { return 0; }
        write_ssh_config() { return 0; }
        install_client() { return 0; }
        copy_core() { return 7; }
        start_service() { touch "$STARTED"; }
        wait_for_ssh() { touch "$LATER"; }
        make_fixture() { touch "$LATER"; }
        add_machine() { touch "$LATER"; }
        sandbox() {
          if [ "$1" = down ]; then
            touch "$CLEANUP"
          fi
          return 0
        }
        run_up
      `,
      { CLEANUP: cleanup, LATER: later, STARTED: started },
    );

    expect(result.exitCode).toBe(7);
    expect(await pathExists(started)).toBe(false);
    expect(await pathExists(later)).toBe(false);
    expect(await pathExists(cleanup)).toBe(false);
  });

  test('cleans up once from the lock owner and reports failure', async () => {
    const cleanup = join(await newTemporaryFolder('koja-machine-cleanup-'), 'log');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        run_bounded() { return 0; }
        wait_for_core() { return 0; }
        check_machine_shell() { return 0; }
        up() { add_machine; }
        sandbox() {
          if [ "$1" = down ]; then
            if flock -n "$lock_file" true; then
              printf 'released\\n' >> "$CLEANUP"
            else
              printf 'held\\n' >> "$CLEANUP"
            fi
            return 0
          fi
          return 0
        }
        run_up
      `,
      { CLEANUP: cleanup },
    );

    expect(result.exitCode).toBe(2);
    expect(await readFile(cleanup, 'utf8')).toBe('released\n');
  });

  test('does not clean up on an ordinary app error', async () => {
    const cleanup = join(await newTemporaryFolder('koja-machine-cleanup-'), 'log');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        run_bounded() { printf 'some other app error'; return 1; }
        wait_for_core() { return 0; }
        check_machine_shell() { return 0; }
        up() { add_machine; }
        sandbox() {
          if [ "$1" = down ]; then
            touch "$CLEANUP"
          fi
          return 0
        }
        run_up
      `,
      { CLEANUP: cleanup },
    );

    expect(result.exitCode).toBe(1);
    expect(await pathExists(cleanup)).toBe(false);
  });

  test('does not clean up when up fails with status 2 for another reason', async () => {
    const cleanup = join(await newTemporaryFolder('koja-machine-cleanup-'), 'log');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        up() { return 2; }
        sandbox() {
          if [ "$1" = down ]; then
            touch "$CLEANUP"
          fi
          return 0
        }
        run_up
      `,
      { CLEANUP: cleanup },
    );

    expect(result.exitCode).toBe(2);
    expect(await pathExists(cleanup)).toBe(false);
  });

  test('keeps polling the connecting response without cleanup', async () => {
    const cleanup = join(await newTemporaryFolder('koja-machine-cleanup-'), 'log');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        run_bounded() { printf 'Herdr has no machine called qa-remote'; return 1; }
        up() { wait_for_app $(( $(now_ms) + 100 )); }
        sandbox() {
          if [ "$1" = down ]; then
            touch "$CLEANUP"
          fi
          return 0
        }
        run_up
      `,
      { CLEANUP: cleanup },
    );

    expect(result.exitCode).toBe(1);
    expect(await pathExists(cleanup)).toBe(false);
  });
});

describe('scripts/sandbox-machine interrupted fixture replacement', () => {
  test('the next up finishes an interrupted replacement', async () => {
    const manager = await writeGoneServiceFixture();
    const environment = { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) };

    const interrupted = await runBash(upCommand('check_capability'), environment);

    expect(interrupted.exitCode).toBe(130);
    await expectNoSetupWithoutRecord();

    const interruptedLaunch = (await readState()).launchId;
    const retry = await runBash(upCommand(null), environment);

    expect(retry.exitCode).toBe(0);
    expect((await readState()).launchId).not.toBe(interruptedLaunch);

    const down = await runDown(environment);

    expect(down.exitCode).toBe(0);
  });

  test('keeps the record when a replacement is interrupted after stopping a verified service', async () => {
    const manager = await writeLiveServiceFixture({ ActiveState: 'failed' });
    const environment = { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) };

    const interrupted = await runBash(upCommand('check_capability'), environment);

    expect(interrupted.exitCode).toBe(130);
    expect(await Bun.file(stateFile).exists()).toBe(true);
    expect(await pathExists(receiptFile)).toBe(false);

    const retry = await runBash(upCommand(null), environment);

    expect(retry.exitCode).toBe(0);
  });

  test('does not start a replacement when the machine cannot be unregistered', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const failFlag = join(await newTemporaryFolder('koja-machine-hc-'), 'rm-fails');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');
    const core = await openCoreSocket();

    const calls = await writeFakeHc(
      `${listMachines(registeredMachines)}\n${removeMachine(failFlag)}`,
    );

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(service));
    await writeReceipt(receipt(service));
    await writeFile(join(machine, 'fixture-proof'), 'kept\n');
    await writeFile(failFlag, '');

    try {
      const result = await runBash(
        `
          set -euo pipefail
          source '${machineScript}'
          sandbox() {
            if [ "$1" = hc ]; then
              shift
              PATH="$root/bin:$PATH" hc "$@"
            else
              return 1
            fi
          }
          require_up() { return 0; }
          check_capability() { touch "$STARTED"; }
          free_port() { echo 23456; }
          copy_core() { return 0; }
          start_service() { touch "$STARTED"; }
          wait_for_ssh() { return 0; }
          make_fixture() { return 0; }
          add_machine() { return 0; }
          up
        `,
        { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager), STARTED: started },
      );

      expect(result.exitCode).not.toBe(0);
      expect(result.output).toContain('fake rm failure 7');
      expect(await pathExists(started)).toBe(false);
      expect(await Bun.file(stateFile).exists()).toBe(true);
      expect(await readFile(calls, 'utf8')).toContain('machine rm qa-remote');
    } finally {
      core.close();
    }
  });

  for (const step of [
    'check_capability',
    'copy_core',
    'start_service',
    'wait_for_ssh',
    'make_fixture',
    'add_machine',
  ]) {
    test(`the next up resolves an interruption at ${step}`, async () => {
      const manager = await writeGoneServiceFixture();
      const environment = { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) };

      const interrupted = await runBash(upCommand(step), environment);

      expect(interrupted.exitCode).toBe(130);
      await expectNoSetupWithoutRecord();

      const interruptedLaunch = (await readState()).launchId;
      const retry = await runBash(upCommand(null), environment);

      expect(retry.exitCode).toBe(0);
      expect((await readState()).launchId).not.toBe(interruptedLaunch);
    });
  }
});

describe('scripts/sandbox-machine interrupted fixture removal', () => {
  test('the next down resolves an interruption while stopping the service', async () => {
    const manager = await writeLiveServiceFixture();
    const environment = { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) };

    const interrupted = await runBash(
      downCommand({ stop_verified_service: 'exit 130' }),
      environment,
    );

    expect(interrupted.exitCode).toBe(130);
    await expectNoSetupWithoutRecord();

    const retry = await runDown(environment);

    expect(retry.exitCode).toBe(0);
    expect(await pathExists(join(machine, 'fixture-proof'))).toBe(false);
  });

  test('the next down resolves an interruption while unregistering the fixture', async () => {
    const manager = await writeLiveServiceFixture();
    const environment = { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) };

    const interrupted = await runBash(downCommand({ unregister_machine: 'exit 130' }), environment);

    expect(interrupted.exitCode).toBe(130);
    await expectNoSetupWithoutRecord();

    const retry = await runDown(environment);

    expect(retry.exitCode).toBe(0);
    expect(await pathExists(join(machine, 'fixture-proof'))).toBe(false);
  });

  test('the next down resolves an interruption while setting the machine aside', async () => {
    const manager = await writeLiveServiceFixture();
    const mover = await newTemporaryFolder('koja-machine-mv-');

    await writeProgram(join(mover, 'mv'), 'exit 130');

    const interrupted = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(mover, manager),
    });

    expect(interrupted.exitCode).not.toBe(0);
    await expectNoSetupWithoutRecord();

    const retry = await runDown({ FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) });

    expect(retry.exitCode).toBe(0);
    expect(await pathExists(join(machine, 'fixture-proof'))).toBe(false);
  });

  test('the next down resolves an interruption before the discarded machine is removed', async () => {
    const manager = await writeLiveServiceFixture();
    const remover = await newTemporaryFolder('koja-machine-rm-');

    await writeInterruptingRm(remover, false);

    const interrupted = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(remover, manager),
    });

    expect(interrupted.exitCode).not.toBe(0);
    await expectNoSetupWithoutRecord();
    expect(await pathExists(join(root, 'machine.removing'))).toBe(true);

    const retry = await runDown({ FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) });

    expect(retry.exitCode).toBe(0);
    expect(await pathExists(join(root, 'machine.removing'))).toBe(false);
  });

  test('the next down resolves an interruption during the removal of the discarded machine', async () => {
    const manager = await writeLiveServiceFixture();
    const remover = await newTemporaryFolder('koja-machine-rm-');

    await writeInterruptingRm(remover, true);

    const interrupted = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(remover, manager),
    });

    expect(interrupted.exitCode).not.toBe(0);
    await expectNoSetupWithoutRecord();
    expect(await pathExists(join(root, 'machine.removing'))).toBe(true);

    const retry = await runDown({ FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) });

    expect(retry.exitCode).toBe(0);
    expect(await pathExists(join(root, 'machine.removing'))).toBe(false);
  });

  test('the next up resolves a removal that an interruption left without a record', async () => {
    const manager = await writeLiveServiceFixture();
    const remover = await newTemporaryFolder('koja-machine-rm-');

    await writeInterruptingRm(remover, false);

    const interrupted = await runDown({
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(remover, manager),
    });

    expect(interrupted.exitCode).not.toBe(0);
    await expectNoSetupWithoutRecord();
    expect(await pathExists(join(root, 'machine.removing'))).toBe(true);

    const retry = await runBash(upCommand(null), {
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(retry.exitCode).toBe(0);
    expect(await pathExists(join(root, 'machine.removing'))).toBe(false);
  });
});

describe('scripts/sandbox-machine pending start job', () => {
  test('waits for a start job to settle before treating the record as a conflict', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const marker = join(await newTemporaryFolder('koja-machine-job-'), 'pending');
    const invocation = 'b'.repeat(32);
    const unit = join(manager, `${service}.json`);
    const pendingUnit = join(manager, `${service}.json.pending`);

    await writeFakeSystemctl(manager);
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));
    await writeReceipt(receipt(service, { invocationId: invocation }));

    await writeFile(
      pendingUnit,
      JSON.stringify(unitProperties(service, { InvocationID: invocation })),
    );

    await writeFile(marker, '');

    const seen = join(await newTemporaryFolder('koja-machine-job-'), 'seen');

    spawnShell(
      `while [ ! -e '${seen}' ]; do sleep 0.02; done; mv '${pendingUnit}' '${unit}'; rm -f '${marker}'`,
    );

    const down = await runDown({
      FAKE_JOB_MARKER: marker,
      FAKE_JOB_SEEN: seen,
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).toBe(0);
    expect(await pathExists(stateFile)).toBe(false);
  }, 30_000);

  test('waits for the launch receipt of a service that is already loaded', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');
    const seen = join(await newTemporaryFolder('koja-machine-seen-'), 'seen');
    const invocation = 'b'.repeat(32);
    const lateReceipt = JSON.stringify(receipt(service, { invocationId: invocation }));

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service, { InvocationID: invocation }));
    await writeOwnership(ownership(service, { invocationId: '', cgroup: '' }));

    spawnShell(
      `while [ ! -e '${seen}' ]; do sleep 0.02; done; sleep 0.5; umask 077; printf '%s\\n' '${lateReceipt}' > '${receiptFile}.publishing'; mv '${receiptFile}.publishing' '${receiptFile}'`,
    );

    const down = await runDown({
      FAKE_SHOW_MARKER: seen,
      FAKE_MANAGER_DIR: manager,
      PATH: pathWith(manager),
    });

    expect(down.exitCode).toBe(0);
    expect(await pathExists(stateFile)).toBe(false);
  }, 30_000);
});

describe('scripts/sandbox-machine discarded folder', () => {
  test('down fails when the discarded folder of an earlier removal cannot be removed', async () => {
    const rmFolder = await newTemporaryFolder('koja-machine-rm-');
    const leftover = join(root, 'machine.removing', 'leftover');

    await writeFakeRm(rmFolder);
    await mkdir(join(root, 'machine.removing'), { recursive: true });
    await writeFile(leftover, 'left\n');

    const down = await runDown({ PATH: pathWith(rmFolder) });

    expect(down.exitCode).not.toBe(0);
    expect(await pathExists(leftover)).toBe(true);

    const retry = await runDown({ PATH: pathWith() });

    expect(retry.exitCode).toBe(0);
    expect(await pathExists(leftover)).toBe(false);
  });

  test('up fails before setup when the discarded folder of an earlier removal cannot be removed', async () => {
    const rmFolder = await newTemporaryFolder('koja-machine-rm-');
    const started = join(await newTemporaryFolder('koja-machine-started-'), 'started');
    const leftover = join(root, 'machine.removing', 'leftover');

    await writeFakeRm(rmFolder);
    await mkdir(join(root, 'machine.removing'), { recursive: true });
    await writeFile(leftover, 'left\n');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        require_up() { return 0; }
        check_capability() { touch "$STARTED"; }
        up
      `,
      { PATH: pathWith(rmFolder), STARTED: started },
    );

    expect(result.exitCode).not.toBe(0);
    expect(await pathExists(started)).toBe(false);
    expect(await pathExists(leftover)).toBe(true);
  });
});

describe('scripts/sandbox-machine fixture', () => {
  test('creates the fixture without writing into the enclosing repository', async () => {
    const initialized = await run(['git', 'init', '-q', '--template=', root]);

    expect(initialized.exitCode).toBe(0);

    const rootConfig = await readFile(join(root, '.git', 'config'), 'utf8');

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        export GIT_DIR='${root}/.git'
        export GIT_WORK_TREE='${root}'
        export GIT_COMMON_DIR='${root}/.git'
        export GIT_INDEX_FILE='${root}/.git/index'
        make_fixture
      `,
    );

    expect(result.exitCode).toBe(0);
    expect(await readFile(join(root, '.git', 'config'), 'utf8')).toBe(rootConfig);

    const enclosingName = await run([
      'git',
      'config',
      '--file',
      join(root, '.git', 'config'),
      '--get',
      'user.name',
    ]);

    expect(enclosingName.exitCode).toBe(1);

    const fixtureGit = join(fixture, '.git');
    const entry = await lstat(fixtureGit);

    expect(entry.isDirectory()).toBe(true);

    const fixtureName = await run(['git', '--git-dir', fixtureGit, 'config', 'user.name']);
    const branch = await run(['git', '--git-dir', fixtureGit, 'symbolic-ref', '--short', 'HEAD']);
    const commits = await run(['git', '--git-dir', fixtureGit, 'rev-list', '--count', 'HEAD']);

    const enclosingHead = await run([
      'git',
      '--git-dir',
      join(root, '.git'),
      'rev-parse',
      '--verify',
      'HEAD',
    ]);

    const rootIndex = await run(['git', '--git-dir', join(root, '.git'), 'ls-files']);
    const fixtureIndex = await run(['git', '--git-dir', fixtureGit, 'ls-files']);

    expect(fixtureName.output.trim()).toBe('QA Fixture');
    expect(branch.output.trim()).toBe('remote-branch');
    expect(commits.output.trim()).toBe('1');
    expect(enclosingHead.exitCode).not.toBe(0);
    expect(rootIndex.output).toBe('');
    expect(fixtureIndex.output.trim()).toBe('README.md');
  });

  test('reuses the fixture on a second call', async () => {
    const first = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(first.exitCode).toBe(0);

    const fixtureGit = join(fixture, '.git');
    const config = await readFile(join(fixtureGit, 'config'));
    const head = await readFile(join(fixtureGit, 'HEAD'));
    const commits = await run(['git', '--git-dir', fixtureGit, 'rev-list', '--count', 'HEAD']);
    const marker = join(fixtureGit, 'reuse-marker');
    const markerBytes = Buffer.from('reuse\n');

    await writeFile(marker, markerBytes);

    const second = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(second.exitCode).toBe(0);
    expect(Buffer.compare(await readFile(join(fixtureGit, 'config')), config)).toBe(0);
    expect(Buffer.compare(await readFile(join(fixtureGit, 'HEAD')), head)).toBe(0);
    expect(Buffer.compare(await readFile(marker), markerBytes)).toBe(0);

    const laterCommits = await run(['git', '--git-dir', fixtureGit, 'rev-list', '--count', 'HEAD']);

    expect(laterCommits.output).toBe(commits.output);
    expect(commits.output.trim()).toBe('1');
  });

  test('rebuilds a fixture whose setup stopped before its commit', async () => {
    const unfinished = await run([fixtureRepoScript, fixture, 'remote-branch']);

    expect(unfinished.exitCode).toBe(0);

    const setAside = join(machine, 'remote-fixture.unfinished');
    const runFile = join(fixture, 'qa-run-file');

    await writeFile(runFile, 'qa\n');

    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(result.exitCode).toBe(0);
    expect(result.output).toContain(fixture);
    expect(result.output).toContain(setAside);
    expect(await readFile(join(setAside, 'qa-run-file'), 'utf8')).toBe('qa\n');

    const fixtureGit = join(fixture, '.git');
    const commits = await run(['git', '--git-dir', fixtureGit, 'rev-list', '--count', 'HEAD']);
    const tracked = await run(['git', '--git-dir', fixtureGit, 'ls-files']);

    const tree = await run([
      'git',
      '--git-dir',
      fixtureGit,
      'ls-tree',
      '-r',
      '--name-only',
      'HEAD',
    ]);

    const fixtureName = await run(['git', '--git-dir', fixtureGit, 'config', 'user.name']);

    expect(commits.output.trim()).toBe('1');
    expect(tracked.output.trim()).toBe('README.md');
    expect(tree.output.trim()).toBe('README.md');
    expect(fixtureName.output.trim()).toBe('QA Fixture');
  });

  test('refuses to rebuild when an earlier unfinished fixture is still set aside', async () => {
    const unfinished = await run([fixtureRepoScript, fixture, 'remote-branch']);

    expect(unfinished.exitCode).toBe(0);

    const setAside = join(machine, 'remote-fixture.unfinished');
    const setAsideFile = join(setAside, 'earlier-file');
    const runFile = join(fixture, 'qa-run-file');

    await mkdir(setAside, { recursive: true });
    await writeFile(setAsideFile, 'earlier\n');
    await writeFile(runFile, 'qa\n');

    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(fixture);
    expect(result.output).toContain(setAside);
    expect(await readFile(setAsideFile, 'utf8')).toBe('earlier\n');
    expect(await readFile(runFile, 'utf8')).toBe('qa\n');
    expect(await pathExists(join(fixture, '.git'))).toBe(true);
  });

  test('refuses to rebuild when the unfinished fixture cannot be set aside', async () => {
    const unfinished = await run([fixtureRepoScript, fixture, 'remote-branch']);

    expect(unfinished.exitCode).toBe(0);

    await writeProgram(join(guards, 'mv'), 'exit 1');

    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(fixture);
    expect(await pathExists(join(fixture, '.git'))).toBe(true);
    expect(await pathExists(join(fixture, 'README.md'))).toBe(false);
    expect(await pathExists(join(machine, 'remote-fixture.unfinished'))).toBe(false);
  });

  test('refuses to rebuild when a dangling symlink is set aside', async () => {
    const unfinished = await run([fixtureRepoScript, fixture, 'remote-branch']);

    expect(unfinished.exitCode).toBe(0);

    const setAside = join(machine, 'remote-fixture.unfinished');
    const missing = join(root, 'missing-set-aside');

    await symlink(missing, setAside);

    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(fixture);
    expect(result.output).toContain(setAside);
    expect(await pathExists(join(fixture, '.git'))).toBe(true);
    expect((await lstat(setAside)).isSymbolicLink()).toBe(true);
    expect(await readlink(setAside)).toBe(missing);
  });

  test('reuses a finished fixture whose current branch has no commit', async () => {
    const first = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(first.exitCode).toBe(0);

    const fixtureGit = join(fixture, '.git');

    const orphan = await run([
      'git',
      '--git-dir',
      fixtureGit,
      '--work-tree',
      fixture,
      'switch',
      '-q',
      '--orphan',
      'qa-empty-branch',
    ]);

    const runFile = join(fixture, 'qa-run-file');

    expect(orphan.exitCode).toBe(0);

    await writeFile(runFile, 'qa\n');

    const second = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(second.exitCode).toBe(0);
    expect(await pathExists(runFile)).toBe(true);

    const head = await run(['git', '--git-dir', fixtureGit, 'symbolic-ref', 'HEAD']);

    const commits = await run([
      'git',
      '--git-dir',
      fixtureGit,
      'rev-list',
      '--count',
      'refs/heads/remote-branch',
    ]);

    expect(head.output.trim()).toBe('refs/heads/qa-empty-branch');
    expect(commits.output.trim()).toBe('1');
  });

  test('reuses a fixture whose only remaining history is the reflog', async () => {
    const first = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(first.exitCode).toBe(0);

    const fixtureGit = join(fixture, '.git');
    const commit = await run(['git', '--git-dir', fixtureGit, 'rev-parse', 'HEAD']);

    const detached = await run([
      'git',
      '--git-dir',
      fixtureGit,
      '--work-tree',
      fixture,
      'switch',
      '-q',
      '--detach',
    ]);

    expect(detached.exitCode).toBe(0);

    const deleted = await run(['git', '--git-dir', fixtureGit, 'branch', '-D', 'remote-branch']);

    expect(deleted.exitCode).toBe(0);

    const orphan = await run([
      'git',
      '--git-dir',
      fixtureGit,
      '--work-tree',
      fixture,
      'switch',
      '-q',
      '--orphan',
      'qa-empty-branch',
    ]);

    const runFile = join(fixture, 'qa-run-file');

    expect(orphan.exitCode).toBe(0);

    await writeFile(runFile, 'qa\n');

    const second = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(second.exitCode).toBe(0);
    expect(await pathExists(runFile)).toBe(true);

    const reached = await run([
      'git',
      '--git-dir',
      fixtureGit,
      'rev-list',
      '-n',
      '1',
      '--all',
      '--reflog',
    ]);

    expect(reached.output.trim()).toBe(commit.output.trim());
  });

  test.skipIf(process.getuid?.() === 0)(
    'refuses a fixture whose reflog cannot be read',
    async () => {
      const built = await runBash(`
        set -euo pipefail
        source '${machineScript}'
        make_fixture
      `);

      expect(built.exitCode).toBe(0);

      const fixtureGit = join(fixture, '.git');
      const runFile = join(fixture, 'qa-run-file');
      const reflog = join(fixtureGit, 'logs', 'HEAD');

      await writeFile(runFile, 'qa\n');
      await chmod(reflog, 0o000);

      let result: { exitCode: number; output: string };

      try {
        result = await runBash(`
          set -euo pipefail
          source '${machineScript}'
          make_fixture
        `);
      } finally {
        await chmod(reflog, 0o600);
      }

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain(fixture);
      expect(result.output).toContain(reflog);
      expect(await pathExists(runFile)).toBe(true);
      expect(await pathExists(reflog)).toBe(true);
    },
  );

  test.skipIf(process.getuid?.() === 0)(
    'refuses a fixture whose nested reflog directory cannot be read',
    async () => {
      const built = await runBash(`
        set -euo pipefail
        source '${machineScript}'
        make_fixture
      `);

      expect(built.exitCode).toBe(0);

      const fixtureGit = join(fixture, '.git');

      const orphan = await run([
        'git',
        '--git-dir',
        fixtureGit,
        '--work-tree',
        fixture,
        'switch',
        '-q',
        '--orphan',
        'qa-empty-branch',
      ]);

      expect(orphan.exitCode).toBe(0);

      const nestedLogs = join(fixtureGit, 'logs', 'refs', 'heads');
      const runFile = join(fixture, 'qa-run-file');

      await rm(join(fixtureGit, 'logs', 'HEAD'), { force: true });
      await rm(join(fixtureGit, 'refs', 'heads', 'remote-branch'), { force: true });
      await writeFile(runFile, 'qa\n');
      await chmod(nestedLogs, 0o000);

      let result: { exitCode: number; output: string };

      try {
        result = await runBash(`
          set -euo pipefail
          source '${machineScript}'
          make_fixture
        `);
      } finally {
        await chmod(nestedLogs, 0o755);
      }

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain(fixture);
      expect(result.output).toContain(nestedLogs);
      expect(await pathExists(fixture)).toBe(true);
      expect(await pathExists(runFile)).toBe(true);
      expect(await pathExists(nestedLogs)).toBe(true);
    },
  );

  test.skipIf(process.getuid?.() === 0)(
    'refuses a fixture whose refs directory cannot be read',
    async () => {
      const built = await runBash(`
        set -euo pipefail
        source '${machineScript}'
        make_fixture
      `);

      expect(built.exitCode).toBe(0);

      const fixtureGit = join(fixture, '.git');
      const refs = join(fixtureGit, 'refs', 'heads');
      const runFile = join(fixture, 'qa-run-file');

      const orphan = await run([
        'git',
        '--git-dir',
        fixtureGit,
        '--work-tree',
        fixture,
        'switch',
        '-q',
        '--orphan',
        'qa-empty-branch',
      ]);

      expect(orphan.exitCode).toBe(0);

      await rm(join(fixtureGit, 'logs'), { recursive: true });
      await writeFile(runFile, 'qa\n');
      await chmod(refs, 0o000);

      let result: { exitCode: number; output: string };

      try {
        result = await runBash(`
          set -euo pipefail
          source '${machineScript}'
          make_fixture
        `);
      } finally {
        await chmod(refs, 0o755);
      }

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain(fixture);
      expect(result.output).toContain(refs);
      expect(await pathExists(fixture)).toBe(true);
      expect(await pathExists(runFile)).toBe(true);
      expect(await pathExists(refs)).toBe(true);
    },
  );

  test.skipIf(process.getuid?.() === 0)('refuses a fixture whose HEAD cannot be read', async () => {
    const built = await runBash(`
        set -euo pipefail
        source '${machineScript}'
        make_fixture
      `);

    expect(built.exitCode).toBe(0);

    const head = join(fixture, '.git', 'HEAD');
    const runFile = join(fixture, 'qa-run-file');

    await writeFile(runFile, 'qa\n');
    await chmod(head, 0o000);

    let result: { exitCode: number; output: string };

    try {
      result = await runBash(`
          set -euo pipefail
          source '${machineScript}'
          make_fixture
        `);
    } finally {
      await chmod(head, 0o600);
    }

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(fixture);
    expect(result.output).toContain(head);
    expect(await pathExists(fixture)).toBe(true);
    expect(await pathExists(join(fixture, '.git'))).toBe(true);
    expect(await pathExists(runFile)).toBe(true);
  });

  test('refuses a fixture whose refs directory is a symlink', async () => {
    const built = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(built.exitCode).toBe(0);

    const fixtureGit = join(fixture, '.git');
    const refsHeads = join(fixtureGit, 'refs', 'heads');
    const movedHeads = join(fixture, 'qa-refs-heads');

    await rename(refsHeads, movedHeads);
    await symlink(movedHeads, refsHeads);

    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(fixture);
    expect(result.output).toContain(refsHeads);
    expect(await pathExists(join(fixtureGit, 'HEAD'))).toBe(true);
    expect((await lstat(refsHeads)).isSymbolicLink()).toBe(true);
    expect(await readlink(refsHeads)).toBe(movedHeads);
    expect(await pathExists(join(movedHeads, 'remote-branch'))).toBe(true);
  });

  test('refuses a fixture whose refs directory symlink ends in .lock', async () => {
    const built = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(built.exitCode).toBe(0);

    const fixtureGit = join(fixture, '.git');
    const heads = join(fixtureGit, 'refs', 'heads');
    const movedHeads = join(fixture, 'qa-refs-heads');
    const link = join(heads, 'qa-link.lock');

    await rename(heads, movedHeads);
    await mkdir(heads);
    await symlink(movedHeads, link);

    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(fixture);
    expect(result.output).toContain(link);
    expect(await pathExists(join(fixtureGit, 'HEAD'))).toBe(true);
    expect((await lstat(link)).isSymbolicLink()).toBe(true);
    expect(await readlink(link)).toBe(movedHeads);
    expect(await pathExists(join(movedHeads, 'remote-branch'))).toBe(true);
  });

  test.skipIf(process.getuid?.() === 0)(
    'reuses a fixture whose ref lock file cannot be read',
    async () => {
      const built = await runBash(`
        set -euo pipefail
        source '${machineScript}'
        make_fixture
      `);

      expect(built.exitCode).toBe(0);

      const fixtureGit = join(fixture, '.git');
      const runFile = join(fixture, 'qa-run-file');
      const lockFile = join(fixtureGit, 'refs', 'heads', 'remote-branch.lock');

      await writeFile(runFile, 'qa\n');
      await writeFile(lockFile, '');
      await chmod(lockFile, 0o000);

      let result: { exitCode: number; output: string };

      try {
        result = await runBash(`
          set -euo pipefail
          source '${machineScript}'
          make_fixture
        `);
      } finally {
        await chmod(lockFile, 0o600);
      }

      expect(result.exitCode).toBe(0);
      expect(await pathExists(fixture)).toBe(true);
      expect(await pathExists(join(fixtureGit, 'HEAD'))).toBe(true);
      expect(await pathExists(runFile)).toBe(true);
    },
  );

  test('refuses a fixture whose Git repository cannot be read', async () => {
    const fixtureGit = join(fixture, '.git');

    await mkdir(fixtureGit, { recursive: true });

    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(fixture);
    expect(await pathExists(fixtureGit)).toBe(true);
    expect(await pathExists(join(fixture, 'README.md'))).toBe(false);
  });

  test('refuses a fixture path that is a symlink or not a folder', async () => {
    const target = join(root, 'other-fixture');

    await mkdir(join(machine, 'home'), { recursive: true });
    await mkdir(target, { recursive: true });
    await writeFile(fixture, 'not a folder\n');

    const asFile = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(asFile.exitCode).toBe(1);
    expect(asFile.output).toContain(fixture);
    expect((await lstat(fixture)).isFile()).toBe(true);

    await rm(fixture);
    await symlink(target, fixture);

    const asLink = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(asLink.exitCode).toBe(1);
    expect(asLink.output).toContain(fixture);
    expect((await lstat(fixture)).isSymbolicLink()).toBe(true);
    expect(await pathExists(join(target, '.git'))).toBe(false);
    expect(await pathExists(join(target, 'README.md'))).toBe(false);
  });

  test('completes a fixture folder whose setup stopped before git init', async () => {
    const leftover = join(fixture, 'qa-leftover');

    await mkdir(fixture, { recursive: true });
    await writeFile(leftover, 'qa\n');

    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(result.exitCode).toBe(0);
    expect(result.output).toContain(fixture);
    expect(await pathExists(leftover)).toBe(true);

    const fixtureGit = join(fixture, '.git');
    const commits = await run(['git', '--git-dir', fixtureGit, 'rev-list', '--count', 'HEAD']);
    const tracked = await run(['git', '--git-dir', fixtureGit, 'ls-files']);

    expect(commits.output.trim()).toBe('1');
    expect(tracked.output.trim()).toBe('README.md');
  });

  test('passes the fixture origin when SANDBOX_FIXTURE_ORIGIN is set', async () => {
    const origin = 'https://example.invalid/qa/remote-fixture.git';

    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        make_fixture
      `,
      { SANDBOX_FIXTURE_ORIGIN: origin },
    );

    expect(result.exitCode).toBe(0);

    const configured = await run([
      'git',
      '--git-dir',
      join(fixture, '.git'),
      'config',
      '--get',
      'remote.origin.url',
    ]);

    expect(configured.output.trim()).toBe(origin);
  });

  test('leaves the fixture origin unset when SANDBOX_FIXTURE_ORIGIN is not set', async () => {
    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(result.exitCode).toBe(0);

    const configured = await run([
      'git',
      '--git-dir',
      join(fixture, '.git'),
      'config',
      '--get',
      'remote.origin.url',
    ]);

    expect(configured.exitCode).toBe(1);
  });

  test('refuses a fixture whose .git is a symlink to another repository', async () => {
    const other = join(root, 'other-repository');

    const otherEntry = await run(['git', 'init', '-q', '--template=', other]);

    expect(otherEntry.exitCode).toBe(0);

    const enclosingEntry = await run(['git', 'init', '-q', '--template=', root]);

    expect(enclosingEntry.exitCode).toBe(0);

    const otherConfig = await readFile(join(other, '.git', 'config'));
    const otherHead = await readFile(join(other, '.git', 'HEAD'));
    const enclosingConfig = await readFile(join(root, '.git', 'config'));
    const enclosingHead = await readFile(join(root, '.git', 'HEAD'));

    await mkdir(fixture, { recursive: true });
    await symlink(join(other, '.git'), join(fixture, '.git'));

    const result = await runBash(`
      set -euo pipefail
      source '${machineScript}'
      make_fixture
    `);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(await realpath(fixture));

    const link = await lstat(join(fixture, '.git'));

    expect(link.isSymbolicLink()).toBe(true);
    expect(await readlink(join(fixture, '.git'))).toBe(join(other, '.git'));
    expect(Buffer.compare(await readFile(join(other, '.git', 'config')), otherConfig)).toBe(0);
    expect(Buffer.compare(await readFile(join(other, '.git', 'HEAD')), otherHead)).toBe(0);
    expect(await pathExists(join(other, '.git', 'index'))).toBe(false);
    expect(Buffer.compare(await readFile(join(root, '.git', 'config')), enclosingConfig)).toBe(0);
    expect(Buffer.compare(await readFile(join(root, '.git', 'HEAD')), enclosingHead)).toBe(0);
    expect(await pathExists(join(root, '.git', 'index'))).toBe(false);
  });
});

describe('scripts/sandbox-machine state verification', () => {
  test('leaves the caller errexit setting alone', async () => {
    const service = serviceName();
    const manager = await newTemporaryFolder('koja-machine-manager-');

    await writeFakeSystemctl(manager);
    await writeUnit(manager, service, unitProperties(service, { InvocationID: 'b'.repeat(32) }));
    await writeOwnership(ownership(service));

    // The unit's invocation differs from the record, so verification fails at once.
    const result = await runBash(
      `
        set -euo pipefail
        source '${machineScript}'
        set +e
        read_and_verify_state
        status=$?
        case $- in
          *e*) exit 1 ;;
        esac
        printf 'status=%s\\n' "$status"
      `,
      { FAKE_MANAGER_DIR: manager, PATH: pathWith(manager) },
    );

    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('status=1');
  });
});

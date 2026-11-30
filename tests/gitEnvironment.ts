const fallbackLocalNames = [
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_CONFIG',
  'GIT_CONFIG_PARAMETERS',
  'GIT_CONFIG_COUNT',
  'GIT_OBJECT_DIRECTORY',
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_GRAFT_FILE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_REPLACE_REF_BASE',
  'GIT_PREFIX',
  'GIT_SHALLOW_FILE',
  'GIT_COMMON_DIR',
];

let cachedLocalNames: Set<string> | undefined;

const parseLocalNames = (): string[] => {
  try {
    const result = Bun.spawnSync(['git', 'rev-parse', '--local-env-vars'], {
      stdout: 'pipe',
      stderr: 'pipe',
    });

    if (result.exitCode !== 0) {
      return fallbackLocalNames;
    }

    const names = result.stdout
      .toString()
      .split('\n')
      .map((name) => name.trim())
      .filter((name) => name !== '');

    return names.length === 0 ? fallbackLocalNames : names;
  } catch {
    return fallbackLocalNames;
  }
};

const readLocalNames = (): Set<string> => {
  cachedLocalNames ??= new Set(parseLocalNames());

  return cachedLocalNames;
};

const isGitLocalEnvironmentName = (name: string): boolean =>
  readLocalNames().has(name) || name.startsWith('GIT_CONFIG_');

export const withoutGitEnvironment = (
  environment: Record<string, string | undefined>,
): Record<string, string> => {
  // Git reads no user or system config here, so a developer's global settings cannot change a fixture.
  const cleaned: Record<string, string> = {
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };

  for (const [name, value] of Object.entries(environment)) {
    if (value !== undefined && !isGitLocalEnvironmentName(name)) {
      cleaned[name] = value;
    }
  }

  return cleaned;
};

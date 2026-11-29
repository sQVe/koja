export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const recordOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

// A null prototype keeps ids such as __proto__ as own keys.
export const emptyRecord = <T>(): Record<string, T> => {
  const record: Record<string, T> = {};

  Object.setPrototypeOf(record, null);

  return record;
};

export const hasOnlyKeys = (fields: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(fields).length === keys.length && keys.every((key) => Object.hasOwn(fields, key));

export const stringOf = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

export const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const stringListOf = (value: unknown): string[] =>
  listOf(value).filter((entry): entry is string => typeof entry === 'string');

export const numberOf = (value: unknown): number | null =>
  typeof value === 'number' ? value : null;

export type Json = Record<string, unknown>;

export const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null;

export const asRecord = (value: unknown): Json =>
  isRecord(value) ? value : {};

export const asString = (value: unknown): string =>
  typeof value === 'string' ? value : '';

export const getPath = (value: unknown, ...path: string[]): unknown =>
  path.reduce((node, key) => asRecord(node)[key], value);

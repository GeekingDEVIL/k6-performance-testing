/** Globals k6 provides at runtime that @types/k6 does not declare (we deliberately do not pull in the DOM lib). */
declare const console: {
  log(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  debug(...args: unknown[]): void;
};

/** WebCrypto is a global in k6 >= 1.0. */
declare const crypto: {
  randomUUID(): string;
  getRandomValues<T extends ArrayBufferView>(array: T): T;
};

/* eslint-disable no-console */
const enabled = import.meta.env.DEV;

/** Console logging that is silent in production builds. */
export const logger = {
  log: (...args: unknown[]) => enabled && console.log(...args),
  warn: (...args: unknown[]) => enabled && console.warn(...args),
  error: (...args: unknown[]) => enabled && console.error(...args),
};

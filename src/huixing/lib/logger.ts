/**
 * Logger utility.
 *
 * Provides structured logging with context tagging.
 * Currently wraps `console` but can be wired to Sentry/Datadog later.
 *
 * Usage:
 *   logger.error('UserService', err)
 *   logger.warn('ApiClient', 'Rate limit approaching', { remaining: 3 })
 *   logger.info('ChatPanel', 'Stream connected')
 */

type LogLevel = 'error' | 'warn' | 'info' | 'debug';

function formatMessage(context: string, message: string): string {
  return `[${context}] ${message}`;
}

function shouldLog(level: LogLevel): boolean {
  if (import.meta.env.PROD) {
    // In production only show error and warn
    return level === 'error' || level === 'warn';
  }
  return true;
}

export const logger = {
  error(context: string, err: unknown, ...rest: unknown[]): void {
    if (!shouldLog('error')) return;
    const message =
      err instanceof Error ? err.message : typeof err === 'string' ? err : 'Unknown error';
    console.error(formatMessage(context, message), err, ...rest);
  },

  warn(context: string, message: string, ...rest: unknown[]): void {
    if (!shouldLog('warn')) return;
    console.warn(formatMessage(context, message), ...rest);
  },

  info(context: string, message: string, ...rest: unknown[]): void {
    if (!shouldLog('info')) return;
    console.info(formatMessage(context, message), ...rest);
  },

  debug(context: string, message: string, ...rest: unknown[]): void {
    if (!shouldLog('debug')) return;
    console.debug(formatMessage(context, message), ...rest);
  },
};

export default logger;
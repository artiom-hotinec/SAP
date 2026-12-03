import { ConsoleLogger, LogLevel } from '@nestjs/common';
import type { LogLevelName } from '../../config/env.validation.js';
import { getRequestId } from '../request-context/request-context.js';

// LOG_LEVEL is a threshold: 'warn' means warn and everything more severe.
const ORDER: LogLevel[] = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'];

export const resolveLogLevels = (level: LogLevelName): LogLevel[] => {
  return ORDER.slice(0, ORDER.indexOf(level) + 1);
};

export class AppLogger extends ConsoleLogger {
  // JSON mode (production): add a `requestId` field to the record.
  protected getJsonLogObject(
    ...args: Parameters<ConsoleLogger['getJsonLogObject']>
  ) {
    const record = super.getJsonLogObject(...args);
    const requestId = getRequestId();
    return requestId ? { ...record, requestId } : record;
  }

  // Text mode (development): "[Context] [requestId] message".
  protected formatContext(context: string): string {
    const requestId = getRequestId();
    return super.formatContext(context) + (requestId ? `[${requestId}] ` : '');
  }
}

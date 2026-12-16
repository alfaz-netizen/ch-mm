import fs from 'node:fs';
import path from 'node:path';
import { redactLogText } from '../shared/privacy';

export class Logger {
  private logFilePath: string | null = null;

  init(userDataDir: string): void {
    const logsDir = path.join(userDataDir, 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    this.logFilePath = path.join(logsDir, 'privateshield.log');
  }

  private write(level: 'INFO' | 'WARN' | 'ERROR', scope: string, message: string, meta?: unknown): void {
    const ts = new Date().toISOString();
    const safeMsg = redactLogText(message);
    let metaStr = '';
    if (meta !== undefined) {
      try {
        metaStr = ' ' + redactLogText(JSON.stringify(meta));
      } catch {
        metaStr = ' [unserializable-meta]';
      }
    }
    const line = `[${ts}] [${level}] [${scope}] ${safeMsg}${metaStr}\n`;
    if (this.logFilePath) {
      try {
        fs.appendFileSync(this.logFilePath, line, 'utf8');
      } catch {
        // Ignore disk logging failure so browser remains responsive
      }
    }
  }

  info(scope: string, message: string, meta?: unknown): void {
    this.write('INFO', scope, message, meta);
  }

  warn(scope: string, message: string, meta?: unknown): void {
    this.write('WARN', scope, message, meta);
  }

  error(scope: string, message: string, meta?: unknown): void {
    this.write('ERROR', scope, message, meta);
  }
}

export const logger = new Logger();

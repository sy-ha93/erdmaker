import type { Page } from '@playwright/test';

/** One line of `__erd.commands()` (F10 appendix F `CommandLogEntry`). */
export type LogLine =
  | {
      seq: number;
      kind: 'execute';
      origin: 'ui' | 'debug';
      model: string;
      command: unknown;
      ok: boolean;
      code?: string;
      id?: string;
      ids?: (string | null)[];
      changed?: boolean;
    }
  | {
      seq: number;
      kind: 'undo' | 'redo';
      origin: 'ui' | 'debug';
      model: string;
      ok: boolean;
      code?: string;
    }
  | { seq: number; kind: 'reset'; model: string; reason: string };

/** `__erd.execute`'s answer (F10 appendix F `EditResult`). */
export type PageEditResult =
  | { ok: true; id?: string; ids?: (string | null)[]; changed: boolean }
  | { ok: false; code: string; message: string; index?: number };

interface PageEditErd {
  commands(): readonly LogLine[];
  execute(command: unknown): Promise<PageEditResult>;
}

/** The whole command log, oldest first. */
export const commandLog = (page: Page): Promise<LogLine[]> =>
  page.evaluate(() =>
    [...(window as unknown as { __erd: PageEditErd }).__erd.commands()].map(
      (line) => ({ ...line }),
    ),
  );

/** The `seq` of the log's last line, 0 with none: `logSince` gives what comes after it. */
export async function logMark(page: Page): Promise<number> {
  return (await commandLog(page)).at(-1)?.seq ?? 0;
}

/** The log's lines after the line `mark`. */
export async function logSince(page: Page, mark: number): Promise<LogLine[]> {
  return (await commandLog(page)).filter((line) => line.seq > mark);
}

/** Runs `command` through `__erd.execute` (origin `debug`, F10 FR-18). */
export const debugExecute = (
  page: Page,
  command: unknown,
): Promise<PageEditResult> =>
  page.evaluate(
    (command) =>
      (window as unknown as { __erd: PageEditErd }).__erd.execute(command),
    command,
  );

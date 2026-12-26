import { type ApiEvent, MAIN_ONLY_WRITES, SERVICE_METHODS, type ServiceMethod } from '../../shared/ipc';
import type { CloakedApi } from '../../shared/types';

type Requests = Omit<CloakedApi, ApiEvent>;
type AnyMethod = (...args: unknown[]) => Promise<unknown>;

let pendingWrites = 0;

/** The main process announces a change before it answers the write that caused it. */
export const isOwnWritePending = (): boolean => pendingWrites > 0;

const trackWrite =
  (method: AnyMethod): AnyMethod =>
  async (...args) => {
    pendingWrites++;
    try {
      return await method(...args);
    } finally {
      pendingWrites--;
    }
  };

/** `window.cloaked`, plus bookkeeping that tells our own writes from those of the MCP server. */
export const api = {
  ...window.cloaked,
  ...Object.fromEntries(
    [...Object.keys(SERVICE_METHODS).filter((name) => SERVICE_METHODS[name as ServiceMethod] === 'write'), ...MAIN_ONLY_WRITES]
      .map((name) => [name, trackWrite(window.cloaked[name as keyof Requests] as AnyMethod)]),
  ),
} as Window['cloaked'];

/** Readable text for an error; `Invalid input: fromNumber: …` becomes `From number: …`. */
export function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (!message.startsWith('Invalid input: ')) return message;
  return message
    .slice('Invalid input: '.length)
    .replace(/(^|; )([a-z]\w*)(?:\.\d+)?: /g, (_match, start: string, field: string) => {
      const words = field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
      return `${start}${words[0]!.toUpperCase()}${words.slice(1)}: `;
    });
}

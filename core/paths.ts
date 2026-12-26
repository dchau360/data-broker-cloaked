import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const APP_DIR_NAME = 'cloaked-desktop';
export const DB_FILE_NAME = 'cloaked.db';

/** Same location as Electron's `app.getPath('userData')` for an app named `cloaked-desktop`. */
export function defaultDataDir(): string {
  const home = homedir();
  switch (process.platform) {
    case 'darwin':
      return join(home, 'Library', 'Application Support', APP_DIR_NAME);
    case 'win32':
      return join(process.env.APPDATA || join(home, 'AppData', 'Roaming'), APP_DIR_NAME);
    default:
      return join(process.env.XDG_CONFIG_HOME || join(home, '.config'), APP_DIR_NAME);
  }
}

/** Resolves the database shared by the desktop app and the MCP server, creating its directory. */
export function resolveDbPath(override = process.env.CLOAKED_DB_PATH): string {
  if (override === ':memory:') return override;
  const path = override ? resolve(override) : join(defaultDataDir(), DB_FILE_NAME);
  mkdirSync(dirname(path), { recursive: true });
  return path;
}

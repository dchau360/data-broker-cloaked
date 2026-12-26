import { type FSWatcher, watch } from 'node:fs';
import type { CloakedService } from '../core/service';

const DEBOUNCE_MS = 250;
/** Safety net for file systems that report no events. */
const POLL_MS = 2000;

/** Calls `onChange` after another process (the MCP server) commits to the database. */
export function watchDatabase(service: CloakedService, onChange: () => void): () => void {
  let lastVersion = service.dataVersion();
  const check = () => {
    // Our own writes also touch the files, but they leave data_version alone.
    const version = service.dataVersion();
    if (version === lastVersion) return;
    lastVersion = version;
    onChange();
  };

  let debounce: NodeJS.Timeout | undefined;
  const schedule = () => {
    clearTimeout(debounce);
    debounce = setTimeout(check, DEBOUNCE_MS);
  };
  const watchers: FSWatcher[] = [];
  if (service.dbPath !== ':memory:') {
    // Watch the files, not their directory: macOS reports no directory events for a file that another
    // process keeps open. Both files exist for as long as our own connection is open.
    for (const file of [service.dbPath, `${service.dbPath}-wal`]) {
      try {
        const watcher = watch(file, schedule);
        watcher.on('error', (error) => console.error(`Watching ${file} failed; polling continues:`, error));
        watchers.push(watcher);
      } catch (error) {
        console.error(`Cannot watch ${file}; polling continues:`, error);
      }
    }
  }
  const poll = setInterval(check, POLL_MS);

  return () => {
    clearTimeout(debounce);
    clearInterval(poll);
    for (const watcher of watchers) watcher.close();
  };
}

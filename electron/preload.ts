import { contextBridge, ipcRenderer } from 'electron';
import { EVENT_CHANNELS, type InvokeMethod, MAIN_ONLY_METHODS, SERVICE_METHODS, invokeChannel } from '../shared/ipc';
import type { CloakedApi, ScanProgressEvent } from '../shared/types';

const invoke =
  (method: InvokeMethod) =>
  async (...args: unknown[]): Promise<unknown> => {
    try {
      return await ipcRenderer.invoke(invokeChannel(method), ...args);
    } catch (error) {
      // Electron prefixes the message with the channel and the error class; keep the readable part.
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, ''));
    }
  };

function subscribe<Args extends unknown[]>(channel: string) {
  return (cb: (...args: Args) => void): (() => void) => {
    const listener = (_event: unknown, ...args: unknown[]) => cb(...(args as Args));
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.off(channel, listener);
  };
}

const methods = [...Object.keys(SERVICE_METHODS), ...MAIN_ONLY_METHODS] as InvokeMethod[];

const api = {
  ...Object.fromEntries(methods.map((method) => [method, invoke(method)])),
  onDataChanged: subscribe<[]>(EVENT_CHANNELS.dataChanged),
  onNavigate: subscribe<[route: string]>(EVENT_CHANNELS.navigate),
  onTriggerScan: subscribe<[]>(EVENT_CHANNELS.triggerScan),
  onScanProgress: subscribe<[progress: ScanProgressEvent]>(EVENT_CHANNELS.scanProgress),
} as CloakedApi;

contextBridge.exposeInMainWorld('cloaked', api);

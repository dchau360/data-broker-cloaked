import { contextBridge, ipcRenderer } from 'electron';
import { GUIDED_CHANNELS, type GuidedApi } from '../shared/guided';

/** Calls `cb` with what the main process sends, until the returned function is called. */
function subscribe<T>(channel: string, cb: (value: T) => void): () => void {
  const listener = (_event: unknown, value: T) => cb(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.off(channel, listener);
}

const guided: GuidedApi = {
  getState: () => ipcRenderer.invoke(GUIDED_CHANNELS.getState),
  run: (brokerId, action) => ipcRenderer.invoke(GUIDED_CHANNELS.run, brokerId, action),
  copyUrl: () => ipcRenderer.invoke(GUIDED_CHANNELS.copyUrl),
  setToolbarHeight: (px) => ipcRenderer.invoke(GUIDED_CHANNELS.setToolbarHeight, px),
  onState: (cb) => subscribe(GUIDED_CHANNELS.state, cb),
  onNotice: (cb) => subscribe(GUIDED_CHANNELS.notice, cb),
};

contextBridge.exposeInMainWorld('guided', guided);

import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  AIChatRequest,
  AIChatResponse,
  AppState,
  FeedGiftPayload,
  IncomingSocialEvent,
  PetStats,
  SocialConfig,
  SocialSendResult,
  SocialSnapshot,
} from './types';

export interface WindowMetrics {
  x: number;
  y: number;
  width: number;
  height: number;
  workArea: { x: number; y: number; width: number; height: number };
}

export type WindowMode = 'compact' | 'visitor' | 'expanded' | 'expanded-visitor';

export interface ElectronAPI {
  loadState: () => Promise<AppState>;
  saveState: (state: AppState) => Promise<void>;
  setIgnoreMouseEvents: (ignore: boolean) => void;
  setWindowExpanded: (expanded: boolean) => Promise<void>;
  setWindowMode: (mode: WindowMode) => Promise<void>;
  moveWindowBy: (dx: number, dy: number) => void;
  getWindowMetrics: () => Promise<WindowMetrics | null>;
  setWindowPosition: (x: number, y: number) => void;
  setAlwaysOnTop: (value: boolean) => Promise<void>;
  hideWindow: () => void;
  openDataDir: () => Promise<void>;
  aiChat: (req: AIChatRequest) => Promise<AIChatResponse>;
  pickSwfFile: () => Promise<{ name: string; filePath: string } | null>;
  readSwfFile: (filePath: string) => Promise<Uint8Array | null>;
  getPathForFile: (file: File) => string;
  onTrayAction: (callback: (action: string) => void) => () => void;
  // E2EE 1-to-1 Social APIs
  socialGetSnapshot: () => Promise<SocialSnapshot>;
  socialConnect: (config: SocialConfig, pet: PetStats) => Promise<{ ok: boolean; error?: string }>;
  socialDisconnect: () => Promise<void>;
  socialUpdateProfile: (pet: PetStats) => void;
  socialSendText: (targetPetId: string, text: string) => Promise<SocialSendResult>;
  socialSendPoke: (targetPetId: string) => Promise<SocialSendResult>;
  socialSendFeed: (targetPetId: string, gift: FeedGiftPayload) => Promise<SocialSendResult>;
  onSocialState: (callback: (snapshot: SocialSnapshot) => void) => () => void;
  onSocialIncoming: (callback: (event: IncomingSocialEvent) => void) => () => void;
}

const api: ElectronAPI = {
  loadState: () => ipcRenderer.invoke('state:load'),
  saveState: (state) => ipcRenderer.invoke('state:save', state),
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('window:ignore-mouse', ignore),
  setWindowExpanded: (expanded) => ipcRenderer.invoke('window:set-expanded', expanded),
  setWindowMode: (mode) => ipcRenderer.invoke('window:set-mode', mode),
  moveWindowBy: (dx, dy) => ipcRenderer.send('window:move-by', { dx, dy }),
  getWindowMetrics: () => ipcRenderer.invoke('window:get-metrics'),
  setWindowPosition: (x, y) => ipcRenderer.send('window:set-position', { x, y }),
  setAlwaysOnTop: (value) => ipcRenderer.invoke('window:set-always-on-top', value),
  hideWindow: () => ipcRenderer.send('window:hide'),
  openDataDir: () => ipcRenderer.invoke('app:open-data-dir'),
  aiChat: (req) => ipcRenderer.invoke('ai:chat', req),
  pickSwfFile: () => ipcRenderer.invoke('swf:pick-file'),
  readSwfFile: async (filePath) => {
    const buf = (await ipcRenderer.invoke('swf:read-file', filePath)) as Uint8Array | ArrayBuffer | null;
    if (!buf) return null;
    return buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  },
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  onTrayAction: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, action: string) => callback(action);
    ipcRenderer.on('tray:action', listener);
    return () => ipcRenderer.removeListener('tray:action', listener);
  },
  socialGetSnapshot: () => ipcRenderer.invoke('social:get-snapshot'),
  socialConnect: (config, pet) => ipcRenderer.invoke('social:connect', { config, pet }),
  socialDisconnect: () => ipcRenderer.invoke('social:disconnect'),
  socialUpdateProfile: (pet) => ipcRenderer.send('social:update-profile', pet),
  socialSendText: (targetPetId, text) =>
    ipcRenderer.invoke('social:send-text', { targetPetId, text }),
  socialSendPoke: (targetPetId) => ipcRenderer.invoke('social:send-poke', { targetPetId }),
  socialSendFeed: (targetPetId, gift) =>
    ipcRenderer.invoke('social:send-feed', { targetPetId, gift }),
  onSocialState: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: SocialSnapshot) =>
      callback(snapshot);
    ipcRenderer.on('social:state', listener);
    return () => ipcRenderer.removeListener('social:state', listener);
  },
  onSocialIncoming: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, event: IncomingSocialEvent) =>
      callback(event);
    ipcRenderer.on('social:incoming', listener);
    return () => ipcRenderer.removeListener('social:incoming', listener);
  },
};

contextBridge.exposeInMainWorld('qqPetAPI', api);

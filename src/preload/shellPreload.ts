import { contextBridge, ipcRenderer } from 'electron';
import type {
  BrowserStateSnapshot,
  LocationMode,
  NetworkBlockRule,
  NetworkLogEntry,
  PermissionDecision,
  PermissionType,
  RequestCategory,
  SecuritySettings,
  SyntheticIdleState,
  VirtualCoordinates,
} from '../shared/types';
import type { PromptDecision } from '../main/permissionManager';

export interface ShellLayoutBounds {
  topInset: number;
  rightInset: number;
  hideContent: boolean;
}

const api = {
  getSnapshot: (): Promise<BrowserStateSnapshot> => ipcRenderer.invoke('ps:get-snapshot'),
  onStateChanged: (cb: (snapshot: BrowserStateSnapshot) => void): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, snapshot: BrowserStateSnapshot) => cb(snapshot);
    ipcRenderer.on('ps:state-changed', listener);
    return () => ipcRenderer.removeListener('ps:state-changed', listener);
  },

  // Tabs & Navigation
  createTab: (url?: string, isPrivate?: boolean): Promise<string> =>
    ipcRenderer.invoke('ps:tab-create', url, isPrivate),
  closeTab: (tabId: string): Promise<void> => ipcRenderer.invoke('ps:tab-close', tabId),
  activateTab: (tabId: string): Promise<void> => ipcRenderer.invoke('ps:tab-activate', tabId),
  navigateTab: (tabId: string, input: string): Promise<void> =>
    ipcRenderer.invoke('ps:tab-navigate', tabId, input),
  goBack: (tabId: string): Promise<void> => ipcRenderer.invoke('ps:tab-back', tabId),
  goForward: (tabId: string): Promise<void> => ipcRenderer.invoke('ps:tab-forward', tabId),
  reloadTab: (tabId: string): Promise<void> => ipcRenderer.invoke('ps:tab-reload', tabId),
  setLayout: (layout: ShellLayoutBounds): Promise<void> => ipcRenderer.invoke('ps:set-layout', layout),

  // Permissions
  setPermission: (origin: string, permission: PermissionType, decision: PermissionDecision): Promise<void> =>
    ipcRenderer.invoke('ps:perm-set', origin, permission, decision),
  revokePermission: (origin: string, permission: PermissionType): Promise<void> =>
    ipcRenderer.invoke('ps:perm-revoke', origin, permission),
  resetOriginPermissions: (origin: string): Promise<void> =>
    ipcRenderer.invoke('ps:perm-reset-origin', origin),
  respondToPrompt: (promptId: string, decision: PromptDecision): Promise<void> =>
    ipcRenderer.invoke('ps:perm-prompt-respond', promptId, decision),

  // Activity Privacy
  setSyntheticIdleState: (state: SyntheticIdleState): Promise<void> =>
    ipcRenderer.invoke('ps:activity-set-synthetic', state),

  // Location
  setGlobalLocation: (mode: LocationMode, coords: VirtualCoordinates): Promise<void> =>
    ipcRenderer.invoke('ps:loc-set-global', mode, coords),
  setSiteLocation: (origin: string, mode: LocationMode, coords: VirtualCoordinates): Promise<void> =>
    ipcRenderer.invoke('ps:loc-set-site', origin, mode, coords),
  clearSiteLocation: (origin: string): Promise<void> =>
    ipcRenderer.invoke('ps:loc-clear-site', origin),
  setTabLocation: (tabId: string, mode: LocationMode, coords: VirtualCoordinates): Promise<void> =>
    ipcRenderer.invoke('ps:loc-set-tab', tabId, mode, coords),
  clearTabLocation: (tabId: string): Promise<void> =>
    ipcRenderer.invoke('ps:loc-clear-tab', tabId),
  resetLocationDefault: (): Promise<void> => ipcRenderer.invoke('ps:loc-reset'),

  // Network Monitor
  getNetworkLogs: (): Promise<NetworkLogEntry[]> => ipcRenderer.invoke('ps:net-get-logs'),
  clearNetworkLogs: (): Promise<void> => ipcRenderer.invoke('ps:net-clear-logs'),
  onNetworkEntry: (cb: (entry: NetworkLogEntry) => void): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, entry: NetworkLogEntry) => cb(entry);
    ipcRenderer.on('ps:net-entry', listener);
    return () => ipcRenderer.removeListener('ps:net-entry', listener);
  },
  addNetworkRule: (
    pattern: string,
    type: NetworkBlockRule['type'],
    category?: RequestCategory
  ): Promise<NetworkBlockRule> => ipcRenderer.invoke('ps:net-add-rule', pattern, type, category),
  toggleNetworkRule: (ruleId: string, enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('ps:net-toggle-rule', ruleId, enabled),
  removeNetworkRule: (ruleId: string): Promise<void> =>
    ipcRenderer.invoke('ps:net-remove-rule', ruleId),

  // Settings, Bookmarks, History
  updateSettings: (patch: Partial<SecuritySettings>): Promise<void> =>
    ipcRenderer.invoke('ps:settings-update', patch),
  toggleBookmark: (url: string, title: string): Promise<void> =>
    ipcRenderer.invoke('ps:bookmark-toggle', url, title),
  clearHistory: (): Promise<void> => ipcRenderer.invoke('ps:history-clear'),
};

contextBridge.exposeInMainWorld('privateShield', api);
export type PrivateShieldApi = typeof api;

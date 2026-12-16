import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, ipcMain } from 'electron';
import type {
  BrowserStateSnapshot,
  DnsProvider,
  LocationMode,
  NetworkBlockRule,
  PermissionDecision,
  PermissionType,
  ProfileDiagnostics,
  RequestCategory,
  SecuritySettings,
  SyntheticIdleState,
  VirtualCoordinates,
} from '../shared/types';
import { isValidPermissionDecision, isValidPermissionType } from '../shared/privacy';
import { logger } from './logger';
import { AppStore } from './store';
import { LocationManager } from './locationManager';
import { PermissionManager, PromptDecision } from './permissionManager';
import { ActivityManager } from './activityManager';
import { NetworkMonitor } from './networkMonitor';
import { TabManager } from './tabManager';

// Strictly isolate PrivateShield userData from regular Google Chrome
const customDataDir = process.env.PRIVATESHIELD_DATA_DIR
  ? path.resolve(process.env.PRIVATESHIELD_DATA_DIR)
  : path.join(app.getPath('appData'), 'PrivateShieldBrowser');
app.setPath('userData', customDataDir);

let mainWindow: BrowserWindow | null = null;
const store = new AppStore();
let locationManager: LocationManager;
let permissionManager: PermissionManager;
let activityManager: ActivityManager;
let networkMonitor: NetworkMonitor;
let tabManager: TabManager;

function getChromeDefaultPath(): { path: string; exists: boolean } {
  const localAppData = process.env.LOCALAPPDATA || '';
  const chromePath = path.join(localAppData, 'Google', 'Chrome', 'User Data');
  return {
    path: chromePath,
    exists: Boolean(localAppData && fs.existsSync(chromePath)),
  };
}

function getProfileDiagnostics(): ProfileDiagnostics {
  const chromeCheck = getChromeDefaultPath();
  const userDataPath = app.getPath('userData');
  const isIsolated =
    !userDataPath.toLowerCase().includes(path.join('google', 'chrome').toLowerCase()) &&
    path.resolve(userDataPath) !== path.resolve(chromeCheck.path || 'none');

  return {
    appName: 'PrivateShield Browser',
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    chromiumVersion: process.versions.chrome,
    userDataPath,
    isIsolatedFromChrome: isIsolated,
    chromeDefaultPathDetected: chromeCheck.exists,
    separatePartitionName: 'persist:privateshield',
  };
}

function applyDnsConfig(provider: DnsProvider, customUrl: string): void {
  const dohTemplates: Record<Exclude<DnsProvider, 'system' | 'custom'>, string> = {
    cloudflare: 'https://cloudflare-dns.com/dns-query',
    quad9: 'https://dns.quad9.net/dns-query',
    google: 'https://dns.google/dns-query',
  };

  try {
    if (provider === 'system') {
      app.configureHostResolver({ enableBuiltInResolver: false });
    } else if (provider === 'custom' && customUrl.startsWith('https://')) {
      app.configureHostResolver({
        enableBuiltInResolver: true,
        secureDnsMode: 'secure',
        secureDnsServers: [customUrl],
      });
    } else if (provider !== 'custom') {
      app.configureHostResolver({
        enableBuiltInResolver: true,
        secureDnsMode: 'automatic',
        secureDnsServers: [dohTemplates[provider]],
      });
    }
  } catch (err) {
    logger.warn('DNS', 'Failed to configure host resolver', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function buildSnapshot(): BrowserStateSnapshot {
  const persisted = store.getState();
  return {
    tabs: tabManager.getTabsInfo(),
    activeTabId: tabManager.getActiveTabId(),
    permissionsByOrigin: permissionManager.getAllPermissions(),
    permissionEvents: permissionManager.getEvents(),
    locationConfig: locationManager.getConfig(),
    syntheticIdleState: activityManager.getSyntheticIdleState(),
    activityEvents: activityManager.getEvents(),
    settings: persisted.settings,
    networkRules: persisted.networkRules,
    bookmarks: persisted.bookmarks,
    history: persisted.history,
    downloads: tabManager.getDownloads(),
    pendingPrompt: permissionManager.getActivePrompt(),
    diagnostics: getProfileDiagnostics(),
  };
}

let notifyScheduled = false;
function broadcastState(): void {
  if (!mainWindow || mainWindow.isDestroyed() || notifyScheduled) return;
  notifyScheduled = true;
  queueMicrotask(() => {
    notifyScheduled = false;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('ps:state-changed', buildSnapshot());
    }
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('ps:get-snapshot', () => buildSnapshot());

  ipcMain.handle('ps:tab-create', (_e, url?: string, isPrivate?: boolean) =>
    tabManager.createTab(url || 'privateshield://home', Boolean(isPrivate))
  );
  ipcMain.handle('ps:tab-close', (_e, tabId: string) => tabManager.closeTab(tabId));
  ipcMain.handle('ps:tab-activate', (_e, tabId: string) => tabManager.activateTab(tabId));
  ipcMain.handle('ps:tab-navigate', (_e, tabId: string, input: string) =>
    tabManager.navigateTab(tabId, input)
  );
  ipcMain.handle('ps:tab-back', (_e, tabId: string) => tabManager.goBack(tabId));
  ipcMain.handle('ps:tab-forward', (_e, tabId: string) => tabManager.goForward(tabId));
  ipcMain.handle('ps:tab-reload', (_e, tabId: string) => tabManager.reloadTab(tabId));
  ipcMain.handle(
    'ps:set-layout',
    (_e, layout: { topInset: number; rightInset: number; hideContent: boolean }) =>
      tabManager.setLayout(layout)
  );

  ipcMain.handle(
    'ps:perm-set',
    async (_e, origin: string, permission: PermissionType, decision: PermissionDecision) => {
      if (typeof origin !== 'string' || !isValidPermissionType(permission) || !isValidPermissionDecision(decision)) {
        throw new Error('Invalid permission rule arguments');
      }
      permissionManager.setPermission(origin, permission, decision);
      if (permission === 'geolocation') await tabManager.reapplyLocationToAllTabs();
      if (permission === 'idle-detection') await tabManager.reapplyActivityToAllTabs();
    }
  );
  ipcMain.handle('ps:perm-revoke', async (_e, origin: string, permission: PermissionType) => {
    if (typeof origin !== 'string' || !isValidPermissionType(permission)) {
      throw new Error('Invalid permission revoke arguments');
    }
    permissionManager.revokePermission(origin, permission);
    if (permission === 'geolocation') await tabManager.reapplyLocationToAllTabs();
    if (permission === 'idle-detection') await tabManager.reapplyActivityToAllTabs();
  });
  ipcMain.handle('ps:perm-reset-origin', async (_e, origin: string) => {
    if (typeof origin !== 'string') throw new Error('Invalid origin');
    permissionManager.resetOriginPermissions(origin);
    await tabManager.reapplyLocationToAllTabs();
    await tabManager.reapplyActivityToAllTabs();
  });
  ipcMain.handle('ps:perm-prompt-respond', (_e, promptId: string, decision: PromptDecision) => {
    if (typeof promptId !== 'string') throw new Error('Invalid promptId');
    permissionManager.respondToPrompt(promptId, decision);
  });

  ipcMain.handle('ps:activity-set-synthetic', async (_e, state: SyntheticIdleState) => {
    activityManager.setSyntheticIdleState(state);
    await tabManager.reapplyActivityToAllTabs();
  });

  ipcMain.handle(
    'ps:loc-set-global',
    async (_e, mode: LocationMode, coords: VirtualCoordinates) => {
      locationManager.setGlobalLocation(mode, coords);
      await tabManager.reapplyLocationToAllTabs();
    }
  );
  ipcMain.handle(
    'ps:loc-set-site',
    async (_e, origin: string, mode: LocationMode, coords: VirtualCoordinates) => {
      locationManager.setSiteLocationOverride(origin, mode, coords);
      await tabManager.reapplyLocationToAllTabs();
    }
  );
  ipcMain.handle('ps:loc-clear-site', async (_e, origin: string) => {
    locationManager.clearSiteLocationOverride(origin);
    await tabManager.reapplyLocationToAllTabs();
  });
  ipcMain.handle(
    'ps:loc-set-tab',
    async (_e, tabId: string, mode: LocationMode, coords: VirtualCoordinates) => {
      locationManager.setTabLocationOverride(tabId, mode, coords);
      await tabManager.reapplyLocationToAllTabs();
    }
  );
  ipcMain.handle('ps:loc-clear-tab', async (_e, tabId: string) => {
    locationManager.clearTabLocationOverride(tabId);
    await tabManager.reapplyLocationToAllTabs();
  });
  ipcMain.handle('ps:loc-reset', async () => {
    locationManager.resetToBlockedDefault();
    await tabManager.reapplyLocationToAllTabs();
  });

  ipcMain.handle('ps:net-get-logs', () => networkMonitor.getEntries());
  ipcMain.handle('ps:net-clear-logs', () => {
    networkMonitor.clearEntries();
  });
  ipcMain.handle(
    'ps:net-add-rule',
    (_e, pattern: string, type: NetworkBlockRule['type'], category?: RequestCategory) => {
      if (typeof pattern !== 'string' || !pattern.trim()) {
        throw new Error('Rule pattern must be a non-empty string');
      }
      const rule = networkMonitor.addRule(pattern, type, category);
      broadcastState();
      return rule;
    }
  );
  ipcMain.handle('ps:net-toggle-rule', (_e, ruleId: string, enabled: boolean) => {
    networkMonitor.toggleRule(ruleId, enabled);
    broadcastState();
  });
  ipcMain.handle('ps:net-remove-rule', (_e, ruleId: string) => {
    networkMonitor.removeRule(ruleId);
    broadcastState();
  });

  ipcMain.handle('ps:settings-update', (_e, patch: Partial<SecuritySettings>) => {
    store.update((draft) => {
      draft.settings = { ...draft.settings, ...patch };
    });
    const settings = store.getState().settings;
    applyDnsConfig(settings.dnsProvider, settings.customDohUrl);
    tabManager.applySettingsToAllTabs();
    broadcastState();
  });

  ipcMain.handle('ps:bookmark-toggle', (_e, url: string, title: string) => {
    store.update((draft) => {
      const existingIdx = draft.bookmarks.findIndex((b) => b.url === url);
      if (existingIdx >= 0) {
        draft.bookmarks.splice(existingIdx, 1);
      } else {
        draft.bookmarks.unshift({
          id: crypto.randomUUID(),
          url,
          title: title || url,
          createdAt: Date.now(),
        });
      }
    });
    broadcastState();
  });

  ipcMain.handle('ps:history-clear', () => {
    store.update((draft) => {
      draft.history = [];
    });
    broadcastState();
  });
}

async function createMainWindow(): Promise<void> {
  logger.init(customDataDir);
  store.init(customDataDir);

  const settings = store.getState().settings;
  applyDnsConfig(settings.dnsProvider, settings.customDohUrl);

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    title: 'PrivateShield Browser',
    backgroundColor: '#0b111c',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      preload: path.join(__dirname, '../preload/shellPreload.js'),
    },
  });

  mainWindow.setMenuBarVisibility(false);

  const shellHtml = path.join(__dirname, '../renderer/index.html');
  const shellFileUrl = new URL(`file:///${shellHtml.replace(/\\/g, '/')}`).href.toLowerCase();

  // Strictly lock down shell window against unexpected navigation or popups
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-attach-webview', (e) => e.preventDefault());
  mainWindow.webContents.on('will-navigate', (e, targetUrl) => {
    if (targetUrl.toLowerCase() !== shellFileUrl) {
      e.preventDefault();
      logger.warn('ShellSecurity', `Blocked shell navigation attempt to ${targetUrl}`);
    }
  });

  locationManager = new LocationManager(store, broadcastState);
  permissionManager = new PermissionManager(
    store,
    locationManager,
    (wcId) => tabManager?.getTabIdByWebContentsId(wcId),
    broadcastState
  );
  activityManager = new ActivityManager(store, permissionManager, broadcastState);
  networkMonitor = new NetworkMonitor(
    store,
    (wcId) => tabManager?.getTabContextByWebContentsId(wcId),
    (tabId, reason) => tabManager?.incrementBlockedCount(tabId, reason),
    (entry) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('ps:net-entry', entry);
      }
    }
  );
  tabManager = new TabManager(
    mainWindow,
    store,
    permissionManager,
    locationManager,
    activityManager,
    networkMonitor,
    broadcastState
  );

  if (process.env.PRIVATESHIELD_TEST_MODE === '1') {
    (app as unknown as Record<string, unknown>).__privateShield = {
      tabManager,
      permissionManager,
      locationManager,
      activityManager,
      networkMonitor,
      store,
    };
  }

  registerIpcHandlers();

  await mainWindow.loadFile(shellHtml);

  tabManager.createTab('privateshield://home', false);
}

app.whenReady().then(() => {
  void createMainWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

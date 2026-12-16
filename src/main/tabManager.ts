import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, session, WebContentsView } from 'electron';
import type { Session } from 'electron';
import {
  ActivityApiUsage,
  DownloadItem,
  SecurityState,
  TabInfo,
} from '../shared/types';
import {
  getOriginFromUrl,
  isDangerousDownloadExtension,
  resolveNavigationTarget,
  sanitizeFilename,
} from '../shared/privacy';
import { AppStore } from './store';
import { PermissionManager } from './permissionManager';
import { LocationManager } from './locationManager';
import { ActivityManager } from './activityManager';
import { NetworkMonitor } from './networkMonitor';
import { logger } from './logger';

interface ManagedTab {
  id: string;
  view: WebContentsView;
  isPrivate: boolean;
  partition: string;
  url: string;
  title: string;
  isLoading: boolean;
  securityState: SecurityState;
  mixedContentCount: number;
  blockedRequestCount: number;
  certInfo?: TabInfo['certInfo'];
  debuggerReady: boolean;
  debuggerInitPromise: Promise<void> | null;
}

const PASSIVE_ACTIVITY_OBSERVER = `(() => {
  try {
    const report = window.__psSignal;
    try { delete window.__psSignal; } catch {}
    if (typeof report !== 'function') return;

    if (typeof window.IdleDetector === 'function') {
      const origReq = window.IdleDetector.requestPermission;
      if (typeof origReq === 'function') {
        window.IdleDetector.requestPermission = function (...args) {
          try { report('IdleDetector:requestPermission'); } catch {}
          return origReq.apply(this, args);
        };
      }
      const origStart = window.IdleDetector.prototype?.start;
      if (typeof origStart === 'function') {
        window.IdleDetector.prototype.start = function (...args) {
          try { report('IdleDetector:start'); } catch {}
          return origStart.apply(this, args);
        };
      }
    }

    const origAdd = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, listener, options) {
      if (type === 'devicemotion') {
        try { report('DeviceMotionEvent:listen'); } catch {}
      } else if (type === 'deviceorientation') {
        try { report('DeviceOrientationEvent:listen'); } catch {}
      } else if (type === 'visibilitychange') {
        try { report('visibilitychange:listen'); } catch {}
      }
      return origAdd.call(this, type, listener, options);
    };
  } catch {}
})();`;

export class TabManager {
  private tabs = new Map<string, ManagedTab>();
  private tabOrder: string[] = [];
  private activeTabId: string | null = null;
  private wcToTabId = new Map<number, string>();
  private layout = { topInset: 88, rightInset: 0, hideContent: false };
  private downloads: DownloadItem[] = [];
  private hookedSessions = new WeakSet<Session>();
  private normalSession: Session;

  constructor(
    private mainWindow: BrowserWindow,
    private store: AppStore,
    private permissionManager: PermissionManager,
    private locationManager: LocationManager,
    private activityManager: ActivityManager,
    private networkMonitor: NetworkMonitor,
    private onStateChanged: () => void
  ) {
    this.normalSession = session.fromPartition('persist:privateshield');
    this.hookSession(this.normalSession);

    this.mainWindow.on('resize', () => {
      this.layoutActiveView();
    });
  }

  private hookSession(ses: Session): void {
    if (this.hookedSessions.has(ses)) return;
    this.hookedSessions.add(ses);

    this.permissionManager.attachToSession(ses);
    this.networkMonitor.attachToSession(ses);

    ses.on('will-download', (event, item, webContents) => {
      const tabId = this.wcToTabId.get(webContents.id) || 'unknown';
      const origin = getOriginFromUrl(webContents.getURL());
      const safeName = sanitizeFilename(item.getFilename());
      const dangerous = isDangerousDownloadExtension(safeName);
      const settings = this.store.getState().settings;

      const downloadRecord: DownloadItem = {
        id: crypto.randomUUID(),
        filename: safeName,
        url: item.getURL(),
        origin,
        savePath: path.join(app.getPath('downloads'), safeName),
        totalBytes: item.getTotalBytes(),
        receivedBytes: 0,
        state: 'progressing',
        startedAt: Date.now(),
      };

      if (settings.blockDangerousDownloads && dangerous) {
        event.preventDefault();
        downloadRecord.state = 'blocked';
        downloadRecord.dangerReason = 'Blocked potentially dangerous executable/script file type';
        this.downloads.unshift(downloadRecord);
        this.permissionManager.recordEvent(origin, 'downloads', 'blocked', 'site-rule', tabId);
        this.onStateChanged();
        return;
      }

      const rule = this.permissionManager.getEffectiveRule(origin, 'downloads');
      if (rule === 'block') {
        event.preventDefault();
        downloadRecord.state = 'blocked';
        downloadRecord.dangerReason = 'Downloads blocked for this site';
        this.downloads.unshift(downloadRecord);
        this.permissionManager.recordEvent(origin, 'downloads', 'blocked', 'site-rule', tabId);
        this.onStateChanged();
        return;
      }

      // Enforce sanitized path inside Downloads folder
      item.setSavePath(downloadRecord.savePath);
      this.downloads.unshift(downloadRecord);
      this.onStateChanged();

      item.on('updated', () => {
        downloadRecord.receivedBytes = item.getReceivedBytes();
        downloadRecord.totalBytes = item.getTotalBytes();
        this.onStateChanged();
      });

      item.once('done', (_e, state) => {
        downloadRecord.state = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';
        downloadRecord.receivedBytes = item.getReceivedBytes();
        if (state === 'completed' && fs.existsSync(downloadRecord.savePath)) {
          try {
            const buf = fs.readFileSync(downloadRecord.savePath);
            downloadRecord.sha256 = crypto.createHash('sha256').update(buf).digest('hex');
          } catch {
            // Ignore hash read errors
          }
        }
        this.onStateChanged();
      });
    });
  }

  getTabIdByWebContentsId = (wcId: number): string | undefined => {
    return this.wcToTabId.get(wcId);
  };

  getTabContextByWebContentsId = (wcId: number): { tabId: string; pageOrigin: string } | undefined => {
    const tabId = this.wcToTabId.get(wcId);
    if (!tabId) return undefined;
    const tab = this.tabs.get(tabId);
    if (!tab) return undefined;
    return { tabId, pageOrigin: getOriginFromUrl(tab.url) };
  };

  incrementBlockedCount(tabId: string, reason: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    tab.blockedRequestCount += 1;
    if (reason === 'mixed-content-blocked') {
      tab.mixedContentCount += 1;
      if (tab.securityState === 'secure') {
        tab.securityState = 'mixed-content';
      }
    }
    this.onStateChanged();
  }

  createTab(initialInput = 'privateshield://home', isPrivate = false): string {
    const id = crypto.randomUUID();
    const partition = isPrivate ? `private-tab-${id}` : 'persist:privateshield';
    const tabSession = isPrivate
      ? session.fromPartition(partition, { cache: false })
      : this.normalSession;

    if (isPrivate) {
      this.hookSession(tabSession);
    }

    const view = new WebContentsView({
      webPreferences: {
        partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        navigateOnDragDrop: false,
        preload: path.join(__dirname, '../preload/tabPreload.js'),
      },
    });

    const tab: ManagedTab = {
      id,
      view,
      isPrivate,
      partition,
      url: 'privateshield://home',
      title: isPrivate ? 'Private Tab' : 'New Tab',
      isLoading: false,
      securityState: 'internal',
      mixedContentCount: 0,
      blockedRequestCount: 0,
      debuggerReady: false,
      debuggerInitPromise: null,
    };

    this.tabs.set(id, tab);
    this.tabOrder.push(id);
    this.wcToTabId.set(view.webContents.id, id);

    this.applySecurityPoliciesToWebContents(view.webContents);
    this.wireWebContentsEvents(tab);

    this.mainWindow.contentView.addChildView(view);
    this.activateTab(id);

    if (initialInput && initialInput !== 'privateshield://home') {
      void this.navigateTab(id, initialInput);
    } else {
      this.layoutActiveView();
    }

    this.onStateChanged();
    return id;
  }

  private applySecurityPoliciesToWebContents(wc: Electron.WebContents): void {
    const policy = this.store.getState().settings.webRtcPolicy;
    wc.setWebRTCIPHandlingPolicy(policy);
  }

  applySettingsToAllTabs(): void {
    for (const tab of this.tabs.values()) {
      this.applySecurityPoliciesToWebContents(tab.view.webContents);
    }
  }

  async reapplyLocationToAllTabs(): Promise<void> {
    for (const tab of this.tabs.values()) {
      await this.locationManager.applyToWebContents(tab.id, tab.view.webContents, tab.url);
    }
    this.onStateChanged();
  }

  async reapplyActivityToAllTabs(): Promise<void> {
    for (const tab of this.tabs.values()) {
      await this.activityManager.applyIdleEmulation(tab.view.webContents, tab.url);
    }
    this.onStateChanged();
  }

  private async ensureDebuggerObserver(tab: ManagedTab): Promise<void> {
    const wc = tab.view.webContents;
    if (wc.isDestroyed() || tab.debuggerReady) return;
    const url = wc.getURL();
    if (!url || url.startsWith('privateshield://') || url === 'about:blank') return;

    if (tab.debuggerInitPromise) {
      await tab.debuggerInitPromise;
      return;
    }

    tab.debuggerInitPromise = (async () => {
      try {
        if (!wc.debugger.isAttached()) {
          wc.debugger.attach('1.3');
        }
        await wc.debugger.sendCommand('Page.enable');
        await wc.debugger.sendCommand('Runtime.enable');
        await wc.debugger.sendCommand('Runtime.addBinding', { name: '__psSignal' });
        await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
          source: PASSIVE_ACTIVITY_OBSERVER,
        });
        wc.debugger.on('message', (_event, method, params) => {
          if (method === 'Runtime.bindingCalled' && params?.name === '__psSignal') {
            const payload = String(params.payload || '');
            const [rawApi, detail] = payload.split(':');
            const validApis: ActivityApiUsage['api'][] = [
              'IdleDetector',
              'DeviceMotionEvent',
              'DeviceOrientationEvent',
              'visibilitychange',
              'userActivation',
            ];
            if (validApis.includes(rawApi as ActivityApiUsage['api'])) {
              this.activityManager.recordApiSignal(
                tab.id,
                tab.url,
                rawApi as ActivityApiUsage['api'],
                detail
              );
            }
          }
        });
        tab.debuggerReady = true;
      } catch (err) {
        logger.warn('TabManager', 'Could not initialize CDP observer', {
          tabId: tab.id,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        tab.debuggerInitPromise = null;
      }
    })();

    await tab.debuggerInitPromise;
  }

  private wireWebContentsEvents(tab: ManagedTab): void {
    const wc = tab.view.webContents;

    // Prevent embedding <webview> tags or navigating untrusted web pages to local/internal schemes
    wc.on('will-attach-webview', (event) => {
      event.preventDefault();
    });

    wc.on('will-navigate', (event, targetUrl) => {
      if (!/^https?:\/\//i.test(targetUrl) && targetUrl !== 'about:blank') {
        event.preventDefault();
        logger.warn('TabManager', `Blocked untrusted navigation scheme to ${targetUrl}`);
      }
    });

    wc.setWindowOpenHandler((details) => {
      const origin = getOriginFromUrl(tab.url);
      const allowed = this.permissionManager.getEffectiveRule(origin, 'popups') === 'allow';
      void this.permissionManager.checkPopupPermission(origin, tab.id, details.url);
      if (allowed) {
        this.createTab(details.url, tab.isPrivate);
      }
      return { action: 'deny' };
    });

    wc.on('did-start-loading', () => {
      tab.isLoading = true;
      this.onStateChanged();
    });

    wc.on('did-stop-loading', () => {
      tab.isLoading = false;
      this.onStateChanged();
    });

    wc.on('did-start-navigation', (_event, url, _isInPlace, isMainFrame) => {
      if (!isMainFrame) return;
      tab.url = url;
      tab.mixedContentCount = 0;
      tab.blockedRequestCount = 0;
      tab.certInfo = undefined;
      this.activityManager.clearTabSignals(tab.id);
      tab.securityState = this.computeSecurityState(url);
      this.onStateChanged();
    });

    wc.on('did-navigate', (_event, url) => {
      tab.url = url;
      tab.securityState = this.computeSecurityState(url);
      void this.ensureDebuggerObserver(tab).then(async () => {
        await this.locationManager.applyToWebContents(tab.id, wc, url);
        await this.activityManager.applyIdleEmulation(wc, url);
      });
      if (!tab.isPrivate && (url.startsWith('http://') || url.startsWith('https://'))) {
        this.recordHistory(url, tab.title || url);
      }
      this.onStateChanged();
    });

    wc.on('did-finish-load', async () => {
      tab.title = wc.getTitle() || tab.url;
      await this.ensureDebuggerObserver(tab);
      await this.locationManager.applyToWebContents(tab.id, wc, tab.url);
      await this.activityManager.applyIdleEmulation(wc, tab.url);
      this.onStateChanged();
    });

    wc.on('page-title-updated', (_event, title) => {
      tab.title = title;
      this.onStateChanged();
    });

    wc.on('certificate-error', (event, _url, _error, certificate, callback) => {
      // Strictly never bypass TLS certificate errors automatically
      event.preventDefault();
      callback(false);
      tab.securityState = 'cert-error';
      tab.certInfo = {
        issuerName: certificate.issuerName,
        subjectName: certificate.subjectName,
        validExpiry: certificate.validExpiry,
      };
      this.onStateChanged();
    });
  }

  private computeSecurityState(url: string): SecurityState {
    if (url.startsWith('privateshield://')) return 'internal';
    if (url.startsWith('https://')) return 'secure';
    if (url.startsWith('http://')) return 'insecure';
    return 'internal';
  }

  private recordHistory(url: string, title: string): void {
    this.store.update((draft) => {
      draft.history.unshift({
        id: crypto.randomUUID(),
        url,
        title,
        visitedAt: Date.now(),
      });
      if (draft.history.length > 500) {
        draft.history.length = 500;
      }
    });
  }

  async navigateTab(tabId: string, rawInput: string): Promise<void> {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    const target = resolveNavigationTarget(rawInput, this.store.getState().settings.searchEngine);
    tab.url = target;

    if (target.startsWith('privateshield://')) {
      tab.securityState = 'internal';
      tab.title = 'PrivateShield Home';
      this.layoutActiveView();
      this.onStateChanged();
      return;
    }

    this.layoutActiveView();
    try {
      await tab.view.webContents.loadURL(target);
      await this.ensureDebuggerObserver(tab);
      await this.locationManager.applyToWebContents(tab.id, tab.view.webContents, target);
      await this.activityManager.applyIdleEmulation(tab.view.webContents, target);
    } catch (err) {
      logger.warn('TabManager', `Navigation error for ${target}`, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    this.onStateChanged();
  }

  activateTab(tabId: string): void {
    if (!this.tabs.has(tabId)) return;
    this.activeTabId = tabId;
    this.layoutActiveView();
    this.onStateChanged();
  }

  closeTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;

    this.mainWindow.contentView.removeChildView(tab.view);
    this.wcToTabId.delete(tab.view.webContents.id);
    this.permissionManager.clearTabGrants(tab.id, tab.view.webContents);
    if (tab.isPrivate) {
      void tab.view.webContents.session.clearStorageData();
      void tab.view.webContents.session.clearCache();
    }
    tab.view.webContents.close();
    this.tabs.delete(tabId);
    this.tabOrder = this.tabOrder.filter((id) => id !== tabId);

    if (this.activeTabId === tabId) {
      this.activeTabId = this.tabOrder[this.tabOrder.length - 1] ?? null;
    }
    if (this.tabOrder.length === 0) {
      this.createTab('privateshield://home', false);
      return;
    }
    this.layoutActiveView();
    this.onStateChanged();
  }

  goBack(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (tab && tab.view.webContents.navigationHistory.canGoBack()) {
      tab.view.webContents.navigationHistory.goBack();
    }
  }

  goForward(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (tab && tab.view.webContents.navigationHistory.canGoForward()) {
      tab.view.webContents.navigationHistory.goForward();
    }
  }

  reloadTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (tab && !tab.url.startsWith('privateshield://')) {
      tab.view.webContents.reload();
    }
  }

  setLayout(layout: { topInset: number; rightInset: number; hideContent: boolean }): void {
    this.layout = layout;
    this.layoutActiveView();
  }

  layoutActiveView(): void {
    const [width, height] = this.mainWindow.getContentSize();
    const activeTab = this.activeTabId ? this.tabs.get(this.activeTabId) : undefined;

    for (const tab of this.tabs.values()) {
      const isInternal = tab.url.startsWith('privateshield://');
      const shouldShow =
        tab.id === this.activeTabId && !this.layout.hideContent && !isInternal;
      tab.view.setVisible(shouldShow);
      if (shouldShow && activeTab?.id === tab.id) {
        const viewWidth = Math.max(200, width - this.layout.rightInset);
        const viewHeight = Math.max(150, height - this.layout.topInset);
        tab.view.setBounds({
          x: 0,
          y: this.layout.topInset,
          width: viewWidth,
          height: viewHeight,
        });
      }
    }
  }

  getTabsInfo(): TabInfo[] {
    return this.tabOrder
      .map((id) => this.tabs.get(id))
      .filter((t): t is ManagedTab => Boolean(t))
      .map((tab) => {
        const origin = getOriginFromUrl(tab.url);
        const wc = tab.view.webContents;
        return {
          id: tab.id,
          title: tab.title,
          url: tab.url,
          origin,
          isPrivate: tab.isPrivate,
          isLoading: tab.isLoading,
          canGoBack: wc.navigationHistory.canGoBack(),
          canGoForward: wc.navigationHistory.canGoForward(),
          securityState: tab.securityState,
          mixedContentCount: tab.mixedContentCount,
          blockedRequestCount: tab.blockedRequestCount,
          locationEffective: this.locationManager.getEffectiveLocation(tab.id, origin),
          activeApiSignals: this.activityManager.getTabSignals(tab.id),
          certInfo: tab.certInfo,
        };
      });
  }

  getActiveTabId(): string | null {
    return this.activeTabId;
  }

  getDownloads(): DownloadItem[] {
    return this.downloads.slice(0, 100);
  }

  getWebContents(tabId: string): Electron.WebContents | undefined {
    return this.tabs.get(tabId)?.view.webContents;
  }
}

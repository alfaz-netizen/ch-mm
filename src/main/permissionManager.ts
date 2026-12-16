import { randomUUID } from 'node:crypto';
import type { Session, WebContents } from 'electron';
import {
  OriginPermissionMap,
  PendingPermissionPrompt,
  PermissionDecision,
  PermissionEvent,
  PermissionType,
} from '../shared/types';
import {
  getOriginFromUrl,
  SAFE_PERMISSION_DEFAULTS,
  VIRTUALIZATION_SUPPORT,
} from '../shared/privacy';
import { AppStore } from './store';
import { LocationManager } from './locationManager';
import { logger } from './logger';

export type PromptDecision = 'allow-once' | 'always-allow' | 'block';

interface QueuedPrompt {
  prompt: PendingPermissionPrompt;
  resolve: (allowed: boolean) => void;
  timer: NodeJS.Timeout;
}

export class PermissionManager {
  // Scoped strictly by `${tabId}:${origin}` to prevent cross-tab or private-tab leakage
  private allowOnceGrants = new Map<string, Set<PermissionType>>();
  private events: PermissionEvent[] = [];
  private promptQueue: QueuedPrompt[] = [];
  private activePrompt: QueuedPrompt | null = null;
  private onStateChanged: () => void;
  private getTabIdByWebContentsId: (wcId: number) => string | undefined;

  constructor(
    private store: AppStore,
    private locationManager: LocationManager,
    getTabIdByWebContentsId: (wcId: number) => string | undefined,
    onStateChanged: () => void
  ) {
    this.getTabIdByWebContentsId = getTabIdByWebContentsId;
    this.onStateChanged = onStateChanged;
  }

  attachToSession(ses: Session): void {
    ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
      const origin = getOriginFromUrl(requestingOrigin || webContents?.getURL() || '');
      const tabId = webContents ? this.getTabIdByWebContentsId(webContents.id) : undefined;
      const mapped = this.mapElectronPermission(permission, details as { mediaType?: string });

      for (const permType of mapped) {
        if (!this.isPermissionCurrentlyAllowed(origin, permType, tabId)) {
          return false;
        }
      }
      return true;
    });

    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
      const url = details.requestingUrl || webContents.getURL();
      const origin = getOriginFromUrl(url);
      const tabId = this.getTabIdByWebContentsId(webContents.id) || 'unknown';
      const mapped = this.mapElectronPermission(permission, details as { mediaTypes?: string[] });

      void this.handlePermissionRequest(origin, mapped, tabId, url).then((allowed) => {
        callback(allowed);
      });
    });

    ses.setDisplayMediaRequestHandler(async (request, callback) => {
      const origin = getOriginFromUrl(request.frame?.url || '');
      const tabId = request.frame ? this.getTabIdByWebContentsId(request.frame.routingId) : undefined;
      const rule = this.getEffectiveRule(origin, 'screen-sharing');
      if (rule === 'virtual-allow') {
        this.recordEvent(origin, 'screen-sharing', 'blocked', 'virtual-fail-closed', tabId);
        callback({});
        return;
      }
      await this.handlePermissionRequest(origin, ['screen-sharing'], tabId || 'unknown');
      // Fail closed unless an explicit picker source is provided; never silently share entire desktop
      callback({});
    });

    ses.setDevicePermissionHandler((details) => {
      const origin = getOriginFromUrl(details.origin);
      return this.getEffectiveRule(origin, 'other') === 'allow';
    });
  }

  private mapElectronPermission(
    permission: string,
    details?: { mediaTypes?: string[]; mediaType?: string }
  ): PermissionType[] {
    switch (permission) {
      case 'geolocation':
        return ['geolocation'];
      case 'idle-detection':
        return ['idle-detection'];
      case 'notifications':
        return ['notifications'];
      case 'clipboard-read':
      case 'clipboard-sanitized-write':
        return ['clipboard'];
      case 'sensors':
        return ['sensors'];
      case 'display-capture':
        return ['screen-sharing'];
      case 'media': {
        const types: PermissionType[] = [];
        const mediaTypes = details?.mediaTypes ?? (details?.mediaType ? [details.mediaType] : []);
        if (mediaTypes.includes('video')) types.push('camera');
        if (mediaTypes.includes('audio')) types.push('microphone');
        if (types.length === 0) return ['camera', 'microphone'];
        return types;
      }
      default:
        return ['other'];
    }
  }

  getEffectiveRule(origin: string, permission: PermissionType): PermissionDecision {
    const siteMap = this.store.getState().permissionsByOrigin[origin];
    if (siteMap && siteMap[permission]) {
      return siteMap[permission]!;
    }
    return SAFE_PERMISSION_DEFAULTS[permission];
  }

  private getGrantKey(tabId: string | undefined, origin: string): string {
    return `${tabId || 'no-tab'}:${origin}`;
  }

  private isAllowOnceGranted(origin: string, permission: PermissionType, tabId?: string): boolean {
    if (!tabId) return false;
    return this.allowOnceGrants.get(this.getGrantKey(tabId, origin))?.has(permission) ?? false;
  }

  private isPermissionCurrentlyAllowed(origin: string, permission: PermissionType, tabId?: string): boolean {
    const rule = this.getEffectiveRule(origin, permission);

    if (permission === 'geolocation') {
      const loc = this.locationManager.getEffectiveLocation(tabId, origin);
      if (loc.mode === 'blocked') {
        return false;
      }
      if (rule === 'virtual-allow') {
        return true;
      }
    }

    if (rule === 'virtual-allow') {
      // Only allow at Chromium boundary if genuinely CDP-virtualized; otherwise fail closed!
      return VIRTUALIZATION_SUPPORT[permission] === 'cdp-virtualized';
    }

    if (this.isAllowOnceGranted(origin, permission, tabId)) {
      return true;
    }

    return rule === 'allow';
  }

  async handlePermissionRequest(
    origin: string,
    permissions: PermissionType[],
    tabId: string,
    detail?: string
  ): Promise<boolean> {
    for (const permission of permissions) {
      const rule = this.getEffectiveRule(origin, permission);

      if (permission === 'geolocation') {
        const loc = this.locationManager.getEffectiveLocation(tabId, origin);
        if (loc.mode === 'blocked') {
          this.recordEvent(origin, permission, 'blocked', 'location-policy', tabId);
          return false;
        }
      }

      if (rule === 'virtual-allow') {
        if (VIRTUALIZATION_SUPPORT[permission] === 'cdp-virtualized') {
          this.recordEvent(origin, permission, 'virtual-allowed', 'site-rule', tabId);
          continue;
        }
        // Fail closed for permissions that cannot be safely virtualized at Chromium C++ layer
        this.recordEvent(origin, permission, 'blocked', 'virtual-fail-closed', tabId);
        return false;
      }

      if (this.isAllowOnceGranted(origin, permission, tabId)) {
        this.recordEvent(origin, permission, 'allowed', 'user-prompt', tabId);
        continue;
      }

      if (rule === 'block') {
        this.recordEvent(origin, permission, 'blocked', 'site-rule', tabId);
        return false;
      }

      if (rule === 'allow') {
        this.recordEvent(origin, permission, 'allowed', 'site-rule', tabId);
        continue;
      }

      this.recordEvent(origin, permission, 'prompted', 'default', tabId);
      const granted = await this.enqueuePrompt(tabId, origin, permission, detail);
      if (!granted) {
        return false;
      }
    }
    return true;
  }

  async checkPopupPermission(origin: string, tabId: string, targetUrl: string): Promise<boolean> {
    const rule = this.getEffectiveRule(origin, 'popups');
    if (rule === 'allow' || this.isAllowOnceGranted(origin, 'popups', tabId)) {
      this.recordEvent(origin, 'popups', 'allowed', 'site-rule', tabId);
      return true;
    }
    this.recordEvent(origin, 'popups', 'blocked', 'site-rule', tabId);
    logger.info('PermissionManager', `Blocked popup from ${origin} to ${targetUrl}`);
    return false;
  }

  async checkDownloadPermission(origin: string, tabId: string, filename: string): Promise<boolean> {
    const rule = this.getEffectiveRule(origin, 'downloads');
    if (rule === 'allow' || this.isAllowOnceGranted(origin, 'downloads', tabId)) {
      this.recordEvent(origin, 'downloads', 'allowed', 'site-rule', tabId);
      return true;
    }
    if (rule === 'block' || rule === 'virtual-allow') {
      this.recordEvent(origin, 'downloads', 'blocked', 'site-rule', tabId);
      return false;
    }
    this.recordEvent(origin, 'downloads', 'prompted', 'default', tabId);
    return this.enqueuePrompt(tabId, origin, 'downloads', `File: ${filename}`);
  }

  setPermission(origin: string, permission: PermissionType, decision: PermissionDecision): void {
    const normalized = origin === 'unknown' ? origin : getOriginFromUrl(origin);
    this.store.update((draft) => {
      if (!draft.permissionsByOrigin[normalized]) {
        draft.permissionsByOrigin[normalized] = {};
      }
      draft.permissionsByOrigin[normalized][permission] = decision;
    });
    if (decision === 'block') {
      for (const [key, set] of this.allowOnceGrants.entries()) {
        if (key.endsWith(`:${normalized}`)) {
          set.delete(permission);
        }
      }
    }
    logger.info('PermissionManager', `Set ${permission}=${decision} for ${normalized}`);
    this.onStateChanged();
  }

  revokePermission(origin: string, permission: PermissionType): void {
    const normalized = origin === 'unknown' ? origin : getOriginFromUrl(origin);
    for (const [key, set] of this.allowOnceGrants.entries()) {
      if (key.endsWith(`:${normalized}`)) {
        set.delete(permission);
      }
    }
    this.store.update((draft) => {
      if (!draft.permissionsByOrigin[normalized]) {
        draft.permissionsByOrigin[normalized] = {};
      }
      draft.permissionsByOrigin[normalized][permission] = 'block';
    });
    this.recordEvent(normalized, permission, 'revoked', 'revocation');
    logger.info('PermissionManager', `Revoked ${permission} for ${normalized}`);
    this.onStateChanged();
  }

  resetOriginPermissions(origin: string): void {
    const normalized = getOriginFromUrl(origin);
    for (const key of Array.from(this.allowOnceGrants.keys())) {
      if (key.endsWith(`:${normalized}`)) {
        this.allowOnceGrants.delete(key);
      }
    }
    this.store.update((draft) => {
      delete draft.permissionsByOrigin[normalized];
    });
    this.onStateChanged();
  }

  getAllPermissions(): Record<string, OriginPermissionMap> {
    return this.store.getState().permissionsByOrigin;
  }

  getEvents(): PermissionEvent[] {
    return this.events.slice(0, 200);
  }

  getActivePrompt(): PendingPermissionPrompt | null {
    return this.activePrompt?.prompt ?? null;
  }

  respondToPrompt(promptId: string, decision: PromptDecision): void {
    if (!this.activePrompt || this.activePrompt.prompt.promptId !== promptId) {
      return;
    }
    const current = this.activePrompt;
    clearTimeout(current.timer);
    this.activePrompt = null;

    const { origin, permission, tabId } = current.prompt;
    let allowed = false;

    if (decision === 'always-allow') {
      this.setPermission(origin, permission, 'allow');
      this.recordEvent(origin, permission, 'allowed', 'user-prompt', tabId);
      allowed = true;
    } else if (decision === 'allow-once') {
      const key = this.getGrantKey(tabId, origin);
      if (!this.allowOnceGrants.has(key)) {
        this.allowOnceGrants.set(key, new Set());
      }
      this.allowOnceGrants.get(key)!.add(permission);
      this.recordEvent(origin, permission, 'allowed', 'user-prompt', tabId);
      allowed = true;
    } else {
      this.setPermission(origin, permission, 'block');
      this.recordEvent(origin, permission, 'blocked', 'user-prompt', tabId);
      allowed = false;
    }

    current.resolve(allowed);
    this.advancePromptQueue();
    this.onStateChanged();
  }

  private enqueuePrompt(
    tabId: string,
    origin: string,
    permission: PermissionType,
    detail?: string
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const prompt: PendingPermissionPrompt = {
        promptId: randomUUID(),
        tabId,
        origin,
        permission,
        detail,
      };

      const timer = setTimeout(() => {
        if (this.activePrompt?.prompt.promptId === prompt.promptId) {
          this.respondToPrompt(prompt.promptId, 'block');
        }
      }, 60_000);

      this.promptQueue.push({ prompt, resolve, timer });
      if (!this.activePrompt) {
        this.advancePromptQueue();
      }
      this.onStateChanged();
    });
  }

  private advancePromptQueue(): void {
    if (this.activePrompt || this.promptQueue.length === 0) {
      return;
    }
    this.activePrompt = this.promptQueue.shift() ?? null;
  }

  recordEvent(
    origin: string,
    permission: PermissionType,
    decision: PermissionEvent['decision'],
    source: PermissionEvent['source'],
    tabId?: string
  ): void {
    this.events.unshift({
      id: randomUUID(),
      timestamp: Date.now(),
      origin,
      permission,
      decision,
      source,
      tabId,
    });
    if (this.events.length > 300) {
      this.events.length = 300;
    }
    this.onStateChanged();
  }

  clearTabGrants(tabId: string, webContents?: WebContents): void {
    for (const key of Array.from(this.allowOnceGrants.keys())) {
      if (key.startsWith(`${tabId}:`)) {
        this.allowOnceGrants.delete(key);
      }
    }
    if (webContents && !webContents.isDestroyed()) {
      const origin = getOriginFromUrl(webContents.getURL());
      this.allowOnceGrants.delete(this.getGrantKey(tabId, origin));
    }
  }
}

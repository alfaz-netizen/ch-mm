import { randomUUID } from 'node:crypto';
import type { WebContents } from 'electron';
import { ActivityApiUsage, SyntheticIdleState } from '../shared/types';
import { getOriginFromUrl } from '../shared/privacy';
import { AppStore } from './store';
import { PermissionManager } from './permissionManager';
import { logger } from './logger';

export class ActivityManager {
  private events: ActivityApiUsage[] = [];
  private tabSignals = new Map<string, Set<string>>();
  private onStateChanged: () => void;

  constructor(
    private store: AppStore,
    private permissionManager: PermissionManager,
    onStateChanged: () => void
  ) {
    this.onStateChanged = onStateChanged;
  }

  getSyntheticIdleState(): SyntheticIdleState {
    return this.store.getState().syntheticIdleState;
  }

  setSyntheticIdleState(state: SyntheticIdleState): void {
    this.store.update((draft) => {
      draft.syntheticIdleState = {
        isUserActive: Boolean(state.isUserActive),
        isScreenUnlocked: Boolean(state.isScreenUnlocked),
      };
    });
    logger.info('ActivityManager', 'Updated synthetic idle state', state);
    this.onStateChanged();
  }

  async applyIdleEmulation(webContents: WebContents, url?: string): Promise<void> {
    if (webContents.isDestroyed()) return;
    const targetUrl = url || webContents.getURL();
    if (!targetUrl || targetUrl.startsWith('privateshield://') || targetUrl === 'about:blank') {
      return;
    }

    const origin = getOriginFromUrl(targetUrl);
    const rule = this.permissionManager.getEffectiveRule(origin, 'idle-detection');

    try {
      if (rule === 'allow') {
        // Real Allow (explicit opt-in only): clear synthetic idle override
        if (webContents.debugger.isAttached()) {
          await webContents.debugger.sendCommand('Emulation.clearIdleOverride');
        }
        return;
      }

      if (!webContents.debugger.isAttached()) {
        webContents.debugger.attach('1.3');
      }

      if (rule === 'virtual-allow') {
        const synth = this.getSyntheticIdleState();
        await webContents.debugger.sendCommand('Emulation.setIdleOverride', {
          isUserActive: synth.isUserActive,
          isScreenUnlocked: synth.isScreenUnlocked,
        });
      } else {
        // When blocked/revoked/ask: keep synthetic active+unlocked override so even any
        // already-started IdleDetector never receives real OS idle/screen-lock transitions.
        await webContents.debugger.sendCommand('Emulation.setIdleOverride', {
          isUserActive: true,
          isScreenUnlocked: true,
        });
      }
    } catch (err) {
      logger.warn('ActivityManager', 'Failed to apply CDP idle override', {
        origin,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  recordApiSignal(
    tabId: string,
    rawUrl: string,
    api: ActivityApiUsage['api'],
    detail?: string
  ): void {
    const origin = getOriginFromUrl(rawUrl);
    let blocked = false;
    if (api === 'IdleDetector') {
      const rule = this.permissionManager.getEffectiveRule(origin, 'idle-detection');
      blocked = rule !== 'allow' && rule !== 'virtual-allow';
    } else if (api === 'DeviceMotionEvent' || api === 'DeviceOrientationEvent') {
      blocked = this.permissionManager.getEffectiveRule(origin, 'sensors') !== 'allow';
    }

    if (!this.tabSignals.has(tabId)) {
      this.tabSignals.set(tabId, new Set());
    }
    this.tabSignals.get(tabId)!.add(api);

    const recent = this.events[0];
    if (
      recent &&
      recent.tabId === tabId &&
      recent.api === api &&
      recent.origin === origin &&
      Date.now() - recent.timestamp < 1500
    ) {
      return;
    }

    this.events.unshift({
      id: randomUUID(),
      timestamp: Date.now(),
      origin,
      tabId,
      api,
      blocked,
      detail,
    });

    if (this.events.length > 300) {
      this.events.length = 300;
    }
    this.onStateChanged();
  }

  clearTabSignals(tabId: string): void {
    this.tabSignals.delete(tabId);
  }

  getTabSignals(tabId: string): string[] {
    return Array.from(this.tabSignals.get(tabId) ?? []);
  }

  getEvents(): ActivityApiUsage[] {
    return this.events.slice(0, 200);
  }
}

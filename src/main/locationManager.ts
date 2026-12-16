import type { WebContents } from 'electron';
import {
  LocationConfig,
  LocationMode,
  TabLocationOverride,
  VirtualCoordinates,
} from '../shared/types';
import { getOriginFromUrl } from '../shared/privacy';
import { AppStore } from './store';
import { logger } from './logger';

export class LocationManager {
  private tabOverrides = new Map<string, TabLocationOverride>();
  private attachedDebuggers = new Set<number>();
  private onStateChanged: () => void;

  constructor(private store: AppStore, onStateChanged: () => void) {
    this.onStateChanged = onStateChanged;
  }

  getConfig(): LocationConfig {
    return this.store.getState().locationConfig;
  }

  getEffectiveLocation(
    tabId: string | undefined,
    origin: string
  ): { mode: LocationMode; coords: VirtualCoordinates; source: 'tab' | 'site' | 'global' } {
    const normalized = getOriginFromUrl(origin);
    const siteRule = this.store.getState().permissionsByOrigin[normalized]?.geolocation;

    let result: { mode: LocationMode; coords: VirtualCoordinates; source: 'tab' | 'site' | 'global' };
    if (tabId && this.tabOverrides.has(tabId)) {
      const ov = this.tabOverrides.get(tabId)!;
      result = { mode: ov.mode, coords: ov.coords, source: 'tab' };
    } else {
      const config = this.store.getState().locationConfig;
      if (config.siteOverrides[normalized]) {
        const ov = config.siteOverrides[normalized];
        result = { mode: ov.mode, coords: ov.coords, source: 'site' };
      } else {
        result = { mode: config.globalMode, coords: config.globalCoords, source: 'global' };
      }
    }

    // Virtual Allow explicitly requests simulated coordinates and strictly forbids real device location
    if (siteRule === 'virtual-allow') {
      if (result.mode === 'real' || (result.mode === 'blocked' && result.source !== 'tab')) {
        return { ...result, mode: 'virtual' };
      }
    }
    return result;
  }

  setGlobalLocation(mode: LocationMode, coords: VirtualCoordinates): void {
    this.validateCoords(coords);
    this.store.update((draft) => {
      draft.locationConfig.globalMode = mode;
      draft.locationConfig.globalCoords = coords;
    });
    logger.info('LocationManager', `Updated global location mode=${mode}`, coords);
    this.onStateChanged();
  }

  setSiteLocationOverride(origin: string, mode: LocationMode, coords: VirtualCoordinates): void {
    this.validateCoords(coords);
    const normalized = getOriginFromUrl(origin);
    this.store.update((draft) => {
      draft.locationConfig.siteOverrides[normalized] = { mode, coords };
    });
    logger.info('LocationManager', `Updated site location override for ${normalized} mode=${mode}`, coords);
    this.onStateChanged();
  }

  clearSiteLocationOverride(origin: string): void {
    const normalized = getOriginFromUrl(origin);
    this.store.update((draft) => {
      delete draft.locationConfig.siteOverrides[normalized];
    });
    this.onStateChanged();
  }

  setTabLocationOverride(tabId: string, mode: LocationMode, coords: VirtualCoordinates): void {
    this.validateCoords(coords);
    this.tabOverrides.set(tabId, { mode, coords });
    logger.info('LocationManager', `Updated tab ${tabId} location override mode=${mode}`, coords);
    this.onStateChanged();
  }

  clearTabLocationOverride(tabId: string): void {
    this.tabOverrides.delete(tabId);
    this.onStateChanged();
  }

  resetToBlockedDefault(): void {
    this.tabOverrides.clear();
    this.store.update((draft) => {
      draft.locationConfig.globalMode = 'blocked';
      draft.locationConfig.siteOverrides = {};
    });
    logger.info('LocationManager', 'Reset all location settings to blocked default');
    this.onStateChanged();
  }

  async applyToWebContents(tabId: string, webContents: WebContents, url?: string): Promise<void> {
    if (webContents.isDestroyed()) return;
    const targetUrl = url || webContents.getURL();
    if (!targetUrl || targetUrl.startsWith('privateshield://') || targetUrl === 'about:blank') {
      return;
    }

    const origin = getOriginFromUrl(targetUrl);
    const effective = this.getEffectiveLocation(tabId, origin);
    const siteRule = this.store.getState().permissionsByOrigin[origin]?.geolocation;

    try {
      // Fail-closed: if blocked by location mode or permission rule, inject CDP empty override (POSITION_UNAVAILABLE)
      // so active watchPosition() listeners immediately stop and never fall back to Windows Location.
      const shouldFailClosed = effective.mode === 'blocked' || siteRule === 'block';

      if (effective.mode === 'real' && !shouldFailClosed && siteRule === 'allow') {
        if (webContents.debugger.isAttached()) {
          await webContents.debugger.sendCommand('Emulation.clearGeolocationOverride');
        }
        return;
      }

      if (!webContents.debugger.isAttached()) {
        webContents.debugger.attach('1.3');
        this.attachedDebuggers.add(webContents.id);
        webContents.once('destroyed', () => {
          this.attachedDebuggers.delete(webContents.id);
        });
      }

      if (shouldFailClosed) {
        await webContents.debugger.sendCommand('Emulation.setGeolocationOverride', {});
        return;
      }

      if (effective.mode === 'virtual') {
        await webContents.debugger.sendCommand('Emulation.setGeolocationOverride', {
          latitude: effective.coords.latitude,
          longitude: effective.coords.longitude,
          accuracy: effective.coords.accuracy || 25,
        });
      }
    } catch (err) {
      logger.warn('LocationManager', 'Failed to apply CDP geolocation emulation', {
        tabId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private validateCoords(coords: VirtualCoordinates): void {
    if (
      !Number.isFinite(coords.latitude) ||
      coords.latitude < -90 ||
      coords.latitude > 90 ||
      !Number.isFinite(coords.longitude) ||
      coords.longitude < -180 ||
      coords.longitude > 180
    ) {
      throw new Error('Invalid coordinates: latitude must be [-90, 90] and longitude [-180, 180]');
    }
  }
}

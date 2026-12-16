import fs from 'node:fs';
import path from 'node:path';
import {
  BookmarkItem,
  HistoryItem,
  LocationConfig,
  NetworkBlockRule,
  OriginPermissionMap,
  SecuritySettings,
  SyntheticIdleState,
} from '../shared/types';
import {
  CITY_PRESETS,
  DEFAULT_SECURITY_SETTINGS,
  isValidPermissionDecision,
  isValidPermissionType,
} from '../shared/privacy';
import { logger } from './logger';

export interface PersistedState {
  permissionsByOrigin: Record<string, OriginPermissionMap>;
  locationConfig: LocationConfig;
  syntheticIdleState: SyntheticIdleState;
  settings: SecuritySettings;
  networkRules: NetworkBlockRule[];
  bookmarks: BookmarkItem[];
  history: HistoryItem[];
}

const DEFAULT_PERSISTED_STATE: PersistedState = {
  permissionsByOrigin: {},
  locationConfig: {
    globalMode: 'blocked',
    globalCoords: {
      latitude: CITY_PRESETS[0].latitude,
      longitude: CITY_PRESETS[0].longitude,
      accuracy: CITY_PRESETS[0].accuracy,
      label: CITY_PRESETS[0].label,
    },
    siteOverrides: {},
  },
  syntheticIdleState: {
    isUserActive: true,
    isScreenUnlocked: true,
  },
  settings: { ...DEFAULT_SECURITY_SETTINGS },
  networkRules: [],
  bookmarks: [],
  history: [],
};

export class AppStore {
  private filePath = '';
  private state: PersistedState = structuredClone(DEFAULT_PERSISTED_STATE);

  init(userDataDir: string): void {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.filePath = path.join(userDataDir, 'privateshield-state.json');
    this.load();
  }

  private sanitizePermissions(raw: unknown): Record<string, OriginPermissionMap> {
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, OriginPermissionMap> = {};
    for (const [origin, map] of Object.entries(raw as Record<string, unknown>)) {
      if (!map || typeof map !== 'object') continue;
      const cleanMap: OriginPermissionMap = {};
      for (const [perm, decision] of Object.entries(map as Record<string, unknown>)) {
        if (isValidPermissionType(perm) && isValidPermissionDecision(decision)) {
          cleanMap[perm] = decision;
        }
      }
      out[origin] = cleanMap;
    }
    return out;
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) {
      this.save();
      return;
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      this.state = {
        permissionsByOrigin: this.sanitizePermissions(parsed.permissionsByOrigin),
        locationConfig: {
          globalMode: parsed.locationConfig?.globalMode ?? 'blocked',
          globalCoords:
            parsed.locationConfig?.globalCoords ??
            structuredClone(DEFAULT_PERSISTED_STATE.locationConfig.globalCoords),
          siteOverrides: parsed.locationConfig?.siteOverrides ?? {},
        },
        syntheticIdleState: {
          isUserActive: parsed.syntheticIdleState?.isUserActive ?? true,
          isScreenUnlocked: parsed.syntheticIdleState?.isScreenUnlocked ?? true,
        },
        settings: {
          ...DEFAULT_SECURITY_SETTINGS,
          ...(parsed.settings ?? {}),
        },
        networkRules: Array.isArray(parsed.networkRules) ? parsed.networkRules : [],
        bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
        history: Array.isArray(parsed.history) ? parsed.history.slice(0, 500) : [],
      };
    } catch (err) {
      logger.error('AppStore', 'Failed to parse persisted state, resetting to secure defaults', {
        error: err instanceof Error ? err.message : String(err),
      });
      this.state = structuredClone(DEFAULT_PERSISTED_STATE);
      this.save();
    }
  }

  save(): void {
    if (!this.filePath) return;
    const tmpPath = `${this.filePath}.tmp`;
    try {
      fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch (err) {
      logger.error('AppStore', 'Failed to save state', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  getState(): PersistedState {
    return this.state;
  }

  update(mutator: (draft: PersistedState) => void): void {
    mutator(this.state);
    this.save();
  }
}

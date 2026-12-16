export type PermissionType =
  | 'geolocation'
  | 'idle-detection'
  | 'camera'
  | 'microphone'
  | 'notifications'
  | 'clipboard'
  | 'sensors'
  | 'screen-sharing'
  | 'popups'
  | 'downloads'
  | 'other';

export type PermissionDecision = 'allow' | 'virtual-allow' | 'block' | 'ask';

export type VirtualizationCapability = 'cdp-virtualized' | 'fail-closed';

export type OriginPermissionMap = Partial<Record<PermissionType, PermissionDecision>>;

export type LocationMode = 'blocked' | 'virtual' | 'real';

export interface VirtualCoordinates {
  latitude: number;
  longitude: number;
  accuracy: number;
  label: string;
}

export interface SyntheticIdleState {
  isUserActive: boolean;
  isScreenUnlocked: boolean;
}

export interface CityPreset {
  id: string;
  label: string;
  country: string;
  latitude: number;
  longitude: number;
  accuracy: number;
}

export interface LocationConfig {
  globalMode: LocationMode;
  globalCoords: VirtualCoordinates;
  siteOverrides: Record<string, { mode: LocationMode; coords: VirtualCoordinates }>;
}

export interface TabLocationOverride {
  mode: LocationMode;
  coords: VirtualCoordinates;
}

export type ThirdPartyCookiePolicy = 'block-third-party' | 'block-all' | 'allow';
export type WebRTCPolicy = 'disable_non_proxied_udp' | 'default_public_interface_only' | 'default';
export type DnsProvider = 'system' | 'cloudflare' | 'quad9' | 'google' | 'custom';
export type SearchEngine = 'duckduckgo' | 'startpage' | 'brave' | 'google' | 'bing';

export interface SecuritySettings {
  searchEngine: SearchEngine;
  thirdPartyCookiePolicy: ThirdPartyCookiePolicy;
  webRtcPolicy: WebRTCPolicy;
  dnsProvider: DnsProvider;
  customDohUrl: string;
  blockTrackers: boolean;
  blockMixedContent: boolean;
  blockDangerousDownloads: boolean;
  maskSensitiveNetworkData: boolean;
  homepageUrl: string;
}

export type RequestCategory =
  | 'location'
  | 'activity'
  | 'analytics'
  | 'tracking'
  | 'cookies'
  | 'api';

export interface NetworkLogEntry {
  id: string;
  timestamp: number;
  tabId: string;
  pageOrigin: string;
  websiteDomain: string;
  url: string;
  method: string;
  resourceType: string;
  statusCode?: number;
  statusLine?: string;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  maskedRequestHeaders: Record<string, string>;
  maskedResponseHeaders: Record<string, string>;
  payloadPreview?: string;
  maskedPayloadPreview?: string;
  dataSize: number;
  thirdParty: boolean;
  categories: RequestCategory[];
  blocked: boolean;
  blockReason?: string;
  error?: string;
}

export interface NetworkBlockRule {
  id: string;
  pattern: string;
  type: 'domain' | 'url-substring' | 'category';
  category?: RequestCategory;
  enabled: boolean;
  createdAt: number;
}

export interface PermissionEvent {
  id: string;
  timestamp: number;
  origin: string;
  permission: PermissionType;
  decision: 'allowed' | 'virtual-allowed' | 'blocked' | 'prompted' | 'revoked';
  source: 'default' | 'site-rule' | 'user-prompt' | 'location-policy' | 'virtual-fail-closed' | 'revocation';
  tabId?: string;
}

export interface ActivityApiUsage {
  id: string;
  timestamp: number;
  origin: string;
  tabId: string;
  api: 'IdleDetector' | 'DeviceMotionEvent' | 'DeviceOrientationEvent' | 'visibilitychange' | 'userActivation';
  blocked: boolean;
  detail?: string;
}

export interface PendingPermissionPrompt {
  promptId: string;
  tabId: string;
  origin: string;
  permission: PermissionType;
  detail?: string;
}

export type SecurityState = 'secure' | 'insecure' | 'mixed-content' | 'cert-error' | 'internal';

export interface TabInfo {
  id: string;
  title: string;
  url: string;
  origin: string;
  isPrivate: boolean;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  securityState: SecurityState;
  mixedContentCount: number;
  blockedRequestCount: number;
  locationEffective: {
    mode: LocationMode;
    coords: VirtualCoordinates;
    source: 'tab' | 'site' | 'global';
  };
  activeApiSignals: string[];
  certInfo?: {
    issuerName: string;
    subjectName: string;
    validExpiry: number;
  };
}

export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  createdAt: number;
}

export interface HistoryItem {
  id: string;
  title: string;
  url: string;
  visitedAt: number;
}

export interface DownloadItem {
  id: string;
  filename: string;
  url: string;
  origin: string;
  savePath: string;
  totalBytes: number;
  receivedBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted' | 'blocked';
  sha256?: string;
  dangerReason?: string;
  startedAt: number;
}

export interface ProfileDiagnostics {
  appName: string;
  appVersion: string;
  electronVersion: string;
  chromiumVersion: string;
  userDataPath: string;
  isIsolatedFromChrome: boolean;
  chromeDefaultPathDetected: boolean;
  separatePartitionName: string;
}

export interface BrowserStateSnapshot {
  tabs: TabInfo[];
  activeTabId: string | null;
  permissionsByOrigin: Record<string, OriginPermissionMap>;
  permissionEvents: PermissionEvent[];
  locationConfig: LocationConfig;
  syntheticIdleState: SyntheticIdleState;
  activityEvents: ActivityApiUsage[];
  settings: SecuritySettings;
  networkRules: NetworkBlockRule[];
  bookmarks: BookmarkItem[];
  history: HistoryItem[];
  downloads: DownloadItem[];
  pendingPrompt: PendingPermissionPrompt | null;
  diagnostics: ProfileDiagnostics;
}

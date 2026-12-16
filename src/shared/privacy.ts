import {
  CityPreset,
  PermissionDecision,
  PermissionType,
  RequestCategory,
  SearchEngine,
  SecuritySettings,
  VirtualizationCapability,
} from './types';

export const ALL_PERMISSION_TYPES: PermissionType[] = [
  'geolocation',
  'idle-detection',
  'camera',
  'microphone',
  'notifications',
  'clipboard',
  'sensors',
  'screen-sharing',
  'popups',
  'downloads',
  'other',
];

export const VALID_PERMISSION_DECISIONS: PermissionDecision[] = [
  'allow',
  'virtual-allow',
  'block',
  'ask',
];

export const VIRTUALIZATION_SUPPORT: Record<PermissionType, VirtualizationCapability> = {
  geolocation: 'cdp-virtualized',
  'idle-detection': 'cdp-virtualized',
  camera: 'fail-closed',
  microphone: 'fail-closed',
  notifications: 'fail-closed',
  clipboard: 'fail-closed',
  sensors: 'fail-closed',
  'screen-sharing': 'fail-closed',
  popups: 'fail-closed',
  downloads: 'fail-closed',
  other: 'fail-closed',
};

export const PERMISSION_LABELS: Record<PermissionType, string> = {
  geolocation: 'Location / Geolocation',
  'idle-detection': 'Activity Sensor / Idle Detection',
  camera: 'Camera',
  microphone: 'Microphone',
  notifications: 'Notifications',
  clipboard: 'Clipboard',
  sensors: 'Motion & Orientation Sensors',
  'screen-sharing': 'Screen Sharing',
  popups: 'Pop-ups',
  downloads: 'Downloads',
  other: 'Other Browser Permissions',
};

export const SAFE_PERMISSION_DEFAULTS: Record<PermissionType, 'block' | 'ask'> = {
  geolocation: 'block',
  'idle-detection': 'block',
  camera: 'ask',
  microphone: 'ask',
  notifications: 'block',
  clipboard: 'ask',
  sensors: 'block',
  'screen-sharing': 'ask',
  popups: 'block',
  downloads: 'ask',
  other: 'block',
};

export const CITY_PRESETS: CityPreset[] = [
  { id: 'nyc', label: 'New York, USA', country: 'US', latitude: 40.7128, longitude: -74.006, accuracy: 25 },
  { id: 'bom', label: 'Mumbai, India', country: 'IN', latitude: 19.076, longitude: 72.8777, accuracy: 25 },
  { id: 'del', label: 'New Delhi, India', country: 'IN', latitude: 28.6139, longitude: 77.209, accuracy: 25 },
  { id: 'blr', label: 'Bengaluru, India', country: 'IN', latitude: 12.9716, longitude: 77.5946, accuracy: 25 },
  { id: 'hyd', label: 'Hyderabad, India', country: 'IN', latitude: 17.385, longitude: 78.4867, accuracy: 25 },
  { id: 'pnq', label: 'Pune, India', country: 'IN', latitude: 18.5204, longitude: 73.8567, accuracy: 25 },
  { id: 'dxb', label: 'Dubai, UAE', country: 'AE', latitude: 25.2048, longitude: 55.2708, accuracy: 25 },
  { id: 'lon', label: 'London, UK', country: 'GB', latitude: 51.5074, longitude: -0.1278, accuracy: 25 },
  { id: 'tok', label: 'Tokyo, Japan', country: 'JP', latitude: 35.6762, longitude: 139.6503, accuracy: 25 },
  { id: 'ber', label: 'Berlin, Germany', country: 'DE', latitude: 52.52, longitude: 13.405, accuracy: 25 },
  { id: 'syd', label: 'Sydney, Australia', country: 'AU', latitude: -33.8688, longitude: 151.2093, accuracy: 25 },
  { id: 'sin', label: 'Singapore', country: 'SG', latitude: 1.3521, longitude: 103.8198, accuracy: 25 },
  { id: 'tor', label: 'Toronto, Canada', country: 'CA', latitude: 43.6532, longitude: -79.3832, accuracy: 25 },
  { id: 'zur', label: 'Zurich, Switzerland', country: 'CH', latitude: 47.3769, longitude: 8.5417, accuracy: 25 },
];

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  searchEngine: 'duckduckgo',
  thirdPartyCookiePolicy: 'block-third-party',
  webRtcPolicy: 'disable_non_proxied_udp',
  dnsProvider: 'cloudflare',
  customDohUrl: '',
  blockTrackers: true,
  blockMixedContent: true,
  blockDangerousDownloads: true,
  maskSensitiveNetworkData: true,
  homepageUrl: 'privateshield://home',
};

export const NETWORK_VISIBILITY_LIMITATIONS = [
  'WebSocket (ws:// / wss://) HTTP upgrade handshakes are logged, but individual WebSocket message frames are not exposed by Chromium webRequest.',
  'WebRTC ICE/STUN/TURN and peer media UDP/TCP packets bypass Chromium webRequest completely.',
  'Service Worker background fetches may lack a specific initiating tabId and appear under background context.',
  'Browser-internal traffic (e.g., DNS-over-HTTPS resolver lookups or internal Chromium updates) is outside tab webRequest scope.',
];

export function isValidPermissionType(value: unknown): value is PermissionType {
  return typeof value === 'string' && ALL_PERMISSION_TYPES.includes(value as PermissionType);
}

export function isValidPermissionDecision(value: unknown): value is PermissionDecision {
  return typeof value === 'string' && VALID_PERMISSION_DECISIONS.includes(value as PermissionDecision);
}

export function getOriginFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
    if (parsed.protocol === 'privateshield:') {
      return `privateshield://${parsed.hostname || 'home'}`;
    }
    return parsed.protocol;
  } catch {
    return 'unknown';
  }
}

export function extractHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function getRegistrableDomain(hostname: string): string {
  if (!hostname) return '';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname === 'localhost') {
    return hostname;
  }
  const parts = hostname.split('.').filter(Boolean);
  if (parts.length <= 2) return hostname;
  const sldTwoPart = new Set(['co.uk', 'org.uk', 'com.au', 'co.jp', 'com.br', 'co.in']);
  const tailTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (sldTwoPart.has(tailTwo) && parts.length >= 3) {
    return `${parts[parts.length - 3]}.${tailTwo}`;
  }
  return tailTwo;
}

export function isThirdPartyRequest(requestUrl: string, pageOrigin: string): boolean {
  const reqHost = extractHostname(requestUrl);
  const pageHost = extractHostname(pageOrigin);
  if (!reqHost || !pageHost) return false;
  if (reqHost === pageHost) return false;
  return getRegistrableDomain(reqHost) !== getRegistrableDomain(pageHost);
}

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'x-csrf-token',
  'x-xsrf-token',
  'x-session-id',
]);

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (SENSITIVE_HEADER_NAMES.has(lower) || /token|secret|auth|session|cookie|key/i.test(lower)) {
      if (lower === 'cookie' || lower === 'set-cookie') {
        const cookieNames = v
          .split(';')
          .map((part) => part.trim().split('=')[0])
          .filter(Boolean);
        out[k] = `[MASKED ${cookieNames.length} cookie(s): ${cookieNames.slice(0, 5).join(', ')}]`;
      } else {
        out[k] = v.length > 8 ? `${v.slice(0, 3)}***[MASKED]` : '***[MASKED]';
      }
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function redactPayload(raw: string): string {
  if (!raw) return raw;
  let result = raw;
  result = result.replace(
    /("(?:password|passwd|pwd|secret|token|access_token|refresh_token|id_token|api_key|apikey|auth|authorization|session|sessionid|jwt|ssn|credit_card|cvv)"\s*:\s*)"([^"]*)"/gi,
    '$1"***[MASKED]"'
  );
  result = result.replace(
    /((?:^|&)(?:password|passwd|pwd|secret|token|access_token|refresh_token|api_key|apikey|auth|session|jwt)=)([^&\s]*)/gi,
    '$1***[MASKED]'
  );
  result = result.replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1***[MASKED]');
  return result;
}

export function redactUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = parsed.username ? '***' : '';
      parsed.password = parsed.password ? '***' : '';
    }
    const sensitiveParams = /^(?:token|access_token|refresh_token|id_token|api_key|apikey|password|passwd|pwd|secret|auth|code|session|jwt|key)$/i;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (sensitiveParams.test(key)) {
        parsed.searchParams.set(key, '***[MASKED]');
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(
      /([?&](?:token|access_token|refresh_token|id_token|api_key|apikey|password|passwd|pwd|secret|auth|code|session|jwt)=)([^&\s]+)/gi,
      '$1***[MASKED]'
    );
  }
}

export function redactLogText(text: string): string {
  return redactPayload(text)
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1$2:***@')
    .replace(
      /([?&](?:token|access_token|refresh_token|id_token|api_key|apikey|password|passwd|pwd|secret|auth|code|session|jwt)=)([^&\s]+)/gi,
      '$1***[MASKED]'
    );
}

const KNOWN_TRACKER_PATTERNS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'googletagmanager.com',
  'google-analytics.com',
  'analytics.google.com',
  'facebook.net',
  'connect.facebook.net',
  'pixel.facebook.com',
  'scorecardresearch.com',
  'quantserve.com',
  'adnxs.com',
  'criteo.com',
  'taboola.com',
  'outbrain.com',
  'hotjar.com',
  'mixpanel.com',
  'segment.io',
  'segment.com',
  'amplitude.com',
  'clarity.ms',
  'bat.bing.com',
  'ads-twitter.com',
  'tiktok.com/i18n/pixel',
  'sentry.io',
  'fullstory.com',
  'matomo.',
  'plausible.',
];

export function isKnownTrackerUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
  return KNOWN_TRACKER_PATTERNS.some((p) => lower.includes(p));
}

export function classifyRequest(params: {
  url: string;
  method: string;
  resourceType: string;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  payloadPreview?: string;
  thirdParty: boolean;
}): RequestCategory[] {
  const categories = new Set<RequestCategory>();
  const lowerUrl = params.url.toLowerCase();
  const payload = (params.payloadPreview || '').toLowerCase();

  if (
    /lat=|lng=|lon=|latitude|longitude|geoloc|geoip|location|coords/i.test(lowerUrl) ||
    /latitude|longitude|coords/i.test(payload)
  ) {
    categories.add('location');
  }

  if (
    /idle|activity|presence|heartbeat|telemetry|ping|visibility|active_time|focus/i.test(lowerUrl) ||
    /idlestate|userstate|screenstate|visibility|heartbeat/i.test(payload)
  ) {
    categories.add('activity');
  }

  if (
    /analytics|metrics|collect|ga\?|gtag|matomo|mixpanel|amplitude|segment|clarity|plausible/i.test(lowerUrl)
  ) {
    categories.add('analytics');
  }

  if (
    isKnownTrackerUrl(lowerUrl) ||
    /track|pixel|beacon|adserver|doubleclick|criteo|fingerprint/i.test(lowerUrl) ||
    params.resourceType === 'ping'
  ) {
    categories.add('tracking');
  }

  const hasCookieHeader =
    Object.keys(params.requestHeaders).some((k) => k.toLowerCase() === 'cookie') ||
    Object.keys(params.responseHeaders).some((k) => k.toLowerCase() === 'set-cookie');
  if (hasCookieHeader) {
    categories.add('cookies');
  }

  if (
    params.resourceType === 'xhr' ||
    params.resourceType === 'fetch' ||
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(params.method.toUpperCase()) ||
    /\/api\/|graphql/i.test(lowerUrl)
  ) {
    categories.add('api');
  }

  return Array.from(categories);
}

const SEARCH_ENGINE_TEMPLATES: Record<SearchEngine, string> = {
  duckduckgo: 'https://duckduckgo.com/?q=%s',
  startpage: 'https://www.startpage.com/sp/search?query=%s',
  brave: 'https://search.brave.com/search?q=%s',
  google: 'https://www.google.com/search?q=%s',
  bing: 'https://www.bing.com/search?q=%s',
};

export function resolveNavigationTarget(input: string, searchEngine: SearchEngine): string {
  const trimmed = input.trim();
  if (!trimmed) return 'privateshield://home';
  if (trimmed.startsWith('privateshield://')) return trimmed;

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  if (
    !/\s/.test(trimmed) &&
    (/^localhost(:\d+)?(\/.*)?$/i.test(trimmed) ||
      /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(trimmed) ||
      /^[a-z0-9-]+(\.[a-z0-9-]+)+([:/?#].*)?$/i.test(trimmed))
  ) {
    const isLocal = /^localhost|^127\.0\.0\.1|^\[::1\]/i.test(trimmed);
    return `${isLocal ? 'http' : 'https'}://${trimmed}`;
  }

  const template = SEARCH_ENGINE_TEMPLATES[searchEngine] || SEARCH_ENGINE_TEMPLATES.duckduckgo;
  return template.replace('%s', encodeURIComponent(trimmed));
}

const DANGEROUS_EXTENSIONS = new Set([
  '.exe', '.msi', '.bat', '.cmd', '.ps1', '.vbs', '.vbe', '.js', '.jse',
  '.wsf', '.wsh', '.scr', '.pif', '.com', '.cpl', '.hta', '.reg',
]);

export function isDangerousDownloadExtension(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx === -1) return false;
  return DANGEROUS_EXTENSIONS.has(lower.slice(dotIdx));
}

export function sanitizeFilename(filename: string): string {
  const base = filename.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return base || 'download.bin';
}

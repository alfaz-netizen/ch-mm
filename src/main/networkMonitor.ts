import { randomUUID } from 'node:crypto';
import type { Session } from 'electron';
import {
  NetworkBlockRule,
  NetworkLogEntry,
  RequestCategory,
} from '../shared/types';
import {
  classifyRequest,
  extractHostname,
  getOriginFromUrl,
  isKnownTrackerUrl,
  isThirdPartyRequest,
  redactHeaders,
  redactPayload,
  redactUrl,
} from '../shared/privacy';
import { AppStore } from './store';
import { logger } from './logger';

interface TabContext {
  tabId: string;
  pageOrigin: string;
}

export class NetworkMonitor {
  private entries = new Map<string, NetworkLogEntry>();
  private orderedIds: string[] = [];
  private maxEntries = 2000;
  private attachedSessions = new WeakSet<Session>();
  private getTabContextByWcId: (wcId: number) => TabContext | undefined;
  private onBlockedRequest: (tabId: string, reason: string) => void;
  private onEntryUpdate: (entry: NetworkLogEntry) => void;

  constructor(
    private store: AppStore,
    getTabContextByWcId: (wcId: number) => TabContext | undefined,
    onBlockedRequest: (tabId: string, reason: string) => void,
    onEntryUpdate: (entry: NetworkLogEntry) => void
  ) {
    this.getTabContextByWcId = getTabContextByWcId;
    this.onBlockedRequest = onBlockedRequest;
    this.onEntryUpdate = onEntryUpdate;
  }

  attachToSession(ses: Session): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);

    ses.webRequest.onBeforeRequest((details, callback) => {
      if (details.url.startsWith('file://') || details.url.startsWith('devtools://')) {
        callback({});
        return;
      }

      const settings = this.store.getState().settings;
      const ctx = details.webContentsId ? this.getTabContextByWcId(details.webContentsId) : undefined;
      const tabId = ctx?.tabId || 'background';
      const pageOrigin = ctx?.pageOrigin || getOriginFromUrl(details.referrer || details.url);
      const thirdParty = isThirdPartyRequest(details.url, pageOrigin);
      const payloadRaw = this.extractPayload(details.uploadData);
      const payloadRedacted = payloadRaw ? redactPayload(payloadRaw) : undefined;
      const categories = classifyRequest({
        url: details.url,
        method: details.method,
        resourceType: details.resourceType,
        requestHeaders: {},
        responseHeaders: {},
        payloadPreview: payloadRaw,
        thirdParty,
      });

      const blockReason = this.evaluateBlockReason(
        details.url,
        pageOrigin,
        thirdParty,
        categories,
        details.resourceType
      );

      const safeDisplayUrl = settings.maskSensitiveNetworkData ? redactUrl(details.url) : details.url;

      const entry: NetworkLogEntry = {
        id: String(details.id),
        timestamp: Date.now(),
        tabId,
        pageOrigin,
        websiteDomain: extractHostname(details.url) || pageOrigin,
        url: safeDisplayUrl,
        method: details.method,
        resourceType: details.resourceType,
        requestHeaders: {},
        responseHeaders: {},
        maskedRequestHeaders: {},
        maskedResponseHeaders: {},
        payloadPreview: payloadRedacted,
        maskedPayloadPreview: payloadRedacted,
        dataSize: payloadRaw ? Buffer.byteLength(payloadRaw, 'utf8') : 0,
        thirdParty,
        categories,
        blocked: Boolean(blockReason),
        blockReason,
      };

      this.upsertEntry(entry);

      if (blockReason) {
        this.onBlockedRequest(tabId, blockReason);
        logger.info('NetworkMonitor', `Blocked ${details.method} ${safeDisplayUrl}`, { reason: blockReason });
        callback({ cancel: true });
        return;
      }

      callback({});
    });

    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      if (details.url.startsWith('file://') || details.url.startsWith('devtools://')) {
        callback({});
        return;
      }

      const entry = this.entries.get(String(details.id));
      const headers = { ...details.requestHeaders };
      const settings = this.store.getState().settings;
      const thirdParty = entry?.thirdParty ?? false;

      if (
        settings.thirdPartyCookiePolicy === 'block-all' ||
        (settings.thirdPartyCookiePolicy === 'block-third-party' && thirdParty)
      ) {
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === 'cookie') {
            delete headers[key];
          }
        }
      }

      if (entry) {
        const mask = settings.maskSensitiveNetworkData;
        entry.maskedRequestHeaders = redactHeaders(headers);
        entry.requestHeaders = mask ? entry.maskedRequestHeaders : headers;
        entry.categories = classifyRequest({
          url: details.url,
          method: entry.method,
          resourceType: entry.resourceType,
          requestHeaders: headers,
          responseHeaders: entry.responseHeaders,
          payloadPreview: entry.payloadPreview,
          thirdParty: entry.thirdParty,
        });
        this.onEntryUpdate(entry);
      }

      callback({ requestHeaders: headers });
    });

    ses.webRequest.onHeadersReceived((details, callback) => {
      if (details.url.startsWith('file://') || details.url.startsWith('devtools://')) {
        callback({});
        return;
      }

      const entry = this.entries.get(String(details.id));
      const rawResp = details.responseHeaders ?? {};
      const flatHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawResp)) {
        flatHeaders[k] = Array.isArray(v) ? v.join('; ') : String(v);
      }

      const settings = this.store.getState().settings;
      const thirdParty = entry?.thirdParty ?? false;
      const mutableResp = { ...rawResp };

      if (
        settings.thirdPartyCookiePolicy === 'block-all' ||
        (settings.thirdPartyCookiePolicy === 'block-third-party' && thirdParty)
      ) {
        for (const key of Object.keys(mutableResp)) {
          if (key.toLowerCase() === 'set-cookie') {
            delete mutableResp[key];
          }
        }
      }

      if (entry) {
        const mask = settings.maskSensitiveNetworkData;
        entry.statusCode = details.statusCode;
        entry.statusLine = details.statusLine;
        entry.maskedResponseHeaders = redactHeaders(flatHeaders);
        entry.responseHeaders = mask ? entry.maskedResponseHeaders : flatHeaders;
        const contentLen = Number(flatHeaders['content-length'] || flatHeaders['Content-Length'] || 0);
        if (Number.isFinite(contentLen) && contentLen > 0) {
          entry.dataSize += contentLen;
        }
        entry.categories = classifyRequest({
          url: details.url,
          method: entry.method,
          resourceType: entry.resourceType,
          requestHeaders: entry.requestHeaders,
          responseHeaders: flatHeaders,
          payloadPreview: entry.payloadPreview,
          thirdParty: entry.thirdParty,
        });
        this.onEntryUpdate(entry);
      }

      callback({ responseHeaders: mutableResp });
    });

    ses.webRequest.onCompleted((details) => {
      const entry = this.entries.get(String(details.id));
      if (!entry) return;
      entry.statusCode = details.statusCode;
      this.onEntryUpdate(entry);
    });

    ses.webRequest.onErrorOccurred((details) => {
      const entry = this.entries.get(String(details.id));
      if (!entry) return;
      entry.error = details.error;
      this.onEntryUpdate(entry);
    });
  }

  private evaluateBlockReason(
    url: string,
    pageOrigin: string,
    thirdParty: boolean,
    categories: RequestCategory[],
    resourceType: string
  ): string | undefined {
    const settings = this.store.getState().settings;
    const lowerUrl = url.toLowerCase();
    const host = extractHostname(url);

    if (
      settings.blockMixedContent &&
      pageOrigin.startsWith('https://') &&
      lowerUrl.startsWith('http://') &&
      resourceType !== 'mainFrame'
    ) {
      return 'mixed-content-blocked';
    }

    if (settings.blockTrackers && (thirdParty || resourceType === 'ping') && isKnownTrackerUrl(lowerUrl)) {
      return 'tracker-blocked';
    }

    for (const rule of this.store.getState().networkRules) {
      if (!rule.enabled) continue;
      if (rule.type === 'domain' && (host === rule.pattern.toLowerCase() || host.endsWith(`.${rule.pattern.toLowerCase()}`))) {
        return `rule-domain:${rule.pattern}`;
      }
      if (rule.type === 'url-substring' && lowerUrl.includes(rule.pattern.toLowerCase())) {
        return `rule-url:${rule.pattern}`;
      }
      if (rule.type === 'category' && rule.category && categories.includes(rule.category)) {
        return `rule-category:${rule.category}`;
      }
    }

    return undefined;
  }

  private extractPayload(uploadData?: Electron.UploadData[]): string | undefined {
    if (!uploadData || uploadData.length === 0) return undefined;
    const chunks: string[] = [];
    for (const part of uploadData) {
      if (part.bytes && part.bytes.length > 0) {
        chunks.push(part.bytes.toString('utf8', 0, Math.min(part.bytes.length, 4096)));
      } else if (part.file) {
        chunks.push(`[file:${part.file}]`);
      }
    }
    const combined = chunks.join('');
    return combined ? combined.slice(0, 4096) : undefined;
  }

  private upsertEntry(entry: NetworkLogEntry): void {
    if (!this.entries.has(entry.id)) {
      this.orderedIds.unshift(entry.id);
      if (this.orderedIds.length > this.maxEntries) {
        const oldest = this.orderedIds.pop();
        if (oldest) this.entries.delete(oldest);
      }
    }
    this.entries.set(entry.id, entry);
    this.onEntryUpdate(entry);
  }

  getEntries(): NetworkLogEntry[] {
    return this.orderedIds
      .map((id) => this.entries.get(id))
      .filter((e): e is NetworkLogEntry => Boolean(e));
  }

  clearEntries(): void {
    this.entries.clear();
    this.orderedIds = [];
  }

  addRule(pattern: string, type: NetworkBlockRule['type'], category?: RequestCategory): NetworkBlockRule {
    const rule: NetworkBlockRule = {
      id: randomUUID(),
      pattern: pattern.trim(),
      type,
      category,
      enabled: true,
      createdAt: Date.now(),
    };
    this.store.update((draft) => {
      draft.networkRules.unshift(rule);
    });
    return rule;
  }

  toggleRule(ruleId: string, enabled: boolean): void {
    this.store.update((draft) => {
      const target = draft.networkRules.find((r) => r.id === ruleId);
      if (target) target.enabled = enabled;
    });
  }

  removeRule(ruleId: string): void {
    this.store.update((draft) => {
      draft.networkRules = draft.networkRules.filter((r) => r.id !== ruleId);
    });
  }
}

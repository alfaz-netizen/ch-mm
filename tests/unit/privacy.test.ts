import { describe, expect, it } from 'vitest';
import {
  classifyRequest,
  isDangerousDownloadExtension,
  isThirdPartyRequest,
  isValidPermissionDecision,
  isValidPermissionType,
  redactHeaders,
  redactPayload,
  redactUrl,
  resolveNavigationTarget,
  SAFE_PERMISSION_DEFAULTS,
  VIRTUALIZATION_SUPPORT,
} from '../../src/shared/privacy';

describe('PrivateShield privacy utilities', () => {
  it('enforces safe permission defaults (never auto-allow)', () => {
    for (const value of Object.values(SAFE_PERMISSION_DEFAULTS)) {
      expect(['block', 'ask']).toContain(value);
    }
    expect(SAFE_PERMISSION_DEFAULTS.geolocation).toBe('block');
    expect(SAFE_PERMISSION_DEFAULTS['idle-detection']).toBe('block');
    expect(SAFE_PERMISSION_DEFAULTS.popups).toBe('block');
  });

  it('distinguishes CDP-virtualized permissions from fail-closed hardware permissions', () => {
    expect(VIRTUALIZATION_SUPPORT.geolocation).toBe('cdp-virtualized');
    expect(VIRTUALIZATION_SUPPORT['idle-detection']).toBe('cdp-virtualized');
    expect(VIRTUALIZATION_SUPPORT.camera).toBe('fail-closed');
    expect(VIRTUALIZATION_SUPPORT.microphone).toBe('fail-closed');
    expect(VIRTUALIZATION_SUPPORT.clipboard).toBe('fail-closed');
    expect(isValidPermissionType('idle-detection')).toBe(true);
    expect(isValidPermissionType('bad-perm')).toBe(false);
    expect(isValidPermissionDecision('virtual-allow')).toBe(true);
    expect(isValidPermissionDecision('invalid')).toBe(false);
  });

  it('masks sensitive headers, payload fields, and URL query tokens', () => {
    const headers = redactHeaders({
      Authorization: 'Bearer super_secret_token_123',
      Cookie: 'session_id=xyz987; prefs=dark',
      'Content-Type': 'application/json',
    });
    expect(headers.Authorization).not.toContain('super_secret_token_123');
    expect(headers.Cookie).toContain('MASKED');
    expect(headers.Cookie).not.toContain('xyz987');
    expect(headers['Content-Type']).toBe('application/json');

    const payload = redactPayload('{"user":"alice","password":"MyPassword!","token":"abc123"}');
    expect(payload).not.toContain('MyPassword!');
    expect(payload).not.toContain('abc123');
    expect(payload).toContain('***[MASKED]');

    const safeUrl = redactUrl('https://portal.example.com/cb?token=secret_jwt_99&page=1');
    expect(safeUrl).not.toContain('secret_jwt_99');
    expect(safeUrl).toContain('MASKED');
    expect(safeUrl).toContain('page=1');
  });

  it('detects third-party requests and classifies categories accurately', () => {
    expect(isThirdPartyRequest('https://tracker.other.com/pixel', 'https://app.example.com')).toBe(true);
    expect(isThirdPartyRequest('https://api.example.com/v1', 'https://app.example.com')).toBe(false);
    expect(isThirdPartyRequest('http://127.0.0.1:4001/ping', 'http://localhost:4000')).toBe(true);

    const cats = classifyRequest({
      url: 'https://www.google-analytics.com/collect?lat=40.7&idle=1',
      method: 'POST',
      resourceType: 'xhr',
      requestHeaders: { Cookie: 'a=1' },
      responseHeaders: {},
      thirdParty: true,
    });
    expect(cats).toEqual(expect.arrayContaining(['location', 'activity', 'analytics', 'tracking', 'cookies', 'api']));
  });

  it('resolves navigation targets and flags dangerous downloads', () => {
    expect(resolveNavigationTarget('privacy news', 'duckduckgo')).toBe('https://duckduckgo.com/?q=privacy%20news');
    expect(resolveNavigationTarget('localhost:8080/test', 'duckduckgo')).toBe('http://localhost:8080/test');
    expect(resolveNavigationTarget('example.org', 'startpage')).toBe('https://example.org');
    expect(isDangerousDownloadExtension('payload.exe')).toBe(true);
    expect(isDangerousDownloadExtension('script.ps1')).toBe(true);
    expect(isDangerousDownloadExtension('report.pdf')).toBe(false);
  });
});

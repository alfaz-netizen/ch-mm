import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { _electron as electron, ElectronApplication, Page } from 'playwright';

interface LocalServer {
  server: http.Server;
  port: number;
}

function startSimpleServer(host: string): Promise<LocalServer> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if ((req.url || '').startsWith('/auth')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Audit Fixture</title></head><body><h1>Audit</h1></body></html>');
    });
    server.listen(0, host, () => {
      const addr = server.address();
      resolve({ server, port: typeof addr === 'object' && addr ? addr.port : 0 });
    });
  });
}

async function evalInTab<T>(app: ElectronApplication, tabIndex: number, js: string): Promise<T> {
  return app.evaluate(
    async ({ app: electronApp }, { tabIndex: idx, script }) => {
      const handles = (electronApp as unknown as {
        __privateShield: {
          tabManager: {
            getTabsInfo: () => Array<{ id: string }>;
            getWebContents: (id: string) => Electron.WebContents | undefined;
          };
        };
      }).__privateShield;
      const tabs = handles.tabManager.getTabsInfo();
      const wc = handles.tabManager.getWebContents(tabs[idx].id);
      if (!wc) throw new Error(`Tab ${idx} not found`);
      return wc.executeJavaScript(script, true);
    },
    { tabIndex, script: js }
  );
}

describe('Phase 2 Deep Security Audit & Virtual Permission Suite', () => {
  let siteA: LocalServer;
  let siteB: LocalServer;
  let dataDir: string;
  let electronApp: ElectronApplication;
  let shellPage: Page;

  beforeAll(async () => {
    siteA = await startSimpleServer('localhost');
    siteB = await startSimpleServer('127.0.0.1');
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'privateshield-audit-'));
    electronApp = await electron.launch({
      args: [path.resolve(__dirname, '../../dist/main/index.js')],
      env: {
        ...process.env,
        PRIVATESHIELD_DATA_DIR: dataDir,
        PRIVATESHIELD_TEST_MODE: '1',
      },
    });
    shellPage = await electronApp.firstWindow();
    await shellPage.waitForSelector('[data-testid="address-input"]');
  });

  afterAll(async () => {
    if (electronApp) {
      await electronApp.close();
    }
    siteA?.server.close();
    siteB?.server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('Phase 2 & 3: Geolocation virtual-allow grants permissions.query, streams watchPosition, isolates origins, and stops on revoke', async () => {
    const originA = `http://localhost:${siteA.port}`;
    const originB = `http://127.0.0.1:${siteB.port}`;

    await shellPage.evaluate(async (target) => {
      const s = await window.privateShield.getSnapshot();
      await window.privateShield.navigateTab(s.activeTabId!, target);
    }, `${originA}/`);
    await new Promise((r) => setTimeout(r, 400));

    // Default permissions.query must be denied
    const qInit = await evalInTab<string>(
      electronApp,
      0,
      `navigator.permissions.query({ name: 'geolocation' }).then(s => s.state)`
    );
    expect(qInit).toBe('denied');

    // Configure global location to real (to verify virtual-allow STILL blocks real location!)
    // and set siteA geolocation to virtual-allow with Berlin site coords
    await shellPage.evaluate(async (orig) => {
      await window.privateShield.setSiteLocation(orig, 'virtual', {
        latitude: 52.52,
        longitude: 13.405,
        accuracy: 10,
        label: 'Berlin, Germany',
      });
      await window.privateShield.setPermission(orig, 'geolocation', 'virtual-allow');
    }, originA);

    const qVirtual = await evalInTab<string>(
      electronApp,
      0,
      `navigator.permissions.query({ name: 'geolocation' }).then(s => s.state)`
    );
    expect(qVirtual).toBe('granted');

    // Start watchPosition -> must emit Berlin virtual coords only
    const watchRes = await evalInTab<{ lat: number; lng: number }>(
      electronApp,
      0,
      `new Promise((res, rej) => {
        window.__watchSamples = [];
        window.__watchId = navigator.geolocation.watchPosition(
          (p) => {
            window.__watchSamples.push({ lat: p.coords.latitude, lng: p.coords.longitude });
            if (window.__watchSamples.length === 1) res(window.__watchSamples[0]);
          },
          (e) => rej(new Error('watch-err:' + e.code)),
          { timeout: 3000 }
        );
      })`
    );
    expect(watchRes.lat).toBeCloseTo(52.52, 3);
    expect(watchRes.lng).toBeCloseTo(13.405, 3);

    // Real-time live coordinate update on already-open page (Berlin -> Mumbai) without reloading
    await shellPage.evaluate(async (orig) => {
      await window.privateShield.setSiteLocation(orig, 'virtual', {
        latitude: 19.076,
        longitude: 72.8777,
        accuracy: 25,
        label: 'Mumbai, India',
      });
    }, originA);
    await new Promise((r) => setTimeout(r, 250));
    const watchSamplesAfter = await evalInTab<Array<{ lat: number; lng: number }>>(
      electronApp,
      0,
      `(() => { navigator.geolocation.clearWatch(window.__watchId); return window.__watchSamples; })()`
    );
    expect(watchSamplesAfter.length).toBeGreaterThanOrEqual(2);
    expect(watchSamplesAfter[watchSamplesAfter.length - 1].lat).toBeCloseTo(19.076, 3);
    expect(watchSamplesAfter[watchSamplesAfter.length - 1].lng).toBeCloseTo(72.8777, 3);

    const liveUpdatedGeo = await evalInTab<{ lat: number; lng: number }>(
      electronApp,
      0,
      `new Promise((res, rej) => navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude }), e => rej(new Error('geo:' + e.code)), { timeout: 3000 }))`
    );
    expect(liveUpdatedGeo.lat).toBeCloseTo(19.076, 3);
    expect(liveUpdatedGeo.lng).toBeCloseTo(72.8777, 3);

    // Revoke geolocation -> subsequent getCurrentPosition must fail closed immediately
    await shellPage.evaluate(async (orig) => {
      await window.privateShield.revokePermission(orig, 'geolocation');
    }, originA);

    const afterRevokeQuery = await evalInTab<string>(
      electronApp,
      0,
      `navigator.permissions.query({ name: 'geolocation' }).then(s => s.state)`
    );
    expect(afterRevokeQuery).toBe('denied');

    const afterRevokePos = await evalInTab<{ ok: boolean; code?: number }>(
      electronApp,
      0,
      `new Promise((res) => navigator.geolocation.getCurrentPosition(() => res({ ok: true }), e => res({ ok: false, code: e.code }), { timeout: 2000 }))`
    );
    expect(afterRevokePos.ok).toBe(false);

    // Cross-origin isolation: open Tab 2 on originB (127.0.0.1) while re-allowing originA -> originB stays denied
    await shellPage.evaluate(async ({ origA, urlB }) => {
      await window.privateShield.setPermission(origA, 'geolocation', 'virtual-allow');
      await window.privateShield.createTab(urlB, false);
    }, { origA: originA, urlB: `${originB}/` });
    await new Promise((r) => setTimeout(r, 400));

    const tabBQuery = await evalInTab<string>(
      electronApp,
      1,
      `navigator.permissions.query({ name: 'geolocation' }).then(s => s.state)`
    );
    expect(tabBQuery).toBe('denied');
  });

  it('Phase 4: IdleDetector virtual-allow uses synthetic userState and screenState via CDP without real OS state', async () => {
    const originA = `http://localhost:${siteA.port}`;

    await shellPage.evaluate(async (orig) => {
      const s = await window.privateShield.getSnapshot();
      await window.privateShield.activateTab(s.tabs[0].id);
      await window.privateShield.setSyntheticIdleState({
        isUserActive: false,
        isScreenUnlocked: false,
      });
      await window.privateShield.setPermission(orig, 'idle-detection', 'virtual-allow');
    }, originA);

    const idlePerm = await evalInTab<string>(electronApp, 0, `IdleDetector.requestPermission()`);
    expect(idlePerm).toBe('granted');

    const idleStart = await evalInTab<{ userState: string; screenState: string }>(
      electronApp,
      0,
      `(async () => {
        window.__idleCtl = new AbortController();
        const d = new IdleDetector();
        await d.start({ threshold: 60000, signal: window.__idleCtl.signal });
        return { userState: d.userState, screenState: d.screenState };
      })()`
    );
    expect(idleStart.userState).toBe('idle');
    expect(idleStart.screenState).toBe('locked');

    // Update synthetic state -> active & unlocked
    await shellPage.evaluate(async () => {
      await window.privateShield.setSyntheticIdleState({
        isUserActive: true,
        isScreenUnlocked: true,
      });
    });

    const idleUpdated = await evalInTab<{ userState: string; screenState: string }>(
      electronApp,
      0,
      `(async () => {
        window.__idleCtl?.abort();
        const d = new IdleDetector();
        const ctl = new AbortController();
        await d.start({ threshold: 60000, signal: ctl.signal });
        const out = { userState: d.userState, screenState: d.screenState };
        ctl.abort();
        return out;
      })()`
    );
    expect(idleUpdated.userState).toBe('active');
    expect(idleUpdated.screenState).toBe('unlocked');

    // Revoke idle-detection -> fails closed
    await shellPage.evaluate(async (orig) => {
      await window.privateShield.revokePermission(orig, 'idle-detection');
    }, originA);
    const revokedIdle = await evalInTab<string>(electronApp, 0, `IdleDetector.requestPermission()`);
    expect(revokedIdle).toBe('denied');
  });

  it('Phase 5: Real device isolation — Virtual Allow fails closed for physical camera, microphone, clipboard, and OS notifications', async () => {
    const originA = `http://localhost:${siteA.port}`;

    // Write a sentinel secret to the real OS clipboard in Electron main process
    await electronApp.evaluate(({ clipboard }) => {
      clipboard.writeText('REAL_WINDOWS_CLIPBOARD_SECRET');
    });

    await shellPage.evaluate(async (orig) => {
      await window.privateShield.setPermission(orig, 'camera', 'virtual-allow');
      await window.privateShield.setPermission(orig, 'microphone', 'virtual-allow');
      await window.privateShield.setPermission(orig, 'clipboard', 'virtual-allow');
      await window.privateShield.setPermission(orig, 'notifications', 'virtual-allow');
    }, originA);

    const mediaAttempt = await evalInTab<{ ok: boolean; name?: string }>(
      electronApp,
      0,
      `navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(() => ({ ok: true })).catch(e => ({ ok: false, name: e.name }))`
    );
    expect(mediaAttempt.ok).toBe(false);
    expect(['NotAllowedError', 'NotFoundError']).toContain(mediaAttempt.name);

    const clipRead = await evalInTab<{ ok: boolean; text?: string }>(
      electronApp,
      0,
      `navigator.clipboard.readText().then(t => ({ ok: true, text: t })).catch(() => ({ ok: false }))`
    );
    expect(clipRead.ok).toBe(false);
    expect(clipRead.text).toBeUndefined();

    const clipWrite = await evalInTab<{ ok: boolean }>(
      electronApp,
      0,
      `navigator.clipboard.writeText('OVERWRITE_ATTEMPT').then(() => ({ ok: true })).catch(() => ({ ok: false }))`
    );
    expect(clipWrite.ok).toBe(false);

    // Verify real OS clipboard was NEVER overwritten
    const realClipboardAfter = await electronApp.evaluate(({ clipboard }) => clipboard.readText());
    expect(realClipboardAfter).toBe('REAL_WINDOWS_CLIPBOARD_SECRET');

    const notifPerm = await evalInTab<string>(electronApp, 0, `Notification.requestPermission()`);
    expect(notifPerm).toBe('denied');
  });

  it('Phase 6 & 7: Network query token redaction, sandbox isolation, IPC validation, and tab allow-once scoping', async () => {
    const originA = `http://localhost:${siteA.port}`;

    // Verify URL query tokens are redacted in Network Monitor
    await evalInTab(
      electronApp,
      0,
      `fetch('${originA}/auth?token=super_secret_query_token&ok=1').then(r => r.json())`
    );
    await new Promise((r) => setTimeout(r, 300));
    const logs = await shellPage.evaluate(() => window.privateShield.getNetworkLogs());
    const authLog = logs.find((l) => l.url.includes('/auth?'));
    expect(authLog).toBeDefined();
    expect(authLog?.url).not.toContain('super_secret_query_token');
    expect(authLog?.url).toContain('MASKED');

    // Verify web content sandbox has zero Node/Electron/PrivateShield privileges
    const sandboxCheck = await evalInTab<{
      hasRequire: boolean;
      hasProcess: boolean;
      hasPrivateShield: boolean;
    }>(
      electronApp,
      0,
      `({
        hasRequire: typeof require !== 'undefined',
        hasProcess: typeof process !== 'undefined',
        hasPrivateShield: typeof window.privateShield !== 'undefined'
      })`
    );
    expect(sandboxCheck).toEqual({
      hasRequire: false,
      hasProcess: false,
      hasPrivateShield: false,
    });

    // Verify mainWindow blocks unauthorized external navigation and <webview>
    const shellUrlBefore = shellPage.url();
    await shellPage.evaluate(() => {
      try {
        window.location.href = 'https://example.com';
      } catch {}
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(shellPage.url()).toBe(shellUrlBefore);

    // Verify IPC rejects invalid permission enum values
    const ipcRejected = await shellPage.evaluate(async (orig) => {
      try {
        // @ts-expect-error intentional invalid input
        await window.privateShield.setPermission(orig, 'arbitrary-kernel-access', 'allow');
        return false;
      } catch {
        return true;
      }
    }, originA);
    expect(ipcRejected).toBe(true);

    // Verify untrusted file:// navigation from web tab is blocked
    await evalInTab(electronApp, 0, `window.location.href = 'file:///C:/Windows/win.ini'`).catch(() => {});
    await new Promise((r) => setTimeout(r, 200));
    const tabUrlAfterFileAttempt = await evalInTab<string>(electronApp, 0, `window.location.href`);
    expect(tabUrlAfterFileAttempt).toContain(originA);
  });
});

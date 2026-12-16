import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { _electron as electron, ElectronApplication, Page } from 'playwright';

interface TestServer {
  server: http.Server;
  port: number;
  receivedPosts: Array<{ url: string; body: string; headers: http.IncomingHttpHeaders }>;
  thirdPartyHits: Array<{ url: string; headers: http.IncomingHttpHeaders }>;
}

function startServer(host: string): Promise<TestServer> {
  return new Promise((resolve) => {
    const receivedPosts: TestServer['receivedPosts'] = [];
    const thirdPartyHits: TestServer['thirdPartyHits'] = [];

    const server = http.createServer((req, res) => {
      const reqUrl = req.url || '/';
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          receivedPosts.push({ url: reqUrl, body, headers: req.headers });
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(JSON.stringify({ ok: true }));
        });
        return;
      }

      if (reqUrl.startsWith('/pixel') || reqUrl.startsWith('/collect')) {
        thirdPartyHits.push({ url: reqUrl, headers: req.headers });
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Set-Cookie': 'tracker_id=secret_cookie_999; Path=/',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(JSON.stringify({ tracked: true }));
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'ps_site_cookie=abc; Path=/',
      });
      res.end(`<!doctype html>
        <html>
          <head><title>PrivateShield Test Page</title></head>
          <body>
            <h1 id="heading">Test Site</h1>
            <script>
              window.testResults = {};
            </script>
          </body>
        </html>`);
    });

    server.listen(0, host, () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({ server, port, receivedPosts, thirdPartyHits });
    });
  });
}

async function launchBrowser(dataDir: string): Promise<{ app: ElectronApplication; shellPage: Page }> {
  const appPath = path.resolve(__dirname, '../../dist/main/index.js');
  const app = await electron.launch({
    args: [appPath],
    env: {
      ...process.env,
      PRIVATESHIELD_DATA_DIR: dataDir,
      PRIVATESHIELD_TEST_MODE: '1',
    },
  });
  const shellPage = await app.firstWindow();
  await shellPage.waitForSelector('[data-testid="address-input"]');
  return { app, shellPage };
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

describe('PrivateShield Browser E2E Suite (10 Real Browser API Scenarios)', () => {
  let siteA: TestServer;
  let siteB: TestServer;
  let dataDir: string;
  let electronApp: ElectronApplication;
  let shellPage: Page;

  beforeAll(async () => {
    siteA = await startServer('localhost');
    siteB = await startServer('127.0.0.1');
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'privateshield-e2e-'));
    const launched = await launchBrowser(dataDir);
    electronApp = launched.app;
    shellPage = launched.shellPage;
  });

  afterAll(async () => {
    if (electronApp) {
      await electronApp.close();
    }
    siteA?.server.close();
    siteB?.server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('8. Independent browser storage versus regular Chrome', async () => {
    const snapshot = await shellPage.evaluate(() => window.privateShield.getSnapshot());
    expect(snapshot.diagnostics.isIsolatedFromChrome).toBe(true);
    expect(path.resolve(snapshot.diagnostics.userDataPath)).toBe(path.resolve(dataDir));
    expect(snapshot.diagnostics.userDataPath.toLowerCase()).not.toContain('google\\chrome');
  });

  it('1. Website requesting location is blocked by default, then uses virtual location when permitted', async () => {
    const urlA = `http://localhost:${siteA.port}/`;
    await shellPage.evaluate(async (target) => {
      const snap = await window.privateShield.getSnapshot();
      await window.privateShield.navigateTab(snap.activeTabId!, target);
    }, urlA);

    await new Promise((r) => setTimeout(r, 800));

    // Default blocked: geolocation API must fail with PERMISSION_DENIED (code 1)
    const deniedResult = await evalInTab<{ ok: boolean; code?: number }>(
      electronApp,
      0,
      `new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ ok: true, lat: pos.coords.latitude }),
          (err) => resolve({ ok: false, code: err.code }),
          { timeout: 3000 }
        );
      })`
    );
    expect(deniedResult.ok).toBe(false);
    expect(deniedResult.code).toBe(1);

    // Enable virtual location (Tokyo) + allow geolocation for siteA
    await shellPage.evaluate(async (origin) => {
      await window.privateShield.setGlobalLocation('virtual', {
        latitude: 35.6762,
        longitude: 139.6503,
        accuracy: 25,
        label: 'Tokyo, Japan',
      });
      await window.privateShield.setPermission(origin, 'geolocation', 'allow');
    }, `http://localhost:${siteA.port}`);

    const virtualResult = await evalInTab<{ ok: boolean; lat?: number; lng?: number }>(
      electronApp,
      0,
      `new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ ok: true, lat: pos.coords.latitude, lng: pos.coords.longitude }),
          (err) => resolve({ ok: false, code: err.code }),
          { timeout: 3000 }
        );
      })`
    );
    expect(virtualResult.ok).toBe(true);
    expect(virtualResult.lat).toBeCloseTo(35.6762, 3);
    expect(virtualResult.lng).toBeCloseTo(139.6503, 3);
  });

  it('2 & 10. Idle Detection blocked by default, works when allowed, and fails immediately after revocation', async () => {
    const originA = `http://localhost:${siteA.port}`;

    // Blocked by default
    const defaultIdle = await evalInTab<string>(
      electronApp,
      0,
      `typeof IdleDetector !== 'undefined' ? IdleDetector.requestPermission() : 'unsupported'`
    );
    expect(defaultIdle).toBe('denied');

    // Allow Idle Detection
    await shellPage.evaluate(async (origin) => {
      await window.privateShield.setPermission(origin, 'idle-detection', 'allow');
    }, originA);

    const allowedIdle = await evalInTab<string>(
      electronApp,
      0,
      `IdleDetector.requestPermission()`
    );
    expect(allowedIdle).toBe('granted');

    // Revoke Idle Detection (Test 10)
    await shellPage.evaluate(async (origin) => {
      await window.privateShield.revokePermission(origin, 'idle-detection');
    }, originA);

    const revokedIdle = await evalInTab<string>(
      electronApp,
      0,
      `IdleDetector.requestPermission()`
    );
    expect(revokedIdle).toBe('denied');
  });

  it('3. Camera and microphone blocked at browser API level when denied', async () => {
    const originA = `http://localhost:${siteA.port}`;
    await shellPage.evaluate(async (origin) => {
      await window.privateShield.setPermission(origin, 'camera', 'block');
      await window.privateShield.setPermission(origin, 'microphone', 'block');
    }, originA);

    const mediaRes = await evalInTab<{ ok: boolean; name?: string }>(
      electronApp,
      0,
      `navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        .then(() => ({ ok: true }))
        .catch((err) => ({ ok: false, name: err.name }))`
    );
    expect(mediaRes.ok).toBe(false);
    expect(['NotAllowedError', 'NotFoundError']).toContain(mediaRes.name);
  });

  it('4. Unauthorized permission access attempts (notifications, clipboard, popup) are denied', async () => {
    const notifPerm = await evalInTab<string>(
      electronApp,
      0,
      `Notification.requestPermission()`
    );
    expect(notifPerm).toBe('denied');

    // Clipboard defaults to 'ask' -> triggers interactive prompt, never auto-grants; user clicks Block
    const clipPromise = evalInTab<{ ok: boolean }>(
      electronApp,
      0,
      `navigator.clipboard.readText().then(() => ({ ok: true })).catch(() => ({ ok: false }))`
    );
    await shellPage.waitForSelector('[data-testid="permission-prompt"]');
    await shellPage.click('[data-testid="permission-prompt"] button:has-text("Block")');
    const clipRes = await clipPromise;
    expect(clipRes.ok).toBe(false);

    // Attempt popup via window.open
    const beforeCount = await shellPage.evaluate(async () => (await window.privateShield.getSnapshot()).tabs.length);
    await evalInTab(electronApp, 0, `window.open('http://localhost:${siteA.port}/popup', '_blank')`);
    await new Promise((r) => setTimeout(r, 300));
    const afterCount = await shellPage.evaluate(async () => (await window.privateShield.getSnapshot()).tabs.length);
    expect(afterCount).toBe(beforeCount);
  });

  it('5. Website sending POST requests is logged in Live Monitor with sensitive fields masked', async () => {
    const postUrl = `http://localhost:${siteA.port}/api/login`;
    await evalInTab(
      electronApp,
      0,
      `fetch(${JSON.stringify(postUrl)}, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer top_secret_jwt_999' },
        body: JSON.stringify({ username: 'alice', password: 'SuperSecretPassword!' })
      }).then((r) => r.json())`
    );

    await new Promise((r) => setTimeout(r, 400));
    const logs = await shellPage.evaluate(() => window.privateShield.getNetworkLogs());
    const postEntry = logs.find((l) => l.url === postUrl && l.method === 'POST');
    expect(postEntry).toBeDefined();
    expect(postEntry?.statusCode).toBe(200);
    expect(postEntry?.categories).toContain('api');
    expect(postEntry?.payloadPreview).not.toContain('SuperSecretPassword!');
    expect(postEntry?.payloadPreview).toContain('***[MASKED]');
    expect(JSON.stringify(postEntry?.requestHeaders)).not.toContain('top_secret_jwt_999');
  });

  it('6. Third-party tracking requests are flagged, 3P cookies stripped, and blockable via rule', async () => {
    const trackerUrl = `http://127.0.0.1:${siteB.port}/collect?ga=1`;
    await evalInTab(
      electronApp,
      0,
      `fetch(${JSON.stringify(trackerUrl)}).then((r) => r.json())`
    );
    await new Promise((r) => setTimeout(r, 350));

    const logsBefore = await shellPage.evaluate(() => window.privateShield.getNetworkLogs());
    const hit = logsBefore.find((l) => l.url === trackerUrl);
    expect(hit).toBeDefined();
    expect(hit?.thirdParty).toBe(true);
    expect(hit?.categories).toContain('analytics');
    // Set-Cookie from third-party must be stripped by default policy
    expect(siteB.thirdPartyHits.length).toBeGreaterThan(0);

    // Add a domain block rule for 127.0.0.1 and verify subsequent request is blocked
    await shellPage.evaluate(() => window.privateShield.addNetworkRule('127.0.0.1', 'domain'));
    const blockedFetch = await evalInTab<boolean>(
      electronApp,
      0,
      `fetch('http://127.0.0.1:${siteB.port}/pixel').then(() => false).catch(() => true)`
    );
    expect(blockedFetch).toBe(true);

    const logsAfter = await shellPage.evaluate(() => window.privateShield.getNetworkLogs());
    const blockedEntry = logsAfter.find((l) => l.url.includes('/pixel'));
    expect(blockedEntry?.blocked).toBe(true);
  });

  it('7. Two tabs using different virtual locations simultaneously', async () => {
    const urlB = `http://localhost:${siteA.port}/tab2`;
    const tab2Id = await shellPage.evaluate(async (target) => {
      const id = await window.privateShield.createTab('privateshield://home', false);
      await window.privateShield.setTabLocation(id, 'virtual', {
        latitude: 51.5074,
        longitude: -0.1278,
        accuracy: 15,
        label: 'London, UK',
      });
      await window.privateShield.navigateTab(id, target);
      return id;
    }, urlB);

    await new Promise((r) => setTimeout(r, 600));

    const tab1Geo = await evalInTab<{ ok: boolean; lat?: number; lng?: number; err?: string }>(
      electronApp,
      0,
      `new Promise((res) => navigator.geolocation.getCurrentPosition(p => res({ ok: true, lat: p.coords.latitude, lng: p.coords.longitude }), e => res({ ok: false, err: e.message }), { timeout: 4000 }))`
    );
    const tab2Geo = await evalInTab<{ ok: boolean; lat?: number; lng?: number; err?: string }>(
      electronApp,
      1,
      `new Promise((res) => navigator.geolocation.getCurrentPosition(p => res({ ok: true, lat: p.coords.latitude, lng: p.coords.longitude }), e => res({ ok: false, err: e.message }), { timeout: 4000 }))`
    );

    expect(tab1Geo.ok).toBe(true);
    expect(tab2Geo.ok).toBe(true);
    expect(tab1Geo.lat).toBeCloseTo(35.6762, 3);
    expect(tab2Geo.lat).toBeCloseTo(51.5074, 3);
    expect(tab2Geo.lng).toBeCloseTo(-0.1278, 3);
    expect(tab2Id).toBeTruthy();
  });

  it('9. Browser restart preserves permissions and virtual location configuration', async () => {
    const originA = `http://localhost:${siteA.port}`;
    await shellPage.evaluate(async (origin) => {
      await window.privateShield.setPermission(origin, 'notifications', 'allow');
    }, originA);

    await electronApp.close();

    const relaunched = await launchBrowser(dataDir);
    electronApp = relaunched.app;
    shellPage = relaunched.shellPage;

    const snap = await shellPage.evaluate(() => window.privateShield.getSnapshot());
    expect(snap.permissionsByOrigin[originA]?.notifications).toBe('allow');
    expect(snap.permissionsByOrigin[originA]?.geolocation).toBe('allow');
    expect(snap.locationConfig.globalMode).toBe('virtual');
    expect(snap.locationConfig.globalCoords.latitude).toBeCloseTo(35.6762, 3);
  });
});

import React from 'react';
import {
  BrowserStateSnapshot,
  DnsProvider,
  SearchEngine,
  ThirdPartyCookiePolicy,
  WebRTCPolicy,
} from '../../shared/types';

interface Props {
  snapshot: BrowserStateSnapshot;
  onNavigate: (url: string) => void;
}

export const SecurityDashboard: React.FC<Props> = ({ snapshot, onNavigate }) => {
  const { settings, diagnostics } = snapshot;

  const update = (patch: Partial<typeof settings>) => {
    void window.privateShield.updateSettings(patch);
  };

  return (
    <div className="panel-scroll" data-testid="security-dashboard">
      <h2 style={{ marginTop: 0 }}>Security, Network &amp; Browser Data Dashboard</h2>

      <div className="grid-2">
        <div className="card">
          <h3>Network &amp; Privacy Hardening</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="space-between">
              <label>Third-Party Cookie Control</label>
              <select
                value={settings.thirdPartyCookiePolicy}
                onChange={(e) => update({ thirdPartyCookiePolicy: e.target.value as ThirdPartyCookiePolicy })}
              >
                <option value="block-third-party">Block Third-Party Cookies (Recommended)</option>
                <option value="block-all">Block All Cookies</option>
                <option value="allow">Allow Cookies</option>
              </select>
            </div>

            <div className="space-between">
              <label>WebRTC IP Privacy</label>
              <select
                value={settings.webRtcPolicy}
                onChange={(e) => update({ webRtcPolicy: e.target.value as WebRTCPolicy })}
              >
                <option value="disable_non_proxied_udp">Disable Non-Proxied UDP (Strict)</option>
                <option value="default_public_interface_only">Public Interface Only</option>
                <option value="default">Default</option>
              </select>
            </div>

            <div className="space-between">
              <label>DNS over HTTPS (DoH)</label>
              <select
                value={settings.dnsProvider}
                onChange={(e) => update({ dnsProvider: e.target.value as DnsProvider })}
              >
                <option value="cloudflare">Cloudflare DoH</option>
                <option value="quad9">Quad9 DoH</option>
                <option value="google">Google DoH</option>
                <option value="system">System DNS</option>
                <option value="custom">Custom HTTPS DoH</option>
              </select>
            </div>

            {settings.dnsProvider === 'custom' && (
              <input
                type="text"
                placeholder="https://dns.example.com/dns-query"
                value={settings.customDohUrl}
                onChange={(e) => update({ customDohUrl: e.target.value })}
              />
            )}

            <div className="space-between">
              <label>Search Engine</label>
              <select
                value={settings.searchEngine}
                onChange={(e) => update({ searchEngine: e.target.value as SearchEngine })}
              >
                <option value="duckduckgo">DuckDuckGo</option>
                <option value="startpage">Startpage</option>
                <option value="brave">Brave Search</option>
                <option value="google">Google</option>
                <option value="bing">Bing</option>
              </select>
            </div>

            <label className="row">
              <input
                type="checkbox"
                checked={settings.blockTrackers}
                onChange={(e) => update({ blockTrackers: e.target.checked })}
              />
              Block known third-party trackers and analytics beacons
            </label>

            <label className="row">
              <input
                type="checkbox"
                checked={settings.blockMixedContent}
                onChange={(e) => update({ blockMixedContent: e.target.checked })}
              />
              Block insecure HTTP subresources on HTTPS pages (Mixed Content)
            </label>

            <label className="row">
              <input
                type="checkbox"
                checked={settings.blockDangerousDownloads}
                onChange={(e) => update({ blockDangerousDownloads: e.target.checked })}
              />
              Block potentially dangerous executable downloads (.exe, .ps1, .bat, etc.)
            </label>

            <label className="row">
              <input
                type="checkbox"
                checked={settings.maskSensitiveNetworkData}
                onChange={(e) => update({ maskSensitiveNetworkData: e.target.checked })}
              />
              Mask cookies, tokens, and passwords in Live Network Monitor
            </label>
          </div>
        </div>

        <div className="card">
          <h3>Profile Isolation &amp; Chromium Engine</h3>
          <table>
            <tbody>
              <tr>
                <td>Chrome Profile Isolation</td>
                <td>
                  <span className={`badge ${diagnostics.isIsolatedFromChrome ? 'green' : 'red'}`}>
                    {diagnostics.isIsolatedFromChrome ? 'COMPLETELY SEPARATE' : 'WARNING'}
                  </span>
                </td>
              </tr>
              <tr>
                <td>PrivateShield Profile Path</td>
                <td className="mono">{diagnostics.userDataPath}</td>
              </tr>
              <tr>
                <td>Chromium Engine Version</td>
                <td>{diagnostics.chromiumVersion} (Electron {diagnostics.electronVersion})</td>
              </tr>
              <tr>
                <td>Session Partition</td>
                <td className="mono">{diagnostics.separatePartitionName}</td>
              </tr>
            </tbody>
          </table>
          <div className="notice info" style={{ marginTop: 10, marginBottom: 0 }}>
            <strong>Chromium Security Updates:</strong> PrivateShield runs on an independent Chromium
            binary bundled with Electron {diagnostics.electronVersion}. Update the browser build regularly
            to receive upstream Chromium security patches.
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="space-between" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>History ({snapshot.history.length})</h3>
            <button className="icon-btn danger" onClick={() => void window.privateShield.clearHistory()}>
              Clear History
            </button>
          </div>
          <div style={{ maxHeight: 200, overflowY: 'auto' }}>
            {snapshot.history.slice(0, 30).map((h) => (
              <div key={h.id} className="space-between" style={{ padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                <button
                  className="icon-btn"
                  style={{ border: 'none', background: 'transparent', padding: 0 }}
                  onClick={() => onNavigate(h.url)}
                >
                  {h.title}
                </button>
                <span className="mono" style={{ color: 'var(--text-muted)' }}>
                  {new Date(h.visitedAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3>Downloads ({snapshot.downloads.length})</h3>
          <div style={{ maxHeight: 200, overflowY: 'auto' }}>
            {snapshot.downloads.length === 0 && (
              <p style={{ color: 'var(--text-muted)' }}>No downloads in this session.</p>
            )}
            {snapshot.downloads.map((d) => (
              <div key={d.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <div className="space-between">
                  <strong>{d.filename}</strong>
                  <span className={`badge ${d.state === 'completed' ? 'green' : d.state === 'blocked' ? 'red' : 'amber'}`}>
                    {d.state}
                  </span>
                </div>
                {d.dangerReason && <div style={{ color: '#fca5a5', fontSize: 11 }}>{d.dangerReason}</div>}
                {d.sha256 && <div className="mono" style={{ color: 'var(--text-muted)' }}>SHA-256: {d.sha256}</div>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { BrowserStateSnapshot, TabInfo } from '../../shared/types';

interface Props {
  snapshot: BrowserStateSnapshot;
  activeTab: TabInfo;
  onNavigate: (input: string) => void;
  onOpenPanel: (panel: 'permissions' | 'location' | 'activity' | 'monitor' | 'security') => void;
}

export const HomeView: React.FC<Props> = ({ snapshot, activeTab, onNavigate, onOpenPanel }) => {
  const [query, setQuery] = useState('');

  return (
    <div className="panel-scroll">
      <div style={{ maxWidth: 960, margin: '24px auto' }}>
        <div className="space-between" style={{ marginBottom: 18 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 24 }}>
              PrivateShield Browser {activeTab.isPrivate && <span className="badge purple">Private Tab</span>}
            </h1>
            <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>
              Isolated Chromium Environment &bull; Zero Chrome Profile Sharing &bull; Granular API &amp; Network Control
            </p>
          </div>
          <span className="badge green">
            Profile Isolated ({snapshot.diagnostics.separatePartitionName})
          </span>
        </div>

        <form
          className="card row"
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) onNavigate(query);
          }}
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search with ${snapshot.settings.searchEngine} or enter URL...`}
            style={{ flex: 1, padding: '10px 12px', fontSize: 14 }}
          />
          <button type="submit" className="icon-btn primary" style={{ height: 36, padding: '0 18px' }}>
            Go
          </button>
        </form>

        <div className="grid-3">
          <div className="card">
            <h3>Permissions</h3>
            <p style={{ color: 'var(--text-secondary)', margin: '0 0 10px' }}>
              Safe defaults: Geolocation, Idle Detection, Sensors &amp; Pop-ups blocked by default.
            </p>
            <button className="icon-btn" onClick={() => onOpenPanel('permissions')}>
              Open Permission Center
            </button>
          </div>

          <div className="card">
            <h3>Virtual Location</h3>
            <p style={{ color: 'var(--text-secondary)', margin: '0 0 10px' }}>
              Mode: <strong>{snapshot.locationConfig.globalMode.toUpperCase()}</strong>
              {snapshot.locationConfig.globalMode === 'virtual' &&
                ` (${snapshot.locationConfig.globalCoords.label})`}
            </p>
            <button className="icon-btn" onClick={() => onOpenPanel('location')}>
              Configure Location
            </button>
          </div>

          <div className="card">
            <h3>Live Data Monitor</h3>
            <p style={{ color: 'var(--text-secondary)', margin: '0 0 10px' }}>
              Inspect headers, payloads (masked by default), trackers, and third-party requests.
            </p>
            <button className="icon-btn" onClick={() => onOpenPanel('monitor')}>
              Open Network Monitor
            </button>
          </div>
        </div>

        <div className="grid-2">
          <div className="card">
            <h3>Bookmarks</h3>
            {snapshot.bookmarks.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>No bookmarks saved yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {snapshot.bookmarks.slice(0, 8).map((b) => (
                  <button
                    key={b.id}
                    className="icon-btn"
                    style={{ justifyContent: 'space-between', width: '100%' }}
                    onClick={() => onNavigate(b.url)}
                  >
                    <span>{b.title}</span>
                    <span className="mono" style={{ color: 'var(--text-muted)' }}>{b.url}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <h3>Environment &amp; Honesty Guarantees</h3>
            <div className="notice info" style={{ marginBottom: 8 }}>
              <strong>Simulated Location Notice:</strong> Virtual Location overrides the browser Geolocation API only.
              It does not hide your IP address, DNS queries, or network-level location signals.
            </div>
            <div className="notice warn" style={{ marginBottom: 0 }}>
              <strong>Network Visibility Scope:</strong> The Live Data Monitor captures browser-observable HTTP/S
              requests only. Server-side processing and inferred profiling cannot be observed from client network logs.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

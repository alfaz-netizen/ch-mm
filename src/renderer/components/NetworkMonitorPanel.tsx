import React, { useMemo, useState } from 'react';
import { NETWORK_VISIBILITY_LIMITATIONS } from '../../shared/privacy';
import {
  BrowserStateSnapshot,
  NetworkLogEntry,
  RequestCategory,
} from '../../shared/types';

interface Props {
  snapshot: BrowserStateSnapshot;
  entries: NetworkLogEntry[];
  onClear: () => void;
}

type FilterKey = 'all' | 'third-party' | 'blocked' | RequestCategory;

export const NetworkMonitorPanel: React.FC<Props> = ({ snapshot, entries, onClear }) => {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [ruleInput, setRuleInput] = useState('');
  const [ruleType, setRuleType] = useState<'domain' | 'url-substring'>('domain');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (filter === 'third-party' && !e.thirdParty) return false;
      if (filter === 'blocked' && !e.blocked) return false;
      if (
        filter !== 'all' &&
        filter !== 'third-party' &&
        filter !== 'blocked' &&
        !e.categories.includes(filter)
      ) {
        return false;
      }
      if (
        q &&
        !e.url.toLowerCase().includes(q) &&
        !e.websiteDomain.toLowerCase().includes(q) &&
        !e.method.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [entries, filter, search]);

  const selected = filtered.find((e) => e.id === selectedId) ?? filtered[0] ?? null;

  const filterButtons: { key: FilterKey; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'location', label: 'Location' },
    { key: 'activity', label: 'Activity' },
    { key: 'analytics', label: 'Analytics' },
    { key: 'tracking', label: 'Tracking' },
    { key: 'third-party', label: 'Third-Party' },
    { key: 'cookies', label: 'Cookies' },
    { key: 'api', label: 'API Requests' },
    { key: 'blocked', label: 'Blocked' },
  ];

  return (
    <div className="panel-scroll" data-testid="network-monitor">
      <div className="space-between" style={{ marginBottom: 10 }}>
        <div>
          <h2 style={{ margin: 0 }}>Live Data Transmission Monitor</h2>
          <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>
            Real-time browser-observable HTTP/HTTPS transmissions ({entries.length} captured)
          </p>
        </div>
        <div className="row">
          <input
            type="text"
            placeholder="Filter by domain, URL, or method..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 240 }}
          />
          <button className="icon-btn" onClick={onClear}>Clear Log</button>
        </div>
      </div>

      <div className="notice info">
        <strong>Scope, Masking &amp; Blind-Spot Notice:</strong> Passwords, Authorization headers,
        tokens, URL token query parameters, and session cookies are masked by default. Chromium{' '}
        <code>webRequest</code> captures browser-observable HTTP/HTTPS requests only:
        <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
          {NETWORK_VISIBILITY_LIMITATIONS.map((lim) => (
            <li key={lim}>{lim}</li>
          ))}
        </ul>
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        {filterButtons.map((fb) => (
          <button
            key={fb.key}
            className={`icon-btn ${filter === fb.key ? 'active' : ''}`}
            onClick={() => setFilter(fb.key)}
          >
            {fb.label}
          </button>
        ))}
      </div>

      <div className="card">
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ruleInput.trim()) return;
            void window.privateShield.addNetworkRule(ruleInput, ruleType);
            setRuleInput('');
          }}
        >
          <strong>Blocking Rules:</strong>
          <select value={ruleType} onChange={(e) => setRuleType(e.target.value as 'domain' | 'url-substring')}>
            <option value="domain">Block Domain</option>
            <option value="url-substring">Block URL Substring</option>
          </select>
          <input
            type="text"
            placeholder="e.g. tracker.example.com or /collect"
            value={ruleInput}
            onChange={(e) => setRuleInput(e.target.value)}
            style={{ width: 260 }}
          />
          <button type="submit" className="icon-btn primary">Add Rule</button>
          {snapshot.networkRules.map((r) => (
            <span key={r.id} className="badge red">
              {r.type}: {r.pattern}
              <button
                type="button"
                className="tab-close"
                onClick={() => void window.privateShield.removeNetworkRule(r.id)}
              >
                &times;
              </button>
            </span>
          ))}
        </form>
      </div>

      <div className="grid-2" style={{ gridTemplateColumns: '1.35fr 1fr', alignItems: 'start' }}>
        <div className="card" style={{ maxHeight: 480, overflowY: 'auto', padding: 0 }}>
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Method</th>
                <th>Status</th>
                <th>Domain / URL</th>
                <th>Type</th>
                <th>Size</th>
                <th>Flags</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 200).map((entry) => (
                <tr
                  key={entry.id}
                  onClick={() => setSelectedId(entry.id)}
                  style={{
                    cursor: 'pointer',
                    background: selected?.id === entry.id ? 'rgba(59,130,246,0.16)' : undefined,
                  }}
                >
                  <td>{new Date(entry.timestamp).toLocaleTimeString()}</td>
                  <td><strong>{entry.method}</strong></td>
                  <td>
                    {entry.blocked ? (
                      <span className="badge red">BLOCKED</span>
                    ) : (
                      <span>{entry.statusCode ?? '...'}</span>
                    )}
                  </td>
                  <td>
                    <div>{entry.websiteDomain}</div>
                    <div className="mono" style={{ color: 'var(--text-muted)', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {entry.url}
                    </div>
                  </td>
                  <td>{entry.resourceType}</td>
                  <td>{entry.dataSize} B</td>
                  <td>
                    <div className="row" style={{ gap: 3 }}>
                      {entry.thirdParty && <span className="badge amber">3P</span>}
                      {entry.categories.map((c) => (
                        <span key={c} className="badge blue">{c}</span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3>Request Inspector</h3>
          {!selected ? (
            <p style={{ color: 'var(--text-muted)' }}>Select a request to inspect headers and payload.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="space-between">
                <strong>{selected.method} {selected.statusCode ?? (selected.blocked ? 'BLOCKED' : 'PENDING')}</strong>
                <button
                  className="icon-btn danger"
                  onClick={() => void window.privateShield.addNetworkRule(selected.websiteDomain, 'domain')}
                >
                  Block {selected.websiteDomain}
                </button>
              </div>
              <div className="mono">{selected.url}</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                Tab: <code>{selected.tabId.slice(0, 8)}</code> &bull; Page: <code>{selected.pageOrigin}</code> &bull;
                Third-Party: <strong>{selected.thirdParty ? 'Yes' : 'No'}</strong>
                {selected.blockReason && <> &bull; Reason: <span className="badge red">{selected.blockReason}</span></>}
              </div>

              <div>
                <strong>Request Headers (Masked by default):</strong>
                <pre className="mono" style={{ background: 'var(--bg-base)', padding: 8, borderRadius: 6, maxHeight: 130, overflow: 'auto' }}>
                  {JSON.stringify(selected.requestHeaders, null, 2)}
                </pre>
              </div>

              <div>
                <strong>Response Headers:</strong>
                <pre className="mono" style={{ background: 'var(--bg-base)', padding: 8, borderRadius: 6, maxHeight: 130, overflow: 'auto' }}>
                  {JSON.stringify(selected.responseHeaders, null, 2)}
                </pre>
              </div>

              {selected.payloadPreview && (
                <div>
                  <strong>Payload Preview (Redacted):</strong>
                  <pre className="mono" style={{ background: 'var(--bg-base)', padding: 8, borderRadius: 6, maxHeight: 120, overflow: 'auto' }}>
                    {selected.payloadPreview}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

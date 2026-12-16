import React, { useState } from 'react';
import {
  ALL_PERMISSION_TYPES,
  PERMISSION_LABELS,
  SAFE_PERMISSION_DEFAULTS,
  VIRTUALIZATION_SUPPORT,
} from '../../shared/privacy';
import { BrowserStateSnapshot, PermissionDecision, PermissionType } from '../../shared/types';

interface Props {
  snapshot: BrowserStateSnapshot;
  activeOrigin: string;
}

export const PermissionCenter: React.FC<Props> = ({ snapshot, activeOrigin }) => {
  const [newOrigin, setNewOrigin] = useState('');
  const origins = Array.from(
    new Set([
      ...Object.keys(snapshot.permissionsByOrigin),
      ...(activeOrigin.startsWith('http') ? [activeOrigin] : []),
    ])
  );
  const [selectedOrigin, setSelectedOrigin] = useState<string>(origins[0] || 'https://example.com');

  const currentMap = snapshot.permissionsByOrigin[selectedOrigin] ?? {};

  const handleAddOrigin = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newOrigin.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed) ? new URL(trimmed).origin : `https://${trimmed}`;
    void window.privateShield.setPermission(normalized, 'geolocation', 'block');
    setSelectedOrigin(normalized);
    setNewOrigin('');
  };

  return (
    <div className="panel-scroll" data-testid="permission-center">
      <div className="space-between" style={{ marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0 }}>Website Permission Control Center</h2>
          <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>
            Permissions never auto-grant. Configure Allow, Block, Ask Every Time, or Revoke per site.
          </p>
        </div>
        <form className="row" onSubmit={handleAddOrigin}>
          <input
            type="text"
            placeholder="Add site origin (e.g. https://example.com)"
            value={newOrigin}
            onChange={(e) => setNewOrigin(e.target.value)}
            style={{ width: 250 }}
          />
          <button type="submit" className="icon-btn primary">Add Site</button>
        </form>
      </div>

      <div className="grid-2" style={{ gridTemplateColumns: '280px 1fr' }}>
        <div className="card">
          <h3>Configured Websites</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {origins.length === 0 && (
              <span style={{ color: 'var(--text-muted)' }}>No site rules configured yet.</span>
            )}
            {origins.map((origin) => (
              <button
                key={origin}
                className={`icon-btn ${selectedOrigin === origin ? 'active' : ''}`}
                style={{ justifyContent: 'flex-start', width: '100%' }}
                onClick={() => setSelectedOrigin(origin)}
              >
                <span className="mono">{origin}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="space-between" style={{ marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>
              Permissions for <span className="mono">{selectedOrigin}</span>
            </h3>
            <button
              className="icon-btn"
              onClick={() => void window.privateShield.resetOriginPermissions(selectedOrigin)}
            >
              Reset Site to Safe Defaults
            </button>
          </div>

          <table>
            <thead>
              <tr>
                <th>Permission</th>
                <th>Default</th>
                <th>Current Policy</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {ALL_PERMISSION_TYPES.map((perm: PermissionType) => {
                const eff = currentMap[perm] ?? SAFE_PERMISSION_DEFAULTS[perm];
                const virt = VIRTUALIZATION_SUPPORT[perm];
                return (
                  <tr key={perm}>
                    <td>
                      <strong>{PERMISSION_LABELS[perm]}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        Virtual Allow: {virt === 'cdp-virtualized' ? 'CDP Synthetic (No OS Access)' : 'Fail-Closed (Hardware Isolated)'}
                      </div>
                    </td>
                    <td><span className="badge gray">{SAFE_PERMISSION_DEFAULTS[perm]}</span></td>
                    <td>
                      <span
                        className={`badge ${
                          eff === 'allow'
                            ? 'green'
                            : eff === 'virtual-allow'
                            ? 'purple'
                            : eff === 'block'
                            ? 'red'
                            : 'amber'
                        }`}
                      >
                        {eff.toUpperCase()}
                      </span>
                    </td>
                    <td>
                      <div className="row" style={{ gap: 4 }}>
                        {(['virtual-allow', 'allow', 'block', 'ask'] as PermissionDecision[]).map((d) => (
                          <button
                            key={d}
                            className={`icon-btn ${eff === d ? 'active' : ''}`}
                            style={{ height: 24, padding: '0 8px' }}
                            onClick={() => void window.privateShield.setPermission(selectedOrigin, perm, d)}
                          >
                            {d === 'virtual-allow'
                              ? 'Virtual Allow'
                              : d === 'ask'
                              ? 'Ask Every Time'
                              : d === 'allow'
                              ? 'Allow Real'
                              : 'Block'}
                          </button>
                        ))}
                        <button
                          className="icon-btn danger"
                          style={{ height: 24, padding: '0 8px' }}
                          onClick={() => void window.privateShield.revokePermission(selectedOrigin, perm)}
                        >
                          Revoke Access
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Permission Audit Log</h3>
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Origin</th>
              <th>Permission</th>
              <th>Decision</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.permissionEvents.slice(0, 25).map((ev) => (
              <tr key={ev.id}>
                <td>{new Date(ev.timestamp).toLocaleTimeString()}</td>
                <td className="mono">{ev.origin}</td>
                <td>{PERMISSION_LABELS[ev.permission]}</td>
                <td>
                  <span
                    className={`badge ${
                      ev.decision === 'allowed' ? 'green' : ev.decision === 'prompted' ? 'amber' : 'red'
                    }`}
                  >
                    {ev.decision}
                  </span>
                </td>
                <td>{ev.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

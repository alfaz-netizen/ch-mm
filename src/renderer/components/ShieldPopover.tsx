import React, { useState } from 'react';
import {
  ALL_PERMISSION_TYPES,
  CITY_PRESETS,
  PERMISSION_LABELS,
  SAFE_PERMISSION_DEFAULTS,
  VIRTUALIZATION_SUPPORT,
} from '../../shared/privacy';
import { BrowserStateSnapshot, PermissionDecision, TabInfo } from '../../shared/types';

interface Props {
  snapshot: BrowserStateSnapshot;
  activeTab: TabInfo;
  onClose: () => void;
  onOpenPanel: (panel: 'permissions' | 'location' | 'activity' | 'monitor' | 'security') => void;
}

export const ShieldPopover: React.FC<Props> = ({ snapshot, activeTab, onClose, onOpenPanel }) => {
  const origin = activeTab.origin;
  const sitePerms = snapshot.permissionsByOrigin[origin] ?? {};
  const canConfigureSite = origin.startsWith('http://') || origin.startsWith('https://');
  const [lat, setLat] = useState(String(activeTab.locationEffective.coords.latitude));
  const [lng, setLng] = useState(String(activeTab.locationEffective.coords.longitude));
  const [label, setLabel] = useState(activeTab.locationEffective.coords.label);

  const setPerm = (perm: (typeof ALL_PERMISSION_TYPES)[number], decision: PermissionDecision) => {
    void window.privateShield.setPermission(origin, perm, decision);
  };

  const applyQuickVirtualLocation = async () => {
    const coords = {
      latitude: Number(lat),
      longitude: Number(lng),
      accuracy: 25,
      label: label.trim() || `${lat}, ${lng}`,
    };
    if (canConfigureSite) {
      await window.privateShield.setPermission(origin, 'geolocation', 'virtual-allow');
      await window.privateShield.setSiteLocation(origin, 'virtual', coords);
    } else {
      await window.privateShield.setTabLocation(activeTab.id, 'virtual', coords);
    }
  };

  return (
    <aside className="docked-popover" data-testid="shield-popover">
      <div className="space-between" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Privacy Shield</h2>
        <button className="icon-btn" onClick={onClose}>Close</button>
      </div>

      <div className="card">
        <div className="space-between">
          <strong className="mono">{origin}</strong>
          <span
            className={`badge ${
              activeTab.securityState === 'secure'
                ? 'green'
                : activeTab.securityState === 'internal'
                ? 'blue'
                : 'red'
            }`}
          >
            {activeTab.securityState.toUpperCase()}
          </span>
        </div>
        <div style={{ marginTop: 8, color: 'var(--text-secondary)', fontSize: 12 }}>
          Blocked Requests: <strong>{activeTab.blockedRequestCount}</strong> &bull; Mixed Content:{' '}
          <strong>{activeTab.mixedContentCount}</strong>
        </div>
        <div style={{ marginTop: 6, color: 'var(--text-secondary)', fontSize: 12 }}>
          Location:{' '}
          <strong>
            {activeTab.locationEffective.mode === 'virtual'
              ? `Simulated (${activeTab.locationEffective.coords.label})`
              : activeTab.locationEffective.mode.toUpperCase()}
          </strong>{' '}
          ({activeTab.locationEffective.source})
        </div>
        <div style={{ marginTop: 6, color: 'var(--text-secondary)', fontSize: 12 }}>
          Activity APIs:{' '}
          {activeTab.activeApiSignals.length > 0
            ? activeTab.activeApiSignals.join(', ')
            : 'None detected'}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Quick Virtual Location Edit</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <select
            defaultValue=""
            onChange={(e) => {
              const p = CITY_PRESETS.find((c) => c.id === e.target.value);
              if (!p) return;
              setLat(String(p.latitude));
              setLng(String(p.longitude));
              setLabel(p.label);
            }}
          >
            <option value="" disabled>Select city preset...</option>
            {CITY_PRESETS.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
          <div className="row" style={{ gap: 6 }}>
            <input
              type="number"
              step="0.0001"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              placeholder="Latitude"
              style={{ flex: 1, minWidth: 0 }}
            />
            <input
              type="number"
              step="0.0001"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              placeholder="Longitude"
              style={{ flex: 1, minWidth: 0 }}
            />
          </div>
          <div className="row" style={{ gap: 6 }}>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="City / Label"
              style={{ flex: 1, minWidth: 0 }}
            />
            <button
              className="icon-btn primary"
              onClick={() => void applyQuickVirtualLocation()}
              data-testid="shield-apply-location-btn"
            >
              Apply Live
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="space-between" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>Site Permissions</h3>
          {canConfigureSite && (
            <button
              className="icon-btn primary"
              style={{ height: 26, fontSize: 11 }}
              onClick={async () => {
                await window.privateShield.setPermission(origin, 'idle-detection', 'virtual-allow');
                await window.privateShield.setPermission(origin, 'geolocation', 'virtual-allow');
              }}
              title="Grant simulated Virtual Allow for Idle Detection & Location while keeping camera, mic, clipboard, and screen strictly blocked"
            >
              1-Click Virtual Allow (Safe)
            </button>
          )}
        </div>
        {!canConfigureSite ? (
          <p style={{ color: 'var(--text-muted)', margin: 0 }}>
            Navigate to an HTTP/HTTPS website to configure per-site permissions.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {ALL_PERMISSION_TYPES.map((perm) => {
              const current = sitePerms[perm] ?? SAFE_PERMISSION_DEFAULTS[perm];
              return (
                <div key={perm} className="space-between">
                  <span style={{ fontSize: 12 }}>{PERMISSION_LABELS[perm]}</span>
                  <div className="row" style={{ gap: 4 }}>
                    <select
                      value={current}
                      onChange={(e) => setPerm(perm, e.target.value as PermissionDecision)}
                    >
                      <option value="virtual-allow">
                        Virtual Allow ({VIRTUALIZATION_SUPPORT[perm] === 'cdp-virtualized' ? 'Synthetic' : 'Fail-Closed'})
                      </option>
                      <option value="allow">Allow (Real Device)</option>
                      <option value="block">Block</option>
                      <option value="ask">Ask</option>
                    </select>
                    <button
                      className="icon-btn danger"
                      style={{ height: 24, padding: '0 6px', fontSize: 11 }}
                      onClick={() => void window.privateShield.revokePermission(origin, perm)}
                      title="Revoke and set to Block"
                    >
                      Revoke
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="row" style={{ gap: 6 }}>
        <button className="icon-btn" onClick={() => onOpenPanel('permissions')}>All Sites</button>
        <button className="icon-btn" onClick={() => onOpenPanel('location')}>Location</button>
        <button className="icon-btn" onClick={() => onOpenPanel('activity')}>Activity</button>
        <button className="icon-btn" onClick={() => onOpenPanel('monitor')}>Network</button>
      </div>
    </aside>
  );
};

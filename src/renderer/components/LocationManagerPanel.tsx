import React, { useEffect, useState } from 'react';
import { CITY_PRESETS } from '../../shared/privacy';
import { BrowserStateSnapshot, LocationMode, TabInfo } from '../../shared/types';

interface Props {
  snapshot: BrowserStateSnapshot;
  activeTab: TabInfo;
}

export const LocationManagerPanel: React.FC<Props> = ({ snapshot, activeTab }) => {
  const cfg = snapshot.locationConfig;
  const [mode, setMode] = useState<LocationMode>(activeTab.locationEffective.mode);
  const [lat, setLat] = useState(String(activeTab.locationEffective.coords.latitude));
  const [lng, setLng] = useState(String(activeTab.locationEffective.coords.longitude));
  const [acc, setAcc] = useState(String(activeTab.locationEffective.coords.accuracy));
  const [label, setLabel] = useState(activeTab.locationEffective.coords.label);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const [siteOrigin, setSiteOrigin] = useState(
    activeTab.origin.startsWith('http') ? activeTab.origin : 'https://example.com'
  );

  useEffect(() => {
    setMode(activeTab.locationEffective.mode);
    setLat(String(activeTab.locationEffective.coords.latitude));
    setLng(String(activeTab.locationEffective.coords.longitude));
    setAcc(String(activeTab.locationEffective.coords.accuracy));
    setLabel(activeTab.locationEffective.coords.label);
  }, [activeTab.id]);

  const selectPreset = (presetId: string) => {
    const p = CITY_PRESETS.find((c) => c.id === presetId);
    if (!p) return;
    setLat(String(p.latitude));
    setLng(String(p.longitude));
    setAcc(String(p.accuracy));
    setLabel(p.label);
    if (mode === 'blocked') setMode('virtual');
  };

  const buildCoords = () => ({
    latitude: Number(lat),
    longitude: Number(lng),
    accuracy: Math.max(1, Number(acc) || 25),
    label: label.trim() || `${lat}, ${lng}`,
  });

  const applyLiveToCurrentSite = async () => {
    const coords = buildCoords();
    const targetMode: LocationMode = mode === 'real' ? 'real' : 'virtual';
    setMode(targetMode);
    if (activeTab.origin.startsWith('http')) {
      await window.privateShield.setPermission(activeTab.origin, 'geolocation', 'virtual-allow');
      await window.privateShield.setSiteLocation(activeTab.origin, targetMode, coords);
    } else {
      await window.privateShield.setTabLocation(activeTab.id, targetMode, coords);
    }
    setAppliedBanner(`Applied live: ${coords.label} (${coords.latitude}, ${coords.longitude})`);
  };

  return (
    <div className="panel-scroll" data-testid="location-manager">
      <div className="space-between" style={{ marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Location Control &ndash; Virtual Location Manager</h2>
          <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>
            Real Windows device location is blocked by default and never used unless explicitly enabled.
          </p>
        </div>
        <button className="icon-btn danger" onClick={() => void window.privateShield.resetLocationDefault()}>
          Reset to Blocked Default
        </button>
      </div>

      <div className="notice warn">
        <strong>Simulated Location Disclosure:</strong> Virtual coordinates are{' '}
        <strong>simulated</strong> and applied in real time to the browser&apos;s Geolocation API via
        Chromium emulation. Virtual Location does <strong>not</strong> hide or spoof your IP address, DNS
        resolver, WebRTC, or other network-level location signals, which are independent.
      </div>

      {appliedBanner && (
        <div className="notice good" data-testid="location-applied-banner">
          {appliedBanner}
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <h3>Edit &amp; Apply Virtual Location</h3>
          <div className="row" style={{ marginBottom: 10 }}>
            <label>Mode:</label>
            <select value={mode} onChange={(e) => setMode(e.target.value as LocationMode)}>
              <option value="blocked">Blocked (Default - Deny Geolocation)</option>
              <option value="virtual">Virtual / Simulated Coordinates</option>
              <option value="real">Real Device Location (Explicit Opt-in)</option>
            </select>
          </div>

          <div className="row" style={{ marginBottom: 10 }}>
            <label>City Preset:</label>
            <select onChange={(e) => selectPreset(e.target.value)} defaultValue="">
              <option value="" disabled>Choose a city...</option>
              {CITY_PRESETS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({c.latitude}, {c.longitude})
                </option>
              ))}
            </select>
          </div>

          <div className="grid-2" style={{ gap: 8, marginBottom: 10 }}>
            <div>
              <label style={{ display: 'block', marginBottom: 4 }}>Latitude (-90 to 90)</label>
              <input type="number" step="0.0001" value={lat} onChange={(e) => setLat(e.target.value)} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: 4 }}>Longitude (-180 to 180)</label>
              <input type="number" step="0.0001" value={lng} onChange={(e) => setLng(e.target.value)} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: 4 }}>Accuracy (meters)</label>
              <input type="number" value={acc} onChange={(e) => setAcc(e.target.value)} style={{ width: '100%' }} />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: 4 }}>Label</label>
              <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} style={{ width: '100%' }} />
            </div>
          </div>

          <div className="row">
            <button
              className="icon-btn primary"
              onClick={() => void applyLiveToCurrentSite()}
              data-testid="apply-live-location-btn"
            >
              Apply Live to This Site Now
            </button>
            <button
              className="icon-btn"
              onClick={async () => {
                const coords = buildCoords();
                await window.privateShield.setGlobalLocation(mode, coords);
                setAppliedBanner(`Applied globally (${mode}): ${coords.label}`);
              }}
            >
              Apply Global Location
            </button>
            <button
              className="icon-btn"
              onClick={async () => {
                const coords = buildCoords();
                await window.privateShield.setTabLocation(activeTab.id, mode, coords);
                setAppliedBanner(`Applied to tab (${mode}): ${coords.label}`);
              }}
            >
              Apply to Current Tab Only
            </button>
            <button
              className="icon-btn"
              onClick={() => void window.privateShield.clearTabLocation(activeTab.id)}
            >
              Clear Tab Override
            </button>
          </div>
        </div>

        <div className="card">
          <h3>Active Status &amp; Per-Website Overrides</h3>
          <div className="notice info">
            <strong>Current Active Tab ({activeTab.title}):</strong>{' '}
            Mode = <strong>{activeTab.locationEffective.mode.toUpperCase()}</strong> ({activeTab.locationEffective.source})
            {activeTab.locationEffective.mode === 'virtual' && (
              <>
                {' '}
                &mdash; Simulated: {activeTab.locationEffective.coords.label} (
                {activeTab.locationEffective.coords.latitude}, {activeTab.locationEffective.coords.longitude})
              </>
            )}
          </div>

          <div className="row" style={{ marginBottom: 10 }}>
            <input
              type="text"
              value={siteOrigin}
              onChange={(e) => setSiteOrigin(e.target.value)}
              placeholder="https://example.com"
              style={{ flex: 1 }}
            />
            <button
              className="icon-btn"
              onClick={() => void window.privateShield.setSiteLocation(siteOrigin, mode, buildCoords())}
            >
              Set Site Override
            </button>
          </div>

          <table>
            <thead>
              <tr>
                <th>Website Origin</th>
                <th>Mode</th>
                <th>Coordinates</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(cfg.siteOverrides).map(([orig, ov]) => (
                <tr key={orig}>
                  <td className="mono">{orig}</td>
                  <td>{ov.mode}</td>
                  <td>{ov.coords.label} ({ov.coords.latitude}, {ov.coords.longitude})</td>
                  <td>
                    <button
                      className="icon-btn danger"
                      style={{ height: 24 }}
                      onClick={() => void window.privateShield.clearSiteLocation(orig)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { BrowserStateSnapshot } from '../../shared/types';

interface Props {
  snapshot: BrowserStateSnapshot;
}

export const ActivityManagerPanel: React.FC<Props> = ({ snapshot }) => {
  const idleOrigins = Object.entries(snapshot.permissionsByOrigin).filter(
    ([, perms]) => perms['idle-detection'] !== undefined || perms.sensors !== undefined
  );

  return (
    <div className="panel-scroll" data-testid="activity-manager">
      <div className="space-between" style={{ marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Activity Privacy Manager</h2>
          <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>
            Controls Idle Detection, motion/orientation sensors, and monitors supported activity API calls.
          </p>
        </div>
      </div>

      <div className="notice good">
        <strong>Virtual Activity Sensor &amp; Isolation:</strong> In <strong>Virtual Allow</strong> mode,
        Chromium&apos;s CDP <code>Emulation.setIdleOverride</code> feeds synthetic <code>userState</code> and{' '}
        <code>screenState</code> to <code>IdleDetector</code> without ever reading real Windows OS idle time
        or screen-lock state. PrivateShield never synthesizes mouse or keyboard input.
      </div>

      <div className="card">
        <h3>Synthetic IdleDetector State (Applied in Virtual Allow Mode)</h3>
        <div className="row" style={{ gap: 16 }}>
          <label className="row">
            <span>User State:</span>
            <select
              value={snapshot.syntheticIdleState.isUserActive ? 'active' : 'idle'}
              onChange={(e) =>
                void window.privateShield.setSyntheticIdleState({
                  ...snapshot.syntheticIdleState,
                  isUserActive: e.target.value === 'active',
                })
              }
            >
              <option value="active">active (synthetic)</option>
              <option value="idle">idle (synthetic)</option>
            </select>
          </label>

          <label className="row">
            <span>Screen State:</span>
            <select
              value={snapshot.syntheticIdleState.isScreenUnlocked ? 'unlocked' : 'locked'}
              onChange={(e) =>
                void window.privateShield.setSyntheticIdleState({
                  ...snapshot.syntheticIdleState,
                  isScreenUnlocked: e.target.value === 'unlocked',
                })
              }
            >
              <option value="unlocked">unlocked (synthetic)</option>
              <option value="locked">locked (synthetic)</option>
            </select>
          </label>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>Idle Detection &amp; Sensor Permissions by Website</h3>
          <table>
            <thead>
              <tr>
                <th>Website</th>
                <th>Idle Detection</th>
                <th>Motion Sensors</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {idleOrigins.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ color: 'var(--text-muted)' }}>
                    All websites currently inherit the safe default (Idle Detection &amp; Sensors BLOCKED).
                  </td>
                </tr>
              )}
              {idleOrigins.map(([origin, perms]) => {
                const idleRule = perms['idle-detection'] ?? 'block';
                const sensorRule = perms.sensors ?? 'block';
                return (
                  <tr key={origin}>
                    <td className="mono">{origin}</td>
                    <td>
                      <span className={`badge ${idleRule === 'allow' ? 'green' : idleRule === 'ask' ? 'amber' : 'red'}`}>
                        {idleRule.toUpperCase()}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${sensorRule === 'allow' ? 'green' : sensorRule === 'ask' ? 'amber' : 'red'}`}>
                        {sensorRule.toUpperCase()}
                      </span>
                    </td>
                    <td>
                      <div className="row" style={{ gap: 4 }}>
                        <button
                          className="icon-btn"
                          style={{ height: 24 }}
                          onClick={() => void window.privateShield.setPermission(origin, 'idle-detection', 'virtual-allow')}
                        >
                          Virtual Allow
                        </button>
                        <button
                          className="icon-btn"
                          style={{ height: 24 }}
                          onClick={() => void window.privateShield.setPermission(origin, 'idle-detection', 'allow')}
                        >
                          Allow Real
                        </button>
                        <button
                          className="icon-btn danger"
                          style={{ height: 24 }}
                          onClick={() => void window.privateShield.revokePermission(origin, 'idle-detection')}
                        >
                          Revoke Idle
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3>Observed Activity-Related Browser API Usage</h3>
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Website</th>
                <th>API</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.activityEvents.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ color: 'var(--text-muted)' }}>
                    No activity-related browser API calls observed yet.
                  </td>
                </tr>
              )}
              {snapshot.activityEvents.slice(0, 40).map((ev) => (
                <tr key={ev.id}>
                  <td>{new Date(ev.timestamp).toLocaleTimeString()}</td>
                  <td className="mono">{ev.origin}</td>
                  <td><code>{ev.api}</code> {ev.detail && `(${ev.detail})`}</td>
                  <td>
                    <span className={`badge ${ev.blocked ? 'red' : 'amber'}`}>
                      {ev.blocked ? 'Blocked' : 'Observed'}
                    </span>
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

import React, { useEffect, useState } from 'react';
import {
  BrowserStateSnapshot,
  NetworkLogEntry,
} from '../shared/types';
import { PERMISSION_LABELS } from '../shared/privacy';
import { HomeView } from './components/HomeView';
import { ShieldPopover } from './components/ShieldPopover';
import { PermissionCenter } from './components/PermissionCenter';
import { LocationManagerPanel } from './components/LocationManagerPanel';
import { ActivityManagerPanel } from './components/ActivityManagerPanel';
import { NetworkMonitorPanel } from './components/NetworkMonitorPanel';
import { SecurityDashboard } from './components/SecurityDashboard';

type PanelMode = 'browser' | 'permissions' | 'location' | 'activity' | 'monitor' | 'security';

export const App: React.FC = () => {
  const [snapshot, setSnapshot] = useState<BrowserStateSnapshot | null>(null);
  const [networkEntries, setNetworkEntries] = useState<NetworkLogEntry[]>([]);
  const [addressInput, setAddressInput] = useState('');
  const [panel, setPanel] = useState<PanelMode>('browser');
  const [shieldOpen, setShieldOpen] = useState(false);

  useEffect(() => {
    void window.privateShield.getSnapshot().then(setSnapshot);
    void window.privateShield.getNetworkLogs().then(setNetworkEntries);

    const unsubState = window.privateShield.onStateChanged((next) => {
      setSnapshot(next);
    });
    const unsubNet = window.privateShield.onNetworkEntry((entry) => {
      setNetworkEntries((prev) => {
        const idx = prev.findIndex((p) => p.id === entry.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = entry;
          return copy;
        }
        return [entry, ...prev].slice(0, 1500);
      });
    });

    return () => {
      unsubState();
      unsubNet();
    };
  }, []);

  const activeTab =
    snapshot?.tabs.find((t) => t.id === snapshot.activeTabId) ?? snapshot?.tabs[0] ?? null;

  useEffect(() => {
    if (activeTab) {
      setAddressInput(activeTab.url === 'privateshield://home' ? '' : activeTab.url);
    }
  }, [activeTab?.id, activeTab?.url]);

  // Synchronize WebContentsView bounds so native Chromium views NEVER overlap HTML UI
  useEffect(() => {
    const hasPrompt = Boolean(snapshot?.pendingPrompt);
    const topInset = hasPrompt ? 132 : 88;
    const rightInset = panel === 'browser' && shieldOpen ? 380 : 0;
    const hideContent = panel !== 'browser' || activeTab?.url.startsWith('privateshield://') === true;

    void window.privateShield.setLayout({ topInset, rightInset, hideContent });
  }, [panel, shieldOpen, snapshot?.pendingPrompt, activeTab?.url]);

  if (!snapshot || !activeTab) {
    return <div style={{ padding: 24 }}>Loading PrivateShield Browser...</div>;
  }

  const isBookmarked = snapshot.bookmarks.some((b) => b.url === activeTab.url);
  const sitePerms = snapshot.permissionsByOrigin[activeTab.origin] ?? {};
  const idleStatus = sitePerms['idle-detection'] ?? 'block';
  const isHttpSite = activeTab.origin.startsWith('http://') || activeTab.origin.startsWith('https://');
  const isVirtualAllowOn =
    sitePerms['idle-detection'] === 'virtual-allow' && sitePerms.geolocation === 'virtual-allow';

  const toggleVirtualAllow = async () => {
    if (!isHttpSite) return;
    if (isVirtualAllowOn) {
      await window.privateShield.revokePermission(activeTab.origin, 'idle-detection');
      await window.privateShield.revokePermission(activeTab.origin, 'geolocation');
    } else {
      await window.privateShield.setPermission(activeTab.origin, 'idle-detection', 'virtual-allow');
      await window.privateShield.setPermission(activeTab.origin, 'geolocation', 'virtual-allow');
      await window.privateShield.setPermission(activeTab.origin, 'camera', 'block');
      await window.privateShield.setPermission(activeTab.origin, 'microphone', 'block');
      await window.privateShield.setPermission(activeTab.origin, 'clipboard', 'block');
      await window.privateShield.setPermission(activeTab.origin, 'screen-sharing', 'block');
    }
    await window.privateShield.reloadTab(activeTab.id);
  };

  const navigate = (input: string) => {
    setPanel('browser');
    setShieldOpen(false);
    void window.privateShield.navigateTab(activeTab.id, input);
  };

  return (
    <div className="shell-root">
      {/* Tab Bar */}
      <div className="tab-bar">
        {snapshot.tabs.map((tab) => (
          <div
            key={tab.id}
            className={`tab-item ${tab.id === activeTab.id ? 'active' : ''} ${tab.isPrivate ? 'private' : ''}`}
            onClick={() => {
              setPanel('browser');
              void window.privateShield.activateTab(tab.id);
            }}
          >
            {tab.isPrivate && <span className="badge purple">P</span>}
            <span className="tab-title">{tab.title || 'New Tab'}</span>
            <button
              className="tab-close"
              onClick={(e) => {
                e.stopPropagation();
                void window.privateShield.closeTab(tab.id);
              }}
              aria-label="Close tab"
            >
              &times;
            </button>
          </div>
        ))}
        <button
          className="icon-btn"
          style={{ height: 28 }}
          onClick={() => {
            setPanel('browser');
            void window.privateShield.createTab('privateshield://home', false);
          }}
          title="New Tab"
        >
          + Tab
        </button>
        <button
          className="icon-btn"
          style={{ height: 28 }}
          onClick={() => {
            setPanel('browser');
            void window.privateShield.createTab('privateshield://home', true);
          }}
          title="New Private Tab"
        >
          + Private
        </button>
      </div>

      {/* Navigation Toolbar */}
      <div className="toolbar">
        <button
          className="icon-btn"
          disabled={!activeTab.canGoBack}
          onClick={() => void window.privateShield.goBack(activeTab.id)}
        >
          &larr;
        </button>
        <button
          className="icon-btn"
          disabled={!activeTab.canGoForward}
          onClick={() => void window.privateShield.goForward(activeTab.id)}
        >
          &rarr;
        </button>
        <button
          className="icon-btn"
          onClick={() => void window.privateShield.reloadTab(activeTab.id)}
        >
          {activeTab.isLoading ? 'Stop' : 'Reload'}
        </button>

        {/* Privacy Shield Button */}
        <button
          className={`icon-btn ${shieldOpen ? 'active' : ''}`}
          onClick={() => {
            setPanel('browser');
            setShieldOpen((v) => !v);
          }}
          data-testid="shield-btn"
          title="Privacy Shield Summary"
        >
          Shield ({activeTab.blockedRequestCount})
        </button>

        {isHttpSite && (
          <button
            className={`icon-btn ${isVirtualAllowOn ? 'primary' : ''}`}
            onClick={() => void toggleVirtualAllow()}
            data-testid="virtual-allow-btn"
            title="Enable simulated Virtual Allow (Location & IdleDetector) while strictly blocking real hardware, clipboard, and screen sharing"
          >
            {isVirtualAllowOn ? 'Virtual Allow: ON' : 'Virtual Allow: OFF'}
          </button>
        )}

        {/* Address Bar */}
        <form
          className="address-form"
          onSubmit={(e) => {
            e.preventDefault();
            navigate(addressInput);
          }}
        >
          <span
            className={`badge ${
              activeTab.securityState === 'secure'
                ? 'green'
                : activeTab.securityState === 'internal'
                ? 'blue'
                : 'red'
            }`}
          >
            {activeTab.securityState === 'secure'
              ? 'HTTPS'
              : activeTab.securityState === 'mixed-content'
              ? 'MIXED'
              : activeTab.securityState === 'cert-error'
              ? 'CERT ERR'
              : activeTab.securityState === 'insecure'
              ? 'HTTP'
              : 'SHIELD'}
          </span>
          <input
            type="text"
            className="address-input"
            value={addressInput}
            onChange={(e) => setAddressInput(e.target.value)}
            placeholder="Enter URL or search privately..."
            data-testid="address-input"
          />
        </form>

        {/* Indicators */}
        <button
          className={`icon-btn ${panel === 'location' ? 'active' : ''}`}
          onClick={() => setPanel(panel === 'location' ? 'browser' : 'location')}
          title="Location Indicator"
        >
          Loc:{' '}
          {activeTab.locationEffective.mode === 'virtual'
            ? activeTab.locationEffective.coords.label.split(',')[0]
            : activeTab.locationEffective.mode}
        </button>

        <button
          className={`icon-btn ${panel === 'activity' ? 'active' : ''}`}
          onClick={() => setPanel(panel === 'activity' ? 'browser' : 'activity')}
          title="Activity Permission Indicator"
        >
          Idle: {idleStatus}
        </button>

        <button
          className={`icon-btn ${panel === 'permissions' ? 'active' : ''}`}
          onClick={() => setPanel(panel === 'permissions' ? 'browser' : 'permissions')}
        >
          Permissions
        </button>

        <button
          className={`icon-btn ${panel === 'monitor' ? 'active' : ''}`}
          onClick={() => setPanel(panel === 'monitor' ? 'browser' : 'monitor')}
        >
          Monitor ({networkEntries.length})
        </button>

        <button
          className={`icon-btn ${panel === 'security' ? 'active' : ''}`}
          onClick={() => setPanel(panel === 'security' ? 'browser' : 'security')}
        >
          Security
        </button>

        {activeTab.url.startsWith('http') && (
          <button
            className={`icon-btn ${isBookmarked ? 'active' : ''}`}
            onClick={() => void window.privateShield.toggleBookmark(activeTab.url, activeTab.title)}
            title="Toggle Bookmark"
          >
            {isBookmarked ? '★' : '☆'}
          </button>
        )}
      </div>

      {/* Interactive Permission Prompt Bar (when rule = 'ask') */}
      {snapshot.pendingPrompt && (
        <div className="prompt-bar" data-testid="permission-prompt">
          <div>
            <strong>Permission Request:</strong>{' '}
            <span className="mono">{snapshot.pendingPrompt.origin}</span> wants access to{' '}
            <strong>{PERMISSION_LABELS[snapshot.pendingPrompt.permission]}</strong>
            {snapshot.pendingPrompt.detail && ` (${snapshot.pendingPrompt.detail})`}
          </div>
          <div className="prompt-actions">
            <button
              className="icon-btn"
              onClick={() =>
                void window.privateShield.respondToPrompt(snapshot.pendingPrompt!.promptId, 'allow-once')
              }
            >
              Allow Once
            </button>
            <button
              className="icon-btn primary"
              onClick={() =>
                void window.privateShield.respondToPrompt(snapshot.pendingPrompt!.promptId, 'always-allow')
              }
            >
              Always Allow
            </button>
            <button
              className="icon-btn danger"
              onClick={() =>
                void window.privateShield.respondToPrompt(snapshot.pendingPrompt!.promptId, 'block')
              }
            >
              Block
            </button>
          </div>
        </div>
      )}

      {/* Workspace Body */}
      <div className="workspace-body">
        {panel === 'browser' && activeTab.url.startsWith('privateshield://') && (
          <HomeView
            snapshot={snapshot}
            activeTab={activeTab}
            onNavigate={navigate}
            onOpenPanel={(p) => setPanel(p)}
          />
        )}

        {panel === 'browser' && shieldOpen && (
          <ShieldPopover
            snapshot={snapshot}
            activeTab={activeTab}
            onClose={() => setShieldOpen(false)}
            onOpenPanel={(p) => {
              setShieldOpen(false);
              setPanel(p);
            }}
          />
        )}

        {panel === 'permissions' && (
          <PermissionCenter snapshot={snapshot} activeOrigin={activeTab.origin} />
        )}

        {panel === 'location' && (
          <LocationManagerPanel snapshot={snapshot} activeTab={activeTab} />
        )}

        {panel === 'activity' && <ActivityManagerPanel snapshot={snapshot} />}

        {panel === 'monitor' && (
          <NetworkMonitorPanel
            snapshot={snapshot}
            entries={networkEntries}
            onClear={() => {
              setNetworkEntries([]);
              void window.privateShield.clearNetworkLogs();
            }}
          />
        )}

        {panel === 'security' && (
          <SecurityDashboard snapshot={snapshot} onNavigate={navigate} />
        )}
      </div>
    </div>
  );
};

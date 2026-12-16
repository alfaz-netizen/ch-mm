# PrivateShield Browser Architecture

## Process & Isolation Model
- **Main Process (`src/main/`)**: Coordinates profile isolation (`%APPDATA%\PrivateShieldBrowser`), persistent state (`AppStore`), permission enforcement (`PermissionManager`), virtual location emulation (`LocationManager`), activity API monitoring (`ActivityManager`), network monitoring/blocking (`NetworkMonitor`), and tab lifecycle (`TabManager`).
- **Browser Shell Renderer (`src/renderer/`)**: Runs with `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, and strict Content Security Policy. Communicates only through typed IPC via `src/preload/shellPreload.ts`.
- **Web Content Tabs (`WebContentsView`)**:
  - Standard tabs use an isolated persistent Electron partition (`persist:privateshield`).
  - Private tabs use ephemeral non-persistent partitions (`private-tab-<uuid>`) cleared on tab close.
  - Web content `webPreferences` enforce `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, `allowRunningInsecureContent: false`, and a zero-privilege `tabPreload.ts`.
  - No regular Google Chrome profile (`%LOCALAPPDATA%\Google\Chrome\User Data`) is ever read, imported, or shared.

## Core Security Modules
1. **PermissionManager (`src/main/permissionManager.ts`)**: Hooks `setPermissionCheckHandler`, `setPermissionRequestHandler`, `setDisplayMediaRequestHandler`, `setDevicePermissionHandler`, pop-up openings, and download checks. Safe defaults deny or prompt; permissions are never auto-granted.
2. **LocationManager (`src/main/locationManager.ts`)**: Blocks Geolocation by default. When set to Virtual Location, attaches Chromium DevTools Protocol (`Emulation.setGeolocationOverride`) per tab with precedence `tabOverride > siteOverride > globalConfig`.
3. **ActivityManager (`src/main/activityManager.ts`)**: Controls `idle-detection` and `sensors` permissions and passively records genuine browser API usage (`IdleDetector`, `DeviceMotionEvent`, `DeviceOrientationEvent`, `visibilitychange`). Never injects fake mouse/keyboard/activity signals.
4. **NetworkMonitor (`src/main/networkMonitor.ts`)**: Hooks `session.webRequest` across normal and private partitions to inspect, mask sensitive headers/payloads, strip third-party cookies, block mixed content and trackers, and enforce custom domain/URL/category block rules.

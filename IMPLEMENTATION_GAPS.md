# Implementation Gaps & Architectural Requirements

## 1. Per-Origin Virtual Camera, Microphone, and Clipboard (`virtual-allow` Fail-Closed)
- **Current Behavior**: In `Virtual Allow` mode, `camera`, `microphone`, `clipboard`, `notifications`, `sensors`, and `screen-sharing` **fail closed** at `PermissionManager` (`NotAllowedError` / `'denied'`). Physical hardware and the Windows clipboard are never activated.
- **Why**: Stock Electron/Chromium does not expose a per-origin or per-`WebContents` CDP/API override to route `MediaStreamManager` (camera/mic) or `ClipboardHost` to isolated synthetic backing stores. Chromium's `--use-fake-device-for-media-stream` flag is process-wide and cannot be toggled per site without breaking explicit `Allow Real` or requiring a full browser restart.
- **Required Architectural Change for Full Per-Origin Virtualization**:
  - Patch Chromium's C++ `content::MediaStreamManager` / `blink::MediaDevices` and `content::ClipboardHostImpl` (via a custom Chromium/libchromiumcontent build) to read a per-origin policy from the browser process and return an isolated blank/test video/audio stream or per-origin memory clipboard buffer without touching OS APIs.

## 2. `PermissionStatus.onchange` Live Event in Electron 35
- **Observed Behavior (Verified via CDP Probe)**: When `session.setPermissionCheckHandler` is registered in Electron 35, `navigator.permissions.query()` queries `PermissionManager` accurately on every call (`'denied'` vs `'granted'`). However, changing a rule in `PermissionManager` (or calling CDP `Browser.setPermission`) does **not** trigger `PermissionStatus.onchange` on already-resolved `PermissionStatus` JS objects in open tabs.
- **Why**: Electron's C++ `ElectronPermissionManager::SubscribePermissionStatusChange` does not emit change notifications when `SetPermissionCheckHandler`'s backing JS state changes, and `SetPermissionCheckHandler` returns a `boolean` (`'granted'` / `'denied'`), mapping `'ask'` to `'denied'` during `permissions.query()`.
- **Required Architectural Change**:
  - Expose a `NotifyPermissionStatusChange(origin, permissionType)` method in Electron's C++ `ElectronPermissionManager` bound to `PermissionControllerImpl` observers, or maintain a custom Chromium build with a writable `PermissionStatus` store.

## 3. Passive Activity API Telemetry vs. Strict Isolation
- **Current Behavior**: `TabManager` attaches a read-only `Page.addScriptToEvaluateOnNewDocument` observer (`__psSignal` removed from `window` after capture) to report when pages attach `IdleDetector`, `devicemotion`, `deviceorientation`, or `visibilitychange` listeners.
- **Limitation**: If a website uses an `<iframe>` created dynamically before CDP frame attach or runs inside a dedicated Worker (`visibilitychange` does not exist in Workers, though `fetch` heartbeats do), API call detection is best-effort telemetry; blocking relies on `PermissionManager` + CDP `Emulation.setIdleOverride`.

# Known Security & Visibility Limitations

## 1. Virtual Location Does Not Mask Network Identity
- `Emulation.setGeolocationOverride` virtualizes `navigator.geolocation` coordinates at the Chromium Blink/DevTools boundary only.
- Websites and infrastructure providers can still infer approximate region from your **IP address**, **ISP ASN**, **TLS/TCP routing**, or **DNS resolver**. Pair with a trusted VPN and DNS-over-HTTPS (`Security Dashboard`) if network-level location privacy is required.

## 2. Live Data Transmission Monitor Blind Spots (`session.webRequest`)
- **WebSocket Payloads**: `ws://` and `wss://` upgrade handshakes are logged, but individual WebSocket frames after upgrade are not exposed by Chromium's `webRequest` API.
- **WebRTC Media & ICE**: Peer-to-peer UDP/TCP STUN/TURN and media packets bypass `webRequest` completely (mitigated via `WebRTC IP Policy: disable_non_proxied_udp`).
- **Service Worker Attribution**: Background Service Worker fetches may lack an active `webContentsId` and appear under `background` context.
- **Browser-Internal Traffic**: Built-in DNS-over-HTTPS lookups and Chromium internal network context traffic occur outside per-tab `webRequest` hooks.
- **Server-Side Processing**: Client network inspection cannot observe server-side data retention, correlation, or third-party backend sharing.

## 3. Same-Tab Input Visibility When Logging Into a Website
- Browser sandboxing isolates each website from **other tabs, other origins, browser history, Chrome profiles, and Windows apps**.
- However, once you explicitly type credentials into a website's own login page and submit them, that website's own JavaScript and backend server necessarily receive the form input you type inside that tab. Virtual permissions prevent hardware/sensor/location/idle leakage, not first-party form fields you intentionally submit.

## 4. Unsigned Windows Local Build Notice
- The NSIS installer (`release/PrivateShield-Browser-Setup-1.0.0-x64.exe`) is built locally without an Authenticode code-signing certificate (`signAndEditExecutable: false`), so Windows SmartScreen may display an unknown publisher warning until signed with an organization certificate.

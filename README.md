# PrivateShield Browser

Production-grade, privacy-controlled Chromium desktop browser for Windows 10/11 built with Electron, TypeScript, and React.

## Key Capabilities
- **Independent Chromium Profile**: Strictly isolated from Google Chrome (`%APPDATA%\PrivateShieldBrowser`), with ephemeral Private Tabs.
- **Website Permission Control Center**: Per-site `Allow`, `Block`, `Ask Every Time`, and `Revoke Access` across Geolocation, Idle Detection, Camera, Microphone, Notifications, Clipboard, Motion/Orientation Sensors, Screen Sharing, Pop-ups, and Downloads.
- **Virtual Location Manager**: Blocks real Windows location by default; supports global, per-website, and per-tab simulated coordinates via Chromium CDP emulation, with clear simulation disclosure.
- **Activity Privacy Manager**: Controls Idle Detection and sensor permissions and monitors genuine browser activity APIs without ever faking input or attendance signals.
- **Live Data Transmission Monitor**: Real-time request/response inspector with masked sensitive data, third-party & category filters, and active domain/URL/category blocking.
- **Network & Privacy Security**: Third-party cookie stripping, WebRTC IP policy, DNS-over-HTTPS (DoH), mixed-content blocking, dangerous download blocking, and HTTPS indicators.

## Development & Packaging
```bash
npm install
npm run typecheck
npm test
npm run pack:win   # Generates Windows NSIS installer & uninstaller in release/
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/SECURITY_LIMITATIONS.md](docs/SECURITY_LIMITATIONS.md).

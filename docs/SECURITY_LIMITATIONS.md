# Security Boundaries & Honest Limitations

## 1. Virtual Location vs. Network-Level Location
- Virtual Location uses Chromium's `Emulation.setGeolocationOverride` to supply simulated coordinates to the browser `navigator.geolocation` API.
- **Limitation**: It does **not** hide your IP address, ISP routing, DNS resolver location, or server-side GeoIP lookups. Use a trusted VPN/proxy alongside DNS-over-HTTPS if IP-level anonymity is required.

## 2. Live Data Transmission Monitor Scope
- The Live Data Monitor observes HTTP/HTTPS requests made by browser sessions via Chromium's `webRequest` pipeline.
- **Limitation**: It shows **browser-observable transmissions only**. It cannot observe what a server stores, infers, aggregates, or transmits server-to-server after receiving a request, nor traffic from non-browser applications on Windows.
- Sensitive values (`Authorization`, `Cookie`, `Set-Cookie`, passwords, tokens) are masked by default in monitor views and redacted in logs.

## 3. Activity Privacy & Authenticity
- PrivateShield blocks unauthorized `IdleDetector` and motion/orientation sensor access by default and allows instant revocation.
- **Guarantee**: PrivateShield **never** generates synthetic mouse/keyboard events or falsifies user presence/attendance records.

## 4. Chromium Engine Security Updates
- PrivateShield bundles a dedicated Chromium engine via Electron. Always update Electron and rebuild/reinstall PrivateShield regularly to incorporate upstream Chromium security patches.
- TLS certificate errors are never bypassed automatically.

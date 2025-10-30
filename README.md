# FocusFlow

Pomodoro focus timer with dynamic website blocking, live badge countdown, and local stats. No backend or analytics.

## Features
- Pomodoro timer using `chrome.alarms`
- Dynamic blocking with `chrome.declarativeNetRequest`
- Blocklist or Whitelist mode
- Auto-start short/long breaks (configurable)
- Local stats via `chrome.storage.sync`
- Action badge shows remaining minutes
- Options page for blocklist, mode, and defaults
- Keyboard shortcuts and action context menu

## Install locally
1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Click “Load unpacked” and choose the `focusflow` folder.

## Build/Package
- No build step. To publish, zip the contents of `focusflow/` with `manifest.json` at the root of the zip.

## Privacy
See `PRIVACY.md` or hostable page at `docs/privacy.html` (use GitHub Pages to publish it and paste that URL in the store listing).

## Publishing
1. Bump the version in `manifest.json`.
2. Zip the contents of `focusflow/`.
3. Upload in the Chrome Web Store Developer Dashboard, add listing details and screenshots, and submit.

## License
Proprietary — choose a license before publishing publicly.


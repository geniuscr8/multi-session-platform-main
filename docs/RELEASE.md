# Release guide

## Building installers

Requirements (desktop host or CI): Node from `.nvmrc`, `npm ci`, and the
platform toolchains for your target (NSIS for Windows is bundled/downloaded by
electron-builder; macOS signing/notarization needs an Apple developer
identity; Linux AppImage needs FUSE tooling on some distros).

```bash
npm run build:win   # Windows NSIS installer -> release/
```

macOS/Linux equivalents: `npx electron-builder --mac --publish never` /
`npx electron-builder --linux --publish never` after `npm run build`.

## Clean-profile checklist

- [ ] Install on a clean standard-user profile (no admin prompt).
- [ ] First run shows the setup screen.
- [ ] Add a synthetic account, sign in, restart — session persists.
- [ ] Uninstall with data kept (default): reinstall finds existing data.
- [ ] Uninstall choosing "delete data": data directory is gone.
- [ ] Installer size under 120 MB.
- [ ] Packaged binary fuse check passes (Phase 20 values).

## Signing status

Builds are currently **unsigned**. Windows SmartScreen will warn
("More info → Run anyway"); macOS Gatekeeper will warn similarly. This is
documented in SECURITY.md until signing is added. Integrity of downloads
relies on HTTPS + GitHub Release SHA-512 metadata (electron-updater) until
code signing exists (`win.verifyUpdateCodeSignature` stays off).

## Never

- Never instruct users to disable Windows security features globally.
- Never ship a build whose `npm run build` checks (CSP/webprefs) fail.

# Security

Multi-Session Platform is a **session keeper, not a session maker**: you sign
in normally inside each account window, and the app retains only the browser
state the site itself issues. It never forges, copies, injects, or bypasses
cookies or credentials, has no automated login/CAPTCHA/MFA handling, and
performs no attempt to defeat site security controls.

## Posture

- **Process isolation:** the main process is privileged; the preload bridge
  exposes only named, typed operations; the renderer is untrusted and account
  web content is hostile third-party content with no preload and no IPC.
- **Window settings everywhere:** `contextIsolation`, `nodeIntegration: false`,
  `sandbox`, `webSecurity`, `webviewTag: false`.
- **Session policy (SEC-11):** permissions denied, downloads cancelled,
  certificate errors never overridden, account navigation limited to http(s),
  popups routed to same-partition children or the system browser.
- **At rest:** sensitive stores are AES-256-GCM encrypted under keys derived
  from a random root key (ARK) wrapped by an Argon2id-derived key. There is
  no password verifier separate from the wrapped key, and no password
  recovery by design.
- **No telemetry, no inbound connections, no local HTTP server.** Network
  traffic is limited to sites you open, favicon fetches for opened sites,
  optional ad-block list downloads you enable, and update checks.
- **Production hardening:** strict CSP (no `unsafe-eval`), DevTools blocked in
  packaged builds, Electron fuses applied at packaging, no source maps.

## Guarantees

- One account ID maps to one persistent, isolated browser partition.
- The app never reads, exports, copies, displays, or logs cookies, tokens,
  passwords, session identifiers, or authorization headers.
- Plaintext at rest is limited to the inventory below; everything else is
  encrypted or opaque (random partition-key filenames).
- Corrupt data is never silently reset: it is renamed, backed up through
  `.bak` generations, and surfaced through recovery modes.

## Non-guarantees (read these)

- **Local-user boundary:** any program running as your OS user can read the
  partitions directory and live process memory. The master password protects
  stored data and key material; it does **not** protect live site sessions
  from other software running as you.
- Forgotten master password = unrecoverable stored data.
- Deletion is not forensic erasure: OS journaling, SSDs, and shadow copies may
  retain remnants.
- Health checks are a best-effort signal, not proof of account validity.

## Plaintext inventory (§6.1)

| File | Reveals | Why plaintext |
|---|---|---|
| `master.keyhdr` | KDF parameters, wrapped key, failure counters | Needed before unlock; holds no usable keys |
| `security-events.json` | Event types + timestamps only | Needed before unlock; imported into the encrypted audit after unlock |
| `.lock` | PID + start time | Crash detection |
| `Backups/manifest.json` | Backup names, times, sizes, checksums | List backups while locked; no labels/IDs/counts |
| `logs/main.log` | Scopes, timings, error codes, 8-char partition-key prefixes | Diagnostics; never secrets |
| `Partitions/<key>/` | Sizes/count of opaque folders | Browser data; protected by the OS, treat like a password |
| `favicons/<key>.<ext>` | Icons of opened sites | Disable with `faviconsEnabled: false` |

## Recommendations

- Enable full-disk encryption: BitLocker (Windows), FileVault (macOS), or LUKS
  (Linux) on the drive holding the app data directory.
- Keep the data directory out of sync folders (OneDrive, cloud drives).

## Reporting

Report security issues privately through the repository's GitHub Security
Advisories (or issues if advisories are unavailable) at
https://github.com/geniuscr8/multi-session-platform — please do not include
real credentials, cookies, or session data in reports.

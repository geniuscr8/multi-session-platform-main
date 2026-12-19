# Support

## Where your data lives

The app data directory is Electron's `userData` plus `multi-session-app`:

| OS | Path |
|---|---|
| Windows | `%APPDATA%\multi-session-app` |
| macOS | `~/Library/Application Support/multi-session-app` |
| Linux | `~/.config/multi-session-app` |

Inside: encrypted stores (`*.enc`), `master.keyhdr`, `audit/`,
`Partitions/<random-key>/` (treat like a password), `Backups/`, `logs/`.
See the plaintext inventory in `SECURITY.md`.

## Collecting a diagnostics report

Open **Diagnostics**, then **Copy report**. The report contains counts,
versions, memory, and statuses only — no account labels, IDs, URLs, emails,
partition keys, or cookies. Paste it into a bug report.

## How to reset (partial)

Open the **Recovery Center**: per-store repair runs self-healing; reset
requires typing `RESET <STORE>` and first writes a verified backup.
Whole-app wipe lives in Settings → Danger zone (logs are kept).

## How to roll back

Recovery Center → Rollback lists pre-restore/pre-update backups. Rolling
back writes a `pre-rollback` backup first, then restores. You will need to
sign in again in restored accounts (sessions are never backed up).

## Common questions

**I forgot my master password.** There is no recovery, by design. Stored
data encrypted under it cannot be recovered. Wipe and start over, or restore
a manual export if you kept its password.

**A site logs me out every day.** The site expires its own sessions; the app
cannot extend them. The health dot shows "expired" — sign in again in that
account window. Some sites expire faster in embedded windows.

**The app won't start.** Check Diagnostics/Storage from a fresh launch; if a
store is corrupt the app enters recovery instead of resetting. Export
`logs/main.log` (redacted by design) with a bug report.

**Why do I need to sign in again after restoring a backup?** Backups contain
account metadata only — browser partitions (which hold site sessions) are
never backed up, because restored sessions are rejected or flagged by sites.

**A site refuses to load / shows "unsupported browser".** Try the account's
user-agent presets in Account settings. If the site deliberately refuses
embedded browsers, use "Open in system browser" from the card menu.

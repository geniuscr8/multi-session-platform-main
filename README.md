# Multi-Session Platform

A local-first, cross-platform (Windows / macOS / Linux) Electron desktop app
that keeps isolated, persistent browser sessions for your own accounts.
**A session keeper, not a session maker:** you sign in normally in each
account window; the app never reads, copies, or forges cookies or credentials.

Personal use, non-commercial. Implementation follows the v3.1 master plan
(owner amendments 2026-12-09: cross-platform target; Phases 16–18
resequenced to after Phase 8 — see `docs/DECISIONS.md`).

## Status

Phases 1–34 are implemented (core M0–M3, Extended M4–M6, Ship packaging/
update/maintenance config). Desktop acceptance runs — the Phase 8 M1
isolation matrix, packaged-installer verification, and the v1.0.0 tag —
remain pending a run on a real Windows/macOS/Linux machine.

## Dashboard

The dashboard is the app's home window: a persistent left sidebar (primary
navigation plus groups, workspaces, and templates), a top bar with global
search and the single primary "Add account" action, and a scrollable content
area.

- **Overview band** — account, open-session, pinned, and group counts next to
  a session-health donut and accounts-by-group bars.
- **Accounts** — cards (or rows) per saved account: open the isolated
  session, pin, reorder by drag, clear the saved session, copy the email,
  check health, or open the site in your system browser. Multi-select with
  Ctrl/Shift-click, then open all or save the selection as a template.
- **Sections** — Recovery, Audit log, Storage, Diagnostics, and Settings are
  full pages reachable from the sidebar; the current section stays
  highlighted.
- **Keyboard** — `Ctrl+K` command palette, `Ctrl+N` add account, `Ctrl+F`
  search, `Ctrl+A` select all visible, `Esc` clear selection.
- Themes: dark (default), light, and high-contrast; reduced-motion and font
  size settings are respected.

## Development

```sh
npm install
npm run dev        # Electron app with hot reload
npm run dev:web    # renderer only, in a browser
npm test           # vitest (unit + integration)
npm run typecheck  # tsc for main/preload and renderer
npm run lint       # eslint
npm run build      # electron-vite build + CSP/prefs checks
```

## Development hosts

Authoring can happen anywhere. Running `dev`, e2e (Playwright-Electron),
and packaging require a real Windows, macOS, or Linux desktop (or CI
runners for those OSes). Node major is pinned in `.nvmrc` (D-01).

## Documentation

- `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/QUIRKS.md`,
  `docs/DECISIONS.md`, `docs/CHANGELOG.md`
- `docs/RELEASE.md` (packaging), `docs/MAINTENANCE.md`, `docs/SUPPORT.md`

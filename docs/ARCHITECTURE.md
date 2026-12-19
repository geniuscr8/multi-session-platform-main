# Architecture

Main (Node) owns storage, crypto, windows, IPC, and updates.
Preload exposes a narrow typed API per window.
Renderer (Preact) is UI only.
Shared holds types, the IPC contract, error codes, and validators.
Platform adapters in main isolate Electron and Node APIs for testing.

Target: cross-platform Electron desktop (Windows / macOS / Linux).
Per-OS paths use Electron `userData`; no OS-specific path is hardcoded
outside `src/main/platform/` and `src/main/system/paths.ts`.

## Limits

Measured values are filled in on desktop hardware during the Phase 8
acceptance run (NOT RUN on the Android authoring host):

- Base RAM (dashboard only): _not yet measured_ (budget < 250 MB)
- Per-session RAM: _not yet measured_ (budget < 350 MB)
- Cold start: _not yet measured_ (budget < 4 s)
- Warm start: _not yet measured_ (budget < 2 s)
- Recommended maximum concurrent sessions: determined after measurement.

Known risk: OneDrive (or any sync client) syncing the app data directory
can corrupt stores under concurrent writes; keep the data directory out
of sync folders.

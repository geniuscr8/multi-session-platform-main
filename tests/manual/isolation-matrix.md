# Manual isolation matrix (plan Phase 8)

Run on a real Windows/macOS/Linux desktop. Record results in CHANGELOG.
Use synthetic or non-sensitive accounts only (D-07 applies until Phase 17).

## Setup

- Fresh profile (delete the app data directory).
- Fixture site or two real sites of each kind.
- 15 accounts across 8+ sites.

## Pairs on the same site

For each site S: sign in as user A in account 1, user B in account 2.

| Site | Account A shows | Account B shows | No cross-over | Restart persists A | Restart persists B |
|---|---|---|---|---|---|
|  |  |  |  |  |  |

## Single accounts on major sites

| Site | Sign-in works | Reopens still signed in | Quirks noted |
|---|---|---|---|
|  |  |  |  |

## Strict-cookie site

| Site | Symptom | Workaround | Status |
|---|---|---|---|
|  |  |  |  |

## Resource measurements

- Hardware: <CPU / RAM / OS / build>
- Dashboard with no sessions: ____ MB (limit 250 MB)
- Per session (median of 5): ____ MB (limit 350 MB)
- Cold start (median of 5): ____ s (limit 4 s)
- Warm start (median of 5): ____ s (limit 2 s)

## Robustness

| Case | Expected | Result |
|---|---|---|
| Kill app with a window open → restart | no crash |  |
| Delete `accounts.json` while running | next write recreates it |  |
| Rename a partition folder → open | session lost, no crash |  |

## Acceptance

- [ ] 15 accounts, 8+ sites, persistence across restart
- [ ] No account signed out or shows another account's data
- [ ] RAM and startup thresholds met on named hardware
- [ ] Isolation integration test passes (`tests/integration/isolation.test.ts`, desktop)
- [ ] Kill-during-session and deleted-config cases do not crash

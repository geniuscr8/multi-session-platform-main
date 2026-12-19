# Decisions

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-01 | Node **26** (current Active/Latest LTS major; pin in `.nvmrc`) | Verified 2026-12-09 against nodejs.org release list: v26.15.0 (2026-12-07) is Latest LTS; v24/v22 also LTS; v20 EOL Mar 2026. Exact patch pin is rechecked at Phase 2 for Electron/toolchain compatibility; never track `latest`/`current`. | Resolved (Phase 1) |
| D-02 | Emails in encrypted accounts store; keytar removed | Fewer native modules; simpler wipe. Verification 2026-12-09: npm `keytar` v7.9.0, last modified 2025-07-30, no registry `deprecated` flag — i.e. not formally deprecated, but an old native dependency whose cost/benefit fails best-practice review. | Approved |
| D-03 | Argon2id via `hash-wasm` (provisional) | Avoid native rebuild failures on clean machines. Benchmark vs native `argon2` on minimum hardware at Phase 16 (resequenced: after Phase 8); switch only on recorded evidence. | Provisional — benchmark at Phase 16 |
| D-04 | Random opaque partition keys | Keep identity out of plaintext names | Adopted |
| D-05 | No streaming backups; 64 MB cap, in-memory | Authenticate before parsing (AES-GCM) | Adopted |
| D-06 | Segmented audit log | Avoid whole-file rewrites | Adopted |
| D-07 | Real data only after (resequenced) Phase 17 | Stores are plaintext in Phases 3–8. Phases 16–18 are pulled forward to immediately after Phase 8, so the M2 daily-driver trial (Phases 9–15) runs on encrypted stores. | Revised (resequenced) |
| D-08 | URL-based health checks; 240-minute default | No page scripts; fewer automated signals | Adopted |

## Platform & sequencing amendments (2026-12-09, owner-confirmed)

- **Target retargeted:** Windows-only → **cross-platform Electron desktop
  (Windows / macOS / Linux)**. `%APPDATA%` → Electron `userData` via the
  `paths.ts` platform adapter; DPAPI/BitLocker guidance → per-OS equivalents
  (DPAPI/BitLocker, Keychain/FileVault, LUKS). The local-user boundary is
  unchanged: same-user processes can read live partitions regardless of OS.
- **Resequencing:** Phases 16–18 move to immediately after Phase 8.
  New order: 1–8 → 16–18 → 9–15 → 19–20 → 21–34 (Extended gated as before).
  Phase numbers/names are retained; prerequisite text in each work order is
  updated when that phase is executed.
- **Authoring vs validation hosts:** code may be authored on any host
  (Phase 1 was authored on Android ARM64 for expediency); `dev`, Playwright
  e2e, and packaging must be validated on real Windows/macOS/Linux desktops
  or CI runners for those OSes.

## Phase 2–4 decisions (2026-12-09)

- **TypeScript pinned to 6.0.3**, not 7.x: `typescript-eslint@8.75.0`
  declares a peer range of `>=4.8.4 <6.1.0`. Revisit when typescript-eslint
  supports TypeScript 7; never force-install past a peer range.
- **ESLint flat config** (`eslint.config.mjs`) supersedes the §13
  `.eslintrc.cjs` placeholder: ESLint 10 no longer supports eslintrc.
  Same rules as the plan (type-checked recommended set, `no-explicit-any`,
  `no-floating-promises`, `consistent-type-imports`, `no-restricted-imports`
  architecture boundaries).
- **Authoring-host verification note:** the Android host cannot run
  Electron, and native Node bindings cannot be loaded from the `noexec`
  shared-storage workspace. Typecheck, lint, unit/integration tests, and
  `electron-vite build` are therefore executed in an internal-storage
  sandbox copy; Playwright e2e and packaging remain desktop/CI gates.
- **Phase 2–4 committed together** (continuous-execution mode, no
  per-phase stops), each phase's gates reported individually.

## Web companion amendment (2026-12-11, owner-directed)

- A **web companion target** is built before further platform-specific
  (Electron shell) phases: the same dashboard renderer runs in the
  browser via a plain-Vite build (`npm run dev:web`, `build:web`) with
  an in-browser `Api` adapter (`src/renderer/web/api.ts`) persisting to
  `localStorage` and reusing main-process validation.
- Honest boundary: browsers cannot provide isolated persistent
  partitions or embedded third-party sessions, so Electron-only
  operations (open session window, session clear/close, real
  lock/unlock) return `FEATURE_NOT_READY` on web. The Electron desktop
  app remains the target for real sessions.
- Planned cleanup: move `validation.ts`/`partitions.ts` into
  `src/shared/` so web and main share one implementation without the
  renderer importing from `src/main/`.

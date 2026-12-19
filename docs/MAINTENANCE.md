# Maintenance

A dated cadence is the difference between a maintained app and an abandoned
one. Every maintenance PR updates `docs/CHANGELOG.md` and passes CI.

## Monthly

- `npm outdated` and review the list.
- Check Electron and Node support status (`.nvmrc` major, pinned Electron).
- Patch Electron security releases immediately; take minor Electron versions
  within 30 days.
- Run `npm audit --omit=dev --audit-level=high` and triage findings.

## Quarterly

- Refresh UA presets: run `node scripts/refresh-ua.mjs`, review the diff,
  update `src/main/features/userAgent.ts`, commit separately.
- Review `healthTable.ts` login patterns against supported sites.
- Review ad-block list health (EasyList/EasyPrivacy reachability, cache age).
- Review `docs/QUIRKS.md` entries: still accurate? resolved?
- Re-read the plaintext-arity inventory in `SECURITY.md` (§6.1) against code.

## Annually

- Review the threat model (§10C of the plan) and audit retention defaults.
- Review Extended milestones against actual usage; drop via explicit scope
  decision recorded in CHANGELOG/ARCHITECTURE/DECISIONS.
- Revisit open D-decisions in `docs/DECISIONS.md`.

## Site breakage triage

Use the template at the top of `docs/QUIRKS.md`: site, symptom,
reproduction, workaround, status. Sites that deliberately refuse embedded
browsers are documented, not evaded — offer "Open in system browser".

## Dependency updates

Dependabot opens weekly PRs (`.github/dependabot.yml`): minor/patch grouped,
majors separate. Merge only after CI passes. Major Electron/Node bumps are
dedicated PRs with the full gate suite plus a packaged-build smoke test.

## Archive policy

Keep the last 10 GitHub releases; never remove the current or previous
release. Installer artifacts from older releases stay downloadable for
rollback installs.

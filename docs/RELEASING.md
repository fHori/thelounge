# Releasing

Releases are automated by `.github/workflows/cut-release.yml`, run on `master` or a [release branch](#release-branches). The workflow tests the target commit, builds multi-arch container images, bumps `package.json`, creates the git tag, publishes `ghcr.io/fhori/thelounge`, and drafts the GitHub Release notes.

Keep `master` releasable — every merge to `master` also updates the `:edge` tag.

To let people try a change before it's merged, push a `preview/<name>` branch (from `master`) and merge the change into it: each push publishes `:preview-<name>`. Releases never include it.

## Versioning

Versions follow `YEAR.FEATURE.PATCH` (tagged `vYEAR.FEATURE.PATCH`):

- **FEATURE** increments when a release adds features (`feat/`, `docker/`) or changes message storage schema: `2026.11.2` -> `2026.12.0`.
- **PATCH** increments for bug fixes, dependency bumps, and base-image updates: `2026.12.0` -> `2026.12.1`.
- **New year**: First feature release starts at `YEAR.1.0`; patches continue incrementing on their existing line.
- **Pre-releases**: Tagged as `YEAR.FEATURE.PATCH-rc.N`.

## Image tags (`ghcr.io/fhori/thelounge`)

| Tag                      | Meaning                           | Updates                             |
| ------------------------ | --------------------------------- | ----------------------------------- |
| `latest`                 | Latest stable release             | Moves on the newest stable release  |
| `2026.11`                | Latest patch on that feature line | Moves within that feature release   |
| `2026.11.0`              | Exact pinned release              | Immutable                           |
| `next`                   | Latest release candidate          | Moves on the newest pre-release     |
| `edge`                   | Latest commit on `master`         | Moves on every merge to `master`    |
| `sha-abc1234`            | Specific commit build             | Immutable                           |
| `preview-<name>`         | Latest commit on `preview/<name>` | Moves on every merge to that branch |
| `preview-<name>-abc1234` | Specific preview build            | Immutable                           |

## Cutting a release

In GitHub: **Actions → Release → Run workflow** on `master`:

- **`bump`** (`auto` | `feature` | `patch`): `auto` inspects merged PRs/branches since the last tag to pick `feature` vs. `patch`.
- **`version`**: Explicit version string overriding `bump`.
- **`prerelease`**: Publishes an `-rc.N` build without moving `:latest`. `:next` moves to it if no newer version exists.
- **`dry_run`**: Runs tests, builds images, and previews release notes in the workflow summary without pushing or publishing.

## Release branches

A `release/YEAR.FEATURE` branch holds one feature line, so it can get fixes without the newer changes on `master`. Create it when it's needed. The workflow runs from the branch's own copy of the scripts, and never moves `:edge`.

### Hotfixes

To patch `2026.14.1` while `master` already has changes for the next feature release:

1. Create the branch from the line's newest tag, unless it exists: `git push origin 'v2026.14.1^{commit}:refs/heads/release/2026.14'`.
2. Merge the fix to `master`, then cherry-pick it (`git cherry-pick -x`) onto a branch off `release/2026.14` and open a pull request against `release/2026.14`. If it doesn't apply, write the fix for the release branch and port it to `master` separately.
3. Run the Release workflow on `release/2026.14` with an explicit `version`, here `2026.14.2`.

The hotfix moves `:2026.14`, and also `:latest` unless a newer stable release exists. Release candidates don't count, so a hotfix during the `2027.1.0` candidates still moves `:latest`.

### Release candidates

Candidates can be cut from `master`, which then takes only fixes until the final release. To keep merging features instead, create `release/2027.1` from `master` before the first candidate, and cut the candidates and `2027.1.0` from that branch with an explicit `version`. Fixes go to `master` first and are cherry-picked as above.

## Release notes grouping

Release notes group merged pull requests by the source branch prefix:

| Section      | Branch prefixes                                          |
| ------------ | -------------------------------------------------------- |
| Features     | `feat/`, `docker/`                                       |
| Fixes        | `fix/`, `hotfix/`                                        |
| Performance  | `perf/`                                                  |
| Storage      | `storage/`, `sqlite/`                                    |
| Security     | `security/`                                              |
| Dependencies | `dependabot/`, `deps/`                                   |
| Maintenance  | `chore/`, `ci/`, `build/`, `refactor/`, `docs/`, `test/` |

Preview notes locally before cutting a release:

```sh
node scripts/release/notes.mjs --from v2026.11.0 --to origin/master --version 2026.11.1
```

## Automation & recovery

- **Scheduled updates**: Dependabot runs weekly for npm/Actions/base-image PRs, and `.github/workflows/refresh.yml` cuts a patch release if `node:22-bookworm-slim` publishes a new digest.
- **Failed workflow run**: Use **Re-run failed jobs** (steps are idempotent). If a tag was pushed without a GitHub Release, re-run the workflow with `version` set to that tag.
- **Rollback**: Re-point `:latest` to the previous image with `docker buildx imagetools create` and delete or pre-release the broken GitHub tag. Never reuse a published version number.

# Continuous delivery

## Release channels

Everything merged to `main` is **nightly**; **stable** is a manual release of `main`: run `stable.yml` with a version.

Two vocabularies, never mixed: the **channel** (`nightly`, `stable`) names a build and tags its images, releases and updater
manifests; the **environment** (`staging`, `prod`) names where it runs and names the SOPS files, the age keys
(`SOPS_AGE_KEY_STAGING`, `SOPS_AGE_KEY_PRODUCTION`), the OpenTofu environments and the GitHub environments. Nightly runs
against staging and stable against prod. Names fixed by third parties stay as they are: the Google Play `beta` and
`production` tracks.

Delivery is split by trigger, so each run only contains what applies to it:

| Workflow                 | Trigger                                                                                | Does                                                                                                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`                 | pull request, push to `main`                                                           | checks (type-check, build, tests of the affected packages, script tests) and failure reporting                                                                      |
| `nightly.yml`            | push to `main` (parallel with `ci.yml`)                                                | image and app builds alongside `ci.yml`, then tags, staging promotion and nightly apps once `ci.yml` passes                                                         |
| `stable.yml`             | manual (`workflow_dispatch`, input `version`), on `main`                               | `preflight` (production settings), `verify` (the commit's CI verdict and images), `release` (version commit and tag), `promote` (image retag), `apps` (stable apps) |
| `images.yml`             | called by `nightly.yml`, with the plan of `plan-images`                                | image builds, pushed by digest without a tag; a separate file so the run graph groups them                                                                          |
| `apps-plan.yml`          | called by `nightly.yml` and `stable.yml`                                               | plans the platforms and the version; `sha` selects the commit to build (default: the caller's)                                                                      |
| `apps.yml`               | called by `nightly.yml` and `stable.yml`, with that plan                               | native builds, kept as artifacts of the run                                                                                                                         |
| `apps-publish.yml`       | called by `nightly.yml` and `stable.yml`, with that plan                               | GitHub release, updater mirror, Google Play, from the artifacts of the same run                                                                                     |
| `infra.yml`              | pull request / push to `main` touching `infra/cloud/**` or the Lambda sources, manual  | OpenTofu `fmt`, `validate`, `plan` and `apply` of the webhook edge ([Infrastructure (OpenTofu)](#infrastructure-opentofu))                                          |
| `grafana-dashboards.yml` | push to `main` / pull request touching the dashboards or `infra/cloud/grafana`, manual | OpenTofu `plan` (and `apply` outside pull requests) of the Grafana dashboards ([Grafana dashboards](#grafana-dashboards-opentofu))                                  |
| `ci-telemetry.yml`       | after the workflows it lists, manual                                                   | exports the run to OpenTelemetry ([CI/CD telemetry](#cicd-telemetry))                                                                                               |
| `prune-caches.yml`       | after each `nightly.yml` run on `main`, manual                                         | deletes the Actions caches that newer ones replaced ([Build cost](#build-cost-runner-minutes))                                                                      |
| `fix-ci.yml`             | after a failed `ci.yml` run on `main`, manual                                          | repeats the jobs that failed before their check ran, and opens a pull request with a fix for the others ([guide](ai-workflows.md))                                  |

`ci.yml` runs the `.github/actions/detect` composite action (what is affected, for which variants) and calls
`checks.yml` (the checks: build, Android build, native tests, script tests, type-check, tests and browser scenarios), whose
`Passed` job is the verdict of the whole set. `nightly.yml` runs alongside `ci.yml` on `main` pushes: it runs `detect`
against the last successful nightly run, builds the Docker images through `images.yml`, and waits for `ci.yml`
(stopping image builds as soon as any CI job fails). Manual dispatches of `nightly.yml` call `checks.yml` directly.

Independent steps inside a job run concurrently: `parallel` for a self-contained group, `background` with `wait`/`wait-all` when a
chain has to overlap others. Outputs and environment changes of a background step (the SOPS secrets included) exist only after the
wait, and composite actions cannot use these keywords internally, though a whole one can run in the background. Never run two local
composite actions that use the same third-party action at the same time: each downloads it when it starts, and the downloads collide.
Branding stays after the wait, because a variant reads it from the database whose address is one of those secrets.

`nightly.yml` publishes only if `ci.yml` passes:

| Channel | Trigger                                         | Images                                                                        | Apps                                                      | Google Play        |
| ------- | ----------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------ |
| nightly | push to `main`, after CI                        | `nightly` and `sha-<commit>`                                                  | per-build `r<rev>` prerelease, version `0.0.0-<rev>`      | `beta` track       |
| stable  | `stable.yml` run on `main` with `version=X.Y.Z` | the commit's `sha-<commit>` images retagged `stable` and `X.Y.Z` (no rebuild) | immutable `vX.Y.Z` release, built from the release commit | `production` track |

There is no `latest` tag. Library packages never become container targets. No workflow
deploys containers to a server or runs database migrations: production migrations run on the
server through the `migrate` service in `compose.production.yaml` (see
[Migrations on deploy](#migrations-on-deploy)).

Releasing: merge to `main` and wait for the `ci.yml` and `nightly.yml` runs of the commit (which run the integration and E2E tests and
publish the `sha-<commit>` images) to finish, then run, on the `main` branch:

```sh
gh workflow run stable.yml --ref main -f version=X.Y.Z
```

The run is five jobs:

1. `preflight` checks what would otherwise fail only after the tag exists: `VITE_API_URL` and `VITE_APP_URL` of
   `.github/vars/prod.env` are HTTPS production URLs, and the Android signing key matches the published builds.
2. `verify` refuses to start unless it runs on `main`, `X.Y.Z` is a plain version, `vX.Y.Z` does not exist yet and every
   `sha-<current main commit>` image exists. It also requires the `CI / Passed` job of that commit's `ci.yml` run to have succeeded,
   because the image tags alone prove nothing; the tests do not run again. It never waits: the CI and nightly runs must already be done.
3. `release` runs `.github/scripts/set-version.py` (the frontend `package.json`, the root one when it declares a `version`, the Tauri config, the app crates and
   their `Cargo.lock` entries), commits `chore(release): vX.Y.Z [skip ci]`, tags it `vX.Y.Z` and pushes `main` and the tag in one
   atomic push. If `main` moved meanwhile the push fails and nothing is published. This is the point of no return.
4. `promote` retags the verified images `stable` and `X.Y.Z` (no rebuild; the release commit only changes versions) and never
   overwrites a version that already points at another build.
5. `apps-plan`, `apps`, `apps-publish` call `apps-plan.yml`, `apps.yml`, `apps-publish.yml` for the stable channel with the release commit's `sha`: native apps with the final version, the
   immutable GitHub release, the updater mirror and the Google Play `production` upload.

The version is chosen only here: the version files hold the **last released** version and nightlies ignore it.

### API URL per environment

The web image does not inline the API URL: the frontend reads `window.__APP_CONFIG__` from `/config.js`
(`frontend/src/lib/runtime-config.ts`), a plain file of constants (`apiUrl`, optional `cdnUrl`) that every deployment
provides, and falls back to the build-time `VITE_API_URL` / `VITE_CDN_URL`. The image ships an empty
`frontend/public/config.js`; without a value in production the app throws `apiUrl is not configured` instead of calling
`localhost`. `frontend/sws.toml` serves `/config.js` with `Cache-Control: no-cache` (scripts are otherwise cached for a
year), so a changed file takes effect on the next page load.

- **Kubernetes:** each overlay has a `config.js` turned into the `ts-monorepo-frontend-config` ConfigMap by Kustomize (the name
  carries a content hash, so editing it rolls the frontend pods) and mounted at `/public/config.js`.
- **Compose:** `compose.production.yaml` bind-mounts `infra/compose/frontend-config.js` (a sample; set your API URL).
- On any other platform mount the environment's file at the same path.

The same image therefore serves nightly and stable against different backends and stable still only retags. Native apps
cannot read a server file: `apps.yml` keeps inlining `VITE_API_URL`/`VITE_CDN_URL` and needs a build per environment.
A new key goes in `AppConfig` (`runtime-config.ts`) and in each environment's `config.js`.

## Migrations on deploy

`compose.production.yaml` defines a one-shot `migrate` service that uses the
backend image and runs `bun run migrate:deploy` from `packages/sql`. The `api` and
`worker` services depend on it with `service_completed_successfully`, so they
start only after migrations succeed; a failed migration aborts `docker compose up`
and keeps the previous containers running. The command is whatever the SQL
package's `migrate:deploy` script does, so the compose file does not depend on a
specific migration tool. Two settings select every image: `IMAGE_REPOSITORY` (`<registry>/<owner>/<repository>`, default
`ghcr.io/hyoretsu/ts-monorepo`; the service name is appended as `_backend`, `_worker` or `_frontend`) and `IMAGE_TAG` (`stable` by
default, `nightly` for main builds, or a fixed `X.Y.Z` / `sha-<commit>`). `BACKEND_IMAGE`, `WORKER_IMAGE` and `FRONTEND_IMAGE`
override one service: use them to pin images by digest for real deploys. Set them in the shell or in `.env`. Deploy with
`docker compose -f compose.production.yaml pull && docker compose -f compose.production.yaml up -d`.

Migrations run before the new API starts, so the previous version briefly serves
traffic against the new schema: keep migrations backward compatible (expand, then
contract in a later release).

### Container hardening

The images run as user 1000 (`USER 1000:1000`, application files owned by root). `compose.production.yaml` and the Kubernetes
manifests also run every container, migrations included, without capabilities or privilege escalation and on a read-only root
filesystem where only `/tmp` is writable (the web container has no writable path in Kubernetes). Code that must write elsewhere needs its own volume or
`emptyDir`, owned by user 1000. The web container receives no `env_file` or Secret: everything it holds is public.

## CI gate and images

Every main push runs CI on the affected packages: type-check, build, integration and E2E tests, browser scenarios and script tests.
The stable workflow runs no tests, it requires that verdict. Backend and frontend are not built a second time by CI there, because
their image builds compile them. `.github/actions/detect` computes the affected packages once, against the last successful `nightly.yml` run, and
both CI and the image plan use that result. It installs no dependencies: `scripts/affected-packages.ts` fetches Turbo alone, at the
version locked in `bun.lock`.

The images build while CI runs and are pushed by digest, without a tag. Only when CI passed and every image was built does the
`tag-images` job name them all (`.github/scripts/tag-images.sh`); any failure publishes nothing and leaves only untagged versions
in the registry. When CI fails, `cancel-images` stops the image builds still running, while every check finishes, so one run shows all
the failures. Do not prune untagged versions blindly: the per-platform manifests of tagged images are untagged too.

The native apps also build while CI runs: `apps-plan` and `apps` need only `detect`, and `apps-publish` waits for both CI and the
builds, so nothing is released from a commit that failed. When a CI job fails, `cancel-apps` stops every platform still building,
each through its own concurrency group.

When a check fails in `ci.yml`, `.github/actions/report-failures` writes a report to the run summary and
to the `ci-failures` artifact: each failed job, the relevant part of its log and the command that repeats it. The command comes from the
names of the job and its step (`scripts/testing/ci-failures.ts`), so rename them there too. On `main`, `fix-ci.yml` then
opens a pull request with a fix, once its credentials exist ([guide](ai-workflows.md#fixing-failed-ci-runs)). Image build failures in `nightly.yml` write their own failure report without triggering `fix-ci.yml`.

Backend changes select API and worker; frontend changes select the web image. Turbo detects
transitive dependents. Manual dispatch (`nightly.yml`, published only if CI passes) selects `all`, `backend`, `worker` or
`frontend`. Builds run in parallel (maximum six), with separate layer caches per service/variant.
Images are built for `linux/amd64` and `linux/arm64` in one job, with arm64 emulated by QEMU (slower; no native runner). Built images receive `nightly` and the full `sha-<commit>` tag. Services CI found unaffected are not
rebuilt: the current `nightly` image is also tagged `sha-<commit>`, so every commit that passed main
has a complete image set and a tag can promote it.

Workflow concurrency serializes publications per ref, without canceling a
partially published run (that would leave `nightly` and the registry cache half
updated). Pushes that arrive meanwhile wait in the same group; intermediate pending runs are
replaced, so CI diffs against the last successful push run instead of the previous push and no
replaced commit's changes are skipped. Image digests are in the job summary (see the publication
summary), not by tag.

## App builds and releases

Set `VITE_API_URL` and `VITE_APP_URL` to HTTPS production URLs in `.github/vars/<environment>.env` (see below). `VITE_CDN_URL` (the media CDN base URL, which enables `cdnSrcSet` image variants) is a repository variable written by the bootstrap ([Public files](#public-files-bucket-and-cdn)). They reach the native builds and Turbo's frontend build cache key; the web image is built with `VITE_APP_URL` only and gets its API and CDN URLs from `/config.js` ([API URL per environment](#api-url-per-environment)).
`DATABASE_URL` is only needed with template variants, whose branding is read from the database: the GitHub Actions secret `DATABASE_URL` for `checks.yml` (pull requests run no SOPS step; `ci.yml` and `nightly.yml` pass it on explicitly), the same key in `.github/secrets/staging.enc.yaml` for the `nightly.yml` image builds. Dependency install
uses the root `packageManager` Bun version and `--frozen-lockfile --ignore-scripts`;
the explicit build generates contracts. Docker stages use that same Bun version.
Rust compiler is pinned in `apps.yml`; update deliberately with Cargo.lock.
Third-party workflow actions are pinned to commit SHAs with version comments. The only exception is the owner's own
`hyoretsu/gh-actions`, which follows `main` on purpose so shared fixes arrive without a commit here.

### Per-environment variables

Non-secret settings live in committed dotenv files, one per environment: `.github/vars/staging.env` (nightly channel) and
`.github/vars/prod.env` (stable channel). They are reviewable and may differ per channel, which repository variables could not
(nightly and stable apps need different `VITE_API_URL`s). The `sops-env` action runs `.github/scripts/load-vars.py` first, exporting
every non-empty `KEY=value` (comments and blank lines allowed, an empty value means unset), then decrypts
`.github/secrets/<environment>.enc.yaml`, so a SOPS secret wins on a clash. Jobs read the values from the environment after the
`sops-env` step; the file is never printed beyond the key names.

| Key                                          | Used by                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `VITE_API_URL`, `VITE_APP_URL`               | native builds (`validate-build-urls.py` requires HTTPS); the web image only takes `VITE_APP_URL` |
| `TAURI_UPDATER_PUBKEY`                       | desktop in-app updates                                                                           |
| `S3_PREFIX`                                  | updater mirror (`publish-updater-cdn.py`), optional folder                                       |
| `APPLE_DEVELOPMENT_TEAM`                     | iOS signing (with the `IOS_*` secrets)                                                           |
| `GRAFANA_URL`, `GRAFANA_FOLDER_UID`          | `grafana-dashboards.yml` (staging file)                                                          |
| `OTEL_EXPORTER_OTLP_ENDPOINT` (staging only) | `ci-telemetry.yml`; headers are the optional secret `OTEL_EXPORTER_OTLP_HEADERS`                 |
| `ALARM_TOPIC_ARNS`                           | `infra.yml`: SNS topics of the webhook alarms, a JSON list; empty notifies nobody                |
| `AI_MODEL`, `AI_EFFORT` (staging only)       | every workflow that runs an agent ([guide](ai-workflows.md))                                     |
| `NIGHTLY_APP_PLATFORMS` (staging only)       | nightly platforms; unset builds `windows,linux,android`                                          |

The remaining repository variables are written by `infra/cloud/bootstrap`: `INFRA_ROLE_ARN`, `AWS_REGION`, `R2_ENDPOINT` and
`TOFU_STATE_BUCKET` (created or already known by OpenTofu, so a file would be a second copy), plus the public files bucket's `S3_BUCKET`, `S3_ENDPOINT` and
`VITE_CDN_URL` (read by `apps.yml` as `vars.*`, never from the files above); `VARIANTS` is the only one set by hand, because
`ci.yml` also reads it outside any environment. The `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` secrets are bootstrap-written
GitHub secrets as well, not part of `.github/secrets/*.enc.yaml`.

- **Nightly apps** build on a main push that affected the frontend, and publish once CI passes. By default only
  Windows, Linux and Android build, because macOS and iOS runners cost ten times a Linux one; set
  `NIGHTLY_APP_PLATFORMS` in `.github/vars/staging.env` (for example `all`, or `windows,linux,macos,android`) to
  change it. Each build publishes its own prerelease tagged `r<rev>` (where `<rev>` is the git commit count,
  `git rev-list --count HEAD`, keeping release history), and updates a barebones `nightly` prerelease with only
  `updater*.json` and `site*.json` so `releases/download/nightly/...` keeps working as a GitHub fallback alongside
  the CDN. Versions are `0.0.0-<rev>`, injected into the Tauri config overlay at build time; the file itself is untouched.
- **Stable apps** build Windows (cross-compiled on Linux), Linux, macOS, Android and iOS in
  parallel (maximum five) from the release commit of `stable.yml`. `X.Y.Z` must equal the native version in
  the Tauri config and the existing `vX.Y.Z` tag must point at the built commit (`release` guarantees both). Manual dispatch of
  `nightly.yml` can build only desktop, Android or iOS and only uploads Actions artifacts; publishing happens exclusively through
  pushes to `main` and `stable.yml`. To retry a failed stable run, re-run its failed jobs (not a new run: the tag exists, so a new
  run with the same version is refused); `promote` and the apps tolerate being repeated.

Each build uploads installers, metadata and optional store bundle to Actions
artifacts (14-day retention). One downstream job verifies every expected platform,
variant, version and source SHA, then uploads all public assets to a draft release
before publishing it. Assets include variant prefixes when configured, `builds.json` and
`SHA256SUMS`. Published stable versions cannot be overwritten. A failed draft publication can be retried by re-running the failed jobs of the same
run; builds that fail never publish a partial release.

Native desktop signing/notarization is not configured here. Windows/macOS
installers may prompt users because they are unsigned.

## In-app updates

Installed Windows, Linux (AppImage) and macOS apps update themselves through
`tauri-plugin-updater`. `DesktopUpdateBanner` (mounted in `__root.tsx`) checks on
launch and every 6 hours and offers "Update and restart"; the periodic check never
restarts on its own, so open work is not lost. Before the UI mounts, `main.tsx` awaits
`installUpdateBeforeLaunch` (`native-updater.ts`): a pending release is downloaded, installed and the
app relaunched without asking (5 s check timeout; offline or any failure just starts the app). `.deb`/`.rpm` installs use their package
manager. iOS apps cannot update themselves: Apple only allows the App Store and TestFlight, which can both do it automatically.

**Site-only updates (every platform, iOS and Google Play installs included):** when the newest build of the channel has the same
native code as the installed app, only the changed site files are downloaded, in the background and without asking, through the
local plugin `frontend/src-tauri/plugins/site-update`. They are used from the next launch, and the full updaters stay out of it.

- **Publishing:** one build per variant (`PACK_SITE`, chosen by `plan-cd.py`) packs `frontend/dist` with
  `.github/scripts/site-update.py`: `site[-<variant>]_<version>.bin` holds every file gzipped on its own, and `site[-<variant>].json`
  holds the signed payload (build number, channel, native fingerprint, and the hash, size and byte range of each file) plus the
  bundle's address. Both go to the GitHub release and the CDN (`updates[/<variant>][/nightly]/site.json`).
- **Signature:** the payload is signed with the updater key (`TAURI_SIGNING_PRIVATE_KEY`). Without `TAURI_UPDATER_PUBKEY` the
  plugin is inert, as in local builds.
- **Same native code:** the fingerprint covers the committed files of `frontend/src-tauri` and `build-native.py`, the prepared
  `tauri.conf.json` and the settings listed in `site-update.py`, ignoring version numbers. When it differs, or the channel does
  (a nightly moving to stable), the full update runs instead. Changing anything native therefore costs every user a full update.
- **Download:** files the app already has are reused, the rest is fetched by HTTP range. A server that ignores ranges sends the
  whole bundle once.
- **Rollback:** the interface confirms that it started (`confirmSiteStarted`). A site that has not done so after two launches is
  dropped for the previous one, or for the embedded one, and that build is never tried again on that install. Installing a newer app
  always discards downloaded sites.
- **Tests:** `cargo test` in `frontend/src-tauri/plugins/site-update/core` (no Tauri or system webview needed; CI runs it through
  `checks.yml` whenever the frontend is affected) and
  `scripts/tests/site-update.integration.test.ts`.

**Android:** APKs installed from GitHub releases update through the local plugin
`frontend/src-tauri/plugins/android-update`, with the same banner, when the native code changed. It reads the channel's manifest (below), picks the APK of
the device's architecture (`android-aarch64`, `android-armv7`, `android-i686`, `android-x86_64`) and offers it when its
`versionCode` is higher than the installed one, so each channel always gets its newest build. The APK is downloaded, checked
(SHA-256, package name, `versionCode`) and installed:

- **First update, or Android 11 and older:** the banner offers it and the system installer asks the user. The first time,
  Android also asks to allow installs from the app.
- **Afterwards, on Android 12+:** nobody is asked. The update is staged in the background and installed after the app has
  been in the background for about 5 minutes, because installing closes the app (`SilentInstall.kt`). If Android refuses a
  build, the banner offers that one.

Google Play installs never do this: `build-native.py` adds the install permissions (`REQUEST_INSTALL_PACKAGES`,
`UPDATE_PACKAGES_WITHOUT_USER_ACTION`) to the APKs only, and the plugin reports nothing without them. If Play re-signs the app
with its own key, switching between a Play install and a GitHub APK needs an uninstall.

One-time setup (run locally; nothing leaves the machine automatically):

1. `bunx tauri signer generate -w ~/.tauri/updater.key` creates the signing key pair.
2. Add `TAURI_SIGNING_PRIVATE_KEY` (file contents) and
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to `.github/secrets/<environment>.enc.yaml` (with `sops set`, see [the secrets guide](secrets.md#github-actions)), and `TAURI_UPDATER_PUBKEY` (the
   `.pub` contents) in `.github/vars/<environment>.env`.
3. Never lose the private key: apps signed with another key can never update and
   need a manual reinstall.

How it works: `build-native.py` adds `plugins.updater` and
`bundle.createUpdaterArtifacts` through its CI config overlay, only for desktop
platforms and only when `TAURI_UPDATER_PUBKEY` is set, so local and unsigned builds
are unchanged. `apps.yml` does not use `tauri-action`, so `prepare-release.py`
assembles the manifests itself: one `updater[-<variant>].json` per variant (an app
without variants uses `updater.json`), listing each platform's signature and
asset URL, uploaded to the release with the installers. A per-variant file name keeps
different brands apart.

The channel is compiled into the app through its updater endpoints, so each app follows its own channel:

| Build   | GitHub manifest                                      | CDN manifest                              |
| ------- | ---------------------------------------------------- | ----------------------------------------- |
| stable  | `releases/latest/download/updater[-<variant>].json`  | `updates[/<variant>]/latest.json`         |
| nightly | `releases/download/nightly/updater[-<variant>].json` | `updates[/<variant>]/nightly/latest.json` |

A stable release also replaces the nightly channel's manifests, so nightly installs update to the
stable build when it ships, whatever its number: `0.0.0-nightly.N` sorts above every earlier nightly and below any
`X.Y.Z`. From then on they run the stable build and follow the stable channel; going back to nightly means installing a
nightly again. Only the repository's latest stable release is served to stable installs, so nightlies never update them.
The two channels are built with their own API URL, so that update also changes the backend the app talks to.

**Private repositories:** installed apps cannot read GitHub releases, so the release job can mirror
payloads and manifests into the public files bucket. The bootstrap creates that bucket and writes everything the mirror
needs: the secrets `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` (a token limited to that bucket) and the repository
variables `S3_BUCKET`, `S3_ENDPOINT` and `VITE_CDN_URL` (`https://cdn.<base_domain>`; see [Public files](#public-files-bucket-and-cdn)).
Only the optional `S3_PREFIX` stays in `.github/vars/<environment>.env` (the same bucket the backend uses; the CDN serves the prefix root).
`apps.yml` reads the credentials from `secrets.*` and the rest from `vars.*`.
`publish-updater-cdn.py` uploads `updates[/<variant>][/nightly]/<version>/<payload>` and then the channel's
`latest.json` (skipping with a notice when unconfigured). Nightly payloads pile up with every main build: a lifecycle
rule of the bucket expires them after 30 days.
When `VITE_CDN_URL` is set, `build-native.py` lists the CDN manifest first and the GitHub one second;
the updater tries endpoints in order, so public repositories keep working without any bucket. The
signature protects integrity, so a public bucket is safe.

Without the CDN mirror, the repository (or the endpoint) must be reachable without authentication.
The shipped version must increase on every release: the updater only offers strictly higher versions. The generated
`frontend/src-tauri/tauri.conf.json` carries the `desktop-updater` capability
(desktop-only through `platforms`); regenerate it with `bun run variant:prepare`
in `frontend`.

## Build cost (runner minutes)

GitHub bills Linux 1x, Windows 2x and macOS 10x. To spend the least:

- **Windows is cross-compiled on Linux** (`ubuntu-latest`) with `cargo-xwin`, LLVM/lld
  and NSIS (`--runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis`).
  Only the NSIS `-setup.exe` exists: MSI needs WiX and Windows. `cargo-xwin` and the
  downloaded Windows SDK are cached; bump `CARGO_XWIN_VERSION` deliberately.
- **macOS and iOS stay on `macos-latest`.** `xtool` only builds SwiftPM iOS apps and
  neither it nor Tauri's bundler can produce a Tauri `.app`/`.dmg` or Xcode project off
  macOS, so there is no supported Linux path. Cost is limited instead by building only
  the published bundle (`--bundles dmg`), Rust/Bun caches, stable-only macOS/iOS builds by default
  (`NIGHTLY_APP_PLATFORMS`) and frontend-only nightly triggers.
- **Nightly apps use a faster release profile** (`apps.yml`: thin LTO, 16 codegen units); stable keeps the smaller
  one of `Cargo.toml`. The Rust dependency caches hold the nightly profile and only nightly saves them; raise their
  `prefix-key` when that profile changes.
- **Old Actions caches are deleted after each nightly run** (`prune-caches.yml`): the newest of each kind stays per
  branch or open pull request, separately for each platform and variant. `bun run ci:caches` lists what would go,
  `bun run ci:caches --apply` deletes it. In a new cache key, put a word between a variant's name and the hash.
- Each build only bundles what is published; `CARGO_INCREMENTAL=0` keeps caches small.
- Android also caches Gradle. CI cancels superseded PR runs (and build-only app
  dispatches; publishing runs are never cancelled), caches Playwright browsers and the
  Postgres/Redis/RabbitMQ test images, installs dependencies while the images load, and
  only spawns the test jobs that will run (`detect` plans the matrix). A stable release reruns
  nothing: images are retagged and only the apps are rebuilt (their embedded version must change).
- **Planning and bookkeeping jobs run on `ubuntu-slim`** (1 vCPU, 5 GB, unprivileged
  container, 15-minute limit, $0.002/min against $0.006 for `ubuntu-latest`; GitHub
  rounds each job up to a whole minute): `detect`, `plan`, `release`, `summary`,
  dashboards sync. Anything needing Docker, a privileged step or more than 15 minutes
  stays on `ubuntu-latest`. `.github/actionlint.yaml` registers the label for older
  `actionlint` releases.
- Every job has `timeout-minutes`, and the shared `.github/actions/setup-bun` action
  installs the pinned Bun, restores the package cache and installs dependencies once
  per job.
- Docker images use a GHCR registry cache (`:buildcache`, `mode=max`) instead of the GHA
  cache, so layers survive the 10 GB GitHub cache quota.

## Android signing and Play

Release builds require, in `.github/secrets/<environment>.enc.yaml`, `ANDROID_KEYSTORE_BASE64` (base64 PKCS#12),
`ANDROID_KEYSTORE_PASSWORD` (store and key password), and `ANDROID_KEY_ALIAS`.
Without these, manual build-only runs create debug APKs; releases fail preflight.
Signed releases publish one APK per architecture (`--split-per-abi`; phones use `arm64`) and one unsplit AAB, which Play
splits per device. The size settings are the Cargo profiles in `frontend/src-tauri/Cargo.toml`; debug builds have no native symbols.
Generated Android projects are initialized after applying branding. Signing files
are temporary and removed with an `always()` step.

The pipeline sets compile/target SDK from `ANDROID_TARGET_SDK` in `apps.yml`
(currently 36) in the runner-generated Gradle file, including older tracked projects.
Runner build also pins AGP 8.9.1 with Gradle 8.11.1, compatible with API 36.
Update these together as Google Play target policy evolves.

`versionCode` (and the iOS `bundleVersion`) is the number of tens of seconds since the epoch, computed once per run by
`plan-cd.py` and supplied through a Tauri config overlay. Nightly and stable are separate workflows with separate run
counters, so only a shared clock guarantees that a stable build is newer than the nightlies before it: Android refuses to
install a lower code over a higher one. Retrying failed jobs keeps the run's number; a new run gets a higher one.

**One signing key for both channels.** Android also refuses an update signed with another key, so
`ANDROID_KEYSTORE_*` must hold the same key in the staging and prod SOPS files. CI checks it with nothing to set up: every
signed build records its certificate's public fingerprint in the release's `builds.json`, and each publishing run compares its
own key with the latest stable release and the current nightly before building anything. `stable.yml` does it first, before
tagging. If either channel's key changes, the run fails; the first release has nothing to compare with.

Google Play is part of the same pipeline instead of a separate promotion: the `bundles` job
runs after the GitHub release, downloads the signed AAB built **by that same run** (so no
artifact can expire before use), verifies it against the build metadata and uploads it: nightly
builds to the `beta` track (Google Play's name for open testing), stable builds to `production`. Google Play is assumed to be set up (the job runs on every publishing run with an Android build): configure the GitHub environments
`google-play-beta` and `google-play-production` (the service account JSON itself is `PLAY_SERVICE_ACCOUNT_JSON` in `.github/secrets/<environment>.enc.yaml`); add required reviewers to the production
environment so a stable release waits for approval before reaching users. Uploads serialize across
runs, while variant uploads run in parallel. Retry failed upload jobs from the same run; never
rebuild an already published version.

## iOS

Default iOS build runs on macOS with Xcode, initializes `gen/apple` if missing,
and builds an unsigned ARM64 simulator `.app`, distributed as
`ios-<variant>-simulator.tar.gz`. This is a real iOS compile, not a device IPA;
use an Apple Silicon simulator to run it. It needs no Apple Developer credentials.

For a device IPA there is no flag: `build-native.py` signs exactly when all four of `APPLE_DEVELOPMENT_TEAM`
(`.github/vars/<environment>.env`) and, in `.github/secrets/<environment>.enc.yaml`, `IOS_CERTIFICATE` (base64 `.p12`),
`IOS_CERTIFICATE_PASSWORD` and `IOS_MOBILE_PROVISION` (base64 App Store provisioning
profile) are present. With none of them the unsigned simulator app is built; a partial set fails the build naming the missing
keys. The profile must match the app identifier and signing team. Tauri imports
temporary signing material and exports with `app-store-connect`. The build number
uses the same monotonic scheme as Android, and signed builds keep the plain `X.Y.Z`
marketing version on every channel (App Store Connect rejects prerelease versions). IPA is
attached to the GitHub release; App Store Connect/TestFlight upload is not configured.

## Template variants

In the template, `VARIANTS` is a newline-separated list of branding slugs.
Manual `variants` input accepts comma-separated slugs and overrides it. Empty
selection builds the default brand. Images and native apps preserve a matrix per
variant. All variants share one version/release (and one rolling `nightly` prerelease); filenames and caches carry
variant suffixes. `stable.yml` sets the release version.
Variant branding still uses the template's configured database and asset sources.
Native initialization follows branding so generated projects use its identifier.
Configure all selected variants with the same version and distinct Android
package identifiers: `prepare-release.py` refuses to publish a release in which two variants share one. A single iOS provisioning
profile can sign only matching identifiers; use default simulator mode for multiple
variants or split signing credentials into variant-specific environments first.

## Grafana dashboards (OpenTofu)

`infra/cloud/grafana` manages the project's folder (title `ts-monorepo`, optional uid from `GRAFANA_FOLDER_UID`) and one `grafana_dashboard`
per `observability/grafana/dashboards/*.json` (`overwrite = true`, so dashboards previously pushed with curl are adopted by their
uid). State lives in the same R2 bucket (`ts-monorepo/grafana.tfstate`). `.github/workflows/grafana-dashboards.yml` runs on changes to
the dashboards, the module or the workflow: a pull request (non-fork) only runs `tofu fmt -check`, `validate` and `plan`; a push to
`main` or a manual run also applies. Applies are never cancelled; only superseded pull request plans are. Without `GRAFANA_URL`
(`.github/vars/staging.env`) or `GRAFANA_TOKEN` (SOPS) the job skips with a notice. It reads the R2 state backend from the bootstrap's
`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `TOFU_STATE_BUCKET` and `R2_ENDPOINT`; no AWS role is used.

No admin credential is needed. Once, by hand, in Grafana: create a service account with the **Editor** role, add a token and store
it with `sops set .github/secrets/staging.enc.yaml '["GRAFANA_TOKEN"]' '"<token>"'`. If `GRAFANA_FOLDER_UID` names a folder that
already exists, import it before the first apply (`tofu import grafana_folder.this <uid>` in `infra/cloud/grafana`, with
`GRAFANA_URL`, `GRAFANA_AUTH` and the R2 backend settings).

### CI/CD telemetry

`ci-telemetry.yml` runs after each workflow it lists and sends the run to `OTEL_EXPORTER_OTLP_ENDPOINT`: a trace (workflow, job,
queue and step spans) and metrics (durations, queue time, status and estimated billable minutes). Without the endpoint it skips
with a notice. Renaming a workflow means updating that list; `scripts/tests/export-ci-otel.integration.test.ts` checks it.

`ci-cd.json` shows the runs and `infra/cloud/grafana/alerts.tf` alerts on a failed run of `main`, jobs queued over 5 minutes and
CI over 20 minutes. Projects export to the same Prometheus, so every sample carries `repository`, and the dashboard and the
`repository` variable of the alerts select this one.

## Bootstrap (OpenTofu)

`infra/cloud/bootstrap` is an OpenTofu module that prepares the accounts a repository's infrastructure workflow needs: the Cloudflare R2
state bucket, the GitHub OIDC provider in AWS, an R2 token for CI, the `<name_prefix>-infra` AWS role the workflow assumes, and the
GitHub environments and variables that point at them. It runs from a person's machine, with local state, never from a workflow, because
it creates the role that a workflow would assume. The role and environments are consumed by the infra workflow (see
[Infrastructure (OpenTofu)](#infrastructure-opentofu)).

1. **Prerequisites, by hand, once:**
    - `gh` (GitHub CLI, logged in), `age-keygen` and `sops` installed: the bootstrap creates the per-project SOPS keys (`SOPS_AGE_KEY_STAGING` and `SOPS_AGE_KEY_PRODUCTION`, which `infra.yml`, `nightly.yml` and `apps.yml` need to decrypt `.github/secrets/<environment>.enc.yaml`, see [the secrets guide](secrets.md#github-actions)) itself, see step 2.
    - An account-level Cloudflare token (`CLOUDFLARE_API_TOKEN`) with Account → Workers R2 Storage: Edit, Account → Workers Scripts: Edit,
      Account → Account API Tokens: Edit, Zone → Zone: Read, Zone → DNS: Edit and Zone → Workers Routes: Edit on the project's zone (the
      bootstrap creates scoped tokens for CI and for the files bucket, so CI never gets this one, and a token can only grant what the
      creating token holds; the R2 custom domain creates the `cdn.` DNS record). Also needed: the account id and the zone's domain
      (`base_domain`, without a default: the shipped `bootstrap.enc.env` has no key for it, so add
      `TF_VAR_base_domain=<your domain>` there with `sops`, export it, or pass `-var base_domain=...`).
    - A GitHub token that administers the repository (`GITHUB_TOKEN`: environments, variables, secrets and, for the branch ruleset,
      Administration) and your numeric user id. Rulesets on a private repository need a GitHub plan that supports them; without one,
      pass `-var protect_default_branch=false`.
      Both tokens go in `infra/cloud/bootstrap.enc.env` (`sops infra/cloud/bootstrap.enc.env`, dotenv format; recipients: your
      personal age key only, see `.sops.yaml` in [the secrets guide](secrets.md)). The state passphrase (`TF_SECRET`) may live there too; see the trade-off below.
    - AWS credentials able to create IAM roles and OIDC providers (`AdministratorAccess` or `IAMFullAccess`), as a CLI profile
      named `tofu`. Check with `aws sts get-caller-identity --profile tofu`: the `Account` must be the intended account.
      The CLI assumes the role from `role_arn` plus `source_profile`, but the OpenTofu AWS provider (Go SDK) does not read
      `login_session` (`aws login`) profiles nor prompt for MFA, and fails with "No valid credential sources found". So hand it the
      credentials the CLI resolved. Example `~/.aws/config` (target account reached by a role from a personal account):

        ```ini
        [profile personal]
        sso_session = personal
        sso_account_id = <PERSONAL_ACCOUNT_ID>
        sso_role_name = AdministratorAccess
        region = us-east-2

        [sso-session personal]
        sso_start_url = https://<your-portal>.awsapps.com/start
        sso_region = us-east-2
        sso_registration_scopes = sso:account:access

        [profile tofu]
        role_arn = arn:aws:iam::<TARGET_ACCOUNT_ID>:role/<role>
        source_profile = personal
        region = us-east-2
        role_session_name = tofu
        # mfa_serial = arn:aws:iam::<PERSONAL_ACCOUNT_ID>:mfa/<device>   # only if the role requires MFA
        ```

        Log in to the source profile (`aws sso login --profile personal`) whenever the session expires. If the source is an IAM
        user with access keys instead of SSO, replace the `personal` blocks with `[profile personal]` holding
        `aws_access_key_id`/`aws_secret_access_key` in `~/.aws/credentials`.

2. **Run it** (a person, locally, local state):

    ```sh
    # TF_SECRET (the state passphrase; scripts/with-secrets.ts expands it into TF_ENCRYPTION) lives in infra/cloud/bootstrap.enc.env,
    # or `export TF_SECRET='<long random passphrase>'` in your shell instead.
    # TF_VAR_cloudflare_account_id and TF_VAR_prod_reviewer_ids live in infra/cloud/bootstrap.enc.env (add other variables there as TF_VAR_<name>)
    # CLOUDFLARE_API_TOKEN and GITHUB_TOKEN: each one comes from infra/cloud/bootstrap.enc.env, else from your shell, else from a local .env
    # AWS credentials come from the `tofu` profile and ask for the MFA code.

    # First repository of the AWS and Cloudflare accounts: creates the OIDC provider and the R2 state bucket.
    bun run infra:bootstrap apply

    # Any other repository, or this one after losing its state: the two account-wide objects already exist, so import them.
    bun run infra:bootstrap adopt
    ```

    `apply` and `adopt` first run `scripts/sops-keys.ts` (also `bun run sops:keys`; skip it with `--no-keys`). For each channel with
    SOPS files (staging: `SOPS_AGE_KEY_STAGING`; prod: `SOPS_AGE_KEY_PRODUCTION`) it looks at two things: the key file
    `~/.config/sops/age/<repo>-<environment>.txt` on this machine and the secret in GitHub. When neither exists it generates the key
    (`age-keygen -pq=false`, mode 600), grants its public key on that channel's SOPS files (`sops:add`, which re-keys them; you must
    be a current recipient) and stores the private key as the GitHub secret with `gh secret set`. When they exist it does nothing,
    and when only GitHub has the secret it warns instead of generating (a new key would silently rotate it): restore the file from
    your password manager, or delete the secret in GitHub to rotate on purpose. The private keys never enter the OpenTofu state, and
    the step never prints them. Back the key files up, and give the cluster operator both (`secrets.md`, Kubernetes).

    The module also creates the ruleset `protect-default-branch` (`protect_default_branch`, default true): the default branch needs
    an approving review, Code Owners included (`.github/CODEOWNERS`), with the repository admin role and the release GitHub App allowed
    to bypass. The stable release job pushes the version commit and tag with that app's token, because GitHub rejects the built-in
    GitHub Actions app as a bypass actor.

    <a id="github-apps"></a>**GitHub Apps.** GitHub has no API to create them, so OpenTofu cannot either. `bun run infra:bootstrap apps`
    does all but the click: it prints a local address where you confirm each app on GitHub, stores its id and private key encrypted in
    `infra/cloud/bootstrap.enc.env` and waits until you install it on this repository only (`apps release` or `apps workflows` creates
    only that one). Run `apply` afterwards, then commit `bootstrap.enc.env` and the state.
    - `<repo>-release` (Contents: write) pushes the release commit. `apply` creates the secrets `RELEASE_APP_ID` and
      `RELEASE_APP_PRIVATE_KEY` and the ruleset bypass. Without it, a release can only push where the ruleset does not exist.
    - `<repo>-workflows` (Contents and Pull requests: write, no bypass) opens the pull requests of the workflows, because those opened
      with `GITHUB_TOKEN` do not start CI. `apply` keeps its key in the `workflows-app` environment, usable only from `main`. With
      `TF_VAR_omniroute_url` and `TF_VAR_omniroute_api_key` also set, it creates the `ai-workflows` environment, which turns on the
      [workflows that run an agent](ai-workflows.md).

    `scripts/bootstrap.ts` runs `tofu` inside `infra/cloud/bootstrap` through `scripts/with-secrets.ts`; `plan`, `import`, `output`
    and any other `tofu` subcommand pass through (`bun run infra:bootstrap plan`). Confirm the account with
    `aws sts get-caller-identity` (`assumed-role/<role>`) before applying.

    The module has two parts. The account-wide part is the R2 bucket (`tofu` by default, `-var state_bucket=...` to change; every
    repository keeps its own `key` inside it) and the GitHub OIDC provider (AWS allows one per account): `adopt_account=false`
    (default) creates them, `adopt_account=true` imports them through `import` blocks (rerunning with the flag after the import is a
    no-op). Both have `prevent_destroy` and ignore attribute drift, since every repository's state points at them. The
    per-repository part creates the project's public files bucket (see below) and an R2 API token that reads and writes every R2 bucket of the Cloudflare account, not only the state's (its S3 credentials are written to the GitHub secrets `R2_ACCESS_KEY_ID`
    and `R2_SECRET_ACCESS_KEY`, and to the gitignored `tmp/r2-credentials.env` so you can recover them; `bun run infra:outputs` reads them from there), the `<name_prefix>-infra` role
    (limited to `<name_prefix>-*` SQS, Lambda, IAM roles, policies and worker users, logs and alarms; adjust its policy to what the repository's infra workflow manages), the
    environments `infra-plan`, `infra-staging`, `infra-prod` (reviewers on prod), a second scoped Cloudflare token for CI (secret
    `CLOUDFLARE_API_TOKEN`, see [Webhook edge and its stable domain](#webhook-edge-and-its-stable-domain)) and the variables `INFRA_ROLE_ARN`, `AWS_REGION`,
    `R2_ENDPOINT`, `TOFU_STATE_BUCKET`, `S3_BUCKET`, `S3_ENDPOINT`, `VITE_CDN_URL`, `CLOUDFLARE_ACCOUNT_ID`, `BASE_DOMAIN`. `github_owner`, `github_repository` and `name_prefix` come from the `origin` remote; set the `TF_VAR_*` to override them.

    `apply` prints no outputs: it ends by running `infra:outputs`, which saves the ARN of the role CI assumes (`INFRA_ROLE_ARN`) to the gitignored `tmp/infra/bootstrap.env`.

    The bootstrap state is encrypted by OpenTofu itself (`encryption` block, AES-GCM with a key derived from the passphrase in
    `TF_SECRET`, expanded into `TF_ENCRYPTION`; `enforced = true` rejects a plaintext state). Commit
    `infra/cloud/bootstrap/terraform.tfstate` after each apply; backups (`*.backup`) stay ignored. The state holds the R2
    credentials, so the passphrase is the only thing protecting them: keep a copy in a password manager and use the same one on every run. Keeping it in `bootstrap.enc.env` is
    allowed (it is read like the tokens), but then the state is only as safe as your age key, since the state and the passphrase
    both sit in the repository: prefer your shell or `.env` when the age key is shared or less protected than the password manager. Losing it loses the state (rerun with
    `adopt_account=true`; the per-repository resources then fail on what already exists, so import those too); a wrong one makes
    `tofu` fail without touching the file. There is no lock and encrypted files cannot be merged: apply from one machine at a time.
    Git history keeps every committed version, so rotate the R2 token if the passphrase ever leaks.

    Rerunning the module only syncs it with the code, **as long as its committed state is kept**.

### Public files bucket and CDN

The bootstrap creates the project's public files bucket, an R2 bucket named after the project (`name_prefix`, `prevent_destroy`),
served by the R2 custom domain `cdn.<base_domain>` (the zone is looked up by name and Cloudflare creates the DNS record). It holds
the backend's public uploads (`S3_PREFIX` is an optional folder) and the Tauri updater payloads under `updates[/<variant>][/nightly]/...`.
R2 lifecycle conditions only match key prefixes, so the nightly retention is one rule per variant (`updates[/<variant>]/nightly/`, 30 days;
variables `updater_variants` default `[""]`, `nightly_retention_days` and `s3_prefix`): a variant missing from
`updater_variants` is not cleaned up. A scoped token with object read/write on that bucket alone is created; its S3 credentials
(access key id = token id, secret = sha256 of the token value, like the state token) become the GitHub secrets `S3_ACCESS_KEY_ID`
and `S3_SECRET_ACCESS_KEY`, and the variables `S3_BUCKET`, `S3_ENDPOINT` and `VITE_CDN_URL` are written next to them. The same values
are saved to the gitignored `tmp/infra/files.env` (mode 600, with `S3_PUBLIC_URL=https://cdn.<base_domain>`): paste them into the
backend's secret files (`infra/kubernetes/overlays/*/secret.enc.yaml`, `infra/compose/production.enc.env`) through `sops`. Those
files ship the `S3_*` keys the backend reads; `S3_PUBLIC_URL` is not one of them: add it when your code builds public file URLs.

## Infrastructure (OpenTofu)

`infra/cloud/` holds the cloud resources as OpenTofu: `bootstrap` (above), `modules/webhook-edge` (the Lambda receiver, its
SQS queue and DLQ, the consume policy, the worker's IAM user and alarms; see [the webhook edge guide](webhook-edge.md)),
`modules/webhook-domain` (the Cloudflare Worker and custom domain in front of the Lambda) and `envs/staging`, `envs/prod`
(one state each, using the modules). Kubernetes manifests and the Argo CD `Application`s stay in `infra/kubernetes/`.

The infra workflow, `.github/workflows/infra.yml`, has a `staging` job and a `prod` job:

- on **pull requests** touching `infra/cloud/`, `backend/src/lambda/`, `backend/scripts/export-lambda.ts` or the workflow itself
  (environment `infra-plan`): `turbo run export --filter backend`, `tofu fmt -check`, `validate` and `plan` of `envs/staging`; nothing is applied. Fork
  pull requests skip the whole job, because they get neither secrets nor an AWS role;
- on **push to `main`** with the same paths (environment `infra-staging`): the same steps, then `apply` of the saved plan;
- **prod**: only by `workflow_dispatch` with `prod: true` (after the staging job succeeded), environment `infra-prod`, whose
  required reviewers are the approval gate; it plans and applies `envs/prod`. `destroy` is never run by a workflow.

Both jobs also pass `CLOUDFLARE_API_TOKEN` (secret), `TF_VAR_base_domain` (`vars.BASE_DOMAIN`) and `TF_VAR_cloudflare_account_id`
(`vars.CLOUDFLARE_ACCOUNT_ID`) to every step, all written by the bootstrap. Both jobs assume the AWS role `vars.INFRA_ROLE_ARN` through OIDC (`vars.AWS_REGION`) and initialize the R2 `s3` backend with
`vars.TOFU_STATE_BUCKET` and `vars.R2_ENDPOINT` plus the GitHub secrets `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`, all written
by the bootstrap. Each job loads `.github/secrets/<environment>.enc.yaml` (`SOPS_AGE_KEY_STAGING` / `SOPS_AGE_KEY_PRODUCTION`). Runs of the
same ref queue (`concurrency` group `infra-<ref>`, never cancelled).

The envs require the variable `webhook_secret`, which the workflow sets as `TF_VAR_webhook_secret` on every plan and apply step from `WEBHOOK_SECRET` of `.github/secrets/<environment>.enc.yaml` (`region` and `lambda_bundle` have defaults); it ends up in the function's environment and therefore in the state, so keep the bucket
private. `lambda_bundle` defaults to `backend/out/lambda/webhooks/index.mjs`, which `bunx turbo run export --filter backend` produces
(do not commit `out/`). If the backend's Lambda entrypoint moves, change that default and `infra/cloud/modules/webhook-edge`.

State lives in a Cloudflare R2 bucket through the `s3` backend, one key per environment (`ts-monorepo/staging/webhook-edge.tfstate`, `ts-monorepo/prod/webhook-edge.tfstate`; a project that applied the former literal `%s` key must move that state to the new key before the next apply) (`use_lockfile`; R2 implements the conditional writes it
needs, but the lock was never exercised against R2: test two concurrent applies before relying on it). R2 has no bucket
versioning, so a corrupted state cannot be rolled back: copy it elsewhere periodically.

### Webhook edge and its stable domain

Each environment applies `modules/webhook-edge` (SQS queue and DLQ, the Lambda behind a function URL, alarms, and the worker's IAM
user `<name_prefix>-worker` with the consume policy attached and an access key) and `modules/webhook-domain`. Lambda function URLs
cannot take custom domains, so a Cloudflare Worker forwards every request unchanged (method, headers, body) to the function URL and
is attached with a Workers custom domain (DNS record and certificate included) to `webhook.<base_domain>` (prod) or
`staging-webhook.<base_domain>` (staging: free certificates cover one subdomain level, so not `webhook.staging.<domain>`).
Replacing the Lambda never changes the public URL. CI needs `CLOUDFLARE_API_TOKEN` (secret, a token the bootstrap scopes to Workers
scripts of the account plus Zone read, DNS and Workers routes edit on the zone only), `CLOUDFLARE_ACCOUNT_ID` and `BASE_DOMAIN`
(variables, passed as `TF_VAR_*`); the bootstrap writes all three.

**Alarms.** Each environment has two CloudWatch alarms, on the age of the oldest message and on a non-empty DLQ. They notify the SNS
topics listed in `ALARM_TOPIC_ARNS` of `.github/vars/<environment>.env` (a JSON list, passed as `TF_VAR_alarm_topic_arns`). The template
creates no topic and ships the list empty, so nobody is notified until you create one in the bootstrap's region, subscribe to it and add its ARN.

The app's own hostnames are not managed by OpenTofu: a shared Cloudflare Tunnel, if the project uses one, routes them and creates
their DNS records from the dashboard. A new app hostname needs a route added there (Zero Trust > Networks > Tunnels > the tunnel > Routes).

Local, read-only check (never apply from a laptop):

```sh
bunx turbo run export --filter backend
cd infra/cloud/envs/staging && tofu init -backend=false && tofu validate
```

After the first workflow apply, run `bun run infra:outputs [bootstrap|staging|prod|all]` (`infra:bootstrap apply` and `adopt` also run it at the end, skipping environments not applied yet). It reads the remote state (R2 credentials from
`tmp/r2-credentials.env`, bucket and endpoint from `gh variable get`) and writes the gitignored `tmp/infra/<env>.env` (mode 600, it
holds a secret) with `WEBHOOK_URL`, `WEBHOOK_QUEUE_URL` and the worker's `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and
`AWS_REGION`. Then, by hand:

- register `$WEBHOOK_URL/<source>` once in the provider dashboard (one `sources` entry per source in
  `backend/src/lambda/webhooks.ts`): the host is stable and no longer changes when the Lambda is replaced, and the Worker adds the
  `/webhooks` prefix the Lambda serves, so providers never see it (a project with known sources also gets one
  `WEBHOOK_URL_<SOURCE>=https://<host>/<source>` line each);
- put `WEBHOOK_QUEUE_URL` and the worker's `AWS_*` in the worker's secrets (`infra/kubernetes/overlays/<env>/secret.enc.yaml` or
  `infra/compose/production.enc.env`) through `sops`. The shipped files list `WEBHOOK_QUEUE_URL` but not `AWS_ACCESS_KEY_ID`,
  `AWS_SECRET_ACCESS_KEY` and `AWS_REGION`, which only the queue consumer needs: add those three. The consume policy is already attached to the worker's IAM user.

The `infra.yml` job summary prints only the public `WEBHOOK_URL` and `WEBHOOK_QUEUE_URL`, never a credential. The worker's access
key lives in the environment's state (like `WEBHOOK_SECRET`): keep the R2 bucket private, and rotate it with
`tofu apply -replace=module.webhook_edge.aws_iam_access_key.worker` from a trusted machine, then rerun `infra:outputs`.
Changing an environment's `name_prefix` replaces its resources (new queue URL and worker user, same public webhook URL): update
`WEBHOOK_QUEUE_URL` and the worker's `AWS_*`.

## Before the first deploy

The template ships every secret empty and every URL as a placeholder. Fill these by hand; no workflow does it:

| What                                                                    | Where                                                                                      |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Application secrets (database, broker, cache, auth, mail, S3, webhooks) | `infra/compose/production.enc.env` or `infra/kubernetes/overlays/<env>/secret.enc.yaml`    |
| CI secrets (signing keys, Play account, `WEBHOOK_SECRET`)               | `.github/secrets/<environment>.enc.yaml`                                                   |
| Bootstrap credentials and variables                                     | `infra/cloud/bootstrap.enc.env`                                                            |
| Build URLs and optional settings                                        | `.github/vars/<environment>.env`                                                           |
| Hostnames and public API URL                                            | `overlays/<env>/kustomization.yaml` and `config.js`, or `infra/compose/frontend-config.js` |

`BETTER_AUTH_SECRETS`, `DATABASE_URL`, `REDIS_URL` and `RABBITMQ_URL` must differ between staging and prod. Edit the encrypted files only
through `sops` ([secrets guide](secrets.md)), and never sync the empty Kubernetes Secrets over a running environment.

## Kubernetes and Argo CD

Manifests live in `infra/kubernetes/` (Kustomize): `base/` holds the migrate hook, backend, worker, frontend, PodDisruptionBudgets
and Ingress (class `traefik`); `overlays/staging` (namespace `ts-monorepo-staging`, image tag `nightly`, hosts
`staging.example.com` / `staging-api.example.com`) and `overlays/prod` (namespace `ts-monorepo-prod`, tag `stable`,
`example.com` / `api.example.com`, 2 replicas of backend and frontend) only patch tag, hosts and replicas: set your real hosts
there. `infra/kubernetes/argocd/` has the `AppProject` and the two `Application`s (staging syncs automatically, prod manually);
the `repoURL`, namespaces and project name follow this repository, so adapt them in a copy.

Staging follows the `staging` branch, not `main`: the `Promote staging` job of `nightly.yml` moves it to a commit after
that commit's images are published, so a sync never deploys ahead of its images. Argo CD stamps the revision on the pod
templates (`ts-monorepo/revision`), which restarts the pods on every promotion although the tag stays `nightly`. Never commit
to `staging` directly. After editing an `Application`, apply it with `kubectl apply -f infra/kubernetes/argocd/<staging|prod>.yaml`.

Migrations are an Argo CD `PreSync` Job (`ts-monorepo-migrate`) running `bun run migrate:deploy` from `packages/sql`, equivalent to the
compose `migrate` service. Every workload reads one Secret, `ts-monorepo-env`, committed only encrypted
(`overlays/*/secret.enc.yaml`, a `SopsSecret` turned into the Secret by sops-secrets-operator): see
[Secrets](secrets.md#kubernetes-sops-secrets-operator). The images are `ghcr.io/hyoretsu/ts-monorepo_{backend,worker,frontend}`
(`ghcr.io/<owner>/<repository>_<service>`, as built by `nightly.yml`).

Ingress and TLS: the manifests assume traffic reaches the cluster through a TLS-terminating edge (for example a Cloudflare Tunnel)
and then the cluster's Traefik Ingress, which routes by `Host`; the overlays carry no `tls` block. When Traefik is exposed as a
fixed NodePort behind a host proxy, configure it once per cluster (k3s: `/var/lib/rancher/k3s/server/manifests/traefik-config.yaml`,
without `disable: [traefik]` in `/etc/rancher/k3s/config.yaml`, then `sudo systemctl restart k3s`):

```yaml
apiVersion: helm.cattle.io/v1
kind: HelmChartConfig
metadata:
    name: traefik
    namespace: kube-system
spec:
    valuesContent: |-
        service:
          type: NodePort
        ports:
          web:
            nodePort: 30090
```

The host proxy then forwards each host to that NodePort (for Caddy: `reverse_proxy host.containers.internal:30090`, passing
`Host` through unchanged). Staging and prod must not share a database; the frontend is built once per commit, so staging web
talks to the API URL in its ConfigMap (see [API URL per environment](#api-url-per-environment)).

Production follows releases without an extra commit per release: `argocd/prod.yaml` uses `targetRevision: "*"`, so Argo CD reads
the manifests of the highest semver tag (`vX.Y.Z`), and the overlay keeps the moving `stable` image tag
(`imagePullPolicy: Always`). To release: run `stable.yml`, then sync `ts-monorepo-prod`. Like staging, Argo CD stamps the
release's revision on the pod templates, so a sync to a new release restarts the pods even when only the image behind `stable` changed.
Only an image retagged without a new release needs `kubectl -n ts-monorepo-prod rollout restart deploy`. Rollback is
`argocd app set ts-monorepo-prod --revision vX.Y.Z`, but the `stable` image is not versioned: pin a digest or `X.Y.Z` in the overlay
when an exactly reproducible rollout is required.

## Local verification

Validate workflows with `actionlint .github/workflows/*.yml`.
Planner and artifact assembly use Python's standard library and can be exercised
locally with temporary output/summary files and synthetic artifacts, without building
or publishing. Cross-platform signing, Xcode, Android SDK and real registry/store
uploads require their respective runners and configured credentials.

`stable.yml` pushes the release commit and tag to `main` itself (`[skip ci]`, so it does not trigger a nightly run). Branch protection must allow `github-actions[bot]` to push to `main`.

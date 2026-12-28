# ts-monorepo

A full-stack TypeScript template: an Elysia API and worker on Bun, a React app that also ships as a Tauri desktop and mobile app, and the pipelines, infrastructure and telemetry to run them.

What sets it apart is the behaviour around the stack: what happens when a broker dies mid-publish, a release races another push, or an update arrives while someone is using the app. This page collects those parts, why they help and where they stop.

**Jump to:** [Releases](#releases-and-delivery) · [Native apps](#native-apps) · [Backend](#backend-reliability) · [Observability](#observability) · [Frontend](#frontend-behaviour) · [Development](#development-workflow) · [Infrastructure](#infrastructure-and-secrets) · [Quick start](#quick-start) · [Before you adopt it](#before-you-adopt-it)

## Highlights

If you only look at six things:

| What                                                                                                    | Why it is worth a look                                                                              |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [Releases promote tested images](#a-release-is-a-promotion-not-a-rebuild)                               | The container you release is the one CI tested, not a rebuild of it.                                |
| [Android apps update themselves outside Play](#android-self-updates-that-wait-for-the-user-to-leave)    | Installs wait until the app is in the background, so nobody is interrupted.                         |
| [Transactional outbox and receipts](#events-that-cannot-be-lost-between-commit-and-publish)             | Events survive crashes, and redelivery does not repeat database effects.                            |
| [Tracing added at compile time](#function-level-tracing-without-touching-application-code)              | Function-level spans with no tracing code in the application.                                       |
| [A dev stack that expects to be compromised](#a-dev-stack-that-assumes-the-dev-server-gets-compromised) | A hole in the dev server cannot rewrite your repository, and backend secrets are kept away from it. |
| [One rule set for every coding agent](#one-rule-set-for-every-coding-agent)                             | Claude Code and Codex share instructions, skills and guardrails.                                    |

## Releases and delivery

### A release is a promotion, not a rebuild

`stable.yml` takes a version and refuses to continue unless every service already has an image for that exact commit. It then pushes the release commit and tag with `git push --atomic`, and retags the existing images as `stable` and `X.Y.Z`.

- **Why it helps:** you ship the images CI verified. If `main` moved in the meantime, the push fails before anything is published.
- **Limits:** native apps are rebuilt, because their version is embedded. The commit must have been through the nightly pipeline, which skips documentation-only pushes.
- **Source:** [`stable.yml`](.github/workflows/stable.yml)

### Every published commit has a complete image set

Only affected services are built. The others get the new commit's tag by retagging their current image. Changes are compared with the last _successful_ nightly run, not the previous push.

- **Why it helps:** you get affected-only builds without commits that have images for only some services. Pushes that GitHub collapses while a run is queued are still picked up.
- **Limits:** each service needs one initial `nightly` image.
- **Source:** [`plan-cd.py`](.github/scripts/plan-cd.py), [`images.yml`](.github/workflows/images.yml), [`ci.yml`](.github/workflows/ci.yml)

### Nightlies that graduate to stable

Nightly versions are `0.0.0-nightly.<run>`, which sorts above earlier nightlies and below every release. A stable release also updates the nightly channel, and both channels take their store build numbers from the same clock.

- **Why it helps:** no version files change for a nightly, nobody guesses the next version, and testers are not stranded on an old nightly.
- **Limits:** going back to nightly means reinstalling it.
- **Source:** [`plan-cd.py`](.github/scripts/plan-cd.py), [`apps.yml`](.github/workflows/apps.yml)

### Staging moves only once its images exist

Argo CD follows a `staging` branch, and CI advances it only after publishing the images. The push is never forced.

- **Why it helps:** GitOps cannot race the image build, an old re-run cannot move staging backwards, and no bot commits image tags.
- **Limits:** needs your own cluster and Argo CD. Production sync is manual.
- **Source:** [`nightly.yml`](.github/workflows/nightly.yml), [`infra/kubernetes/argocd`](infra/kubernetes/argocd)

### App releases are checked as a set

Before touching GitHub, the release job rejects missing or empty files, duplicates, unsigned Android builds and any artifact whose version, commit, platform or variant differs from the plan. Files go to a draft that becomes public last.

- **Why it helps:** no partial releases, and no assets from mixed commits.
- **Source:** [`prepare-release.py`](.github/scripts/prepare-release.py), [`verify-play.py`](.github/scripts/verify-play.py)

More in the [continuous delivery guide](docs/development/cd.md).

## Native apps

### Small updates that skip the installer

When only the web part of a release changed, installed apps on Android, iOS and desktop download just the changed files in the background and use them from the next launch. A fingerprint of the native code decides whether that is safe; if it differs, the full updaters below run instead. The file list is signed, and a site that fails to start twice is dropped for the previous one.

- **Why it helps:** releases without native changes become a small download with no install prompt, and a broken one undoes itself.
- **Limits:** active only in builds with the updater signing keys. Any change to native code means a full update for everyone.
- **Source:** [`site-update` plugin](frontend/src-tauri/plugins/site-update), [`site-update.py`](.github/scripts/site-update.py)

### Android self-updates that wait for the user to leave

A custom Tauri plugin downloads the APK for the device and verifies its SHA-256, package name and version code. On Android 12+, once installs are allowed, it stages the APK and commits it after about five minutes in the background. Reopening the app cancels the pending install, and a build Android refuses is offered in a banner instead.

- **Why it helps:** installing an update closes the app, so a simpler updater would kill it while in use.
- **Limits:** the first update and older Android versions still ask. It is active only in signed CI builds.
- **Source:** [`SilentInstall.kt`](frontend/src-tauri/plugins/android-update/android/src/main/java/app/selfupdate/SilentInstall.kt), [`AndroidUpdatePlugin.kt`](frontend/src-tauri/plugins/android-update/android/src/main/java/app/selfupdate/AndroidUpdatePlugin.kt)

### One Android codebase for Play and direct downloads

CI adds the install permissions only while building the downloadable APKs, then restores the manifest for the Play bundle. Without the permission, the updater turns itself off.

- **Why it helps:** the Play build does not carry the self-install permissions, and there are no separate flavours to maintain.
- **Source:** [`build-native.py`](.github/scripts/build-native.py)

### Signing-key changes are caught before release

Each signed build records its certificate fingerprint. Publishing compares the current key with the published stable and nightly builds, and a stable release does so before creating its tag.

- **Why it helps:** Android will not install an update signed with a different key, and otherwise you would hear about it from users.
- **Limits:** the first release has nothing to compare with.
- **Source:** [`android-certificate.py`](.github/scripts/android-certificate.py)

### Desktop updates before launch, not during work

The desktop app checks for an update before mounting React, installs it and relaunches. While it is running, updates appear in a banner and install only on click. A failed check starts the app normally.

- **Why it helps:** users stay current without surprise restarts, and builds without updater configuration still start.
- **Limits:** needs updater signing keys. On Linux only the AppImage updates itself. The five-second timeout covers the check, not the download.
- **Source:** [`native-updater.ts`](frontend/src/lib/native-updater.ts), [`lib.rs`](frontend/src-tauri/src/lib.rs)

## Backend reliability

### Events that cannot be lost between commit and publish

The business row and its event commit in one transaction. Workers claim events with `FOR UPDATE SKIP LOCKED` and a lease, and mark them published only after the broker confirms. The example consumer writes its effect and a receipt in one transaction.

- **Why it helps:** a crash cannot lose an event or publish one that was rolled back, and redelivery does not repeat the database effect.
- **Limits:** delivery is at least once. Receipts are a pattern to copy into each handler, not middleware. Order is not guaranteed, and published rows are not purged.
- **Source:** [`PrismaOutbox.ts`](backend/src/shared/infra/outbox/PrismaOutbox.ts), [`ProcessExample.ts`](backend/src/modules/example/useCases/ProcessExample.ts)

### One transaction for everything

The ORM, query builder, raw SQL and auth adapter all use the same physical connection inside `withTransaction`. Nested calls join the outer transaction, and a nested failure rolls everything back even if the caller swallows the error. `afterCommit` effects run only after a real commit.

- **Why it helps:** no query quietly escapes the transaction, and no cache is invalidated for data that never committed.
- **Limits:** there are no savepoints. `afterCommit` is best effort, so anything that must happen belongs in the outbox.
- **Source:** [`packages/sql/src/index.ts`](packages/sql/src/index.ts)

### Cache invalidation that beats a slow reader

Each cache scope has a generation number. Invalidating increments it, and a Lua script stores a result only if the generation has not changed since the read began.

- **Why it helps:** a slow query cannot put stale data back after an invalidation, and there is no key scan. If Redis is down, reads use PostgreSQL.
- **Limits:** no protection against many readers missing at once.
- **Source:** [`RedisCache.ts`](backend/src/shared/infra/cache/RedisCache.ts)

### Webhooks that outlive your own downtime

A small Lambda verifies the signature, queues the request in SQS and answers `200` only once it is stored. The worker verifies it again and deletes only what it handled or can never handle. A Cloudflare Worker keeps the public URL stable.

- **Why it helps:** deliveries wait in the queue while your API or database is down, and write access to the queue does not bypass authentication.
- **Limits:** optional, and it ships with no sources registered. Handlers must be idempotent. Messages with an unknown source or bad signature end up in the dead-letter queue.
- **Source:** [`webhooks.ts`](backend/src/lambda/webhooks.ts), [`WebhookQueueConsumer.ts`](backend/src/modules/webhooks/infra/WebhookQueueConsumer.ts), [guide](docs/development/webhook-edge.md)

### Retries that stay with the consumer that failed

Every consumer has its own main, retry and dead-letter queues. A failed message is republished with a broker confirm before the original is acknowledged.

- **Why it helps:** other subscribers do not see the message twice, and a crash between the two steps does not lose it.
- **Limits:** the delay is fixed, not exponential. Declare your queues in one registry.
- **Source:** [`RabbitMqBroker.ts`](backend/src/shared/infra/broker/RabbitMqBroker.ts)

### A circuit breaker shared by every worker

State lives in Redis and changes only inside Lua scripts that use Redis time. After the cooldown exactly one probe goes through, and late results from an expired probe are ignored.

- **Why it helps:** instances do not each rediscover the same outage, and recovery does not cause a stampede.
- **Limits:** **available, but not used by the app yet.** It denies calls when Redis is down.
- **Source:** [`DistributedCircuitBreaker.ts`](backend/src/shared/infra/DistributedCircuitBreaker.ts)

### Redis can never authorize a session

PostgreSQL is the authority. Redis keys are hashed, and any cached value containing a session is ignored, which forces a database check.

- **Why it helps:** a revoked session stops working at once, and a Redis outage does not log everyone out.
- **Limits:** costs a database read per session check, on purpose.
- **Source:** [`auth-secondary-storage.ts`](backend/src/shared/infra/auth-secondary-storage.ts)

### Types from the database to the browser

The database contract generates TypeBox schemas, which the API refines into DTOs. The API exports OpenAPI, and that generates the frontend client, types, Zod schemas and React Query hooks.

- **Why it helps:** the layers cannot quietly drift apart, and generation needs no running database or server. An unknown column type fails generation instead of becoming `any`.
- **Limits:** relies on a Prisma 8 release candidate. The sample page uses only the generated types.
- **Source:** [`generate-typebox.ts`](packages/sql/scripts/generate-typebox.ts), [`generateOpenApi.ts`](backend/src/generateOpenApi.ts), [`kubb.config.ts`](frontend/kubb.config.ts)

## Observability

Backend export is off until you set `OTEL_EXPORTER_OTLP_ENDPOINT`. See the [observability guide](docs/development/observability.md).

### Function-level tracing without touching application code

A Bun plugin rewrites backend functions with span wrappers, in development and in release bundles. It skips trivial functions, keeps source maps pointing at the original TypeScript, and stops at 32 levels or 1,000 spans per operation.

- **Why it helps:** detailed traces with no manual spans to maintain, and a limit that prevents runaway traces.
- **Source:** [`transform.ts`](packages/observability/src/transform.ts), [`plugin.ts`](packages/observability/src/plugin.ts)

### Hot reload that survives instrumentation

`bun --watch` does not see files delivered by a plugin, so tracing would silently disable it. The plugin watches the sources itself and touches a file Bun does watch.

- **Why it helps:** you can develop with tracing on and keep automatic restarts.
- **Source:** [`plugin.ts`](packages/observability/src/plugin.ts), [regression test](scripts/tests/watch-reload.integration.test.ts)

### Traces that follow work through the queue

Outbox rows store the originating trace context. Publishing and consuming start their own traces, linked to the request.

- **Why it helps:** background work has a visible origin without making the request look as long as the job.
- **Source:** [`packages/observability/src/index.ts`](packages/observability/src/index.ts)

### Telemetry that is private by default

Only allow-listed technical fields are exported. SQL spans carry the verb, table and row count, never the query text or parameters. Browser and Tauri clients send traces through an API gateway that rebuilds each span from allowed fields.

- **Why it helps:** personal data and credentials stay out of the telemetry stack, and the collector is never public.
- **Limits:** while exporting, free-text `console.info` and `console.warn` messages are dropped.
- **Source:** [`sanitize.ts`](packages/observability/src/sanitize.ts), [`gateway.ts`](packages/observability/src/gateway.ts)

### Sampled traces, unsampled latency

The collector keeps errors, traces over two seconds and 10% of the rest. Request histograms are built before sampling. An optional `x-trace-url` header links any response to its trace.

- **Why it helps:** you save trace storage and still get latency figures based on every request.
- **Limits:** some links and exemplars point to traces that were not kept.
- **Source:** [`collector.yaml`](observability/collector.yaml), [`trace-url.ts`](packages/observability/src/trace-url.ts)

## Frontend behaviour

### Back closes the dialog, not the page

Each open dialog adds one history entry. Back closes only the topmost one, and closing a dialog any other way consumes its entry. A dialog opened from a direct link closes onto its parent page.

- **Why it helps:** the Android Back button does what people expect, including with nested dialogs, and leaves no phantom steps in the history.
- **Limits:** applies to anything built on the shared `Dialog`. The direct-link fallback covers dialogs kept in a query parameter.
- **Source:** [`dialog-history.ts`](frontend/src/lib/dialog-history.ts)

### Overlays that handle scrolling and mobile keyboards

Dialogs and popovers size themselves from the visible viewport. Scroll gestures stop at the dialog's edge without locking the page body.

- **Why it helps:** submit buttons stay above the keyboard, and the page does not shift or scroll behind a dialog.
- **Limits:** dialogs are non-modal by default, so Radix's focus trap does not apply. Check this against your accessibility needs.
- **Source:** [`visible-viewport.ts`](frontend/src/lib/visible-viewport.ts), [`use-scroll-boundary.ts`](frontend/src/hooks/use-scroll-boundary.ts)

### Toasts that stay dismissed

A toast id stands for an operation. If someone dismisses a loading toast, its later result does not bring it back. Repeated errors collapse into one, and at most five toasts are active.

- **Why it helps:** no error floods, and no raw network errors shown to users.
- **Source:** [`toast.ts`](frontend/src/lib/toast.ts)

### Requests that are never silently repeated

The generated client disables automatic retries and has no default timeout.

- **Why it helps:** an uncertain response does not become a duplicate write, and long operations are not cut off at Ky's ten-second default.
- **Source:** [`client-api.ts`](frontend/src/lib/api/client-api.ts)

### Debounced fields that submit what is on screen

Inputs update locally at once and notify their parent after a short delay. Forms read native `FormData` on submit.

- **Why it helps:** large forms do not re-render on every key, and pressing Enter quickly does not lose the last characters.
- **Source:** [`use-debounced-input.ts`](frontend/src/hooks/use-debounced-input.ts)

### Card grids that stay aligned

`AlignedGrid` uses CSS subgrid to give every card in a row the same sections. If one card has a due date or a notice, the others reserve that space; if none does, it collapses.

- **Why it helps:** rows line up without fixed heights that break when the content changes.
- **Source:** [`AlignedGrid.tsx`](frontend/src/components/ui/AlignedGrid.tsx)

### One web image for every environment

The page loads its API address from `/config.js`, which each deployment supplies. A production build without one stops with a clear error instead of calling `localhost`.

- **Why it helps:** the image tested in staging is the one that reaches production.
- **Source:** [`runtime-config.ts`](frontend/src/lib/runtime-config.ts), [guide](docs/development/cd.md)

### White-label builds from one codebase

`VARIANT=<slug>` loads a brand from the database and generates its name, theme, fonts, icons, app identifiers and email branding. Everything is validated and staged before existing files are replaced.

- **Why it helps:** no fork per customer, and no assets leaking from one brand into the next.
- **Limits:** this is build-time branding, not multi-tenancy. Named variants need database access and overwrite tracked files.
- **Source:** [`prepare-variant.ts`](scripts/prepare-variant.ts), [guide](docs/variants.md)

## Development workflow

### A dev stack that assumes the dev server gets compromised

`bun run dev:up` runs services as an unprivileged user with a read-only filesystem and no capabilities. Each container sees only the source it needs, and never `.git`, CI files or infrastructure. Secrets are decrypted on the host and split per service.

- **Why it helps:** a compromised frontend cannot plant a git hook, and is not given the backend's secrets.
- **Limits:** it expects Podman, an external `proxy` network and a label-based Caddy proxy.
- **Source:** [`compose.yaml`](compose.yaml), [`dev-up.ts`](scripts/dev-up.ts), [guide](docs/development/dev-stack.md)

### Dev containers that recover and migrate themselves

Health checks restart a service after repeated failures, probing only what that service uses. A watcher applies migrations once the files have stopped changing.

- **Why it helps:** half-saved migrations are not applied, and unhealthy services do not sit there until someone notices.
- **Source:** [`dev-healthcheck.sh`](scripts/dev-healthcheck.sh), [`dev-migration-watch.sh`](scripts/dev-migration-watch.sh)

### Tests that refuse to touch real data

The runner starts disposable PostgreSQL, Redis and RabbitMQ containers on random local ports, or creates temporary resources on local servers you already run. Database-backed backend tests abort outside the runner.

- **Why it helps:** an inherited `DATABASE_URL` cannot point the tests at a real database. Selecting no tests counts as a failure.
- **Source:** [`test-runner.ts`](scripts/test-runner.ts), [guide](docs/testing.md)

### Commit checks that follow dependencies

The pre-commit hook type-checks the staged packages and everything that depends on them. It rejects plaintext environment files and checks that staged `*.enc.*` files really are encrypted.

- **Why it helps:** breakage in a dependent package shows up before the commit, and a misleading file name cannot leak a secret.
- **Source:** [`validate-staged.ts`](scripts/validate-staged.ts), [`lefthook.yml`](lefthook.yml)

### Patch updates with a cooldown

`dev:up` applies patch updates that are at least seven days old, runs the normal hooks and reverts if anything fails.

- **Why it helps:** dependencies stay fresh, with time for a hijacked release to be noticed.
- **Limits:** it **commits to your current branch**. Pass `--no-update` to skip it.
- **Source:** [`dev-patch-update.ts`](scripts/dev-patch-update.ts)

### One rule set for every coding agent

`AGENTS.md` files hold the instructions, `.agents/skills` holds the procedures, and one hook guards both Claude Code and Codex. It blocks edits to generated and encrypted files and names the command to use instead.

- **Why it helps:** agents follow the same workflow, and fixes do not disappear at the next code generation.
- **Limits:** the hook sees edit tools, not shell commands.
- **Source:** [`AGENTS.md`](AGENTS.md), [`block-generated-edits.ts`](scripts/agent-hooks/block-generated-edits.ts)

### Worktrees for parallel work

A setup script prepares each Git worktree with a frozen install and queues installs so only two run at once. The matching skill covers integration and cleanup.

- **Why it helps:** several agents or branches can work side by side without saturating the disk.
- **Source:** [`setup-worktree.ts`](scripts/setup-worktree.ts), [`task-worktree`](.agents/skills/task-worktree/SKILL.md)

## Infrastructure and secrets

### A bootstrap that several repositories can share

One OpenTofu module creates what CI needs: the AWS role, state bucket, Cloudflare tokens and GitHub settings. Later repositories run `adopt` to import the account-wide objects the first one created. Its own state is encrypted, so it can be committed.

- **Why it helps:** CI cannot change its own permissions, and a second repository does not fail on "already exists".
- **Limits:** needs administrator credentials and changes real cloud and GitHub resources.
- **Source:** [`infra/cloud/bootstrap`](infra/cloud/bootstrap), [`bootstrap.ts`](scripts/bootstrap.ts), [`infra/README.md`](infra/README.md)

### AWS access without stored CI keys

CI assumes its role through GitHub's OIDC provider, and the role trusts only the exact GitHub environments that need it.

- **Why it helps:** there is no long-lived AWS key in CI to leak.
- **Limits:** the plan environment uses the same role as apply, so protect your workflows accordingly.
- **Source:** [`bootstrap/main.tf`](infra/cloud/bootstrap/main.tf), [`infra.yml`](.github/workflows/infra.yml)

### Secrets reviewed like code

Encrypted secrets live beside the code, with separate staging and production keys. `sops:add` grants access and re-encrypts the matching files. `sops:keys` refuses to generate a key when GitHub already has one that is missing locally.

- **Why it helps:** secret changes appear in review, and a new laptop cannot silently rotate the key CI depends on.
- **Source:** [`sops-add.ts`](scripts/sops-add.ts), [`sops-keys.ts`](scripts/sops-keys.ts), [guide](docs/development/secrets.md)

### Monitoring that watches itself

An alert covers refused and failed telemetry exports as well as missing targets.

- **Why it helps:** a broken pipeline does not look like a quiet system.
- **Limits:** no Alertmanager is configured, so alerts appear only in Prometheus.
- **Source:** [`alerts.yaml`](observability/alerts.yaml)

## Quick start

You need [Bun](https://bun.sh) 1.4.4 or later, plus PostgreSQL, Redis and RabbitMQ running locally on their default ports. Create an empty database called `example`, then adjust the credentials below.

```sh
git clone https://github.com/hyoretsu/ts-monorepo.git
cd ts-monorepo
bun install

cat > backend/.env <<'EOF'
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/example
REDIS_URL=redis://127.0.0.1:6379
RABBITMQ_URL=amqp://guest:guest@127.0.0.1:5672
APP_URL=http://localhost:5173
BETTER_AUTH_URL=http://localhost:3333
CORS_WHITELIST=http://localhost:5173
EOF
cat > frontend/.env <<'EOF'
VITE_API_URL=http://localhost:3333
VITE_APP_URL=http://localhost:5173
EOF
echo 'DATABASE_URL=postgresql://postgres:postgres@localhost:5432/example' > packages/sql/.env

bun -F sql export
bun -F sql migrate:deploy
bun run dev
```

Joining a project that uses the encrypted secrets, or making a copy of the template your own? `bun run onboard` sets up your key, access, local variables and cloud accounts step by step ([guide](docs/development/onboarding.md)).

The API runs on port 3333 and the web app on port 5173. A warning about a missing SOPS key is expected if you have not set one up.

To run the integration and end-to-end tests, use Docker with a local socket:

```sh
docker pull postgres:16
docker pull redis:7-alpine
docker pull rabbitmq:4-alpine
bun run test
```

## Before you adopt it

- **Replace the owner-specific values:** SOPS recipients, `CODEOWNERS`, `IMAGE_REPOSITORY` in `compose.production.yaml`, the image names and repository URL in `infra/kubernetes`, and the hostnames in `compose.yaml`.
- **Fill in the CI settings:** `VITE_API_URL` and `VITE_APP_URL` are empty in `.github/vars`, so app builds fail until you set them for both environments.
- **Create the GitHub Apps:** `bun run infra:bootstrap apps` sets up the one that may push releases to the protected `main` and the one that opens pull requests with fixes ([optional](docs/development/ai-workflows.md)).
- **Set your own auth secret:** in production the API refuses to start while `BETTER_AUTH_SECRETS` is missing or still the public development value.
- **Set `TRUSTED_PROXIES` to your proxy's network:** otherwise all users behind the proxy share one sign-in rate limit.
- **Review the external CI actions:** some workflows use `hyoretsu/gh-actions` at `@main`.
- **Expect scaffolding in places:** permissions, storage and database seeding are starting points, and the cloud and Kubernetes setup needs your own accounts.

## Repository map

| Path                              | Contents                                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| [`backend/`](backend)             | API, worker and webhook Lambda                                                                  |
| [`frontend/`](frontend)           | React app and Tauri shell                                                                       |
| [`packages/`](packages)           | Database, domain rules and observability                                                        |
| [`infra/`](infra)                 | OpenTofu, Kubernetes and production Compose configuration                                       |
| [`observability/`](observability) | Collector, dashboards and alerts                                                                |
| [`scripts/`](scripts)             | Development, secrets and test commands                                                          |
| [`docs/`](docs)                   | [Architecture](docs/architecture.md), [engineering rules](docs/engineering-rules.md) and guides |

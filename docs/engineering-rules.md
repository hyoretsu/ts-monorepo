# Template-specific engineering rules

Read before implementation or review. These rules supplement [AGENTS.md](../AGENTS.md); product/domain policies belong in [business-rules.md](business-rules.md). Adapt this file to each new project, preserving real paths and stack-specific constraints.

## Legacy database adoption

Fresh disposable databases replay the native graph with `bun run --cwd packages/sql migrate:deploy`. Historical Prisma 7 SQL remains immutable and is replayed only by the legacy compatibility scenario, not by normal startup. Native storage preserves JSONB, existing unique index names, check constraints, timestamp precision and Date values; legacy adoption does not alter application tables or data.

`packages/sql/scripts/adopt-legacy.ts` is deliberately limited to runner-owned localhost databases named exactly `<template_test_namespace>_legacy`. It rejects inherited/shared targets, snapshots application data, then uses the official `db sign --no-advance-ref` against the contract the historical SQL produces, which verifies the live schema before signing. `migrate:deploy` then brings the database to the current contract. It never repairs drift or signs a mismatching schema. The disposable E2E scenario proves fresh deployment, preserved legacy data/storage, repeat adoption and fail-closed unsigned/signed drift.

This test helper is not operator authorization. Adopting a developer, shared or production database requires separate explicit authorization for that exact target and command, review of schema-only verification and preserved-data evidence, then the supported signature workflow. Application startup and contract generation never perform adoption or signing. Deployment refs are environment state; disposable test refs must not be committed.

## Template architecture

- Use native Prisma 8 PostgreSQL contracts. The source contract is `packages/sql/src/contract.prisma`; `prisma contract emit` produces `out/prisma/contract.json` and `contract.d.ts`, then the custom generator produces `out/typebox/barrel.ts`. Version the native migration graph under `packages/sql/migrations/app` (with its snapshots under `packages/sql/migrations/snapshots`). Preserve `packages/sql/src/migrations` as immutable historical SQL, not the active migration graph.
- Compatibility invariant: Prisma CLI `8.0.0-rc.40` and `@prisma/orm-postgres` `8.0.0-rc.28` require root overrides pinning `@prisma/orm-toolchain` and `@prisma/orm-framework` to `8.0.0-rc.28`. Upgrade them together and follow the guides shipped in `@prisma/orm-postgres/skills/prisma-8/upgrading/app`, including their scripts: rc.26 recomputed every contract hash, and skipping its script leaves the migration graph unreachable. After an upgrade run `bun run --cwd packages/sql export` and `migration:check`. `packages/sql/src/migrate.ts` signs databases migrated by an older candidate again, once, through `legacy-hashes.json`; the user running it needs to create the `prisma` schema.
- Keep Elysia modules, useCases, repositories and TypeBox DTOs. Compose repository writes and outbox events through the shared UnitOfWork. Use the SQL runtime exports `db`, `DatabaseClient`, `withTransaction`, `afterCommit`, `queryRaw`, `executeRaw`, `closeDatabase`, `and` and `or`; ORM and builder work must share the active transaction. The remaining application raw SQL exceptions are the atomic outbox lease/claim CTE with `FOR UPDATE SKIP LOCKED` and the backlog count (`backend/src/shared/infra/outbox/PrismaOutbox.ts`) and PostgreSQL transaction-scoped advisory locks (`backend/src/modules/example/useCases/ProcessExample.ts`). Migration DDL and transaction-control statements remain SQL by design; ordinary CRUD and receipt projections use ORM/builder.
- Redis, RabbitMQ and worker are active by default. Use service-namespace.ts for every key, exchange and queue, including retry/DLQ; template is production, template_dev is non-production, SERVICE_NAMESPACE overrides both. Never reuse a production namespace in development.
- Declare every queue in `backend/src/shared/infra/broker/queues.ts`; the broker topology, the worker and the telemetry allow-list read it. Read client addresses only through `clientIp` (`TRUSTED_PROXIES`), and register process cleanup with `onShutdown`.
- External service calls may use the shared Redis-backed DistributedCircuitBreaker (`backend/src/shared/infra/DistributedCircuitBreaker.ts`). Name each dependency with a stable service identifier, explicitly classify successes/failures/ignored outcomes, and configure rolling window, minimum samples, failure ratio, open interval and probe lease. State is shared across workers; Redis unavailability denies calls rather than silently bypassing the breaker. A half-open permit is single-probe and leased, with fenced completions; expiry reopens the breaker for another cooldown, but does not cancel an in-flight operation. Closed-state permit completions are idempotent within the rolling window. Breakers do not retry operations, especially mutations. Use `inspect()` and transition callbacks for diagnostics, not as a substitute for handling denied calls.
- Inbound webhooks may be received by a Lambda that queues them in SQS for the worker; see [webhook edge](development/webhook-edge.md).
- Infrastructure lives in `infra/`: OpenTofu in `infra/cloud` (bootstrap, webhook-edge and webhook-domain modules, `envs/staging` and `envs/prod`), Kustomize and Argo CD in `infra/kubernetes`, production compose files in `infra/compose`. Every `*.enc.*` file ships value-less (key names only); see [secrets](development/secrets.md) and [delivery](development/cd.md).
- Broker delivery is at least once. Use transactional consumer receipts, idempotent handlers, bounded retries, DLQ and outbox publication confirms. Never publish a durable business event independently of its database transaction.
- Frontend uses Radix/ShadCN and Tailwind. Add primitives through ShadCN CLI and normalize component filenames to PascalCase. No BaseUI, Styletron, guest mode or IndexedDB synchronization is part of this base.
- Every modal uses Dialog with DialogBody/ScrollArea between fixed header/footer. Back closes the topmost modal; buttons/Escape/overlay consume its history step without shifting page/background scroll. Keep form body/footer inside the same form.
- Never close a modal with a bare `history.back()`. A modal reached by a direct link (e.g. a menu item shared on Instagram) has no previous app entry, so a raw back leaves it stuck open or exits the app/site instead of landing on the parent page; the same applies after an action such as add-to-bag, which must end on its explicit destination (the menu). Close only through the shared dialog-history helper (`frontend/src/lib/dialog-history.ts`): if the modal's own history entry exists, go back; otherwise `replace` the URL with the parent route (or the explicit post-action destination). A dialog kept in a query parameter gets this from `useUrlDialogSelection` and the `url` prop of `Dialog`.
- Loading another page preserves existing data, keys, container and scroll. Show incremental loading/error feedback after existing content; full skeletons belong to initial load/filter changes.
- Use ActionGroup and DialogFooter for right-aligned, wrapping actions; compact mobile actions stay side by side when they fit.
- CustomSelect automatically chooses the only enabled option through onChange when selection is absent or invalid. Count all options, including special options, before search filtering; preserve valid selection and never choose disabled options.
- Dynamic CustomSelect listings are searchable; special options stay first and visible during every search.
- Date selectors use DateField or DateRangePicker, never native date/month/week inputs or showPicker.
- Single-line fields share inputControlClassName; related columns use FormFieldRow. Mark required fields with RequiredMark, never label optional fields redundantly. Validate submitted native values before mutation to avoid stale debounced values.
- Pending mutations disable only overlapping records/actions. Reversible actions act immediately with toast feedback; permanent destructive actions use ConfirmActionButton with a three-second second-click confirmation.
- Keep all user-facing copy in locale resources. Use normal hyphens in UI, documentation and tests. Do not render raw enum values.
- Native association artifacts use configured application identifiers/domains. Never embed credentials or signing material. Generate SDK through sql export, backend export and frontend generate; never edit generated code.

## Continuous delivery

version-tagged stable releases, nightly builds from main, iOS signing and Google Play uploads.
version-tagged native releases, iOS signing and explicit Google Play promotion.
Keep app publication downstream of all selected platform builds and preserve
variant isolation in the template.

## Formatting and linting

Bun 1.4.4+ owns formatting through the root `bunfig.toml` `[fmt]` section. Use
`bun run format` to write formatting and `bun run format:check` to check it.
`bun run lint` checks remaining Biome/ESLint rules and Biome sorting assists;
`bun run lint:fix` applies their fixes and formats last. Keep Biome formatting,
import organization and class sorting disabled, including in nested presets,
so they cannot conflict with Bun. Preserve other lint rules and validation gates.

## API request timeouts

The shared SDK transport in `frontend/src/lib/api/client-api.ts` disables request
timeouts by default, including mutations. Resolve timeout after merging request
options with `options?.timeout ?? config.timeout ?? false`: an undefined timeout
resets Ky to its 10-second default. Explicit per-request deadlines and cancellation
remain supported. Never automatically retry mutations after transport failures:
a missing response does not prove that the backend rolled back the operation.

## Development migration reload

`bun run dev:up` (stop with `bun run dev:down`; never a bare `docker compose up`) runs the development stack of `compose.yaml` as four hardened containers: `prepare` (install, contract export, SDK generation, migrations), `backend`, `worker` and `frontend`. Services are unprivileged, read-only, without capabilities, and mount only the repository directories they read (never `.git`); SOPS secrets are decrypted on the host and each service receives only its own variables. See [the dev stack guide](development/dev-stack.md). Keep the backend processes on one schema lifecycle: a migration change restarts `prepare` only, which repeats the steps, and the services reload through their watchers.
PostgreSQL, Redis, RabbitMQ and the mail server come from outside and are configured through each package's `local.enc.env` (or `.env`): `DATABASE_URL`, `REDIS_URL`, `RABBITMQ_URL`, `MAIL_*`.
Compose derives container names from the project, so several checkouts can run side by side. The stack joins the external
`proxy` network (`docker network create proxy`) with Caddy labels for
`template.hyoretsu.com` (frontend, port 5173) and `template-api.hyoretsu.com` (API, port 3333); rename per project. Each site uses `caddy.import: "proxy {{upstreams PORT}}"`, the host `(proxy)` snippet (compression, rate limit, security headers, `vite_guard`, `X-Real-IP`), never a bare `caddy.reverse_proxy`; when a service also needs another import use `caddy.import_0`/`caddy.import_1`.
Each service probes only what it uses through `scripts/dev-healthcheck.sh` (see [the guide](development/dev-stack.md#health)):
`backend/scripts/dev-healthcheck.ts` takes the checks to run (`api`, `postgres`, `rabbitmq`, `redis`; none runs all), the
`frontend` probes Vite over HTTP and `prepare` reports a readiness marker. After three consecutive failures past the
five-minute start period (ten for `prepare`), the script terminates PID 1, so `restart: unless-stopped` recovers that service. The script
lives in `backend/scripts` so it resolves backend dependencies such as `amqplib`.

`scripts/dev-migration-watch.sh` polls `packages/sql/migrations`,
`packages/sql/src/contract.prisma` and `packages/sql/prisma.config.ts` every five seconds.
After two stable observations of changed contents, it terminates PID 1 of `prepare`;
`restart: unless-stopped` reruns its steps and migrations. No host watcher, attached
terminal, systemd or Docker socket mount is needed. Generated output and source-only
changes do not trigger container restarts; Bun/Vite keep their normal hot reload.
Migration `refs/` directories are ignored to prevent generated state from causing
restart loops. Contract changes alone do not create migrations; author and version
the corresponding native migration first.

When a project versions `packages/sql/migrations/app/refs/db.json` (the template itself ignores `refs/`), the file records the contract hash and data invariants at the end of the migration chain. A commit that adds or changes migrations or snapshots must also update it, in the same commit, so it reflects that commit's work; its hash must point to a committed or staged snapshot. Confirm the value by applying the chain to a disposable test database (never a remote or shared one); `migrate --advance-ref db` writes the resulting reference. Do not advance it for work outside the commit (another task's uncommitted migrations or snapshots), and never commit the temporary `deploy-*.json` references that interrupted runs leave beside it.

After updating an existing stack, run `bun run dev:up` (it passes `--remove-orphans`) to replace the old single `dev`
service. This runs migrations against the configured database; remote/shared
databases still require explicit per-instance authorization.

## Mobile keyboard avoidance

Shared dialogs follow the VisualViewport height and offset, keeping headers and
footers above the software keyboard. Popovers must also fit that viewport, including
searchable selectors. Keep option lists shrinkable inside ScrollArea. Focus recovery
may scroll only the input's own ScrollArea, never a background page or parent modal.

## OpenTelemetry

Telemetry is opt-in: the backend SDK is enabled only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, and web/Tauri builds enable theirs by default in production (`VITE_OTEL_ENABLED` overrides). API and worker initialize the SDK before importing application modules (`main.ts` and `worker.ts` import `api.ts` and `worker-app.ts`); the development preload and the release build (`backend/scripts/build.ts`) share one backend AST transform, and React functions stay outside it. SQL instrumentation sits at the physical `pg` boundary in `packages/sql`. Do not export SQL parameters, raw results, credentials, private documents or business values, and keep metric labels to technical, finite attributes. The outbox always writes the nullable `OutboxEvent.telemetryContext` column. Web and Tauri export only a restricted trace subset through the `/telemetry/traces` gateway; keep Collector URLs and credentials private. Service names are `<project>-api|worker|web|tauri` from `projectName` (backend `service-namespace.ts`) and `frontend/src/lib/observability.ts`. See [observability configuration and operations](development/observability.md).

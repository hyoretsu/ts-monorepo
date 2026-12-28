# Secrets (SOPS + age)

Secrets that must live in the repository are committed **encrypted** with [SOPS](https://github.com/getsops/sops)
and [age](https://github.com/FiloSottile/age). Plaintext never enters the repository: the pre-commit validator
(`scripts/validate-staged.ts`) rejects `.env` files (except `*.example`), `*.dec.*` files and `*.enc.*` files that are
not SOPS output, and agents cannot write `*.enc.*` or `*.dec.*` (`scripts/agent-hooks/block-generated-edits.ts`).

The template ships the conventions, the tooling, a `.sops.yaml` and **value-less** encrypted files: every file in the table
below exists with its key names only (empty values), so they act like a `.env.example`. The only recipient is the
maintainer's personal public key. A project adds its own recipients (see [Adding recipients](#sopsyaml-and-adding-recipients)) and then
fills the values with `sops`.

## Files

| File                                                | Consumer                                                  | Decrypted by                    | age recipients (template: personal only) |
| --------------------------------------------------- | --------------------------------------------------------- | ------------------------------- | ---------------------------------------- |
| `infra/kubernetes/overlays/staging/secret.enc.yaml` | Secret `ts-monorepo-env`, namespace `ts-monorepo-staging` | sops-secrets-operator           | personal, staging                        |
| `infra/kubernetes/overlays/prod/secret.enc.yaml`    | Secret `ts-monorepo-env`, namespace `ts-monorepo-prod`    | sops-secrets-operator           | personal, prod                           |
| `infra/compose/production.enc.env`                  | `compose.production.yaml` (`.env`)                        | `sops decrypt` on the host      | personal, prod                           |
| `.github/secrets/staging.enc.yaml`                  | nightly and CI workflows                                  | `.github/actions/sops-env`      | personal, staging                        |
| `.github/secrets/prod.enc.yaml`                     | stable workflows                                          | `.github/actions/sops-env`      | personal, prod                           |
| `backend/dev.enc.env`, `frontend/dev.enc.env`       | local `dev` (replaces `.env`)                             | `sops-run`, `scripts/dev-up.ts` | personal                                 |
| `{backend,frontend,packages/sql}/local.enc.env`     | per-person variables (replace `.env`); **untracked**      | `sops-run`                      | personal                                 |
| `infra/cloud/bootstrap.enc.env`                     | OpenTofu bootstrap (`bun run infra:bootstrap`)            | `scripts/with-secrets.ts`       | personal                                 |

The shipped key names:

- `backend/dev.enc.env`, `infra/compose/production.enc.env` and the Kubernetes `SopsSecret`s: the sensitive and
  contributor-shared variables of the backend (`backend/src/env.ts`; `BETTER_AUTH_SECRETS`, `SMTP_*`, `RESEND_API_KEY`, `S3_*`,
  `WEBHOOK_QUEUE_URL`, and `WEBHOOK_SECRET` for the webhook sources a project registers), plus, for the deployed environments, the ones a container needs (`API_URL`,
  `APP_URL`, `BETTER_AUTH_URL`, `CORS_WHITELIST`, `DATABASE_URL`, `RABBITMQ_URL`, `REDIS_URL`; compose also `NODE_ENV`).
- `frontend/dev.enc.env`: `ANDROID_SHA256_FINGERPRINTS`, `APP_IDENTIFIER`, `APPLE_TEAM_ID`, `VITE_CDN_URL`.
- `.github/secrets/<environment>.enc.yaml`: `ANDROID_*` and `IOS_*` signing material, `PLAY_SERVICE_ACCOUNT_JSON`,
  `TAURI_SIGNING_PRIVATE_KEY[_PASSWORD]`, `DATABASE_URL`, `GRAFANA_TOKEN`
  and `WEBHOOK_SECRET` (read by `infra.yml` as `TF_VAR_webhook_secret`).
- `infra/cloud/bootstrap.enc.env`: `CLOUDFLARE_API_TOKEN`, `GITHUB_TOKEN`, `TF_SECRET`, `TF_VAR_cloudflare_account_id`,
  `TF_VAR_prod_reviewer_ids`. Add `TF_VAR_base_domain` (required) with `sops`; `bun run infra:bootstrap apps` adds
  `TF_VAR_release_app_id`, `TF_VAR_release_app_private_key`, `TF_VAR_workflows_app_id` and `TF_VAR_workflows_app_private_key`. The
  [workflows that run an agent](ai-workflows.md) also need `TF_VAR_omniroute_url` and `TF_VAR_omniroute_api_key`.

A key that lives in a `dev.enc.env` is not repeated in that package's `.env.example`, which keeps only per-person variables.
Empty values are ignored by `sops-run` and by `.github/actions/sops-env`, so the shipped files change no behavior until filled.
Rename or drop keys a project does not use (for example `WEBHOOK_SECRET` without the webhook edge).

## Conventions

- `*.enc.<ext>`: SOPS ciphertext, committed (`secret.enc.yaml`, `production.enc.env`, `staging.enc.yaml`).
- `*.dec.<ext>`: decrypted output, gitignored and never produced by agents. Prefer `sops exec-env` or `sops decrypt`
  to stdout over any file.
- `.env`: local development only, gitignored.
- Agents never decrypt to files, print or commit secrets, and edit `*.enc.*` only through `sops`.

## Keys

Keys are age X25519 pairs (`age-keygen -pq=false`; some SOPS consumers do not read post-quantum recipients). Use one
key per trust boundary (for example `personal`, `staging`, `prod`) so a compromised environment cannot read the others.

- The private keys live **outside** the repository, e.g. `~/.config/sops/age/<name>.txt`: `personal.txt` (shared by all your
  projects) and `<repo>-staging.txt`/`<repo>-prod.txt` per project, the latter two created by `bun run infra:bootstrap`. Back them up offline:
  losing a key means losing every file it can decrypt.
- `sops` reads `~/.config/sops/age/keys.txt` by default (or `SOPS_AGE_KEY_FILE`); keep the keys you work with there.
- Every file should also list the maintainer's personal key as a recipient, so any file can be edited locally.

## `.sops.yaml` and adding recipients

`.sops.yaml` maps each path to its recipients (public keys only). The template's lists only the maintainer's personal key
(a public key, safe to commit) for every file above. A project adds its own recipients per environment: put the staging
and prod public keys in the `age` field of the matching rules (comma separated, personal key first), for example

```yaml
- path_regex: ^\.github/secrets/staging\.enc\.yaml$
  age: >-
      age1<personal public key>,
      age1<staging public key>
```

then run `sops updatekeys <file>` on every file the rule matches, or let `bun run sops:add` do both for a new key (see
[Access](#access-who-can-read-who-can-grant)). Replace the personal key as well when the project has a
different maintainer: re-key every file with `sops updatekeys`. Kubernetes `SopsSecret` rules carry
`encrypted_suffix: Templates`, so names and namespaces stay reviewable and only the values are encrypted.

## Access: who can read, who can grant

`.sops.yaml` is only the configuration `sops` reads when it **creates** or **re-keys** a file. The real access list (the
recipients) lives in the header of each encrypted file, so editing `.sops.yaml` alone grants nothing. Adding a recipient
to a file takes `sops updatekeys`, which needs the private key of a **current** recipient: a person who cannot read a file
cannot add themselves to it. Granting access therefore always passes through someone who already has it, and the risk to
manage is review, not self-service. Keep `.sops.yaml` and `*.enc.*` under required review (CODEOWNERS plus branch
protection), and re-key only after confirming whose key it is.

`bun run onboard` ([guide](onboarding.md)) does step 1 below and prints the command of step 2 for the teammate to send you.

Adding a teammate or a new cluster/CI identity:

1. They generate their own key and send you only the public key (`age1...`): `age-keygen -pq=false -o ~/.config/sops/age/keys.txt`
   (`age-keygen -y <file>` prints the public key again). The private key never leaves their machine.
2. You grant exactly the files they need, `--to` takes a substring of a rule path (or `all`) and is required on purpose:

    ```sh
    bun run sops:add age1... --to dev --dry-run   # shows the rules and files it would touch
    bun run sops:add age1... --to dev             # asks, edits .sops.yaml, runs `sops updatekeys` on those files
    ```

    A developer usually gets `dev`; staging/prod files and `bootstrap.enc.env` stay with the owners. The command can be repeated
    safely, rejects private keys and post-quantum keys (SOPS does not read them), and never reads or prints a secret value.

3. Commit `.sops.yaml` and the re-keyed files together; the teammate pulls and runs `sops backend/dev.enc.env`.

Removing someone is manual on purpose: delete their key from `.sops.yaml`, run `sops updatekeys <file>`, then rotate the values
they could read (git history keeps the old ciphertext). Encrypted files do not merge by hand: on a conflict keep one side and
redo the other side's edit with `sops`.

## Everyday use

```sh
sops .github/secrets/staging.enc.yaml                         # edit in $EDITOR, re-encrypted on save
sops decrypt .github/secrets/staging.enc.yaml | less           # read only; never redirect to a file in the repository
sops set .github/secrets/staging.enc.yaml '["API_TOKEN"]' '"value"'
sops exec-env path/to/file.enc.env 'command'                # run a command with the values as environment
```

Add a key to a file with `sops set <file> '["KEY"]' '""'` (YAML) or by editing it. Kubernetes files keep keys under
`spec.secretTemplates[0].stringData`. `.github/secrets/*.enc.yaml` hold flat string values; binary material (keystore, `.p12`,
provisioning profile) goes in as base64. Rotating a value that a removed recipient could read means changing the value itself,
not only the recipients.

## Local development and bootstrap

`bun run dev` in `backend` and `frontend` goes through [`sops-run`](https://www.npmjs.com/package/sops-run) (root dev dependency),
which decrypts `dev.enc.env` in memory and starts the command with those variables: no plaintext `.env` on disk. Each variable
resolves on its own, first match wins (change it with `--order`, see `sops-run --help`):

1. `dev.enc.env` (empty values are ignored);
2. the machine environment;
3. the local `.env`, which Bun and Vite load themselves for variables the process does not define.

A missing file, a missing `sops` or a failed decryption (no key) only skips step 1, with a one-line warning, so contributors and
CI without the key keep working with their own environment or `.env`.
The template ships a value-less `dev.enc.env` per package (see [Files](#files)): fill it with `sops backend/dev.enc.env`, and keep only
per-person variables (database URLs, ports, local flags) in `.env` / `.env.example` or in `local.enc.env`.

The per-person variables (database, Redis and RabbitMQ URLs, ports, local flags) that used to live in `.env` can be encrypted too, in
an untracked `local.enc.env` beside each `dev.enc.env` (`backend`, `frontend`, `packages/sql`; gitignored, same personal key), so no
plaintext env file has to exist. `sops-run` (1.1.0+) loads `local.enc.env` from the working directory automatically when present
(silently skipped otherwise, like `.env`) and layers it over the explicit files, so it wins over `dev.enc.env`; the `dev` scripts
only name `dev.enc.env` (`-l/--local <path>` adds other per-person files, `--no-local` disables it). The development stack (`bun run dev:up`, see [the dev stack guide](dev-stack.md)) reads the same two files on the host and gives every container only its own variables; a container never sees `sops`, the age key or a plaintext `.env`.

Migrate an existing `.env` once, then delete it. Pipe it through `scripts/dotenv-unquote.ts`: Bun and Vite strip the quotes of
`KEY="value"` when they load a `.env`, but SOPS keeps a dotenv value verbatim, so encrypting the file as is would hand the
application `"value"` with the quotes included (a quoted `DATABASE_URL` then fails with `getaddrinfo ENOTFOUND`). The output is
ciphertext, so it may be written inside the repository:

```sh
for pkg in backend frontend packages/sql; do
  bun scripts/dotenv-unquote.ts "$pkg/.env" |
    sops encrypt --filename-override "$pkg/local.enc.env" --input-type dotenv --output-type dotenv /dev/stdin > "$pkg/local.enc.env"
done
shred -u backend/.env frontend/.env packages/sql/.env
sops backend/local.enc.env   # edit later; keep each .env.example in sync with the variable names
```

Shared values (`dev.enc.env`) migrate the same way with `--filename-override <pkg>/dev.enc.env`.

Other commands that need the variables run the same way: `sops-run dev.enc.env -- bun run <script>`. `sops-run` also takes
several files (dotenv, yaml, json, ini) and a custom `--order`. It spawns its command without a shell, so keep `&&` chains outside it or wrap
them with `sh -c "..."`.

`infra/cloud/bootstrap.enc.env` holds `CLOUDFLARE_API_TOKEN`, `GITHUB_TOKEN` and `TF_SECRET`; the bootstrap `tofu` run
(`bun run infra:bootstrap`, see [the continuous delivery guide](cd.md#bootstrap-opentofu)) goes through the same
`scripts/with-secrets.ts`, a thin wrapper over `sops-run` (same resolution, so each variable also falls back to the machine
environment and a local `.env`). It adds one thing: `TF_SECRET`, the OpenTofu state passphrase, is expanded into the `TF_ENCRYPTION`
key provider. `TF_SECRET` may also come from the machine environment (see `cd.md` for the trade-off of keeping it in SOPS). The AWS
credentials come from the CLI (see `cd.md`).

## Kubernetes (sops-secrets-operator)

`infra/kubernetes/argocd/sops-operator.yaml` installs the operator (Helm chart pinned) into the namespace `sops-operator`;
`overlays/*/secret.enc.yaml` is a regular resource of each overlay, so Argo CD applies the `SopsSecret` and the operator
creates the Secret `ts-monorepo-env`. The Deployments, the worker and the PreSync migrate Job read it with
`envFrom: ts-monorepo-env`. The files are a `SopsSecret` (`isindir.github.com/v1alpha3`); only `spec.secretTemplates` is encrypted
(`encrypted_suffix: Templates`).

One-time bootstrap (by a person; nothing here is automated):

1. Create the key Secret. If staging and prod run in the same cluster the operator holds both keys:

    ```sh
    kubectl create namespace sops-operator
    cat ~/.config/sops/age/<repo>-staging.txt ~/.config/sops/age/<repo>-prod.txt |
      kubectl -n sops-operator create secret generic sops-age-keys --from-file=keys.txt=/dev/stdin
    ```

2. `kubectl apply -f infra/kubernetes/argocd/project.yaml -f infra/kubernetes/argocd/sops-operator.yaml`.
3. Fill the real values: `sops infra/kubernetes/overlays/<env>/secret.enc.yaml`, commit, push.
4. Migrating from a hand-made Secret: delete `ts-monorepo-env` right before the first sync (running pods keep their loaded
   environment). The PreSync migrate Job runs before the `SopsSecret` exists on the first sync, so create the Secret first with
   `argocd app sync ts-monorepo-<env> --resource isindir.github.com:SopsSecret:ts-monorepo-env`, then sync normally. The same applies
   to a brand-new namespace.

Isolation between staging and prod is at the repository and CI level; inside a shared cluster the operator can decrypt both.
The shipped files have empty values: never sync them to an environment that is already running, because the operator would
replace the working Secret with them.

## Compose (production host)

`compose.production.yaml` reads `env_file: .env`, and `sops exec-env` would only set the environment of the compose CLI, not of
the containers, so decrypt to the file for the deploy and delete it afterwards:

```sh
export SOPS_AGE_KEY_FILE=/path/to/prod.txt
(umask 077 && sops decrypt --output .env infra/compose/production.enc.env)
docker compose -f compose.production.yaml pull && docker compose -f compose.production.yaml up -d
shred -u .env
```

The host needs `sops` and the `prod` age key. `.env` is gitignored.

## GitHub Actions

`.github/actions/sops-env` installs a pinned, checksum-verified SOPS, decrypts `.github/secrets/<environment>.enc.yaml`
(flat string values, base64 for binary material), masks every value and exports the non-empty ones to the following
steps through `GITHUB_ENV`. Empty values are skipped, which keeps optional features off.

```yaml
steps:
    - uses: actions/checkout@<pinned sha>
    - name: Load SOPS secrets
      uses: ./.github/actions/sops-env
      with:
          environment: staging
          age-key: ${{ secrets.SOPS_AGE_KEY_STAGING }}
    - run: ./deploy.sh # reads values as env.API_TOKEN, ${{ env.API_TOKEN }}
```

- The only secrets left in GitHub for this are the age private keys, `SOPS_AGE_KEY_STAGING` (contents of the staging key file)
  and `SOPS_AGE_KEY_PRODUCTION` (contents of the prod one). `bun run infra:bootstrap apply` creates both when they do not exist
  (`scripts/sops-keys.ts`, also `bun run sops:keys`): a key per project and environment at `~/.config/sops/age/<repo>-<environment>.txt`,
  granted on that environment's files and stored with `gh secret set`, never in the OpenTofu state.
- Keep out of the encrypted files whatever is needed before decryption or issued by GitHub: `GITHUB_TOKEN`, OIDC roles
  and the repository variables written by the bootstrap.
- Never call the action from a `pull_request` workflow that runs fork code.
- Secrets are read from the commit the workflow runs on: change a value with a normal commit of the encrypted file.
- Not migrated, because they are needed before any decryption or issued by GitHub: `GITHUB_TOKEN`, the OIDC role, the R2
  credentials written by `infra/cloud/bootstrap` and the repository variables it writes (`INFRA_ROLE_ARN`, `AWS_REGION`,
  `R2_ENDPOINT`, `TOFU_STATE_BUCKET`, `S3_BUCKET`, `S3_ENDPOINT`, `VITE_CDN_URL`) and the S3 credentials of the public files bucket.
- Non-secret per-environment settings (`VITE_API_URL`, `S3_PREFIX`, `GRAFANA_URL`, ...) live in the committed
  `.github/vars/<environment>.env`, which the same action loads before decrypting (the table is in [the CD guide](cd.md#per-environment-variables)).
- A workflow that needs a value adds the action after checkout and reads `env.X`.

Which workflow loads which environment:

| Workflow                                                      | Environment                                                                                           |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `images.yml`, `grafana-dashboards.yml`, `infra.yml` `staging` | `staging` (`SOPS_AGE_KEY_STAGING`)                                                                    |
| `apps-plan.yml`, `apps.yml`, `apps-publish.yml`               | `inputs.channel` (`nightly` → `staging`, `stable` → `prod`), including the Google Play upload         |
| `infra.yml` `prod`                                            | `prod` (`SOPS_AGE_KEY_PRODUCTION`)                                                                    |
| `stable.yml` `preflight`                                      | `prod` (`SOPS_AGE_KEY_PRODUCTION`); it also reaches the `apps*.yml` workflows with `secrets: inherit` |
| `ci.yml`                                                      | none                                                                                                  |

GitHub secrets that remain besides the two age keys: `GITHUB_TOKEN`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` (written by
`infra/cloud/bootstrap`, read by `infra.yml` to open the state backend), `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` (also written by the
bootstrap: the public files bucket's token, read by `apps-publish.yml`), `RELEASE_APP_ID` and `RELEASE_APP_PRIVATE_KEY`
(written by the bootstrap, read by `stable.yml`), and `DATABASE_URL` for `checks.yml`, only needed for template variants (pull requests
never run the SOPS action). Two environments, usable only from `main`, hold what a single job may see: `workflows-app`
(`WORKFLOWS_APP_ID`, `WORKFLOWS_APP_PRIVATE_KEY`) and `ai-workflows` (`OMNIROUTE_URL`, `OMNIROUTE_API_KEY`), both written by the
bootstrap and read by `fix-ci.yml`.

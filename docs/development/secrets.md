# Secrets (SOPS + age)

Secrets that must live in the repository are committed **encrypted** with [SOPS](https://github.com/getsops/sops)
and [age](https://github.com/FiloSottile/age). Plaintext never enters the repository: the pre-commit validator
(`scripts/validate-staged.ts`) rejects `.env` files (except `*.example`), `*.dec.*` files and `*.enc.*` files that are
not SOPS output, and agents cannot write `*.enc.*` or `*.dec.*` (`scripts/agent-hooks/block-generated-edits.ts`).

The template ships the conventions and tooling only. It contains no `.sops.yaml`, no encrypted file and no key: each
project creates its own, because the recipients are that project's owner keys.

## Conventions

- `*.enc.<ext>`: SOPS ciphertext, committed (`secret.enc.yaml`, `production.enc.env`, `beta.enc.yaml`).
- `*.dec.<ext>`: decrypted output, gitignored and never produced by agents. Prefer `sops exec-env` or `sops decrypt`
  to stdout over any file.
- `.env`: local development only, gitignored.
- Agents never decrypt to files, print or commit secrets, and edit `*.enc.*` only through `sops`.

## Keys

Keys are age X25519 pairs (`age-keygen -pq=false`; some SOPS consumers do not read post-quantum recipients). Use one
key per trust boundary (for example `personal`, `staging`, `prod`) so a compromised environment cannot read the others.

- The private keys live **outside** the repository, e.g. `~/.config/sops/age/<name>.txt`. Back them up offline:
  losing a key means losing every file it can decrypt.
- `sops` reads `~/.config/sops/age/keys.txt` by default (or `SOPS_AGE_KEY_FILE`); keep the keys you work with there.
- Every file should also list the maintainer's personal key as a recipient, so any file can be edited locally.

## Creating `.sops.yaml`

`.sops.yaml` maps each path to its recipients (public keys only):

```yaml
creation_rules:
    - path_regex: ^\.github/secrets/beta\.enc\.yaml$
      age: >-
          age1<personal public key>,
          age1<staging public key>
    - path_regex: ^\.github/secrets/stable\.enc\.yaml$
      age: >-
          age1<personal public key>,
          age1<prod public key>
    - path_regex: ^(backend|frontend)/dev\.enc\.env$
      age: age1<personal public key>
    - path_regex: ^(backend|frontend|packages/sql)/local\.enc\.env$
      age: age1<personal public key>
    - path_regex: ^infra/cloud/bootstrap\.enc\.env$
      age: age1<personal public key>
```

For Kubernetes `Secret`/`SopsSecret` manifests add `encrypted_suffix: Templates` (or `encrypted_regex`) so names and
namespaces stay reviewable and only the values are encrypted.

## Everyday use

```sh
sops .github/secrets/beta.enc.yaml                         # edit in $EDITOR, re-encrypted on save
sops decrypt .github/secrets/beta.enc.yaml | less           # read only; never redirect to a file in the repository
sops set .github/secrets/beta.enc.yaml '["API_TOKEN"]' '"value"'
sops exec-env path/to/file.enc.env 'command'                # run a command with the values as environment
```

Adding a recipient: edit `.sops.yaml`, then run `sops updatekeys <file>` on every file of the rule. Rotating a value
that a removed recipient could read means changing the value itself, not only the recipients.

## Local development and bootstrap

`bun run dev` in `backend` and `frontend` goes through [`sops-run`](https://www.npmjs.com/package/sops-run) (root dev dependency),
which decrypts `dev.enc.env` in memory and starts the command with those variables: no plaintext `.env` on disk. Each variable
resolves on its own, first match wins (change it with `--order`, see `sops-run --help`):

1. `dev.enc.env` (empty values are ignored);
2. the machine environment;
3. the local `.env`, which Bun and Vite load themselves for variables the process does not define.

A missing file, a missing `sops` or a failed decryption (no key) only skips step 1, with a one-line warning, so contributors and
CI without the key keep working with their own environment or `.env`.
The template ships no `dev.enc.env`: create one per package with `sops backend/dev.enc.env` once the project has its `.sops.yaml`, and keep only
per-person variables (database URLs, ports, local flags) in `.env` / `.env.example` or in `local.enc.env`.

The per-person variables (database, Redis and RabbitMQ URLs, ports, local flags) that used to live in `.env` can be encrypted too, in
an untracked `local.enc.env` beside each `dev.enc.env` (`backend`, `frontend`, `packages/sql`; gitignored, same personal key), so no
plaintext env file has to exist. `sops-run` (1.1.0+) loads `local.enc.env` from the working directory automatically when present
(silently skipped otherwise, like `.env`) and layers it over the explicit files, so it wins over `dev.enc.env`; the `dev` scripts
only name `dev.enc.env` (`-l/--local <path>` adds other per-person files, `--no-local` disables it).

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

## GitHub Actions

`.github/actions/sops-env` installs a pinned, checksum-verified SOPS, decrypts `.github/secrets/<channel>.enc.yaml`
(flat string values, base64 for binary material), masks every value and exports the non-empty ones to the following
steps through `GITHUB_ENV`. Empty values are skipped, which keeps optional features off.

```yaml
steps:
    - uses: actions/checkout@<pinned sha>
    - name: Load SOPS secrets
      uses: ./.github/actions/sops-env
      with:
          channel: beta
          age-key: ${{ secrets.SOPS_AGE_KEY_BETA }}
    - run: ./deploy.sh # reads values as env.API_TOKEN, ${{ env.API_TOKEN }}
```

- The only secrets left in GitHub for this are the age private keys (for example `SOPS_AGE_KEY_BETA` and
  `SOPS_AGE_KEY_STABLE`, one per channel).
- Keep out of the encrypted files whatever is needed before decryption or issued by GitHub: `GITHUB_TOKEN`, OIDC roles
  and every `vars.*`.
- Never call the action from a `pull_request` workflow that runs fork code.
- Secrets are read from the commit the workflow runs on: change a value with a normal commit of the encrypted file.
- The existing workflows still read plain GitHub secrets. Migrate a workflow by creating the project's `.sops.yaml` and
  `.github/secrets/<channel>.enc.yaml` with `sops`, adding the action after checkout and replacing `secrets.X` with
  `env.X` for the migrated values.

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

## Local development

`bun run dev` in `backend` and `frontend` runs through [`sops-run`](https://www.npmjs.com/package/sops-run) (root dev
dependency): it decrypts the package's `dev.enc.env` in memory and starts the command with those variables, so no plaintext
`.env` is needed for shared secrets. Each variable resolves on its own, first match wins:

1. `dev.enc.env` (empty values are ignored);
2. the machine environment;
3. the local `.env`.

Change the priority with `--order`, add more files (dotenv, yaml, json, ini) or other `.env` files with `-d`; see
`sops-run --help`. A missing file, a missing `sops` or a failed decryption (no key) only skips that file, with a one-line
warning, so contributors and CI without the key keep working with their own environment or `.env`. The template ships no
`dev.enc.env`: create one per package with `sops backend/dev.enc.env` once the project has its `.sops.yaml`, and keep only
per-person variables (database URLs, ports, local flags) in `.env` / `.env.example`.

Other commands that need the variables run the same way: `sops-run dev.enc.env -- bun run <script>`.

Each package may also have an untracked, gitignored `local.enc.env` beside `dev.enc.env` (encrypted with the same personal
age key) holding per-person variables. `sops-run` loads it automatically when present and silently skips it otherwise; it
is layered over the explicit files, so it wins over `dev.enc.env`. Use `-l/--local <path>` (repeatable) for other local
files and `--no-local` to skip them. `sops-run` spawns its command without a shell, so keep `&&` chains outside it or wrap
them with `sh -c "..."`.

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

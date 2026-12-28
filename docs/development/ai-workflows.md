# AI workflows

Workflows that let Claude Code change the repository. Nothing is merged on its own: each one ends in a pull request for review. They stay
off until a person provides their credentials ([setup](#setup)).

Every workflow that runs an agent takes its model and effort from `AI_MODEL` and `AI_EFFORT` in `.github/vars/staging.env`, never from
variables of its own, and runs it through `askClaude` (`scripts/testing/agent-patch.ts`): file tools only, no shell.

The gateway key and the app's key live in separate environments (`ai-workflows`, `workflows-app`), usable only from `main`, so no job
sees both.

## Setup

By a person, once:

1. Create an OmniRoute key only for this, limited if possible, and add it with `sops infra/cloud/bootstrap.enc.env` as
   `TF_VAR_omniroute_api_key`, next to `TF_VAR_omniroute_url` (HTTPS address, without `/v1`).
2. `bun run infra:bootstrap apply` (creates any missing [GitHub Apps](cd.md#github-apps) first, then applies).

`apply` creates the `ai-workflows` environment only when all of it exists, and no agent runs without that environment.

## Fixing failed CI runs

`.github/workflows/fix-ci.yml` runs when the `ci.yml` run of a main push does not pass, and reads its `ci-failures` report
([CI gate](cd.md#ci-gate-and-images)). Pull requests get the report only: their code never runs near the credentials.

1. `find` decides what to do. If every job failed before its check ran (setup, network, runner), the failed jobs run again once, unless
   `main` has moved; this needs no setup. Otherwise it looks for a fix. A fix that is still open is continued: the work starts from its
   branch with `main` merged in, and the new commit goes to the same pull request with a comment. It is left alone if it conflicts with
   `main` or changes anything outside application code. When only the script tests failed there is nothing a fix may change.
2. `fix` repeats the failed checks on that code. If they pass, the failure was flaky or is already fixed, and it stops there. If not,
   Claude Code gets the report and the output. `scripts/testing/fix-check.ts` limits it to application code and tests: no dependencies,
   configuration, branding, migrations, workflows or performance checks, and no skipped or removed tests, removed assertions or silenced
   checks. The failed checks and the types must then pass; problems go back to the model up to twice.
3. `pull-request` checks the patch again on a clean checkout, without executing it, and opens the pull request, whose own CI runs everything.

Failures of a brand variant are repeated with the default brand, because the job does not get the database that holds the branding. One
that only happens with the variant therefore passes there and is left to a person.

To fix a run now: `gh workflow run fix-ci.yml -f run=<run id>`.

## Release notes

The `notes` job in `.github/workflows/apps-publish.yml` runs `.github/scripts/release-notes.py` after the native app builds finish (only when a
release will actually be published) and the `ai-workflows` environment exists. It collects commits since the previous `r<rev>` tag (for
nightly) or the previous `vX.Y.Z` tag (for stable) — using compact one-line chunks and a consolidation pass for large ranges — calls
OmniRoute (`/v1/messages`) with `AI_MODEL` from `.github/vars/staging.env`, and uploads `release-notes/notes.md`. The `release` job uses
it for the GitHub release body (appended to the nightly header, or as the stable release body) and falls back to the default notes if
the environment is not configured or the gateway fails.

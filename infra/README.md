# Infrastructure

Everything that describes where the project runs, grouped by what it provisions:

- `cloud/`: cloud resources as OpenTofu (`bootstrap/` applied by hand, `modules/webhook-edge`, `modules/webhook-domain`, `envs/staging`, `envs/prod`, `grafana` for the dashboards).
- `kubernetes/`: Kustomize manifests (`base/`, `overlays/`) and the Argo CD `AppProject` and `Application`s (`argocd/`).
- `compose/`: files mounted by `compose.production.yaml`, and its encrypted environment (`production.enc.env`).

Delivery rules: [`docs/development/cd.md`](../docs/development/cd.md). Secrets: [`docs/development/secrets.md`](../docs/development/secrets.md).
Every `*.enc.*` file here ships value-less (key names only): fill the values with `sops`.

Local, read-only check of the cloud code (never apply from a laptop):

```sh
bun run export --cwd backend            # builds backend/out/lambda/webhooks/index.mjs
cd infra/cloud/envs/staging
tofu init -backend=false && tofu validate
```

# o11y-lab

A local **observability home lab** for experimenting with an open-source
telemetry stack on Kubernetes. Everything runs on a multi-node
[kind](https://kind.sigs.k8s.io/) cluster so you can iterate quickly on a
laptop, entirely with open-source components.

## Stack

| Component | Role | Status |
|-----------|------|--------|
| **kind** | Local multi-node Kubernetes cluster (1 control-plane + 3 workers) | ✅ Done |
| **Prometheus** | Metrics collection & storage | ✅ Done |
| **Grafana** | Dashboards & visualization | ✅ Done |
| **Thanos** | Long-term metrics storage & global query view | ✅ Done |
| **MinIO** | S3-compatible object storage for the Thanos block store | ✅ Done |
| **Loki** | Log aggregation | ✅ Done |
| **OpenTelemetry Collector** | Community k8s distro (Helm) shipping pod logs → Loki with k8s metadata | ✅ Done |
| **OpenTelemetry Collector (custom)** | Custom distro built with [OCB](https://opentelemetry.io/docs/collector/custom-collector/) | ⬜ Planned |

## Prerequisites

- [docker](https://docs.docker.com/get-docker/)
- [kind](https://kind.sigs.k8s.io/docs/user/quick-start/#installation)
- [kubectl](https://kubernetes.io/docs/tasks/tools/)
- [helm](https://helm.sh/docs/intro/install/)

## Quick start

```bash
# Create the kind cluster (1 control-plane + 3 workers)
make cluster-up

# Check the cluster is healthy
make cluster-status

# Deploy the monitoring stack (MinIO + Prometheus + Grafana + Thanos)
make monitoring-up

# Open Grafana at http://localhost:30080 (admin / passpass)
make grafana

# Tear it down when you're done
make cluster-down
```

Run `make help` to see all available targets. See
[`monitoring/README.md`](monitoring/README.md) for the metrics stack details.

## Architecture docs

The [`docs/`](docs/) site documents the lab in two linked views, served locally
with:

```bash
make docs      # → http://localhost:8000  (handbook at /guide.html)
```

- **Written handbook** ([`docs/guide.html`](docs/guide.html)) — a traditional,
  sectioned reference (like library docs): overview, commands, a full
  per-component reference, an annotated configuration reference, the design
  decisions behind the stack, an operations runbook, and the roadmap.
- **Interactive map** ([`docs/index.html`](docs/index.html)) — a drill-down
  diagram, component inventory, pipeline views, and roadmap.

Both render entirely from `docs/data/architecture.js` (the single source of
truth) and auto-sync version numbers from the Makefile, so they stay current as
the lab evolves — **whenever the project changes, update `architecture.js` and
both views follow.**

## Automated dependency updates

Component versions are pinned: the Helm **chart** versions in the `Makefile`
(`KPS_VERSION`, `LOKI_VERSION`, `OTELCOL_VERSION`) and the collector **image**
tag in [`otel-collector/values.yaml`](otel-collector/values.yaml).

[`renovate.json`](renovate.json) configures [Renovate](https://docs.renovatebot.com/)
to open a PR whenever a new version of any of these is released — e.g. a new
OpenTelemetry Collector release bumps both the chart (Makefile) and the image
(values.yaml) in a single grouped PR. The chart versions are tracked via the
`# renovate:` annotations above each `*_VERSION` line.

> Renovate (unlike Dependabot) can track Helm chart versions stored in Makefile
> variables and the split `image.repository`/`image.tag` layout in a values file.
> The config is inert until Renovate runs against the repo — either install the
> hosted [Renovate GitHub App](https://github.com/apps/renovate), or self-host it
> via a scheduled GitHub Actions workflow.

## Cluster layout

The kind cluster (`kind/kind-cluster.yaml`) provisions:

- `o11y-lab-control-plane` — primary node, with host port mappings
  `30080` (http) and `30443` (https) for reaching services via ingress later.
- `o11y-lab-worker`, `o11y-lab-worker2`, `o11y-lab-worker3` — worker nodes.

The kubectl context is `kind-o11y-lab`.

## Roadmap

1. ✅ Multi-node kind cluster.
2. ✅ Deploy Prometheus + Grafana + Thanos (via `kube-prometheus-stack` + MinIO + Thanos).
3. ✅ Deploy Loki for logs (SingleBinary, MinIO-backed).
4. ✅ Deploy the community OpenTelemetry Collector k8s distro (Helm) — tails pod
   logs, enriches with k8s metadata, ships to Loki. See [`otel-collector/`](otel-collector/).
5. ⬜ Replace it with a **custom** OTel Collector distro built with OCB.

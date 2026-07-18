# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

o11y-lab is a local **observability home lab**: a multi-node [kind](https://kind.sigs.k8s.io/)
cluster running an all-open-source telemetry stack (Prometheus, Grafana, Thanos,
MinIO, Loki, OpenTelemetry Collector). It is a learning/experimentation lab, not
a production deploy. There is no application code to build or test — the repo is
Helm values, Kubernetes manifests, and a `Makefile` that drives the whole
lifecycle. Prefer readable, dependency-light setups over heavyweight charts (this
is why Thanos is plain kube-thanos manifests, not the bitnami chart).

Build it up **gradually**, one component at a time, confirming each step before
moving on. The current endgame (roadmap step 5) is replacing the community OTel
Collector with a **custom OCB-built distro**.

## Common commands

Everything goes through `make` (run `make help` for the full list). All kubectl
work targets the `kind-o11y-lab` context; everything lands in the `monitoring`
namespace.

```bash
make cluster-up          # create the kind cluster (1 control-plane + 3 workers)
make cluster-status      # nodes + cluster-info
make cluster-recreate    # down + up from scratch
make monitoring-up       # deploy the WHOLE stack: MinIO → kube-prometheus-stack (+Thanos sidecar) → Thanos → Loki → OTel Collector
make monitoring-status   # monitoring pods + discovered Thanos StoreAPI endpoints
make monitoring-down     # remove the stack (keeps namespace/PVCs)
make cluster-down        # delete the cluster
```

Individual layers (each is also a step of `monitoring-up`):

```bash
make loki-up             # Loki (SingleBinary, MinIO-backed) + Grafana datasource
make otel-collector-up   # OTel Collector community k8s distro → Loki
```

Access / debugging:

```bash
make grafana             # print Grafana URL + creds (http://localhost:30080, admin/passpass)
make thanos-query-ui     # port-forward Thanos Query UI → http://localhost:9090
make minio-console       # port-forward MinIO console → http://localhost:9001 (minio/minio123)
make docs                # serve the interactive architecture site → http://localhost:8000
make docs-build          # regenerate docs data (version numbers) without serving
```

There is no lint or unit-test suite. "Testing" a change means applying it to the
kind cluster and checking pods/queries (e.g. `make monitoring-status`, or a Loki
query like `{k8s_namespace_name="monitoring"}` in Grafana).

## Architecture

Three layers, all in the `monitoring` namespace, deployed in dependency order by
`make monitoring-up`:

**1. Object storage — MinIO** (`monitoring/minio/`). Single S3-compatible
instance, insecure/plaintext, lab-only. Buckets: `thanos`, `loki-chunks`,
`loki-ruler`. The `thanos-objstore` Secret is the single S3 config shared by the
Thanos sidecar, store, and compact.

**2. Metrics — Prometheus + Thanos** (`monitoring/`, see `monitoring/README.md`).
- `kube-prometheus-stack` chart provides the Prometheus Operator, Prometheus,
  Grafana, and Alertmanager (`monitoring/kube-prometheus-stack/values.yaml`).
- The **Thanos sidecar** is enabled via the operator (`prometheusSpec.thanos` +
  `thanosService`) — it uploads 2h TSDB blocks to MinIO and serves a StoreAPI.
- The standalone **Thanos Query / Store / Compact** are plain manifests
  (`monitoring/thanos/*.yaml`, `quay.io/thanos/thanos` image) adapted from
  [kube-thanos](https://github.com/thanos-io/kube-thanos) — **not** a Helm chart.
- Query discovers StoreAPIs by DNS SRV: `kps-thanos-discovery` (sidecars) and
  `thanos-store` (historical). Dedup uses the operator's `prometheus_replica`
  label (`--query.replica-label` / `--deduplication.replica-label`).
- Grafana datasources: **Prometheus** (live), **Thanos** (global/deduplicated/
  long-term via Query), **Loki** (logs).

**3. Logs — Loki + OTel Collector**.
- **Loki** (`monitoring/loki/`) runs SingleBinary mode, MinIO-backed, registered
  as a Grafana datasource via a ConfigMap the Grafana sidecar auto-provisions.
- **OTel Collector** (`otel-collector/`) is the community k8s distro
  (`otel/opentelemetry-collector-k8s`) via the official opentelemetry-collector
  Helm chart, running as a **DaemonSet** (needs one pod per node to read
  `/var/log/pods`). Logs-only pipeline: `filelog → [k8sattributes, memory_limiter,
  batch] → otlphttp` to Loki's OTLP endpoint (`:3100/otlp/v1/logs`). Built from
  just two presets (`logsCollection`, `kubernetesAttributes`); every other
  receiver/pipeline from the chart default is removed via `null`. The `k8s.*`
  resource attributes land as Loki stream labels.

## Conventions & gotchas

- **Versions are pinned in the `Makefile`** — Helm *chart* versions live in
  `KPS_VERSION` / `LOKI_VERSION` / `OTELCOL_VERSION` (each with a `# renovate:`
  annotation above it); the collector *image* tag is in
  `otel-collector/values.yaml`. `renovate.json` opens grouped PRs on new releases.
  Bump these vars rather than hardcoding versions in commands.
- **Thanos Store shows no data for ~2h**: the sidecar only uploads after
  Prometheus cuts its first 2-hour TSDB block. Recent data comes from the sidecar
  meanwhile — this is expected, not a bug.
- **Never scale `thanos-compact` beyond 1 replica** — the compactor is a singleton.
- **OTel filelog starts at `end`**: only logs written *after* the collector starts
  are shipped.
- **Lab-only credentials** (`minio`/`minio123`, Grafana `admin`/`passpass`) are
  intentionally weak — do not reuse elsewhere.
- kind control-plane maps host ports `30080` (http) / `30443` (https) for NodePort
  access (`kind/kind-cluster.yaml`).

## Docs site — keep it in sync with every change

`docs/` documents the lab in two views that share one data file:
- **`docs/guide.html`** — a written, sectioned handbook (overview, commands,
  per-component reference, configuration reference, design decisions, operations,
  roadmap), rendered by `assets/guide.js` + `assets/guide.css`.
- **`docs/index.html`** — the interactive drill-down map, rendered by `assets/app.js`.

Both render entirely from **`docs/data/architecture.js`** — the single source of
truth. **Any change to the project must be reflected there**, and both views
follow automatically:
- New/changed component → edit `components` (+ `flows`, `pipelines`, `roadmap`).
- New config file or notable choice → add to `configFiles` / `decisions` (the
  lower, written-docs half of the file) so the handbook stays a complete analysis.
- New operational caveat → add to `operations`.

`make docs` / `make docs-build` runs `docs/gen/build-data.py` to auto-sync version
numbers from the `Makefile`/manifests into `docs/data/generated.js` — do not
hand-edit that generated file. After editing, sanity-check by serving `docs/`
(`make docs`) and loading both pages.

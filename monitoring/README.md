# Monitoring stack — Prometheus + Grafana + Thanos

Metrics layer for the o11y-lab. Everything lands in the `monitoring` namespace.

```
┌─────────────────────────────────────────────────────────────────┐
│  kube-prometheus-stack (Prometheus Operator)                     │
│                                                                  │
│   Prometheus ──(scrapes)── node-exporter, kube-state-metrics, …  │
│      │                                                           │
│      └── Thanos sidecar ──(uploads 2h blocks)──► MinIO (S3)      │
│               │  StoreAPI (gRPC)                     ▲            │
│               │                                      │           │
│               ▼                              Thanos Store ───────┘
│         Thanos Query ◄── StoreAPI ── Thanos Store (historical)   │
│               ▲                                                  │
│         Grafana (datasources: Prometheus = live, Thanos = global)│
│                                                                  │
│         Thanos Compact ──(compact/downsample/retention)── MinIO  │
└─────────────────────────────────────────────────────────────────┘
```

## Components

| Piece | Source | Notes |
|-------|--------|-------|
| Prometheus + Operator + Grafana + Alertmanager | `kube-prometheus-stack` chart (`87.17.0`) | `kube-prometheus-stack/values.yaml` |
| **Thanos sidecar** | Prometheus Operator (`prometheusSpec.thanos`) | uploads TSDB blocks to MinIO, serves StoreAPI |
| **MinIO** | `minio/minio.yaml` | S3-compatible block store, buckets `thanos`, `loki-chunks`, `loki-ruler` |
| **Thanos Query / Store / Compact** | `thanos/*.yaml` (`quay.io/thanos/thanos:v0.42.2`) | adapted from [kube-thanos](https://github.com/thanos-io/kube-thanos) |
| **Loki** | `grafana/loki` chart (`7.1.0`) | SingleBinary, MinIO-backed; see `loki/` |

The Thanos **sidecar** comes from the Prometheus Operator; the standalone
**Query / Store / Compact** components are plain manifests we manage ourselves.

### Loki (logs)

Loki runs in **SingleBinary** mode (`loki/values.yaml`), storing chunks and
the ruler in MinIO (`loki-chunks` / `loki-ruler` buckets). It is registered in
Grafana via a datasource ConfigMap (`loki/grafana-datasource.yaml`) that the
Grafana sidecar auto-provisions.

**Log shipper:** the OpenTelemetry Collector (community k8s distro) tails pod
logs and exports them to Loki's OTLP endpoint, enriched with k8s metadata. See
[`../otel-collector/`](../otel-collector/).

## Deploy

```bash
make monitoring-up      # MinIO -> kube-prometheus-stack -> Thanos
make monitoring-status  # pods + discovered Thanos StoreAPI endpoints
```

## Access

| What | How |
|------|-----|
| Grafana | http://localhost:30080 — `admin` / `passpass` (NodePort via kind port map) |
| Thanos Query UI | `make thanos-query-ui` → http://localhost:9090 |
| MinIO console | `make minio-console` → http://localhost:9001 — `minio` / `minio123` |

In Grafana the datasources are: **Prometheus** (live in-cluster view),
**Thanos** (global, deduplicated, long-term metrics via Query), and **Loki**
(logs — empty until a shipper is added in the OTel step).

## How the pieces connect

- **Dedup labels**: the operator stamps each Prometheus replica with
  `prometheus_replica`; Query (`--query.replica-label`) and Compact
  (`--deduplication.replica-label`) use it to deduplicate.
- **Discovery**: Query finds StoreAPI endpoints via DNS SRV —
  `kps-thanos-discovery` (sidecars) and `thanos-store` (historical blocks).
- **Object storage**: the `thanos-objstore` Secret (`monitoring/minio/`) is the
  single S3 config shared by sidecar, store, and compact.

## Notes & caveats

- **First blocks take ~2h**: the sidecar only uploads after Prometheus cuts its
  first 2-hour TSDB block, so the Store Gateway shows no data until then. Recent
  data is served by the sidecar in the meantime.
- **Lab-only credentials** (`minio`/`minio123`, Grafana `admin`/`passpass`) — do
  not reuse. MinIO runs single-instance, insecure (plaintext).
- **Compactor is a singleton** — never scale `thanos-compact` beyond 1 replica.

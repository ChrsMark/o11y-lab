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

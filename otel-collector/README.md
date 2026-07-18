# OpenTelemetry Collector — logs → Loki

The log-collection agent for the o11y-lab. It tails every pod's logs, enriches
them with Kubernetes metadata, and ships them to Loki over OTLP.

> **Distribution note:** this uses the **community k8s distribution**
> (`otel/opentelemetry-collector-k8s`) via the official
> [opentelemetry-collector](https://github.com/open-telemetry/opentelemetry-helm-charts/tree/main/charts/opentelemetry-collector)
> Helm chart — *not* the kube-stack chart, and not a custom OCB build (yet).
> Roadmap step 4 will swap this for a custom distro built with OCB.

## Shape

- **Mode:** DaemonSet (one pod per node, incl. control-plane) — required so the
  filelog receiver can read each node's `/var/log/pods/*/*/*.log`.
- **Chart:** `open-telemetry/opentelemetry-collector` `0.165.0` (app `0.156.0`).
- **Namespace:** `monitoring`.

## Pipeline

```
filelog ──▶ [ k8sattributes, memory_limiter, batch ] ──▶ otlphttp → Loki
```

Built from just two presets (see `values.yaml`):

| Preset | Effect |
|--------|--------|
| `logsCollection` | Adds the **filelog** receiver + hostPath mounts. Its `container` operator parses the CRI log format (kind = containerd) and sets `k8s.pod.name` / `k8s.namespace.name` / `k8s.container.name` from the file path. |
| `kubernetesAttributes` | Adds the **k8sattributes** processor (prepended to the pipeline) + its ClusterRole RBAC. Correlates each record with the API server to attach pod/namespace/node/workload/image metadata. |

Everything else from the chart's default config (the OTLP/jaeger/zipkin/prometheus
receivers, the metrics/traces pipelines) is removed via `null` — this collector
**only** runs the filelog receiver.

## Ship target: Loki OTLP

Logs go to Loki's native OTLP endpoint
(`http://loki.monitoring.svc.cluster.local:3100/otlp/v1/logs`). Loki preserves
the OTel resource attributes — the `k8s.*` metadata land as Loki stream labels
(`k8s_namespace_name`, `k8s_pod_name`, `k8s_container_name`, `k8s_node_name`,
`k8s_deployment_name`, `k8s_daemonset_name`, `k8s_statefulset_name`, …), so
nothing is lost between collection and storage.

## Deploy

```bash
make otel-collector-up      # or: make monitoring-up (installs the whole stack)
```

## Verify

```bash
# pods on every node
kubectl -n monitoring get pods -l app.kubernetes.io/name=opentelemetry-collector -o wide

# in Grafana (Loki datasource) or via the API, query e.g.:
#   {k8s_namespace_name="monitoring"}
#   {k8s_pod_name="loki-0"}
```

Note the filelog receiver starts at `end`, so only logs written **after** the
collector starts are shipped.

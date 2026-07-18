/*
 * o11y-lab — architecture source of truth.
 * ----------------------------------------------------------------------------
 * This single file drives the entire docs site. To keep the docs up to date as
 * the project progresses, edit THIS file (and the roadmap/issues below) — the
 * UI renders everything from here. Volatile version numbers can be refreshed
 * automatically from the Makefile via `docs/gen/build-data.py` (run by
 * `make docs`), which writes data/generated.js and overrides `versionKey`s.
 *
 * How to add a component:
 *   1. Add an entry to `components` (pick a `tier`, set `status`, `signals`).
 *   2. Wire it into `flows` (from/to component ids + signal).
 *   3. If it changes a pipeline, update `pipelines`.
 *   4. If it's a milestone, update `roadmap`.
 */
window.ARCHITECTURE = {
  meta: {
    name: "o11y-lab",
    tagline: "An open-source observability home lab on kind",
    repo: "https://github.com/ChrsMark/o11y-lab",
    branch: "main",
    // Bump when the architecture materially changes (kept in-repo, not a build date).
    revision: "2026-07 · logs pipeline online",
  },

  // Tiers are drawn top→bottom in the diagram, in data-flow order.
  tiers: [
    { id: "platform",      label: "Platform",       hint: "Kubernetes substrate" },
    { id: "sources",       label: "Telemetry sources", hint: "What we observe" },
    { id: "collection",    label: "Collection",     hint: "Scrape & tail" },
    { id: "storage",       label: "Object storage", hint: "Durable blocks & chunks" },
    { id: "query",         label: "Query & store",  hint: "Global read path" },
    { id: "visualization", label: "Visualization & alerting", hint: "Humans" },
  ],

  // Signal types classify data flows (and colour the diagram edges).
  signals: [
    { id: "metrics",  label: "Metrics" },
    { id: "logs",     label: "Logs" },
    { id: "objstore", label: "Object storage" },
    { id: "query",    label: "Query" },
    { id: "alerts",   label: "Alerts" },
  ],

  components: [
    // --- Platform ---------------------------------------------------------
    {
      id: "kind", name: "kind cluster", icon: "☸", tier: "platform",
      kind: "cluster", status: "active", namespace: "—",
      versionKey: "kind", version: "k8s v1.29.2",
      role: "Local multi-node Kubernetes cluster",
      description: "1 control-plane + 3 workers. Control-plane maps host ports 30080/30443 for ingress-style access (Grafana is exposed on 30080).",
      signals: [],
      sources: ["kind/kind-cluster.yaml"],
      config: [
        { k: "nodes", v: "1 control-plane + 3 workers" },
        { k: "context", v: "kind-o11y-lab" },
        { k: "host ports", v: "30080 → Grafana, 30443 reserved" },
      ],
      depends: [],
    },

    // --- Telemetry sources ------------------------------------------------
    {
      id: "node-exporter", name: "node-exporter", icon: "🖥️", tier: "sources",
      kind: "helm", status: "active", namespace: "monitoring",
      versionKey: "kube-prometheus-stack", version: "kube-prometheus-stack 87.17.0",
      role: "Host / OS metrics (per node)",
      description: "DaemonSet exposing node-level metrics (CPU, memory, disk, filesystem, network).",
      signals: ["metrics"],
      sources: ["monitoring/kube-prometheus-stack/values.yaml"],
      config: [{ k: "metrics", v: "node_cpu_*, node_memory_*, node_filesystem_*" }],
      depends: [],
    },
    {
      id: "kube-state-metrics", name: "kube-state-metrics", icon: "📇", tier: "sources",
      kind: "helm", status: "active", namespace: "monitoring",
      versionKey: "kube-prometheus-stack", version: "kube-prometheus-stack 87.17.0",
      role: "Kubernetes object state",
      description: "Exposes the state of API objects (pod phase, deployment replicas, node conditions) as metrics.",
      signals: ["metrics"],
      sources: ["monitoring/kube-prometheus-stack/values.yaml"],
      config: [{ k: "metrics", v: "kube_pod_*, kube_deployment_*, kube_node_*" }],
      depends: [],
    },
    {
      id: "kubelet", name: "Kubelet / cAdvisor", icon: "📦", tier: "sources",
      kind: "cluster", status: "active", namespace: "kube-system",
      role: "Per-container resource usage",
      description: "The kubelet embeds cAdvisor and exposes /metrics, /metrics/cadvisor and /metrics/probes — the source of pod/container CPU & memory.",
      signals: ["metrics"],
      sources: ["monitoring/kube-prometheus-stack/values.yaml"],
      config: [{ k: "metrics", v: "container_cpu_usage_seconds_total, container_memory_working_set_bytes" }],
      depends: [],
    },
    {
      id: "workloads", name: "Pod logs", icon: "📝", tier: "sources",
      kind: "cluster", status: "active", namespace: "(all)",
      role: "Container stdout/stderr",
      description: "Every pod's stdout/stderr written by the container runtime to /var/log/pods/*/*/*.log — the raw log source tailed by the collector.",
      signals: ["logs"],
      sources: [],
      config: [{ k: "path", v: "/var/log/pods/*/*/*.log" }, { k: "format", v: "CRI (containerd)" }],
      depends: [],
    },

    // --- Collection -------------------------------------------------------
    {
      id: "prometheus", name: "Prometheus", icon: "🔥", tier: "collection",
      kind: "helm", status: "active", namespace: "monitoring",
      versionKey: "kube-prometheus-stack", version: "kube-prometheus-stack 87.17.0",
      role: "Metrics scraping & short-term TSDB",
      description: "Managed by the Prometheus Operator. Scrapes targets via ServiceMonitors, keeps a 6h local TSDB, and runs the Thanos sidecar to upload blocks and serve the StoreAPI.",
      signals: ["metrics"],
      sources: ["monitoring/kube-prometheus-stack/values.yaml"],
      access: { url: "make: kubectl -n monitoring port-forward svc/kps-prometheus 9091:9090" },
      config: [
        { k: "retention", v: "6h local / 4GB" },
        { k: "externalLabels", v: "cluster=o11y-lab" },
        { k: "replica label", v: "prometheus_replica (for Thanos dedup)" },
        { k: "discovery", v: "ServiceMonitors (operator-driven)" },
      ],
      depends: ["node-exporter", "kube-state-metrics", "kubelet"],
    },
    {
      id: "prometheus-operator", name: "Prometheus Operator", icon: "🎛️", tier: "collection",
      kind: "helm", status: "active", namespace: "monitoring",
      versionKey: "kube-prometheus-stack", version: "operator v0.92.1",
      role: "Manages Prometheus/Alertmanager + Thanos sidecar",
      description: "Turns ServiceMonitor/PodMonitor CRs into scrape config and injects the Thanos sidecar into the Prometheus pod.",
      signals: ["metrics"],
      sources: ["monitoring/kube-prometheus-stack/values.yaml"],
      config: [{ k: "CRDs", v: "Prometheus, Alertmanager, ServiceMonitor, PodMonitor, …" }],
      depends: [],
    },
    {
      id: "otel-collector", name: "OTel Collector", icon: "🛰️", tier: "collection",
      kind: "helm", status: "active", namespace: "monitoring",
      versionKey: "otel-collector", version: "chart 0.165.0 · otelcol-k8s 0.156.0",
      role: "Tails pod logs → Loki (with k8s metadata)",
      description: "Community k8s distribution (otel/opentelemetry-collector-k8s) as a DaemonSet on every node incl. control-plane. Pipeline: filelog → [k8sattributes, memory_limiter, batch] → otlphttp/loki. Only the filelog receiver is enabled.",
      signals: ["logs"],
      sources: ["otel-collector/values.yaml", "otel-collector/README.md"],
      config: [
        { k: "mode", v: "DaemonSet (all nodes, control-plane tolerated)" },
        { k: "receiver", v: "filelog (logsCollection preset, container parser)" },
        { k: "processor", v: "k8sattributes (kubernetesAttributes preset)" },
        { k: "exporter", v: "otlphttp → Loki /otlp/v1/logs" },
      ],
      depends: ["workloads"],
    },

    // --- Object storage ---------------------------------------------------
    {
      id: "minio", name: "MinIO", icon: "🪣", tier: "storage",
      kind: "manifest", status: "active", namespace: "monitoring",
      versionKey: "minio", version: "RELEASE.2025-09-07",
      role: "S3-compatible object storage",
      description: "Single-instance S3 backend shared by Thanos and Loki. Buckets: thanos, loki-chunks, loki-ruler.",
      signals: ["objstore"],
      sources: ["monitoring/minio/minio.yaml", "monitoring/minio/thanos-objstore-secret.yaml"],
      access: { url: "make minio-console → http://localhost:9001", creds: "minio / minio123" },
      config: [
        { k: "buckets", v: "thanos, loki-chunks, loki-ruler" },
        { k: "endpoint", v: "minio.monitoring.svc:9000 (insecure)" },
      ],
      depends: [],
    },

    // --- Query & store ----------------------------------------------------
    {
      id: "thanos-sidecar", name: "Thanos Sidecar", icon: "🚗", tier: "collection",
      kind: "helm", status: "active", namespace: "monitoring",
      versionKey: "thanos", version: "thanos v0.42.2",
      role: "Uploads blocks + serves StoreAPI",
      description: "Runs inside the Prometheus pod (injected by the operator). Uploads 2h TSDB blocks to MinIO and exposes recent data over the gRPC StoreAPI to the Querier.",
      signals: ["metrics", "objstore"],
      sources: ["monitoring/kube-prometheus-stack/values.yaml"],
      config: [{ k: "discovery svc", v: "kps-thanos-discovery (headless, grpc 10901)" }],
      depends: ["prometheus", "minio"],
    },
    {
      id: "thanos-query", name: "Thanos Query", icon: "🔎", tier: "query",
      kind: "manifest", status: "active", namespace: "monitoring",
      versionKey: "thanos", version: "thanos v0.42.2",
      role: "Global, deduplicated query view",
      description: "Fans out over all StoreAPI endpoints (sidecar for recent, store for historical), deduplicates by prometheus_replica, and presents a single Prometheus-compatible query API.",
      signals: ["query"],
      sources: ["monitoring/thanos/query.yaml"],
      access: { url: "make thanos-query-ui → http://localhost:9090" },
      config: [
        { k: "endpoints", v: "dnssrv+ kps-thanos-discovery, thanos-store" },
        { k: "dedup", v: "--query.replica-label=prometheus_replica" },
      ],
      depends: ["thanos-sidecar", "thanos-store"],
    },
    {
      id: "thanos-store", name: "Thanos Store", icon: "🗄️", tier: "query",
      kind: "manifest", status: "active", namespace: "monitoring",
      versionKey: "thanos", version: "thanos v0.42.2",
      role: "Serves historical blocks from MinIO",
      description: "StatefulSet exposing the historical blocks in object storage over the StoreAPI, so the Querier can read data older than the sidecar's local window.",
      signals: ["query", "objstore"],
      sources: ["monitoring/thanos/store.yaml"],
      depends: ["minio"],
    },
    {
      id: "thanos-compact", name: "Thanos Compact", icon: "🧹", tier: "storage",
      kind: "manifest", status: "active", namespace: "monitoring",
      versionKey: "thanos", version: "thanos v0.42.2",
      role: "Compaction, downsampling, retention",
      description: "Singleton StatefulSet that compacts and downsamples blocks in MinIO and enforces retention (raw 30d / 5m 90d / 1h 180d). Never scale beyond 1.",
      signals: ["objstore"],
      sources: ["monitoring/thanos/compact.yaml"],
      config: [{ k: "retention", v: "raw 30d · 5m 90d · 1h 180d" }],
      depends: ["minio"],
    },
    {
      id: "loki", name: "Loki", icon: "🪵", tier: "query",
      kind: "helm", status: "active", namespace: "monitoring",
      versionKey: "loki", version: "chart 7.1.0 · loki 3.6.8",
      role: "Log aggregation & query",
      description: "SingleBinary (monolithic) Loki storing chunks + ruler in MinIO. Ingests via the native OTLP endpoint; k8s metadata is preserved as stream labels.",
      signals: ["logs", "query", "objstore"],
      sources: ["monitoring/loki/values.yaml", "monitoring/loki/grafana-datasource.yaml"],
      config: [
        { k: "mode", v: "SingleBinary" },
        { k: "ingest", v: "OTLP /otlp/v1/logs (auth disabled)" },
        { k: "storage", v: "MinIO (loki-chunks, loki-ruler)" },
        { k: "retention", v: "168h (7d)" },
      ],
      depends: ["minio"],
    },

    // --- Visualization & alerting ----------------------------------------
    {
      id: "grafana", name: "Grafana", icon: "📊", tier: "visualization",
      kind: "helm", status: "active", namespace: "monitoring",
      versionKey: "kube-prometheus-stack", version: "kube-prometheus-stack 87.17.0",
      role: "Dashboards across metrics & logs",
      description: "Datasources: Prometheus (live), Thanos (global/long-term), Loki (logs), Alertmanager. Exposed on NodePort 30080 via the kind host mapping.",
      signals: ["query"],
      sources: ["monitoring/kube-prometheus-stack/values.yaml"],
      access: { url: "http://localhost:30080", creds: "admin / passpass" },
      config: [{ k: "datasources", v: "Prometheus · Thanos · Loki · Alertmanager" }],
      depends: ["thanos-query", "prometheus", "loki", "alertmanager"],
    },
    {
      id: "alertmanager", name: "Alertmanager", icon: "🚨", tier: "visualization",
      kind: "helm", status: "active", namespace: "monitoring",
      versionKey: "kube-prometheus-stack", version: "kube-prometheus-stack 87.17.0",
      role: "Alert routing",
      description: "Receives alerts from Prometheus and handles grouping/routing/silencing. Default configuration for now.",
      signals: ["alerts"],
      sources: ["monitoring/kube-prometheus-stack/values.yaml"],
      access: { url: "kubectl -n monitoring port-forward svc/kps-alertmanager 9093:9093" },
      depends: [],
    },

    // --- Planned ----------------------------------------------------------
    {
      id: "otel-custom", name: "Custom OCB distro", icon: "🧪", tier: "collection",
      kind: "planned", status: "planned", namespace: "monitoring",
      role: "Bespoke collector built with OCB",
      description: "Replace the community k8s distro with a custom distribution built via the OpenTelemetry Collector Builder, pinning exactly the components we use.",
      signals: ["logs"],
      issue: 1,
      sources: [],
      depends: [],
    },
  ],

  // Directed data flows between components (drives diagram edges).
  flows: [
    { from: "node-exporter", to: "prometheus", signal: "metrics" },
    { from: "kube-state-metrics", to: "prometheus", signal: "metrics" },
    { from: "kubelet", to: "prometheus", signal: "metrics" },
    { from: "prometheus", to: "thanos-sidecar", signal: "metrics" },
    { from: "thanos-sidecar", to: "minio", signal: "objstore" },
    { from: "thanos-store", to: "minio", signal: "objstore" },
    { from: "thanos-compact", to: "minio", signal: "objstore" },
    { from: "thanos-query", to: "thanos-sidecar", signal: "query" },
    { from: "thanos-query", to: "thanos-store", signal: "query" },
    { from: "prometheus", to: "alertmanager", signal: "alerts" },
    { from: "grafana", to: "thanos-query", signal: "query" },
    { from: "grafana", to: "prometheus", signal: "query" },
    { from: "grafana", to: "loki", signal: "query" },
    { from: "grafana", to: "alertmanager", signal: "query" },
    { from: "workloads", to: "otel-collector", signal: "logs" },
    { from: "otel-collector", to: "loki", signal: "logs" },
    { from: "loki", to: "minio", signal: "objstore" },
  ],

  // Named end-to-end pipelines (the "Pipelines" view).
  pipelines: [
    {
      id: "metrics", name: "Metrics pipeline", signal: "metrics",
      summary: "Scrape → short-term TSDB → object storage → global query view.",
      steps: [
        { component: "node-exporter", note: "Host + object-state + container metrics are exposed as scrape targets." },
        { component: "prometheus", note: "Scrapes via ServiceMonitors; keeps 6h locally." },
        { component: "thanos-sidecar", note: "Uploads 2h blocks and serves recent data over StoreAPI." },
        { component: "minio", note: "Durable block storage (thanos bucket)." },
        { component: "thanos-store", note: "Serves historical blocks back over StoreAPI." },
        { component: "thanos-query", note: "Deduplicated global view over sidecar + store." },
        { component: "grafana", note: "Queries Thanos (global) or Prometheus (live)." },
      ],
    },
    {
      id: "logs", name: "Logs pipeline", signal: "logs",
      summary: "Tail files → enrich with k8s metadata → OTLP → Loki → object storage.",
      steps: [
        { component: "workloads", note: "Container stdout/stderr on each node." },
        { component: "otel-collector", note: "filelog receiver parses CRI logs; k8sattributes enriches." },
        { component: "loki", note: "Ingests via OTLP; k8s metadata kept as labels." },
        { component: "minio", note: "Chunks + ruler in the loki-* buckets." },
        { component: "grafana", note: "Queried through the Loki datasource." },
      ],
    },
  ],

  // Milestones. `issue` links to a GitHub issue where relevant.
  roadmap: [
    { step: 1, title: "Multi-node kind cluster", status: "done" },
    { step: 2, title: "Prometheus + Grafana + Thanos + MinIO", status: "done" },
    { step: 3, title: "Loki for logs (SingleBinary, MinIO-backed)", status: "done" },
    { step: 4, title: "OTel Collector — community k8s distro → Loki", status: "done" },
    { step: 5, title: "Custom OTel Collector distro built with OCB", status: "planned", issue: 1 },
  ],

  // Open evaluation threads (rendered on the roadmap view).
  evaluations: [
    { title: "Exporter sending_queue + batching vs batch/memory_limiter processors", issue: 2 },
    { title: "opentelemetry-kube-stack (operator + gateway for centralized processing)", issue: 3 },
    { title: "k8s_cluster / k8sobjects / kubeletstats receivers vs kube-prometheus-stack", issue: 4 },
  ],
};

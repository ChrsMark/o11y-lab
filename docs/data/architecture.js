/*
 * o11y-lab — architecture source of truth.
 * ----------------------------------------------------------------------------
 * This single file drives BOTH docs views:
 *   - the interactive map      (index.html  → app.js)
 *   - the written handbook/docs (guide.html  → guide.js)
 * To keep the docs up to date as the project progresses, edit THIS file — both
 * views render everything from here, so they never drift apart. Volatile
 * version numbers are refreshed automatically from the Makefile via
 * `docs/gen/build-data.py` (run by `make docs`), which writes data/generated.js
 * and overrides `versionKey`s.
 *
 * How to add a component:
 *   1. Add an entry to `components` (pick a `tier`, set `status`, `signals`).
 *   2. Wire it into `flows` (from/to component ids + signal).
 *   3. If it changes a pipeline, update `pipelines`.
 *   4. If it's a milestone, update `roadmap`.
 *   5. If it introduces a config file or a notable decision, add it to
 *      `configFiles` / `decisions` (rendered by the written guide).
 *
 * The lower half of this file (guide, commands, configFiles, decisions,
 * operations) is the long-form written documentation. Keep it current too —
 * that is what makes the handbook a complete analysis rather than a stub.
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

  // ==========================================================================
  // Long-form written documentation — rendered by the "Guide" page
  // (docs/guide.html), a traditional sectioned handbook that sits alongside
  // the interactive map. Everything below is the SAME source of truth: keep it
  // current when the lab changes and both views stay in sync automatically.
  // ==========================================================================
  guide: {
    intro: [
      "o11y-lab is a local, all-open-source observability stack that runs end to end on a single machine. A multi-node <a href='https://kind.sigs.k8s.io/'>kind</a> cluster hosts the full metrics-and-logs pipeline — Prometheus and Thanos for metrics, Loki for logs, an OpenTelemetry Collector shipping pod logs, MinIO as the shared object store, and Grafana on top — so the whole thing can be torn down and rebuilt in minutes while you experiment.",
      "It is a <strong>learning lab, not a production deployment</strong>. Choices lean toward being readable and dependency-light rather than hardened or highly available: single-replica datastores, plaintext in-cluster traffic, and lab-only credentials. Where a heavyweight Helm chart would hide the moving parts, plain Kubernetes manifests are used instead so the wiring is visible.",
      "The stack is built up <strong>gradually</strong>, one component at a time, confirming each step works before adding the next. The whole lifecycle is driven by <code>make</code> targets, and every component version is pinned in the repo. This page explains what each piece does, how they connect, and — most importantly — <em>why</em> each decision was made.",
    ],
    prerequisites: [
      { name: "docker", note: "Container runtime that kind runs the cluster nodes inside." },
      { name: "kind", note: "Kubernetes-in-Docker — provisions the multi-node cluster." },
      { name: "kubectl", note: "Talks to the cluster (context kind-o11y-lab)." },
      { name: "helm", note: "Installs the kube-prometheus-stack, Loki and OTel charts." },
    ],
    conventions: [
      "<strong>One namespace.</strong> Every workload lands in the <code>monitoring</code> namespace.",
      "<strong>One cluster/context.</strong> The kind cluster is <code>o11y-lab</code>; the kubectl context is <code>kind-o11y-lab</code>.",
      "<strong>make drives everything.</strong> The <code>Makefile</code> is the operational entrypoint — cluster lifecycle, stack install/uninstall, and access helpers all go through it.",
      "<strong>Versions are pinned.</strong> Helm chart versions live in the <code>Makefile</code>; image tags live in the manifests. Renovate opens PRs when new versions ship.",
      "<strong>Object storage is shared.</strong> A single MinIO instance backs both Thanos (metrics blocks) and Loki (log chunks).",
    ],
  },

  // Grouped `make` targets — the operational surface of the lab.
  commands: [
    {
      group: "Cluster lifecycle", note: "Create and tear down the kind cluster.",
      items: [
        { cmd: "make cluster-up", desc: "Create the kind cluster (1 control-plane + 3 workers)." },
        { cmd: "make cluster-status", desc: "Show cluster-info and node list." },
        { cmd: "make cluster-recreate", desc: "Delete and recreate the cluster from scratch." },
        { cmd: "make cluster-down", desc: "Delete the kind cluster." },
      ],
    },
    {
      group: "Monitoring stack", note: "Install/remove the full metrics + logs stack (all in the monitoring namespace).",
      items: [
        { cmd: "make monitoring-up", desc: "Deploy everything in order: MinIO → kube-prometheus-stack (+ Thanos sidecar) → Thanos Query/Store/Compact → Loki → OTel Collector." },
        { cmd: "make monitoring-status", desc: "List monitoring pods and dump the Thanos StoreAPI endpoints the Querier has discovered." },
        { cmd: "make monitoring-down", desc: "Uninstall the stack (keeps the namespace and PVCs)." },
        { cmd: "make loki-up", desc: "Install just Loki (buckets → chart → Grafana datasource)." },
        { cmd: "make otel-collector-up", desc: "Install just the OTel Collector log shipper." },
        { cmd: "make helm-repos", desc: "Add/update the prometheus-community, grafana and open-telemetry Helm repos." },
      ],
    },
    {
      group: "Access & debugging", note: "Reach the UIs. Grafana is always on; the rest are on-demand port-forwards.",
      items: [
        { cmd: "make grafana", desc: "Print the Grafana URL + credentials (http://localhost:30080, admin / passpass)." },
        { cmd: "make thanos-query-ui", desc: "Port-forward the Thanos Query UI to http://localhost:9090." },
        { cmd: "make minio-console", desc: "Port-forward the MinIO console to http://localhost:9001 (minio / minio123)." },
      ],
    },
    {
      group: "Documentation", note: "This site.",
      items: [
        { cmd: "make docs", desc: "Refresh generated versions, then serve docs/ at http://localhost:8000." },
        { cmd: "make docs-build", desc: "Regenerate docs/data/generated.js (version numbers) without serving." },
      ],
    },
  ],

  // Annotated reference for every config file in the repo. `component` links a
  // file to its component entry; `highlights` are the decisions worth knowing.
  configFiles: [
    {
      path: "kind/kind-cluster.yaml", title: "kind cluster definition", component: "kind",
      summary: "Declares a 4-node cluster (1 control-plane + 3 workers) and maps host ports so services can be reached from the laptop.",
      highlights: [
        "1 control-plane + 3 workers gives realistic scheduling and DaemonSet behaviour (one collector per node).",
        "extraPortMappings expose 30080 (http) and 30443 (https) from the control-plane node to the host — Grafana's NodePort rides on 30080.",
      ],
    },
    {
      path: "monitoring/namespace.yaml", title: "monitoring namespace",
      summary: "The single namespace every stack component lives in.",
      highlights: ["Applied first by make monitoring-up so subsequent applies have a namespace to land in."],
    },
    {
      path: "monitoring/minio/minio.yaml", title: "MinIO object store", component: "minio",
      summary: "Single-instance, S3-compatible object storage plus a bootstrap Job that creates the thanos bucket.",
      highlights: [
        "One replica, Recreate strategy, 10Gi PVC — lab-sized, not HA.",
        "Root creds come from the minio-root Secret (minio / minio123).",
        "The minio-create-bucket Job waits for MinIO then `mc mb --ignore-existing local/thanos` — idempotent and safe to re-run.",
        "Exposes :9000 (S3 API) and :9001 (web console).",
      ],
    },
    {
      path: "monitoring/minio/thanos-objstore-secret.yaml", title: "Thanos object-storage config",
      summary: "The single S3 config Secret (thanos.yaml key) shared by the Thanos sidecar, Store and Compact.",
      highlights: [
        "type: S3 pointed at minio.monitoring.svc:9000 with insecure: true (plaintext, in-cluster).",
        "One Secret, three consumers — sidecar uploads, Store reads, Compact compacts, all against the same bucket config.",
      ],
    },
    {
      path: "monitoring/kube-prometheus-stack/values.yaml", title: "kube-prometheus-stack values", component: "prometheus",
      summary: "Configures the batteries-included metrics core: Prometheus Operator, Prometheus (+ Thanos sidecar), Grafana, Alertmanager, node-exporter, kube-state-metrics.",
      highlights: [
        "fullnameOverride: kps keeps resource names short/stable (e.g. the sidecar discovery Service is kps-thanos-discovery).",
        "prometheusSpec.retention 6h / 4GB — keep only a short hot window locally; history lives in object storage via Thanos.",
        "thanosService.enabled + prometheusSpec.thanos.objectStorageConfig wire the operator-managed sidecar to the shared thanos-objstore Secret.",
        "externalLabels.cluster=o11y-lab tags every block; the operator also injects prometheus_replica for Thanos dedup.",
        "Grafana exposed on NodePort 30080; a Thanos datasource (type prometheus → thanos-query) is added alongside the auto-provisioned live Prometheus one.",
      ],
    },
    {
      path: "monitoring/thanos/query.yaml", title: "Thanos Querier", component: "thanos-query",
      summary: "Deployment + Service for the global, deduplicated query fan-out — Grafana's Thanos datasource points here.",
      highlights: [
        "Discovers StoreAPIs via DNS SRV: dnssrv+ kps-thanos-discovery (sidecars, recent) and thanos-store (historical).",
        "--query.replica-label=prometheus_replica deduplicates series that differ only by replica.",
        "Serves the Prometheus-compatible HTTP API on :9090 and StoreAPI gRPC on :10901.",
      ],
    },
    {
      path: "monitoring/thanos/store.yaml", title: "Thanos Store Gateway", component: "thanos-store",
      summary: "StatefulSet that serves historical blocks from MinIO over the StoreAPI.",
      highlights: [
        "Reads the shared thanos-objstore Secret; caches index/chunks on a 10Gi PVC.",
        "Headless Service (clusterIP: None) so the Querier's dnssrv+ lookup resolves to pod IPs.",
        "Runs as non-root uid 65534.",
      ],
    },
    {
      path: "monitoring/thanos/compact.yaml", title: "Thanos Compactor", component: "thanos-compact",
      summary: "Singleton StatefulSet that compacts, downsamples and applies retention to blocks in MinIO.",
      highlights: [
        "replicas: 1 — MUST stay a singleton; only one compactor may operate on a bucket.",
        "Retention per resolution: raw 30d / 5m 90d / 1h 180d.",
        "--deduplication.replica-label=prometheus_replica so downsampling dedups the same way the Querier does.",
      ],
    },
    {
      path: "monitoring/loki/values.yaml", title: "Loki values", component: "loki",
      summary: "SingleBinary (monolithic) Loki, TSDB index + S3 chunks in MinIO, right-sized for a lab.",
      highlights: [
        "deploymentMode: SingleBinary with the scalable read/write/backend components zeroed out.",
        "auth_enabled: false — single default tenant, so Grafana needs no X-Scope-OrgID header.",
        "storage.s3 → minio.monitoring.svc:9000 with s3ForcePathStyle + insecure (MinIO needs path-style, in-cluster plaintext).",
        "retention_period 168h (7d), enforced by the compactor; gateway / memcached caches / bundled MinIO all disabled.",
      ],
    },
    {
      path: "monitoring/loki/minio-loki-buckets.yaml", title: "Loki bucket bootstrap",
      summary: "Idempotent Job that creates the loki-chunks and loki-ruler buckets in the shared MinIO.",
      highlights: ["Mirrors the Thanos bucket Job — waits for MinIO, then mc mb --ignore-existing."],
    },
    {
      path: "monitoring/loki/grafana-datasource.yaml", title: "Loki Grafana datasource", component: "loki",
      summary: "ConfigMap that registers Loki as a Grafana datasource via sidecar auto-provisioning.",
      highlights: [
        "Labelled grafana_datasource: \"1\" — the kube-prometheus-stack Grafana sidecar watches for these and provisions them with no restart.",
        "Points Grafana at http://loki.monitoring.svc:3100.",
      ],
    },
    {
      path: "otel-collector/values.yaml", title: "OTel Collector values", component: "otel-collector",
      summary: "Community k8s distro as a logs-only DaemonSet: tail pod logs, enrich with k8s metadata, ship to Loki via OTLP.",
      highlights: [
        "mode: daemonset + a control-plane toleration so every node's /var/log/pods is tailed (incl. apiserver/etcd logs).",
        "image otel/opentelemetry-collector-k8s pinned to 0.156.0 (matches chart appVersion; Renovate-tracked).",
        "Two presets do the work: logsCollection (filelog receiver + hostPath mounts, CRI parser) and kubernetesAttributes (k8sattributes processor + RBAC).",
        "Every other default receiver/pipeline is set to null — effective pipeline: filelog → [k8sattributes, memory_limiter, batch] → otlphttp/loki.",
        "Exports to Loki's native OTLP endpoint :3100/otlp/v1/logs; k8s.* resource attributes survive as Loki stream labels.",
      ],
    },
    {
      path: "Makefile", title: "Makefile — operational entrypoint",
      summary: "Every lifecycle action, plus the pinned Helm chart versions.",
      highlights: [
        "KPS_VERSION / LOKI_VERSION / OTELCOL_VERSION hold chart versions, each with a # renovate: annotation above it.",
        "monitoring-up chains the installs in dependency order and calls loki-up + otel-collector-up.",
        "make docs runs the version generator then serves docs/.",
      ],
    },
    {
      path: "renovate.json", title: "Renovate config",
      summary: "Automated dependency updates for the pinned chart and image versions.",
      highlights: [
        "Tracks Helm chart versions stored in Makefile variables (via the # renovate: annotations) — something Dependabot can't do.",
        "Groups an OTel release's chart bump (Makefile) and image bump (values.yaml) into one PR.",
        "Inert until Renovate runs against the repo (hosted app or self-hosted Action).",
      ],
    },
  ],

  // Design decisions with rationale — the "why" behind the stack.
  decisions: [
    {
      id: "kind", title: "Multi-node kind cluster (1 control-plane + 3 workers)",
      choice: "Run the whole lab on kind with four nodes rather than a single-node cluster (minikube/k3d/one-node kind).",
      why: "Multiple nodes exercise realistic scheduling, per-node DaemonSets (the log collector, node-exporter) and control-plane vs worker taints — the behaviours that actually differ from a laptop toy — while still fitting on one machine and rebuilding in minutes.",
      refs: ["kind"],
    },
    {
      id: "kps", title: "kube-prometheus-stack for the metrics core",
      choice: "Adopt the community kube-prometheus-stack chart for Prometheus, Grafana, Alertmanager, node-exporter and kube-state-metrics in one install.",
      why: "It's the batteries-included, operator-driven baseline: ServiceMonitor-based scrape config, sensible dashboards, and first-class Thanos sidecar support via prometheusSpec.thanos. Assembling those by hand would add friction without teaching anything the lab is about.",
      refs: ["prometheus", "prometheus-operator", "grafana"],
    },
    {
      id: "thanos", title: "Thanos as operator sidecar + plain kube-thanos manifests (no bitnami)",
      choice: "Enable the sidecar through the Prometheus Operator, but deploy Query / Store / Compact as plain manifests adapted from kube-thanos using the official quay.io/thanos/thanos image — deliberately avoiding the bitnami/thanos chart.",
      why: "Plain manifests keep the StoreAPI wiring, dedup flags and retention visible and hackable — the point of a learning lab. Bitnami's 2025 image deprecation also made that chart a poor long-term base. Dependency-light beats batteries-included here.",
      refs: ["thanos-sidecar", "thanos-query", "thanos-store", "thanos-compact"],
    },
    {
      id: "retention", title: "Short local Prometheus retention + object storage for history",
      choice: "Keep only 6h / 4GB in Prometheus' local TSDB and push everything older to MinIO through the Thanos sidecar.",
      why: "This is the classic Thanos hot/cold split: Prometheus stays small and fast for recent data, while durable long-term history and the global/deduplicated view come from object storage via Store + Query. It also makes the sidecar upload path something you actually observe.",
      refs: ["prometheus", "thanos-store"],
    },
    {
      id: "minio", title: "One shared MinIO for both Thanos and Loki",
      choice: "Run a single MinIO instance and give Thanos and Loki their own buckets (thanos, loki-chunks, loki-ruler) rather than separate object stores.",
      why: "One S3-compatible backend is enough for a lab and keeps the topology simple — one thing to run, one console to inspect. Credentials are lab-only defaults and traffic is plaintext because it never leaves the cluster.",
      refs: ["minio"],
    },
    {
      id: "loki-single", title: "Loki in SingleBinary mode, MinIO-backed",
      choice: "Deploy Loki as one monolithic binary with chunks in MinIO, disabling the gateway, memcached caches, bundled MinIO and multi-tenancy.",
      why: "The distributed read/write/backend topology and its ~8Gi of memcached buy nothing at lab scale. SingleBinary is the smallest thing that still stores to real object storage and behaves like production Loki for query purposes.",
      refs: ["loki"],
    },
    {
      id: "loki-otlp", title: "Ingest logs into Loki over native OTLP (no Promtail)",
      choice: "Ship logs to Loki's /otlp/v1/logs endpoint instead of the classic Loki push API / Promtail.",
      why: "Keeping the pipeline OTLP end-to-end means the OTel resource attributes (all the k8s.* metadata) are preserved by Loki as stream labels with nothing lost in translation — and it lines up with the endgame of a fully OpenTelemetry-native collection path.",
      refs: ["loki", "otel-collector"],
    },
    {
      id: "otel-community", title: "Community OTel Collector k8s distro as an interim log shipper",
      choice: "Use the upstream otel/opentelemetry-collector-k8s image (via the official chart) as a logs-only DaemonSet, with only the filelog receiver and k8sattributes processor enabled and every other pipeline nulled out.",
      why: "It gets logs flowing now with a minimal, legible config while the real endgame — a custom OCB-built distribution pinning exactly the components used — is still ahead (roadmap step 5). Nulling the unused receivers/pipelines keeps the running collector honest about what it actually does.",
      refs: ["otel-collector", "otel-custom"],
    },
    {
      id: "provisioning", title: "Datasource provisioning via the Grafana sidecar",
      choice: "Register the Loki datasource with a labelled ConfigMap the Grafana sidecar auto-provisions, and add Thanos through the chart's additionalDataSources.",
      why: "Both approaches are declarative and need no Grafana restart or manual UI clicks, so the whole Grafana setup is reproducible from the repo.",
      refs: ["grafana", "loki"],
    },
    {
      id: "pinning", title: "Pinned versions + Renovate automation",
      choice: "Pin every chart version (Makefile) and image tag (manifests/values), and let Renovate open update PRs.",
      why: "Pinning makes rebuilds reproducible; Renovate keeps them from going stale. Renovate specifically can track chart versions held in Makefile variables and the split image.repository/image.tag layout — which Dependabot cannot — and groups related bumps into a single PR.",
      refs: ["otel-collector"],
    },
  ],

  // Operational notes & gotchas — the runbook section.
  operations: [
    {
      title: "First Thanos blocks take ~2h", severity: "warn",
      body: "The sidecar only uploads to MinIO after Prometheus cuts its first 2-hour TSDB block, so the Store Gateway shows no data until then. Recent data is served by the sidecar in the meantime — an empty Store right after install is expected, not a bug.",
    },
    {
      title: "Never scale the compactor", severity: "warn",
      body: "thanos-compact must stay at replicas: 1. Two compactors operating on the same bucket will corrupt blocks. There is no HA story for the compactor — it is a singleton by design.",
    },
    {
      title: "The log collector starts at 'end'", severity: "info",
      body: "The filelog receiver begins reading at the end of each file, so only logs written after the collector starts are shipped. Checkpoints are stored, so restarts resume from the last offset rather than re-reading everything.",
    },
    {
      title: "Credentials are lab-only", severity: "warn",
      body: "MinIO (minio / minio123) and Grafana (admin / passpass) use weak, in-repo defaults, and all in-cluster storage traffic is plaintext. Fine for a disposable local cluster — do not reuse any of it anywhere real.",
    },
    {
      title: "Verify logs are landing in Loki", severity: "info",
      body: "After make otel-collector-up, check one collector pod per node with `kubectl -n monitoring get pods -l app.kubernetes.io/name=opentelemetry-collector -o wide`, then query e.g. {k8s_namespace_name=\"monitoring\"} in Grafana's Loki datasource.",
    },
    {
      title: "Check the metrics read path", severity: "info",
      body: "`make monitoring-status` lists pods and dumps the StoreAPI endpoints the Querier has discovered (via /api/v1/stores) — the fastest way to confirm sidecar + store are both wired into the global view.",
    },
  ],
};

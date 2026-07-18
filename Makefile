# o11y-lab — observability home lab
#
# A kind-based playground for experimenting with an open-source o11y stack:
# Prometheus, Grafana, Thanos, Loki, and a custom OpenTelemetry Collector distro.

CLUSTER_NAME  ?= o11y-lab
KIND_CONFIG   ?= kind/kind-cluster.yaml
KUBE_CONTEXT  ?= kind-$(CLUSTER_NAME)

MON_NS        ?= monitoring
KPS_RELEASE   ?= kps
# renovate: datasource=helm depName=kube-prometheus-stack registryUrl=https://prometheus-community.github.io/helm-charts
KPS_VERSION   ?= 87.17.0
KPS_VALUES    ?= monitoring/kube-prometheus-stack/values.yaml

LOKI_RELEASE  ?= loki
# renovate: datasource=helm depName=loki registryUrl=https://grafana.github.io/helm-charts
LOKI_VERSION  ?= 7.1.0
LOKI_VALUES   ?= monitoring/loki/values.yaml

OTELCOL_RELEASE ?= otel-collector
# renovate: datasource=helm depName=opentelemetry-collector registryUrl=https://open-telemetry.github.io/opentelemetry-helm-charts
OTELCOL_VERSION ?= 0.165.0
OTELCOL_VALUES  ?= otel-collector/values.yaml

.DEFAULT_GOAL := help

.PHONY: help
help: ## Show this help
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| sort \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}'

## --- Cluster lifecycle -------------------------------------------------------

.PHONY: cluster-up
cluster-up: ## Create the kind cluster (1 control-plane + 3 workers)
	kind create cluster --config $(KIND_CONFIG)

.PHONY: cluster-down
cluster-down: ## Delete the kind cluster
	kind delete cluster --name $(CLUSTER_NAME)

.PHONY: cluster-status
cluster-status: ## Show cluster nodes and info
	kubectl cluster-info --context $(KUBE_CONTEXT)
	kubectl get nodes -o wide --context $(KUBE_CONTEXT)

.PHONY: cluster-recreate
cluster-recreate: cluster-down cluster-up ## Recreate the cluster from scratch

## --- Monitoring stack (Prometheus + Grafana + Thanos) ------------------------

.PHONY: helm-repos
helm-repos: ## Add/update the prometheus-community, grafana and open-telemetry helm repos
	helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
	helm repo add grafana https://grafana.github.io/helm-charts
	helm repo add open-telemetry https://open-telemetry.github.io/opentelemetry-helm-charts
	helm repo update prometheus-community grafana open-telemetry

.PHONY: monitoring-up
monitoring-up: helm-repos ## Deploy MinIO, kube-prometheus-stack (+Thanos sidecar), Thanos and Loki
	kubectl apply -f monitoring/namespace.yaml
	kubectl apply -f monitoring/minio/
	helm upgrade --install $(KPS_RELEASE) prometheus-community/kube-prometheus-stack \
		--version $(KPS_VERSION) -n $(MON_NS) -f $(KPS_VALUES) --wait --timeout 8m
	kubectl apply -f monitoring/thanos/
	$(MAKE) loki-up
	$(MAKE) otel-collector-up

.PHONY: loki-up
loki-up: ## Deploy Loki (SingleBinary, backed by MinIO) + Grafana datasource
	kubectl apply -f monitoring/loki/minio-loki-buckets.yaml
	helm upgrade --install $(LOKI_RELEASE) grafana/loki \
		--version $(LOKI_VERSION) -n $(MON_NS) -f $(LOKI_VALUES) --wait --timeout 6m
	kubectl apply -f monitoring/loki/grafana-datasource.yaml

.PHONY: otel-collector-up
otel-collector-up: ## Deploy the OTel Collector (community k8s distro) shipping pod logs to Loki
	helm upgrade --install $(OTELCOL_RELEASE) open-telemetry/opentelemetry-collector \
		--version $(OTELCOL_VERSION) -n $(MON_NS) -f $(OTELCOL_VALUES) --wait --timeout 5m

.PHONY: monitoring-down
monitoring-down: ## Remove the monitoring stack (keeps the namespace/PVCs)
	-helm uninstall $(OTELCOL_RELEASE) -n $(MON_NS)
	-kubectl delete -f monitoring/loki/grafana-datasource.yaml
	-helm uninstall $(LOKI_RELEASE) -n $(MON_NS)
	-kubectl delete -f monitoring/thanos/
	-helm uninstall $(KPS_RELEASE) -n $(MON_NS)
	-kubectl delete -f monitoring/minio/

.PHONY: monitoring-status
monitoring-status: ## Show monitoring pods and Thanos StoreAPI endpoints
	kubectl -n $(MON_NS) get pods
	@echo "--- thanos stores ---"
	kubectl -n $(MON_NS) exec deploy/thanos-query -- wget -qO- http://localhost:9090/api/v1/stores

.PHONY: grafana
grafana: ## Print Grafana URL and credentials
	@echo "Grafana:  http://localhost:30080  (admin / passpass)"

## --- Docs --------------------------------------------------------------------

DOCS_PORT ?= 8000

.PHONY: docs
docs: ## Serve the interactive architecture docs at http://localhost:$(DOCS_PORT)
	-python3 docs/gen/build-data.py
	@echo "Architecture docs → http://localhost:$(DOCS_PORT)  (Ctrl-C to stop)"
	cd docs && python3 -m http.server $(DOCS_PORT)

.PHONY: docs-build
docs-build: ## Refresh the generated docs data (versions) without serving
	python3 docs/gen/build-data.py

.PHONY: thanos-query-ui
thanos-query-ui: ## Port-forward the Thanos Query UI to http://localhost:9090
	kubectl -n $(MON_NS) port-forward svc/thanos-query 9090:9090

.PHONY: minio-console
minio-console: ## Port-forward the MinIO console to http://localhost:9001 (minio / minio123)
	kubectl -n $(MON_NS) port-forward svc/minio 9001:9001

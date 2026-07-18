# o11y-lab docs

An interactive, self-contained architecture site for the lab — dark/light,
with a drill-down diagram, component inventory, pipeline views, and roadmap.
Plain HTML + CSS + vanilla JS, no build step and no external dependencies.

## Run

```bash
make docs      # → http://localhost:8000
```

`make docs` first runs the version generator, then serves `docs/` with Python's
built-in HTTP server. Stop with Ctrl-C.

## Views

- **Diagram** — the stack as tiers (platform → sources → collection → storage →
  query → visualization). Hover a node to trace its data flows; click to open a
  drill-down panel (facts, config, access, dependencies, source-file links).
  Toggle a signal in the legend to isolate metrics / logs / object-storage / etc.
- **Inventory** — every component in a sortable, searchable table.
- **Pipelines** — the metrics and logs paths, step by step.
- **Roadmap** — milestones + open evaluation issues.

The search box (top bar) filters the diagram and the inventory together.

## Keeping it up to date

Everything renders from **`data/architecture.js`** — the single source of truth.
To reflect a change in the lab, edit that file:

- **New component** → add an entry to `components` (with `tier`, `status`,
  `signals`, `sources`, `depends`), then wire it into `flows` and, if relevant,
  `pipelines` / `roadmap`.
- **Status/roadmap change** → flip `status` and update `roadmap` / `evaluations`.

Volatile **version numbers** are refreshed automatically: `docs/gen/build-data.py`
reads the `Makefile` (chart versions) and manifests (image tags) and writes
`data/generated.js`, which overrides any component whose `versionKey` matches.
Run it via `make docs` / `make docs-build`. If it produces nothing, the docs
fall back to the versions written inline in `architecture.js`.

## Files

```
docs/
├── index.html            # shell + drawer markup
├── assets/styles.css     # design system (light/dark via CSS variables)
├── assets/app.js         # renderer (diagram, table, pipelines, roadmap, drill-down)
├── data/architecture.js  # ← single source of truth (edit this)
├── data/generated.js     # ← auto-generated versions (do not edit)
└── gen/build-data.py     # version generator
```

# o11y-lab docs

A self-contained documentation site for the lab, in **two views** that share a
single data source. Plain HTML + CSS + vanilla JS, no build step and no external
dependencies.

- **`index.html` — interactive map.** A dark/light drill-down diagram, component
  inventory, pipeline views, and roadmap.
- **`guide.html` — written handbook.** A traditional, sectioned reference (think
  library docs): overview, commands, a full component reference, an annotated
  configuration reference, the design decisions behind the stack, an operations
  runbook, and the roadmap.

Both render entirely from **`data/architecture.js`**, so they never drift apart.
Each links to the other from the top bar.

## Run

```bash
make docs      # → http://localhost:8000  (opens the interactive map; /guide.html for the handbook)
```

`make docs` first runs the version generator, then serves `docs/` with Python's
built-in HTTP server. Stop with Ctrl-C.

## Interactive map views (`index.html`)

- **Diagram** — the stack as tiers (platform → sources → collection → storage →
  query → visualization). Hover a node to trace its data flows; click to open a
  drill-down panel (facts, config, access, dependencies, source-file links).
  Toggle a signal in the legend to isolate metrics / logs / object-storage / etc.
- **Inventory** — every component in a sortable, searchable table.
- **Pipelines** — the metrics and logs paths, step by step.
- **Roadmap** — milestones + open evaluation issues.

The search box (top bar) filters the diagram and the inventory together.

## Handbook sections (`guide.html`)

Overview · Getting started (commands) · Architecture (per-component reference) ·
Telemetry pipelines · Configuration reference · Design decisions · Operations &
gotchas · Roadmap. A sticky table of contents tracks your position as you scroll.

## Keeping it up to date

**Every project change must be reflected here** — both views render from
**`data/architecture.js`**, so editing that one file updates the map *and* the
handbook together. When you change the lab:

- **New component** → add an entry to `components` (with `tier`, `status`,
  `signals`, `sources`, `depends`), then wire it into `flows` and, if relevant,
  `pipelines` / `roadmap`.
- **New config file or notable choice** → add it to `configFiles` /
  `decisions` (the lower, written-docs half of the file) so the handbook stays a
  complete analysis rather than a stub.
- **Status/roadmap change** → flip `status` and update `roadmap` / `evaluations`.
- **New operational caveat** → add it to `operations`.

Volatile **version numbers** are refreshed automatically: `docs/gen/build-data.py`
reads the `Makefile` (chart versions) and manifests (image tags) and writes
`data/generated.js`, which overrides any component whose `versionKey` matches.
Run it via `make docs` / `make docs-build`. If it produces nothing, the docs
fall back to the versions written inline in `architecture.js`.

## Files

```
docs/
├── index.html            # interactive map — shell + drawer markup
├── guide.html            # written handbook — shell (TOC + article)
├── assets/styles.css     # shared design system (light/dark via CSS variables)
├── assets/app.js         # map renderer (diagram, table, pipelines, roadmap, drill-down)
├── assets/guide.css      # handbook layout (sidebar TOC + prose)
├── assets/guide.js       # handbook renderer (overview, components, config, decisions, …)
├── data/architecture.js  # ← single source of truth for BOTH views (edit this)
├── data/generated.js     # ← auto-generated versions (do not edit)
└── gen/build-data.py     # version generator
```

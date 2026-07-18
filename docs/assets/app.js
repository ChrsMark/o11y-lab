/* o11y-lab docs — renderer. Everything is derived from window.ARCHITECTURE. */
(function () {
  "use strict";
  const A = window.ARCHITECTURE;
  if (!A) { document.body.innerHTML = "<p style='padding:2rem'>architecture.js failed to load.</p>"; return; }

  // Overlay auto-generated versions (from the Makefile) when present.
  if (window.GENERATED && window.GENERATED.versions) {
    A.components.forEach(c => {
      if (c.versionKey && window.GENERATED.versions[c.versionKey]) c.version = window.GENERATED.versions[c.versionKey];
    });
  }

  const SIGCOLOR = { metrics: "#f59e0b", logs: "#06b6d4", objstore: "#8b5cf6", query: "#10b981", alerts: "#ef4444" };
  const SIGWEIGHT = { metrics: 0, query: 1, objstore: 2, alerts: 3, logs: 5 };
  const NS = "http://www.w3.org/2000/svg";
  const byId = Object.fromEntries(A.components.map(c => [c.id, c]));
  const tierOrder = Object.fromEntries(A.tiers.map((t, i) => [t.id, i]));
  const $ = (s, r = document) => r.querySelector(s);
  const fileUrl = p => `${A.meta.repo}/blob/${A.meta.branch}/${p}`;
  const issueUrl = n => `${A.meta.repo}/issues/${n}`;

  function h(tag, attrs, kids) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === "class") e.className = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];
      else if (k === "text") e.textContent = attrs[k];
      else if (k === "on") for (const ev in attrs.on) e.addEventListener(ev, attrs.on[ev]);
      else if (k === "data") for (const d in attrs.data) e.dataset[d] = attrs.data[d];
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(k => k != null && e.appendChild(typeof k === "string" ? document.createTextNode(k) : k));
    return e;
  }
  function s(tag, attrs) {
    const e = document.createElementNS(NS, tag);
    for (const k in (attrs || {})) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    return e;
  }

  /* -------------------------------------------------------------- state */
  const state = { selected: null, hover: null, signals: new Set(A.signals.map(x => x.id)), q: "" };

  /* -------------------------------------------------------------- theme */
  const themeBtn = $("#theme");
  function setTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    localStorage.setItem("o11y-theme", t);
    themeBtn.textContent = t === "dark" ? "☀️" : "🌙";
  }
  themeBtn.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme")
      || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    setTheme(cur === "dark" ? "light" : "dark");
  });
  { const saved = localStorage.getItem("o11y-theme"); if (saved) setTheme(saved);
    else themeBtn.textContent = matchMedia("(prefers-color-scheme: dark)").matches ? "☀️" : "🌙"; }

  /* -------------------------------------------------------------- header meta */
  $("#tagline").textContent = A.meta.tagline;
  $("#rev").textContent = A.meta.revision;

  /* -------------------------------------------------------------- stats */
  (function stats() {
    const active = A.components.filter(c => c.status === "active").length;
    const planned = A.components.filter(c => c.status === "planned").length;
    const namespaces = new Set(A.components.map(c => c.namespace).filter(n => n && n !== "—" && n !== "(all)")).size;
    const charts = new Set(A.components.filter(c => c.kind === "helm").map(c => c.versionKey)).size;
    const tiles = [
      ["Live components", active], ["Planned", planned], ["Namespaces", namespaces],
      ["Helm charts", charts], ["Data flows", A.flows.length], ["Signal types", A.signals.length],
    ];
    const wrap = $("#stats");
    tiles.forEach(([l, n]) => wrap.appendChild(h("div", { class: "stat" }, [
      h("div", { class: "n", text: String(n) }), h("div", { class: "l", text: l }),
    ])));
  })();

  /* -------------------------------------------------------------- legend */
  (function legend() {
    const wrap = $("#legend");
    A.signals.forEach(sig => {
      const chip = h("span", { class: "chip active", data: { sig: sig.id }, on: {
        click: () => { state.signals.has(sig.id) ? state.signals.delete(sig.id) : state.signals.add(sig.id);
          chip.classList.toggle("off"); chip.classList.toggle("active"); paintDiagram(); }
      } }, [ h("span", { class: "dot" }), sig.label ]);
      chip.querySelector(".dot").style.background = SIGCOLOR[sig.id];
      wrap.appendChild(chip);
    });
  })();

  /* -------------------------------------------------------------- diagram */
  const NODE_W = 172, NODE_H = 58, GAP_X = 26, BAND_GAP = 60, GUT = 152, PAD = 28;
  const pos = {};
  function layout() {
    const tiers = A.tiers.map(t => ({
      ...t, nodes: A.components.filter(c => c.tier === t.id)
        .sort((a, b) => (SIGWEIGHT[(a.signals || [])[0]] ?? 4) - (SIGWEIGHT[(b.signals || [])[0]] ?? 4))
    }));
    let maxRow = 0;
    tiers.forEach(t => { const w = t.nodes.length * NODE_W + (t.nodes.length - 1) * GAP_X; if (w > maxRow) maxRow = w; });
    const svgW = GUT + maxRow + PAD;
    tiers.forEach((t, ti) => {
      const y = PAD + ti * (NODE_H + BAND_GAP);
      const rowW = t.nodes.length * NODE_W + (t.nodes.length - 1) * GAP_X;
      const startX = GUT + (maxRow - rowW) / 2;
      t.nodes.forEach((c, i) => {
        const x = startX + i * (NODE_W + GAP_X);
        pos[c.id] = { x, y, w: NODE_W, h: NODE_H, cx: x + NODE_W / 2, cy: y + NODE_H / 2 };
      });
    });
    return { tiers, svgW, svgH: PAD + tiers.length * (NODE_H + BAND_GAP) - BAND_GAP + PAD };
  }

  function edgePath(f, t) {
    const a = pos[f], b = pos[t]; if (!a || !b) return "";
    let sx, sy, tx, ty, c1x, c1y, c2x, c2y;
    if (Math.abs(a.cy - b.cy) < 2) { // same tier -> horizontal
      sy = a.cy; ty = b.cy;
      if (b.cx > a.cx) { sx = a.x + a.w; tx = b.x; } else { sx = a.x; tx = b.x + b.w; }
      const mx = (sx + tx) / 2; c1x = mx; c1y = sy; c2x = mx; c2y = ty;
    } else if (b.cy > a.cy) { // downward
      sx = a.cx; sy = a.y + a.h; tx = b.cx; ty = b.y;
      const my = (sy + ty) / 2; c1x = sx; c1y = my; c2x = tx; c2y = my;
    } else { // upward
      sx = a.cx; sy = a.y; tx = b.cx; ty = b.y + b.h;
      const my = (sy + ty) / 2; c1x = sx; c1y = my; c2x = tx; c2y = my;
    }
    return `M${sx},${sy} C${c1x},${c1y} ${c2x},${c2y} ${tx},${ty}`;
  }

  let edgeEls = [], nodeEls = {};
  (function drawDiagram() {
    const { tiers, svgW, svgH } = layout();
    const svg = s("svg", { class: "diagram", viewBox: `0 0 ${svgW} ${svgH}`, preserveAspectRatio: "xMidYMid meet" });

    // tier bands + labels
    tiers.forEach((t, ti) => {
      const y = PAD + ti * (NODE_H + BAND_GAP);
      svg.appendChild(s("rect", { class: "tier-band", x: 8, y: y - 16, width: svgW - 16, height: NODE_H + 32, rx: 14 }));
      const lab = s("text", { class: "tier-label", x: 20, y: y + NODE_H / 2 - 4 }); lab.textContent = t.label; svg.appendChild(lab);
      const hint = s("text", { class: "tier-hint", x: 20, y: y + NODE_H / 2 + 12 }); hint.textContent = t.hint || ""; svg.appendChild(hint);
    });

    // edges (under nodes)
    const eg = s("g", {});
    A.flows.forEach(f => {
      const p = s("path", { class: "edge", d: edgePath(f.from, f.to), "data-signal": f.signal, "data-from": f.from, "data-to": f.to });
      eg.appendChild(p); edgeEls.push({ el: p, f });
    });
    svg.appendChild(eg);

    // nodes
    A.components.forEach(c => {
      const p = pos[c.id]; if (!p) return;
      const g = s("g", { class: `node ${c.status}`, "data-id": c.id, tabindex: 0, role: "button", "aria-label": c.name });
      g.appendChild(s("rect", { class: "box", x: p.x, y: p.y, width: p.w, height: p.h, rx: 13 }));
      const icn = s("text", { class: "icn", x: p.x + 16, y: p.y + p.h / 2 + 6 }); icn.textContent = c.icon || "•"; g.appendChild(icn);
      const title = s("text", { class: "title", x: p.x + 42, y: p.y + 24 }); title.textContent = c.name; g.appendChild(title);
      const subTxt = (c.namespace && c.namespace !== "—" && c.namespace !== "(all)") ? c.namespace : c.kind;
      const sub = s("text", { class: "sub", x: p.x + 42, y: p.y + 41 }); sub.textContent = subTxt; g.appendChild(sub);
      g.appendChild(s("circle", { class: "stat-dot", cx: p.x + p.w - 14, cy: p.y + 15 }));
      const open = () => selectNode(c.id);
      g.addEventListener("click", open);
      g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
      g.addEventListener("mouseenter", () => { state.hover = c.id; paintDiagram(); });
      g.addEventListener("mouseleave", () => { state.hover = null; paintDiagram(); });
      svg.appendChild(g); nodeEls[c.id] = g;
    });

    $("#diagram").appendChild(svg);
    paintDiagram();
  })();

  function paintDiagram() {
    const focus = state.hover || state.selected;
    let linked = null;
    if (focus) {
      linked = new Set([focus]);
      A.flows.forEach(f => { if (f.from === focus) linked.add(f.to); if (f.to === focus) linked.add(f.from); });
    }
    const q = state.q.trim().toLowerCase();
    edgeEls.forEach(({ el, f }) => {
      el.classList.remove("dim", "hot", "flowing");
      const visible = state.signals.has(f.signal);
      if (focus) {
        if (visible && (f.from === focus || f.to === focus)) el.classList.add("hot", "flowing");
        else el.classList.add("dim");
      } else if (!visible) el.classList.add("dim");
    });
    A.components.forEach(c => {
      const g = nodeEls[c.id]; if (!g) return;
      g.classList.toggle("selected", c.id === state.selected);
      let dim = false;
      if (focus && linked && !linked.has(c.id)) dim = true;
      if (q && !(`${c.name} ${c.role || ""} ${c.tier} ${(c.signals || []).join(" ")}`.toLowerCase().includes(q))) dim = true;
      g.classList.toggle("dim", dim);
    });
  }

  /* -------------------------------------------------------------- drawer */
  const scrim = $("#scrim"), drawer = $("#drawer");
  function closeDrawer() { drawer.classList.remove("show"); scrim.classList.remove("show"); state.selected = null; paintDiagram(); }
  scrim.addEventListener("click", closeDrawer);
  $("#drawer-close").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });

  function selectNode(id) {
    const c = byId[id]; if (!c) return;
    state.selected = id;
    const b = $("#drawer-body"); b.innerHTML = "";
    $("#drawer-icon").textContent = c.icon || "•";
    $("#drawer-title").textContent = c.name;
    $("#drawer-role").textContent = c.role || "";

    const badges = h("div", { class: "badges" }, [
      h("span", { class: `badge status-${c.status}`, text: c.status === "active" ? "● live" : "○ planned" }),
      h("span", { class: "badge", text: c.kind }),
      ...(c.signals || []).map(sg => h("span", { class: `badge sig ${sg}`, text: sg })),
    ]);
    b.appendChild(badges);
    if (c.issue) b.appendChild(h("div", { class: "access" }, [
      "Tracked in ", h("a", { href: issueUrl(c.issue), target: "_blank", text: `issue #${c.issue}` }),
    ]));
    if (c.description) b.appendChild(h("p", { class: "desc", text: c.description }));

    const facts = [["Tier", (A.tiers.find(t => t.id === c.tier) || {}).label], ["Namespace", c.namespace], ["Version", c.version], ["Kind", c.kind]]
      .filter(([, v]) => v);
    b.appendChild(h("div", { class: "section-t", text: "Facts" }));
    b.appendChild(h("dl", { class: "kv" }, facts.flatMap(([k, v]) => [h("dt", { text: k }), h("dd", { text: v })])));

    if (c.config && c.config.length) {
      b.appendChild(h("div", { class: "section-t", text: "Configuration" }));
      b.appendChild(h("dl", { class: "kv" }, c.config.flatMap(kv => [h("dt", { text: kv.k }), h("dd", { text: kv.v })])));
    }
    if (c.access) {
      b.appendChild(h("div", { class: "section-t", text: "Access" }));
      const box = h("div", { class: "access" }, [h("div", { html: `<code>${c.access.url}</code>` })]);
      if (c.access.creds) box.appendChild(h("div", { html: `credentials: <code>${c.access.creds}</code>` }));
      b.appendChild(box);
    }
    if (c.depends && c.depends.length) {
      b.appendChild(h("div", { class: "section-t", text: "Depends on" }));
      b.appendChild(h("div", { class: "depchips" }, c.depends.map(d =>
        h("button", { text: (byId[d] || { name: d }).name, on: { click: () => selectNode(d) } }))));
    }
    const dependents = A.components.filter(x => (x.depends || []).includes(id));
    if (dependents.length) {
      b.appendChild(h("div", { class: "section-t", text: "Used by" }));
      b.appendChild(h("div", { class: "depchips" }, dependents.map(d =>
        h("button", { text: d.name, on: { click: () => selectNode(d.id) } }))));
    }
    if (c.sources && c.sources.length) {
      b.appendChild(h("div", { class: "section-t", text: "Source files" }));
      b.appendChild(h("div", { class: "filelist" }, c.sources.map(p =>
        h("a", { href: fileUrl(p), target: "_blank" }, ["📄 ", p]))));
    }

    drawer.classList.add("show"); scrim.classList.add("show");
    drawer.scrollTop = 0; paintDiagram();
  }

  /* -------------------------------------------------------------- inventory table */
  (function table() {
    const cols = [
      ["name", "Component"], ["tier", "Tier"], ["kind", "Kind"],
      ["namespace", "Namespace"], ["version", "Version"], ["status", "Status"], ["signals", "Signals"],
    ];
    const thead = h("thead", {}, [h("tr", {}, cols.map(([k, l]) =>
      h("th", { data: { col: k }, on: { click: () => sortBy(k) } }, [l])))]);
    const tbody = h("tbody", {});
    const table = h("table", { class: "inv" }, [thead, tbody]);
    $("#inventory").appendChild(table);

    let sortKey = "tier", asc = true;
    function tierIdx(c) { return tierOrder[c.tier] ?? 99; }
    function render() {
      tbody.innerHTML = "";
      const rows = A.components.slice().sort((a, b) => {
        let av, bv;
        if (sortKey === "tier") { av = tierIdx(a); bv = tierIdx(b); }
        else if (sortKey === "signals") { av = (a.signals || []).length; bv = (b.signals || []).length; }
        else { av = (a[sortKey] || "").toString().toLowerCase(); bv = (b[sortKey] || "").toString().toLowerCase(); }
        return (av < bv ? -1 : av > bv ? 1 : 0) * (asc ? 1 : -1);
      });
      const q = state.q.trim().toLowerCase();
      rows.forEach(c => {
        const tr = h("tr", { on: { click: () => { showView("diagram"); selectNode(c.id); } } }, [
          h("td", { class: "name" }, [`${c.icon || ""} ${c.name}`]),
          h("td", {}, [(A.tiers.find(t => t.id === c.tier) || {}).label || c.tier]),
          h("td", {}, [h("span", { class: "tag", text: c.kind })]),
          h("td", {}, [c.namespace || "—"]),
          h("td", { html: `<span style="font-family:var(--mono);font-size:12px">${c.version || "—"}</span>` }),
          h("td", {}, [h("span", { class: `badge status-${c.status}`, text: c.status })]),
          h("td", {}, [h("span", { class: "sig-dots" }, (c.signals || []).map(sg => {
            const i = h("i"); i.style.background = SIGCOLOR[sg]; i.title = sg; return i;
          }))]),
        ]);
        if (q && !(`${c.name} ${c.role || ""} ${c.tier} ${c.namespace} ${(c.signals || []).join(" ")}`.toLowerCase().includes(q)))
          tr.classList.add("hide");
        tbody.appendChild(tr);
      });
    }
    function sortBy(k) { if (sortKey === k) asc = !asc; else { sortKey = k; asc = true; } render(); }
    table._render = render; window.__renderTable = render; render();
  })();

  /* -------------------------------------------------------------- pipelines */
  (function pipelines() {
    const wrap = $("#pipelines");
    A.pipelines.forEach(p => {
      const col = SIGCOLOR[p.signal];
      const card = h("div", { class: "pipe" }, [
        h("div", { class: "ph" }, [
          (() => { const bar = h("div", { class: "bar" }); bar.style.background = col; return bar; })(),
          h("div", {}, [h("h3", { text: p.name }), h("p", { text: p.summary })]),
        ]),
      ]);
      const steps = h("div", { class: "steps" });
      p.steps.forEach((st, i) => {
        const comp = byId[st.component] || { name: st.component };
        const num = h("div", { class: "num", text: String(i + 1) }); num.style.background = col;
        steps.appendChild(h("div", { class: "step" }, [
          num,
          h("div", { class: "st-body" }, [
            h("b", { text: `${comp.icon || ""} ${comp.name}`, on: { click: () => { showView("diagram"); selectNode(st.component); } } }),
            h("p", { text: st.note }),
          ]),
        ]));
      });
      card.appendChild(steps); wrap.appendChild(card);
    });
  })();

  /* -------------------------------------------------------------- roadmap */
  (function roadmap() {
    const wrap = $("#roadmap");
    const list = h("div", { class: "road" });
    A.roadmap.forEach(m => {
      list.appendChild(h("div", { class: `milestone ${m.status}` }, [
        h("div", { class: "step-n", text: String(m.step) }),
        h("div", { class: "m-body" }, [
          h("h4", { text: m.title }),
          h("div", { class: "s", text: m.status === "done" ? "Completed" : "Planned" }),
        ]),
        m.issue ? h("a", { href: issueUrl(m.issue), target: "_blank" }, [h("span", { class: "pill planned", text: `issue #${m.issue}` })])
          : h("span", { class: `pill ${m.status}`, text: m.status }),
      ]));
    });
    wrap.appendChild(list);
    if (A.evaluations && A.evaluations.length) {
      const ev = h("div", { class: "evals" }, [h("div", { class: "section-head" }, [
        h("h2", { text: "Open evaluations" }), h("p", { text: "Future-proofing threads tracked as issues" })])]);
      A.evaluations.forEach(e => ev.appendChild(h("div", { class: "eval-row" }, [
        h("a", { class: "q", href: issueUrl(e.issue), target: "_blank", text: `#${e.issue}` }),
        h("div", { text: e.title }),
      ])));
      wrap.appendChild(ev);
    }
  })();

  /* -------------------------------------------------------------- tabs + search */
  function showView(v) {
    document.querySelectorAll(".view").forEach(el => el.classList.toggle("active", el.dataset.view === v));
    document.querySelectorAll(".tab").forEach(el => el.classList.toggle("active", el.dataset.view === v));
  }
  document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => showView(t.dataset.view)));

  const search = $("#q");
  search.addEventListener("input", () => {
    state.q = search.value;
    paintDiagram();
    if (window.__renderTable) window.__renderTable();
  });

  showView("diagram");
})();

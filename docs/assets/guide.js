/* o11y-lab written handbook — renderer. Everything derives from window.ARCHITECTURE.
   This page is a traditional, sectioned documentation site (like library docs):
   overview, commands, a full component reference, config files, and the design
   decisions behind the stack. It shares its data with the interactive map, so
   editing data/architecture.js updates both views. */
(function () {
  "use strict";
  const A = window.ARCHITECTURE;
  const article = document.getElementById("article");
  if (!A) { article.innerHTML = "<p style='padding:2rem'>architecture.js failed to load.</p>"; return; }

  // Overlay auto-generated versions (from the Makefile) when present.
  if (window.GENERATED && window.GENERATED.versions) {
    A.components.forEach(c => {
      if (c.versionKey && window.GENERATED.versions[c.versionKey]) c.version = window.GENERATED.versions[c.versionKey];
    });
  }

  const SIGCOLOR = { metrics: "#f59e0b", logs: "#06b6d4", objstore: "#8b5cf6", query: "#10b981", alerts: "#ef4444" };
  const byId = Object.fromEntries(A.components.map(c => [c.id, c]));
  const tierName = id => (A.tiers.find(t => t.id === id) || {}).label || id;
  const fileUrl = p => `${A.meta.repo}/blob/${A.meta.branch}/${p}`;
  const issueUrl = n => `${A.meta.repo}/issues/${n}`;

  /* ---------------------------------------------------------------- helpers */
  function h(tag, attrs, kids) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === "class") e.className = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];
      else if (k === "text") e.textContent = attrs[k];
      else if (k === "on") for (const ev in attrs.on) e.addEventListener(ev, attrs.on[ev]);
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(k => k != null && e.appendChild(typeof k === "string" ? document.createTextNode(k) : k));
    return e;
  }
  const heading = (level, id, label, iconHtml) => {
    const el = h(level, { id }, []);
    if (iconHtml) el.appendChild(h("span", { class: "icn", html: iconHtml }));
    el.appendChild(document.createTextNode(label));
    el.appendChild(h("a", { class: "anchor", href: "#" + id, "aria-hidden": "true", text: "#" }));
    return el;
  };
  const statusBadge = c => h("span", { class: `badge status-${c.status}`, text: c.status === "active" ? "● live" : "○ planned" });
  const sigBadges = c => (c.signals || []).map(sg => h("span", { class: `badge sig ${sg}`, text: sg }));

  /* ---------------------------------------------------------------- header meta */
  document.getElementById("tagline").textContent = "documentation";
  const rev = document.getElementById("rev");
  if (rev) rev.textContent = A.meta.revision || "";

  /* ---------------------------------------------------------------- theme (matches app.js) */
  const themeBtn = document.getElementById("theme");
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

  /* ---------------------------------------------------------------- TOC registry */
  const toc = []; // { id, label, subs: [{id,label}] }
  function section(id, label) {
    const sec = h("section", { id, "data-toc": id });
    article.appendChild(sec);
    const entry = { id, label, subs: [] };
    toc.push(entry);
    sec._toc = entry;
    return sec;
  }

  /* ============================================================ 1. Overview */
  (function overview() {
    const sec = section("overview", "Overview");
    sec.appendChild(heading("h2", "overview-h", "Overview"));
    (A.guide?.intro || []).forEach((p, i) =>
      sec.appendChild(h("p", { class: i === 0 ? "lead" : "", html: p })));

    if (A.guide?.prerequisites?.length) {
      sec.appendChild(heading("h3", "prerequisites", "Prerequisites"));
      sec._toc.subs.push({ id: "prerequisites", label: "Prerequisites" });
      const ul = h("ul", {});
      A.guide.prerequisites.forEach(p =>
        ul.appendChild(h("li", { html: `<code>${p.name}</code> — ${p.note}` })));
      sec.appendChild(ul);
    }
    if (A.guide?.conventions?.length) {
      sec.appendChild(heading("h3", "conventions", "Conventions"));
      sec._toc.subs.push({ id: "conventions", label: "Conventions" });
      const ul = h("ul", {});
      A.guide.conventions.forEach(c => ul.appendChild(h("li", { html: c })));
      sec.appendChild(ul);
    }
  })();

  /* ==================================================== 2. Getting started */
  (function gettingStarted() {
    if (!A.commands?.length) return;
    const sec = section("getting-started", "Getting started");
    sec.appendChild(heading("h2", "getting-started-h", "Getting started"));
    sec.appendChild(h("p", { class: "section-lead", html:
      "Everything is driven by <code>make</code> (run <code>make help</code> for the full list). All commands target the <code>kind-o11y-lab</code> context and the <code>monitoring</code> namespace. A cold start is <code>make cluster-up</code> then <code>make monitoring-up</code>." }));
    A.commands.forEach(g => {
      const grp = h("div", { class: "cmd-group" }, [
        h("div", { class: "cg-head", text: g.group }),
        g.note ? h("p", { class: "cg-note", text: g.note }) : null,
      ]);
      g.items.forEach(it => grp.appendChild(h("div", { class: "cmd-row" }, [
        h("div", { class: "cmd", text: it.cmd }),
        h("div", { class: "cmd-desc", text: it.desc }),
      ])));
      sec.appendChild(grp);
    });
  })();

  /* ===================================================== 3. Architecture */
  (function architecture() {
    const sec = section("architecture", "Architecture");
    sec.appendChild(heading("h2", "architecture-h", "Architecture"));
    sec.appendChild(h("p", { html:
      "The stack is organised as tiers, drawn top-to-bottom in data-flow order. Telemetry originates in the <strong>sources</strong> tier, is gathered by <strong>collection</strong> agents, persisted to <strong>object storage</strong>, exposed through the <strong>query</strong> layer, and finally surfaced in <strong>visualization</strong>. Each component below notes its role, key configuration, how to reach it, and its source files." }));
    sec.appendChild(h("p", { class: "section-lead", html:
      "Prefer to explore it visually? The <a href='index.html'>interactive map</a> renders these same components as a hoverable, drill-down diagram." }));

    // Group components by tier, in tier order.
    A.tiers.forEach(tier => {
      const comps = A.components.filter(c => c.tier === tier.id);
      if (!comps.length) return;
      sec.appendChild(h("div", { class: "tier-rule", html: `${tier.label}${tier.hint ? " · <span style='font-weight:500;text-transform:none;letter-spacing:0'>" + tier.hint + "</span>" : ""}` }));

      comps.forEach(c => {
        const cid = "comp-" + c.id;
        sec._toc.subs.push({ id: cid, label: c.name });
        const head = heading("h3", cid, c.name, c.icon ? c.icon : null);
        head.appendChild(h("span", { class: "inline-badges" }, [statusBadge(c), ...sigBadges(c)]));
        sec.appendChild(head);

        const block = h("div", { class: "comp" });
        if (c.role) block.appendChild(h("p", { class: "section-lead", text: c.role }));
        if (c.description) block.appendChild(h("p", { text: c.description }));
        if (c.issue) block.appendChild(h("p", { html:
          `Tracked in <a href="${issueUrl(c.issue)}" target="_blank" rel="noopener">issue #${c.issue}</a>.` }));

        // Facts
        const facts = [["Tier", tierName(c.tier)], ["Namespace", c.namespace], ["Version", c.version], ["Kind", c.kind]]
          .filter(([, v]) => v && v !== "—");
        const dl = h("dl", { class: "kv" });
        facts.forEach(([k, v]) => { dl.appendChild(h("dt", { text: k })); dl.appendChild(h("dd", { class: "mono", text: v })); });
        block.appendChild(dl);

        // Configuration key/values
        if (c.config?.length) {
          block.appendChild(h("h4", { text: "Configuration" }));
          const cdl = h("dl", { class: "kv" });
          c.config.forEach(kv => { cdl.appendChild(h("dt", { text: kv.k })); cdl.appendChild(h("dd", { class: "mono", text: kv.v })); });
          block.appendChild(cdl);
        }

        // Access
        if (c.access) {
          block.appendChild(h("h4", { text: "Access" }));
          const box = h("div", { class: "callout info" }, [
            h("div", { html: `<code>${c.access.url}</code>` }),
          ]);
          if (c.access.creds) box.appendChild(h("p", { html: `credentials: <code>${c.access.creds}</code>` }));
          block.appendChild(box);
        }

        // Relationships
        const relate = (label, ids) => {
          if (!ids.length) return;
          const p = h("p", {}, [h("strong", { text: label + ": " })]);
          ids.forEach((id, i) => {
            const t = byId[id];
            p.appendChild(h("a", { href: "#comp-" + id, text: (t || { name: id }).name }));
            if (i < ids.length - 1) p.appendChild(document.createTextNode(", "));
          });
          block.appendChild(p);
        };
        relate("Depends on", (c.depends || []).filter(d => byId[d]));
        relate("Used by", A.components.filter(x => (x.depends || []).includes(c.id)).map(x => x.id));

        // Source files
        if (c.sources?.length) {
          block.appendChild(h("h4", { text: "Source files" }));
          const files = h("div", { class: "files" });
          c.sources.forEach(p => { files.appendChild(h("a", { href: fileUrl(p), target: "_blank", rel: "noopener", text: p })); files.appendChild(h("br")); });
          block.appendChild(files);
        }
        sec.appendChild(block);
      });
    });
  })();

  /* ===================================================== 4. Pipelines */
  (function pipelines() {
    if (!A.pipelines?.length) return;
    const sec = section("pipelines", "Telemetry pipelines");
    sec.appendChild(heading("h2", "pipelines-h", "Telemetry pipelines"));
    sec.appendChild(h("p", { class: "section-lead", text: "The end-to-end signal paths, step by step." }));
    A.pipelines.forEach(p => {
      const pid = "pipe-" + p.id;
      sec._toc.subs.push({ id: pid, label: p.name });
      const head = heading("h3", pid, p.name);
      const dot = h("span", { class: "icn", text: "●" }); dot.style.color = SIGCOLOR[p.signal]; head.insertBefore(dot, head.firstChild);
      sec.appendChild(head);
      sec.appendChild(h("p", { text: p.summary }));
      const ol = h("ol", {});
      p.steps.forEach(st => {
        const comp = byId[st.component] || { name: st.component };
        ol.appendChild(h("li", {}, [
          h("a", { href: "#comp-" + st.component }, [h("strong", { text: `${comp.icon || ""} ${comp.name}` })]),
          " — ", st.note,
        ]));
      });
      sec.appendChild(ol);
    });
  })();

  /* ===================================================== 5. Configuration reference */
  (function configFiles() {
    if (!A.configFiles?.length) return;
    const sec = section("config", "Configuration reference");
    sec.appendChild(heading("h2", "config-h", "Configuration reference"));
    sec.appendChild(h("p", { class: "section-lead", html:
      "Every config file in the repo, what it declares, and the decisions baked into it. File names link to the source on GitHub." }));
    A.configFiles.forEach(f => {
      const card = h("div", { class: "card cfg" });
      const head = h("div", { class: "cfg-head" }, [
        h("h4", { text: f.title }),
        h("span", { class: "path" }, [h("a", { href: fileUrl(f.path), target: "_blank", rel: "noopener", text: f.path })]),
      ]);
      if (f.component && byId[f.component]) head.appendChild(h("a", { href: "#comp-" + f.component, class: "path", text: "↳ " + byId[f.component].name }));
      card.appendChild(head);
      if (f.summary) card.appendChild(h("p", { class: "cfg-sum", text: f.summary }));
      if (f.highlights?.length) {
        const ul = h("ul", { class: "hl" });
        f.highlights.forEach(x => ul.appendChild(h("li", { html: escapeInlineCode(x) })));
        card.appendChild(ul);
      }
      sec.appendChild(card);
    });
  })();

  /* ===================================================== 6. Design decisions */
  (function decisions() {
    if (!A.decisions?.length) return;
    const sec = section("decisions", "Design decisions");
    sec.appendChild(heading("h2", "decisions-h", "Design decisions"));
    sec.appendChild(h("p", { class: "section-lead", text: "Why the stack looks the way it does — the choices and the reasoning behind them." }));
    A.decisions.forEach(d => {
      const card = h("div", { class: "card decision" }, [
        h("h4", { text: d.title }),
        h("div", { class: "dl", text: "Choice" }),
        h("p", { class: "choice", html: escapeInlineCode(d.choice) }),
        h("div", { class: "dl", text: "Why" }),
        h("p", { class: "why", html: escapeInlineCode(d.why) }),
      ]);
      const refs = (d.refs || []).filter(r => byId[r]);
      if (refs.length) {
        const box = h("div", { class: "refs" });
        refs.forEach(r => box.appendChild(h("a", { href: "#comp-" + r, text: byId[r].name })));
        card.appendChild(box);
      }
      sec.appendChild(card);
    });
  })();

  /* ===================================================== 7. Operations */
  (function operations() {
    if (!A.operations?.length) return;
    const sec = section("operations", "Operations & gotchas");
    sec.appendChild(heading("h2", "operations-h", "Operations & gotchas"));
    sec.appendChild(h("p", { class: "section-lead", text: "Behaviours and pitfalls worth knowing when running the lab." }));
    A.operations.forEach(o => {
      const icon = o.severity === "warn" ? "⚠️" : "ℹ️";
      sec.appendChild(h("div", { class: `callout ${o.severity || "info"}` }, [
        h("div", { class: "c-title" }, [h("span", { class: "tagi", text: icon }), o.title]),
        h("p", { html: escapeInlineCode(o.body) }),
      ]));
    });
  })();

  /* ===================================================== 8. Roadmap */
  (function roadmap() {
    if (!A.roadmap?.length) return;
    const sec = section("roadmap", "Roadmap");
    sec.appendChild(heading("h2", "roadmap-h", "Roadmap"));
    sec.appendChild(h("p", { class: "section-lead", text: "Where the lab is and where it's going." }));
    const list = h("div", { class: "road" });
    A.roadmap.forEach(m => {
      list.appendChild(h("div", { class: `milestone ${m.status}` }, [
        h("div", { class: "step-n", text: String(m.step) }),
        h("div", { class: "m-body" }, [
          h("h4", { text: m.title }),
          h("div", { class: "s", text: m.status === "done" ? "Completed" : "Planned" }),
        ]),
        m.issue ? h("a", { href: issueUrl(m.issue), target: "_blank", rel: "noopener" }, [h("span", { class: "pill planned", text: `issue #${m.issue}` })])
          : h("span", { class: `pill ${m.status}`, text: m.status }),
      ]));
    });
    sec.appendChild(list);
    if (A.evaluations?.length) {
      sec.appendChild(heading("h3", "evaluations", "Open evaluations"));
      sec._toc.subs.push({ id: "evaluations", label: "Open evaluations" });
      sec.appendChild(h("p", { class: "section-lead", text: "Future-proofing threads tracked as issues." }));
      const ev = h("div", { class: "evals" });
      A.evaluations.forEach(e => ev.appendChild(h("div", { class: "eval-row" }, [
        h("a", { class: "q", href: issueUrl(e.issue), target: "_blank", rel: "noopener", text: `#${e.issue}` }),
        h("div", { text: e.title }),
      ])));
      sec.appendChild(ev);
    }
  })();

  /* ---------------------------------------------------------------- render TOC */
  (function renderToc() {
    const root = document.getElementById("toc");
    toc.forEach(entry => {
      const li = h("li", {}, [h("a", { href: "#" + entry.id, "data-toclink": entry.id, text: entry.label })]);
      if (entry.subs.length) {
        const sub = h("ul", { class: "sub" });
        entry.subs.forEach(s => sub.appendChild(h("li", {}, [h("a", { href: "#" + s.id, "data-toclink": s.id, text: s.label })])));
        li.appendChild(sub);
      }
      root.appendChild(li);
    });
  })();

  /* ---------------------------------------------------------------- scrollspy */
  (function scrollspy() {
    const links = Array.from(document.querySelectorAll("[data-toclink]"));
    const linkFor = Object.fromEntries(links.map(l => [l.getAttribute("data-toclink"), l]));
    const targets = links.map(l => document.getElementById(l.getAttribute("data-toclink"))).filter(Boolean);
    let ticking = false;
    function update() {
      ticking = false;
      let activeId = targets[0] && targets[0].id;
      for (const t of targets) { if (t.getBoundingClientRect().top <= 120) activeId = t.id; else break; }
      links.forEach(l => l.classList.remove("active"));
      if (activeId && linkFor[activeId]) linkFor[activeId].classList.add("active");
    }
    window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    window.addEventListener("hashchange", update);
    update();
  })();

  /* Turn `backtick` spans in data prose into <code> without allowing other HTML. */
  function escapeInlineCode(str) {
    const esc = String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return esc.replace(/`([^`]+)`/g, "<code>$1</code>");
  }
})();

// ==UserScript==
// @name         9router Combo Visualizer
// @namespace    https://github.com/alfiyansys/9router-combo-visualizer
// @version      0.6.2
// @description  Live overlay of 9router combo chains: strategy order, nested combos, provider health and traffic.
// @author       alfiyansys
// @license      MIT
// @homepageURL  https://github.com/alfiyansys/9router-combo-visualizer
// @supportURL   https://github.com/alfiyansys/9router-combo-visualizer/issues
// @updateURL    https://raw.githubusercontent.com/alfiyansys/9router-combo-visualizer/main/dist/9router-combo-visualizer.user.js
// @downloadURL  https://raw.githubusercontent.com/alfiyansys/9router-combo-visualizer/main/dist/9router-combo-visualizer.user.js
// @match        *://*/*
// @noframes
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// ==/UserScript==

// 9router combo chain overlay. Must run on a 9router dashboard origin: it reads the
// dashboard's own /api/* endpoints with the logged-in session cookie and sends nothing elsewhere.
// Exposes globalThis.NineRouterComboViz.create() -> { open, close, toggle, isOpen }.
(() => {
  // Alias -> provider id, snapshot of 9router's built-in provider catalog (v0.5.109).
  // Prefixes not listed here are resolved as custom node prefixes, then as provider ids.
  const ALIAS = {"ag":"antigravity","cx":"codex","ds":"deepseek","gcli":"grok-cli","gb":"grok-cli","grok-build":"grok-cli","kimi-coding":"kimi","kmc":"kimi","mimo":"xiaomi-mimo","xmd":"xiaomi-mimo","mimo-desktop":"xiaomi-mimo","xmtp":"xiaomi-tokenplan","aai":"assemblyai","polly":"aws-polly","bfl":"black-forest-labs","bb":"blackbox","brave":"brave-search","bpm":"byteplus","ch":"chutes","cc":"claude","cl":"cline","cf":"cloudflare-ai","cbcn":"codebuddy-cn","cbai":"codebuddy-intl","cmc":"commandcode","cu":"cursor","dg":"deepgram","el":"elevenlabs","fal":"fal-ai","fl":"featherless","gc":"gemini-cli","gh":"github","gpse":"google-pse","gw":"grok-web","hf":"huggingface","hyp":"hyperbolic","if":"iflow","jina":"jina-ai","kc":"kilocode","kr":"kiro","mmf":"mimo-free","nb":"nanobanana","qd":"qoder","qdcn":"qoder-cn","ocg":"opencode-go","ocz":"opencode-zen","oc":"opencode","pw":"perplexity-web","pplx":"perplexity","pa":"perplexity-agent","pplx-agent":"perplexity-agent","runway":"runwayml","stability":"stability-ai","vn":"venice","vercel":"vercel-ai-gateway","vxp":"vertex-partner","vx":"vertex","ark":"volcengine-ark","voyage":"voyage-ai","zd":"zed","af":"api-airforce","airforce":"api-airforce","qianfan":"baidu","ernie":"baidu","bzl":"bazaarlink","bm":"bluesminds","kgw":"kilo-gateway","kilogateway":"kilo-gateway","llm-7":"llm7","samba":"sambanova","hunyuan":"tencent","morphllm":"morph","ps":"poolside","tr":"tokenrouter","fish":"fish-audio","th":"tokenharbor","thh":"tokenharbor","mm":"minimax-code","mmg":"minimax-code-global","br":"bedrock","aws-bedrock":"bedrock","brx":"bedrock-xai","ns":"nous","ds-web":"deepseek-web","gweb":"gemini-web","cg":"chatgpt-web"};
  const STRATEGY = {
    fallback: { label: "↓ fallback", hint: "tried top to bottom until one succeeds", ordered: true },
    "round-robin": { label: "⟳ round-robin", hint: "rotates across healthy entries", ordered: false },
    random: { label: "⚄ random", hint: "picks a random healthy entry", ordered: false },
    smart: { label: "✦ smart", hint: "router scores entries per request", ordered: false },
    fusion: { label: "⨁ fusion", hint: "fans out, a judge model merges answers", ordered: false },
  };
  const POLL_MS = 15000;
  const ID = "nr-combo-viz";

  const CSS = `
  :host{all:initial}
  .w{--bg:#f7f7f5;--panel:#fff;--ink:#1d1d1b;--mute:#6b6b66;--line:#e3e2dc;--chip:#efeee9;
     --ok:#1f8a4c;--warn:#b7791f;--bad:#c53030;--none:#8a8a85;--acc:#3b5bdb;--alt:#7048e8;
     position:absolute;inset:0;display:grid;grid-template-columns:300px 1fr;grid-template-rows:auto 1fr;
     background:var(--bg);color:var(--ink);font:13px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
  @media (prefers-color-scheme:dark){.w{--bg:#141413;--panel:#1d1d1b;--ink:#ecebe6;--mute:#9a9992;--line:#30302d;--chip:#2a2a27;
     --ok:#51cf66;--warn:#fcc419;--bad:#ff6b6b;--none:#77776f;--acc:#748ffc;--alt:#b197fc}}
  @media (max-width:760px){.w{grid-template-columns:1fr;grid-template-rows:auto 220px 1fr}aside{border-right:0;border-bottom:1px solid var(--line)}}
  header{grid-column:1/-1;display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:10px 16px;border-bottom:1px solid var(--line);background:var(--panel)}
  header b{font-size:15px} .sp{flex:1}
  .pill{display:inline-flex;align-items:center;gap:6px;padding:2px 8px;border-radius:99px;background:var(--chip);color:var(--mute);font-size:12px;white-space:nowrap}
  .dot{width:8px;height:8px;border-radius:50%;background:var(--none);flex:none}
  .ok{background:var(--ok)}.warn{background:var(--warn)}.bad{background:var(--bad)}.none{background:var(--none)}
  .eb{font-size:11px;padding:1px 8px;color:var(--acc);vertical-align:middle}
  button{font:inherit;color:inherit;background:var(--chip);border:1px solid var(--line);border-radius:6px;padding:3px 10px;cursor:pointer}
  aside{border-right:1px solid var(--line);overflow:auto;background:var(--panel)}
  aside input{box-sizing:border-box;width:calc(100% - 20px);margin:10px;padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink);font:inherit}
  .srt{display:flex;gap:8px;align-items:center;margin:-4px 10px 6px;color:var(--mute);font-size:12px}
  .it{padding:7px 12px;cursor:pointer;border-left:3px solid transparent}
  .it:hover,.it.on{background:var(--chip)} .it.on{border-left-color:var(--acc)}
  .r1{display:flex;gap:6px;align-items:center} .nm{flex:1;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .meta{color:var(--mute);font-size:11px}
  .bar{display:flex;height:4px;border-radius:2px;overflow:hidden;margin-top:4px;background:var(--line)} .bar i{display:block;height:100%}
  main{overflow:auto;padding:18px 22px}
  h2{margin:0 0 4px;font-size:18px} .sub{color:var(--mute);margin-bottom:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  code{font:12px ui-monospace,monospace;background:var(--chip);padding:0 4px;border-radius:3px}
  .grp{border:1px solid var(--line);border-radius:10px;padding:10px;background:var(--panel)}
  .grp.par{border-color:color-mix(in srgb,var(--alt) 45%,var(--line))}
  .gh{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;color:var(--mute);font-size:12px}
  .gh .tag{font-weight:600;color:var(--acc)} .par>.gh .tag{color:var(--alt)}
  .list{display:flex;flex-direction:column;gap:6px}
  .par>.list{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:8px}
  .step{display:flex;gap:8px;align-items:flex-start}
  .num{flex:none;width:18px;height:18px;border-radius:50%;background:var(--chip);color:var(--mute);font-size:11px;display:grid;place-items:center;margin-top:9px}
  .par>.list>.step>.num{display:none}
  .lw{flex:1;min-width:0}
  .leaf{display:flex;gap:8px;align-items:center;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);cursor:pointer;min-width:0}
  .leaf.serve{outline:2px solid var(--acc);outline-offset:-1px}
  .leaf.dead{opacity:.55} .leaf.dup{opacity:.4;border-style:dashed}
  .pfx{font:600 11px ui-monospace,monospace;padding:1px 6px;border-radius:4px;background:var(--chip)}
  .md{font-family:ui-monospace,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .pv{color:var(--mute);font-size:11px;white-space:nowrap}
  .st{margin-left:auto;color:var(--mute);font-size:11px;white-space:nowrap;text-align:right}
  .par .leaf{flex-wrap:wrap} .par .md{flex:1 1 140px;min-width:0}
  .par .st{flex-basis:100%;margin-left:0;text-align:left;white-space:normal}
  .leaf.flash{animation:fl 2.2s ease-out}
  .leaf.busy .dot{animation:pu 1.2s infinite}
  @keyframes fl{0%{background:color-mix(in srgb,var(--acc) 35%,var(--bg))}100%{background:var(--bg)}}
  @keyframes pu{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--acc) 70%,transparent)}100%{box-shadow:0 0 0 8px transparent}}
  .conns{margin:4px 0 2px 16px;border-left:2px solid var(--line);padding-left:10px;font-size:12px}
  .conns div{display:flex;gap:6px;align-items:center;padding:2px 0;color:var(--mute)}
  .conns .why{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .nest>.grp{background:var(--bg)}
  .tw{cursor:pointer;user-select:none;font-weight:600;color:var(--ink)}
  .badge{font-size:11px;padding:0 6px;border-radius:4px;background:var(--chip);color:var(--mute)}
  .bad-t{color:var(--bad)} .warn-t{color:var(--warn)} .acc-t{color:var(--acc);font-weight:600}
  .legend{display:flex;gap:12px;flex-wrap:wrap;color:var(--mute);font-size:12px;margin-top:18px}
  .legend span{display:inline-flex;gap:6px;align-items:center}
  .feed{margin-top:18px;border-top:1px solid var(--line);padding-top:10px;font-size:12px;color:var(--mute)}
  .feed div{font-family:ui-monospace,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .empty{color:var(--mute);padding:30px 0}
  .seg{display:inline-flex;border:1px solid var(--line);border-radius:6px;overflow:hidden}
  .seg button{border:0;border-radius:0;background:transparent;color:var(--mute)} .seg button.on{background:var(--chip);color:var(--ink);font-weight:600}
  .tree{cursor:grab;overflow:auto;border:1px solid var(--line);border-radius:10px;background:var(--panel);padding:8px}
  main.pan .tree,main.pan .tree g{cursor:grabbing;user-select:none}
  .tree svg{display:block;font:12px ui-sans-serif,system-ui,sans-serif}
  .tree .edge{fill:none;stroke:var(--line);stroke-width:1.5}
  .tree .edge.hot{stroke:var(--acc);stroke-width:2.5}
  .tree .elab{fill:var(--mute);font-size:10px;paint-order:stroke;stroke:var(--panel);stroke-width:3px}
  .tree .box{fill:var(--bg);stroke:var(--line)}
  .tree .n-combo .box{fill:var(--chip)}
  .tree .n-conn .box{fill:var(--panel);stroke-dasharray:3 2}
  .tree .serve .box{stroke:var(--acc);stroke-width:2}
  .tree .dead{opacity:.55} .tree .dup{opacity:.4} .tree .dup .box{stroke-dasharray:4 3}
  .tree .flash .box{animation:tfl 2.2s ease-out}
  @keyframes tfl{0%{fill:color-mix(in srgb,var(--acc) 35%,var(--bg))}100%{fill:var(--bg)}}
  .tree .t1{fill:var(--ink)} .tree .t1.mono{font-family:ui-monospace,monospace}
  .tree .t2{fill:var(--mute);font-size:10.5px}
  .tree .stripe.ok{fill:var(--ok)}.tree .stripe.warn{fill:var(--warn)}.tree .stripe.bad{fill:var(--bad)}.tree .stripe.none{fill:var(--none)}
  .tree g[data-k],.tree g[data-l]{cursor:pointer}
  .tree .gbg{fill:var(--chip);opacity:.45} .tree .gh1{fill:var(--ink);font-weight:600;font-size:11px} .tree .gh2{fill:var(--mute);font-size:10.5px}
  .tree .elab.hot{fill:var(--acc);font-weight:600}
  .tree .fade{opacity:.18} .tree .edge.foc{stroke:var(--alt);stroke-width:2.5} .tree .elab.foc{fill:var(--alt);font-weight:600}
  .tree .edb{fill:var(--panel);stroke:var(--line)} .tree .edt{fill:var(--acc);font-size:12px} .tree .ed:hover .edb{stroke:var(--acc)}
  .tree g[data-e]{cursor:pointer}
  .tree .n-combo.foc .box{stroke:var(--alt);stroke-width:2} .tree g[data-f]{cursor:pointer}
  .tree .cx{fill:var(--mute);font-size:10.5px} .tree .cx.warn-t{fill:var(--warn);font-weight:600}`;
  const TREE = { W: 280, H: 36, COL: 330, ROW: 44, PAD: 6 };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const now = () => Date.now();
  const lastSeg = (s) => s.slice(s.lastIndexOf("/") + 1);
  const ago = (t) => {
    if (!t) return "";
    const s = (now() - new Date(t)) / 1000;
    if (isNaN(s)) return "";
    return s < 60 ? `${s | 0}s` : s < 3600 ? `${(s / 60) | 0}m` : s < 86400 ? `${(s / 3600) | 0}h` : `${(s / 86400) | 0}d`;
  };
  // decimal, like 9router's own combos page, so the numbers read the same in both (262144 -> 262K)
  const tok = (n) => !n ? "?" : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}K`;
  // per-viewer preference only; storage can be unavailable, so never depend on it
  const pref = {
    get: (k, d) => { try { return localStorage.getItem("nr-combo-viz:" + k) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem("nr-combo-viz:" + k, v); } catch {} },
  };
  // Edit hands off to the dashboard's own edit dialog; the overlay itself never writes. 9router has no
  // URL for that dialog, so go to the combos page if needed, press the Edit button on that combo's card,
  // wait for the dialog to come and go, then bring the overlay back where it was.
  const EDIT_KEY = "nr-combo-viz:edit", COMBOS_PAGE = "/dashboard/combos";
  let reopen = null, parked = null; // the live instance's restore hook, and a restore waiting for one
  const resume = (st) => (reopen ? reopen(st) : (parked = st));
  // the dashboard's modal is a fixed full-screen layer (div.fixed.inset-0); compare against the layers
  // that already existed before the click, so a permanent backdrop elsewhere cannot be mistaken for it
  function watchDialog(before, done) {
    const t0 = now();
    let dlg = null;
    const tick = () => {
      if (!dlg) dlg = [...document.querySelectorAll("div.fixed.inset-0")].find((el) => !before.has(el)) || null;
      if (dlg ? !dlg.isConnected : now() - t0 > 5000) return done(); // closed, or never showed up
      setTimeout(tick, 300);
    };
    tick();
  }
  function pressEdit(name, done) {
    const t0 = now();
    const tick = () => {
      const box = [...document.querySelectorAll("input[type=checkbox][aria-label]")].find((i) => i.getAttribute("aria-label") === "Select " + name);
      let card = box;
      while (card && !card.querySelector?.('button[title="Edit"]')) card = card.parentElement;
      const btns = card ? card.querySelectorAll('button[title="Edit"]') : [];
      if (btns.length === 1) { // more than one means we climbed past the card
        const before = new Set(document.querySelectorAll("div.fixed.inset-0"));
        btns[0].click();
        return watchDialog(before, done);
      }
      if (now() - t0 < 15000) setTimeout(tick, 250); else done();
    };
    tick();
  }
  function editCombo(st, back) {
    if (location.pathname === COMBOS_PAGE) return pressEdit(st.name, back);
    try { sessionStorage.setItem(EDIT_KEY, JSON.stringify(st)); } catch {}
    location.assign(COMBOS_PAGE);
  }
  function resumeEdit() {
    let st = null;
    try { st = JSON.parse(sessionStorage.getItem(EDIT_KEY)); sessionStorage.removeItem(EDIT_KEY); } catch {}
    if (st?.name && location.pathname === COMBOS_PAGE) pressEdit(st.name, () => resume(st));
  }

  const getJSON = async (u) => {
    const r = await fetch(u, { credentials: "same-origin" });
    if (!r.ok) throw new Error(`${u} → ${r.status}`);
    return r.json();
  };

  function create() {
    let host = null, root = null, es = null, timers = [], onKey = null, pend = false, drawn = "", pan = null, dragged = false, hidden = false;
    const S = { combos: [], conns: [], nodes: [], aliases: {}, settings: {}, caps: new Map(), capsByName: new Map(), live: null, liveOk: false,
                sel: null, focus: null, q: "", open: new Set(), shut: new Set(), flash: new Map(), lastSeen: null, loadedAt: null, err: null,
                view: pref.get("view", "cards"), sort: pref.get("sort", "dashboard"), edit: false };
    const $ = (id) => root.getElementById(id);

    // ---- data ----
    async function load() {
      try {
        const [c, p, n, s, a, md] = await Promise.all([getJSON("/api/combos"), getJSON("/api/providers"), getJSON("/api/provider-nodes"),
          getJSON("/api/settings"), getJSON("/api/models/alias").catch(() => ({})), getJSON("/api/models").catch(() => ({}))]);
        S.combos = c.combos || []; S.conns = p.connections || []; S.nodes = n.nodes || [];
        S.settings = s || {}; S.aliases = a.aliases || {};
        // context window per model, from 9router's own capability table (the same numbers its combos page shows);
        // indexed under both spellings a combo entry can use: provider id and alias prefix
        // Custom nodes and many aliases are not in that list under the combo's spelling, but 9router's table is
        // keyed by model id first, so fall back to the bare model name and take its most common value there
        S.caps = new Map(); S.capsByName = new Map();
        const votes = new Map();
        for (const m of md.models || []) {
          const k = m.caps;
          if (!k?.contextWindow) continue;
          const v = { ctx: k.contextWindow, out: k.maxOutput || 0 };
          for (const key of [m.fullModel, m.routedModel]) if (key && !S.caps.has(key)) S.caps.set(key, v);
          for (const nm of new Set([m.model, lastSeg(m.model || "")])) {
            if (!nm) continue;
            if (!votes.has(nm)) votes.set(nm, new Map());
            const b = votes.get(nm), id = `${v.ctx}/${v.out}`;
            b.set(id, { v, n: (b.get(id)?.n || 0) + 1 });
          }
        }
        for (const [nm, b] of votes) S.capsByName.set(nm, [...b.values()].sort((x, y) => y.n - x.n)[0].v);
        S.loadedAt = now(); S.err = null;
        if (!S.sel || !S.combos.some((x) => x.name === S.sel)) S.sel = S.combos[0]?.name || null;
      } catch (e) { S.err = String(e.message || e); }
      render();
    }

    function stream() {
      es = new EventSource("/api/usage/stream");
      es.onopen = () => { S.liveOk = true; render(); };
      es.onerror = () => { S.liveOk = false; render(); };
      es.onmessage = (m) => {
        let ev;
        try { ev = JSON.parse(m.data); } catch { return; }
        const rec = ev.recentRequests || [];
        if (S.lastSeen != null) for (const r of rec) {
          if (new Date(r.timestamp) <= S.lastSeen) break;
          S.flash.set(`${r.model}|${r.provider}`, { t: now(), status: r.status });
        }
        S.lastSeen = rec[0] ? new Date(rec[0].timestamp) : (S.lastSeen ?? new Date(0));
        S.live = ev; S.liveOk = true; render();
      };
    }

    // ---- resolution (mirrors 9router: node prefix, then catalog alias, then provider id) ----
    const comboMap = () => new Map(S.combos.map((c) => [c.name, c]));
    const strategyOf = (c) => c.kind || S.settings.comboStrategies?.[c.name]?.fallbackStrategy || S.settings.comboStrategy || "fallback";
    const strat = (k) => STRATEGY[k] || { label: k, hint: "", ordered: false };

    function resolveProvider(prefix) {
      const node = S.nodes.find((n) => n.prefix === prefix);
      if (node) return { node, id: null, label: node.name, known: true };
      const id = ALIAS[prefix] || prefix;
      return { node: null, id, label: id, known: !!ALIAS[prefix] || S.conns.some((c) => c.provider === id) };
    }
    function connsFor(prov) {
      const list = prov.node
        ? S.conns.filter((c) => c.provider.endsWith(prov.node.id) || c.providerSpecificData?.prefix === prov.node.prefix)
        : S.conns.filter((c) => c.provider === prov.id);
      return list.slice().sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
    }
    function connState(c, model) {
      const lock = c["modelLock_" + model];
      if (!c.isActive) return ["bad", "disabled"];
      if (c.testStatus === "error" || c.testStatus === "unavailable") return ["bad", c.testStatus + (c.errorCode ? ` ${c.errorCode}` : "")];
      if (c.rateLimitedUntil && new Date(c.rateLimitedUntil) > now()) return ["warn", `rate-limited until ${new Date(c.rateLimitedUntil).toLocaleTimeString()}`];
      if (lock && new Date(lock) > now()) return ["warn", `model locked until ${new Date(lock).toLocaleTimeString()}`];
      if (c.backoffLevel > 0) return ["warn", `backoff level ${c.backoffLevel}`];
      return ["ok", "ready"];
    }

    function resolveEntry(entry) {
      if (comboMap().has(entry)) return { type: "combo", name: entry, entry };
      if (!entry.includes("/") && S.aliases[entry]) return { ...resolveEntry(S.aliases[entry]), via: entry };
      const i = entry.indexOf("/");
      const prefix = i < 0 ? "" : entry.slice(0, i), model = i < 0 ? entry : entry.slice(i + 1);
      const prov = resolveProvider(prefix);
      const conns = prefix ? connsFor(prov) : [];
      const states = conns.map((c) => connState(c, model));
      const ok = states.filter(([s]) => s === "ok").length, warn = states.filter(([s]) => s === "warn").length;
      const health = !conns.length ? "none" : ok === conns.length ? "ok" : ok || warn ? "warn" : "bad";
      const provIds = new Set(conns.map((c) => c.provider).concat(prov.id ? [prov.id] : []));
      let req = 0, last = null;
      for (const v of Object.values(S.live?.byModel || {}))
        if (v.rawModel === model && provIds.has(v.provider)) { req += v.requests || 0; if (!last || v.lastUsed > last) last = v.lastUsed; }
      const busy = Object.entries(S.live?.pending?.byModel || {}).some(([k, v]) => v && k.includes(model)) ||
        (S.live?.activeRequests || []).some((a) => a.model === model || a.model?.endsWith("/" + model));
      let flash = null;
      for (const [k, v] of S.flash) { const [m, p] = k.split("|"); if ((m === model || m === entry) && provIds.has(p)) flash = v; }
      const key = `${model}|${[...provIds].sort()}`; // traffic identity: the stream knows model + provider, not the combo
      const caps = S.caps.get(entry) || (prov.id && S.caps.get(`${prov.id}/${model}`)) || capsByName(model);
      return { type: "leaf", entry, prefix, model, prov, conns, states, ok, warn, health, req, last, busy, flash, key, caps };
    }

    function leaves(name, seen = new Set()) {
      if (seen.has(name)) return [];
      const c = comboMap().get(name);
      if (!c) return [];
      const s2 = new Set(seen).add(name);
      return c.models.flatMap((m) => { const r = resolveEntry(m); return r.type === "combo" ? leaves(r.name, s2) : [r]; });
    }
    const usable = (r) => r.health === "ok" || r.health === "warn";
    // model id as written, its last path segment, then without a ":tag" routing suffix
    function capsByName(model) {
      const tries = [model, lastSeg(model)];
      tries.push(...tries.map((t) => t.replace(/:[^:/]+$/, "")));
      for (const t of tries) { const v = S.capsByName.get(t); if (v) return { ...v, byName: true }; }
      return null;
    }

    // ---- context window: per model, and for a chain the smallest one (any entry may end up serving, so
    // that is what a request can rely on), max output the largest, like 9router's combos page ----
    const WIDE = 2; // flag a chain whose context windows differ by this factor or more
    function chainCaps(ls) {
      const k = ls.map((l) => l.caps).filter(Boolean);
      if (!k.length) return null;
      const lo = Math.min(...k.map((c) => c.ctx)), hi = Math.max(...k.map((c) => c.ctx));
      return { ctx: lo, hi, out: Math.max(...k.map((c) => c.out)), miss: ls.length - k.length, wide: hi >= lo * WIDE };
    }
    // { txt, title, warn } for a model (r.caps) or a chain (chainCaps); null when 9router has no data
    // (an older 9router without /api/models has none at all, so nothing is shown rather than "?" everywhere)
    function ctxInfo(c, chain) {
      if (!c) return chain || !S.caps.size ? null : { txt: "ctx ?", title: "no context window data for this model in 9router", warn: false };
      if (!chain) return { txt: `ctx ${tok(c.ctx)}`, warn: false,
        title: `context window ${c.ctx.toLocaleString()} tokens · max output ${c.out ? c.out.toLocaleString() : "?"}${c.byName ? " · matched by model name" : ""}` };
      return { txt: `${c.wide ? "⚠ " : ""}ctx ≥${tok(c.ctx)}`, warn: c.wide,
        title: [`smallest context window in this chain ${c.ctx.toLocaleString()} tokens (largest ${c.hi.toLocaleString()})`,
          `max output up to ${c.out.toLocaleString()}`, c.miss ? `${c.miss} model${c.miss > 1 ? "s" : ""} without data` : "",
          c.wide ? `context windows differ ${WIDE}× or more: a long prompt that fits one model can fail on a smaller fallback` : ""]
          .filter(Boolean).join(" · ") };
    }
    const ctxBadge = (x) => x ? `<span class="badge ${x.warn ? "warn-t" : ""}" title="${esc(x.title)}">${esc(x.txt)}</span>` : "";
    const usedBy = (name) => S.combos.filter((c) => c.models.includes(name)).map((c) => c.name);

    // Which leaves would take a request right now. Fallback: first usable entry (descending into
    // nested combos); other strategies: every usable entry is a candidate. Returns Map(path -> tag).
    function plan(name, path, seen, out, tag) {
      const c = comboMap().get(name);
      if (!c || seen.has(name)) return false;
      const s2 = new Set(seen).add(name), ordered = strat(strategyOf(c)).ordered;
      let any = false;
      for (let i = 0; i < c.models.length; i++) {
        const r = resolveEntry(c.models[i]), p = `${path}/${i}`;
        const t = ordered ? tag : "candidate";
        const hit = r.type === "combo" ? plan(r.name, p, s2, out, t) : usable(r) && (out.set(p, t), out.served?.add(r.key), true);
        if (hit) { any = true; if (ordered) break; }
      }
      return any;
    }

    // Traffic can't be tied to a combo, so when one model+provider shows up more than once in a chain,
    // light only the occurrence(s) the plan would route to; unplanned copies are dimmed and stay quiet.
    const dup = (r, path, marks) => !marks.has(path) && !!marks.served?.has(r.key);
    const lit = (r, path, marks) => !dup(r, path, marks);
    const DUP = "same model serves elsewhere in this chain";

    // ---- render ----
    function render() {
      if (pend || !root) return;
      pend = true;
      requestAnimationFrame(() => { pend = false; if (root) draw(); });
    }

    // nested combos start expanded down to depth 2; explicit clicks override in either direction
    const isOpenCombo = (p) => S.open.has(p) || (!S.shut.has(p) && p.split("/").length - 1 < 3);
    const aggHealth = (ls) => ls.some((l) => l.health === "ok") ? "ok" : ls.some(usable) ? "warn"
      : ls.some((l) => l.health === "bad") ? "bad" : "none";

    function healthBar(ls) {
      const n = ls.length || 1, cnt = { ok: 0, warn: 0, bad: 0, none: 0 };
      ls.forEach((l) => cnt[l.health]++);
      return `<div class="bar">${["ok", "warn", "bad", "none"].map((k) => cnt[k] ? `<i class="${k}" style="width:${(cnt[k] / n) * 100}%"></i>` : "").join("")}</div>`;
    }

    function leafHTML(r, i, path, marks) {
      const tag = marks.get(path), openConns = S.open.has("L" + path), on = lit(r, path, marks);
      const cls = ["leaf", tag ? "serve" : "", usable(r) ? "" : "dead", on ? "" : "dup",
        on && r.flash && now() - r.flash.t < 2500 ? "flash" : "", on && r.busy ? "busy" : ""].join(" ");
      const bad = r.states.filter(([s]) => s === "bad").length;
      const connTxt = !r.prefix ? `<span class="bad-t">missing combo or alias</span>`
        : !r.conns.length ? `<span class="bad-t">${r.prov.known ? "no connection" : "unknown prefix"}</span>`
        : `${r.ok}/${r.conns.length} ready${r.warn ? ` · <span class="warn-t">${r.warn} limited</span>` : ""}${bad ? ` · <span class="bad-t">${bad} down</span>` : ""}`;
      const conns = openConns && r.conns.length ? `<div class="conns">${r.conns.map((c, k) => {
        const [s, why] = r.states[k];
        return `<div><span class="dot ${s}"></span><b>${esc(c.name || c.displayName || c.id.slice(0, 8))}</b>
          <span class="badge">p${esc(c.priority ?? "–")}</span><span class="why">${esc(why)}${c.lastError && s !== "ok" ? " — " + esc(String(c.lastError).slice(0, 120)) : ""}</span>
          ${c.lastUsedAt ? `<span>· used ${ago(c.lastUsedAt)} ago</span>` : ""}</div>`;
      }).join("")}</div>` : "";
      return `<div class="step"><span class="num">${i + 1}</span><div class="lw">
        <div class="${cls}" data-l="${esc(path)}" title="${esc(r.entry)} — click to ${openConns ? "hide" : "show"} connections">
        <span class="dot ${r.health}"></span><span class="pfx">${esc(r.prefix || "—")}</span>
        <span class="md">${esc(r.model)}</span>${r.via ? `<span class="badge">alias ${esc(r.via)}</span>` : ""}${r.prefix ? ctxBadge(ctxInfo(r.caps)) : ""}
        <span class="pv">${r.prefix ? esc(r.prov.label) : ""}</span>
        <span class="st">${connTxt}<br>${r.req ? `${r.req.toLocaleString()} req` : "no traffic"}${r.last ? ` · ${ago(r.last)} ago` : ""}${tag ? ` · <span class="acc-t">${tag}</span>` : ""}${on ? "" : ` · ${DUP}`}</span>
        </div>${conns}</div></div>`;
    }

    function comboHTML(name, path, seen, marks) {
      const c = comboMap().get(name);
      if (!c) return `<div class="empty">Combo ${esc(name)} not found</div>`;
      if (seen.has(name)) return `<div class="grp"><span class="bad-t">cycle → ${esc(name)}</span></div>`;
      const s2 = new Set(seen).add(name), st = strat(strategyOf(c));
      const body = c.models.map((m, i) => {
        const r = resolveEntry(m), p = `${path}/${i}`;
        if (r.type === "leaf") return leafHTML(r, i, p, marks);
        const isOpen = isOpenCombo(p), sub = comboMap().get(r.name), ls = leaves(r.name);
        return `<div class="step"><span class="num">${i + 1}</span><div class="lw nest">
          <div class="gh"><span class="tw" data-k="${esc(p)}">${isOpen ? "▾" : "▸"} combo ${esc(r.name)}</span>
          <span class="badge">${esc(sub ? strategyOf(sub) : "?")}</span><span class="badge">${ls.length} models</span>${ctxBadge(ctxInfo(chainCaps(ls), true))}
          ${r.via ? `<span class="badge">alias ${esc(r.via)}</span>` : ""}
          ${sub && S.edit ? `<button class="eb" data-e="${esc(r.name)}" title="Open ${esc(r.name)} in the dashboard's edit dialog">Edit combo</button>` : ""}</div>
          ${isOpen ? comboHTML(r.name, p, s2, marks) : healthBar(ls)}</div></div>`;
      }).join("");
      return `<div class="grp ${st.ordered ? "" : "par"}"><div class="gh"><span class="tag">${esc(st.label)}</span>
        <span>${esc(st.hint)}</span><span>· ${c.models.length} entries</span></div>
        <div class="list">${body || `<div class="empty">empty combo</div>`}</div></div>`;
    }

    // ---- tree view: left-to-right SVG, combo -> entries -> nested combos -> models -> connections ----
    function treeNodes(name, path, seen, marks) {
      const c = comboMap().get(name);
      const ls = leaves(name);
      const node = { kind: "combo", path, key: path, children: [], health: aggHealth(ls), name: c ? name : "", cx: ctxInfo(chainCaps(ls), true),
        t1: (path ? (isOpenCombo(path) ? "▾ " : "▸ ") : "") + "combo " + name,
        t2: c ? `${strategyOf(c)} · ${c.models.length} entries · ${ls.length} models` : "not found" };
      if (!c) return node;
      if (seen.has(name)) return { ...node, t2: "cycle", health: "bad" };
      if (path && !isOpenCombo(path)) return node;
      const s2 = new Set(seen).add(name), ordered = strat(strategyOf(c)).ordered;
      c.models.forEach((m, i) => {
        const r = resolveEntry(m), p = `${path}/${i}`;
        let ch;
        if (r.type === "combo") ch = treeNodes(r.name, p, s2, marks);
        else {
          const tag = marks.get(p), bad = r.states.filter(([s]) => s === "bad").length;
          ch = { kind: "leaf", path: p, entry: r.entry, health: r.health, tag, dead: !usable(r), dup: dup(r, p, marks), children: [],
            flash: lit(r, p, marks) && r.flash && now() - r.flash.t < 2500, cx: r.prefix ? ctxInfo(r.caps) : null,
            t1: `${r.prefix ? r.prefix + "/" : ""}${r.model}`,
            t2: [tag || "", dup(r, p, marks) ? DUP : "", r.prefix ? r.prov.label : "",
              !r.prefix ? "missing combo or alias" : r.conns.length ? `${r.ok}/${r.conns.length} ready${bad ? `, ${bad} down` : ""}` : (r.prov.known ? "no connection" : "unknown prefix"),
              r.req ? `${r.req.toLocaleString()} req` : ""].filter(Boolean).join(" · ") };
          if (S.open.has("L" + p)) ch.children = r.conns.map((cn, k) => ({ kind: "conn", path: `${p}#${k}`, children: [],
            health: r.states[k][0], t1: cn.name || cn.displayName || cn.id.slice(0, 8), t2: `p${cn.priority ?? "–"} · ${r.states[k][1]}` }));
        }
        ch.edge = ordered ? String(i + 1) : "";
        node.children.push(ch);
      });
      return node;
    }

    function layout(root) {
      let row = 0, maxDepth = 0;
      (function place(n, d) {
        n.x = d * TREE.COL; maxDepth = Math.max(maxDepth, d);
        if (!n.children.length) { n.y = row++ * TREE.ROW; return; }
        n.children.forEach((c) => place(c, d + 1));
        n.y = (n.children[0].y + n.children[n.children.length - 1].y) / 2;
      })(root, 0);
      return { w: maxDepth * TREE.COL + TREE.W + TREE.PAD * 2, h: Math.max(row, 1) * TREE.ROW - (TREE.ROW - TREE.H) + TREE.PAD * 2 };
    }

    const fit = (s, px, cw) => { const n = Math.floor(px / cw); return s.length > n ? s.slice(0, Math.max(n - 1, 1)) + "…" : s; };

    // pencil in the top-right corner of a combo node; it sits inside the node's <g>, and onClick
    // resolves the nearest data-* first, so it never also collapses or highlights the node
    const editGlyph = (name, x, y) => `<g class="ed" data-e="${esc(name)}"><title>Edit combo ${esc(name)} in the dashboard</title>
      <rect class="edb" x="${x + TREE.W - 30}" y="${y + 7}" width="22" height="20" rx="5"/>
      <text class="edt" x="${x + TREE.W - 19}" y="${y + 21}" text-anchor="middle">✎</text></g>`;
    // context window, right-aligned on the title line (left of the pencil when there is one); returns the
    // svg and the width it takes from the title
    const ctxGlyph = (cx, x, y, edit) => {
      if (!cx) return { svg: "", w: 0 };
      const r = x + TREE.W - (edit ? 36 : 8);
      return { svg: `<text class="cx ${cx.warn ? "warn-t" : ""}" x="${r}" y="${y + 15}" text-anchor="end"><title>${esc(cx.title)}</title>${esc(cx.txt)}</text>`,
        w: cx.txt.length * 6 + 8 };
    };

    function treeHTML(name, marks) {
      const root = treeNodes(name, "", new Set(), marks), { w, h } = layout(root);
      const hot = new Set();
      for (const p of marks.keys()) { let q = p; while (q) { hot.add(q); q = q.slice(0, q.lastIndexOf("/")); } }
      const { W, H, PAD } = TREE, edges = [], boxes = [];
      (function walk(n) {
        const x = n.x + PAD, y = n.y + PAD;
        for (const c of n.children) {
          const x1 = x + W, y1 = y + H / 2, x2 = c.x + PAD, y2 = c.y + PAD + H / 2, mx = (x1 + x2) / 2;
          edges.push(`<path class="edge ${hot.has(c.path) ? "hot" : ""}" d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}"/>`);
          if (c.edge) edges.push(`<text class="elab" x="${x2 - 12}" y="${y2 - 4}" text-anchor="end">${c.edge}</text>`);
          walk(c);
        }
        const cls = [`n-${n.kind}`, n.tag ? "serve" : "", n.dead ? "dead" : "", n.dup ? "dup" : "", n.flash ? "flash" : ""].join(" ");
        const attr = n.kind === "combo" && n.path ? `data-k="${esc(n.path)}"` : n.kind === "leaf" ? `data-l="${esc(n.path)}"` : "";
        const sub = n.t2, ed = !!(n.name && S.edit), cg = ctxGlyph(n.cx, x, y, ed);
        boxes.push(`<g class="${cls}" ${attr}><title>${esc(n.entry || n.t1)}\n${esc(sub)}${n.cx ? "\n" + esc(n.cx.title) : ""}</title>
          <rect class="box" x="${x}" y="${y}" width="${W}" height="${H}" rx="7"/>
          <rect class="stripe ${n.health}" x="${x}" y="${y}" width="4" height="${H}" rx="2"/>
          <text class="t1 ${n.kind === "leaf" ? "mono" : ""}" x="${x + 12}" y="${y + 15}">${esc(fit(n.t1, W - (ed ? 44 : 20) - cg.w, n.kind === "leaf" ? 7.2 : 6.6))}</text>${cg.svg}${ed ? editGlyph(n.name, x, y) : ""}
          <text class="t2" x="${x + 12}" y="${y + 29}">${esc(fit(sub, W - 20, 5.8))}</text></g>`);
      })(root);
      return `<div class="tree"><svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Chain tree of ${esc(name)}">
        ${edges.join("")}${boxes.join("")}</svg></div>`;
    }

    // ---- flow view: combos left-to-right like the tree, but each model+provider is a single node in the
    // last column, grouped by provider, so edges from every combo that reaches it converge on it ----
    function flowHTML(name, marks) {
      const { W, H, COL, ROW, PAD } = TREE, GH = 22, GAP = 14;
      const combos = [], models = new Map(), edges = [], hot = new Set();
      for (const p of marks.keys()) { let q = p; while (q) { hot.add(q); q = q.slice(0, q.lastIndexOf("/")); } }
      let row = 0, maxDepth = 0;
      // pass 1: walk like the tree; every leaf occurrence gets a provisional row, used as a barycenter
      (function walk(cname, path, depth, seen) {
        const c = comboMap().get(cname), ls = leaves(cname), first = row;
        const node = { kind: "combo", path, depth, kids: [], health: aggHealth(ls), name: c ? cname : "", cx: ctxInfo(chainCaps(ls), true),
          t1: "combo " + cname,
          t2: c ? `${strategyOf(c)} · ${c.models.length} entries · ${ls.length} models` : "not found" };
        combos.push(node); maxDepth = Math.max(maxDepth, depth);
        if (c && seen.has(cname)) Object.assign(node, { t2: "cycle", health: "bad" });
        // always fully expanded: collapsing would drop shared models and reshuffle the whole column
        if (c && !seen.has(cname)) {
          const s2 = new Set(seen).add(cname), ordered = strat(strategyOf(c)).ordered;
          c.models.forEach((m, i) => {
            const r = resolveEntry(m), p = `${path}/${i}`, label = ordered ? String(i + 1) : "";
            let to;
            if (r.type === "combo") {
              to = walk(r.name, p, depth + 1, s2);
              edges.push({ from: node, to, label, hot: hot.has(p), title: `${cname} #${i + 1} → combo ${r.name}` });
            } else {
              to = models.get(r.key);
              if (!to) models.set(r.key, to = { kind: "leaf", r, rows: [], parents: [], entries: new Set(), tags: new Set(),
                group: r.prefix ? r.prov.label : "unresolved" });
              to.rows.push(row++); to.parents.push(node); to.entries.add(r.entry);
              if (marks.has(p)) to.tags.add(marks.get(p));
              edges.push({ from: node, to, label, hot: marks.has(p), title: `${cname} #${i + 1} → ${r.entry}` });
            }
            node.kids.push(to);
          });
        }
        node.y0 = (row > first ? (first + row - 1) / 2 : row++) * ROW;
        return node;
      })(name, "", 0, new Set());

      // pass 2: stack models by provider group, then centre combos on their children; repeat once with
      // barycenters taken from the placed parents to cut crossings further
      const mx = (maxDepth + 1) * COL, mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
      const ms = [...models.values()];
      ms.forEach((m) => { m.b = mean(m.rows) * ROW; m.open = S.open.has("LF" + m.r.key) && m.r.conns.length > 0; });
      let groups = [];
      for (let pass = 0; pass < 2; pass++) {
        if (pass) ms.forEach((m) => { m.b = mean(m.parents.map((p) => p.y)); });
        const gm = new Map();
        ms.forEach((m) => { if (!gm.has(m.group)) gm.set(m.group, []); gm.get(m.group).push(m); });
        groups = [...gm].map(([g, list]) => ({ g, list: list.sort((a, b) => a.b - b.b), b: mean(list.map((m) => m.b)) })).sort((a, b) => a.b - b.b);
        let y = 0;
        for (const grp of groups) {
          grp.y = y; y += GH;
          for (const m of grp.list) {
            const n = m.open ? m.r.conns.length : 1;
            m.y = y + (n - 1) * ROW / 2; m.cy = y; y += n * ROW;
          }
          grp.h = y - grp.y - (ROW - H); y += GAP;
        }
        for (let d = maxDepth; d >= 0; d--) {
          const col = combos.filter((c) => c.depth === d);
          col.forEach((c) => { c.y = c.kids.length ? mean(c.kids.map((k) => k.y)) : c.y0; });
          col.sort((a, b) => a.y - b.y || a.y0 - b.y0);
          for (let i = 1; i < col.length; i++) col[i].y = Math.max(col[i].y, col[i - 1].y + ROW);
        }
      }

      const nodes = [...combos, ...ms];
      combos.forEach((c) => { c.x = c.depth * COL; });
      ms.forEach((m) => { m.x = mx; });
      const anyOpen = ms.some((m) => m.open);
      const w = mx + (anyOpen ? COL : 0) + W + PAD * 2;
      const h = Math.max(...nodes.map((n) => n.y + H), ...groups.map((g) => g.y + g.h)) + PAD * 2;

      // converging edges arrive fanned out along the target's left side, ordered by source height
      const inc = new Map();
      edges.forEach((e) => { if (!inc.has(e.to)) inc.set(e.to, []); inc.get(e.to).push(e); });
      for (const list of inc.values()) {
        list.sort((a, b) => a.from.y - b.from.y);
        const n = list.length, step = n > 1 ? Math.min(11, (H - 8) / (n - 1)) : 0;
        list.forEach((e, k) => { e.ye = e.to.y + PAD + H / 2 + (k - (n - 1) / 2) * step; });
      }
      // clicking a combo highlights everything it can reach (and the chain leading to it) without moving anything
      const f = S.focus, inF = (p) => f == null || p === f || p.startsWith(f + "/") || f.startsWith(p + "/") || p === "";
      const below = (p) => f == null || p === f || p.startsWith(f + "/");
      edges.forEach((e) => { e.foc = f != null && below(e.from.path) || (f != null && e.to.kind === "combo" && (f === e.to.path || f.startsWith(e.to.path + "/"))); });
      combos.forEach((c) => { c.fade = !inF(c.path); c.foc = f != null && c.path === f; });
      ms.forEach((m) => { m.fade = f != null && !edges.some((e) => e.to === m && e.foc); });
      edges.forEach((e) => { e.fade = f != null && !e.foc; });
      const svg = [];
      groups.forEach((g) => {
        const r0 = g.list[0].r, st = r0.conns.map((c) => connState(c, ""));
        const ok = st.filter(([s]) => s === "ok").length;
        const gf = g.list.every((m) => m.fade) ? "fade" : "";
        svg.push(`<g class="${gf}"><rect class="gbg" x="${mx + PAD - 6}" y="${g.y + PAD}" width="${W + 12}" height="${g.h}" rx="9"/>
          <text class="gh1" x="${mx + PAD + 4}" y="${g.y + PAD + 15}">${esc(fit(g.g, W / 2, 6.6))}</text>
          <text class="gh2" x="${mx + PAD + W}" y="${g.y + PAD + 15}" text-anchor="end">${g.list.length} model${g.list.length > 1 ? "s" : ""}${r0.prefix && r0.conns.length ? ` · ${ok}/${r0.conns.length} connections ready` : ""}</text></g>`);
      });
      for (const e of [...edges.filter((e) => !e.hot && !e.foc), ...edges.filter((e) => e.foc && !e.hot), ...edges.filter((e) => e.hot)]) {
        const x1 = e.from.x + PAD + W, y1 = e.from.y + PAD + H / 2, x2 = e.to.x + PAD, d = Math.min((x2 - x1) / 2, COL * 0.6);
        svg.push(`<path class="edge ${e.hot ? "hot" : e.foc ? "foc" : ""} ${e.fade ? "fade" : ""}" d="M${x1},${y1} C${x1 + d},${y1} ${x2 - d},${e.ye} ${x2},${e.ye}"><title>${esc(e.title)}</title></path>`);
      }
      for (const e of edges) if (e.label) svg.push(`<text class="elab ${e.hot ? "hot" : e.foc ? "foc" : ""} ${e.fade ? "fade" : ""}" x="${e.to.x + PAD - 4}" y="${e.ye - 3}" text-anchor="end">${e.label}</text>`);
      const box = (n, cls, attr, t1, t2, title, mono) => {
        const x = n.x + PAD, y = n.y + PAD, ed = !!(n.name && S.edit), cg = ctxGlyph(n.cx, x, y, ed);
        return `<g class="${cls}" ${attr}><title>${esc(title)}\n${esc(t2)}${n.cx ? "\n" + esc(n.cx.title) : ""}</title>
          <rect class="box" x="${x}" y="${y}" width="${W}" height="${H}" rx="7"/>
          <rect class="stripe ${n.health}" x="${x}" y="${y}" width="4" height="${H}" rx="2"/>
          <text class="t1 ${mono ? "mono" : ""}" x="${x + 12}" y="${y + 15}">${esc(fit(t1, W - (ed ? 44 : 20) - cg.w, mono ? 7.2 : 6.6))}</text>${cg.svg}
          <text class="t2" x="${x + 12}" y="${y + 29}">${esc(fit(t2, W - 20, 5.8))}</text>${ed ? editGlyph(n.name, x, y) : ""}</g>`;
      };
      combos.forEach((c) => svg.push(box(c, `n-combo ${c.fade ? "fade" : ""} ${c.foc ? "foc" : ""}`, c.path ? `data-f="${esc(c.path)}"` : "",
        c.t1, c.t2, `${c.t1} — click to ${c.foc ? "clear the highlight" : "highlight its routes"}`)));
      ms.forEach((m) => {
        const r = m.r, bad = r.states.filter(([s]) => s === "bad").length, refs = m.rows.length;
        m.health = r.health; m.cx = r.prefix ? ctxInfo(r.caps) : null;
        const t2 = [[...m.tags].join(", "),
          !r.prefix ? "missing combo or alias" : r.conns.length ? `${r.ok}/${r.conns.length} ready${bad ? `, ${bad} down` : ""}` : (r.prov.known ? "no connection" : "unknown prefix"),
          refs > 1 ? `${refs} routes` : "", r.req ? `${r.req.toLocaleString()} req` : ""].filter(Boolean).join(" · ");
        const cls = ["n-leaf", m.tags.size ? "serve" : "", usable(r) ? "" : "dead", m.fade ? "fade" : "", r.flash && now() - r.flash.t < 2500 ? "flash" : ""].join(" ");
        svg.push(box(m, cls, `data-l="${esc("F" + r.key)}"`, `${r.prefix ? r.prefix + "/" : ""}${r.model}`, t2, [...m.entries].join("\n"), true));
        if (m.open) r.conns.forEach((cn, k) => {
          const c = { x: mx + COL, y: m.cy + k * ROW, health: r.states[k][0] }, y1 = m.y + PAD + H / 2, y2 = c.y + PAD + H / 2;
          const x1 = mx + PAD + W, x2 = c.x + PAD, xm = (x1 + x2) / 2;
          svg.unshift(`<path class="edge" d="M${x1},${y1} C${xm},${y1} ${xm},${y2} ${x2},${y2}"/>`);
          svg.push(box(c, "n-conn", "", cn.name || cn.displayName || cn.id.slice(0, 8), `p${cn.priority ?? "–"} · ${r.states[k][1]}`, cn.name || ""));
        });
      });
      return `<div class="tree"><svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Flow of ${esc(name)}">
        ${svg.join("")}</svg></div>`;
    }

    function draw() {
      const live = $("live");
      live.querySelector(".dot").className = "dot " + (S.liveOk ? "ok" : "bad");
      live.lastChild.textContent = S.liveOk ? "live" : "stream offline";
      const L = S.live;
      $("info").textContent = S.err ? `error: ${S.err}` :
        `${S.combos.length} combos · ${S.conns.length} connections${L ? ` · ${(L.totalRequests || 0).toLocaleString()} req total` : ""} · refreshed ${ago(S.loadedAt) || "0s"} ago`;

      const cm = comboMap(), q = S.q.toLowerCase();
      const list = S.combos.filter((c) => !q || c.name.toLowerCase().includes(q) || c.models.some((m) => m.toLowerCase().includes(q)));
      // numeric collation so "combo-2" sorts before "combo-10"; "dashboard" keeps 9router's own order
      if (S.sort === "name") list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
      root.querySelectorAll("[data-s]").forEach((b) => b.classList.toggle("on", b.dataset.s === S.sort));
      root.querySelectorAll("[data-m]").forEach((b) => b.classList.toggle("on", (b.dataset.m === "edit") === S.edit));
      $("side").innerHTML = list.map((c) => {
        const ls = leaves(c.name), nested = c.models.some((m) => cm.has(m)), by = usedBy(c.name);
        const hot = ls.some((l) => l.busy || (l.flash && now() - l.flash.t < 60000));
        const sl = strat(strategyOf(c)).label.split(" ")[0];
        return `<div class="it ${c.name === S.sel ? "on" : ""}" data-c="${esc(c.name)}"><div class="r1">
          <span class="dot ${hot ? "ok" : "none"}" style="${hot ? "" : "opacity:.3"}"></span><span class="nm">${esc(c.name)}</span>
          <span class="meta">${esc(sl)} ${c.models.length}</span></div>
          <div class="meta">${[nested && "nests combos", by.length && "used by " + by.join(", ")].filter(Boolean).map(esc).join(" · ")}</div>
          ${healthBar(ls)}</div>`;
      }).join("") || `<div class="empty" style="padding:12px">no match</div>`;

      // the 1s tick rebuilds the diagram, so carry its horizontal scroll over while combo and view stay the same
      const m = $("main"), top = m.scrollTop, c = cm.get(S.sel), shown = S.sel + "|" + S.view;
      const left = shown === drawn ? m.querySelector(".tree")?.scrollLeft || 0 : 0;
      drawn = shown;
      if (!c) { m.innerHTML = `<div class="empty">${S.err ? esc(S.err) : "Loading…"}</div>`; return; }
      const ls = leaves(c.name), by = usedBy(c.name), marks = new Map();
      marks.served = new Set();
      plan(c.name, "", new Set(), marks, "serves now");
      const cnt = (h) => ls.filter((l) => l.health === h).length, cc = chainCaps(ls), cx = ctxInfo(cc, true);
      const feed = (L?.recentRequests || []).slice(0, 8).map((r) =>
        `<div>${esc(new Date(r.timestamp).toLocaleTimeString())} · ${esc(r.provider)} · ${esc(r.model)} · ${esc(r.status)} · ${esc(r.promptTokens)}/${esc(r.completionTokens)} tok</div>`).join("");
      m.innerHTML = `<h2>${esc(c.name)}${S.edit ? ` <button class="eb" data-e="${esc(c.name)}" title="Open ${esc(c.name)} in the dashboard's edit dialog">Edit combo</button>` : ""}</h2><div class="sub">
        <span class="pill">${esc(strategyOf(c))}</span><span class="pill">${ls.length} resolved models</span>
        ${["ok", "warn", "bad", "none"].map((h) => `<span class="pill"><span class="dot ${h}"></span>${cnt(h)}</span>`).join("")}
        ${cx ? `<span class="pill ${cx.warn ? "warn-t" : ""}" title="${esc(cx.title)}">${esc(cc.wide ? `⚠ ctx ${tok(cc.ctx)}–${tok(cc.hi)}` : cx.txt)} · out ≤${esc(tok(cc.out))}</span>` : ""}
        ${by.length ? `<span>used by ${by.map((b) => `<a href="#" data-c="${esc(b)}" style="color:var(--acc)">${esc(b)}</a>`).join(", ")}</span>` : ""}
        <span>· call as <code>${esc(c.name)}</code></span><span class="sp"></span>
        <span class="seg">${["cards", "tree", "flow"].map((v) => `<button data-v="${v}" class="${S.view === v ? "on" : ""}">${v[0].toUpperCase() + v.slice(1)}</button>`).join("")}</span></div>
        ${S.view === "tree" ? treeHTML(c.name, marks) : S.view === "flow" ? flowHTML(c.name, marks) : comboHTML(c.name, "", new Set(), marks)}
        <div class="legend"><span><span class="dot ok"></span>all connections ready</span><span><span class="dot warn"></span>some limited / backoff / model lock</span>
        <span><span class="dot bad"></span>connections down</span><span><span class="dot none"></span>no connection or unknown prefix</span>
        <span>outline = would take a request now</span>
        ${S.caps.size ? `<span>ctx = context window from 9router's capability table (unknown models get its 200K default) · ≥ = smallest in the chain · ⚠ = differs ${WIDE}× or more</span>` : ""}<span>flash = request just landed · click a model for its connections${S.view === "flow" ? " · click a combo to highlight its routes" : ""}${S.view === "cards" ? "" : " · drag to pan"}</span></div>
        <div class="feed"><b>Recent requests</b>${feed || "<div>—</div>"}</div>`;
      m.scrollTop = top;
      const tree = m.querySelector(".tree");
      if (tree) tree.scrollLeft = left;
    }

    // drag the diagram to pan: x scrolls the .tree box, y scrolls main. The 1s tick rebuilds .tree,
    // so look it up on every move instead of holding the element. Touch already pans natively.
    function onPan(e) {
      dragged = false;
      if (e.button !== 0 || e.pointerType === "touch" || !e.target.closest(".tree")) return;
      const m = $("main");
      pan = { x: e.clientX, y: e.clientY, left: m.querySelector(".tree").scrollLeft, top: m.scrollTop, moved: false };
      e.preventDefault(); // no text selection while dragging
      addEventListener("pointermove", onPanMove);
      addEventListener("pointerup", onPanEnd);
      addEventListener("pointercancel", onPanEnd);
    }
    function onPanMove(e) {
      if (!pan || !root) return;
      const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
      if (!pan.moved && Math.hypot(dx, dy) < 4) return; // small jitter is still a click
      const m = $("main"), t = m.querySelector(".tree");
      pan.moved = true; m.classList.add("pan");
      if (t) t.scrollLeft = pan.left - dx;
      m.scrollTop = pan.top - dy;
    }
    function onPanEnd() {
      removeEventListener("pointermove", onPanMove);
      removeEventListener("pointerup", onPanEnd);
      removeEventListener("pointercancel", onPanEnd);
      if (pan?.moved) { dragged = true; root && $("main").classList.remove("pan"); } // swallow the click that ends a drag
      pan = null;
    }

    function onClick(e) {
      if (dragged) { dragged = false; return; }
      const t = e.target.closest("[data-e],[data-c],[data-k],[data-f],[data-l],[data-v],[data-s],[data-m],#x,#rf");
      if (!t) { if (S.focus != null && e.target.closest(".tree")) { S.focus = null; render(); } return; }
      if (t.dataset.f != null) { S.focus = S.focus === t.dataset.f ? null : t.dataset.f; return render(); }
      if (t.id === "x") return close();
      if (t.dataset.e) {
        const st = snapshot(t.dataset.e);
        hide();
        return editCombo(st, () => { if (hidden) restore(st); }); // skip if the user closed it meanwhile
      }
      if (t.id === "rf") return load();
      if (t.dataset.v) { S.view = t.dataset.v; pref.set("view", S.view); return render(); }
      if (t.dataset.s) { S.sort = t.dataset.s; pref.set("sort", S.sort); return render(); }
      if (t.dataset.m) { S.edit = t.dataset.m === "edit"; return render(); }
      if (t.dataset.c) { e.preventDefault(); S.sel = t.dataset.c; S.focus = null; $("main").scrollTop = 0; return render(); }
      if (t.dataset.l != null) { const k = "L" + t.dataset.l; S.open.has(k) ? S.open.delete(k) : S.open.add(k); return render(); }
      if (t.dataset.k != null) {
        const k = t.dataset.k, wasOpen = isOpenCombo(k);
        S.open.delete(k); S.shut.delete(k); (wasOpen ? S.shut : S.open).add(k); render();
      }
    }

    function open() {
      if (host) return;
      S.edit = false; // every open starts read-only; edit mode is never remembered
      document.getElementById(ID)?.remove();
      host = document.createElement("div");
      host.id = ID;
      host.style.cssText = "position:fixed;inset:0;z-index:2147483647";
      document.body.appendChild(host);
      root = host.attachShadow({ mode: "open" });
      root.innerHTML = `<style>${CSS}</style><div class="w"><header><b>Combo chains</b>
        <span class="pill" id="live"><span class="dot"></span>stream</span><span class="pill" id="info"></span><span class="sp"></span>
        <span class="seg" title="Edit mode shows Edit combo buttons; editing itself happens in the dashboard's dialog">
        <button data-m="view">Read-only</button><button data-m="edit">Edit</button></span>
        <button id="rf">Refresh</button><button id="x">Close (Esc)</button></header>
        <aside><input id="q" placeholder="Filter combo / model…">
        <div class="srt">Sort<span class="seg"><button data-s="dashboard">Dashboard</button><button data-s="name">Name A–Z</button></span></div>
        <div id="side"></div></aside><main id="main"></main></div>`;
      root.addEventListener("click", onClick);
      root.addEventListener("pointerdown", onPan);
      $("q").addEventListener("input", (e) => { S.q = e.target.value; render(); });
      onKey = (e) => { if (e.key === "Escape" && !hidden) close(); }; // Esc while hidden belongs to the dialog
      document.addEventListener("keydown", onKey);
      timers = [setInterval(load, POLL_MS), setInterval(render, 1000)]; // 1s tick fades flashes and refreshes "ago"
      load();
      stream();
    }

    // edit hand-off: hide rather than close, so selection, view and scroll survive the dialog.
    // visibility (not display) keeps the layout, so the 1s tick still reads the real scroll offsets.
    const snapshot = (name) => {
      const m = $("main");
      return { name, sel: S.sel, edit: S.edit, q: S.q, top: m.scrollTop, left: m.querySelector(".tree")?.scrollLeft || 0 };
    };
    function hide() { hidden = true; host.style.visibility = "hidden"; }
    async function restore(st) {
      if (!host) open(); // a fresh page after the hop to the combos page
      hidden = false; host.style.visibility = "";
      S.sel = st.sel || S.sel; S.edit = !!st.edit; S.q = st.q || ""; $("q").value = S.q;
      await load(); // pick up whatever was saved in the dialog
      const m = $("main"), t = m.querySelector(".tree");
      m.scrollTop = st.top || 0;
      if (t) t.scrollLeft = st.left || 0;
    }

    function close() {
      hidden = false;
      timers.forEach(clearInterval); timers = [];
      onPanEnd();
      es?.close(); es = null;
      if (onKey) document.removeEventListener("keydown", onKey);
      host?.remove(); host = root = null;
    }

    reopen = restore;
    if (parked) { const st = parked; parked = null; restore(st); }
    return { open, close, toggle: () => (host ? close() : open()), isOpen: () => !!host };
  }

  globalThis.NineRouterComboViz = { create };
  resumeEdit();
})();

// Userscript shell: decides whether this page is a 9router dashboard, then offers the overlay
// through a floating button, Alt+Shift+C and the Tampermonkey menu. No host is hardcoded:
// a page is probed only when its title mentions 9router or its origin is on the allowlist,
// and it counts as 9router only if /api/combos answers like 9router does.
(() => {
  const ORIGIN = location.origin;
  const RETRY_MS = 5000, RETRY_MAX = 120; // keep waiting ~10 min on the login page
  // Some pages (e.g. noVNC consoles) run the script without the GM_* grants. Never throw there:
  // fall back to localStorage for settings and skip the menu commands.
  const getValue = (k, d) => {
    if (typeof GM_getValue === "function") return GM_getValue(k, d);
    try { const v = localStorage.getItem("nr-combo-viz:" + k); return v == null ? d : JSON.parse(v); } catch { return d; }
  };
  const setValue = (k, v) => {
    if (typeof GM_setValue === "function") return GM_setValue(k, v);
    try { localStorage.setItem("nr-combo-viz:" + k, JSON.stringify(v)); } catch {}
  };
  const list = (k) => getValue(k, []);
  const setList = (k, fn) => setValue(k, fn(list(k)).filter((v, i, a) => a.indexOf(v) === i));
  const allowed = () => list("allow").includes(ORIGIN);
  const denied = () => list("deny").includes(ORIGIN);
  const hinted = () => allowed() || /9router/i.test(document.title);

  let viz = null, btn = null, menuIds = [], tries = 0, timer = null;

  // "yes" = logged-in 9router, "login" = 9router asking for a session, "no" = something else
  async function probe() {
    try {
      const r = await fetch("/api/combos", { credentials: "same-origin", headers: { accept: "application/json" } });
      const j = await r.json().catch(() => null);
      if (r.ok && j && Array.isArray(j.combos)) return "yes";
      if (r.status === 401 && j && j.error) return "login";
    } catch {}
    return "no";
  }

  function toggle() { viz?.toggle(); }

  function showButton() {
    if (btn || !getValue("button", true)) return;
    btn = document.createElement("div");
    btn.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483646";
    const sr = btn.attachShadow({ mode: "open" });
    sr.innerHTML = `<style>
      button{font:600 12px/1 ui-sans-serif,system-ui,sans-serif;padding:8px 12px;border-radius:99px;cursor:pointer;
        border:1px solid #d6d5cf;background:#fff;color:#1d1d1b;box-shadow:0 2px 8px rgba(0,0,0,.15)}
      @media (prefers-color-scheme:dark){button{background:#1d1d1b;color:#ecebe6;border-color:#3a3a36}}
    </style><button title="9router combo chains (Alt+Shift+C)">⛓ Chains</button>`;
    sr.querySelector("button").addEventListener("click", toggle);
    document.body.appendChild(btn);
  }
  function hideButton() { btn?.remove(); btn = null; }

  function activate() {
    if (viz) return;
    viz = globalThis.NineRouterComboViz.create();
    showButton();
    document.addEventListener("keydown", (e) => {
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyC") { e.preventDefault(); toggle(); }
    });
    menus();
  }

  function menus() {
    if (typeof GM_registerMenuCommand !== "function") return;
    menuIds.forEach((id) => typeof GM_unregisterMenuCommand === "function" && GM_unregisterMenuCommand(id));
    menuIds = [];
    const add = (label, fn) => menuIds.push(GM_registerMenuCommand(label, fn));
    if (viz) {
      add("Toggle combo chains (Alt+Shift+C)", toggle);
      add(getValue("button", true) ? "Hide floating button" : "Show floating button", () => {
        setValue("button", !getValue("button", true));
        getValue("button", true) ? showButton() : hideButton();
        menus();
      });
    }
    if (denied()) {
      add(`Enable on ${ORIGIN}`, () => { setList("deny", (l) => l.filter((o) => o !== ORIGIN)); setList("allow", (l) => [...l, ORIGIN]); start(); menus(); });
    } else {
      if (!allowed()) add(`Always check ${ORIGIN}`, () => { setList("allow", (l) => [...l, ORIGIN]); start(); menus(); });
      add(`Disable on ${ORIGIN}`, () => {
        setList("deny", (l) => [...l, ORIGIN]); setList("allow", (l) => l.filter((o) => o !== ORIGIN));
        viz?.close(); viz = null; hideButton(); clearTimeout(timer); menus();
      });
    }
  }

  async function start() {
    clearTimeout(timer);
    if (viz || denied() || !hinted()) return;
    const r = await probe();
    if (r === "yes") return activate();
    if (r === "login" && ++tries < RETRY_MAX) timer = setTimeout(start, RETRY_MS);
  }

  menus();
  start();
  // SPA titles can arrive late; re-check when <title> changes until detected
  const t = document.querySelector("title");
  if (t) new MutationObserver(() => { if (!viz) start(); }).observe(t, { childList: true });
})();

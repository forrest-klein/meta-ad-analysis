(function () {
  "use strict";

  // ---------------------------------------------------------------- storage
  var LS = "adtriage:";
  function load(k, d) { try { var v = localStorage.getItem(LS + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  function drop(k) { try { localStorage.removeItem(LS + k); } catch (e) { /* ignore */ } }
  function sess(k, v) {
    try {
      if (v === undefined) return sessionStorage.getItem(LS + k);
      if (v === null) sessionStorage.removeItem(LS + k); else sessionStorage.setItem(LS + k, v);
    } catch (e) { return null; }
  }

  var $ = function (id) { return document.getElementById(id); };

  // ---------------------------------------------------------------- state
  var state = {
    data: null,
    event: null,
    target: 50,
    conf: load("conf", 0.9),
    showInactive: load("showInactive", false),
    hiddenVerdict: {},
    hiddenQuad: {},
    sort: { key: "spend", dir: -1 },
    hover: null
  };
  var chart1 = { pos: {} }, chart2 = { pos: {} };
  var lastNy = null;
  var computed = [];

  // ---------------------------------------------------------------- formatting
  var moneyFmt, moneyFmt2, compactFmt;
  function setCurrency(cur) {
    try {
      moneyFmt = new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: 0 });
      moneyFmt2 = new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: 2, minimumFractionDigits: 2 });
      compactFmt = new Intl.NumberFormat(undefined, { style: "currency", currency: cur, notation: "compact", maximumFractionDigits: 1 });
    } catch (e) { setCurrency("USD"); }
  }
  setCurrency("USD");
  function money(v) { return isFinite(v) ? moneyFmt.format(v) : "—"; }
  function money2(v) { return isFinite(v) ? (v >= 1000 ? moneyFmt.format(v) : moneyFmt2.format(v)) : "—"; }
  var intFmt = new Intl.NumberFormat();
  function int(v) { return intFmt.format(Math.round(v)); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }

  // ---------------------------------------------------------------- views
  function showWelcome(panel) {
    $("welcome").hidden = false;
    $("dashboard").hidden = true;
    $("sourceInfo").hidden = !state.data;
    $("backBtn").hidden = !state.data;
    ["metaPanel", "csvPanel"].forEach(function (p) { $(p).hidden = p !== panel; });
  }
  function showDashboard() {
    $("welcome").hidden = true;
    $("dashboard").hidden = false;
    $("sourceInfo").hidden = false;
  }

  document.querySelectorAll("[data-open]").forEach(function (b) {
    b.addEventListener("click", function () {
      var id = b.getAttribute("data-open");
      showWelcome(id);
      $(id).scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  $("changeSourceBtn").addEventListener("click", function () { showWelcome(null); });
  $("backBtn").addEventListener("click", function () { showDashboard(); render(); });

  document.querySelectorAll(".tab").forEach(function (t) {
    t.addEventListener("click", function () {
      var name = t.getAttribute("data-tab");
      document.querySelectorAll(".tab").forEach(function (x) { x.classList.toggle("active", x === t); });
      document.querySelectorAll("[data-tabpanel]").forEach(function (p) { p.hidden = p.getAttribute("data-tabpanel") !== name; });
    });
  });

  // ---------------------------------------------------------------- dataset
  function eventPrefKey(data) { return "defaultEvent:" + data.source; }

  function useDataset(data) {
    state.data = data;
    setCurrency(data.currency || "USD");
    $("sourcePill").textContent = data.label;
    $("sourcePill").title = data.label;

    // Conversion event: saved default (by key, or by column name for CSV) → suggestion
    var saved = load(eventPrefKey(data), null), ev = null;
    if (saved) {
      if (data.source === "csv" && data.eventKeyByLabel) ev = data.eventKeyByLabel[saved] || null;
      else if (data.events.some(function (e) { return e.key === saved; })) ev = saved;
    }
    state.event = ev || data.suggestedEvent;
    renderEventSelect();

    // Target: saved per source+event, else sample's suggestion, else account CPA
    state.target = load(targetKey(), null) || data.suggestedTarget || accountCpa() || 50;

    $("dateCtl").hidden = data.source !== "meta";
    $("accountCtl").hidden = data.source !== "meta" || accounts.length < 2;
    if (data.source === "meta") {
      $("dashAccount").innerHTML = accountOptions(accounts);
      $("dashAccount").value = data.meta.accountId;
    }
    if (data.source === "meta") $("dashDatePreset").value = data.meta.datePreset;

    $("showInactive").disabled = !data.hasDelivery;
    $("showInactiveLabel").textContent = data.hasDelivery ? "Show inactive ads" : "Show inactive ads (no delivery column in data)";

    showDashboard();
    syncControls();
    render();
  }

  function targetKey() { return "target:" + state.data.source + ":" + eventName(); }
  function eventName() {
    var e = state.data.events.filter(function (x) { return x.key === state.event; })[0];
    return e ? e.label : state.event;
  }
  function accountCpa() {
    var s = 0, c = 0;
    state.data.ads.forEach(function (a) { s += a.spend; c += a.conv[state.event] || 0; });
    if (!c) return null;
    var v = s / c;
    var step = v < 20 ? 1 : v < 100 ? 5 : v < 500 ? 10 : 50;
    return Math.max(step, Math.round(v / step) * step);
  }

  function renderEventSelect() {
    var sel = $("eventSelect"), d = state.data;
    var groups = { conversion: [], other: [] };
    d.events.forEach(function (e) { groups[e.group || "conversion"].push(e); });
    var html = "";
    if (groups.conversion.length) html += '<optgroup label="Conversions">' + groups.conversion.map(opt).join("") + "</optgroup>";
    if (groups.other.length) html += '<optgroup label="Other actions">' + groups.other.map(opt).join("") + "</optgroup>";
    function opt(e) { return '<option value="' + esc(e.key) + '">' + esc(e.label) + "</option>"; }
    sel.innerHTML = html;
    sel.value = state.event;
    updateDefaultBtn();
  }
  function updateDefaultBtn() {
    var saved = load(eventPrefKey(state.data), null);
    var cur = state.data.source === "csv" ? eventName() : state.event;
    var isDefault = saved === cur;
    var btn = $("setDefaultEventBtn");
    btn.textContent = isDefault ? "★ Default" : "Set as default";
    btn.disabled = isDefault;
  }

  // ---------------------------------------------------------------- controls
  function syncControls() {
    var maxT = Math.max(50, Math.ceil(state.target * 3 / 10) * 10);
    var r = $("targetRange");
    r.max = String(maxT);
    r.step = maxT > 300 ? "5" : maxT > 60 ? "1" : "0.5";
    r.value = String(state.target);
    $("targetNumber").value = String(Math.round(state.target * 100) / 100);
    $("targetVal").textContent = money2(state.target);
    $("confRange").value = String(Math.round(state.conf * 100));
    $("confVal").textContent = Math.round(state.conf * 100) + "%";
    $("showInactive").checked = state.showInactive;
  }

  function setTarget(v, rescale) {
    if (!(v > 0)) return;
    state.target = v;
    save(targetKey(), v);
    if (rescale) syncControls(); else {
      $("targetNumber").value = String(Math.round(v * 100) / 100);
      $("targetVal").textContent = money2(v);
      $("targetRange").value = String(v);
    }
    scheduleRender();
  }

  $("targetRange").addEventListener("input", function (e) { setTarget(parseFloat(e.target.value), false); });
  $("targetRange").addEventListener("change", syncControls);
  $("targetNumber").addEventListener("change", function (e) { setTarget(parseFloat(e.target.value), true); });
  $("confRange").addEventListener("input", function (e) {
    state.conf = parseInt(e.target.value, 10) / 100;
    save("conf", state.conf);
    $("confVal").textContent = Math.round(state.conf * 100) + "%";
    scheduleRender();
  });
  $("showInactive").addEventListener("change", function (e) {
    state.showInactive = e.target.checked;
    save("showInactive", state.showInactive);
    render();
  });
  $("eventSelect").addEventListener("change", function (e) {
    state.event = e.target.value;
    state.target = load(targetKey(), null) || (state.data.source === "sample" && state.event === "purchase" ? state.data.suggestedTarget : null) || accountCpa() || state.target;
    updateDefaultBtn();
    syncControls();
    render();
  });
  $("setDefaultEventBtn").addEventListener("click", function () {
    save(eventPrefKey(state.data), state.data.source === "csv" ? eventName() : state.event);
    updateDefaultBtn();
  });
  $("verdictFilter").addEventListener("change", renderTable);
  $("tableSearch").addEventListener("input", renderTable);

  var rafPending = false;
  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () { rafPending = false; render(); });
  }

  // ---------------------------------------------------------------- compute + render
  function compute() {
    var ev = state.event;
    var visible = state.data.ads.filter(function (a) { return state.showInactive || !state.data.hasDelivery || a.active; });
    computed = visible.map(function (a) {
      var conv = a.conv[ev] || 0;
      var v = Stats.verdict(a.spend, conv, state.target, state.conf);
      return {
        id: a.id, name: a.name, campaign: a.campaign, adset: a.adset, delivery: a.delivery, active: a.active,
        spend: a.spend, reach: a.reach, impressions: a.impressions, conv: conv,
        cpa: conv > 0 ? a.spend / conv : Infinity,
        cpmr: a.reach > 0 ? a.spend / a.reach * 1000 : NaN,
        verdict: v.verdict, p: v.p, quadrant: null
      };
    });
    var withConv = computed.filter(function (a) { return a.conv > 0 && isFinite(a.cpmr); });
    var medX = Stats.median(withConv.map(function (a) { return a.cpmr; }));
    var medY = Stats.median(withConv.map(function (a) { return a.cpa; }));
    withConv.forEach(function (a) {
      var cheap = a.cpmr <= medX, low = a.cpa <= medY;
      a.quadrant = cheap ? (low ? "efficient" : "reach") : (low ? "precision" : "kill");
    });
    return { withConv: withConv, medX: medX, medY: medY };
  }

  function render() {
    if (!state.data) return;
    var c = compute();
    var ev = eventName();

    // Shared CPA axis so the two charts line up
    var cpas = computed.filter(function (a) { return isFinite(a.cpa); }).map(function (a) { return a.cpa; });
    var p90 = cpas.length ? Stats.quantile(cpas, 0.9) : state.target * 2;
    // Keep the axis still while the target line is being dragged, so it doesn't jump under the cursor
    var ny = dragging && lastNy ? lastNy : Charts.niceMax(Math.max(state.target * 2.2, Math.min(p90 * 1.1, state.target * 4)), 4);
    if (ny.max < state.target * 1.05) ny = Charts.niceMax(state.target * 1.6, 4);
    lastNy = ny;

    // ---- chart 1
    var counts = { scale: 0, test: 0, kill: 0 };
    computed.forEach(function (a) { counts[a.verdict]++; });
    $("legend1").innerHTML = ["scale", "test", "kill"].map(function (k) {
      return '<span class="legend-item"><span class="sw" style="background:' + Charts.VERDICT_COLOR[k] + '"></span>' +
        k.charAt(0).toUpperCase() + k.slice(1) + ' <span class="n">' + counts[k] + "</span></span>";
    }).join("") + (state.data.hasDelivery && state.showInactive ? '<span class="legend-item n">faded = inactive</span>' : "") +
      '<span class="legend-item n">○ on top edge = 0 conv. or off-chart</span>';

    chart1 = Charts.scatter($("chart1"), {
      ads: computed, target: state.target, conf: state.conf, yMax: ny.max, yStep: ny.step,
      fmtMoney: money, fmtCompact: function (v) { return compactFmt.format(v); }, eventLabel: ev
    });

    // ---- chart 2
    var cpmrs = c.withConv.map(function (a) { return a.cpmr; });
    var nx = Charts.niceMax(cpmrs.length ? Stats.quantile(cpmrs, 0.97) * 1.15 : 50, 4);
    var qCounts = { efficient: 0, reach: 0, precision: 0, kill: 0 };
    c.withConv.forEach(function (a) { qCounts[a.quadrant]++; });
    $("legend2").innerHTML = ["efficient", "reach", "precision", "kill"].map(function (k) {
      var q = Charts.QUAD[k], off = state.hiddenQuad[k];
      var name = { efficient: "Efficient", reach: "Reach play", precision: "Precision", kill: "Kill cand." }[k];
      return '<button type="button" class="legend-item' + (off ? " off" : "") + '" data-quad="' + k + '" aria-pressed="' + !off + '">' +
        '<span class="sw" style="background:' + q.color + '"></span>' + name + ' <span class="n">' + qCounts[k] + "</span></button>";
    }).join("") + (computed.length - c.withConv.length ? '<span class="legend-item n">' + (computed.length - c.withConv.length) + " with 0 conv. not shown</span>" : "");

    chart2 = Charts.bubbles($("chart2"), {
      ads: c.withConv, medX: c.medX, medY: c.medY, yMax: ny.max, yStep: ny.step,
      xMax: nx.max, xStep: nx.step, fmtMoney: money, hidden: state.hiddenQuad, eventLabel: ev
    });

    renderTable();
    applyHover();
  }

  // legend toggles (chart 2)
  $("legend2").addEventListener("click", function (e) {
    var b = e.target.closest("[data-quad]");
    if (!b) return;
    var k = b.getAttribute("data-quad");
    state.hiddenQuad[k] = !state.hiddenQuad[k];
    render();
  });

  // ---------------------------------------------------------------- hover / tooltips
  var byId = function (id) { return computed.filter(function (a) { return a.id === id; })[0]; };

  function tooltipHtml(a) {
    var vc = Charts.VERDICT_COLOR[a.verdict];
    var pct = Math.round(a.p * 100);
    var vText = { scale: "Scale", test: "Test", kill: "Kill" }[a.verdict];
    return '<div class="tt-name">' + esc(a.name) + "</div>" +
      '<div class="tt-camp">' + esc(a.campaign || "") + (a.delivery ? " · " + esc(a.delivery) : "") + "</div>" +
      "<dl><dt>Spend</dt><dd>" + money2(a.spend) + "</dd>" +
      "<dt>" + esc(eventName()) + "</dt><dd>" + int(a.conv) + "</dd>" +
      "<dt>CPA</dt><dd>" + (isFinite(a.cpa) ? money2(a.cpa) : "no conversions") + "</dd>" +
      "<dt>Reach</dt><dd>" + int(a.reach) + "</dd>" +
      "<dt>CPMr</dt><dd>" + money2(a.cpmr) + "</dd></dl>" +
      '<div class="tt-verdict"><span class="sw" style="background:' + vc + '"></span>' + vText +
      ' <span style="font-weight:400;color:var(--text-secondary)">· ' + pct + "% likely to beat " + money(state.target) + "</span></div>";
  }

  function placeTip(tip, card, clientX, clientY) {
    var cr = card.getBoundingClientRect();
    tip.hidden = false;
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = clientX - cr.left + 14, y = clientY - cr.top + 14;
    if (x + tw > cr.width - 8) x = clientX - cr.left - tw - 14;
    if (y + th > cr.height - 8) y = clientY - cr.top - th - 14;
    tip.style.left = Math.max(8, x) + "px";
    tip.style.top = Math.max(8, y) + "px";
  }

  function bindHover(chartEl, tipEl, cardEl) {
    chartEl.addEventListener("pointermove", function (e) {
      if (dragging) return;
      var h = e.target.closest && e.target.closest(".hit");
      if (h) {
        var a = byId(h.getAttribute("data-id"));
        if (!a) return;
        if (state.hover !== a.id) { state.hover = a.id; tipEl.innerHTML = tooltipHtml(a); applyHover(); }
        placeTip(tipEl, cardEl, e.clientX, e.clientY);
      } else if (state.hover) {
        state.hover = null; tipEl.hidden = true; applyHover();
      }
    });
    chartEl.addEventListener("pointerleave", function () {
      state.hover = null; tipEl.hidden = true; applyHover();
    });
  }
  function applyHover() {
    Charts.setRing($("chart1"), chart1.pos, state.hover);
    Charts.setRing($("chart2"), chart2.pos, state.hover);
  }
  bindHover($("chart1"), $("tip1"), $("card1"));
  bindHover($("chart2"), $("tip2"), $("card2"));

  // ---------------------------------------------------------------- drag target
  var dragging = false;
  $("chart1").addEventListener("pointerdown", function (e) {
    if (!e.target.closest('[data-drag="target"]')) return;
    dragging = true;
    $("tip1").hidden = true;
    e.preventDefault();
    var move = function (ev) {
      if (!chart1.yToValue) return;
      var v = chart1.yToValue(ev.clientY);
      var step = v < 20 ? 0.5 : v < 200 ? 1 : 5;
      setTarget(Math.max(step, Math.round(v / step) * step), false);
    };
    var up = function () {
      dragging = false;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      syncControls();
      render();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });

  // ---------------------------------------------------------------- table
  var COLS = [
    { key: "name", label: "Ad", cls: "name" },
    { key: "campaign", label: "Campaign", cls: "camp" },
    { key: "delivery", label: "Delivery" },
    { key: "spend", label: "Spend", num: true, fmt: money2 },
    { key: "conv", label: "Conv.", num: true, fmt: int },
    { key: "cpa", label: "CPA", num: true, fmt: money2 },
    { key: "cpmr", label: "CPMr", num: true, fmt: money2 },
    { key: "p", label: "P(beat target)", num: true, fmt: function (v) { return Math.round(v * 100) + "%"; } },
    { key: "verdict", label: "Verdict" },
    { key: "quadrant", label: "Reach group" }
  ];
  var QUAD_NAME = { efficient: "Efficient growth", reach: "Reach play", precision: "Precision", kill: "Kill candidate" };

  function tableRows() {
    var vf = $("verdictFilter").value, q = $("tableSearch").value.trim().toLowerCase();
    var rows = computed.filter(function (a) {
      if (vf !== "all" && a.verdict !== vf) return false;
      if (q && (a.name + " " + a.campaign + " " + a.adset).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var k = state.sort.key, d = state.sort.dir;
    rows.sort(function (a, b) {
      var x = a[k], y = b[k];
      if (typeof x === "string" || typeof y === "string") return String(x || "").localeCompare(String(y || "")) * d;
      x = isFinite(x) ? x : (x === Infinity ? 1e15 : -1e15);
      y = isFinite(y) ? y : (y === Infinity ? 1e15 : -1e15);
      return (x - y) * d;
    });
    return rows;
  }

  function renderTable() {
    var rows = tableRows();
    var head = "<thead><tr>" + COLS.map(function (c) {
      var ind = state.sort.key === c.key ? '<span class="sort-ind">' + (state.sort.dir > 0 ? "▲" : "▼") + "</span>" : "";
      return '<th data-sort="' + c.key + '" class="' + (c.num ? "num" : "") + '">' + c.label + ind + "</th>";
    }).join("") + "</tr></thead>";
    var body = "<tbody>" + rows.map(function (a) {
      return '<tr class="' + (a.active ? "" : "inactive") + '">' + COLS.map(function (c) {
        var v = a[c.key];
        if (c.key === "verdict") {
          return '<td><span class="badge"><span class="sw" style="background:' + Charts.VERDICT_COLOR[v] + '"></span>' + v.charAt(0).toUpperCase() + v.slice(1) + "</span></td>";
        }
        if (c.key === "quadrant") {
          return "<td>" + (v ? '<span class="badge" style="font-weight:500"><span class="sw" style="background:' + Charts.QUAD[v].color + '"></span>' + QUAD_NAME[v] + "</span>" : '<span class="delivery">—</span>') + "</td>";
        }
        if (c.key === "delivery") return '<td class="delivery">' + esc(v || "") + "</td>";
        var text = c.fmt ? c.fmt(v) : esc(v || "");
        return '<td class="' + (c.num ? "num " : "") + (c.cls || "") + '"' + (c.cls ? ' title="' + esc(v || "") + '"' : "") + ">" + text + "</td>";
      }).join("") + "</tr>";
    }).join("") + "</tbody>";
    $("adTable").innerHTML = head + body;
  }
  $("adTable").addEventListener("click", function (e) {
    var th = e.target.closest("th[data-sort]");
    if (!th) return;
    var k = th.getAttribute("data-sort");
    if (state.sort.key === k) state.sort.dir *= -1; else state.sort = { key: k, dir: ["name", "campaign", "delivery", "verdict", "quadrant"].indexOf(k) >= 0 ? 1 : -1 };
    renderTable();
  });

  $("exportBtn").addEventListener("click", function () {
    var rows = tableRows();
    var header = ["Ad", "Campaign", "Ad set", "Delivery", "Spend", eventName(), "CPA", "Reach", "CPMr", "P(beat target)", "Verdict", "Reach group", "Target CPA", "Confidence"];
    var lines = [header].concat(rows.map(function (a) {
      return [a.name, a.campaign, a.adset, a.delivery, a.spend.toFixed(2), a.conv, isFinite(a.cpa) ? a.cpa.toFixed(2) : "",
        Math.round(a.reach), isFinite(a.cpmr) ? a.cpmr.toFixed(2) : "", a.p.toFixed(3), a.verdict, a.quadrant ? QUAD_NAME[a.quadrant] : "",
        state.target, state.conf];
    })).map(function (r) {
      return r.map(function (v) { v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(",");
    }).join("\n");
    var blob = new Blob([lines], { type: "text/csv" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "meta-ad-analysis-" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  // ---------------------------------------------------------------- sample
  $("loadSampleBtn").addEventListener("click", function () {
    save("lastSource", "sample");
    useDataset(SampleData.build());
  });

  // ---------------------------------------------------------------- CSV
  var csvInput = $("csvInput"), dz = $("dropzone");
  function readCsv(file) {
    var st = $("csvStatus");
    st.className = "status"; st.textContent = "Reading " + file.name + "…";
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = Sources.fromCsv(String(reader.result), file.name);
        st.className = "status ok"; st.textContent = "Loaded " + data.ads.length + " ads.";
        save("lastSource", "csv");
        save("lastCsv", { name: file.name, text: String(reader.result) }); // reopen it next time (skipped if too big)
        useDataset(data);
      } catch (err) {
        st.className = "status error"; st.textContent = err.message;
      }
    };
    reader.onerror = function () { st.className = "status error"; st.textContent = "Couldn't read that file."; };
    reader.readAsText(file);
  }
  csvInput.addEventListener("change", function () { if (csvInput.files[0]) readCsv(csvInput.files[0]); csvInput.value = ""; });
  ["dragenter", "dragover"].forEach(function (t) { dz.addEventListener(t, function (e) { e.preventDefault(); dz.classList.add("over"); }); });
  ["dragleave", "drop"].forEach(function (t) { dz.addEventListener(t, function (e) { e.preventDefault(); dz.classList.remove("over"); }); });
  dz.addEventListener("drop", function (e) { var f = e.dataTransfer.files[0]; if (f) readCsv(f); });
  // Let people drop a CSV anywhere on the page
  window.addEventListener("dragover", function (e) { e.preventDefault(); });
  window.addEventListener("drop", function (e) {
    e.preventDefault();
    var f = e.dataTransfer && e.dataTransfer.files[0];
    if (f && /\.csv$/i.test(f.name)) readCsv(f);
  });

  // ---------------------------------------------------------------- Meta
  var client = null, accounts = [];
  function metaStatus(msg, cls) { var s = $("metaStatus"); s.className = "status" + (cls ? " " + cls : ""); s.textContent = msg; }

  $("tokenInput").value = load("token", null) || sess("token") || "";
  $("rememberToken").checked = !!load("token", null);
  $("apiVersion").value = load("apiVersion", "v24.0");

  function storeToken(tok) {
    if ($("rememberToken").checked) { save("token", tok); sess("token", null); }
    else { drop("token"); sess("token", tok); }
  }

  function findAccounts() {
    var tok = $("tokenInput").value.trim();
    if (!tok) { metaStatus("Paste an access token first.", "error"); return Promise.reject(); }
    save("apiVersion", $("apiVersion").value.trim() || "v24.0");
    client = new Sources.MetaClient(tok, $("apiVersion").value.trim());
    metaStatus("Checking token…");
    $("verifyTokenBtn").disabled = true;
    return client.accounts().then(function (list) {
      storeToken(tok);
      accounts = list;
      if (!list.length) { metaStatus("Token works, but it can't see any ad accounts. Check the account is assigned to this user.", "error"); return; }
      // Keep whatever account is picked right now; fall back to the last one loaded
      var keep = $("accountSelect").value || load("accountId", null);
      $("accountSelect").innerHTML = accountOptions(list);
      if (keep && list.some(function (a) { return a.account_id === keep; })) $("accountSelect").value = keep;
      $("datePreset").value = load("datePreset", "last_30d");
      $("accountStep").hidden = false;
      metaStatus("Found " + list.length + " ad account" + (list.length === 1 ? "" : "s") + ".", "ok");
    }).catch(function (err) {
      if (err) metaStatus(err.message, "error");
    }).then(function () { $("verifyTokenBtn").disabled = false; });
  }

  function accountOptions(list) {
    return list.map(function (a) {
      var off = a.account_status !== 1 ? " (not active)" : "";
      return '<option value="' + esc(a.account_id) + '">' + esc(a.name) + " · " + esc(a.account_id) + off + "</option>";
    }).join("");
  }

  function loadMeta(datePreset) {
    var accId = $("accountSelect").value;
    var acc = accounts.filter(function (a) { return a.account_id === accId; })[0];
    if (!acc || !client) return Promise.resolve();
    save("accountId", accId);
    save("datePreset", datePreset);
    save("lastSource", "meta");
    $("loadMetaBtn").disabled = true; $("refreshBtn").disabled = true; $("dashAccount").disabled = true;
    var progress = function (m) { metaStatus(m); $("sourcePill").textContent = m; };
    return client.loadAds(acc, datePreset, progress).then(function (data) {
      if (!data.ads.length) {
        metaStatus(acc.name + " has no ad spend in " + Sources.presetLabel(datePreset) + ". Meta's date ranges leave out today, so for a brand-new account choose Lifetime.", "error");
        showWelcome("metaPanel");
        return;
      }
      metaStatus("Loaded " + data.ads.length + " ads.", "ok");
      useDataset(data);
    }).catch(function (err) {
      metaStatus(err.message, "error");
      showWelcome("metaPanel");
    }).then(function () { $("loadMetaBtn").disabled = false; $("refreshBtn").disabled = false; $("dashAccount").disabled = false; });
  }

  $("verifyTokenBtn").addEventListener("click", findAccounts);
  $("tokenInput").addEventListener("keydown", function (e) { if (e.key === "Enter") findAccounts(); });
  $("loadMetaBtn").addEventListener("click", function () { loadMeta($("datePreset").value); });
  $("accountSelect").addEventListener("change", function () { save("accountId", $("accountSelect").value); });
  $("dashAccount").addEventListener("change", function () {
    $("accountSelect").value = $("dashAccount").value;
    loadMeta($("dashDatePreset").value);
  });
  $("refreshBtn").addEventListener("click", function () { loadMeta($("dashDatePreset").value); });
  $("dashDatePreset").addEventListener("change", function () { loadMeta($("dashDatePreset").value); });

  $("clearDataLink").addEventListener("click", function (e) {
    e.preventDefault();
    if (!confirm("Forget the saved token, default event, targets and other settings on this computer?")) return;
    Object.keys(localStorage).forEach(function (k) { if (k.indexOf(LS) === 0) localStorage.removeItem(k); });
    sess("token", null);
    location.reload();
  });

  // ---------------------------------------------------------------- boot
  (function boot() {
    var last = load("lastSource", null);
    var hasToken = !!$("tokenInput").value;
    if (last === "meta" && hasToken && load("accountId", null)) {
      showWelcome("metaPanel");
      findAccounts().then(function () {
        if (accounts.length) loadMeta(load("datePreset", "last_30d"));
      }, function () {});
      return;
    }
    if (last === "sample") { useDataset(SampleData.build()); return; }
    var lastCsv = last === "csv" && load("lastCsv", null);
    if (lastCsv) {
      try { useDataset(Sources.fromCsv(lastCsv.text, lastCsv.name)); return; } catch (e) { drop("lastCsv"); }
    }
    showWelcome(null);
  })();
})();

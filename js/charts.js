/* Hand-rolled SVG charts (no dependencies so the app works offline from a double-click). */
(function () {
  "use strict";

  var W = 640, H = 480;
  var M = { l: 62, r: 18, t: 14, b: 62 };
  var PW = W - M.l - M.r, PH = H - M.t - M.b;

  var VERDICT_COLOR = { scale: "var(--good)", test: "var(--neutral)", kill: "var(--critical)" };
  var QUAD = {
    reach: { color: "var(--q-reach)", title: "REACH PLAY", sub: "cheap reach, higher CPA" },
    kill: { color: "var(--q-kill)", title: "KILL CANDIDATE", sub: "pricey reach, higher CPA" },
    efficient: { color: "var(--q-efficient)", title: "EFFICIENT GROWTH", sub: "cheap reach, lower CPA" },
    precision: { color: "var(--q-precision)", title: "PRECISION", sub: "pricey reach, lower CPA" }
  };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; });
  }
  function f(n) { return Math.round(n * 10) / 10; }

  function niceStep(range, count) {
    var raw = range / count, mag = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / mag;
    return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
  }
  function niceMax(v, count) {
    var s = niceStep(v, count);
    return { max: Math.ceil(v / s) * s, step: s };
  }

  function yAxis(yMax, step, ys, fmt) {
    var out = '<g class="grid">';
    for (var v = 0; v <= yMax + 1e-9; v += step) {
      var y = ys(v);
      out += '<line x1="' + M.l + '" x2="' + (W - M.r) + '" y1="' + f(y) + '" y2="' + f(y) + '"/>';
      out += '<text x="' + (M.l - 10) + '" y="' + f(y + 4) + '" text-anchor="end">' + esc(fmt(v)) + "</text>";
    }
    return out + "</g>";
  }

  function yTitle(label) {
    return '<text class="axis-title" transform="translate(16,' + (M.t + PH / 2) + ') rotate(-90)" text-anchor="middle">' + esc(label) + "</text>";
  }

  // =================================================================== Chart 1
  /**
   * opts: { ads:[{id, spend, cpa, conv, verdict, active}], target, conf, yMax, yStep,
   *         fmtMoney, fmtCompact, eventLabel, hidden:{scale,test,kill} }
   */
  function scatter(el, opts) {
    var ads = opts.ads;
    if (!ads.length) { el.innerHTML = '<div class="empty-note">No ads to show with the current filters.</div>'; return { pos: {} }; }

    var spends = ads.map(function (a) { return a.spend; });
    var lo = Math.min.apply(null, spends) / 1.5, hi = Math.max.apply(null, spends) * 1.5;
    lo = Math.max(lo, 1);
    var llo = Math.log10(lo), lhi = Math.log10(hi);
    function xs(v) { return M.l + (Math.log10(v) - llo) / (lhi - llo) * PW; }
    function xinv(px) { return Math.pow(10, llo + (px - M.l) / PW * (lhi - llo)); }
    var yMax = opts.yMax;
    function ys(v) { return M.t + PH - Math.min(v, yMax) / yMax * PH; }

    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Scatter of spend versus CPA with scale and kill zones">';

    // Boundaries
    var N = 180, grid = [];
    for (var i = 0; i <= N; i++) grid.push(xinv(M.l + i / N * PW));
    var b = Stats.boundaries(grid, opts.target, opts.conf);

    // Zones
    var killPts = b.map(function (p) { return [xs(p.spend), p.killCpa === null || p.killCpa >= yMax ? ys(yMax) : ys(p.killCpa)]; });
    var scalePts = b.map(function (p) { return [xs(p.spend), p.scaleCpa >= yMax ? ys(yMax) : ys(p.scaleCpa)]; });
    svg += '<polygon fill="var(--critical-zone)" points="' + killPts.map(function (p) { return f(p[0]) + "," + f(p[1]); }).join(" ") +
      " " + f(W - M.r) + "," + M.t + " " + M.l + "," + M.t + '"/>';
    svg += '<polygon fill="var(--good-zone)" points="' + scalePts.map(function (p) { return f(p[0]) + "," + f(p[1]); }).join(" ") +
      " " + f(W - M.r) + "," + (M.t + PH) + " " + M.l + "," + (M.t + PH) + '"/>';

    // Grid & axes
    svg += yAxis(yMax, opts.yStep, ys, opts.fmtMoney);
    svg += '<g class="grid">';
    for (var d = Math.ceil(llo); d <= Math.floor(lhi); d++) {
      var x = xs(Math.pow(10, d));
      svg += '<line x1="' + f(x) + '" x2="' + f(x) + '" y1="' + M.t + '" y2="' + (M.t + PH) + '"/>';
      svg += '<text x="' + f(x) + '" y="' + (M.t + PH + 20) + '" text-anchor="middle">' + esc(opts.fmtCompact(Math.pow(10, d))) + "</text>";
    }
    svg += "</g>";
    svg += yTitle(opts.eventLabel.toUpperCase().slice(0, 34) + " CPA");
    svg += '<text class="axis-title" x="' + (W - M.r) + '" y="' + (H - 14) + '" text-anchor="end">SPEND PER AD (LOG) →</text>';

    // Zone labels (drawn under the dots)
    var confPct = Math.round(opts.conf * 100) + "%";
    function zoneLabel(title, sub, x, y, anchor, w) {
      var bx = anchor === "middle" ? x - w / 2 : x - 6;
      return '<rect x="' + f(bx) + '" y="' + f(y - 19) + '" width="' + w + '" height="42" rx="6" fill="var(--surface-1)" opacity="0.82"/>' +
        '<text class="zone-title" x="' + f(x) + '" y="' + f(y) + '" text-anchor="' + anchor + '">' + title + "</text>" +
        '<text class="zone-sub" x="' + f(x) + '" y="' + f(y + 16) + '" text-anchor="' + anchor + '">' + sub + "</text>";
    }
    var kx = M.l + PW * 0.66;
    var labels = zoneLabel("TEST", "keep spending", M.l + 12, M.t + 26, "start", 104) +
      zoneLabel("KILL", confPct + " sure it misses target", kx, M.t + 26, "middle", 196) +
      zoneLabel("SCALE", confPct + " sure it beats target", kx, M.t + PH - 30, "middle", 196);

    // Boundary lines (only where visible)
    function linePath(pts, vals) {
      var dstr = "", pen = false;
      pts.forEach(function (p, i) {
        var v = vals[i];
        if (v === null || v >= yMax) { pen = false; return; }
        dstr += (pen ? "L" : "M") + f(p[0]) + "," + f(p[1]);
        pen = true;
      });
      return dstr;
    }
    svg += '<path d="' + linePath(killPts, b.map(function (p) { return p.killCpa; })) + '" fill="none" stroke="var(--critical)" stroke-width="2"/>';
    svg += '<path d="' + linePath(scalePts, b.map(function (p) { return p.scaleCpa; })) + '" fill="none" stroke="var(--good)" stroke-width="2"/>';

    svg += labels;

    // Target line
    var ty = ys(opts.target);
    svg += '<line x1="' + M.l + '" x2="' + (W - M.r) + '" y1="' + f(ty) + '" y2="' + f(ty) + '" stroke="var(--text-secondary)" stroke-width="1.2" stroke-dasharray="2 4"/>';

    // Dots — big spenders last (on top)
    var maxLog = Math.log10(Math.max.apply(null, spends)), minLog = Math.log10(Math.min.apply(null, spends));
    var pos = {};
    var sorted = ads.slice().sort(function (a, b2) { return a.spend - b2.spend; });
    var dots = "", hits = "";
    sorted.forEach(function (a) {
      var t = maxLog > minLog ? (Math.log10(a.spend) - minLog) / (maxLog - minLog) : 0.5;
      var r = 4 + t * 4.5;
      var x = xs(a.spend);
      var over = !(a.cpa < yMax); // includes zero-conversion ads (cpa = Infinity)
      var y = over ? M.t + 4 : ys(a.cpa);
      pos[a.id] = [x, y, r];
      var c = VERDICT_COLOR[a.verdict];
      var op = a.active ? 1 : 0.4;
      if (over) {
        // pinned to the top edge: hollow marker
        dots += '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(r - 0.75) + '" fill="var(--surface-1)" stroke="' + c + '" stroke-width="1.5" opacity="' + op + '"/>';
      } else {
        dots += '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(r) + '" fill="' + c + '" stroke="var(--surface-1)" stroke-width="1.5" opacity="' + op + '"/>';
      }
      hits += '<circle class="hit" data-id="' + esc(a.id) + '" cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(Math.max(r + 3, 8)) + '"/>';
    });
    svg += dots;

    // Target handle (above dots so it can be grabbed)
    var hx = M.l + PW * 0.5, label = "↕ target " + opts.fmtMoney(opts.target);
    var hw = 16 + label.length * 7.2;
    svg += '<g class="target-handle" data-drag="target">' +
      '<rect class="target-hit" x="' + M.l + '" y="' + f(ty - 7) + '" width="' + PW + '" height="14" fill="transparent" stroke="none"/>' +
      '<rect class="pill" x="' + f(hx - hw / 2) + '" y="' + f(ty - 12) + '" width="' + f(hw) + '" height="24" rx="12"/>' +
      '<text x="' + f(hx) + '" y="' + f(ty + 4) + '" text-anchor="middle">' + esc(label) + "</text></g>";

    svg += hits;
    svg += '<circle class="ring" r="0" cx="-99" cy="-99"/>';
    svg += "</svg>";
    el.innerHTML = svg;

    return {
      pos: pos,
      yToValue: function (clientY) {
        var svgEl = el.querySelector("svg"), rect = svgEl.getBoundingClientRect();
        var vy = (clientY - rect.top) / rect.height * H;
        return Math.max(0, (M.t + PH - vy) / PH * yMax);
      }
    };
  }

  // =================================================================== Chart 2
  /**
   * opts: { ads:[{id, cpmr, cpa, reach, quadrant, active}], medX, medY, yMax, yStep, xMax, xStep,
   *         fmtMoney, hidden:{quadKey:true}, eventLabel, excluded }
   */
  function bubbles(el, opts) {
    var ads = opts.ads;
    if (!ads.length) { el.innerHTML = '<div class="empty-note">No ads with at least one conversion to plot.</div>'; return { pos: {} }; }
    var yMax = opts.yMax, xMax = opts.xMax;
    function xs(v) { return M.l + Math.min(v, xMax) / xMax * PW; }
    function ys(v) { return M.t + PH - Math.min(v, yMax) / yMax * PH; }
    var mx = xs(opts.medX), my = ys(opts.medY);

    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Bubble chart of cost per 1,000 reached versus CPA">';

    // Quadrant tints
    var quads = [
      ["reach", M.l, M.t, mx - M.l, my - M.t],
      ["kill", mx, M.t, W - M.r - mx, my - M.t],
      ["efficient", M.l, my, mx - M.l, M.t + PH - my],
      ["precision", mx, my, W - M.r - mx, M.t + PH - my]
    ];
    quads.forEach(function (q) {
      if (q[3] <= 0 || q[4] <= 0) return;
      svg += '<rect x="' + f(q[1]) + '" y="' + f(q[2]) + '" width="' + f(q[3]) + '" height="' + f(q[4]) + '" fill="' + QUAD[q[0]].color + '" opacity="' + (opts.hidden[q[0]] ? 0.015 : 0.06) + '"/>';
    });

    svg += yAxis(yMax, opts.yStep, ys, opts.fmtMoney);
    svg += '<g class="grid">';
    for (var v = 0; v <= xMax + 1e-9; v += opts.xStep) {
      var x = xs(v);
      svg += '<line x1="' + f(x) + '" x2="' + f(x) + '" y1="' + M.t + '" y2="' + (M.t + PH) + '"/>';
      svg += '<text x="' + f(x) + '" y="' + (M.t + PH + 20) + '" text-anchor="middle">' + esc(opts.fmtMoney(v)) + "</text>";
    }
    svg += "</g>";
    svg += yTitle(opts.eventLabel.toUpperCase().slice(0, 34) + " CPA");
    svg += '<text class="axis-title" x="' + M.l + '" y="' + (H - 14) + '">← cheaper reach</text>';
    svg += '<text class="axis-title" x="' + (W - M.r) + '" y="' + (H - 14) + '" text-anchor="end">CPMR: COST PER 1,000 REACHED →</text>';

    // Quadrant labels
    function qLabel(key, x, y, anchor) {
      var q = QUAD[key], op = opts.hidden[key] ? 0.35 : 1;
      var sx = anchor === "end" ? x - 2 : x + 2;
      var tx = anchor === "end" ? x - 14 : x + 14;
      return '<g opacity="' + op + '"><circle cx="' + f(sx + (anchor === "end" ? -3 : 3)) + '" cy="' + f(y - 5) + '" r="4.5" fill="' + q.color + '"/>' +
        '<text class="zone-title" style="font-size:12.5px" x="' + f(tx) + '" y="' + f(y) + '" text-anchor="' + anchor + '">' + q.title + "</text>" +
        '<text class="zone-sub" x="' + f(tx) + '" y="' + f(y + 15) + '" text-anchor="' + anchor + '">' + q.sub + "</text></g>";
    }
    svg += qLabel("reach", M.l + 12, M.t + 24, "start");
    svg += qLabel("kill", W - M.r - 12, M.t + 24, "end");
    svg += qLabel("efficient", M.l + 12, M.t + PH - 30, "start");
    svg += qLabel("precision", W - M.r - 12, M.t + PH - 30, "end");

    // Bubbles: largest first so small ones stay visible
    var maxReach = Math.max.apply(null, ads.map(function (a) { return a.reach; })) || 1;
    var pos = {}, marks = "", hits = "";
    ads.slice().sort(function (a, b) { return b.reach - a.reach; }).forEach(function (a) {
      var r = Math.max(4, Math.sqrt(a.reach / maxReach) * 24);
      var x = xs(a.cpmr), y = ys(a.cpa);
      pos[a.id] = [x, y, r];
      var c = QUAD[a.quadrant].color;
      var hiddenQ = opts.hidden[a.quadrant];
      var op = (hiddenQ ? 0.12 : 1) * (a.active ? 1 : 0.45);
      marks += '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(r) + '" fill="' + c + '" fill-opacity="0.35" stroke="' + c + '" stroke-width="1.5" opacity="' + op + '"/>';
      if (!hiddenQ) hits += '<circle class="hit" data-id="' + esc(a.id) + '" cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(Math.max(r, 8)) + '"/>';
    });
    svg += marks;

    // Median lines + labels
    svg += '<line x1="' + f(mx) + '" x2="' + f(mx) + '" y1="' + M.t + '" y2="' + (M.t + PH) + '" stroke="var(--text-secondary)" stroke-width="1.2" stroke-dasharray="2 4"/>';
    svg += '<line x1="' + M.l + '" x2="' + (W - M.r) + '" y1="' + f(my) + '" y2="' + f(my) + '" stroke="var(--text-secondary)" stroke-width="1.2" stroke-dasharray="2 4"/>';
    svg += '<text x="' + f(mx + 6) + '" y="' + (M.t + PH - 6) + '" style="fill:var(--text-primary)">median ' + esc(opts.fmtMoney(opts.medX)) + "</text>";
    svg += '<text x="' + (W - M.r - 4) + '" y="' + f(my - 6) + '" text-anchor="end" style="fill:var(--text-primary)">median ' + esc(opts.fmtMoney(opts.medY)) + "</text>";

    svg += hits;
    svg += '<circle class="ring" r="0" cx="-99" cy="-99"/>';
    svg += "</svg>";
    el.innerHTML = svg;
    return { pos: pos };
  }

  function setRing(el, pos, id) {
    var ring = el.querySelector(".ring");
    if (!ring) return;
    var p = id && pos[id];
    if (!p) { ring.setAttribute("r", 0); return; }
    ring.setAttribute("cx", f(p[0])); ring.setAttribute("cy", f(p[1])); ring.setAttribute("r", f(p[2] + 4));
  }

  window.Charts = { scatter: scatter, bubbles: bubbles, setRing: setRing, niceMax: niceMax, QUAD: QUAD, VERDICT_COLOR: VERDICT_COLOR, W: W, H: H };
})();

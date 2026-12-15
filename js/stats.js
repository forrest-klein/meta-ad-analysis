/*
 * Stats for the Scale / Test / Kill verdicts.
 *
 * Model: an ad's conversions follow a Poisson process in spend, with rate
 * lambda = 1 / trueCPA (conversions per dollar). With a Gamma(ALPHA0, rate 0)
 * prior, after spending S and getting k conversions the posterior is
 * Gamma(ALPHA0 + k, rate S). So:
 *
 *   P(true CPA < target T) = P(lambda > 1/T) = 1 - P_reg(ALPHA0 + k, S / T)
 *
 * where P_reg is the regularized lower incomplete gamma function.
 */
(function () {
  "use strict";

  var ALPHA0 = 1; // weak prior: behaves like "one conversion's worth" of uncertainty

  function gammaln(x) {
    var cof = [76.18009172947146, -86.50532032941677, 24.01409824083091,
      -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    var y = x, tmp = x + 5.5;
    tmp -= (x + 0.5) * Math.log(tmp);
    var ser = 1.000000000190015;
    for (var j = 0; j < 6; j++) ser += cof[j] / ++y;
    return -tmp + Math.log(2.5066282746310005 * ser / x);
  }

  function gser(a, x) {
    var ap = a, sum = 1 / a, del = sum;
    for (var n = 0; n < 1000; n++) {
      ap += 1; del *= x / ap; sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-14) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - gammaln(a));
  }

  function gcf(a, x) { // returns Q(a,x) = 1 - P(a,x)
    var FPMIN = 1e-300;
    var b = x + 1 - a, c = 1 / FPMIN, d = 1 / b, h = d;
    for (var i = 1; i < 1000; i++) {
      var an = -i * (i - a);
      b += 2;
      d = an * d + b; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = b + an / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      var del = d * c; h *= del;
      if (Math.abs(del - 1) < 1e-14) break;
    }
    return Math.exp(-x + a * Math.log(x) - gammaln(a)) * h;
  }

  /** Regularized lower incomplete gamma P(a, x). */
  function gammp(a, x) {
    if (x <= 0) return 0;
    if (x < a + 1) return gser(a, x);
    return 1 - gcf(a, x);
  }

  /** Probability the ad's true CPA is below target. */
  function probBeat(spend, conv, target) {
    if (!(spend > 0) || !(target > 0)) return 0.5;
    return 1 - gammp(ALPHA0 + conv, spend / target);
  }

  function verdict(spend, conv, target, conf) {
    var p = probBeat(spend, conv, target);
    if (p >= conf) return { verdict: "scale", p: p };
    if (1 - p >= conf) return { verdict: "kill", p: p };
    return { verdict: "test", p: p };
  }

  // Solve for k (real) where f(k) crosses goal; f decreasing in k for P(·) term.
  function solveK(x, conf, wantScale) {
    // g(k) = P(ALPHA0 + k, x); decreasing in k.
    // Scale: 1 - g(k) >= conf  <=> g(k) <= 1 - conf  -> smallest k.
    // Kill:      g(k) >= conf                          -> largest k.
    var goal = wantScale ? 1 - conf : conf;
    var g0 = gammp(ALPHA0, x);
    if (!wantScale && g0 < goal) return null; // can't be sure it's bad yet
    if (wantScale && g0 <= goal) return 0;
    var lo = 0, hi = Math.max(10, x * 4 + 20);
    while (gammp(ALPHA0 + hi, x) > goal) hi *= 2;
    for (var i = 0; i < 60; i++) {
      var mid = (lo + hi) / 2;
      if (gammp(ALPHA0 + mid, x) > goal) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  /**
   * Boundary curves. For each spend s returns CPA thresholds:
   *  scaleCpa: an ad at this spend with CPA <= scaleCpa is "scale"
   *  killCpa:  an ad at this spend with CPA >= killCpa is "kill" (Infinity if 0 conv is killable, null if none)
   */
  function boundaries(spends, target, conf) {
    return spends.map(function (s) {
      var x = s / target;
      var ks = solveK(x, conf, true);
      var kk = solveK(x, conf, false);
      return {
        spend: s,
        scaleCpa: ks > 0 ? s / ks : Infinity,
        killCpa: kk === null ? null : (kk > 0 ? s / kk : Infinity)
      };
    });
  }

  function median(arr) {
    if (!arr.length) return NaN;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  function quantile(arr, q) {
    if (!arr.length) return NaN;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }

  window.Stats = {
    ALPHA0: ALPHA0,
    gammp: gammp,
    probBeat: probBeat,
    verdict: verdict,
    boundaries: boundaries,
    median: median,
    quantile: quantile
  };
})();

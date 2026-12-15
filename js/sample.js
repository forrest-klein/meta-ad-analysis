/* Made-up demo data. Deterministic, so the sample looks the same every time. */
(function () {
  "use strict";

  function rng(seed) {
    return function () { // mulberry32
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function build() {
    var r = rng(20261214);
    function normal() { return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()); }
    function poisson(l) {
      if (l > 50) return Math.max(0, Math.round(l + Math.sqrt(l) * normal()));
      var L = Math.exp(-l), k = 0, p = 1;
      do { k++; p *= r(); } while (p > L);
      return k - 1;
    }
    function pick(a) { return a[Math.floor(r() * a.length)]; }

    var campaigns = ["Prospecting · Broad", "Prospecting · Advantage+", "Prospecting · Interests", "Retargeting · 30d", "Creative Testing", "Seasonal · Holiday"];
    var formats = ["UGC", "Founder video", "Static", "Carousel", "Testimonial", "Product demo", "Meme", "Before/After"];
    var hooks = ["Hook A", "Hook B", "Hook C", "Problem-first", "Price anchor", "Social proof", "Unboxing", "Comparison"];
    var ratios = ["9:16", "4:5", "1:1"];

    var target = 60;
    var ads = [];
    for (var i = 0; i < 140; i++) {
      var campaign = pick(campaigns);
      // Spend: log-uniform-ish from ~$60 to ~$60K, with most ads small.
      var spend = Math.exp(Math.log(60) + Math.pow(r(), 1.7) * (Math.log(60000) - Math.log(60)));
      // True CPA: lognormal around target. Big spenders tend to be the good ones (they got scaled).
      var quality = normal() * 0.45 - Math.min(0.35, Math.log(spend / 500) * 0.06);
      if (/Retargeting/.test(campaign)) quality -= 0.25;
      var trueCpa = target * Math.exp(quality);
      var purchases = poisson(spend / trueCpa);
      var cpmr = 22 * Math.exp(normal() * 0.38) * (/Retargeting/.test(campaign) ? 1.6 : 1);
      var reach = Math.round(spend / cpmr * 1000);
      var freq = 1.15 + r() * (/Retargeting/.test(campaign) ? 3 : 1.2);
      var active = r() < (spend > 5000 ? 0.85 : 0.62);
      ads.push({
        id: "sample_" + i,
        name: pick(formats) + " – " + pick(hooks) + " – " + pick(ratios) + " #" + (i + 1),
        campaign: campaign,
        adset: (campaign.split(" · ")[1] || "Testing") + " · " + pick(["US", "US+CA", "Lookalike 1%", "Broad 25-54"]),
        delivery: active ? "Active" : pick(["Paused", "Paused", "Ad set paused", "Completed"]),
        active: active,
        spend: Math.round(spend * 100) / 100,
        impressions: Math.round(reach * freq),
        reach: reach,
        conv: {
          purchase: purchases,
          add_to_cart: purchases + poisson(spend / (trueCpa / 3.2)),
          lead: poisson(spend / (trueCpa / 2.1))
        }
      });
    }
    return {
      source: "sample",
      label: "Sample data · 140 made-up ads",
      currency: "USD",
      hasDelivery: true,
      events: [
        { key: "purchase", label: "Purchases", group: "conversion" },
        { key: "lead", label: "Leads", group: "conversion" },
        { key: "add_to_cart", label: "Adds to cart", group: "conversion" }
      ],
      suggestedEvent: "purchase",
      suggestedTarget: target,
      ads: ads
    };
  }

  window.SampleData = { build: build };
})();

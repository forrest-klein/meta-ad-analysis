/*
 * Data sources: Meta Marketing API and Ads Manager CSV exports.
 * Both produce the same dataset shape:
 *
 * {
 *   source: "meta" | "csv" | "sample",
 *   label: string,               // shown in the header pill
 *   currency: "USD",
 *   hasDelivery: boolean,        // whether we know which ads are active
 *   events: [{ key, label, group }],   // group: "conversion" | "other"
 *   suggestedEvent: key,
 *   ads: [{ id, name, campaign, adset, active, delivery, spend, impressions, reach, conv: { key: count } }]
 * }
 */
(function () {
  "use strict";

  // ---------------------------------------------------------------- Meta API
  var EVENT_LABELS = {
    "omni_purchase": "Purchases (all channels)",
    "purchase": "Purchases",
    "offsite_conversion.fb_pixel_purchase": "Website purchases (pixel)",
    "onsite_web_purchase": "Website purchases",
    "onsite_conversion.purchase": "On-Facebook purchases",
    "app_custom_event.fb_mobile_purchase": "App purchases",
    "lead": "Leads (all)",
    "offsite_conversion.fb_pixel_lead": "Website leads (pixel)",
    "onsite_conversion.lead_grouped": "On-Facebook leads (instant forms)",
    "complete_registration": "Registrations completed",
    "offsite_conversion.fb_pixel_complete_registration": "Website registrations (pixel)",
    "omni_complete_registration": "Registrations (all channels)",
    "add_to_cart": "Adds to cart",
    "omni_add_to_cart": "Adds to cart (all channels)",
    "offsite_conversion.fb_pixel_add_to_cart": "Website adds to cart (pixel)",
    "initiate_checkout": "Checkouts initiated",
    "omni_initiated_checkout": "Checkouts initiated (all channels)",
    "offsite_conversion.fb_pixel_initiate_checkout": "Website checkouts (pixel)",
    "add_payment_info": "Payment info added",
    "subscribe": "Subscriptions",
    "start_trial": "Trials started",
    "start_trial_total": "Trials started",
    "submit_application": "Applications submitted",
    "schedule": "Appointments scheduled",
    "contact": "Contacts",
    "offsite_conversion.fb_pixel_custom": "Custom conversions (pixel)",
    "app_install": "App installs",
    "mobile_app_install": "App installs",
    "onsite_conversion.messaging_conversation_started_7d": "Messaging conversations started",
    "landing_page_view": "Landing page views",
    "omni_landing_page_view": "Landing page views (all channels)",
    "link_click": "Link clicks",
    "view_content": "Content views",
    "omni_view_content": "Content views (all channels)",
    "offsite_conversion.fb_pixel_view_content": "Website content views (pixel)",
    "video_view": "3-second video views",
    "post_engagement": "Post engagements",
    "page_engagement": "Page engagements",
    "post_reaction": "Post reactions",
    "comment": "Comments",
    "like": "Page likes",
    "onsite_conversion.post_save": "Post saves",
    "post": "Post shares",
    "photo_view": "Photo views"
  };
  var NON_CONVERSION = /^(link_click|landing_page_view|omni_landing_page_view|video_view|post_engagement|page_engagement|post_reaction|comment|like|post|photo_view|onsite_conversion\.post_save|post_interaction_gross|post_interaction_net|view_content|omni_view_content|offsite_conversion\.fb_pixel_view_content|onsite_conversion\.view_content)$/;
  var EVENT_PREFERENCE = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase", "lead", "onsite_conversion.lead_grouped", "complete_registration", "offsite_conversion.fb_pixel_custom"];

  function labelFor(key) {
    if (EVENT_LABELS[key]) return EVENT_LABELS[key];
    if (key.indexOf("offsite_conversion.custom.") === 0) return "Custom conversion " + key.split(".").pop();
    return key.replace(/^offsite_conversion\.fb_pixel_/, "Pixel: ")
      .replace(/^onsite_conversion\./, "On-Facebook: ")
      .replace(/_/g, " ");
  }

  function MetaClient(token, version) {
    this.token = token;
    this.base = "https://graph.facebook.com/" + (version || "v24.0").replace(/^\/|\/$/g, "") + "/";
  }

  MetaClient.prototype.get = function (pathOrUrl, params) {
    var url;
    if (/^https:\/\//.test(pathOrUrl)) {
      url = pathOrUrl; // paging.next already contains the token
    } else {
      var qs = new URLSearchParams(params || {});
      qs.set("access_token", this.token);
      url = this.base + pathOrUrl + "?" + qs.toString();
    }
    return fetch(url).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok || body.error) {
          var e = body.error || {};
          var msg = e.message || ("HTTP " + res.status);
          if (e.code === 190) msg = "Your token is invalid or expired. Generate a new one. (" + msg + ")";
          if (e.code === 200 || e.code === 10) msg = "Permission missing. Make sure the token has ads_read. (" + msg + ")";
          if (e.code === 17 || e.code === 80004) msg = "Meta rate limit hit. Wait a few minutes and try again. (" + msg + ")";
          var err = new Error(msg); err.meta = e; throw err;
        }
        return body;
      });
    }, function () {
      throw new Error("Couldn't reach graph.facebook.com. Check your internet connection.");
    });
  };

  MetaClient.prototype.getAll = function (path, params, onPage) {
    var self = this, out = [];
    function step(urlOrPath, p) {
      return self.get(urlOrPath, p).then(function (body) {
        out = out.concat(body.data || []);
        if (onPage) onPage(out.length);
        var next = body.paging && body.paging.next;
        return next ? step(next) : out;
      });
    }
    return step(path, params);
  };

  MetaClient.prototype.accounts = function () {
    return this.getAll("me/adaccounts", { fields: "name,account_id,currency,account_status", limit: "200" });
  };

  MetaClient.prototype.loadAds = function (account, datePreset, onProgress) {
    var self = this;
    var actId = "act_" + account.account_id;
    onProgress = onProgress || function () {};
    onProgress("Pulling ad performance…");
    var insightsP = self.getAll(actId + "/insights", {
      level: "ad",
      fields: "ad_id,ad_name,adset_name,campaign_name,spend,impressions,reach,actions",
      date_preset: datePreset,
      limit: "500"
    }, function (n) { onProgress("Pulled " + n + " ads…"); });

    var statusP = self.getAll(actId + "/ads", {
      fields: "id,effective_status",
      limit: "500"
    }).catch(function () { return null; }); // status is nice-to-have

    return Promise.all([insightsP, statusP]).then(function (r) {
      var rows = r[0], statuses = r[1];
      var statusById = {};
      (statuses || []).forEach(function (s) { statusById[s.id] = s.effective_status; });
      var seen = {};
      var ads = rows.map(function (row) {
        var conv = {};
        (row.actions || []).forEach(function (a) {
          var v = parseFloat(a.value);
          if (isFinite(v)) { conv[a.action_type] = (conv[a.action_type] || 0) + v; seen[a.action_type] = true; }
        });
        var st = statusById[row.ad_id];
        return {
          id: row.ad_id,
          name: row.ad_name || row.ad_id,
          campaign: row.campaign_name || "",
          adset: row.adset_name || "",
          delivery: st ? prettyStatus(st) : "Unknown",
          active: st ? st === "ACTIVE" : true,
          spend: parseFloat(row.spend) || 0,
          impressions: parseFloat(row.impressions) || 0,
          reach: parseFloat(row.reach) || 0,
          conv: conv
        };
      }).filter(function (a) { return a.spend > 0; });

      var events = Object.keys(seen).map(function (k) {
        return { key: k, label: labelFor(k), group: NON_CONVERSION.test(k) ? "other" : "conversion" };
      });
      events.sort(function (a, b) {
        var pa = EVENT_PREFERENCE.indexOf(a.key), pb = EVENT_PREFERENCE.indexOf(b.key);
        if (pa === -1) pa = 99; if (pb === -1) pb = 99;
        return pa - pb || a.label.localeCompare(b.label);
      });
      var suggested = (events.filter(function (e) { return e.group === "conversion"; })[0] || events[0] || {}).key;

      return {
        source: "meta",
        label: "Meta · " + account.name + " · " + presetLabel(datePreset),
        currency: account.currency || "USD",
        hasDelivery: !!statuses,
        events: events,
        suggestedEvent: suggested,
        ads: ads,
        meta: { accountId: account.account_id, datePreset: datePreset }
      };
    });
  };

  function prettyStatus(s) {
    var map = {
      ACTIVE: "Active", PAUSED: "Paused", DELETED: "Deleted", ARCHIVED: "Archived",
      PENDING_REVIEW: "In review", DISAPPROVED: "Rejected", PREAPPROVED: "Preapproved",
      PENDING_BILLING_INFO: "Billing pending", CAMPAIGN_PAUSED: "Campaign paused",
      ADSET_PAUSED: "Ad set paused", IN_PROCESS: "Processing", WITH_ISSUES: "With issues"
    };
    return map[s] || s.toLowerCase().replace(/_/g, " ");
  }

  function presetLabel(p) {
    return ({ last_7d: "Last 7 days", last_14d: "Last 14 days", last_30d: "Last 30 days", last_90d: "Last 90 days", maximum: "Lifetime" })[p] || p;
  }

  // ---------------------------------------------------------------- CSV
  function parseCsv(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    // Detect delimiter from first line (some locales export with ; or tabs)
    var firstLine = text.split(/\r?\n/, 1)[0];
    var delim = ",";
    [";", "\t"].forEach(function (d) {
      if (firstLine.split(d).length > firstLine.split(delim).length) delim = d;
    });
    var rows = [], row = [], field = "", i = 0, q = false;
    while (i < text.length) {
      var ch = text[i];
      if (q) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
        } else field += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(field); field = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += ch;
      i++;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return c.trim() !== ""; }); });
  }

  function num(v) {
    if (v == null) return NaN;
    var s = String(v).trim();
    if (s === "" || s === "-" || s === "—") return NaN;
    s = s.replace(/[^0-9.,\-]/g, "");
    // "1.234,56" (EU) vs "1,234.56" (US)
    if (/,\d{1,2}$/.test(s) && s.indexOf(".") !== -1 && s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\-?\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
    else s = s.replace(/,/g, "");
    return parseFloat(s);
  }

  var EXCLUDE_AS_EVENT = /cost per|^cpm|^cpc|ctr|frequency|rate|roas|value|budget|bid|reporting|starts|ends|date|\bid\b|attribution|%|per 1,000|quality|ranking|delivery|objective|indicator|amount spent|^impressions$|^reach$|name$|status|currency/i;

  function fromCsv(text, filename) {
    var rows = parseCsv(text);
    if (rows.length < 2) throw new Error("That file looks empty.");
    var header = rows[0].map(function (h) { return h.trim(); });
    function find(re) { for (var i = 0; i < header.length; i++) if (re.test(header[i])) return i; return -1; }

    var iName = find(/^ad name$/i); if (iName < 0) iName = find(/ad name/i);
    var iId = find(/^ad id$/i);
    var iCamp = find(/campaign name/i);
    var iAdset = find(/ad set name/i);
    var iDelivery = find(/^ad delivery$/i); if (iDelivery < 0) iDelivery = find(/delivery/i);
    var iSpend = find(/amount spent/i); if (iSpend < 0) iSpend = find(/^spend/i);
    var iImpr = find(/^impressions$/i);
    var iReach = find(/^reach$/i);
    if (iName < 0) throw new Error("Couldn't find an \"Ad name\" column. Export from the Ads tab in Ads Manager.");
    if (iSpend < 0) throw new Error("Couldn't find an \"Amount spent\" column.");
    if (iReach < 0) throw new Error("Couldn't find a \"Reach\" column. Add it under Columns → Customize columns, then export again.");

    var curMatch = header[iSpend].match(/\(([A-Z]{3})\)/);
    var currency = curMatch ? curMatch[1] : "USD";

    // Event candidates: numeric-ish columns that aren't metrics we already use or ratios/costs.
    var used = [iName, iId, iCamp, iAdset, iDelivery, iSpend, iImpr, iReach];
    var body = rows.slice(1);
    var eventCols = [];
    header.forEach(function (h, i) {
      if (used.indexOf(i) !== -1 || !h || EXCLUDE_AS_EVENT.test(h)) return;
      var numeric = 0, nonEmpty = 0;
      for (var r = 0; r < Math.min(body.length, 200); r++) {
        var v = (body[r][i] || "").trim();
        if (v === "") continue;
        nonEmpty++;
        if (isFinite(num(v))) numeric++;
      }
      if (nonEmpty === 0 || numeric / nonEmpty > 0.9) eventCols.push(i);
    });
    if (!eventCols.length) throw new Error("Couldn't find a conversion column (e.g. Results, Purchases, Leads). Add one in Ads Manager and export again.");

    var byKey = {}, order = [];
    body.forEach(function (r) {
      var name = (r[iName] || "").trim();
      if (!name) return; // totals / blank rows
      var key = iId >= 0 && r[iId] ? r[iId].trim() : name + "|" + (iAdset >= 0 ? r[iAdset] : "") + "|" + (iCamp >= 0 ? r[iCamp] : "");
      var spend = num(r[iSpend]);
      var ad = byKey[key];
      if (!ad) {
        var del = iDelivery >= 0 ? (r[iDelivery] || "").trim() : "";
        ad = byKey[key] = {
          id: key, name: name,
          campaign: iCamp >= 0 ? (r[iCamp] || "").trim() : "",
          adset: iAdset >= 0 ? (r[iAdset] || "").trim() : "",
          delivery: del ? del.charAt(0).toUpperCase() + del.slice(1).replace(/_/g, " ") : "Unknown",
          active: iDelivery >= 0 ? /^active$/i.test(del) : true,
          spend: 0, impressions: 0, reach: 0, conv: {}
        };
        order.push(key);
      }
      ad.spend += isFinite(spend) ? spend : 0;
      ad.impressions += iImpr >= 0 && isFinite(num(r[iImpr])) ? num(r[iImpr]) : 0;
      ad.reach += isFinite(num(r[iReach])) ? num(r[iReach]) : 0;
      eventCols.forEach(function (i) {
        var v = num(r[i]);
        ad.conv["col" + i] = (ad.conv["col" + i] || 0) + (isFinite(v) ? v : 0);
      });
    });

    var ads = order.map(function (k) { return byKey[k]; }).filter(function (a) { return a.spend > 0; });
    if (!ads.length) throw new Error("No ads with spend found in that file.");

    var events = eventCols.map(function (i) {
      var h = header[i];
      return { key: "col" + i, label: h, group: /click|view|engagement|reaction|comment|share|save|thruplay|play/i.test(h) ? "other" : "conversion" };
    });
    var pref = [/^results$/i, /purchase/i, /lead/i, /registration/i];
    var suggested = null;
    pref.some(function (re) {
      var e = events.filter(function (ev) { return re.test(ev.label); })[0];
      if (e) { suggested = e.key; return true; } return false;
    });

    return {
      source: "csv",
      label: "CSV · " + filename,
      currency: currency,
      hasDelivery: iDelivery >= 0,
      events: events,
      // CSV column positions vary between exports, so defaults are stored by column *name*
      eventKeyByLabel: events.reduce(function (m, e) { m[e.label] = e.key; return m; }, {}),
      suggestedEvent: suggested || events[0].key,
      ads: ads
    };
  }

  window.Sources = { MetaClient: MetaClient, fromCsv: fromCsv, parseCsv: parseCsv, presetLabel: presetLabel };
})();

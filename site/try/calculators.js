/* global window, location, URLSearchParams, history */
// Interactive browser calculator engine for factlot.com/calculators/* and
// /texas/property-tax-protest-deadline/. Calls FactLot's keyless deterministic REST endpoints
// (/v1/calc/* and /v1/rules/*) so every browser result matches @factlot/calc bit-for-bit with
// versioned formula IDs, step-by-step audit trails, and warnings.
(function () {
  "use strict";
  var mount = document.querySelector("[data-fl-calc]");
  if (!mount) return;

  var slug = mount.getAttribute("data-fl-calc") || "";
  var endpoint = mount.getAttribute("data-fl-endpoint") || "";
  var rawExample = mount.getAttribute("data-fl-example") || "{}";
  var exampleInput = {};
  try {
    exampleInput = JSON.parse(rawExample);
  } catch {
    exampleInput = {};
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtMoney(n) {
    if (typeof n !== "number" || !isFinite(n)) return "—";
    var sign = n < 0 ? "-" : "";
    return (
      sign +
      "$" +
      Math.abs(n).toLocaleString("en-US", {
        minimumFractionDigits: Math.abs(n) < 1000 ? 2 : 0,
        maximumFractionDigits: Math.abs(n) < 1000 ? 2 : 0,
      })
    );
  }

  function fmtPct(n) {
    if (typeof n !== "number" || !isFinite(n)) return "—";
    return (n * 100).toFixed(2) + "%";
  }

  function numVal(id, fallback) {
    var el = mount.querySelector('[data-field="' + id + '"]');
    if (!el) return fallback;
    var v = parseFloat(el.value);
    return isFinite(v) ? v : fallback;
  }

  function strVal(id, fallback) {
    var el = mount.querySelector('[data-field="' + id + '"]');
    return el && el.value ? el.value.trim() : fallback;
  }

  var qs =
    typeof URLSearchParams === "function"
      ? new URLSearchParams(location.search)
      : null;

  var outputEl;
  var statusEl;
  var lastPayload = null;

  var sharedState = null;
  if (qs && qs.get("state")) {
    try {
      var parsed = JSON.parse(qs.get("state"));
      if (parsed && typeof parsed === "object") sharedState = parsed;
    } catch {
      sharedState = null;
    }
  }

  function renderResult(data) {
    if (!data || data.error) {
      var msg =
        (data && data.message) ||
        "Check inputs and try again (numeric values required).";
      outputEl.innerHTML =
        '<div class="fl-err"><strong>Input check:</strong> ' +
        esc(msg) +
        "</div>";
      return;
    }

    var v = data.value || {};
    var kpis = [];

    if (slug === "texas-unequal-appraisal") {
      kpis.push(["Median Adjusted Value", fmtMoney(v.median_adjusted_value)]);
      kpis.push(["Subject Value", fmtMoney(v.subject_value)]);
      kpis.push([
        "Subject vs. Median",
        (v.subject_minus_median > 0 ? "+" : "") +
          fmtMoney(v.subject_minus_median) +
          " (" +
          (v.subject_minus_median_pct > 0 ? "+" : "") +
          fmtPct(v.subject_minus_median_pct) +
          ")",
      ]);
      var compCount =
        v.comparable_count != null
          ? v.comparable_count
          : Array.isArray(v.comparables)
            ? v.comparables.length
            : v.comparables_count;
      if (compCount) {
        kpis.push(["Comparables Analyzed", String(compCount)]);
      }
    } else if (slug === "net-effective-rent") {
      kpis.push([
        "Discounted NER",
        fmtMoney(v.discounted_net_effective_rent_psf) + " / SF / yr",
      ]);
      kpis.push([
        "Straight-Line NER",
        fmtMoney(v.net_effective_rent_psf) + " / SF / yr",
      ]);
      kpis.push(["Total Rent Due", fmtMoney(v.total_rent_due)]);
      kpis.push(["Landlord Concessions", fmtMoney(v.total_landlord_costs)]);
    } else if (slug === "direct-capitalization") {
      if (v.as_is_value != null)
        kpis.push(["Indicated As-Is Value", fmtMoney(v.as_is_value)]);
      if (v.stabilized_value != null)
        kpis.push(["Stabilized Value", fmtMoney(v.stabilized_value)]);
      if (v.implied_cap_rate != null)
        kpis.push(["Implied Cap Rate", fmtPct(v.implied_cap_rate)]);
      if (v.capitalized_income != null)
        kpis.push(["Capitalized NOI", fmtMoney(v.capitalized_income)]);
    } else if (slug === "debt-sizing") {
      kpis.push(["Maximum Loan Proceeds", fmtMoney(v.max_loan)]);
      kpis.push([
        "Binding Constraint",
        String(v.binding_constraint || "—").toUpperCase(),
      ]);
      if (v.loan_by_constraint) {
        if (v.loan_by_constraint.dscr != null)
          kpis.push(["DSCR Limit", fmtMoney(v.loan_by_constraint.dscr)]);
        if (v.loan_by_constraint.ltv != null)
          kpis.push(["LTV Limit", fmtMoney(v.loan_by_constraint.ltv)]);
        if (v.loan_by_constraint.debt_yield != null)
          kpis.push([
            "Debt Yield Limit",
            fmtMoney(v.loan_by_constraint.debt_yield),
          ]);
      }
    } else if (slug === "cam-reconciliation") {
      if (v.tenant_charge != null)
        kpis.push(["Tenant CAM Charge", fmtMoney(v.tenant_charge)]);
      if (v.balance_due != null)
        kpis.push(["Balance Due / (Credit)", fmtMoney(v.balance_due)]);
      if (v.recoverable_expenses != null)
        kpis.push(["Recoverable Pool", fmtMoney(v.recoverable_expenses)]);
      if (v.cap_limit != null)
        kpis.push(["Controllable Cap Limit", fmtMoney(v.cap_limit)]);
      else if (v.grossed_up_expenses != null)
        kpis.push(["Grossed-Up Pool", fmtMoney(v.grossed_up_expenses)]);
    } else if (slug === "1031-exchange") {
      if (v.deadlines && v.deadlines.identification_deadline)
        kpis.push(["45-Day ID Deadline", v.deadlines.identification_deadline]);
      if (v.deadlines && v.deadlines.exchange_deadline)
        kpis.push(["180-Day Close Deadline", v.deadlines.exchange_deadline]);
      if (v.exchange && v.exchange.total_boot != null)
        kpis.push(["Total Taxable Boot", fmtMoney(v.exchange.total_boot)]);
      if (
        v.exchange &&
        v.exchange.realized_gain != null &&
        v.exchange.boot_limited_gain != null
      )
        kpis.push([
          "Deferred Gain",
          fmtMoney(
            Math.max(
              0,
              v.exchange.realized_gain - v.exchange.boot_limited_gain,
            ),
          ),
        ]);
    } else if (slug === "walt") {
      if (v.walt_years != null)
        kpis.push(["WALT (Years)", v.walt_years.toFixed(2) + " yrs"]);
      if (v.total_weight != null)
        kpis.push([
          "Total Weight",
          v.total_weight.toLocaleString("en-US", { maximumFractionDigits: 2 }),
        ]);
      if (v.expired_count != null)
        kpis.push(["Expired Leases", String(v.expired_count)]);
    } else if (slug === "dcf-pro-forma") {
      if (v.value != null)
        kpis.push(["Indicated Present Value", fmtMoney(v.value)]);
      if (v.npv != null) kpis.push(["Net Present Value", fmtMoney(v.npv)]);
      if (v.unlevered_irr != null)
        kpis.push(["Unlevered IRR", fmtPct(v.unlevered_irr)]);
      if (v.exit && v.exit.net_sale_proceeds != null)
        kpis.push(["Net Reversion", fmtMoney(v.exit.net_sale_proceeds)]);
      else if (v.going_in_cap_rate_on_value != null)
        kpis.push(["Going-In Cap Rate", fmtPct(v.going_in_cap_rate_on_value)]);
    } else if (slug === "equity-waterfall") {
      if (v.lp && v.lp.distributions != null)
        kpis.push(["LP Distributions", fmtMoney(v.lp.distributions)]);
      if (v.gp && v.gp.distributions != null)
        kpis.push(["GP Distributions", fmtMoney(v.gp.distributions)]);
      if (v.lp && v.lp.multiple != null)
        kpis.push(["LP Equity Multiple", v.lp.multiple.toFixed(2) + "x"]);
      if (v.lp && v.lp.irr != null)
        kpis.push(["LP Annual IRR", fmtPct(v.lp.irr)]);
      else if (v.gp && v.gp.multiple != null)
        kpis.push(["GP Equity Multiple", v.gp.multiple.toFixed(2) + "x"]);
    } else if (slug === "renew-vs-relocate") {
      if (v.cheaper)
        kpis.push(["Lower-Cost Option", String(v.cheaper).toUpperCase()]);
      if (v.renew && v.renew.npv != null)
        kpis.push(["Renew NPV Cost", fmtMoney(v.renew.npv)]);
      if (v.relocate && v.relocate.npv != null)
        kpis.push(["Relocate NPV Cost", fmtMoney(v.relocate.npv)]);
      if (v.difference_npv != null)
        kpis.push(["NPV Advantage", fmtMoney(Math.abs(v.difference_npv))]);
    } else if (slug === "texas-protest-deadline") {
      kpis.push(["Statutory Filing Deadline", String(v.deadline || "—")]);
      kpis.push([
        "Governing Rule",
        v.governing_basis === "30_days_after_notice"
          ? "30 days after notice"
          : "Statutory May 15",
      ]);
      kpis.push([
        "Conservative File-By",
        String(v.conservative_file_by || v.deadline || "—"),
      ]);
    } else {
      var keys = Object.keys(v);
      for (var i = 0; i < keys.length && kpis.length < 4; i++) {
        var val = v[keys[i]];
        if (typeof val === "number") {
          kpis.push([
            keys[i].replace(/_/g, " "),
            Math.abs(val) < 1 &&
            val !== 0 &&
            /rate|irr|pct|cap|yield/i.test(keys[i])
              ? fmtPct(val)
              : val.toLocaleString("en-US", { maximumFractionDigits: 4 }),
          ]);
        } else if (typeof val === "string") {
          kpis.push([keys[i].replace(/_/g, " "), val]);
        }
      }
    }

    var kpiHtml = kpis.length
      ? '<div class="fl-kpis">' +
        kpis
          .map(function (k) {
            return (
              '<div class="fl-kpi"><span class="fl-kpi-label">' +
              esc(k[0]) +
              '</span><strong class="fl-kpi-val">' +
              esc(k[1]) +
              "</strong></div>"
            );
          })
          .join("") +
        "</div>"
      : "";

    var steps = Array.isArray(data.steps) ? data.steps : [];
    var stepsHtml = steps.length
      ? '<details class="fl-steps" open><summary>Deterministic audit trail (' +
        steps.length +
        " steps · <code>" +
        esc(
          data.formula ? data.formula.id + "@" + data.formula.version : slug,
        ) +
        "</code>)</summary>" +
        '<div class="tablewrap"><table><thead><tr><th>Step</th><th>Formula</th><th>Value</th></tr></thead><tbody>' +
        steps
          .slice(0, 18)
          .map(function (s) {
            var sv =
              typeof s.value === "number"
                ? s.value.toLocaleString("en-US", { maximumFractionDigits: 4 })
                : String(s.value == null ? "" : s.value);
            return (
              "<tr><td>" +
              esc(s.label || "") +
              "</td><td><code>" +
              esc(s.formula || "") +
              "</code></td><td><strong>" +
              esc(sv) +
              (s.unit ? " " + esc(s.unit) : "") +
              "</strong></td></tr>"
            );
          })
          .join("") +
        "</tbody></table></div></details>"
      : "";

    var warns = Array.isArray(data.warnings) ? data.warnings : [];
    var warnHtml = warns.length
      ? '<div class="fl-warns"><strong>Warnings:</strong><ul>' +
        warns
          .map(function (w) {
            return (
              "<li>" +
              esc(typeof w === "string" ? w : w.message || JSON.stringify(w)) +
              "</li>"
            );
          })
          .join("") +
        "</ul></div>"
      : "";

    var formulaLabel = data.formula
      ? data.formula.id + "@" + data.formula.version
      : slug;

    var shareBarHtml =
      '<div class="fl-share-bar">' +
      '<button type="button" class="fl-chip" data-fl-share data-track="calc_share">Copy Shareable Deal Link</button>' +
      '<button type="button" class="fl-chip" data-fl-print data-track="calc_print">Print / Save 1-Page PDF</button>' +
      '<span class="small" data-fl-share-msg></span>' +
      "</div>";

    var printFootHtml =
      '<div class="fl-print-foot">Verified deterministically on <strong>FactLot.com</strong> (' +
      esc(location.origin + location.pathname) +
      ") · Formula <code>" +
      esc(formulaLabel) +
      "</code> · Software for commercial real estate underwriting, not legal, appraisal, or tax advice.</div>";

    var ctaHtml =
      '<div class="fl-cta-bar">' +
      "<span>Run this deterministically over live Houston (HCAD) parcels in Claude, ChatGPT, or Cursor:</span> " +
      '<a href="/connect/" data-track="calc_cta_connect">Connect MCP Free</a> · ' +
      '<a href="/pricing/" data-track="calc_cta_pricing">Pro Plans</a>' +
      "</div>";

    outputEl.innerHTML =
      kpiHtml + warnHtml + shareBarHtml + stepsHtml + ctaHtml + printFootHtml;

    var shareBtn = outputEl.querySelector("[data-fl-share]");
    var shareMsg = outputEl.querySelector("[data-fl-share-msg]");
    if (shareBtn) {
      shareBtn.addEventListener("click", function () {
        var shareUrl = location.origin + location.pathname;
        if (lastPayload) {
          var serialized = JSON.stringify(lastPayload);
          if (serialized.length <= 1800) {
            var params = new URLSearchParams();
            params.set("state", serialized);
            shareUrl =
              location.origin + location.pathname + "?" + params.toString();
            try {
              history.replaceState(null, "", "?" + params.toString());
            } catch {
              /* ignore history errors */
            }
          }
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard
            .writeText(shareUrl)
            .then(function () {
              if (shareMsg) shareMsg.textContent = "Copied shareable URL!";
            })
            .catch(function () {
              if (shareMsg)
                shareMsg.textContent = "URL updated in address bar.";
            });
        } else if (shareMsg) {
          shareMsg.textContent = "URL updated in address bar.";
        }
      });
    }

    var printBtn = outputEl.querySelector("[data-fl-print]");
    if (printBtn) {
      printBtn.addEventListener("click", function () {
        if (typeof window !== "undefined" && window.print) window.print();
      });
    }
  }

  function runCalc(payload) {
    if (!endpoint) return;
    lastPayload = payload;
    statusEl.textContent = "Computing verified result…";
    fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "omit",
    })
      .then(function (r) {
        return r.json();
      })
      .then(function (data) {
        statusEl.textContent =
          data && !data.error
            ? "Verified via " +
              (data.formula
                ? data.formula.id + "@" + data.formula.version
                : "FactLot API")
            : "Check inputs";
        renderResult(data);
      })
      .catch(function () {
        statusEl.textContent = "Could not reach FactLot calculation API.";
      });
  }

  function buildTxUnequalUI() {
    var initVal = qs && qs.get("val") ? parseFloat(qs.get("val")) : 140647957;
    var initSf = qs && qs.get("sf") ? parseFloat(qs.get("sf")) : 1181743;
    var initLabel =
      (qs && qs.get("label")) || "1200 Smith St (Two Allen Center, Houston)";

    if (!isFinite(initVal) || initVal <= 0) initVal = 10000000;
    if (!isFinite(initSf) || initSf <= 0) initSf = 100000;

    var presets = {
      downtown: {
        label: "1200 Smith St (Downtown Houston Class-A)",
        val: 140647957,
        sf: 1181743,
        comps: [
          [
            "Comp 1 · Downtown Tower A",
            125000000,
            1150000,
            0,
            "Same CBD submarket",
          ],
          [
            "Comp 2 · Downtown Tower B",
            118500000,
            1120000,
            2,
            "Slightly older vintage",
          ],
          [
            "Comp 3 · Downtown Tower C",
            132000000,
            1210000,
            -2,
            "Superior lobby renovation",
          ],
          [
            "Comp 4 · Downtown Tower D",
            109000000,
            1080000,
            3,
            "Lower garage ratio",
          ],
          [
            "Comp 5 · Downtown Tower E",
            129500000,
            1190000,
            0,
            "Comparable Class-A CBD",
          ],
        ],
      },
      energy: {
        label: "Energy Corridor Class-A Campus (77079)",
        val: 42500000,
        sf: 310000,
        comps: [
          [
            "Comp 1 · Eldridge Office A",
            36200000,
            295000,
            2,
            "Slightly higher vacancy",
          ],
          [
            "Comp 2 · Katy Fwy Campus B",
            39400000,
            325000,
            0,
            "Same I-10 corridor",
          ],
          [
            "Comp 3 · Enclave Office C",
            34800000,
            288000,
            3,
            "Older 2008 build",
          ],
          [
            "Comp 4 · Dairy Ashford D",
            41000000,
            330000,
            -2,
            "Superior frontage",
          ],
          [
            "Comp 5 · Westlake Park E",
            37900000,
            305000,
            0,
            "Peer Energy Corridor Class-A",
          ],
        ],
      },
    };

    var defaultComps =
      qs && qs.get("val")
        ? [
            [
              "Comparable 1",
              Math.round(initVal * 0.89),
              Math.round(initSf * 0.97),
              0,
              "Same HCAD neighborhood",
            ],
            [
              "Comparable 2",
              Math.round(initVal * 0.92),
              Math.round(initSf * 1.02),
              2,
              "Condition adjustment",
            ],
            [
              "Comparable 3",
              Math.round(initVal * 0.86),
              Math.round(initSf * 0.95),
              3,
              "Age adjustment",
            ],
            [
              "Comparable 4",
              Math.round(initVal * 0.96),
              Math.round(initSf * 1.05),
              -2,
              "Location adjustment",
            ],
            [
              "Comparable 5",
              Math.round(initVal * 0.91),
              Math.round(initSf * 1.0),
              0,
              "Peer commercial asset",
            ],
          ]
        : presets.downtown.comps;

    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive Texas §41.43 / §42.26 Unequal Appraisal Calculator</h2>" +
      '<div class="fl-presets">' +
      '<button type="button" class="fl-chip" data-preset="downtown">Load Downtown Houston Office</button>' +
      '<button type="button" class="fl-chip" data-preset="energy">Load Energy Corridor Office</button>' +
      "</div>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>Subject Property Label<input type="text" data-field="subject_label" value="' +
      esc(initLabel) +
      '" /></label>' +
      '<label>Subject HCAD Appraised Value ($)<input type="number" data-field="subject_val" value="' +
      esc(initVal) +
      '" step="1000" /></label>' +
      '<label>Subject Improvement Area (SF)<input type="number" data-field="subject_sf" value="' +
      esc(initSf) +
      '" step="100" /></label>' +
      '<label>Normalize Comparables By<select data-field="normalize_by"><option value="improvement_area_sf" selected>Value per SF ($/SF)</option><option value="none">Whole Value ($)</option></select></label>' +
      "</div>" +
      '<div class="fl-comp-wrap"><h3>Comparable Properties (Edit values, SF, or % adjustments)</h3>' +
      '<div class="tablewrap"><table class="fl-comp-table"><thead><tr><th>Comparable</th><th>Appraised Value ($)</th><th>Area (SF)</th><th>Adj (%)</th><th>Reason</th></tr></thead><tbody data-comps></tbody></table></div>' +
      "</div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Compute Median &amp; Audit Trail</button>' +
      '<button type="button" class="button" data-share>Copy Shareable Link</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    var tbody = mount.querySelector("[data-comps]");
    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function renderComps(rows) {
      tbody.innerHTML = rows
        .map(function (r, idx) {
          return (
            '<tr data-comp-row="' +
            idx +
            '">' +
            '<td><input type="text" data-c="label" value="' +
            esc(r[0]) +
            '" /></td>' +
            '<td><input type="number" data-c="val" value="' +
            esc(r[1]) +
            '" step="1000" /></td>' +
            '<td><input type="number" data-c="sf" value="' +
            esc(r[2]) +
            '" step="100" /></td>' +
            '<td><input type="number" data-c="adj" value="' +
            esc(r[3]) +
            '" step="0.5" /></td>' +
            '<td><input type="text" data-c="reason" value="' +
            esc(r[4]) +
            '" /></td>' +
            "</tr>"
          );
        })
        .join("");
    }
    renderComps(defaultComps);

    function collect() {
      var rows = tbody.querySelectorAll("tr");
      var comps = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var val = parseFloat(r.querySelector('[data-c="val"]').value);
        var sf = parseFloat(r.querySelector('[data-c="sf"]').value);
        var adjPct = parseFloat(r.querySelector('[data-c="adj"]').value) || 0;
        var label =
          r.querySelector('[data-c="label"]').value.trim() || "Comp " + (i + 1);
        var reason =
          r.querySelector('[data-c="reason"]').value.trim() ||
          "Market adjustment";
        if (!isFinite(val) || val <= 0) continue;
        var comp = {
          id: "C" + (i + 1),
          label: label,
          county_fips: "201",
          value: val,
          value_basis: "appraised",
          adjustments:
            adjPct !== 0
              ? [
                  {
                    label: "market",
                    kind: "percent",
                    value: adjPct / 100,
                    reason: reason,
                  },
                ]
              : [],
        };
        if (isFinite(sf) && sf > 0) comp.improvement_area_sf = sf;
        comps.push(comp);
      }
      var subject = {
        id: "S",
        label: strVal("subject_label", "Subject Property"),
        county_fips: "201",
        value: numVal("subject_val", 1000000),
        value_basis: "appraised",
      };
      var subSf = numVal("subject_sf", 0);
      if (subSf > 0) subject.improvement_area_sf = subSf;
      return {
        tax_year: 2026,
        subject: subject,
        normalize_by: strVal("normalize_by", "improvement_area_sf"),
        adjustment_combine: "sum",
        comparables: comps,
      };
    }

    mount.querySelectorAll("[data-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = presets[btn.getAttribute("data-preset")];
        if (!p) return;
        mount.querySelector('[data-field="subject_label"]').value = p.label;
        mount.querySelector('[data-field="subject_val"]').value = p.val;
        mount.querySelector('[data-field="subject_sf"]').value = p.sf;
        renderComps(p.comps);
        runCalc(collect());
      });
    });

    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });

    mount.querySelector("[data-share]").addEventListener("click", function () {
      var u =
        location.origin +
        location.pathname +
        "?val=" +
        encodeURIComponent(numVal("subject_val", 0)) +
        "&sf=" +
        encodeURIComponent(numVal("subject_sf", 0)) +
        "&label=" +
        encodeURIComponent(strVal("subject_label", ""));
      if (history && history.replaceState) history.replaceState(null, "", u);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(u).catch(function () {});
      }
      statusEl.textContent = "Scenario link copied!";
    });

    runCalc(collect());
  }

  function buildNerUI() {
    var initArea = qs && qs.get("sf") ? parseFloat(qs.get("sf")) : 15000;
    var initRent = qs && qs.get("rent") ? parseFloat(qs.get("rent")) : 34;
    var initTerm = qs && qs.get("term") ? parseFloat(qs.get("term")) : 120;
    var initFree = qs && qs.get("free") ? parseFloat(qs.get("free")) : 10;
    var initTi = qs && qs.get("ti") ? parseFloat(qs.get("ti")) : 65;
    var initLc = qs && qs.get("lc") ? parseFloat(qs.get("lc")) : 204000;
    var initDisc = qs && qs.get("disc") ? parseFloat(qs.get("disc")) : 8;

    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive Net Effective Rent (NER) Calculator</h2>" +
      '<div class="fl-presets">' +
      '<button type="button" class="fl-chip" data-preset="downtown">Downtown Houston Class-A ($34/SF, $65 TI, 10 mo free)</button>' +
      '<button type="button" class="fl-chip" data-preset="port">Port/Ship Channel Industrial ($9.50/SF NNN, 4 mo free)</button>' +
      "</div>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>Leased Area (SF)<input type="number" data-field="area_sf" value="' +
      esc(initArea) +
      '" step="500" /></label>' +
      '<label>Starting Base Rent ($/SF/yr)<input type="number" data-field="rent" value="' +
      esc(initRent) +
      '" step="0.5" /></label>' +
      '<label>Lease Term (Months)<input type="number" data-field="term" value="' +
      esc(initTerm) +
      '" step="12" /></label>' +
      '<label>Free Rent (Abated Months)<input type="number" data-field="free" value="' +
      esc(initFree) +
      '" step="1" min="0" max="24" /></label>' +
      '<label>TI Allowance ($/SF)<input type="number" data-field="ti" value="' +
      esc(initTi) +
      '" step="5" /></label>' +
      '<label>Leasing Commissions (Total $)<input type="number" data-field="lc" value="' +
      esc(initLc) +
      '" step="5000" /></label>' +
      '<label>Discount Rate (% Annual)<input type="number" data-field="disc" value="' +
      esc(initDisc) +
      '" step="0.25" /></label>' +
      "</div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Compute NER &amp; Audit Trail</button>' +
      '<button type="button" class="button" data-share>Copy Shareable Link</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function collect() {
      var freeCount = Math.max(0, Math.min(36, Math.round(numVal("free", 0))));
      var abated = [];
      for (var i = 1; i <= freeCount; i++) abated.push(i);
      return {
        schedule: {
          commencement_date: "2026-01-01",
          term_months: Math.max(1, Math.round(numVal("term", 120))),
          area_sf: Math.max(1, numVal("area_sf", 10000)),
          starting_rent_psf_annual: Math.max(0.01, numVal("rent", 34)),
          abated_months: abated,
        },
        ti_allowance_psf: Math.max(0, numVal("ti", 0)),
        leasing_commissions: Math.max(0, numVal("lc", 0)),
        discount_rate_annual: Math.max(0, numVal("disc", 8)) / 100,
      };
    }

    var presets = {
      downtown: {
        area_sf: 15000,
        rent: 34,
        term: 120,
        free: 10,
        ti: 65,
        lc: 204000,
        disc: 8,
      },
      port: {
        area_sf: 100000,
        rent: 9.5,
        term: 84,
        free: 4,
        ti: 8,
        lc: 199500,
        disc: 7.5,
      },
    };

    mount.querySelectorAll("[data-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = presets[btn.getAttribute("data-preset")];
        if (!p) return;
        Object.keys(p).forEach(function (k) {
          var el = mount.querySelector('[data-field="' + k + '"]');
          if (el) el.value = p[k];
        });
        runCalc(collect());
      });
    });

    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });

    mount.querySelector("[data-share]").addEventListener("click", function () {
      var u =
        location.origin +
        location.pathname +
        "?sf=" +
        encodeURIComponent(numVal("area_sf", 15000)) +
        "&rent=" +
        encodeURIComponent(numVal("rent", 34)) +
        "&term=" +
        encodeURIComponent(numVal("term", 120)) +
        "&free=" +
        encodeURIComponent(numVal("free", 10)) +
        "&ti=" +
        encodeURIComponent(numVal("ti", 65)) +
        "&lc=" +
        encodeURIComponent(numVal("lc", 0)) +
        "&disc=" +
        encodeURIComponent(numVal("disc", 8));
      if (history && history.replaceState) history.replaceState(null, "", u);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(u).catch(function () {});
      }
      statusEl.textContent = "Scenario link copied!";
    });

    runCalc(collect());
  }

  function buildDirectCapUI() {
    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive Direct Capitalization (Cap Rate) Calculator</h2>" +
      '<div class="fl-presets">' +
      '<button type="button" class="fl-chip" data-preset="industrial">Houston Industrial NNN (6.25% cap)</button>' +
      '<button type="button" class="fl-chip" data-preset="office">Houston Suburban Office (8.25% cap)</button>' +
      "</div>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>Net Operating Income (NOI $/yr)<input type="number" data-field="noi" value="1250000" step="25000" /></label>' +
      '<label>Market Cap Rate (%)<input type="number" data-field="cap" value="6.25" step="0.25" /></label>' +
      '<label>Annual Capital Reserves ($/yr)<input type="number" data-field="reserves" value="25000" step="5000" /></label>' +
      '<label>Lease-Up / CapEx Deduction ($)<input type="number" data-field="deduct" value="0" step="10000" /></label>' +
      "</div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Compute Valuation &amp; Audit Trail</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function collect() {
      return {
        noi: numVal("noi", 1250000),
        cap_rate: numVal("cap", 6.25) / 100,
        capex_reserve_annual: numVal("reserves", 0),
        lease_up_costs: numVal("deduct", 0),
      };
    }

    var presets = {
      industrial: { noi: 1250000, cap: 6.25, reserves: 25000, deduct: 0 },
      office: { noi: 1850000, cap: 8.25, reserves: 75000, deduct: 450000 },
    };

    mount.querySelectorAll("[data-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = presets[btn.getAttribute("data-preset")];
        Object.keys(p).forEach(function (k) {
          mount.querySelector('[data-field="' + k + '"]').value = p[k];
        });
        runCalc(collect());
      });
    });

    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });
    runCalc(collect());
  }

  function buildDebtSizingUI() {
    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive Commercial Debt Sizing Calculator (DSCR / LTV / Debt Yield)</h2>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>Net Operating Income (NOI $/yr)<input type="number" data-field="noi" value="1000000" step="25000" /></label>' +
      '<label>Appraised / Purchase Value ($)<input type="number" data-field="value" value="15000000" step="250000" /></label>' +
      '<label>Interest Rate (% Annual)<input type="number" data-field="rate" value="6.25" step="0.125" /></label>' +
      '<label>Amortization (Years)<input type="number" data-field="amort" value="30" step="5" /></label>' +
      '<label>Minimum DSCR<input type="number" data-field="dscr" value="1.25" step="0.05" /></label>' +
      '<label>Maximum LTV (%)<input type="number" data-field="ltv" value="65" step="5" /></label>' +
      '<label>Minimum Debt Yield (%)<input type="number" data-field="dy" value="9.0" step="0.25" /></label>' +
      "</div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Compute Max Loan &amp; Binding Test</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function collect() {
      return {
        noi: numVal("noi", 1000000),
        value: numVal("value", 15000000),
        rate_annual: numVal("rate", 6.25) / 100,
        amortization_years: numVal("amort", 30),
        min_dscr: numVal("dscr", 1.25),
        max_ltv: numVal("ltv", 65) / 100,
        min_debt_yield: numVal("dy", 9.0) / 100,
      };
    }

    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });
    runCalc(collect());
  }

  function buildTxDeadlineUI() {
    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive Texas Property Tax Protest Deadline Calculator (§41.44 &amp; §1.06)</h2>" +
      '<div class="fl-presets">' +
      '<button type="button" class="fl-chip" data-preset="early">2026 April Notice (May 15 governs)</button>' +
      '<button type="button" class="fl-chip" data-preset="late">2026 May 1 Notice (30-day rule + weekend roll)</button>' +
      '<button type="button" class="fl-chip" data-preset="next">2027 Statutory May 15 (Saturday roll)</button>' +
      "</div>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>Tax Year<select data-field="tax_year"><option value="2026" selected>2026</option><option value="2027">2027</option></select></label>' +
      '<label>HCAD / CAD Notice Delivery Date (Optional)<input type="date" data-field="notice_date" value="2026-04-10" /></label>' +
      "</div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Compute Statutory Filing Deadline</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function collect() {
      var p = { tax_year: parseInt(strVal("tax_year", "2026"), 10) };
      var d = strVal("notice_date", "");
      if (d) p.notice_delivered_date = d;
      return p;
    }

    var presets = {
      early: { tax_year: "2026", notice_date: "2026-04-10" },
      late: { tax_year: "2026", notice_date: "2026-05-01" },
      next: { tax_year: "2027", notice_date: "" },
    };

    mount.querySelectorAll("[data-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = presets[btn.getAttribute("data-preset")];
        mount.querySelector('[data-field="tax_year"]').value = p.tax_year;
        mount.querySelector('[data-field="notice_date"]').value = p.notice_date;
        runCalc(collect());
      });
    });

    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });
    runCalc(collect());
  }

  function buildCamUI() {
    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive CAM Reconciliation &amp; 95% Gross-Up Calculator</h2>" +
      '<div class="fl-presets">' +
      '<button type="button" class="fl-chip" data-preset="office">Houston Class-A Office (80%→95% Gross-Up)</button>' +
      '<button type="button" class="fl-chip" data-preset="retail">Houston Retail NNN (5% Cap)</button>' +
      "</div>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>Tenant Pro-Rata Share (%)<input type="number" data-field="share" value="10" step="0.5" /></label>' +
      '<label>Real Estate Taxes ($)<input type="number" data-field="tax" value="300000" step="5000" /></label>' +
      '<label>Insurance ($)<input type="number" data-field="ins" value="50000" step="1000" /></label>' +
      '<label>Variable Janitorial ($)<input type="number" data-field="jan" value="200000" step="5000" /></label>' +
      '<label>Repairs &amp; Maint. ($)<input type="number" data-field="rm" value="150000" step="5000" /></label>' +
      '<label>Actual Occupancy (%)<input type="number" data-field="occ" value="80" step="1" /></label>' +
      '<label>Gross-Up Target (%)<input type="number" data-field="target" value="95" step="1" /></label>' +
      '<label>Controllable Cap (%/yr)<input type="number" data-field="cap" value="5" step="0.5" /></label>' +
      '<label>Annual Estimates Paid ($/yr)<input type="number" data-field="est" value="60000" step="1000" /></label>' +
      "</div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Reconcile CAM Balance</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function collect() {
      var occ = numVal("occ", 80) / 100;
      var tgt = numVal("target", 95) / 100;
      var capRate = numVal("cap", 5) / 100;
      var payload = {
        year: 2026,
        pro_rata_share: numVal("share", 10) / 100,
        expenses: [
          {
            category: "real estate taxes",
            amount: numVal("tax", 300000),
            controllable: false,
          },
          {
            category: "insurance",
            amount: numVal("ins", 50000),
            controllable: false,
          },
          {
            category: "janitorial",
            amount: numVal("jan", 200000),
            variable: true,
          },
          { category: "repairs & maintenance", amount: numVal("rm", 150000) },
        ],
        estimates_paid: numVal("est", 60000),
      };
      if (tgt > occ && occ > 0) {
        payload.gross_up = { actual_occupancy: occ, target_occupancy: tgt };
      }
      if (capRate > 0) {
        payload.cap = {
          method: "compounding_from_base",
          rate: capRate,
          reference_amount: Math.round(
            (numVal("jan", 200000) + numVal("rm", 150000)) *
              (numVal("share", 10) / 100) *
              0.85,
          ),
          years_elapsed: 3,
        };
      }
      return payload;
    }

    var presets = {
      office: {
        share: 10,
        tax: 300000,
        ins: 50000,
        jan: 200000,
        rm: 150000,
        occ: 80,
        target: 95,
        cap: 5,
        est: 60000,
      },
      retail: {
        share: 18,
        tax: 185000,
        ins: 42000,
        jan: 45000,
        rm: 95000,
        occ: 96,
        target: 95,
        cap: 5,
        est: 64000,
      },
    };
    mount.querySelectorAll("[data-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = presets[btn.getAttribute("data-preset")];
        Object.keys(p).forEach(function (k) {
          var el = mount.querySelector('[data-field="' + k + '"]');
          if (el) el.value = p[k];
        });
        runCalc(collect());
      });
    });
    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });
    runCalc(collect());
  }

  function build1031UI() {
    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive IRC §1031 Exchange Deadlines &amp; Boot Calculator</h2>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>Relinquished Close Date<input type="date" data-field="tdate" value="2026-10-01" /></label>' +
      '<label>Sale Price ($)<input type="number" data-field="sale" value="3000000" step="50000" /></label>' +
      '<label>Selling Expenses ($)<input type="number" data-field="sexp" value="150000" step="5000" /></label>' +
      '<label>Existing Debt Paid Off ($)<input type="number" data-field="odebt" value="1200000" step="25000" /></label>' +
      '<label>Adjusted Tax Basis ($)<input type="number" data-field="basis" value="1000000" step="25000" /></label>' +
      '<label>Replacement Purchase Price ($)<input type="number" data-field="rprice" value="3200000" step="50000" /></label>' +
      '<label>Replacement New Debt ($)<input type="number" data-field="ndebt" value="1400000" step="25000" /></label>' +
      '<label>Cash Taken Out at Sale ($)<input type="number" data-field="cash" value="0" step="5000" /></label>' +
      "</div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Compute §1031 Deadlines &amp; Boot</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function collect() {
      var rprice = numVal("rprice", 3200000);
      return {
        relinquished_transfer_date: strVal("tdate", "2026-10-01"),
        relinquished: {
          sale_price: numVal("sale", 3000000),
          selling_expenses: numVal("sexp", 150000),
          debt_relieved: numVal("odebt", 1200000),
          adjusted_basis: numVal("basis", 1000000),
        },
        cash_received_at_sale: numVal("cash", 0),
        replacement: {
          purchase_price: rprice,
          acquisition_costs: 30000,
          new_debt: numVal("ndebt", 1400000),
        },
        identified_properties: [
          {
            name: "Replacement Asset",
            fair_market_value: rprice,
            received: true,
          },
        ],
      };
    }

    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });
    runCalc(collect());
  }

  function buildWaltUI() {
    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive Weighted Average Lease Term (WALT) Calculator</h2>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>As-Of Valuation Date<input type="date" data-field="asof" value="2026-12-01" /></label>' +
      "</div>" +
      '<div class="tablewrap"><table class="fl-comp-table"><thead><tr><th>Tenant</th><th>Expiration</th><th>Area (SF)</th><th>Annual Rent ($)</th></tr></thead><tbody>' +
      '<tr><td>Tenant A</td><td><input type="date" data-w="exp0" value="2031-12-31" /></td><td><input type="number" data-w="sf0" value="25000" step="500" /></td><td><input type="number" data-w="r0" value="600000" step="5000" /></td></tr>' +
      '<tr><td>Tenant B</td><td><input type="date" data-w="exp1" value="2029-06-30" /></td><td><input type="number" data-w="sf1" value="18000" step="500" /></td><td><input type="number" data-w="r1" value="396000" step="5000" /></td></tr>' +
      '<tr><td>Tenant C</td><td><input type="date" data-w="exp2" value="2028-03-31" /></td><td><input type="number" data-w="sf2" value="12000" step="500" /></td><td><input type="number" data-w="r2" value="228000" step="5000" /></td></tr>' +
      "</tbody></table></div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Compute WALT</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function wv(key, fb) {
      var el = mount.querySelector('[data-w="' + key + '"]');
      return el && el.value ? el.value : fb;
    }
    function collect() {
      var leases = [];
      for (var i = 0; i < 3; i++) {
        var sf = parseFloat(wv("sf" + i, "0"));
        var rent = parseFloat(wv("r" + i, "0"));
        var exp = wv("exp" + i, "");
        if (sf > 0 && exp) {
          leases.push({ expiration_date: exp, area_sf: sf, annual_rent: rent });
        }
      }
      return { as_of: strVal("asof", "2026-12-01"), leases: leases };
    }

    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });
    runCalc(collect());
  }

  function buildDcfUI() {
    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive Commercial Real Estate DCF Pro Forma Calculator</h2>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>Hold Period (Years)<input type="number" data-field="hold" value="5" min="1" max="15" /></label>' +
      '<label>Building Area (SF)<input type="number" data-field="sf" value="50000" step="1000" /></label>' +
      '<label>In-Place Rent ($/SF/yr)<input type="number" data-field="rent" value="24" step="0.5" /></label>' +
      '<label>Market Rent ($/SF/yr)<input type="number" data-field="mrent" value="26" step="0.5" /></label>' +
      '<label>Remaining Term (Months)<input type="number" data-field="rem" value="48" step="6" /></label>' +
      '<label>Operating Expenses ($/SF/yr)<input type="number" data-field="opex" value="8.5" step="0.25" /></label>' +
      '<label>Exit Cap Rate (%)<input type="number" data-field="ecap" value="7.5" step="0.25" /></label>' +
      '<label>Discount Rate (%)<input type="number" data-field="disc" value="9.0" step="0.25" /></label>' +
      "</div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Run DCF Valuation</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function collect() {
      return {
        hold_years: Math.max(1, Math.round(numVal("hold", 5))),
        leases: [
          {
            name: "Primary Commercial Tenant",
            area_sf: numVal("sf", 50000),
            rent_psf_annual: numVal("rent", 24),
            months_remaining: Math.round(numVal("rem", 48)),
            market_rent_psf_annual: numVal("mrent", 26),
          },
        ],
        market_leasing: {
          renewal_probability: 0.7,
          lease_term_months: 60,
          downtime_months: 6,
        },
        operating_expenses_psf_annual: numVal("opex", 8.5),
        exit_cap_rate: numVal("ecap", 7.5) / 100,
        discount_rate: numVal("disc", 9.0) / 100,
      };
    }

    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });
    runCalc(collect());
  }

  function buildWaterfallUI() {
    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive LP / GP Equity Waterfall Calculator</h2>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>Total Equity Invested ($)<input type="number" data-field="eq" value="5000000" step="100000" /></label>' +
      '<label>Annual Operating CF ($/yr)<input type="number" data-field="cf" value="350000" step="10000" /></label>' +
      '<label>Year-5 Sale Proceeds ($)<input type="number" data-field="exit" value="7800000" step="100000" /></label>' +
      '<label>LP Equity Share (%)<input type="number" data-field="lp" value="90" step="1" /></label>' +
      '<label>Preferred Return (%/yr)<input type="number" data-field="pref" value="8" step="0.5" /></label>' +
      '<label>Target Promote / Catch-Up (%)<input type="number" data-field="prom" value="20" step="1" /></label>' +
      "</div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Calculate LP / GP Splits</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function collect() {
      var eq = Math.abs(numVal("eq", 5000000));
      var cf = numVal("cf", 350000);
      var ex = numVal("exit", 7800000);
      var prom = numVal("prom", 20) / 100;
      return {
        cash_flows: [-eq, cf, cf, cf, cf, cf + ex],
        lp_share: numVal("lp", 90) / 100,
        pref: { rate_annual: numVal("pref", 8) / 100 },
        catch_up: { gp_share: 1, target_promote: prom },
        residual_promote: prom,
      };
    }

    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });
    runCalc(collect());
  }

  function buildRenewVsRelocateUI() {
    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive Commercial Lease Renew vs. Relocate Calculator</h2>" +
      "</div>" +
      '<div class="fl-grid">' +
      '<label>Suite Area (SF)<input type="number" data-field="sf" value="15000" step="500" /></label>' +
      '<label>Lease Term (Months)<input type="number" data-field="term" value="60" step="12" /></label>' +
      '<label>Discount Rate (%)<input type="number" data-field="disc" value="8" step="0.5" /></label>' +
      '<label>Renew Rent ($/SF/yr)<input type="number" data-field="rrent" value="24" step="0.5" /></label>' +
      '<label>Renew Free Months<input type="number" data-field="rfree" value="3" min="0" max="12" /></label>' +
      '<label>Renew Net TI Cost ($)<input type="number" data-field="rti" value="75000" step="5000" /></label>' +
      '<label>Relocate Rent ($/SF/yr)<input type="number" data-field="mrent" value="21.5" step="0.5" /></label>' +
      '<label>Relocate Free Months<input type="number" data-field="mfree" value="6" min="0" max="12" /></label>' +
      '<label>Relocate Moving + Net TI ($)<input type="number" data-field="mcost" value="240000" step="10000" /></label>' +
      "</div>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Compare Renew vs. Relocate</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    function freeList(n) {
      var a = [];
      for (var i = 1; i <= Math.min(24, Math.max(0, Math.round(n))); i++)
        a.push(i);
      return a;
    }
    function collect() {
      var sf = numVal("sf", 15000);
      var rrent = numVal("rrent", 24);
      var mcost = numVal("mcost", 240000);
      return {
        horizon_months: Math.max(12, Math.round(numVal("term", 60))),
        discount_rate_annual: numVal("disc", 8) / 100,
        current_rent_monthly: Math.round((sf * rrent) / 12),
        renew: {
          schedule: {
            commencement_date: "2027-01-01",
            area_sf: sf,
            starting_rent_psf_annual: rrent,
            escalation: { type: "percent", rate: 0.03 },
            abated_months: freeList(numVal("rfree", 3)),
          },
          ti_cost: numVal("rti", 75000) + 150000,
          ti_allowance: 150000,
          renewal_fee: 0,
        },
        relocate: {
          schedule: {
            commencement_date: "2027-01-01",
            area_sf: sf,
            starting_rent_psf_annual: numVal("mrent", 21.5),
            escalation: { type: "percent", rate: 0.03 },
            abated_months: freeList(numVal("mfree", 6)),
          },
          buildout_cost: Math.round(mcost * 0.65) + 450000,
          ti_allowance: 450000,
          moving_cost: Math.round(mcost * 0.35),
          downtime_months: 0,
          downtime_cost_monthly: 0,
          overlap_months: 0,
          disruption_cost: 0,
        },
      };
    }

    mount.querySelector("[data-run]").addEventListener("click", function () {
      runCalc(collect());
    });
    runCalc(collect());
  }

  function buildJsonScenarioUI() {
    var initJson = sharedState || exampleInput;
    mount.innerHTML =
      '<div class="fl-tool-head">' +
      "<h2>Interactive Scenario Runner (Edit any input &amp; compute live)</h2>" +
      "</div>" +
      '<label class="fl-json-label">Scenario JSON Input<textarea class="fl-json" data-field="json" rows="10">' +
      esc(JSON.stringify(initJson, null, 2)) +
      "</textarea></label>" +
      '<div class="fl-actions">' +
      '<button type="button" class="button primary" data-run>Run Deterministic Calculation</button>' +
      '<span class="fl-status" data-status></span>' +
      "</div>" +
      '<div class="fl-output" data-output></div>';

    outputEl = mount.querySelector("[data-output]");
    statusEl = mount.querySelector("[data-status]");

    mount.querySelector("[data-run]").addEventListener("click", function () {
      var txt = strVal("json", "{}");
      try {
        runCalc(JSON.parse(txt));
      } catch (e) {
        renderResult({
          error: "JsonError",
          message: "Invalid JSON: " + e.message,
        });
      }
    });
    if (sharedState) runCalc(sharedState);
  }

  if (slug === "texas-unequal-appraisal") buildTxUnequalUI();
  else if (slug === "net-effective-rent") buildNerUI();
  else if (slug === "direct-capitalization") buildDirectCapUI();
  else if (slug === "debt-sizing") buildDebtSizingUI();
  else if (slug === "texas-protest-deadline") buildTxDeadlineUI();
  else if (slug === "cam-reconciliation") buildCamUI();
  else if (slug === "1031-exchange") build1031UI();
  else if (slug === "walt") buildWaltUI();
  else if (slug === "dcf-pro-forma") buildDcfUI();
  else if (slug === "equity-waterfall") buildWaterfallUI();
  else if (slug === "renew-vs-relocate") buildRenewVsRelocateUI();
  else buildJsonScenarioUI();
  if (
    sharedState &&
    (slug === "texas-unequal-appraisal" ||
      slug === "net-effective-rent" ||
      slug === "direct-capitalization" ||
      slug === "debt-sizing" ||
      slug === "texas-protest-deadline" ||
      slug === "cam-reconciliation" ||
      slug === "1031-exchange" ||
      slug === "walt" ||
      slug === "dcf-pro-forma" ||
      slug === "equity-waterfall" ||
      slug === "renew-vs-relocate")
  ) {
    runCalc(sharedState);
  }
})();

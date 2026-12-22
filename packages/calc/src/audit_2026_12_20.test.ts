import assert from "node:assert/strict";
import test from "node:test";

import {
  calculators,
  camReconciliation,
  camReconciliationBatch,
  compareProposals,
  criticalDates,
  dcfProForma,
  debtSizing,
  directCap,
  equityWaterfall,
  exchange1031,
  hotelMetrics,
  irr,
  leaseRemeasurementAsc842,
  leaseVsOwn,
  multifamilyRentRoll,
  npv,
  reconcileDcf,
  renewVsRelocate,
  rentSchedule,
  txProtestDeadline,
  txUnequalAppraisal,
} from "./index.ts";

test("audit H1: compareProposals tenant view does not double-count ti_allowance_psf", () => {
  const res = compareProposals({
    perspective: "tenant",
    discount_rate_annual: 0.08,
    proposals: [
      {
        name: "Tenant Pays Buildout",
        schedule: {
          commencement_date: "2027-01-01",
          term_months: 60,
          area_sf: 10000,
          starting_rent_psf_annual: 30,
        },
        tenant_upfront_costs: 700000,
      },
      {
        name: "Landlord Pays $70/SF TI",
        schedule: {
          commencement_date: "2027-01-01",
          term_months: 60,
          area_sf: 10000,
          starting_rent_psf_annual: 30,
        },
        ti_allowance_psf: 70,
        tenant_upfront_costs: 0,
      },
    ],
  });
  const byName = new Map(res.value.ranking.map((r) => [r.name, r]));
  const deal2 = byName.get("Landlord Pays $70/SF TI")!;
  const deal1 = byName.get("Tenant Pays Buildout")!;
  assert.equal(deal2.metric_psf_annual, 30);
  assert.ok(
    Math.abs(deal1.metric_psf_annual - deal2.metric_psf_annual - 16.92) < 0.05,
  );
});

test("audit M1: irr finds both 0% and 1% roots in [-100, 201, -101] and exact tangential double roots", () => {
  const res = irr({ cash_flows: [-100, 201, -101] });
  assert.equal(res.formula.version, 4);
  assert.deepEqual(res.value.roots, [0, 0.01]);
  assert.equal(res.value.irr_periodic, 0);
  assert.ok(res.warnings.some((w) => w.includes("Multiple IRRs exist")));

  // Dec 21 re-run: exact tangential double root at 10% (-1000 + 2200/1.1 - 1210/1.21 = 0)
  const double10 = irr({ cash_flows: [-1000, 2200, -1210] });
  assert.equal(double10.formula.version, 4);
  assert.deepEqual(double10.value.roots, [0.1]);
  assert.equal(double10.value.irr_periodic, 0.1);

  const doubleNeg20 = irr({ cash_flows: [-1000, 1600, -640] });
  assert.deepEqual(doubleNeg20.value.roots, [-0.2]);

  const offGridDouble = irr({ cash_flows: [-1000000, 2246900, -1262139.9025] });
  assert.deepEqual(offGridDouble.value.roots, [0.12345]);

  assert.throws(() => irr({ cash_flows: [-1000, 2200, -1210.01] }));
});

test("audit M2 & M3: rentSchedule month-end convention and negative escalation warning", () => {
  const cases: [string, number, string][] = [
    ["2026-01-31", 1, "2026-02-28"],
    ["2026-05-31", 1, "2026-06-30"],
    ["2026-03-31", 6, "2026-09-30"],
    ["2026-08-31", 6, "2027-02-28"],
    ["2024-02-29", 12, "2025-02-28"],
  ];
  for (const [start, term, expectedEnd] of cases) {
    const r = rentSchedule({
      commencement_date: start,
      term_months: term,
      area_sf: 1000,
      starting_rent_psf_annual: 24,
    });
    assert.equal(
      r.value.expiration_date,
      expectedEnd,
      `${start} + ${term} months`,
    );
  }
  // Negative fixed_psf driving rent < 0 is rejected
  assert.throws(() =>
    rentSchedule({
      commencement_date: "2026-01-01",
      term_months: 24,
      area_sf: 1000,
      starting_rent_psf_annual: 24,
      escalation: { type: "fixed_psf", amount: -30 },
    }),
  );
  // -50% percentage step-down warns explicitly
  const stepDown = rentSchedule({
    commencement_date: "2026-01-01",
    term_months: 24,
    area_sf: 1000,
    starting_rent_psf_annual: 24,
    escalation: { type: "percent", rate: -0.5 },
  });
  assert.ok(
    stepDown.warnings.some((w) => w.includes("Escalation is negative")),
  );
});

test("audit M4: asc842 warns when a zero-written-down ROU asset re-grows via negative amortization", () => {
  const res = leaseRemeasurementAsc842({
    classification: "operating",
    payments: Array.from({ length: 24 }, (_, i) => ({
      period: i + 1,
      amount: 10000,
    })),
    discount_rate_annual: 0.06,
    periods_per_year: 12,
    discount_rate_updated: true,
    liability_before: 500000,
    rou_asset_before: 100000,
    event: "modification_change_in_payments",
  });
  assert.equal(res.value.new_rou_asset, 0);
  assert.ok(res.value.gain_recognized > 0);
  assert.ok(
    res.warnings.some((w) => w.includes("negative ROU amortization")),
    "expected negative ROU amortization warning",
  );
});

test("audit minor warnings, schema bounds, and late TX protest notices", () => {
  // NPV rate > 1 rejected & sub-cent NPV warned
  assert.throws(() => npv({ cash_flows: [-100, 110], rate: 1.5 }));
  const tinyNpv = npv({ cash_flows: [-1, 1.1001815], rate: 0.1 });
  assert.equal(tinyNpv.value.npv, 0);
  assert.ok(
    tinyNpv.warnings.some((w) => w.includes("smaller than half a cent")),
  );

  // DCF 0.01% exit cap, $1 purchase price, and 200 free-rent months on 84-month lease
  const dcf = dcfProForma({
    hold_years: 5,
    leases: [
      {
        name: "Suite 100",
        area_sf: 10000,
        rent_psf_annual: 30,
        months_remaining: 84,
        free_rent_months_remaining: 200,
        market_rent_psf_annual: 32,
      },
    ],
    market_leasing: {
      renewal_probability: 0.65,
      lease_term_months: 60,
      downtime_months: 6,
    },
    exit_cap_rate: 0.0001,
    discount_rate: 0.08,
    purchase_price: 1,
  });
  assert.ok(dcf.warnings.some((w) => w.includes("exit_cap_rate is 0.01%")));
  assert.ok(dcf.warnings.some((w) => w.includes("purchase_price ($1.00)")));
  assert.ok(
    dcf.warnings.some((w) =>
      w.includes("free_rent_months_remaining exceeds months_remaining"),
    ),
  );

  // Renew vs relocate: 200 overlap/downtime months on 120-month horizon + t = 0 booking disclosure
  const rvr = renewVsRelocate({
    horizon_months: 120,
    discount_rate_annual: 0.08,
    current_rent_monthly: 20000,
    renew: {
      schedule: {
        commencement_date: "2027-01-01",
        area_sf: 10000,
        starting_rent_psf_annual: 30,
      },
    },
    relocate: {
      schedule: {
        commencement_date: "2027-01-01",
        area_sf: 10000,
        starting_rent_psf_annual: 28,
      },
      downtime_months: 200,
      downtime_cost_monthly: 5000,
      overlap_months: 200,
    },
  });
  assert.ok(
    rvr.warnings.some((w) =>
      w.includes("exceeds the 120-month analysis horizon"),
    ),
  );
  assert.ok(
    rvr.steps.some(
      (s) =>
        s.label === "Method" &&
        String(s.value).includes("discounted as incurred"),
    ),
  );

  // Waterfall: distribution before contribution [1000, -1100] warns on borrowing-rate IRR
  const wf = equityWaterfall({
    cash_flows: [1000, -1100],
    lp_share: 0.9,
  });
  assert.ok(wf.warnings.some((w) => w.includes("borrowing-rate root")));

  // CAM: 20x gross-up (5% to 100%)
  const cam = camReconciliation({
    year: 2026,
    pro_rata_share: 0.1,
    expenses: [{ category: "janitorial", amount: 100000, variable: true }],
    gross_up: { actual_occupancy: 0.05, target_occupancy: 1.0 },
  });
  assert.ok(
    cam.warnings.some((w) =>
      w.includes("Gross-up multiplies variable expenses by 20x"),
    ),
  );

  // Lease vs own: underwater sale with normal LTV
  const lvo = leaseVsOwn({
    horizon_years: 5,
    discount_rate_annual: 0.07,
    lease: {
      rent: {
        type: "escalating",
        base_rent_annual: 150000,
        escalation_rate_annual: 0.03,
      },
    },
    own: {
      purchase_price: 5000000,
      loan: { amount: 4000000, rate_annual: 0.07, amortization_years: 0 },
      residual: { type: "value", amount: 1500000 },
    },
  });
  assert.ok(lvo.value.own.net_sale_proceeds < 0);
  assert.ok(
    lvo.warnings.some((w) =>
      w.includes("Net sale proceeds at the horizon are negative"),
    ),
  );

  // Hotel: room revenue with 0 rooms sold & negative GOP
  const hotel = hotelMetrics({
    nights: 30,
    rooms: 100,
    rooms_sold: 0,
    room_revenue: 1000,
    departmental_expenses: 50000,
  });
  assert.ok(hotel.warnings.some((w) => w.includes("while rooms_sold is 0")));
  assert.ok(
    hotel.warnings.some((w) =>
      w.includes("Gross operating profit (GOP) is negative"),
    ),
  );

  // Critical dates: "following" roll pushing notice deadline past expiration
  const cd = criticalDates({
    expiration_date: "2032-01-17",
    business_day_roll: "following",
    renewal_option: { count: 1, term_months: 60, notice_days: 0 },
  });
  assert.ok(
    cd.warnings.some((w) => w.includes("past the expiring term's end")),
  );

  // 1031 exchange: only identified property received after day 180
  const ex = exchange1031({
    relinquished_transfer_date: "2026-01-01",
    relinquished: { sale_price: 1000000 },
    identified_properties: [
      {
        name: "Replacement A",
        fair_market_value: 1100000,
        identified_date: "2026-01-20",
        received: true,
        received_date: "2026-08-15",
      },
    ],
  });
  assert.ok(
    ex.warnings.some((w) =>
      w.includes("No identified replacement property was received in time"),
    ),
  );

  // TX unequal appraisal: whitespace-only adjustment reason rejected
  assert.throws(() =>
    txUnequalAppraisal({
      tax_year: 2026,
      subject: { value: 1000000, value_basis: "appraised" },
      comparables: [
        {
          value: 900000,
          value_basis: "appraised",
          adjustments: [
            { label: "age", kind: "percent", value: 0.05, reason: "   " },
          ],
        },
        { value: 920000, value_basis: "appraised" },
        { value: 940000, value_basis: "appraised" },
      ],
    }),
  );

  // TX protest deadline: late notice in January after tax year accepted with warning
  const tx = txProtestDeadline({
    tax_year: 2026,
    notice_delivered_date: "2027-01-15",
    as_of: "2027-01-20",
  });
  assert.equal(tx.value.deadline, "2027-02-16");
  assert.ok(
    tx.warnings.some((w) => w.includes("late or supplemental §25.19 notice")),
  );

  // Reconcile DCF: combined causes on one line warns when no single pattern matches
  const rd = reconcileDcf({
    dcf: {
      hold_years: 3,
      leases: [
        {
          name: "A",
          area_sf: 10000,
          rent_psf_annual: 20,
          months_remaining: 60,
          market_rent_psf_annual: 22,
        },
      ],
      market_leasing: {
        renewal_probability: 0.5,
        lease_term_months: 60,
        downtime_months: 3,
      },
      exit_cap_rate: 0.07,
      discount_rate: 0.08,
    },
    other: {
      lines: [
        {
          label: "Potential Base Rent",
          values: [200000, 215432.19, 198765.43],
        },
      ],
    },
  });
  assert.ok(
    rd.warnings.some((w) => w.includes("No single-cause hypothesis matched")),
  );

  // Dec 21 re-run: directCap warns on 0.01% cap rate ($10B value) and extreme implied cap rate
  const dc = directCap({
    noi: 1_000_000,
    noi_basis: "stabilized",
    cap_rate: 0.0001,
    price: 1,
  });
  assert.equal(dc.value.stabilized_value, 10_000_000_000);
  assert.ok(dc.warnings.some((w) => w.includes("cap_rate is 0.01%")));
  assert.ok(
    dc.warnings.some((w) => w.includes("price ($1.00) implies a cap rate")),
  );

  // Dec 21 re-run: compareProposals tenant view warns when ti_allowance_psf > 0 is passed
  const cp = compareProposals({
    perspective: "tenant",
    discount_rate_annual: 0.08,
    proposals: [
      {
        name: "Gross Buildout Entered",
        schedule: {
          commencement_date: "2027-01-01",
          term_months: 60,
          area_sf: 10000,
          starting_rent_psf_annual: 30,
        },
        ti_allowance_psf: 50,
        tenant_upfront_costs: 800000,
      },
      {
        name: "Turnkey",
        schedule: {
          commencement_date: "2027-01-01",
          term_months: 60,
          area_sf: 10000,
          starting_rent_psf_annual: 30,
        },
      },
    ],
  });
  assert.ok(
    cp.warnings.some((w) =>
      w.includes("ti_allowance_psf applies to the landlord perspective only"),
    ),
  );
});

test("audit 2026-12-21 findings 1-9 & smaller items 1-12: FASB Ex 18 partial termination, holdover concessions, guardrails", () => {
  // Finding 1: FASB ASC 842-10-55 Example 18 Case A (liability_proportionate) & Case B (space_proportionate)
  const ex18Payments = [
    { period: 1, amount: 68000 },
    { period: 2, amount: 71400 },
    { period: 3, amount: 74970 },
    { period: 4, amount: 78718.5 },
    { period: 5, amount: 82654.43 },
  ];
  const ex18A = leaseRemeasurementAsc842({
    classification: "operating",
    periods_per_year: 1,
    discount_rate_annual: 0.07,
    discount_rate_updated: true,
    liability_before: 590767,
    rou_asset_before: 514436,
    event: "modification_partial_termination",
    partial_termination: { method: "liability_proportionate" },
    payments: ex18Payments,
  });
  assert.equal(ex18A.formula.id, "calc.lease_remeasurement_asc842");
  assert.equal(ex18A.formula.version, 4);
  assert.equal(ex18A.value.new_lease_liability, 306098.21);
  assert.equal(ex18A.value.new_rou_asset, 266548.3);
  assert.equal(ex18A.value.gain_recognized, 36781.09);

  const ex18B = leaseRemeasurementAsc842({
    classification: "operating",
    periods_per_year: 1,
    discount_rate_annual: 0.07,
    discount_rate_updated: true,
    liability_before: 590767,
    rou_asset_before: 514436,
    event: "modification_partial_termination",
    partial_termination: {
      method: "space_proportionate",
      space_reduction_share: 0.5,
    },
    payments: ex18Payments,
  });
  assert.equal(ex18B.value.new_rou_asset, 267932.71);
  assert.equal(ex18B.value.gain_recognized, 38165.5);

  const chgWarn = leaseRemeasurementAsc842({
    classification: "operating",
    periods_per_year: 1,
    discount_rate_annual: 0.07,
    discount_rate_updated: true,
    liability_before: 590767,
    rou_asset_before: 514436,
    event: "modification_change_in_payments",
    payments: ex18Payments,
  });
  assert.ok(
    chgWarn.warnings.some((w) =>
      w.includes("modification_partial_termination"),
    ),
  );

  // Finding 2 & Smaller Item #7: Multifamily expired concession on MTM holdover + future lease_start
  const mf = multifamilyRentRoll({
    as_of: "2026-12-01",
    units: [
      {
        unit_id: "101",
        unit_type: "1x1",
        bedrooms: 1,
        sf: 750,
        status: "occupied",
        market_rent: 2000,
        lease_rent: 1900,
        lease_start: "2025-06-01",
        lease_end: "2026-05-31",
        concession: { type: "months_free", months: 2 },
      },
      {
        unit_id: "202",
        unit_type: "1x1",
        bedrooms: 1,
        sf: 750,
        status: "occupied",
        market_rent: 2000,
        lease_rent: 2000,
        lease_start: "2027-02-01",
        lease_end: "2028-01-31",
      },
    ],
  });
  assert.equal(mf.formula.id, "calc.multifamily_rent_roll");
  assert.equal(mf.formula.version, 3);
  assert.ok("concessions_monthly" in mf.value);
  assert.equal(mf.value.concessions_monthly, 0);
  assert.equal(mf.value.effective_rent_income_monthly, 3900);
  assert.ok(
    mf.warnings.some(
      (w) => w.includes("prior-term concession") && w.includes("101"),
    ),
  );
  assert.ok(
    mf.warnings.some((w) => w.includes("after as_of") && w.includes("202")),
  );

  // Finding 3 & Smaller Item #3: Lease vs own omitted owner costs + after-tax upfront_costs warning
  const lvoOmitted = leaseVsOwn({
    horizon_years: 10,
    discount_rate_annual: 0.07,
    lease: {
      rent: {
        type: "escalating",
        base_rent_annual: 240000,
        escalation_rate_annual: 0.03,
      },
      upfront_costs: 40000,
    },
    own: {
      purchase_price: 3000000,
      residual: { type: "value", amount: 3500000 },
      tax: { marginal_tax_rate: 0.25 },
    },
  });
  assert.equal(lvoOmitted.formula.id, "calc.lease_vs_own");
  assert.equal(lvoOmitted.formula.version, 4);
  assert.ok(
    lvoOmitted.warnings.some((w) =>
      w.includes("No ownership operating costs were entered"),
    ),
  );
  assert.ok(
    lvoOmitted.warnings.some((w) => w.includes("upfront_costs_tax_deductible")),
  );

  // Explicit 0s suppress the missing-owner-costs warning
  const lvoExplicitZero = leaseVsOwn({
    horizon_years: 5,
    discount_rate_annual: 0.07,
    lease: { rent: { type: "escalating", base_rent_annual: 100000 } },
    own: {
      purchase_price: 1500000,
      operating_expenses_annual: 0,
      property_taxes_annual: 0,
      insurance_annual: 0,
      capex_reserve_annual: 0,
      residual: { type: "value", amount: 1500000 },
    },
  });
  assert.ok(
    !lvoExplicitZero.warnings.some((w) =>
      w.includes("No ownership operating costs were entered"),
    ),
  );

  // Finding 4 & Smaller Items #1, #8: DCF gross lease $0 opex warning + vacancy+credit >= 100% rejected
  const dcfGrossZero = dcfProForma({
    hold_years: 5,
    leases: [
      {
        name: "Suite 100",
        area_sf: 10000,
        rent_psf_annual: 35,
        months_remaining: 60,
        market_rent_psf_annual: 38,
        recovery: "gross",
      },
    ],
    market_leasing: {
      renewal_probability: 0.7,
      lease_term_months: 60,
      downtime_months: 6,
    },
    general_vacancy_rate: 0.4,
    credit_loss_rate: 0.2,
    exit_cap_rate: 0.07,
    discount_rate: 0.08,
  });
  assert.equal(dcfGrossZero.formula.id, "calc.dcf_pro_forma");
  assert.equal(dcfGrossZero.formula.version, 3);
  assert.ok(
    dcfGrossZero.warnings.some((w) =>
      w.includes("uses gross recovery (landlord pays operating expenses)"),
    ),
  );
  assert.ok(
    dcfGrossZero.warnings.some((w) =>
      w.includes("deducting over half of gross revenue"),
    ),
  );
  assert.throws(
    () =>
      dcfProForma({
        hold_years: 5,
        leases: [
          {
            name: "Suite 100",
            area_sf: 10000,
            rent_psf_annual: 35,
            months_remaining: 60,
            market_rent_psf_annual: 38,
          },
        ],
        market_leasing: {
          renewal_probability: 0.7,
          lease_term_months: 60,
          downtime_months: 6,
        },
        general_vacancy_rate: 0.8,
        credit_loss_rate: 0.4,
        exit_cap_rate: 0.07,
        discount_rate: 0.08,
      }),
    /general_vacancy_rate \+ credit_loss_rate/,
  );

  // Findings 5, 6, 7, 8, 9: verbatim reproduction inputs from calculator-findings-and-recommendations.md
  // Finding 5 (single + batch): $171,000 billed on $100,000 cost with 90% share at 50% actual occupancy
  const f5Single = camReconciliation({
    year: 2026,
    pro_rata_share: 0.9,
    expenses: [
      {
        category: "janitorial",
        amount: 100000,
        variable: true,
        controllable: true,
      },
    ],
    gross_up: { actual_occupancy: 0.5, target_occupancy: 0.95 },
  });
  assert.equal(f5Single.value.tenant_charge, 171000);
  assert.ok(f5Single.warnings.some((w) => w.includes("actual_occupancy")));
  assert.ok(
    f5Single.warnings.some((w) =>
      w.includes("exceeds 100% of actual building recoverable expenses"),
    ),
  );

  const f5Batch = camReconciliationBatch({
    year: 2026,
    expenses: [
      {
        category: "janitorial",
        amount: 100000,
        variable: true,
        controllable: true,
      },
    ],
    gross_up: { actual_occupancy: 0.5, target_occupancy: 0.95 },
    tenants: [{ name: "T1", pro_rata_share: 0.9 }],
  });
  assert.ok(f5Batch.warnings.some((w) => w.includes("actual_occupancy")));
  assert.ok(f5Batch.warnings.some((w) => w.includes("over-recovery")));

  // Finding 6: names all three commonly non-recoverable lines without flagging janitorial or real estate taxes
  const f6 = camReconciliation({
    year: 2026,
    pro_rata_share: 0.1,
    expenses: [
      {
        category: "Roof replacement (capital)",
        amount: 500000,
        controllable: false,
      },
      { category: "Leasing commissions", amount: 90000, controllable: false },
      { category: "Landlord income tax", amount: 80000, controllable: false },
      { category: "janitorial", amount: 100000, controllable: true },
    ],
  });
  assert.equal(f6.value.tenant_charge, 77000);
  assert.ok(
    f6.warnings.some(
      (w) =>
        w.includes("Roof replacement (capital)") &&
        w.includes("Leasing commissions") &&
        w.includes("Landlord income tax") &&
        !w.includes("janitorial"),
    ),
  );

  // Finding 7: building-level cap reference (300000) warns; tenant-level reference (30000) returns $31,500 without that warning
  const f7Warn = camReconciliation({
    year: 2026,
    pro_rata_share: 0.1,
    expenses: [{ category: "janitorial", amount: 400000, controllable: true }],
    cap: { method: "year_over_year", rate: 0.05, reference_amount: 300000 },
  });
  assert.ok(f7Warn.warnings.some((w) => w.includes("cap.reference_amount")));
  const f7Clean = camReconciliation({
    year: 2026,
    pro_rata_share: 0.1,
    expenses: [{ category: "janitorial", amount: 400000, controllable: true }],
    cap: { method: "year_over_year", rate: 0.05, reference_amount: 30000 },
  });
  assert.equal(f7Clean.value.tenant_charge, 31500);
  assert.ok(!f7Clean.warnings.some((w) => w.includes("cap.reference_amount")));

  // Finding 8: base year + excluded_categories warns in batch (and single)
  const camBatchBaseYear = camReconciliationBatch({
    year: 2026,
    expenses: [
      { category: "janitorial", amount: 356000, controllable: true },
      { category: "repairs", amount: 250000, controllable: true },
      { category: "taxes", amount: 450000, controllable: false },
    ],
    tenants: [
      {
        name: "B",
        pro_rata_share: 0.5,
        structure: { type: "base_year", base_year_expenses: 900000 },
        excluded_categories: ["repairs"],
      },
    ],
  });
  assert.ok(
    camBatchBaseYear.warnings.some(
      (w) => w.includes("B") && w.includes("base_year_expenses"),
    ),
  );

  // Finding 9: Debt sizing warns on min_dscr < 1.0 (verbatim input without value/max_ltv)
  const debtSubOne = debtSizing({
    noi: 1000000,
    rate_annual: 0.065,
    amortization_years: 30,
    min_dscr: 0.9,
  });
  assert.ok(debtSubOne.warnings.some((w) => w.includes("below 1.00x")));

  // Smaller Items #4, #5, #6, #9, #11, #12
  const rentLow = rentSchedule({
    commencement_date: "2027-01-01",
    term_months: 12,
    area_sf: 1000,
    starting_rent_psf_annual: 2.5,
  });
  assert.ok(
    rentLow.warnings.some((w) =>
      w.includes("multiply a monthly $/SF quote by 12"),
    ),
  );
  const rentRoundStep = rentSchedule({
    commencement_date: "2027-01-01",
    term_months: 36,
    area_sf: 1000,
    starting_rent_psf_annual: 10,
  });
  assert.equal(rentRoundStep.value.total_scheduled_rent, 29999.88);
  assert.ok(
    rentRoundStep.steps.some(
      (s) =>
        s.label === "Monthly rent" &&
        (s.formula ?? "").includes("rounded to cents"),
    ),
  );

  const hotelOutlier = hotelMetrics({
    nights: 30,
    rooms: 100,
    rooms_sold: 100,
    room_revenue: 500000,
  });
  assert.ok(hotelOutlier.warnings.some((w) => w.includes("Occupancy is")));
  assert.ok(hotelOutlier.warnings.some((w) => w.includes("ADR is $5,000.00")));
  assert.ok(calculators.hotel_metrics.description.includes("12th"));

  const cdExpired = criticalDates({
    as_of: "2026-12-21",
    commencement_date: "2021-01-01",
    expiration_date: "2025-12-31",
    renewal_option: { count: 1, term_months: 60, notice_days: 180 },
  });
  assert.ok(
    cdExpired.warnings.some((w) => w.includes("the current term has expired")),
  );

  const txPre2024 = txUnequalAppraisal({
    tax_year: 2023,
    subject: {
      id: "SUBJ-1",
      value: 2000000,
      value_basis: "appraised",
      circuit_breaker_23_231: true,
    },
    comparables: [
      { id: "C1", value: 1500000, value_basis: "appraised" },
      { id: "C2", value: 1600000, value_basis: "appraised" },
      { id: "C3", value: 1700000, value_basis: "appraised" },
    ],
  });
  assert.ok(
    txPre2024.warnings.some((w) => w.includes("took effect January 1, 2024")),
  );
  assert.throws(
    () =>
      txUnequalAppraisal({
        tax_year: 2026,
        subject: { id: "S", value: 1000000, value_basis: "appraised" },
        comparables: [
          {
            id: "C1",
            value: 900000,
            value_basis: "appraised",
            adjustments: [
              { label: "age", kind: "percent", value: 4.1, reason: "newer" },
            ],
          },
          { id: "C2", value: 900000, value_basis: "appraised" },
          { id: "C3", value: 900000, value_basis: "appraised" },
        ],
      }),
    /pass 0\.041 for 4\.1%/,
  );
});

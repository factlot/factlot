import assert from "node:assert/strict";
import test from "node:test";

import {
  CalcInputError,
  amortizationSchedule,
  camReconciliationBatch,
  capexRecovery,
  compareProposals,
  dcfProForma,
  debtSizing,
  exchange1031,
  leaseRemeasurementAsc842,
  leaseVsOwn,
  multifamilyRentRoll,
  netEffectiveRent,
  npv,
  prepaymentAndDefeasance,
  reconcileCam,
  renewVsRelocate,
  txProtestDeadline,
} from "./index.ts";

test("Finding C: calc_exchange_1031 computes deadlines without relinquished sale_price when only deadlines are wanted", () => {
  const r = exchange1031({
    relinquished_transfer_date: "2026-11-20",
    tax_return_due_date: "2027-04-15",
  });
  assert.equal(r.formula.id, "calc.exchange_1031");
  assert.equal(r.formula.version, 4);
  assert.equal(r.value.deadlines.identification_deadline, "2027-01-04");
  assert.equal(r.value.deadlines.exchange_deadline, "2027-04-15");
  assert.equal(
    r.value.deadlines.exchange_deadline_basis,
    "tax_return_due_date",
  );
  assert.equal(r.value.deadlines.day_180, "2027-05-19");
  assert.equal(r.value.identification, null);
  assert.equal(r.value.exchange, null);

  // Requiring relinquished when replacement, identified_properties, or cash_received_at_sale > 0 is given
  assert.throws(
    () =>
      exchange1031({
        relinquished_transfer_date: "2026-11-20",
        replacement: { purchase_price: 500_000 },
      }),
    CalcInputError,
  );
  assert.throws(
    () =>
      exchange1031({
        relinquished_transfer_date: "2026-11-20",
        identified_properties: [
          { name: "Target A", fair_market_value: 500_000 },
        ],
      }),
    CalcInputError,
  );
  assert.throws(
    () =>
      exchange1031({
        relinquished_transfer_date: "2026-11-20",
        cash_received_at_sale: 25_000,
      }),
    CalcInputError,
  );
});

test("Finding D: calc_exchange_1031 warns when identification or exchange deadlines have passed as of as_of", () => {
  const bothPassed = exchange1031({
    relinquished_transfer_date: "2026-03-02",
    relinquished: {
      sale_price: 800_000,
      debt_relieved: 150_000,
      adjusted_basis: 500_000,
    },
    cash_received_at_sale: 50_000,
    replacement: { purchase_price: 600_000, new_debt: 0 },
    as_of: "2026-12-23",
  });
  assert.equal(
    bothPassed.value.deadlines.days_to_identification_deadline,
    -251,
  );
  assert.equal(bothPassed.value.deadlines.days_to_exchange_deadline, -116);
  assert.ok(
    bothPassed.warnings.some(
      (w) =>
        w.includes("Both statutory deadlines have passed as of 2026-12-23") &&
        w.includes("251 day(s) ago") &&
        w.includes("116 day(s) ago"),
    ),
    `Expected missed-deadlines warning, got: ${JSON.stringify(bothPassed.warnings)}`,
  );

  const idOnlyPassed = exchange1031({
    relinquished_transfer_date: "2026-10-01",
    as_of: "2026-12-23",
  });
  assert.ok(
    (idOnlyPassed.value.deadlines.days_to_identification_deadline ?? 0) < 0,
  );
  assert.ok((idOnlyPassed.value.deadlines.days_to_exchange_deadline ?? 0) > 0);
  assert.ok(
    idOnlyPassed.warnings.some((w) =>
      w.includes("The 45-day identification deadline (2026-11-15) passed"),
    ),
  );
});

test("Finding E: apartment 6 weeks free on $1,500/mo 12-month lease yields $1,326.92/mo via calc_multifamily_rent_roll", () => {
  const r = multifamilyRentRoll({
    lease: {
      lease_rent: 1_500,
      lease_term_months: 12,
      concession: { type: "weeks_free", weeks: 6 },
    },
  });
  assert.equal(r.value.mode, "single_lease");
  if (r.value.mode === "single_lease") {
    assert.equal(r.value.effective_monthly_rent, 1326.92);
  }
});

test("Finding F: rules_tx_property_tax_protest_deadline warns about §41.44(c) when status is passed and notice_delivered_date is omitted", () => {
  const r = txProtestDeadline({ tax_year: 2026, as_of: "2026-12-23" });
  assert.equal(r.value.status, "passed");
  assert.ok(
    r.warnings.some((w) => w.includes("§41.44(c)")),
    `Expected §41.44(c) warning, got: ${JSON.stringify(r.warnings)}`,
  );

  // When notice_delivered_date is known, no missing-notice warning is emitted
  const withNotice = txProtestDeadline({
    tax_year: 2026,
    notice_delivered_date: "2026-04-10",
    as_of: "2026-12-23",
  });
  assert.equal(withNotice.value.status, "passed");
  assert.equal(withNotice.warnings.length, 0);
});

test("Finding G: high-rate decimal-slip warnings fire on 65% loan rates and 100% discount rates", () => {
  const debt = debtSizing({
    noi: 1_000_000,
    rate_annual: 0.65,
    amortization_years: 30,
    min_dscr: 1.25,
  });
  assert.ok(
    debt.warnings.some(
      (w) =>
        w.includes("rate_annual is 65% (0.65)") && w.includes("6.5% = 0.065"),
    ),
    `Expected rate_annual decimal-slip warning, got: ${JSON.stringify(debt.warnings)}`,
  );

  const normalDebt = debtSizing({
    noi: 1_000_000,
    rate_annual: 0.065,
    amortization_years: 30,
    min_dscr: 1.25,
  });
  assert.ok(!normalDebt.warnings.some((w) => w.includes("decimal-point slip")));

  const npv100 = npv({ cash_flows: [-1_000, 600, 600], rate: 1.0 });
  assert.ok(
    npv100.warnings.some(
      (w) => w.includes("rate is 100% (1)") && w.includes("10% = 0.1"),
    ),
  );

  const amortHigh = amortizationSchedule({
    principal: 1_000_000,
    rate_annual: 0.55,
    term_months: 60,
    amortization_months: 360,
  });
  assert.ok(amortHigh.warnings.some((w) => w.includes("rate_annual is 55%")));

  const prepayHigh = prepaymentAndDefeasance({
    balance: 1_000_000,
    note_rate_annual: 0.55,
    remaining_term_months: 60,
    amortization_months: 300,
    prepayment: { type: "fixed_pct", pct: 0.02 },
  });
  assert.ok(
    prepayHigh.warnings.some((w) => w.includes("note_rate_annual is 55%")),
  );

  const capexHigh = capexRecovery({
    cost: 120_000,
    amortization_years: 10,
    interest_rate_annual: 0.45,
  });
  assert.ok(
    capexHigh.warnings.some((w) => w.includes("interest_rate_annual is 45%")),
  );

  const nerHigh = netEffectiveRent({
    schedule: {
      commencement_date: "2026-01-01",
      term_months: 60,
      area_sf: 5_000,
      starting_rent_psf_annual: 30,
    },
    discount_rate_annual: 0.8,
  });
  assert.ok(
    nerHigh.warnings.some((w) => w.includes("discount_rate_annual is 80%")),
  );

  const propHigh = compareProposals({
    discount_rate_annual: 0.75,
    proposals: [
      {
        name: "A",
        schedule: {
          commencement_date: "2026-01-01",
          term_months: 60,
          area_sf: 5_000,
          starting_rent_psf_annual: 30,
        },
      },
      {
        name: "B",
        schedule: {
          commencement_date: "2026-01-01",
          term_months: 60,
          area_sf: 5_000,
          starting_rent_psf_annual: 32,
        },
      },
    ],
  });
  assert.ok(
    propHigh.warnings.some((w) => w.includes("discount_rate_annual is 75%")),
  );

  const lvoHigh = leaseVsOwn({
    horizon_years: 5,
    discount_rate_annual: 0.6,
    lease: { rent: { type: "escalating", base_rent_annual: 100_000 } },
    own: {
      purchase_price: 1_200_000,
      operating_expenses_annual: 20_000,
      residual: { type: "value", amount: 1_200_000 },
      loan: { amount: 800_000, rate_annual: 0.65, amortization_years: 25 },
    },
  });
  assert.ok(
    lvoHigh.warnings.some((w) => w.includes("discount_rate_annual is 60%")),
  );
  assert.ok(
    lvoHigh.warnings.some((w) => w.includes("own.loan.rate_annual is 65%")),
  );

  const rvrHigh = renewVsRelocate({
    horizon_months: 60,
    discount_rate_annual: 0.7,
    renew: {
      schedule: {
        commencement_date: "2026-01-01",
        area_sf: 5_000,
        starting_rent_psf_annual: 30,
      },
    },
    relocate: {
      schedule: {
        commencement_date: "2026-01-01",
        area_sf: 5_000,
        starting_rent_psf_annual: 28,
      },
    },
  });
  assert.ok(
    rvrHigh.warnings.some((w) => w.includes("discount_rate_annual is 70%")),
  );

  const dcfHigh = dcfProForma({
    hold_years: 5,
    leases: [
      {
        name: "A",
        area_sf: 10_000,
        rent_psf_annual: 25,
        months_remaining: 60,
        recovery: "nnn",
        market_rent_psf_annual: 25,
      },
    ],
    market_leasing: {
      renewal_probability: 0.7,
      lease_term_months: 60,
      downtime_months: 4,
    },
    exit_cap_rate: 0.07,
    discount_rate: 0.9,
  });
  assert.ok(dcfHigh.warnings.some((w) => w.includes("discount_rate is 90%")));

  const ascHigh = leaseRemeasurementAsc842({
    classification: "operating",
    payments: [{ period: 1, amount: 10_000 }],
    discount_rate_annual: 0.6,
    periods_per_year: 1,
    discount_rate_updated: true,
    liability_before: 9_000,
    rou_asset_before: 9_000,
    event: "modification_extend_term",
  });
  assert.ok(
    ascHigh.warnings.some((w) => w.includes("discount_rate_annual is 60%")),
  );
});

test("Smaller Items 1–4: capex first_year_recoverable ($21,600 vs $12,000), CAM 90% share warning, Yardi excluded-line tie-out, and Fannie Mae annual yield maintenance", () => {
  // 1. Capital recovery: $120,000 over 10 yrs at 8% straight-line
  const capex = capexRecovery({
    cost: 120_000,
    amortization_years: 10,
    interest_rate_annual: 0.08,
    method: "straight_line",
  });
  assert.equal(capex.formula.version, 3);
  assert.equal(capex.value.annual_payment, 12_000);
  assert.equal(
    capex.value.annual_payment_basis,
    "annual_principal_before_interest",
  );
  assert.equal(capex.value.first_year_amortization, 21_600);
  assert.equal(capex.value.first_year_recoverable, 21_600);

  // 2. CAM batch: 90% total pro rata share warns; 100% does not
  const batch90 = camReconciliationBatch({
    year: 2026,
    expenses: [{ category: "janitorial", amount: 100_000, controllable: true }],
    tenants: [
      { name: "Suite A", pro_rata_share: 0.5 },
      { name: "Suite B", pro_rata_share: 0.4 },
    ],
  });
  assert.equal(batch90.formula.version, 2);
  assert.ok(
    batch90.warnings.some(
      (w) => w.includes("sum to 90%") && w.includes("10% unallocated"),
    ),
  );

  const batch100 = camReconciliationBatch({
    year: 2026,
    expenses: [{ category: "janitorial", amount: 100_000, controllable: true }],
    tenants: [
      { name: "Suite A", pro_rata_share: 0.6 },
      { name: "Suite B", pro_rata_share: 0.4 },
    ],
  });
  assert.ok(!batch100.warnings.some((w) => w.includes("unallocated")));

  // 3. CAM tie-out with Yardi: $22,500 difference caused by an excluded $45,000 expense line at 50% share
  const tieOut = reconcileCam({
    cam: {
      year: 2026,
      expenses: [
        { category: "Janitorial", amount: 100_000, controllable: true },
        { category: "Taxes", amount: 200_000, controllable: false },
        {
          category: "Asset management fee",
          amount: 45_000,
          controllable: true,
        },
      ],
      tenants: [{ name: "Anchor Tenant", pro_rata_share: 0.5 }],
    },
    other: {
      system: "Yardi Voyager",
      pool: "CAM",
      tenants: [
        {
          tenant: "Anchor Tenant",
          pro_rata_share: 0.5,
          billed_amount: 150_000,
        },
      ],
    },
  });
  assert.equal(tieOut.formula.version, 4);
  assert.equal(tieOut.value.total_billed.difference, 22_500);
  const causes = tieOut.value.tenants[0]?.likely_causes ?? [];
  assert.ok(
    causes.some(
      (c) =>
        c.cause === "excluded_expense_category" &&
        c.hypothesis.includes('"Asset management fee" ($45,000.00) excluded'),
    ),
    `Expected excluded_expense_category naming Asset management fee, got: ${JSON.stringify(causes)}`,
  );

  // 4. Fannie Mae published annual yield maintenance method
  // Balance $10,000,000, note rate 5.50%, Treasury 4.00%, 60 months (5 years):
  // PV factor = (1 - 1.04^-5) / 0.04 = 4.45182233...
  // YM = 10,000,000 * (0.055 - 0.04) * 4.45182233... = $667,773.35
  const fannie = prepaymentAndDefeasance({
    balance: 10_000_000,
    note_rate_annual: 0.055,
    remaining_term_months: 60,
    amortization_months: 300,
    prepayment: {
      type: "yield_maintenance",
      treasury_rate_annual: 0.04,
      basis: "fannie_mae_annual",
    },
  });
  assert.equal(fannie.formula.version, 4);
  assert.equal(fannie.value.detail.basis, "fannie_mae_annual");
  assert.equal(fannie.value.detail.present_value_factor, 4.45182233);
  assert.equal(fannie.value.prepayment_premium, 667_773.35);
  assert.equal(fannie.value.total_payoff, 10_667_773.35);
});

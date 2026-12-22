import assert from "node:assert/strict";
import test from "node:test";

import {
  camReconciliation,
  compareProposals,
  criticalDates,
  dcfProForma,
  directCap,
  equityWaterfall,
  exchange1031,
  hotelMetrics,
  irr,
  leaseRemeasurementAsc842,
  leaseVsOwn,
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
  assert.ok(rvr.warnings.some((w) => w.includes("booked at t = 0")));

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

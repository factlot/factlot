"""Regression tests for the 2026-12-20 calculator gold-standard and edge-case audit."""

import unittest

from factlot.calc import (
    cam_reconciliation,
    cam_reconciliation_batch,
    compare_proposals,
    critical_dates,
    dcf_pro_forma,
    debt_sizing,
    direct_cap,
    equity_waterfall,
    exchange_1031,
    hotel_metrics,
    irr,
    lease_remeasurement_asc842,
    lease_vs_own,
    multifamily_rent_roll,
    npv,
    reconcile_dcf,
    renew_vs_relocate,
    rent_schedule,
    tx_unequal_appraisal,
)
from factlot import CalcInputError
from factlot.rules import tx_property_tax_protest_deadline


class Audit20261220Tests(unittest.TestCase):
    def test_h1_compare_proposals_tenant_ti_not_double_counted(self):
        res = compare_proposals({
            "perspective": "tenant",
            "discount_rate_annual": 0.08,
            "proposals": [
                {
                    "name": "Tenant Pays Buildout",
                    "schedule": {
                        "commencement_date": "2027-01-01",
                        "term_months": 60,
                        "area_sf": 10000,
                        "starting_rent_psf_annual": 30,
                    },
                    "tenant_upfront_costs": 700000,
                },
                {
                    "name": "Landlord Pays $70/SF TI",
                    "schedule": {
                        "commencement_date": "2027-01-01",
                        "term_months": 60,
                        "area_sf": 10000,
                        "starting_rent_psf_annual": 30,
                    },
                    "ti_allowance_psf": 70,
                    "tenant_upfront_costs": 0,
                },
            ],
        })
        by_name = {r["name"]: r for r in res["value"]["ranking"]}
        self.assertEqual(by_name["Landlord Pays $70/SF TI"]["metric_psf_annual"], 30)
        self.assertLess(
            abs(by_name["Tenant Pays Buildout"]["metric_psf_annual"] - by_name["Landlord Pays $70/SF TI"]["metric_psf_annual"] - 16.92),
            0.05,
        )

    def test_m1_irr_finds_close_roots(self):
        res = irr({"cash_flows": [-100, 201, -101]})
        self.assertEqual(res["formula"]["version"], 4)
        self.assertEqual(res["value"]["roots"], [0, 0.01])
        self.assertEqual(res["value"]["irr_periodic"], 0)
        self.assertTrue(any("Multiple IRRs exist" in w for w in res["warnings"]))

        sub_10bp = irr({"cash_flows": [-100000000, 200100000, -100100016]})
        self.assertEqual(sub_10bp["value"]["roots"], [0.0002, 0.0008])

        double_10 = irr({"cash_flows": [-1000, 2200, -1210]})
        self.assertEqual(double_10["formula"]["version"], 4)
        self.assertEqual(double_10["value"]["roots"], [0.1])
        self.assertEqual(double_10["value"]["irr_periodic"], 0.1)

        double_neg20 = irr({"cash_flows": [-1000, 1600, -640]})
        self.assertEqual(double_neg20["value"]["roots"], [-0.2])

        off_grid_double = irr({"cash_flows": [-1000000, 2246900, -1262139.9025]})
        self.assertEqual(off_grid_double["value"]["roots"], [0.12345])

        with self.assertRaises(CalcInputError):
            irr({"cash_flows": [-1000, 2200, -1210.01]})

    def test_m2_and_m3_rent_schedule_month_end_and_negative_escalation(self):
        cases = [
            ("2026-01-31", 1, "2026-02-28"),
            ("2026-05-31", 1, "2026-06-30"),
            ("2026-03-31", 6, "2026-09-30"),
            ("2026-08-31", 6, "2027-02-28"),
            ("2024-02-29", 12, "2025-02-28"),
        ]
        for start, term, expected_end in cases:
            r = rent_schedule({
                "commencement_date": start,
                "term_months": term,
                "area_sf": 1000,
                "starting_rent_psf_annual": 24,
            })
            self.assertEqual(r["value"]["expiration_date"], expected_end, f"{start} + {term} months")

        with self.assertRaises(CalcInputError):
            rent_schedule({
                "commencement_date": "2026-01-01",
                "term_months": 24,
                "area_sf": 1000,
                "starting_rent_psf_annual": 24,
                "escalation": {"type": "fixed_psf", "amount": -30},
            })

        step_down = rent_schedule({
            "commencement_date": "2026-01-01",
            "term_months": 24,
            "area_sf": 1000,
            "starting_rent_psf_annual": 24,
            "escalation": {"type": "percent", "rate": -0.5},
        })
        self.assertTrue(any("Escalation is negative" in w for w in step_down["warnings"]))

    def test_m4_asc842_zero_rou_regrowth_warning(self):
        res = lease_remeasurement_asc842({
            "classification": "operating",
            "payments": [{"period": i + 1, "amount": 10000} for i in range(24)],
            "discount_rate_annual": 0.06,
            "periods_per_year": 12,
            "discount_rate_updated": True,
            "liability_before": 500000,
            "rou_asset_before": 100000,
            "event": "modification_change_in_payments",
        })
        self.assertEqual(res["value"]["new_rou_asset"], 0)
        self.assertGreater(res["value"]["gain_recognized"], 0)
        self.assertTrue(any("negative ROU amortization" in w for w in res["warnings"]))

    def test_minor_warnings_schema_bounds_and_late_tx_notices(self):
        with self.assertRaises(CalcInputError):
            npv({"cash_flows": [-100, 110], "rate": 1.5})
        tiny_npv = npv({"cash_flows": [-1, 1.1001815], "rate": 0.1})
        self.assertEqual(tiny_npv["value"]["npv"], 0)
        self.assertTrue(any("smaller than half a cent" in w for w in tiny_npv["warnings"]))

        dcf = dcf_pro_forma({
            "hold_years": 5,
            "leases": [{
                "name": "Suite 100",
                "area_sf": 10000,
                "rent_psf_annual": 30,
                "months_remaining": 84,
                "free_rent_months_remaining": 200,
                "market_rent_psf_annual": 32,
            }],
            "market_leasing": {
                "renewal_probability": 0.65,
                "lease_term_months": 60,
                "downtime_months": 6,
            },
            "exit_cap_rate": 0.0001,
            "discount_rate": 0.08,
            "purchase_price": 1,
        })
        self.assertTrue(any("exit_cap_rate is 0.01%" in w for w in dcf["warnings"]))
        self.assertTrue(any("purchase_price ($1.00)" in w for w in dcf["warnings"]))
        self.assertTrue(any("free_rent_months_remaining exceeds months_remaining" in w for w in dcf["warnings"]))

        rvr = renew_vs_relocate({
            "horizon_months": 120,
            "discount_rate_annual": 0.08,
            "current_rent_monthly": 20000,
            "renew": {
                "schedule": {
                    "commencement_date": "2027-01-01",
                    "area_sf": 10000,
                    "starting_rent_psf_annual": 30,
                },
            },
            "relocate": {
                "schedule": {
                    "commencement_date": "2027-01-01",
                    "area_sf": 10000,
                    "starting_rent_psf_annual": 28,
                },
                "downtime_months": 200,
                "downtime_cost_monthly": 5000,
                "overlap_months": 200,
            },
        })
        self.assertTrue(any("exceeds the 120-month analysis horizon" in w for w in rvr["warnings"]))
        self.assertTrue(any(s["label"] == "Method" and "discounted as incurred" in str(s["value"]) for s in rvr["steps"]))

        wf = equity_waterfall({"cash_flows": [1000, -1100], "lp_share": 0.9})
        self.assertTrue(any("borrowing-rate root" in w for w in wf["warnings"]))

        cam = cam_reconciliation({
            "year": 2026,
            "pro_rata_share": 0.1,
            "expenses": [{"category": "janitorial", "amount": 100000, "variable": True}],
            "gross_up": {"actual_occupancy": 0.05, "target_occupancy": 1.0},
        })
        self.assertTrue(any("Gross-up multiplies variable expenses by 20x" in w for w in cam["warnings"]))

        lvo = lease_vs_own({
            "horizon_years": 5,
            "discount_rate_annual": 0.07,
            "lease": {
                "rent": {
                    "type": "escalating",
                    "base_rent_annual": 150000,
                    "escalation_rate_annual": 0.03,
                },
            },
            "own": {
                "purchase_price": 5000000,
                "loan": {"amount": 4000000, "rate_annual": 0.07, "amortization_years": 0},
                "residual": {"type": "value", "amount": 1500000},
            },
        })
        self.assertLess(lvo["value"]["own"]["net_sale_proceeds"], 0)
        self.assertTrue(any("Net sale proceeds at the horizon are negative" in w for w in lvo["warnings"]))

        hotel = hotel_metrics({
            "nights": 30,
            "rooms": 100,
            "rooms_sold": 0,
            "room_revenue": 1000,
            "departmental_expenses": 50000,
        })
        self.assertTrue(any("while rooms_sold is 0" in w for w in hotel["warnings"]))
        self.assertTrue(any("Gross operating profit (GOP) is negative" in w for w in hotel["warnings"]))

        cd = critical_dates({
            "expiration_date": "2032-01-17",
            "business_day_roll": "following",
            "renewal_option": {"count": 1, "term_months": 60, "notice_days": 0},
        })
        self.assertTrue(any("past the expiring term's end" in w for w in cd["warnings"]))

        ex = exchange_1031({
            "relinquished_transfer_date": "2026-01-01",
            "relinquished": {"sale_price": 1000000},
            "identified_properties": [{
                "name": "Replacement A",
                "fair_market_value": 1100000,
                "identified_date": "2026-01-20",
                "received": True,
                "received_date": "2026-08-15",
            }],
        })
        self.assertTrue(any("No identified replacement property was received in time" in w for w in ex["warnings"]))

        with self.assertRaises(CalcInputError):
            tx_unequal_appraisal({
                "tax_year": 2026,
                "subject": {"value": 1000000, "value_basis": "appraised"},
                "comparables": [
                    {
                        "value": 900000,
                        "value_basis": "appraised",
                        "adjustments": [{"label": "age", "kind": "percent", "value": 0.05, "reason": "   "}],
                    },
                    {"value": 920000, "value_basis": "appraised"},
                    {"value": 940000, "value_basis": "appraised"},
                ],
            })

        tx = tx_property_tax_protest_deadline({
            "tax_year": 2026,
            "notice_delivered_date": "2027-01-15",
            "as_of": "2027-01-20",
        })
        self.assertEqual(tx["value"]["deadline"], "2027-02-16")
        self.assertTrue(any("late or supplemental §25.19 notice" in w for w in tx["warnings"]))

        rd = reconcile_dcf({
            "dcf": {
                "hold_years": 3,
                "leases": [{
                    "name": "A",
                    "area_sf": 10000,
                    "rent_psf_annual": 20,
                    "months_remaining": 60,
                    "market_rent_psf_annual": 22,
                }],
                "market_leasing": {
                    "renewal_probability": 0.5,
                    "lease_term_months": 60,
                    "downtime_months": 3,
                },
                "exit_cap_rate": 0.07,
                "discount_rate": 0.08,
            },
            "other": {
                "lines": [{
                    "label": "Potential Base Rent",
                    "values": [200000, 215432.19, 198765.43],
                }],
            },
        })
        self.assertTrue(any("No single-cause hypothesis matched" in w for w in rd["warnings"]))

        dc = direct_cap({
            "noi": 1000000,
            "noi_basis": "stabilized",
            "cap_rate": 0.0001,
            "price": 1,
        })
        self.assertEqual(dc["value"]["stabilized_value"], 10000000000)
        self.assertTrue(any("cap_rate is 0.01%" in w for w in dc["warnings"]))
        self.assertTrue(any("price ($1.00) implies a cap rate" in w for w in dc["warnings"]))

        cp = compare_proposals({
            "perspective": "tenant",
            "discount_rate_annual": 0.08,
            "proposals": [
                {
                    "name": "Gross Buildout Entered",
                    "schedule": {
                        "commencement_date": "2027-01-01",
                        "term_months": 60,
                        "area_sf": 10000,
                        "starting_rent_psf_annual": 30,
                    },
                    "ti_allowance_psf": 50,
                    "tenant_upfront_costs": 800000,
                },
                {
                    "name": "Turnkey",
                    "schedule": {
                        "commencement_date": "2027-01-01",
                        "term_months": 60,
                        "area_sf": 10000,
                        "starting_rent_psf_annual": 30,
                    },
                },
            ],
        })
        self.assertTrue(any("ti_allowance_psf applies to the landlord perspective only" in w for w in cp["warnings"]))

    def test_audit_2026_12_21_findings_and_guardrails(self):
        ex18_payments = [
            {"period": 1, "amount": 68000},
            {"period": 2, "amount": 71400},
            {"period": 3, "amount": 74970},
            {"period": 4, "amount": 78718.5},
            {"period": 5, "amount": 82654.43},
        ]
        ex18_a = lease_remeasurement_asc842({
            "classification": "operating",
            "periods_per_year": 1,
            "discount_rate_annual": 0.07,
            "discount_rate_updated": True,
            "liability_before": 590767,
            "rou_asset_before": 514436,
            "event": "modification_partial_termination",
            "partial_termination": {"method": "liability_proportionate"},
            "payments": ex18_payments,
        })
        self.assertEqual(ex18_a["formula"], {"id": "calc.lease_remeasurement_asc842", "version": 4})
        self.assertEqual(ex18_a["value"]["new_lease_liability"], 306098.21)
        self.assertEqual(ex18_a["value"]["new_rou_asset"], 266548.3)
        self.assertEqual(ex18_a["value"]["gain_recognized"], 36781.09)

        ex18_b = lease_remeasurement_asc842({
            "classification": "operating",
            "periods_per_year": 1,
            "discount_rate_annual": 0.07,
            "discount_rate_updated": True,
            "liability_before": 590767,
            "rou_asset_before": 514436,
            "event": "modification_partial_termination",
            "partial_termination": {"method": "space_proportionate", "space_reduction_share": 0.5},
            "payments": ex18_payments,
        })
        self.assertEqual(ex18_b["value"]["new_rou_asset"], 267932.71)
        self.assertEqual(ex18_b["value"]["gain_recognized"], 38165.5)

        mf = multifamily_rent_roll({
            "as_of": "2026-12-01",
            "units": [
                {
                    "unit_id": "101",
                    "unit_type": "1x1",
                    "bedrooms": 1,
                    "sf": 750,
                    "status": "occupied",
                    "market_rent": 2000,
                    "lease_rent": 1900,
                    "lease_start": "2025-06-01",
                    "lease_end": "2026-05-31",
                    "concession": {"type": "months_free", "months": 2},
                },
                {
                    "unit_id": "202",
                    "unit_type": "1x1",
                    "bedrooms": 1,
                    "sf": 750,
                    "status": "occupied",
                    "market_rent": 2000,
                    "lease_rent": 2000,
                    "lease_start": "2027-02-01",
                    "lease_end": "2028-01-31",
                },
            ],
        })
        self.assertEqual(mf["formula"], {"id": "calc.multifamily_rent_roll", "version": 3})
        self.assertEqual(mf["value"]["concessions_monthly"], 0)
        self.assertEqual(mf["value"]["effective_rent_income_monthly"], 3900)
        self.assertTrue(any("prior-term concession" in w and "101" in w for w in mf["warnings"]))
        self.assertTrue(any("after as_of" in w and "202" in w for w in mf["warnings"]))

        lvo_omitted = lease_vs_own({
            "horizon_years": 10,
            "discount_rate_annual": 0.07,
            "lease": {
                "rent": {"type": "escalating", "base_rent_annual": 240000, "escalation_rate_annual": 0.03},
                "upfront_costs": 40000,
            },
            "own": {
                "purchase_price": 3000000,
                "residual": {"type": "value", "amount": 3500000},
                "tax": {"marginal_tax_rate": 0.25},
            },
        })
        self.assertEqual(lvo_omitted["formula"], {"id": "calc.lease_vs_own", "version": 4})
        self.assertTrue(any("No ownership operating costs were entered" in w for w in lvo_omitted["warnings"]))
        self.assertTrue(any("upfront_costs_tax_deductible" in w for w in lvo_omitted["warnings"]))

        dcf_gross = dcf_pro_forma({
            "hold_years": 5,
            "leases": [{
                "name": "Suite 100",
                "area_sf": 10000,
                "rent_psf_annual": 35,
                "months_remaining": 60,
                "market_rent_psf_annual": 38,
                "recovery": "gross",
            }],
            "market_leasing": {"renewal_probability": 0.7, "lease_term_months": 60, "downtime_months": 6},
            "general_vacancy_rate": 0.4,
            "credit_loss_rate": 0.2,
            "exit_cap_rate": 0.07,
            "discount_rate": 0.08,
        })
        self.assertEqual(dcf_gross["formula"], {"id": "calc.dcf_pro_forma", "version": 3})
        self.assertTrue(any("uses gross recovery (landlord pays operating expenses)" in w for w in dcf_gross["warnings"]))
        self.assertTrue(any("deducting over half of gross revenue" in w for w in dcf_gross["warnings"]))

        with self.assertRaises(CalcInputError):
            dcf_pro_forma({
                "hold_years": 5,
                "leases": [{
                    "name": "Suite 100",
                    "area_sf": 10000,
                    "rent_psf_annual": 35,
                    "months_remaining": 60,
                    "market_rent_psf_annual": 38,
                }],
                "market_leasing": {"renewal_probability": 0.7, "lease_term_months": 60, "downtime_months": 6},
                "general_vacancy_rate": 0.8,
                "credit_loss_rate": 0.4,
                "exit_cap_rate": 0.07,
                "discount_rate": 0.08,
            })

        f5_single = cam_reconciliation({
            "year": 2026,
            "pro_rata_share": 0.9,
            "expenses": [{"category": "janitorial", "amount": 100000, "variable": True, "controllable": True}],
            "gross_up": {"actual_occupancy": 0.5, "target_occupancy": 0.95},
        })
        self.assertEqual(f5_single["value"]["tenant_charge"], 171000)
        self.assertTrue(any("actual_occupancy" in w for w in f5_single["warnings"]))
        self.assertTrue(any("exceeds 100% of actual building recoverable expenses" in w for w in f5_single["warnings"]))

        f5_batch = cam_reconciliation_batch({
            "year": 2026,
            "expenses": [{"category": "janitorial", "amount": 100000, "variable": True, "controllable": True}],
            "gross_up": {"actual_occupancy": 0.5, "target_occupancy": 0.95},
            "tenants": [{"name": "T1", "pro_rata_share": 0.9}],
        })
        self.assertTrue(any("actual_occupancy" in w for w in f5_batch["warnings"]))
        self.assertTrue(any("over-recovery" in w for w in f5_batch["warnings"]))

        f6 = cam_reconciliation({
            "year": 2026,
            "pro_rata_share": 0.1,
            "expenses": [
                {"category": "Roof replacement (capital)", "amount": 500000, "controllable": False},
                {"category": "Leasing commissions", "amount": 90000, "controllable": False},
                {"category": "Landlord income tax", "amount": 80000, "controllable": False},
                {"category": "janitorial", "amount": 100000, "controllable": True},
            ],
        })
        self.assertEqual(f6["value"]["tenant_charge"], 77000)
        self.assertTrue(any(
            "Roof replacement (capital)" in w and "Leasing commissions" in w and "Landlord income tax" in w and "janitorial" not in w
            for w in f6["warnings"]
        ))

        f7_warn = cam_reconciliation({
            "year": 2026,
            "pro_rata_share": 0.1,
            "expenses": [{"category": "janitorial", "amount": 400000, "controllable": True}],
            "cap": {"method": "year_over_year", "rate": 0.05, "reference_amount": 300000},
        })
        self.assertTrue(any("cap.reference_amount" in w for w in f7_warn["warnings"]))

        f7_clean = cam_reconciliation({
            "year": 2026,
            "pro_rata_share": 0.1,
            "expenses": [{"category": "janitorial", "amount": 400000, "controllable": True}],
            "cap": {"method": "year_over_year", "rate": 0.05, "reference_amount": 30000},
        })
        self.assertEqual(f7_clean["value"]["tenant_charge"], 31500)
        self.assertFalse(any("cap.reference_amount" in w for w in f7_clean["warnings"]))

        cam_batch_by = cam_reconciliation_batch({
            "year": 2026,
            "expenses": [
                {"category": "janitorial", "amount": 356000, "controllable": True},
                {"category": "repairs", "amount": 250000, "controllable": True},
                {"category": "taxes", "amount": 450000, "controllable": False},
            ],
            "tenants": [{
                "name": "B",
                "pro_rata_share": 0.5,
                "structure": {"type": "base_year", "base_year_expenses": 900000},
                "excluded_categories": ["repairs"],
            }],
        })
        self.assertTrue(any("B" in w and "base_year_expenses" in w for w in cam_batch_by["warnings"]))

        debt_sub_one = debt_sizing({
            "noi": 1000000,
            "rate_annual": 0.065,
            "amortization_years": 30,
            "min_dscr": 0.9,
        })
        self.assertTrue(any("below 1.00x" in w for w in debt_sub_one["warnings"]))

        rent_low = rent_schedule({
            "commencement_date": "2027-01-01",
            "term_months": 12,
            "area_sf": 1000,
            "starting_rent_psf_annual": 2.5,
        })
        self.assertTrue(any("multiply a monthly $/SF quote by 12" in w for w in rent_low["warnings"]))

        hotel_out = hotel_metrics({
            "nights": 30,
            "rooms": 100,
            "rooms_sold": 100,
            "room_revenue": 500000,
        })
        self.assertTrue(any("Occupancy is" in w for w in hotel_out["warnings"]))
        self.assertTrue(any("ADR is $5,000.00" in w for w in hotel_out["warnings"]))

        cd_exp = critical_dates({
            "as_of": "2026-12-21",
            "commencement_date": "2021-01-01",
            "expiration_date": "2025-12-31",
            "renewal_option": {"count": 1, "term_months": 60, "notice_days": 180},
        })
        self.assertTrue(any("the current term has expired" in w for w in cd_exp["warnings"]))

        tx_pre = tx_unequal_appraisal({
            "tax_year": 2023,
            "subject": {"id": "SUBJ-1", "value": 2000000, "value_basis": "appraised", "circuit_breaker_23_231": True},
            "comparables": [
                {"id": "C1", "value": 1500000, "value_basis": "appraised"},
                {"id": "C2", "value": 1600000, "value_basis": "appraised"},
                {"id": "C3", "value": 1700000, "value_basis": "appraised"},
            ],
        })
        self.assertTrue(any("took effect January 1, 2024" in w for w in tx_pre["warnings"]))
        with self.assertRaisesRegex(CalcInputError, r"pass 0\.041 for 4\.1%"):
            tx_unequal_appraisal({
                "tax_year": 2026,
                "subject": {"id": "S", "value": 1000000, "value_basis": "appraised"},
                "comparables": [
                    {
                        "id": "C1",
                        "value": 900000,
                        "value_basis": "appraised",
                        "adjustments": [{"label": "age", "kind": "percent", "value": 4.1, "reason": "newer"}],
                    },
                    {"id": "C2", "value": 900000, "value_basis": "appraised"},
                    {"id": "C3", "value": 900000, "value_basis": "appraised"},
                ],
            })


if __name__ == "__main__":
    unittest.main()

import unittest

from factlot import (
    CalcInputError,
    cam_reconciliation_batch,
    capex_recovery,
    debt_sizing,
    exchange_1031,
    multifamily_rent_roll,
    npv,
    prepayment_and_defeasance,
    reconcile_cam,
    tx_property_tax_protest_deadline,
)


class Audit20261223Tests(unittest.TestCase):
    def test_finding_c_1031_deadlines_without_sale_price(self) -> None:
        r = exchange_1031(
            {
                "relinquished_transfer_date": "2026-11-20",
                "tax_return_due_date": "2027-04-15",
            }
        )
        self.assertEqual(r["formula"], {"id": "calc.exchange_1031", "version": 4})
        self.assertEqual(r["value"]["deadlines"]["identification_deadline"], "2027-01-04")
        self.assertEqual(r["value"]["deadlines"]["exchange_deadline"], "2027-04-15")
        self.assertIsNone(r["value"]["identification"])
        self.assertIsNone(r["value"]["exchange"])

        with self.assertRaises(CalcInputError):
            exchange_1031(
                {
                    "relinquished_transfer_date": "2026-11-20",
                    "replacement": {"purchase_price": 500_000},
                }
            )

    def test_finding_d_1031_missed_deadlines_warning(self) -> None:
        r = exchange_1031(
            {
                "relinquished_transfer_date": "2026-03-02",
                "relinquished": {
                    "sale_price": 800_000,
                    "debt_relieved": 150_000,
                    "adjusted_basis": 500_000,
                },
                "cash_received_at_sale": 50_000,
                "replacement": {"purchase_price": 600_000, "new_debt": 0},
                "as_of": "2026-12-23",
            }
        )
        self.assertEqual(r["value"]["deadlines"]["days_to_identification_deadline"], -251)
        self.assertEqual(r["value"]["deadlines"]["days_to_exchange_deadline"], -116)
        self.assertTrue(
            any("Both statutory deadlines have passed as of 2026-12-23" in w for w in r["warnings"])
        )

    def test_finding_e_apartment_six_weeks_free(self) -> None:
        r = multifamily_rent_roll(
            {
                "lease": {
                    "lease_rent": 1_500,
                    "lease_term_months": 12,
                    "concession": {"type": "weeks_free", "weeks": 6},
                }
            }
        )
        self.assertEqual(r["value"]["effective_monthly_rent"], 1326.92)

    def test_finding_f_tx_protest_missing_notice_41_44_c_warning(self) -> None:
        r = tx_property_tax_protest_deadline({"tax_year": 2026, "as_of": "2026-12-23"})
        self.assertEqual(r["value"]["status"], "passed")
        self.assertTrue(any("§41.44(c)" in w for w in r["warnings"]))

    def test_finding_g_high_rate_warnings(self) -> None:
        debt = debt_sizing(
            {
                "noi": 1_000_000,
                "rate_annual": 0.65,
                "amortization_years": 30,
                "min_dscr": 1.25,
            }
        )
        self.assertTrue(any("rate_annual is 65% (0.65)" in w for w in debt["warnings"]))

        res_npv = npv({"cash_flows": [-1000, 600, 600], "rate": 1.0})
        self.assertTrue(any("rate is 100% (1)" in w for w in res_npv["warnings"]))

    def test_smaller_items_1_to_4(self) -> None:
        capex = capex_recovery(
            {
                "cost": 120_000,
                "amortization_years": 10,
                "interest_rate_annual": 0.08,
                "method": "straight_line",
            }
        )
        self.assertEqual(capex["value"]["annual_payment"], 12_000)
        self.assertEqual(capex["value"]["first_year_recoverable"], 21_600)

        batch = cam_reconciliation_batch(
            {
                "year": 2026,
                "expenses": [{"category": "janitorial", "amount": 100_000, "controllable": True}],
                "tenants": [
                    {"name": "A", "pro_rata_share": 0.5},
                    {"name": "B", "pro_rata_share": 0.4},
                ],
            }
        )
        self.assertTrue(any("sum to 90%" in w for w in batch["warnings"]))

        tie = reconcile_cam(
            {
                "cam": {
                    "year": 2026,
                    "expenses": [
                        {"category": "Janitorial", "amount": 100_000, "controllable": True},
                        {"category": "Taxes", "amount": 200_000, "controllable": False},
                        {"category": "Asset management fee", "amount": 45_000, "controllable": True},
                    ],
                    "tenants": [{"name": "Anchor Tenant", "pro_rata_share": 0.5}],
                },
                "other": {
                    "system": "Yardi Voyager",
                    "pool": "CAM",
                    "tenants": [
                        {
                            "tenant": "Anchor Tenant",
                            "pro_rata_share": 0.5,
                            "billed_amount": 150_000,
                        }
                    ],
                },
            }
        )
        self.assertEqual(tie["value"]["total_billed"]["difference"], 22_500)
        causes = tie["value"]["tenants"][0]["likely_causes"]
        self.assertTrue(any(c["cause"] == "excluded_expense_category" for c in causes))

        fannie = prepayment_and_defeasance(
            {
                "balance": 10_000_000,
                "note_rate_annual": 0.055,
                "remaining_term_months": 60,
                "amortization_months": 300,
                "prepayment": {
                    "type": "yield_maintenance",
                    "treasury_rate_annual": 0.04,
                    "basis": "fannie_mae_annual",
                },
            }
        )
        self.assertEqual(fannie["value"]["prepayment_premium"], 667_773.35)


if __name__ == "__main__":
    unittest.main()

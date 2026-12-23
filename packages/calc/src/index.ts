/**
 * @factlot/calc — deterministic, traceable CRE calculators.
 *
 * Agents should never do lease or loan math in-context. Every function here is
 * pure, validates its input, and returns the answer with a step-by-step trace and
 * a versioned formula ID that can be cited in a FactLot `computed` fact.
 */
import type { z } from "zod";

import {
  AmortizationScheduleInput,
  amortizationSchedule,
} from "./amortization.ts";
import { LeaseRemeasurementInput, leaseRemeasurementAsc842 } from "./asc842.ts";
import { CamReconciliationInput, camReconciliation } from "./cam.ts";
import {
  CamReconciliationBatchInput,
  camReconciliationBatch,
} from "./cam_batch.ts";
import { CapexRecoveryInput, capexRecovery } from "./capex.ts";
import { CriticalDatesInput, criticalDates } from "./critical_dates.ts";
import type { CalcResult } from "./core.ts";
import { DcfProFormaInput, dcfProForma } from "./dcf.ts";
import { DebtSizingInput, debtSizing } from "./debt.ts";
import { DirectCapInput, directCap } from "./direct_cap.ts";
import { Exchange1031Input, exchange1031 } from "./exchange_1031.ts";
import { IrrInput, NpvInput, irr, npv } from "./finance.ts";
import { HotelMetricsInput, hotelMetrics } from "./hotel.ts";
import { LeaseVsOwnInput, leaseVsOwn } from "./lease_vs_own.ts";
import {
  MultifamilyRentRollInput,
  multifamilyRentRoll,
} from "./multifamily.ts";
import { WaltInput, walt } from "./portfolio.ts";
import { PrepaymentInput, prepaymentAndDefeasance } from "./prepayment.ts";
import { ProposalComparisonInput, compareProposals } from "./proposals.ts";
import { RenewVsRelocateInput, renewVsRelocate } from "./renew_vs_relocate.ts";
import { ReconcileCamInput, reconcileCam } from "./reconcile_cam.ts";
import { ReconcileDcfInput, reconcileDcf } from "./reconcile_dcf.ts";
import { PercentageRentInput, percentageRent } from "./retail.ts";
import {
  NetEffectiveRentInput,
  RentScheduleInput,
  netEffectiveRent,
  rentSchedule,
} from "./rent.ts";
import {
  TxUnequalAppraisalInput,
  txUnequalAppraisal,
} from "./tx_unequal_appraisal.ts";
import { EquityWaterfallInput, equityWaterfall } from "./waterfall.ts";

export * from "./amortization.ts";
export * from "./asc842.ts";
export * from "./cam.ts";
export * from "./cam_batch.ts";
export * from "./capex.ts";
export * from "./core.ts";
export * from "./critical_dates.ts";
export * from "./dates.ts";
export * from "./dcf.ts";
export * from "./debt.ts";
export * from "./direct_cap.ts";
export * from "./exchange_1031.ts";
export * from "./finance.ts";
export * from "./hotel.ts";
export * from "./lease_vs_own.ts";
export * from "./multifamily.ts";
export * from "./portfolio.ts";
export * from "./prepayment.ts";
export * from "./proposals.ts";
export * from "./reconcile_cam.ts";
export * from "./reconcile_dcf.ts";
export * from "./renew_vs_relocate.ts";
export * from "./retail.ts";
export * from "./rules.ts";
export * from "./rules-drafts/index.ts";
export * from "./rent.ts";
export * from "./tx_unequal_appraisal.ts";
export * from "./waterfall.ts";
export * from "./units.ts";

export interface Calculator {
  id: string;
  version: number;
  title: string;
  description: string;
  input: z.ZodType;
  run: (input: never) => CalcResult<unknown>;
}

/** Registry of every calculator, for tool servers and docs generators. */
export const calculators = {
  rent_schedule: {
    id: "calc.rent_schedule",
    version: 2,
    title: "Lease rent schedule",
    description:
      "Use this when building a commercial lease base-rent schedule, rent steps, total contract rent, or lease expiration date from commencement date, term, area, starting $/SF/yr, escalations (percent or fixed $/SF), and abated free-rent months. Lease months run from commencement day-of-month without calendar proration. Optional unit (kw, mw, unit, acre, key, room, space) relabels area and $/SF. For apartment leases or weeks-free concessions, see calc_multifamily_rent_roll.",
    input: RentScheduleInput,
    run: rentSchedule,
  },
  net_effective_rent: {
    id: "calc.net_effective_rent",
    version: 1,
    title: "Net effective rent (NER)",
    description:
      "Use this when computing commercial lease net effective rent (NER, straight-line and discounted $/SF/yr) after free-rent months, TI allowance, leasing commissions, and landlord concessions. Rent is monthly in advance at annual rate ÷ 12; schedule.unit supports kw, mw, acre, key, room, or space. For apartment or residential leases and weeks-free concessions, use calc_multifamily_rent_roll (single-lease or rent-roll mode) instead.",
    input: NetEffectiveRentInput,
    run: netEffectiveRent,
  },
  compare_proposals: {
    id: "calc.compare_proposals",
    version: 3,
    title: "Compare lease proposals",
    description:
      "Use this when comparing or ranking 2–20 commercial lease proposals, LOIs, or counteroffers with different terms, sizes, load factors, free rent, TI allowances, and expense structures (gross, NNN, base year, expense stop) on one discounted $/SF/yr basis (rentable or usable SF) from the tenant (effective occupancy cost) or landlord (discounted NER) perspective.",
    input: ProposalComparisonInput,
    run: compareProposals,
  },
  multifamily_rent_roll: {
    id: "calc.multifamily_rent_roll",
    version: 3,
    title: "Multifamily rent roll",
    description:
      "Use this when calculating apartment or residential effective monthly rent after weeks-free, months-free, or dollar concessions (single-lease mode via `lease`, or full rent roll up to 5,000 `units`), apartment loss to lease, gross potential rent, physical and economic occupancy, holdover expired concessions, lease expiration schedule, and unit-mix summary.",
    input: MultifamilyRentRollInput,
    run: multifamilyRentRoll,
  },
  percentage_rent: {
    id: "calc.percentage_rent",
    version: 1,
    title: "Retail percentage rent",
    description:
      "Use this when calculating retail percentage (overage) rent from tenant gross/net sales over a natural or fixed breakpoint, prorated for partial lease years, less prior percentage-rent payments.",
    input: PercentageRentInput,
    run: percentageRent,
  },
  cam_reconciliation: {
    id: "calc.cam_reconciliation",
    version: 2,
    title: "CAM / operating expense reconciliation",
    description:
      "Use this when calculating a tenant's annual CAM bill, NNN operating-expense pass-through, or year-end reconciliation statement: exclusions, occupancy gross-up of variable expenses, pro rata share, controllable-expense caps (compounding_from_base, simple_from_base, year_over_year), admin fee order, base year or expense stop, partial-year proration, and balance due vs. estimates paid.",
    input: CamReconciliationInput,
    run: camReconciliation,
  },
  cam_reconciliation_batch: {
    id: "calc.cam_reconciliation_batch",
    version: 2,
    title: "CAM reconciliation for every tenant (batch)",
    description:
      "Use this when reconciling annual CAM / operating expenses across multiple tenants or an entire building (up to 500 tenants) in one call: returns each tenant's statement plus building-level total billed, recovery ratio, and unrecovered variance breakdown (vacancy, exclusions, gross-up, caps, base years/stops, admin fees).",
    input: CamReconciliationBatchInput,
    run: camReconciliationBatch,
  },
  capex_recovery: {
    id: "calc.capex_recovery",
    version: 3,
    title: "Capital expenditure recovery",
    description:
      "Use this when calculating annual landlord capital-expenditure pass-throughs (such as a roof replacement, HVAC, chiller, or energy-saving upgrade) amortized over useful life or a lease-specified period (straight-line principal plus declining-balance interest, or level payment), optional demonstrated cost-savings caps, and per-tenant pro rata allocations.",
    input: CapexRecoveryInput,
    run: capexRecovery,
  },
  debt_sizing: {
    id: "calc.debt_sizing",
    version: 4,
    title: "Loan sizing (LTV / DSCR / debt yield)",
    description:
      "Use this when asked how much a buyer or borrower can borrow, maximum commercial loan size, mortgage proceeds, or refinance shortfall from NOI, property value, interest rate, amortization, max LTV, min DSCR, or min debt yield (with optional NOI/rate/value stress table).",
    input: DebtSizingInput,
    run: debtSizing,
  },
  lease_remeasurement_asc842: {
    id: "calc.lease_remeasurement_asc842",
    version: 4,
    title: "Lease remeasurement (ASC 842, lessee)",
    description:
      "Use this when accounting for a lessee's ASC 842 lease modification, partial termination (giving back space under ASC 842-10-25-13 Example 18, liability-proportionate or space-proportionate), term reassessment, or contingency change: computes new lease liability, ROU asset adjustment, gain/loss, and cent-exact operating or finance amortization schedule.",
    input: LeaseRemeasurementInput,
    run: leaseRemeasurementAsc842,
  },
  prepayment_and_defeasance: {
    id: "calc.prepayment_and_defeasance",
    version: 4,
    title: "Loan prepayment premium and defeasance",
    description:
      "Use this when calculating an early loan payoff penalty, prepayment premium, CMBS defeasance securities cost, Fannie Mae annual or monthly yield maintenance (PV of payments, rate differential, or fannie_mae_annual), step-down schedule (e.g. 5-4-3-2-1), flat percentage penalty, and total loan payoff.",
    input: PrepaymentInput,
    run: prepaymentAndDefeasance,
  },
  walt: {
    id: "calc.walt",
    version: 1,
    title: "Weighted average lease term (WALT)",
    description:
      'Use this when computing a building or portfolio weighted average remaining lease term (WALT) in years as of a date (actual days ÷ 365.25), weighted by area_sf ("area") or annual_rent ("rent"), with expired leases tracked at 0 years remaining.',
    input: WaltInput,
    run: walt,
  },
  npv: {
    id: "calc.npv",
    version: 1,
    title: "Net present value",
    description:
      "Use this when computing the net present value (NPV) of periodic cash flows (t = 0, 1, 2, …; t = 0 undiscounted) at a per-period discount rate.",
    input: NpvInput,
    run: npv,
  },
  irr: {
    id: "calc.irr",
    version: 4,
    title: "Internal rate of return",
    description:
      "Use this when finding the IRR, internal rate of return, or annualized return on a deal or periodic cash-flow series (annual, quarterly, or monthly). Solves deterministically across -99.99% to 1000% per period, detecting multiple roots on non-conventional cash flows and returning the root nearest 0%.",
    input: IrrInput,
    run: irr,
  },
  lease_vs_own: {
    id: "calc.lease_vs_own",
    version: 4,
    title: "Lease vs. own",
    description:
      "Use this when comparing buying versus renting (own vs. lease) a commercial property over a fixed horizon: pre-tax or after-tax NPV of leasing costs versus purchase equity, mortgage debt service, operating expenses, taxes, reserves, depreciation, and exit sale proceeds, plus the break-even residual value.",
    input: LeaseVsOwnInput,
    run: leaseVsOwn,
  },
  renew_vs_relocate: {
    id: "calc.renew_vs_relocate",
    version: 3,
    title: "Renew vs. relocate",
    description:
      "Use this when comparing staying and renewing an existing lease versus moving/relocating to new space: NPV, discounted effective cost per SF, TI net of allowances, moving, monthly-discounted downtime and double-rent overlap, termination fees, and break-even starting rent.",
    input: RenewVsRelocateInput,
    run: renewVsRelocate,
  },
  hotel_metrics: {
    id: "calc.hotel_metrics",
    version: 2,
    title: "Hotel operating metrics (USALI)",
    description:
      "Use this when computing hotel occupancy, ADR, RevPAR, TRevPAR, GOP, GOPPAR, EBITDA, FF&E reserve, and NOI on a USALI profit ladder (11th and 12th Revised Editions; 12th effective Jan 1, 2026).",
    input: HotelMetricsInput,
    run: hotelMetrics,
  },
  dcf_pro_forma: {
    id: "calc.dcf_pro_forma",
    version: 3,
    title: "Property DCF from a rent roll",
    description:
      "Use this when running a 5-year or 10-year property DCF pro forma or multi-year cash-flow valuation from a rent roll: models lease escalations, expense recoveries (NNN, gross, base year), probability-weighted rollover leasing (renewal vs. new rent, free rent, TI, LC, fractional downtime), vacancy/credit loss, opex, capex reserves, exit cap sale, PV, and unlevered IRR/equity multiple.",
    input: DcfProFormaInput,
    run: dcfProForma,
  },
  direct_cap: {
    id: "calc.direct_cap",
    version: 1,
    title: "Direct capitalization value and implied cap rate",
    description:
      "Use this when asked what a building or property is worth at a cap rate, valuing NOI by direct capitalization ((NOI − reserve) ÷ cap rate less below-the-line lease-up/free-rent deductions), or finding the implied cap rate from a purchase price and NOI.",
    input: DirectCapInput,
    run: directCap,
  },
  amortization_schedule: {
    id: "calc.amortization_schedule",
    version: 2,
    title: "Loan amortization schedule",
    description:
      "Use this when computing a loan or mortgage payment, balloon balance, total interest, or period-by-period amortization schedule (monthly or quarterly, optional interest-only period, 30/360, actual/360, or actual/365 day count) in cent-exact rows that foot.",
    input: AmortizationScheduleInput,
    run: amortizationSchedule,
  },
  equity_waterfall: {
    id: "calc.equity_waterfall",
    version: 2,
    title: "LP/GP equity distribution waterfall",
    description:
      "Use this when splitting deal cash flows between investor (LP) and sponsor (GP) in a real estate equity waterfall: preferred return (compounding or simple), return of capital, optional GP catch-up, IRR-hurdle promote tiers, residual split, and LP/GP/project IRRs and equity multiples.",
    input: EquityWaterfallInput,
    run: equityWaterfall,
  },
  exchange_1031: {
    id: "calc.exchange_1031",
    version: 4,
    title: "1031 exchange deadlines, identification, and boot",
    description:
      "Use this when checking 1031 like-kind exchange dates and rules (45-day identification deadline and 180-day or tax-return-due-date closing deadline from a sale/transfer date, even without a sale price), the three-property, 200%, and 95% identification rules, or cash boot, mortgage boot, debt replacement, and boot-limited taxable gain. Arithmetic only; not tax advice.",
    input: Exchange1031Input,
    run: exchange1031,
  },
  critical_dates: {
    id: "calc.critical_dates",
    version: 2,
    title: "Lease critical dates",
    description:
      "Use this when asked when a tenant must send a renewal notice, termination notice, expansion option notice, or ROFO notice from a lease expiration date and notice window (months or days prior), with weekend and US federal holiday flagging or business-day rollover and days remaining from as_of.",
    input: CriticalDatesInput,
    run: criticalDates,
  },
  reconcile_dcf: {
    id: "calc.reconcile_dcf",
    version: 2,
    title: "Tie out a DCF against another system's annual lines",
    description:
      "Use this when tying out or reconciling a DCF pro forma against an ARGUS or spreadsheet export: compares annual cash-flow lines, property value, IRR, and exit price within tolerance and identifies likely convention differences (fractional rollover downtime/free rent, vacancy base, discounting timing, exit NOI basis, or selling costs).",
    input: ReconcileDcfInput,
    run: reconcileDcf,
  },
  reconcile_cam: {
    id: "calc.reconcile_cam",
    version: 4,
    title: "Tie out CAM reconciliations against another system's results",
    description:
      "Use this when tying out or reconciling per-tenant CAM charges against Yardi or another property-management export: compares shares, gross-up, caps, admin fees, deductions, billed amounts, and balances within tolerance, and reruns hypotheses (excluded expense lines, pro rata denominator, controllable flags, cap method/base year, gross-up, and admin-fee order) to name likely causes.",
    input: ReconcileCamInput,
    run: reconcileCam,
  },
  tx_unequal_appraisal: {
    id: "calc.tx_unequal_appraisal",
    version: 2,
    title: "Texas unequal appraisal: median of adjusted comparables",
    description:
      "Use this when a Texas or Houston (HCAD) commercial building appears over-valued or over-assessed by the county appraisal district and you need the Tex. Tax Code §41.43(b)(3) / §42.26(a)(3) unequal-appraisal calculation: normalizes 3–200 comparable parcels (e.g. per improvement or land SF), applies percent/dollar/$/SF adjustments, computes the statutory median adjusted value and reduction (subject_minus_median and subject_minus_median_pct), and flags outlier comps or statutory limits. Evidence arithmetic only; not an appraisal or legal/tax advice.",
    input: TxUnequalAppraisalInput,
    run: txUnequalAppraisal,
  },
} as const satisfies Record<string, Calculator>;

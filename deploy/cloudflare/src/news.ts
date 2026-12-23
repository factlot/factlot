/**
 * Short, true lines the account page shows under "What's new" and "Hosted regions". Each
 * WHATS_NEW entry names the CHANGELOG.md phrase it summarises; a test checks that the phrase is
 * in the changelog, so the page cannot announce something the changelog does not record.
 *
 * HOSTING_NOTE is generated from site/_data/hosted.json (scripts/site/gen-hosted.ts), so it names what the
 * hosted pack serves.
 */
import { HOSTED_NOTE } from "./hosted_note.ts";

export const HOSTING_NOTE = HOSTED_NOTE;

export const WHATS_NEW: { text: string; changelog: string }[] = [
  {
    text: "Broker-ready AI tool triggers, 28/28 natural-language search, deadlines-only 1031, Fannie Mae annual yield maintenance, Yardi excluded-line CAM tie-out and §41.44(c) protest warnings (release 0.11.0): calc.exchange_1031@4 computes 45- and 180-day deadlines without a sale price and warns on passed deadlines, calc.prepayment_and_defeasance@4 adds fannie_mae_annual yield maintenance, calc.capex_recovery@3 adds first_year_recoverable alongside annual_payment, calc.cam_reconciliation_batch@2 warns on <100% tenant shares, calc.reconcile_cam@4 names excluded expense lines, rules.tx.property_tax_protest_deadline@3 warns on missing notices under §41.44(c), high interest and discount rates warn on decimal-point slips, and apartments/weeks-free route directly to calc_multifamily_rent_roll.",
    changelog:
      "Broker-ready AI connector descriptions, natural-language search ranking, 1031 deadlines-only support, CAM tie-out causes and statutory missing-notice warnings",
  },
  {
    text: "OAuth 2.1 connector sign-in and account form fix (release 0.10.1): HTML pages send Referrer-Policy: same-origin so Chrome, Safari and Firefox submit same-origin Origin headers on /authorize and /account forms, the sign-in page leads with Continue on the free tier above a dedicated Pro/Team key form, and CSP form-action allows claude.ai/claude.com callback redirect hops.",
    changelog:
      "OAuth 2.1 connector sign-in page (`/authorize`) and `/connect/` setup guide",
  },
  {
    text: "ASC 842 partial terminations, holdover concessions, monthly overlap discounting, CAM/DCF/LVO guardrails and everyday search discovery (release 0.10.0): calc.lease_remeasurement_asc842@4 adds FASB Example 18 partial terminations (liability_proportionate and space_proportionate), calc.multifamily_rent_roll@3 stops deducting burned-off prior-term concessions on month-to-month holdovers, calc.renew_vs_relocate@3 discounts overlap and downtime monthly as incurred, calc.lease_vs_own@4 and calc.dcf_pro_forma@3 flag omitted owner/gross-lease expenses, CAM and debt sizing add input-sanity warnings, and MCP search ranks everyday CRE phrasing first.",
    changelog:
      "Calculator audit guardrails, monthly overlap/downtime discounting and everyday search discovery",
  },
  {
    text: "Tangential double-root IRR detection and full calculator MCP schemas (release 0.9.0): calc.irr@4 detects exact and off-grid tangential multiple roots at stationary points of NPV'(r) = 0, hosted MCP tools/list preserves full nested schemas and descriptions on every calculator under the 250 KB cap, calc_direct_cap warns on extreme cap rates, and calc_compare_proposals warns when ti_allowance_psf is supplied in the tenant view.",
    changelog:
      "Tangential double-root IRR detection and full calculator MCP schemas",
  },
  {
    text: "Month-end lease schedules, close-root IRR bracketing and calculator MCP pack (release 0.8.0): formula updates to calc.rent_schedule@2 (end-of-month period boundaries and step-down warnings) and calc.irr@3 (0.1% grid plus Rolle derivative subdivision for closely spaced roots), ASC 842 zero-ROU regrowth warnings, late §25.19 protest notices and /mcp?pack=calculators.",
    changelog: "Gold-standard and edge-case calculator audit",
  },
  {
    text: "Gold-standard calculator, lease comparable and security hardening audit (release 0.7.0): formula updates to calc.reconcile_cam@3, calc.equity_waterfall@2 and calc.prepayment_and_defeasance@3, hardened lease_comp_validate edge cases across 99-year ground leases and step-downs, and end-to-end Worker, server, PDF and SDK security hardening.",
    changelog:
      "Gold-standard calculator, lease comparable and security hardening audit",
  },
  {
    text: "Calculator formulas and strict input validation (release 0.6.0): every calculator and rule rejects unknown fields, and 14 calculator formula versions are updated across proposal comparison, ASC 842 remeasurement, 1031 exchange receipt within 45 days, CapEx level-payment recovery, debt sizing, multifamily rent rolls and Texas unequal-appraisal math.",
    changelog:
      "Calculator formulas, numerical stability and strict input validation",
  },
  {
    text: "Expense statement audits (single and portfolio up to 50 locations), tenant estoppel preparation, rent roll certification and attested fact packages.",
    changelog: "audit_expense_portfolio",
  },
  {
    text: "Six new hosted counties: Sacramento, DeKalb (Georgia), Marion (Indiana), Oakland (Michigan), Wake (North Carolina) and Allegheny (Pennsylvania), with 19 more Utah counties; New York City adds zoning, recorded sales, deeds and mortgages and energy benchmarks.",
    changelog: "pack of 2026-11-14",
  },
  {
    text: "Texas registry grows to eighteen counties: Bell and Johnson join, each with roll years 2024 to 2026.",
    changelog: "eighteen hosted counties",
  },
  {
    text: "Six new hosted regions: New York City (all five boroughs), Los Angeles County, San Francisco, the City of Boston, Denver and Connecticut. Los Angeles County and San Francisco files carry no owner names; the City of Boston is loaded without the rest of Suffolk County.",
    changelog: "six new hosted regions",
  },
  {
    text: "Texas registry grows to sixteen counties: Cameron, Nueces, Galveston, Jefferson, Brazos, Midland, Ector, Grayson, Guadalupe and Kaufman join, with several roll years in Brazos, Nueces, Galveston, Kaufman, Jefferson and Guadalupe.",
    changelog: "sixteen hosted counties",
  },
  {
    text: "Reports are open (7 November 2026): call report_create, or POST /v1/reports, to get an XLSX, PDF or ICS file built by code from a tool result. Links work 24 hours; 3 a month free per IP address, 50 on Pro, 1,000 on Team.",
    changelog: "reports are open",
  },
  {
    text: "Searches, resolves and owner lookups that find nothing are no longer counted as registry lookups, on every plan (up to an hourly limit), and the answer says counted: false.",
    changelog: "registry answers that find nothing are not counted",
  },
];

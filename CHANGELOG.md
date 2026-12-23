# Changelog

All notable changes to FactLot are recorded here. Every package in this repository (the
`@factlot/*` npm packages and the `factlot` Python package) shares one version number.

The format is [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Calculator formulas carry their own
`version` (for example `calc.net_effective_rent@1`); a formula bump is listed under **Changed**
with the calculator name.

Maintainers: add a line under **Unreleased** in the same pull request as the change. The release
step (`node scripts/release/changelog.mjs release <version>`) moves it under the new version.

## [Unreleased]

## [0.11.0] - 2026-12-23

### Added

- `calc_prepayment_and_defeasance` (`calc.prepayment_and_defeasance@4`, was `@3`): adds `basis: "fannie_mae_annual"` implementing Fannie Mae's published Multifamily Schedule 4 annual yield-maintenance formula (`balance × (note_rate_annual − discount_rate_annual) × (1 − (1 + discount_rate_annual)^−(remaining_term_months ÷ 12)) ÷ discount_rate_annual`, floored at `minimum_pct × balance`) and exposes `detail.present_value_factor`.
- `calc_capex_recovery` (`calc.capex_recovery@3`, was `@2`): adds `annual_payment_basis` (`"level_annual_payment"` or `"annual_principal_before_interest"`), `first_year_amortization` and `first_year_recoverable` alongside `annual_payment` so straight-line principal (`$12,000`) and first-year billable principal-plus-interest (`$21,600`) appear together at the top level.

### Changed

- Broker-ready AI connector descriptions, natural-language search ranking, 1031 deadlines-only support, CAM tie-out causes and statutory missing-notice warnings (`calc.exchange_1031@4`, `calc.prepayment_and_defeasance@4`, `calc.capex_recovery@3`, `calc.cam_reconciliation_batch@2`, `calc.reconcile_cam@4`, `rules.tx.property_tax_protest_deadline@3`, `rules.tx.property_tax_protest_deadline_batch@2`):
  - `calc_exchange_1031` (`calc.exchange_1031@4`, was `@3`): makes `relinquished` optional when checking only the 45-day identification and 180-day (or tax-return due date) closing deadlines without a sale price (still requiring `relinquished` when `replacement`, `identified_properties` or positive `cash_received_at_sale` is supplied), and warns when `as_of` is past the identification and/or exchange completion deadline.
  - `calc_reconcile_cam` (`calc.reconcile_cam@4`, was `@3`): tests single-line and two-line `excluded_expense_category` and `included_expense_category` reruns so tie-outs against Yardi or other exports name the exact excluded expense line and dollar amount explaining a tenant's difference.
  - `calc_cam_reconciliation_batch` (`calc.cam_reconciliation_batch@2`, was `@1`): warns when entered tenant `pro_rata_share` values sum to less than `100%` (`total_pro_rata_share < 1`), flagging unallocated or omitted building share.
  - `rules_tx_property_tax_protest_deadline` (`rules.tx.property_tax_protest_deadline@3`, was `@2`) and `rules_tx_property_tax_protest_deadline_batch` (`@2`, was `@1`): when `status` is `"passed"` and `notice_delivered_date` is omitted, warn noting the May 15 default and citing Tex. Tax Code §41.44(a)(1) (30-day window after notice delivery) and §41.44(c) (protest for failure to provide or deliver required notice before taxes become delinquent).

### Fixed

- High-rate decimal-slip warnings: warn across loan and interest-rate calculators (`calc_debt_sizing`, `calc_amortization_schedule`, `calc_prepayment_and_defeasance`, `calc_capex_recovery`, `calc_lease_vs_own`) when an annual interest rate exceeds `25%` (`0.25`, e.g. `0.65` entered for `6.5% = 0.065`) and across discounting calculators (`calc_npv`, `calc_dcf_pro_forma`, `calc_net_effective_rent`, `calc_compare_proposals`, `calc_lease_vs_own`, `calc_renew_vs_relocate`, `calc_lease_remeasurement_asc842`) when a discount rate exceeds `35%` (`0.35`, including `1.0` = `100%`).
- MCP tool selection, apartment free-rent routing, natural-language `search` and `tools/list` payload size: server instructions and all 28 `calc_*` and `rules_*` descriptions lead with plain-English broker triggers, explicitly route apartment leases and `weeks_free` concessions from `calc_net_effective_rent` and `calc_rent_schedule` to `calc_multifamily_rent_roll`, rank all 28 tools `#1` on everyday broker questions via IDF weighting, morphological stemming and broker-intent phrase matching, and compact `portableInputSchema` metadata and nested descriptions by ~42 KB.

## [0.10.1] - 2026-12-22

### Changed

- OAuth 2.1 connector sign-in page (`/authorize`) and `/connect/` setup guide: leads with **Continue on the free tier** (`No key and no payment.`) as the primary button at the top of the page, isolates the Pro/Team API-key and email sign-in inputs in their own `<form>` so pressing Enter in the key box submits **Connect with my key**, expands `Content-Security-Policy` `form-action` to allow vendor callback redirect hops (`claude.ai` ↔ `claude.com` and `chatgpt.com` ↔ `chat.openai.com`), adds recoverable **Try again** / **Connection guide** actions to sign-in error pages, supports OAuth 2.1 protected-resource tokens for `record.factlot.com/mcp`, and documents Claude tool-permission checks on `/connect/`.

### Fixed

- Browser HTML form submissions across `/authorize`, `/authorize/email/*`, `/account`, `/account/recover*`, `/account/free-key*`, `/account/lifecycle`, `/account/stop` and `/account/watch-alerts/confirm/*`: `page()` now sends `Referrer-Policy: same-origin` instead of `no-referrer` so Chrome, Safari and Firefox attach the page's real `Origin` header (rather than `Origin: null`) on same-origin POSTs while still sending no referrer to external sites, keeping `isCrossOriginFormPost()`'s `Origin: null` CSRF rejection intact.

## [0.10.0] - 2026-12-22

### Added

- `calc_lease_remeasurement_asc842` (`calc.lease_remeasurement_asc842@4`, was `@3`): adds `event: "modification_partial_termination"` with `partial_termination` (`method: "liability_proportionate"` or `"space_proportionate"` with `space_reduction_share`) implementing both FASB ASC 842-10-25-13 and ASC 842-10-55-177..189 (Example 18 Cases A and B) partial-termination ROU derecognition and gain/loss recognition methods, and warns on `modification_change_in_payments` whenever the remeasured lease liability decreases.
- `calc_lease_vs_own` (`calc.lease_vs_own@4`, was `@3`): adds optional `lease.upfront_costs_tax_deductible` (default `false`) for after-tax year-0 move-in cost deductibility.

### Changed

- Calculator audit guardrails, monthly overlap/downtime discounting and everyday search discovery (`calc.lease_remeasurement_asc842@4`, `calc.multifamily_rent_roll@3`, `calc.renew_vs_relocate@3`, `calc.lease_vs_own@4`, `calc.dcf_pro_forma@3`):
  - `calc_multifamily_rent_roll` (`calc.multifamily_rent_roll@3`, was `@2`): expired prior-term concessions (`lease_end < as_of` on month-to-month holdover units) are treated as burned off (`$0.00` deducted from month-to-month `lease_rent`) with an explicit warning naming affected units; `occupied` and `notice` units with `lease_start > as_of` emit a pre-leased status warning.
  - `calc_renew_vs_relocate` (`calc.renew_vs_relocate@3`, was `@2`): discounts `downtime_months` and `overlap_months` month-by-month as incurred (`t = 0..M−1` at `discount_rate_annual ÷ 12`) rather than booking multi-month overlap or downtime as a day-one `t = 0` lump sum, and allocates multi-year overlap/downtime across annual `cash_flows` rows.
  - `calc_lease_vs_own` (`calc.lease_vs_own@4`, was `@3`): warns when all four ownership operating cost fields (`operating_expenses_annual`, `property_taxes_annual`, `insurance_annual`, `capex_reserve_annual`) are omitted while treating explicit `0` values as intentional, and warns when `own.tax` is supplied with `lease.upfront_costs > 0` and `upfront_costs_tax_deductible` left `false`.
  - `calc_dcf_pro_forma` (`calc.dcf_pro_forma@3`, was `@2`): rejects `general_vacancy_rate + credit_loss_rate >= 1`, warns when combined vacancy and credit loss exceeds `50%`, warns when any lease segment uses `gross` recovery while building operating expenses are `$0`, and states the fractional-first-month rollover leasing commission convention explicitly.

### Fixed

- `calc_cam_reconciliation` and `calc_cam_reconciliation_batch`: warn when a tenant's CAM charge exceeds `100%` of actual recoverable building expenses or when occupancy-weighted `pro_rata_share` exceeds `gross_up.actual_occupancy`; warn naming recoverable lines matching commonly excluded lease categories (capital replacements, roof/structural replacement, leasing commissions, debt service, depreciation, landlord income/franchise taxes); warn when `cap.reference_amount` exceeds `2×` the tenant's annualized controllable share (building-level cap reference entered in tenant-share field); and warn when `base_year` tenants exclude expense categories so `base_year_expenses` is checked on the same basis.
- `calc_debt_sizing`: warns when `min_dscr < 1.00` (or resulting `dscr < 1.00`), flagging day-one negative cash flow after debt service.
- `calc_rent_schedule`, `calc_hotel_metrics`, `calc_critical_dates`, `calc_tx_unequal_appraisal` and decimal-rate hints: explain monthly cent rounding in the `Monthly rent` trace step when `12 × monthly_rent` differs from `rate × area_sf` and warn on `< $3/SF/yr` annual rent inputs likely entered as monthly rates; warn on `< 5%` hotel occupancy or extreme ADR (`> $2,500` or `< $20`) and cite USALI 11th & 12th Revised Editions (12th effective January 2026); warn in `calc_critical_dates` when `expiration_date < as_of`; guard Tex. Tax Code §23.231 warnings for `tax_year < 2024` (effective January 1, 2024 under S.B. 2); and format `v / 100` decimal-rate error suggestions to 12 significant digits (`0.041` instead of `0.040999999999999995`).
- MCP `search` discovery and server instructions: adds everyday-language phrases (`borrowing amount`, `renewal notice`, `investor and sponsor split`, `CAM bill`, `buy or rent`, `stay or move`, `return on a deal`, `CMBS payoff penalty`, `roof pass-through`, `apartment loss to lease`, `10-year cash flow`), upgrades `searchCorpus` phrase/lead scoring, and clarifies standalone 87-county registry pack vs full 894-county FactLot OS coverage.

## [0.9.0] - 2026-12-21

### Changed

- Tangential double-root IRR detection and full calculator MCP schemas (`calc.irr@4`):
  - `calc_irr` (`calc.irr@4`, was `@3`): detects exact and off-grid even-multiplicity (tangential) IRR roots (such as `10%` on `[-1000, 2200, -1210]`, `-20%` on `[-1000, 1600, -640]` and `12.345%` on `[-1000000, 2246900, -1262139.9025]`) at stationary points of `NPV'(r) = 0` using the unsigned term-sum condition scale `Σ |CF_t| ÷ (1 + r)^t`, while rejecting near-tangential series with negative discriminant that do not touch zero.

### Fixed

- Hosted MCP `tools/list`: preserves 100% of nested `inputSchema` properties and full tool and field descriptions (zero trailing `…` truncation) across all 28 `calc_*` and `rules_*` calculators and `lease_comp_*` tools while keeping the full `tools/list` response comfortably under the 250 KB connector payload cap via compact JSON serialization and sentence-boundary summaries on non-calculator document and package tools.
- `calc_direct_cap`: warns when `cap_rate` falls outside the typical `1%–25%` commercial capitalization-rate range (for example `0.01%`) or when `price` implies a cap rate outside `0.5%–50%` on capitalized income.
- `calc_compare_proposals`: warns in `tenant` perspective whenever any proposal supplies `ti_allowance_psf > 0`, clarifying that `ti_allowance_psf` is not subtracted in the tenant view and that `tenant_upfront_costs` must be passed net of allowances.

## [0.8.0] - 2026-12-20

### Added

- Scoped calculator MCP tool pack (`?pack=calculators` and `?pack=calc`) on `POST /mcp` exposing all 26 deterministic `calc_*` tools, both `rules_*` statutory deadline tools and `report_create` (29 tools) so MCP clients with deferred tool loading or tool-count caps surface every calculator immediately.

### Changed

- Gold-standard and edge-case calculator audit (`calc.rent_schedule@2`, `calc.irr@3`):
  - `calc_rent_schedule` (`calc.rent_schedule@2`, was `@1`): lease expiration and monthly period boundaries now follow the commercial lease end-of-month convention (`leasePeriodEnd`: for a `startDay > 1` commencement, the `k`-th monthly period ends on `min(startDay - 1, daysInMonth(Y_k, M_k))`, so a 1-month period from `2026-01-31` ends on `2026-02-28` rather than `2026-02-27`, and Month 2 begins on `2026-03-01` with zero overlap or drift); negative percentage or fixed `$/SF` step-downs now emit an explicit step-down warning while negative rent rates remain rejected.
  - `calc_irr` (`calc.irr@3`, was `@2`): root bracketing now scans a `0.1%` (`0.001`) fine grid across `[-50%, 150%]` per period (`1%` outside that band) and subdivides intervals at critical points of `NPV'(r) = 0` via Rolle's Theorem whenever cash flows change sign more than once, finding closely spaced multi-root pairs such as `[0%, 1%]` on `[-100, 201, -101]` and sub-10-bp pairs such as `[0.02%, 0.08%]`.

### Fixed

- `calc_lease_remeasurement_asc842`: warns when an operating lease remeasurement writes the ROU asset down to `$0.00` (with gain recognized in P&L) and remaining straight-line lease cost is smaller than period interest on the remeasured liability, causing negative ROU amortization (`closing_rou_asset` temporarily growing positive before amortizing back to `$0.00`).
- `calc_npv`: constrains `rate <= 1` (`(-1, 1]`) in the input schema to match the decimal-rate unit policy and warns when a nonzero discounted sum smaller than `$0.005` rounds to `$0.00`.
- `calc_capex_recovery` and `calc_cam_reconciliation`: emit `"minimum": 0, "exclusiveMaximum": 1` directly in generated JSON Schemas for non-negative decimal rates (`interest_rate_annual`, `admin_fee.rate`, `cap.rate`), and `unitSlipIssues` tailors decimal-rate hints to each field's schema lower bound (`0` vs `-1`) without suggesting `v / 100` for `max_ltv`, `pro_rata_share` or `occupancy` values in `(1, 2)`.
- `calc_tx_unequal_appraisal` and `rules_tx_property_tax_protest_deadline`: reject whitespace-only `Adjustment.label` and `Adjustment.reason` strings, and accept late or supplemental Tex. Tax Code §25.19 notices delivered in `tax_year + 1` through `tax_year + 5` under the 30-day statutory rule with an explicit verification warning.
- Additional edge-case sanity warnings across `calc_dcf_pro_forma` (`exit_cap_rate` outside `1%–25%`, `purchase_price` unit mismatches, `free_rent_months_remaining > months_remaining`), `calc_renew_vs_relocate` (`downtime_months` or `overlap_months` exceeding `horizon_months`, `t = 0` booking disclosure), `calc_equity_waterfall` (distribution-before-contribution borrowing-rate IRR on a net loss), `calc_cam_reconciliation` (`> 2x` gross-up below 50% occupancy), `calc_lease_vs_own` (negative net sale proceeds), `calc_hotel_metrics` (`room_revenue > 0` with `rooms_sold == 0`, negative GOP), `calc_critical_dates` (`"following"` business-day roll pushing a notice deadline past expiration), `calc_exchange_1031` (no identified property received by the exchange deadline) and `calc_reconcile_dcf` (unmatched lines caused by combined differences).

## [0.7.0] - 2026-12-20

### Changed

- Gold-standard calculator, lease comparable and security hardening audit (`calc.reconcile_cam@3`, `calc.equity_waterfall@2`, `calc.prepayment_and_defeasance@3`):
  - `calc_reconcile_cam` (`calc.reconcile_cam@3`, was `@2`): `pro_rata_share` comparison no longer pre-rounds share differences to 6 decimal places before comparing against `tolerance.share`; differences are reported to 8 decimal places and compared at 12 decimal places, eliminating sub-ppm false passes and false failures.
  - `calc_equity_waterfall` (`calc.equity_waterfall@2`, was `@1`): LP and GP bucket distributions in each period use monotonic cumulative cent rounding in payment priority order and round `periods[k].cash_flow` to cents, preventing a `-0.01` residual on the last active tier when earlier buckets round up while ensuring every row foots to `$0.00`.
  - `calc_prepayment_and_defeasance` (`calc.prepayment_and_defeasance@3`, was `@2`): scheduled opening balances and maturity balloon use closed-form `remainingBalanceFactor` instead of a 600-step floating-point recurrence, eliminating cent drift and phantom balloons on fully amortizing loans (`amortization_months == remaining_term_months`).

### Fixed

- `lease_comp_validate` (`packages/tools/src/comps.ts`, `factlot.comps`): implied terms from `commencement_date` to `expiration_date` shorter than 1 month (`< 15` days) or above 1,200 months without `term_months`, negative `fixed_psf` step-downs that drive base rent below zero, and compounding escalations that overflow IEEE-754 float64 now report structured `value.*` validation issues (`valid: false`) instead of throwing `CalcInputError` or accepting out-of-range observed terms; `free_rent_months` equal to the term warns on implied terms as well as explicit `term_months` and states `NER is 0` when concessions are zero; `current_rent_psf_yr` outside `$1` to `$500` per SF per year warns on monthly-versus-annual unit slips.
- `calc_cam_reconciliation`: warns when `admin_fee` applies to a controllable-by-default line matching taxes, insurance or utilities, and rejects cap limits that overflow floating-point range at extreme `years_elapsed` with a structured `CalcInputError`.
- `calc_exchange_1031`: rejects `identified_properties[i].received_date` unless `received` is `true`, so a receipt date is never silently ignored.
- `calc_rent_schedule` and `calc_net_effective_rent`: guard against floating-point overflow on extreme compounding escalations over long terms with a structured `escalation.rate` or `escalation.amount` input error in both TypeScript and Python.
- `calc_compare_proposals` and `factlot.run_tool` (Python): collect all cross-field `usable_sf` / `load_factor` / `unit` issues in `compare_proposals` and format empty root error paths as `(root)` to match TypeScript.
- Interactive web calculators (`site/try/calculators.js`) and `tx_unequal_appraisal` report conventions: fix KPI bindings on `/calculators/1031-exchange/`, `/calculators/equity-waterfall/` and `/calculators/dcf-pro-forma/`, clarify annual CAM estimates label, and align `packages/reports/src/kinds/tx.ts` convention text with full-precision `percent_factor` cent rounding.

### Security

- Defensive security hardening across packages, Python SDK, MCP/HTTP server and Cloudflare Workers: PDF link URI validation and literal-string breakout escaping (`packages/reports`); prototype-safe, cardinality-capped `UsageMeter` and loopback-by-default bind with DNS-rebinding `Host` and `Origin` checks in open local mode (`@factlot/server`); streaming byte-capped request body readers, pre-body auth checks and telemetry rate-limit isolation (`deploy/cloudflare`); request-scoped `AsyncLocalStorage` isolation for registry, exchange, attestation and Worker `waitUntil`; `__proto__` and `Object.prototype` hardening in `inputShapeIssue`, `withoutNulls` and `unknownFields` (TypeScript and Python); `Origin: null` and cross-site `Sec-Fetch-Site` CSRF rejection on form POST routes; strict `401` with RFC 9728 `WWW-Authenticate` on malformed `/mcp` `Authorization` headers; outbound `AbortSignal.timeout` and bounded response streaming on Exchange fetches; constant-time Web Crypto `timingSafeEqual`; ZIP/XLSX entry-count and streaming decompression caps; `Strict-Transport-Security` on HTTPS Worker responses and JSON-LD script-breakout escaping; CI tracked-secret scanning, runtime `npm audit` and `pip-audit` gates, and `scripts/ops/security-probe.mjs`.

## [0.6.0] - 2026-12-19

### Added

- `audit_expense_portfolio`, the `expense_audit_portfolio` report (PDF and XLSX) and the `expense_portfolio_audit` MCP prompt: up to 50 landlord expense statements audited at once, for a tenant with many locations or a lease audit firm or tenant-rep broker acting for one. Each location is one `audit_expense_statement` run (the same function). The answer has, per location, the audit's summary, its findings in short form, a reference to its full result (digests of its input and result; `include_results` returns the whole result) and its own `package_items`; across the portfolio, totals by finding class, by check and by landlord, the locations ranked by dollars at stake, dispute deadlines in date order with days remaining from `as_of`, repeated issues (the same check failing at several locations, or across years for one landlord) and the locations whose input failed validation, each with its issues (the others are still audited). On the hosted API each location carries its own attestation, the one `audit_expense_statement` returns for that location's input, so each location's package is sent to its own landlord and checked on its own. Callers without a Pro or Team key get the summary (counts and totals); the one free full document covers a single audit, not a portfolio. The report counts one unit of the monthly report allowance for each location audited in full; the tool call is not counted. Python port and differential cases included.
- Attested results (hosted API): `audit_expense_statement`, `estoppel_prepare` and `rent_roll_certify` return an `attestation`, the hosted service's Ed25519 signature over a canonical digest (RFC 8785, SHA-256) of the tool and version, the inputs digest, the items (grades and figures included), the calculation and the leaf hash of every fact the items cite. `fact_package_send` takes it (`attestation`) unchanged; the FactLot record verifies the signature against the public keys published at `/.well-known/factlot-attestation-keys.json` (key ids, so keys can rotate) and that the package carries exactly what was computed, and records the package as attested or unattested; an attestation that does not verify refuses the send. `fact_package_status` returns `attestation` and `package_signature`, and the `expense_audit`, `estoppel_certificate` and `rent_roll_certificate` reports take `context.package_attestation` and print a verification line in the back matter. The service key is the secret `ATTESTATION_SIGNING_KEY` (optional `ATTESTATION_KEY_ID`, `ATTESTATION_PREVIOUS_PUBLIC_KEYS`); without it the tools work and return no attestation (`attestation: null` and a note on the hosted API, nothing on a local run). Python parity: `fact_package_send` and `fact_package_status`.
- The first full document free (hosted API): each free, email-verified account (an `fl_free_` key) gets one whole document in total across `audit_expense_statement`, `estoppel_prepare` and `rent_roll_certify`; the answer says it was the account's one free document and that later ones need Pro or Team, and the report built from the same arguments is whole for 24 hours. Pro and Team include these documents with the monthly allowance and no charge per document. The record is one Durable Object per account (`meter:freedoc:<account id>`, new `/freedoc` endpoint of the existing LIMITER class, no migration), taken with a reserve, commit and release so two simultaneous calls cannot both get it; it is forgotten when the address is deleted. Python port included. `account_status` and `account_usage` (paid callers) now carry a `documents` block.
- Estoppel signing: the tenant's answer page requires the signer's full name and title and a built-in electronic signature (consent wording with a version, UTC time, SHA-256 over the answered statements, no IP address); `fact_package_status` returns the signer, the signature record and, for each lender or buyer link, first and last opened, open count and who relied; reliance on an estoppel with disputed statements needs an acknowledgement and records which statements were confirmed and disputed; the `estoppel_certificate` report takes `context.estoppel_signature`. User-facing text says FactLot, not "the Record".
- `rent_roll_certify`, the `rent_roll_certificate` report (PDF and XLSX) and the `rent_roll_certification` MCP prompt: a commercial rent roll given as verified facts is checked line by line against the leases' verified facts (and a confirmed estoppel's answers) and each line graded (matches lease; matches lease and confirmed by tenant; differs, with both figures, the difference and the quotes; no lease supplied; not checkable, with the reason), with occupied and vacant area, occupancy, annual base rent as stated against as the leases yield, WALT (`calc.walt`), rollover by year, top-tenant concentration and flags. `fact_package_send` takes kind `rent_roll` (no answer step; the lender or buyer, and `relying_parties`, record reliance per line graded as matching, never on a line that differs, has no lease or could not be checked) and `estoppel_links`. The certifying party's certification, not FactLot, is what the lender or buyer relies on. Same plan gate as the audit tool.
- `estoppel_prepare`, the `estoppel_certificate` report and the `estoppel_certificate` MCP prompt: the standard statements of a tenant estoppel from verified lease facts (lease and amendment list with document fingerprints, commencement and expiration, current base rent and the next step, security deposit, free rent, TI allowance, options, and the statements only the tenant can confirm), each from the lease with its quote and page or marked tenant to confirm, with every gap and lease-versus-amendment conflict flagged and withheld. `fact_package_send` takes kind `estoppel` and `relying_parties` (a view link for each lender or buyer, who can record reliance on each statement the tenant confirmed, never a disputed one, and never as the sender or the tenant); `fact_package_status` reports the tenant's own versions and the reliers. Python port and differential cases in step. The tenant's signature, not FactLot, makes a certificate an estoppel.
- `expense_audit` reports use a new institutional PDF style (`packages/reports/src/institutional.ts`), built so other kinds can adopt it; every other kind's output is unchanged. Each finding of `audit_expense_statement` now carries `landlord_label` and `lease_label`, and its two figures are comparable totals (a fee-base finding shows the fee on the landlord's base and on the lease's, not the difference against zero).
- `audit_expense_statement`: a tenant's audit of a landlord's operating-expense (CAM) statement from verified facts only. Twelve checks (management or admin fee, cap, capital items, gross-up, pro-rata share, excluded categories, duplicates, base year or stop, arithmetic, year over year, the deadline to dispute or audit, audit cost-shifting). Each finding has a stable code, the landlord's figure, the figure the lease yields, the dollar difference, the fact ids with quotes and pages, the calculation steps, a confidence class and what a person must confirm; a finding with no verified lease fact behind it is never produced, and a check whose lease term is missing is listed as not run. `package_items` map each finding to a `state_ours` item for `fact_package_send`. On the hosted API with gating on, a caller without a Pro or Team key gets the summary only. New report kind `expense_audit` (PDF) and prompt `expense_statement_audit`. Python has the tool; reports are TypeScript only, as for every kind.
- `fact_package_send` and `fact_package_status`: send a fact package to a counterparty for confirmation through the Record (the first tools that make an outbound call), and read the answers. Nothing is sent without a named approver and `approval_confirmed`; the package must pass the `fact_package_verify` integrity checks; an item whose `fact_ids` are not in the package is refused. A service without the Record's application token (`FACTLOT_EXCHANGE_TOKEN`, or `EXCHANGE_TOKEN` on the hosted API) sends sandbox packages that do not count in the Record's measure. A package is sent for real only when the caller also has a FactLot account key (a paid `fl_live_` key or an email-verified free `fl_free_` key): the hosted API forwards a stable account id (never the key) and the Record cites it on every reliance it records. Any other call is a test, and the tool's answer says so and why. The Python package has both tools too (`factlot.configure_exchange`, `factlot.run_with_exchange_caller`).
- Guest keys on the hosted API: a key the maintainer gives to someone outside the subscription (`scripts/billing/mint-key.ts mint --guest`, or `guest <sub> <key-id>` for an existing key). It calls every tool at the plan's limits on its own allowance of lookups and reports, so neither side's use eats into the other's, and it has no account powers: the billing portal, key changes, connected apps, watch lists and the /account page answer `GuestKey` (403); `GET /v1/account` shows its own key only. Sign-ins made with it stay on its meter, and the subscription's own sign-ins, recovery and key limit never count or land on it. The subscription's account lists it, marked, and can revoke it.

- Hosted registry, pack of 2026-11-14: 1,099,275 parcels in 87 counties (were 909,732 in 62). New: Sacramento County, CA (20,053 commercial parcels, CC0), DeKalb County, GA (11,357, CC0), Marion County, IN (20,626, attribution to the City of Indianapolis/Marion County), Oakland County, MI (26,122, Oakland County open-data terms; no owner names), Wake County, NC (9,634, NC OneMap free and unrestricted use) and Allegheny County, PA (35,302, CC0; no owner names), and 19 more Utah counties (21 in all, 67,977 parcels, CC BY 4.0). New York City adds PLUTO lot and zoning facts, condominium units, recorded sales, ACRIS deeds and mortgages (organisation party names only) and Local Law 84 energy benchmarks; Denver adds Energize Denver energy benchmarks, and the Colorado Secretary of State attribution carries the State of Colorado disclaimer. The site, README, `llms.txt` (whose hosted paragraph now names each place briefly and points to /coverage/ and coverage.json), the coverage docs and map (two new insets: Indiana and Michigan, Georgia and North Carolina), the New York City and Denver pages' source lists and the MCP resource data follow the pack. The hosted end-to-end suite expects the free view of Brazos value history for a keyless run and the full history for a key, and adds Wake, Allegheny and New York City cases.

- factlot.com/connect/ has a REST reference (and `/connect.json` a `rest` block): for the routes used first (registry search, get, owned_by, entity search, resolve, coverage, the Texas candidates and deadline tools, `registry_lookup_batch`, `report_create` at `POST /v1/reports`, five calculators and `id_parcel`), the method and path, the required fields and one example body, generated at build time from the tool catalog and the test vectors; every example is checked against the tool's input schema and every path against the OpenAPI document.

- Texas registry: eighteen hosted counties. Bell (`tx-bell-cad`, 13,685 commercial parcels, data as of 2026-10-01) and Johnson (`tx-johnson-cad`, 4,416, as of 2026-08-10) join, each with roll years 2024 to 2026 (2024 and 2025 as value history); public record with no licence stated; no building records and no property pages. 323,785 Texas commercial parcels; 909,732 parcels in 62 counties in all; 91,641 Comptroller entities own a hosted Texas parcel. Tarrant County is still not served. `gen-texas-counties.ts` now takes the hosted Texas counties from `site/_data/hosted.json` instead of a typed list, and the Texas pages, README, `llms.txt`, the agent guide, the pricing page and the coverage docs follow from data.

- Reports: `property_sheet` (PDF or XLSX), one page for one parcel from `registry_get` run by the hosted API as the caller's own call (one lookup, gated for the caller's plan, one report): address, FactLot ID and the publisher's account number, owner of record when it is an organisation (or why there is none), the linked registered entity as the registry's match with its confidence, values by roll year with each file's as-of date (free: the current roll year, with the earlier years a Pro or Team key adds named), building and land facts, the next general Texas protest deadline under Tex. Tax Code §41.44(a)(1) labelled as the general rule, and every source with its licence or attribution. It takes the parcel's FactLot ID and nothing else.
- factlot.com `/try/`: after a lookup a plain summary comes first (address, owner or why there is none, values by year with their dates, building and land facts, sources), with "Download a one-page sheet (PDF)", "Open this property's page" (when the site serves one) and "Copy as text"; several matches list what tells them apart; a section explains using FactLot without an AI assistant.
- `registry_lookup_batch` (SDK, Python and hosted; REST `POST /v1/registry/lookup/batch`): up to 50 parcels in the loaded regions in one call, each item by exactly one of a FactLot URN, an account number with its county (`apn` with `state_fips` and `county_fips`, or a 5-digit `county_fips`), or an address with `registry_search_address`'s place fields, plus an optional `ref` echoed back. Each item is answered by the single registry tools (`registry_get`, `registry_resolve_parcel`, `registry_search_address`, then `registry_get` on the URN found) and comes back in input order as `found` (a compact cited row: account, property category, use code, improvement area, year built, the current roll year's value, the owner of record as `registry_get` gives it, citations, sources and their rights), `not_found` (the single tool's miss and coverage), `ambiguous` (an address with no single parcel to pick: `several_places`, `same_address`, `place_differs` or `no_exact_match`, with up to five candidate cards) or `error` (a wrong combination of fields, a malformed URN, or an item the registry could not answer; after five such items the rest are not attempted, and a call with no item answered fails with `RegistryUnavailable`; a schema fault in any item fails the whole call with `InputError`). An address is `found` only with the same street address and unit in the place it names, and never across counties when it names no city or ZIP code. The hosted API fans the single calls out to the registry service, at most four items at a time, so the registry Worker is unchanged. Hosted, it needs a Pro or Team key (`PlanRequired` otherwise, unmetered), reserves one lookup per item before it runs, and charges each item what its single call would be charged on its own (`isChargedAnswer`; a URN not in the registry as an account miss in its county); the rest is given back. One MCP request may make at most 500 registry service calls (`MAX_REGISTRY_CALLS_PER_MCP_REQUEST`; a lookup item counts 2, a Texas batch subject 1): a batch call past it is refused whole and counts nothing.
- `registry_tx_equity_candidates` (and the batch): each subject and candidate row adds `apn` (the district's account number), `local_use_code` and `value_per_sf` (the roll's value divided by its improvement area, to the cent). Optional narrowing, off by default: `same_building_class`, `same_local_use_code`, `local_use_codes`; the default rule is unchanged. `selection` adds `compared_files` (the files the compared values come from, with whether each is dated before July 25 of the tax year), `subject_summary`, `narrowing` and `steps` (parcels left by each step of the rule); `selection_rule` restates them. `selection` also counts the candidates by building class and by local use code (`class_counts`, `use_code_counts`). New warnings: a county tier left out under `limit`, a narrowing not applied or leaving fewer than `min_matches`, and `local_use_codes` for a subject with no use code. With a narrowing applied, the `calc_args` notice says the list is the default rule with the narrowing listed. The hosted pack stores the account number and use code per row (row version 2); until the next pack build they are null on the hosted API and use-code narrowing answers `RegistryUnavailable`. `report_create` (`tx_unequal_appraisal`) takes `context.candidates` and `context.selection_rule` and prints the fields of the subject and comparables as returned and sent (each row's value and improvement area checked against the calculation, value per SF computed by FactLot) and the candidate rule as applied (a `Sent_candidate_fields` sheet in the workbook).
- Field availability per hosted county, computed from the registry files (`packages/tools/src/fields.ts`, `factlot.registry.fields`): which fact groups a county holds (owner of record, owner mailing address, market and appraised value, building facts, neighborhood or class codes, zoning, recorded sales, deeds and mortgages, energy benchmarks, company-registry links) and for how many of its parcels, and its roll years with the value types and files of each. `registry_coverage` takes `fields: true` to return it per county (the hosted API from its next pack, which also adds a one-sentence `fields_note` to the default answer); `site/_data/fields.json` (`scripts/site/gen-fields.ts`) feeds a field table on `/coverage/`, a paragraph on each market and Texas county page, `coverage.json` and llms.txt.
- `registry_get` value history: each year names its value types, its file (source, file name shown URL-decoded, as-of date, the date the registry read it) and its roll (`preliminary` or `certified` where the file name or the Texas tax-year rule says so), with notes that state only what the files show (a read-dated file, a file dated after its roll year, years with no value, said on the older entry). The labels are made at answer time from the snapshots table, or on the hosted API from the pack manifest's `value_files`; stored records do not change. Property pages and `/try/` say "preliminary roll" where it applies.
- Registry address search (`registry_search_address`, SDK, Python and hosted): `address` is accepted for `query` (one of the two), and optional `state`, `city`, `postal_code` and `county_fips` mean what the same words after the comma mean (a state filters, the city and ZIP code order); `county_fips` (5 digits, or 3 with `state`) keeps the answer to that county, read from each parcel's URN. Each result carries `account`, `property_category`, `use_code`, `improvement_area_sf`, `land_only` (false when the roll records an improvement, true when it records an improvement area of 0, null when it records neither) and `unit` (from its label), from the parcel's current facts; never an owner. A miss carries `reason` (`state_not_loaded`, `county_not_loaded`, `no_street`, `street_type_alone`, `street_not_found`, `other_words`, `house_number_not_found`, `no_match`) and, for a street held without the house number asked for, `street` and `nearest_house_numbers`; each claim is read from the index, never from a label's city text, and a miss for an explicit `county_fips` the registry does not hold carries `county_loaded: false`. The city and ZIP code county table (`spec/registry/address-places.tsv`, `scripts/gen-address-places.py`) is built from registry parcel labels.
- MCP resources and prompts on the local and hosted servers: `factlot://coverage` (hosted registry coverage by place, from `site/_data/hosted.json`), `factlot://sources` and `factlot://sources/{source_id}` (each reviewed source's recorded licence, AI use, redistribution and attribution), `factlot://markets/{slug}` (a worked example per hosted market), `factlot://schemas/fact`, `factlot://schemas/tools/{tool}`, `factlot://spec/id` and `factlot://plans`, generated by `scripts/mcp/gen-resources.ts`; and the prompts `property_owner`, `owner_portfolio`, `parcel_value_history`, `tx_unequal_appraisal_candidates`, `lease_abstract_check` and `deal_math`. Reading them needs no key and uses no registry lookup.
- Hosted API: watch lists, off unless the Worker variable `WATCH_LISTS_ENABLED` is `true`. A Pro or Team subscription adds parcel, entity and building URNs to named lists (`watch_add`, `watch_remove`, `watch_list`; 200 subjects on Pro, 5,000 on Team), and after each registry update FactLot compares them and keeps what changed (newest roll year's values, owner of record, recorded documents, entity status, other facts, or a record that left the registry), read with `watch_changes` and optionally emailed once per update (`watch_alerts`, with a one-click stop link). Adding a subject counts one registry lookup; nothing else does. Free callers get `PlanRequired`, unmetered.
- Hosted registry: the registry Worker can read its pack from an R2 bucket (`PACK_BACKEND=r2`, off by default; the static-assets backend is unchanged), the live pack named by a checked pointer object, and `npm run sync:registry` releases a pack by uploading only changed files, verifying them, then switching the pointer, with `--switch`, `--rollback`, `--prune` and `--status`.
- Public property pages on factlot.com, off unless the Worker variable `PROPERTY_PAGES_ENABLED` is `true`: `/property/<county region>/<parcel id>` for each hosted parcel whose sources record `redistribution` as `permitted` or `attribution_required` (or are listed in `PROPERTY_PAGES_EXTRA_SOURCES`), showing the free view of `registry_get` with every citation, and sitemaps under `/sitemaps/properties.xml`; withheld counties get no page, and page views use no registry lookups.
- Hosted API: opt-in usage counters (`USAGE_COUNTERS_ENABLED`, off unless `"true"`) count requests by surface and path group, registry lookups by tool and region prefix, distinct callers by tier (hashed, as sketches), quota and plan refusals, checkout starts and completions, reports and model-tool calls, and `npm run ops:usage` prints yesterday and the last seven days.
- Hosted registry: six new hosted regions, New York City (five boroughs), Los Angeles County, San Francisco, the City of Boston, Denver and Connecticut, described on the site, README, docs, llms.txt and the account page from `site/_data/hosted.json`. Each source's licence, attribution and limits (no owner names in Los Angeles and San Francisco, the City of Boston only, older Boston values) are stated with it.
- Texas registry: `tx_travis --history-only <year>` reads Travis CAD's EARS submissions (Comptroller form 96-1051, tax years 2022 to 2025) as market value history only, by the county's `AJR` records with an account's categories added up. Values are the roll as submitted; EARS carries no appraised value.
- Hosted registry, ready for regions beyond Texas: a county whose parcels come only from a source covering part of it (Boston in Suffolk County) is recorded in the pack, and its misses and `registry_coverage` say which part is loaded. Entity registries other than Texas's are served in part the same way (the entities that own a hosted parcel).
- Pack builder: `--jobs <n>` packs each registry file in its own process and gives the same pack; a pack that would exceed the Workers static-assets file limit stops while building.
- Pack builder: `--parts-cache <dir>` reuses the regions whose registry file, options and pack code are unchanged since an earlier build (checked by a stamp and the cached files' hashes) and gives the same pack; `--seed-parts-cache` fills the cache from a finished parallel build.
- `site/_data/hosted.json`, written by `scripts/site/gen-hosted.ts` from the hosted pack's manifest, holds what the hosted registry serves; the home, coverage and MCP pages, README, docs and llms.txt state it between markers that the script rewrites, and the site tests fail when they differ.
- Texas registry: Harris and Dallas now carry value history for tax years 2022 to 2025 beside the 2026 roll (market and appraised value for Harris, market value for Dallas), loaded from each district's certified prior-year exports as value history only: no owner, address or coverage rows, so the current record is unchanged. County pages count these roll years.
- Hosted plan copy and messages now describe paid gating: the pricing page lists Pro monthly and yearly with checkout links and a Free, Pro and Team comparison; the history note and the `registry_get` and `registry_tx_equity_candidates_batch` tool descriptions say what a free call leaves out; quota and plan messages link `https://factlot.com/pricing/`.
- Texas registry: sixteen hosted counties. Cameron, Nueces, Galveston, Jefferson, Brazos, Midland, Ector, Grayson, Guadalupe and Kaufman join Harris, Dallas, Travis, Collin, Denton and Williamson on the hosted registry (305,684 Texas commercial parcels; 434,538 parcels in 43 counties with Maryland, DC and Utah; 88,176 Comptroller entities). Brazos holds roll years 2016 to 2026, Nueces 2021 to 2026, Galveston 2023 to 2026, Kaufman 2024 to 2026, Jefferson and Guadalupe 2025 to 2026. Midland has no values because its publisher's file has none. Tarrant County is still not served. The factlot.com Texas hub, county pages, README, llms.txt and coverage docs state the new figures.
- Texas proof pages on factlot.com: `/texas/<county>/` for the six hosted counties (hosted parcels, roll year and as-of date, source and recorded terms, what the tools answer there), worked examples at `/texas/harris/example/` and `/texas/dallas/example/` (cited parcel facts, the first ten default-rule candidates, and the `calc_tx_unequal_appraisal` input an agent would pass after review, with no computed result for a real property), a status table of other Texas districts on the hub, and a "What you would otherwise use" comparison on the pricing page. Figures come from `site/_data/texas-counties.json` and `texas-examples.json`, written by `scripts/site/gen-texas-counties.ts` and `gen-texas-examples.ts` from a built registry file.
- Paid gating on the hosted API, behind the `GATING_ENABLED` Worker variable (now set to `true` in `deploy/cloudflare/wrangler.jsonc`; nothing changes while it is unset or not exactly `true`). When on: keyless and free-OAuth `registry_get` answers keep only the current roll year in `value_history` and `history` and add `history_available` and `history_note`; registry batch tools (`registry_tx_equity_candidates_batch`) answer `PlanRequired` for free callers and are not metered; Pro can be billed yearly ($490 a year, Stripe price lookup key `factlot_pro_yearly_v1`, same limits as monthly Pro) through `/billing/checkout?plan=pro&interval=year`; `/v1/plans` lists the gating rules and the yearly price. Equity candidates stay available within the free daily lookups.
- On the hosted API with gating on, a free caller's registry_get (and the subject of `registry_tx_equity_candidates`) now says what was left out only when something was: `history_withheld` lists the earlier tax years removed from `value_history` (newest first) and their count, and a count of earlier `include_history` facts, never a value, citation or date; `history_note` states the same in words; `history_available: "pro"` appears with them. A parcel with a single roll year gets none of the three (before, every answer carried the same note). The `/try/` page shows the note with a link to the plans. The `registry_get` `as_of` description now says a dated lookup needs a Pro or Team key on the hosted API.
- `registry_get` keeps a parcel's newest 50 recorded sales and documents (`transaction.sale`, `transaction.deed`, `debt.mortgage_recorded`, `debt.mortgage_satisfaction_recorded`) in `facts` and in `include_history`'s `history`, in both SDKs; a parcel with more gets `recorded_facts_truncated` (kept, total, by predicate, years left out). New tool `registry_recorded_facts` (`urn`, `predicate`, `cursor`, `limit` up to 100) pages through all of them newest first with citations; on the hosted API it needs a Pro or Team key (a free caller gets `PlanRequired`, uncounted), and the free withheld counts of `registry_get` use the true totals. The pack keeps a capped parcel's lists in `g/<k>/r/` pages; a file with no capped parcel packs byte for byte as before.
- On the hosted API with gating on, a free caller's `registry_get` on a parcel (REST and MCP, keyless, free key or free OAuth) keeps, of its recorded sales, deeds, mortgages and mortgage satisfactions (`transaction.sale`, `transaction.deed`, `debt.mortgage_recorded`, `debt.mortgage_satisfaction_recorded`), only the newest sale or deed, whole, in `facts` and in `include_history`'s `history`, and adds `sales_withheld` and `documents_withheld` (a count and the first and last year left out; documents also counted per predicate; never a price, party, document number or date) with a one-sentence `sales_note`; a parcel with no such fact or a single one is unchanged. Pro and Team get every one. The property pages show the newest sale or deed when its source allows republication, the `/try/` page shows it with the note, and `/v1/plans` lists the rule as `gating.free_sales`.
- On the hosted API with gating on, a free caller's `registry_owned_by` (REST and MCP) keeps every row of the first three distinct parcels of the owner's portfolio in the registry's order, and `buildings` lists only the buildings of those parcels. When parcels were removed, the answer adds `portfolio_withheld` (distinct parcels: `count` left out and the portfolio's `total`; never a URN, label or building) and a one-sentence `portfolio_note`; a portfolio of three distinct parcels or fewer is unchanged, however many rows it has. A free `registry_get` on an entity is limited the same way: it keeps the entity's `owns` relationships to its first three distinct parcels in the registry's order (other relationships unchanged) and adds the same two fields, beside any history note. Pro and Team keys get every parcel. `/v1/plans` lists the rule as `gating.free_portfolio`.
- Free API key by email on the hosted API, off unless the Worker variable `FREE_KEY_ENABLED` is exactly `true` (now set to `true` in `wrangler.jsonc`; off, the endpoints answer 404 and `/account` shows no form). `POST /v1/keys/free` (`{email, accept_terms: true}`, always answers 202 `{sent_if_valid: true}`) or the form on `/account` emails one single-use link (30 minutes; opening it only shows a confirm page, the button redeems it) that shows a `fl_free_...` key once. One active free key per address (a new one revokes the old); only a salted hash of the address and a hash of the key are stored, never the address. A free key is a free caller: it has the free limits (60 requests a minute, 25 registry lookups a day, 3 reports a month) counted per key instead of per IP address, with paid gating's free rules (current roll year only, no batch tools, no `as_of`), the `anonymous` tier in `x-factlot-tier`, and no account, billing, model or paid tools. The free keys used from one IP address together share 100 lookups a day and its minute limit, and an address mints at most 3 keys a day. `/v1/plans` lists the option under `plans.free.free_key` when on; the pricing, Try and MCP pages show a link to it only then; the privacy notice and terms describe what is stored.
- Free key deletion (same `FREE_KEY_ENABLED` switch): `POST /v1/keys/free/delete` or the form on `/account` emails a single-use 30-minute link (sent only if the address has a key; the answer is the same for every address), and its confirm button deletes the key, every key it replaced, the address record and the report and key counters; `DELETE /v1/keys/free` with the key as bearer does the same without email.
- `rules_tx_property_tax_protest_deadline` (still `rules.tx.property_tax_protest_deadline@2`; every
  earlier field keeps its value): optional input `as_of` (default: the current date in US Central
  time), and in the result `as_of` (the date used), `status` (`open`, `passed` or `not_yet_open`),
  `days_remaining` (`null` once passed), `next_season` (`{tax_year, deadline,
conservative_file_by, basis}` for the next tax year when the deadline has passed, else `null`)
  and `notes` (what the rule does not cover, with the sections: §41.44(b)-(c-3) and §25.25). The
  warning that a notice delivered after April 15 moves the deadline now appears only while the
  deadline is open or not yet open.
- `calc_tx_unequal_appraisal` (still `calc.tx_unequal_appraisal@1`; no number changes): optional
  `label` (up to 80 characters) and `address` (up to 120) on the subject and each comparable,
  echoed as `subject_label`, `subject_address` and each comparable row's `label` and `address`;
  each comparable row adds `flags` (`{code, message}`: `value_psf_above_2x`,
  `value_psf_below_half`, `land_ratio_above_2x`, `land_ratio_below_half`, `missing_area`), facts
  about the inputs that never drop a comparable. Two new warnings: no adjustments at all (the
  median is unadjusted; quotes "appropriately adjusted" from §41.43(b)(3) and §42.26(a)(3)), and,
  with `normalize_by` `none`, a comparable area more than 25% from the subject's. The report
  validator accepts results with and without the new fields.
- `registry_tx_equity_candidates` and each answered subject of its batch: `calc_args`
  (`{tax_year, subject, comparables}` with exactly `calc_tx_unequal_appraisal`'s fields: `id` the
  FactLot URN, `label` the situs address, nulls left out, no adjustments; `null` when the subject
  has no value or roll year) and `selection_rule` (tax year, category, area and year bands with
  bounds, `min_matches`, `limit`, counts per tier, and a `notice` that the list is the default
  rule's output for the caller to review, not a selection by FactLot). The hosted API builds both
  from the registry service's answer when the service does not send them, so no registry
  redeploy is needed. Tool descriptions give the order: candidates, review,
  `calc_tx_unequal_appraisal` with `calc_args`, `report_create`.
- `rules_tx_property_tax_protest_deadline_batch` (still `@1`): optional `as_of` for every item;
  each item adds `status`, `days_remaining` and `next_season`; the result adds `as_of`, `notes`
  and `summary.by_status`.
- Reports: every `/v1/reports` and `report_create` answer has `billed` (`true` when the request
  counted against the month).
- Reports: new kind `tx_protest_deadline` (`ics` or `pdf`), built from FactLot's run of
  `rules_tx_property_tax_protest_deadline` on `tax_year`, `notice_delivered_date` and `as_of`, or
  of its `_batch` when `arguments` has `items` (one calendar for a portfolio, each event labelled
  by the item's `id`). Each notice gets two all-day events, the statutory deadline and the
  conservative file-by date, with the basis, the rule's statute text and verification, the status
  and days remaining, every warning and note, both Texas disclaimer sentences and the chapter 1152
  sentence in the description; reminders 30 and 7 days before the file-by date, and one an hour
  after generation when it is under 30 days away. A passed tax year gives the rule's
  `next_season` dates, with the passed year said in each description (`include_past: true` keeps
  the passed dates too). UIDs are stable per notice, tax year and event. Without `as_of` the
  status is measured from the generation day in US Central time. A batch item the rule cannot
  answer is a 400 `ArgumentsError` naming it; item ids go through the caller-text filter, which
  now passes the negated disclaimer ("not an appraisal or an opinion of value").
- Reports, Texas packet: a "Sources and rights" block (PDF after the grid; workbook on the
  Provenance sheet) lists each source document the citations name with its as-of date, URL and
  the publisher's rights word for word, from the new optional `context.sources` (the `sources` of
  `registry_tx_equity_candidates` as returned). Unknown rights read "rights not stated by the
  publisher: relay to the recipient"; comparables without a citation are named and kept.
- Site: a `/pricing/` page (the plan table, what counts as a registry lookup, cancelling and
  refunds, checkout links) and a `/texas/` page (the six hosted counties with parcel counts, the
  Texas tools, how to connect). A test checks the pricing numbers against `plans.ts`.
- Hosted API: a browser that opens `GET /mcp` (an `accept` header with `text/html`) gets a short
  page pointing to the connector steps; every other GET keeps the JSON-RPC 405. `HEAD /health`
  answers 200.

### Changed

- Calculator formulas, numerical stability and strict input validation across all 26 calculators and 2 rules (TypeScript, Python, REST, local and hosted MCP, and hosted reports):
  - Every calculator and rule input schema (including nested objects) now sets `additionalProperties: false` (`z.strictObject` in TypeScript, `strict()` in Python), rejecting unknown or misspelled fields and `null` on optional numeric/boolean fields instead of silently dropping them.
  - `calc.compare_proposals@3` (was `@2`): `ti_allowance_psf` is no longer subtracted from the tenant's effective occupancy cost (where `tenant_upfront_costs` already represents tenant out-of-pocket costs net of TI); it continues to reduce the landlord's net effective rent, while `other_concessions` reduces both sides.
  - `calc.exchange_1031@3` (was `@2`): under Treas. Reg. §1.1031(k)-1(c)(1), a replacement property received on or before the 45-day identification deadline (`received_date <= identification_deadline`) satisfies identification without a separate written `identified_date`; `received_date < relinquished_transfer_date` is rejected.
  - `calc.lease_remeasurement_asc842@3` (was `@2`): each period's `closing_liability` is computed directly as the cent-rounded present value of remaining future lease payments (`j > k`) at the periodic discount rate, with `interest = closing_liability - (opening_liability - payment)`, eliminating final-period amortization drift on long leases and negative final-year interest on FASB ASC 842-20-55 Example 3 Case B.
  - `calc.capex_recovery@2` (was `@1`): `level_payment` amortization uses the exact remaining-balance factor and cumulative payment rounding (`round(k * rawPayment, 2) - round((k - 1) * rawPayment, 2)`), eliminating final-year principal rounding spikes; adds optional per-tenant `remaining_lease_years` and `clause` (`"useful_life"`, default, or `"lesser_of_useful_life_or_term"`).
  - `calc.multifamily_rent_roll@2` (was `@1`): lease term inference from `lease_start` and `lease_end` uses calendar anniversary and month-end clamping (`2028-02-29` to `2029-02-28` = 12 months; `2026-07-31` to `2027-06-30` = 11 months), and `lease_end < lease_start` is rejected even when an explicit `lease_term_months` is supplied.
  - `calc.debt_sizing@4` (was `@3`): a 0% interest-only loan (`rate_annual: 0`, `interest_only: true`) with `min_dscr` alongside `max_ltv` or `min_debt_yield` sizes cleanly from the binding finite constraint and reports `dscr: null` instead of failing on `0 / 0`, while `min_dscr` alone on a 0% IO loan returns a `CalcInputError`; `annuityRate` uses cancellation-free `expm1`/`log1p` evaluation at ultra-low nonzero rates.
  - `calc.tx_unequal_appraisal@2` (was `@1`): `after_percent_value` multiplies `normalized_value` by the unrounded `1 + sum(percent_adjustments)` factor before rounding to cents (still reporting `percent_factor` rounded to 6 decimals), avoiding 6-decimal intermediate truncation error on high-value parcels; the `tx_unequal_appraisal` report validator and workbook (`packages/reports`) match the unrounded percentage factor.
  - `calc.critical_dates@2` (was `@1`): multi-option renewal term expirations anchor to `firstRenewalStart + k * term_months - 1 day` so month-end dates do not drift across successive options, and a warning is emitted when a notice deadline precedes `commencement_date`.
  - `calc.hotel_metrics@2` (was `@1`): `gop_margin` and `noi_margin` return `null` (with a warning) instead of `0` when `total_revenue` is `0`.
  - `calc.prepayment_and_defeasance@2` (was `@1`): rejects `treasury_rate_annual + spread_annual >= 1` and uses cancellation-free `annuityRate` at ultra-low nonzero rates.
  - `calc.lease_vs_own@3` (was `@2`): uses cancellation-free `annuityRate` and `remainingBalanceFactor` at ultra-low nonzero loan rates and clarifies the §1250 straight-line depreciation recapture basis in the tool description.
  - `calc.amortization_schedule@2` (was `@1`): uses cancellation-free `annuityRate` at ultra-low nonzero interest rates.
  - `calc.reconcile_dcf@2` (was `@1`): reports `irr` to 8 decimals and evaluates `round(abs(factlotIrr - workbookIrr), 12) <= tolerance.irr` so default `0.0001` (1 bp) tolerance is neither masked by 6-decimal display rounding nor tripped by IEEE-754 binary subtraction noise.
  - `calc.reconcile_cam@2` (was `@1`): when FactLot and workbook tenant lists differ, `total_billed` compares the sum across matched tenant pairs rather than mismatched roster totals.
- Hosted API: a free caller's `registry_tx_equity_candidates` answer no longer lists, in `sources`, the earlier roll files that only the withheld years of the subject's value history cited, so it names no withheld roll year (as `registry_get`'s free answer does not). The `registry_get` and `registry_recorded_facts` descriptions now say that without a Pro or Team key the hosted API keeps only the newest recorded sale or deed, where they said the newest 50.
- Site, terms, README and `llms.txt`: the registry download licence ($2,400 a year per state file) is no longer offered; Enterprise (private deployment and invoicing, by quote) stays. The terms take effect 19 November 2026 with a revision-history entry for this and the Enterprise wording of pull request 39.
- factlot.com no longer has an address lookup. The `/try/` page, the `/lookup/` pages and the home page's lookup form are withdrawn: the hosted registry covers 62 counties (18 of Texas's 254), commercial parcels only, so a form that took any address answered most addresses with nothing, or with a parcel of the same street address in another county. `/try/` and `/lookup/` (with any query, on either host) now answer 301, dropping the query, to `/texas/` and `/coverage/` respectively, with `no-store`, `no-referrer` and `noindex`, and look nothing up; `/search` goes to `/coverage/` too. Links, buttons and copy that pointed at the lookup are gone from every page, `llms.txt`, the README, `connect.json` (`lookup_pages` removed; `/connect/` now sends a program without a connector to the REST reference) and `robots.txt`; the site's navigation button is "Get started" (`/connect/`). Property pages, the registry tools over REST and MCP, and their metering are unchanged. Property pages render version 5.

- Registry address search (`registry_search_address`, SDK, Python and hosted): the counties a city or ZIP code lies in now come from the US Census Bureau's 2020 ZCTA to county and places by county files as well as from registry labels (`spec/registry/zip-counties.tsv`, `spec/registry/census-place-counties.tsv`, `scripts/gen-address-places.py --census`). A miss whose city or ZIP code lies wholly in counties the registry does not hold says so first, naming those counties and the counties held in that state, with `place_counties` (a city or ZIP code never filters, so this is a miss inside loaded coverage, an answer that found nothing as on any other miss; a withheld county is said not to be served); one that lies partly in such counties names them. A result whose own label names neither the city nor the ZIP code asked for, and whose county is outside every county the tables know that place lies in (in the result's state), carries `place_differs: true`, and when every result does and the place's counties are known, the answer adds `note` ("these matches are outside the counties … lies in") and `place_counties`. A state's code is never read as a city, nor a state's name when no state is named.
- Hosted end-to-end suite (`npm run test:hosted`): it prints up front the registry lookups, reports and model calls a run spends; makes the real lookups in the hosted regions before any other registry call; stops the registry checks with one failure when the lookups run out (a 429 `RegistryQuotaExceeded`, or a quota header at 0) instead of failing every later check; expects PlanRequired from the registry batch tools and `registry_recorded_facts` without a Pro or Team key and their answers with one; has `--no-reports` (or `FACTLOT_E2E_NO_REPORTS=1`) to skip every call that builds a report or calls a model-backed tool; and prints the quota left from the response headers. It checks `registry_recorded_facts`, `registry_tx_equity_candidates_batch` and `registry_lookup_batch` against the hosted pack, and its search expectations follow the stated order of parcels sharing one label (largest improvement area first, then URN). Its hosted cases are in `scripts/e2e/hosted_cases.ts`.
- `registry_search_address`'s description now says the last tie-break among parcels of one label: URN order.
- Hosted API: a 404 for a path under `/v1/` that matches a REST route once case and separators are normalised, or that is a tool name (`/v1/report_create`, `/v1/registry_get`), names the route in `did_you_mean`, `next` and the message; reports and model-backed routes are named only while they answer.

- Hosted API: registry answers that find nothing are not counted as lookups, on every plan, over REST and MCP: `registry_search_address` and `registry_search_entities` with an empty result list, `registry_owned_by` with no parcels, `registry_resolve_parcel` and `registry_resolve_external` with `urn: null`, and in the batch tools a `registry_lookup_batch` item that finds nothing inside loaded coverage (a URN not in the registry included) and a `registry_tx_equity_candidates_batch` subject not in the registry inside loaded coverage. In an MCP batch only the calls that found something count. A `registry_get` or `registry_tx_equity_candidates` NotFound inside loaded coverage is also an answer that finds nothing. Such answers, items and subjects carry `counted: false`, set only after the meter confirms the lookup was given back; so do the coverage misses of the five tools above and of `registry_lookup_batch` items. An hourly limit bounds them, item by item: 60 an hour per IP address without a key, a further 60 an hour shared by the free keys used from that address, 600 on Pro and 3,000 on Team (a free sign-in connection has its own 60 an hour, shared by the connections started from one address); past it, until the hour ends (UTC), each counts and carries `counted: true` and `counted_note`. The per-minute limit applies as before. `/v1/plans` (`quotas.counted`, `quotas.batch`, new `quotas.empty`), the pricing page, the pages that take the plan facts, README, docs, llms.txt and the terms state the rule; usage counters record answers that found nothing by tool and outcome (`lookup_empty`), and `npm run ops:usage` shows them.

- Plan rules are stated once: `PAID_ONLY` in `deploy/cloudflare/src/plans.ts` lists everything on the hosted API that needs a Pro or Team key (value history before the current roll year and superseded facts, `registry_get` with `as_of`, `registry_tx_equity_candidates` with `tax_year`, recorded sales and documents beyond the newest and `registry_recorded_facts`, an owner's parcels beyond the first three in `registry_owned_by` and on an entity record, the registry batch tools, the model-backed tools, the account tools); a router test checks each entry. The optional free key is described as the code meters it: requests and lookups on its own meter within shared per-address ceilings, reports per email address and per IP address. `/v1/plans` serves it as `gating.paid_only` and the `factlot://plans` resource as `paid_gating.paid_only`; the free and paid plan notes in `/v1/plans` name `as_of` and `tax_year`. The site's pricing, home, MCP and Try pages take it, how a lookup is counted, the prices and the checkout links from `site/_data/plans.json` (`scripts/site/gen-plans.ts`), and the same script rewrites the two sentences in README.md, `docs/getting-started.md`, `docs/agents.md` and `llms.txt`.
- `registry_owned_by` says in its description that on the hosted API a call without a Pro or Team key gets the first three parcels. The `owner_portfolio` prompt says the same, and the `tx_unequal_appraisal_candidates` prompt says that a named `tax_year` needs a Pro or Team key.
- Site and docs: one checkout host (`factlot.com/billing/checkout`, as `/v1/plans` gives it); the home page lists the yearly Pro price and the optional free key; `/try/` states how lookups are counted (a call inside loaded coverage that finds nothing still counts); the registry download licence no longer promises a weekly refresh; MCP resources and prompts are described as hosted, with the local server gaining them in its next release, and the install pages say the local package is release v0.5.0; the Claude connector path is Customize, Connectors, + Add, Add custom connector everywhere; `/security/` and `docs/security.md` cover free key records and the daily usage totals; `/connect/` says a free key uses the same header as a paid key; `server.json` carries the v0.5.0 `.mcpb` SHA-256; README, `llms.txt` and `docs/agents.md` state the Texas counties with more than one roll year from `site/_data/texas-counties.json`.

- `/coverage/`: the hosted count, and each hosted county's parcel count and as-of date, now come from the pack's manifest (`site/_data/hosted.json`), the same source as `registry_coverage`, so the map counts Suffolk County (the City of Boston only) as hosted. Counties built only in the open-source pipeline are listed apart, as "Built in the open-source pipeline, not on the hosted API".
- Registry address search (`registry_search_address`, SDK, Python and hosted): every spelling of a numbered street is searched at once ("Fifth Avenue", "5th Ave" and "5 Avenue"; "Forty-Second St" as "42nd St"; Sixth Avenue and "Avenue of the Americas" as Manhattan's roll writes them, "AVENUE OF THE AMER"; "Eye St" as "I St"; "3rd St" as San Francisco's "03RD ST"), instead of the bare form only when nothing else matched; a house number also matches a lot whose label starts with a house-number range holding it, on the same side of the street when both ends share their parity and every number between when they do not (a range spanning 500 numbers or more is none; in Queens, NY a hyphenated house number is one number); a query without a comma whose street line ends in a city the city table knows and its state reads that place as if a comma came before the city, keeping a bare unit number in the street line, the street line as asked as an exact address, and the unit as asked. A number of 4 or 6 to 8 digits where a ZIP code goes ("6103.0", "60701822", as some Connecticut labels have) is passed over, so the city and state before it are still read, and 9 digits are ZIP+4 without its dash. Matches of the words as written come first in each place group, then the other spellings, then house-number ranges, a parcel whose label names the unit the query names comes first (a unit never filters), and parcels sharing a label come largest improvement area first and land only last; of a label shared by more than twice the limit, the first by URN are ordered, so a search reads at most twice its limit of records. A miss now says which kind it is: the state or county is not loaded, every county known to hold the named city or ZIP code is not loaded, no address on the street is in the index, the house number is on the street but not with the query's other words, or the street is held but not that number (with the nearest numbers on it), and that a house or a condominium unit owned by a person is not in the registry. Hosted packs list range lots under "R:" keys; a pack built before has none, and there a number inside a range finds what it found before.
- Hosted site: the public property pages are switched on (`PROPERTY_PAGES_ENABLED` is `true` in `deploy/cloudflare/wrangler.jsonc`). `PROPERTY_PAGES_EXTRA_SOURCES` lists the Texas appraisal districts whose parcels get a page (Harris, Dallas, Travis, Collin, Denton, Williamson, Cameron, Grayson, Midland); Tarrant, Ector, Brazos, Galveston, Guadalupe, Jefferson, Kaufman and Nueces have none. A page shows no owner, entity or other parcels when the owner of record is written as an estate, heirs, a personal trust or a named trustee, and counts an entity's other parcels once each.
- Hosted API: the free API key by email is switched on (`FREE_KEY_ENABLED` is `true` in `deploy/cloudflare/wrangler.jsonc`).
- Hosted API and site: the usage counters are switched on (`USAGE_COUNTERS_ENABLED` is `true` in `deploy/cloudflare/wrangler.jsonc`). The privacy notice and the security page now say that page views and API calls are counted in daily totals (by page group, tool and kind of caller, with an estimate of distinct callers from a daily-rotating hash) instead of saying the site uses no analytics.
- Hosted API, paid gating: `registry_tx_equity_candidates` with `tax_year` now needs a Pro or Team key (`PlanRequired`, not metered). Naming an earlier roll year returned that year's values for the subject and every candidate, in the counties that hold a full roll per year, which is value history. Without `tax_year` the tool is unchanged and uses the newest roll year with values. `/v1/plans` lists the rule as `gating.candidates_tax_year`.
- Registry: the `co-sos-entities` source's attribution now ends with the State of Colorado's disclaimer, word for word as data.colorado.gov/terms requires, so an answer that cites a Colorado entity fact carries it (before, only the site showed it). Registry files built earlier keep the short attribution until they are rebuilt or the source row is rewritten with `Registry.add_source`.
- Registry privacy: `is_organization` now rejects names that carry a natural person inside an organisation-style wrapper (estates, living, revocable, family and other personal trusts with the rolls' abbreviations, trustees named in person, and a company followed by any of these), while banks and trust companies as trustees, numbered land trusts, statutory, business and realty trusts and boards of trustees of institutions stay organisations; deeds and mortgages keep their documents and replace each withheld party with a count by kind (`<role>_withheld`), and `maintain --purge-persons` and the privacy scan apply this to files built earlier.
- Registry address search (`registry_search_address`, SDK, Python and hosted): a query that finds nothing is searched once more with the ordinal endings of its street numbers dropped, so "136 W 42nd St" finds a parcel a roll writes as "136 WEST 42 STREET" (New York City, Travis County). A match as written still wins; the first word of the query is left as it is.
- Hosted API, paid gating: `registry_get` with `as_of` (the record as it stood on an earlier date) is value history, so a call without a Pro or Team key now answers `PlanRequired` and is not metered; before, a free caller could read earlier roll years one date at a time. The same call without `as_of` is unchanged. `/v1/plans` lists the rule as `gating.dated_get`.
- Hosted API: **reports are open.** `report_create` is listed over MCP, `POST /v1/reports` builds
  the document, and `/v1/plans` shows `reports.available: true` with the monthly allowance (3 free
  per IP address, 50 on Pro, 1,000 on Team). The 0.5.0 notes below describe the state at release,
  when reports were deployed but closed.
- Public copy: the terms, privacy notice, security page and docs now say that a report file is
  kept for 24 hours (then deleted) and that two tools, `doc_extract_lease` and `report_narrative`,
  send what you submit to a model provider; reports are listed in the tool lists, plans, setup
  guide and Texas protest-kit docs.
- Site: the home page's registry figures are the hosted ones (349,869 commercial parcels, 33
  counties, 6 Texas counties); the self-hosting totals are a separate, labelled line. The top nav
  has Texas and Pricing (`/pricing/`); `/#pricing` still works. The status and assurance pages
  cite the live suite's run of 8 November 2026 (4,635 checks passed, 0 failed).

### Fixed

- `calc_rent_schedule` (`calc.rent_schedule@1`) and `calc_renew_vs_relocate` (`calc.renew_vs_relocate@2`): negative `fixed_psf` step-downs that would drive scheduled rent below zero now fail with `CalcInputError`.
- `calc_net_effective_rent` (`calc.net_effective_rent@1`): emits a warning when landlord TI and leasing commissions exceed rent (`net_effective_rent_psf < 0`).
- `calc_irr` (`calc.irr@2`): emits a warning when non-conventional cash flows (more than one sign change) yield only one root inside `[-99.99%, 1000%]`, noting that additional roots may exist outside that interval.
- Calculator pages (`site/_content/calculators/*.html`), interactive browser calculator UI (`site/try/calculators.js`), Claude Code plugin skills (`plugins/factlot/skills/*`), and Excel reconciliation workbooks (`examples/reconciliation/*`): aligned every formula description, convention note, input field name (`improvement_area_sf`, `capex_reserve_annual`, `lease_up_costs`), and result renderer with the calculator catalog and regenerated all 8 tie-out workbooks with zero differences across 341 rows.
- Terms of service, section 4: the Free plan's description no longer says every document tool is included. It now states that the expense audit, estoppel preparation and rent roll certification tools return a summary without a Pro or Team key and that a free key verified by email gets one whole document in total. Effective 28 November 2026, with a revision-history entry; a correction of the description only, with no change to the service.
- Wording of the free plan (pricing page, home page, `llms.txt`, README, `GET /v1/plans` with gating on, and the `factlot://plans` resource): it no longer says every document tool is free. Without a Pro or Team key, `audit_expense_statement`, `audit_expense_portfolio`, `estoppel_prepare` and `rent_roll_certify` return a summary (a free key verified by email gets one full document in total across the first, third and fourth), and `doc_extract_lease` and `report_narrative` need a Pro or Team key. No behaviour changed.
- `calc_reconcile_dcf` (Python): a DCF input with several base-year leases that lack their base-year expense now reports every one, as the TypeScript schema does (differential seed 3 found 2 issues against 1). The differential generator no longer crashes on seed 4 (a line's `controllable` flag removed twice).
- Privacy notice (effective 20 November 2026) and security page: describe connecting an app through the hosted sign-in page (what a connection stores, the page's two cookies) and fact packages sent with `fact_package_send` (what the Record keeps, who can read it, how to have it deleted), and list Supabase and Vercel, which host the Record, among the subprocessors.
- Tool descriptions state what a tool does and no longer address the model: "Call before storing or sharing facts" (`fact_validate`), "Call before sharing a comp" (`lease_comp_validate`), "READ THE CAVEAT" (`lease_comp_search`), "Call it before concluding…" (`registry_coverage`), "relay them" (the equity-candidate tools and `registry_lookup_batch`), "Cite rule…" (the Texas deadline rules), "show every finding to the person" (`audit_expense_statement`), "OCR it first" and "Restrict predicates" (`doc_extract_lease`), and the `confirmation.by` field of the document tools are reworded as statements. No tool's behaviour changes.
- `report_create`: the published input schema gives `input` and `arguments` a type (`object`). They had none, which MCP clients and directories that require a type on every parameter flagged. What the tool accepts and its error messages are unchanged.
- Hosted API sign-in page (`/authorize`, the page Claude and other header-less MCP clients open): a page left open no longer ends in "expired". It works for an hour (was ten minutes): the OAuth library fixes its consent transaction at ten minutes, so the Worker stores that transaction and its browser-binding cookie for an hour. After that, or when the transaction is gone for another reason, pressing Connect (or the free tier, or Cancel) opens a fresh transaction for the same authorization request and, in the browser that opened the page, finishes in that same step; another browser gets the page again. The page posts its own `/authorize` query back, which is accepted only when it matches the digest stored with the page (anything else is refused, so it cannot send the browser elsewhere), and a random HttpOnly `__Host-` cookie ties the one-step finish to the browser. A page already used says so, with a Start again button for the same request. The page itself is simpler: the key box is focused and first, Enter connects, a pasted key may carry spaces, line breaks or a `FACTLOT_API_KEY=` or `Bearer` prefix, Enter in the email box sends the email link, a free key is pointed at the free tier, and the free tier, email link and plan text are shorter and below it. Codes, tokens and emailed links keep their lifetimes. `npm run test:workerd` signs in through the page.
- `registry_tx_equity_candidates` (and the batch), `selection.compared_files`: a file whose only date is the day FactLot read it (its as-of date is that day, as for Collin, Denton and Williamson) now has `as_of` and `before_certification_deadline` null instead of answering the July 25 test from the read date. Each file adds `read_on`, the day it was read. A file dated by its publisher is tested by that date however late it was read. The list still holds only the files the subject's and the returned candidates' value citations name; tests now cover both.
- Hosted API: an owner or party name that carries a contact or account marker (C/O, CARE OF, ATTN, FBO, IRA, CUSTODIAN, U/W, a leading "%") is withheld whole, with its ownership link, because the person a marker introduces is not read reliably; this also hides some organisations ("<CO> LLC C/O <MANAGER> LLC") until the registry files are purged with the corrected rule.
- Hosted API: an owner of record that reads as a natural person under the answer-time rule (`nameReadsAsPerson`: personal trusts such as "DOE, JANE CO TRUST", trustees named in person, estates, bare names) is taken out of every answer with the ownership link drawn from it, and so is any deed or mortgage party name that reads as a person (counted in `<role>_withheld`). The registry files still hold some such names until they are purged with the corrected rule.
- Hosted API: no owner or entity mailing address is served any more, to any caller, on any route (REST, MCP, batch, reports, lookup and property pages). A mailing address could carry a natural person's name on its first line with no "ATTN" or "C/O" marker, which the registry's ingest scrub does not catch; the facts stay in the registry files until they are cleaned, and the API takes them out of every answer.
- Registry, Connecticut: situs addresses carry a repaired ZIP code. The statewide layer stores ZIP codes as numbers, so labels showed floats and lost leading zeros (`Hartford CT 6103.0`, `Waterbury CT 67021915`); `ct_parcel_cama.zip_code` restores the leading zero, formats ZIP+4 and leaves out a property ZIP that is not a Connecticut one. Takes effect when `ct.db` is rebuilt.
- Texas county pages: Travis and Dallas say what their earlier roll years are (Travis: the rolls as submitted to the Comptroller, market value only; Dallas: market value only), under the roll-years table.
- Utah registry: the UGRC LIR reader now yields one record per parcel when a county file has several rows for it (one per building, or a repeated polygon part), so a parcel no longer gets two current values for one fact: building area is summed over its distinct buildings, year built is the earliest, market value is taken once (none when rows disagree), the category follows F2, F1, B with every row class kept in the use code, and parcels with one row are unchanged.
- `registry_search_address` (SDK, Python and the hosted Worker alike) now uses the place after the street line: a state named after a city ("Chelsea, MA") keeps the answer to that state, filtered before the limit, and the ZIP code and city order the matches (same ZIP code, then same city, then the rest) without filtering; when the street line matches only elsewhere it answers a miss whose coverage says what the registry holds in that state (for Massachusetts, the City of Boston only). Before, "500 Broadway, Chelsea, MA 02150" returned a Maryland parcel first. A ZIP code never filters or overrides a state (published labels carry malformed ZIP codes, and a label used as the query still finds its parcel); suite, floor and box text and a bare state with no city are ignored; a query without a comma is searched as before; no pack rebuild is needed.
- Registry: an `owns` link is current only when it comes from the document of the owner-of-record fact the record shows (the newest current one), in both SDKs and so in packs built from now on. A district loaded as one source per roll year (Brazos, Galveston, Guadalupe, Jefferson, Kaufman and Nueces in the Texas file) listed every roll year's owner as current: a former owner on the parcel, the parcel in the former owner's `registry_owned_by`, and each parcel once per roll year in a portfolio. `as_of` lookups apply the same rule on the date; prior-year links stay as history. The quality audit now fails when a parcel has current `owns` links from more than one entity, or one link twice, with counts by county.
- Hosted API: HEAD (and any method but GET) on the one-time claim URL `/v1/billing/claim/<token>` and on `/billing/success` now answers 405 and no longer redeems the checkout session, so a link prefetcher or probe cannot burn the key.
- Hosted API: an `Authorization` header that is present but not `Bearer <token>` (a `Token` scheme, a bare key, `Bearer` alone) now answers 401 with `WWW-Authenticate: Bearer` instead of silently serving the free tier. It does not count against the rejected-key limit. `/mcp` keeps its OAuth handling and public pages ignore the header.
- `doc_extract_lease`: PDFs are limited to 5 MB (was 10 MB; MCP requests with a PDF to 8 MB, was 15 MB) and page reading stops with 422 `PdfTooSlow` after 20 seconds, checked between pages. pdf.js offers no cap on decompressed stream size; page and character caps still apply.
- Hosted API: a paid checkout session older than a year can no longer be redeemed for a second key (the already-shown claim now outlives the 365-day KV marker, and sessions older than the marker answer 410).
- Documented that Workers Logs cannot redact URL paths, so tokens in `/account/recover/`, `/v1/billing/claim/`, `/authorize/email/` and report download paths are logged (note in `wrangler.jsonc`).

- Hosted API: free OAuth connections (header-less clients that sign in on the free tier) started
  from one address now share that address's daily registry lookups and monthly reports, instead
  of each connection bringing its own; free connections made before this change sign in again
  once. Keyless calls keep their own per-address allowance.
- Hosted API: an MCP batch in which two requests share an id is refused with -32600 before
  anything is metered (answers are matched to calls by id).
- Texas source configs for 13 appraisal districts are formatted like the rest of the repository
  (CI's format check failed on them).
- Registry privacy: an owner of record that is a surname with two initials and a business word
  ("SMITH J R PROPERTIES") is read as a person, and more given names are recognised in trade names.
  An organisation whose name reads as a person's or a family's ("JOHN SMITH LLC", "SMITH FAMILY
  LP") keeps its name, but its mailing address (owner or entity) is no longer stored or served,
  since it is most often a home; `maintain --purge-persons` removes such addresses from existing
  files, and `audit` reports any left as a violation.
- Hosted registry packs: every county the hosted registry withholds (Tarrant, 48439) is excluded
  from every pack whether or not `--exclude-county` is given; `deploy:registry` refuses a pack
  that serves one or does not record it as withheld; the registry Worker answers nothing of one.
  The file limit is 100,000 (Workers Paid). `pack.ts` runs the new privacy scan
  (`python -m factlot.registry.privacy_scan`) on every file and refuses one with a person owner or
  a personal-style mailing address, and takes `--suppress <file>`: a private removal list of
  subjects and owner names that are not served (`check_pack.ts` takes the same flag).
- Reports, `critical_dates` calendar: a notice deadline that `business_day_roll` moves to a later
  business day is now dated on its contractual date (the later date is described, not
  scheduled), each event carries the tool's warnings about its dates, and a deadline under 30
  days away gets a reminder an hour after generation as well as the 30-day one.
- Reports, caller text: the advice filter matches whole advice phrases ("you should", "is worth",
  "worth $", "appraised at $…", "protest your", "savings of"…) instead of word stems, so names
  such as Worthington Plaza, First Savings Bank or Protestant Church and terms such as appraisal
  notice, protest packet or tax protest are no longer refused. The error names the phrase.
- Reports, Texas workbook: the Grid notice no longer makes Excel autofit row 2 to 256 pt (it is a
  merged row of set height; only the header row and comparable column are frozen), and the
  caller's title and prepared-for line are printed on ReadMe and Grid.
- Reports, PDF: a table with more than 10 columns (the debt-sizing stress table) is laid out on
  landscape pages, and columns are sized so a number is never broken across lines.
- Reports, numbers: one convention in every PDF and workbook (money to the cent with the sign
  first, percentages to two decimals, ratios to two, audit-trail values to 6 significant digits
  with a note); years and counts are no longer printed as "2,026".
- Reports, PDF layout: columns are sized to their longest number or word, long identifiers break
  only at separators, statute URLs are links, and a heading is never left alone at a page foot.
- Reports, Texas: the workbook adds adjusted $/SF and the $/SF adjustment total, the PDF the
  normalizing area and each comparable's area; optional `label` and `address` print beside ids;
  the statutes column is "Source (URL)"; the §41.66(l) description follows the statute and
  §42.26(d) says which text a report of its tax year is printed against; the disclaimer appears
  on the cover and in each footer (no longer three times); an empty warnings list says "none".
- Reports, CAM: the statement lists the pro rata share, gross-up occupancies and factor, cap
  method and rate, and admin fee rate. Proposals: "first-ranked" replaces "best" in the audit
  trail; commissions and downtime are listed with the terms. Lease abstract: dates are date cells,
  money terms say USD, the ReadMe names only sheets that exist, the provenance says the values
  were supplied (not computed), and `source` is `doc_abstract_lease` (no package version).
- Reports, calendar: shorter event titles, no one-day duplicate of a renewal window, and dates
  before today left out unless `include_past` is sent.
- Reports, workbooks: the DCF CashFlows subtotals are live formulas, with each year's NOI and cash
  flow tied out on Checks, and the CAM statement's charge is checked by a live formula; the docs
  now say which kinds carry live formulas and which are value workbooks with live checks. In the
  PDF a long list in Inputs is one row with its count (all values stay in the workbook).
- Reports, filenames cut at word boundaries and drop a trailing year the date repeats.
- Reports, errors: a missing field says "missing", non-object arguments are reported at
  `arguments`, `next` points to the request shape and the tool's schema (and lists the formats
  for a wrong `format`), and refusals carry the report-quota headers.

## [0.5.0] - 2026-11-07

This release brings Texas to the hosted registry, paid Pro and Team plans with metered registry
lookups, sign-in from Claude and ChatGPT without a key header, two model-backed tools for Pro and
Team, and batch tools for Texas protest work. The hosted registry serves Maryland, the District of
Columbia, Juab and Summit counties in Utah, and Harris, Dallas, Travis, Collin, Denton and
Williamson counties in Texas: 349,869 commercial parcels in 33 counties. **Tarrant County is not
served** while the publisher's terms for AI use are unclear. **Hosted reports are deployed but not
yet open:** until they open, `report_create` is not listed and `POST /v1/reports` answers 503
`ReportsUnavailable`.

No calculator's numbers change. Two changes need action from some users: the Texas deadline rule
renames `recommended_file_by` to `conservative_file_by`, and a registry file built with an earlier
release should be run through `python -m factlot.registry.maintain <db> --purge-persons` (see
**Changed**).

### Added

**Hosted registry and Texas**

- Hosted registry lookups on api.factlot.com, on every plan: Maryland, DC and two Utah counties
  (128,854 parcels), and six Texas counties (Harris, Dallas, Travis, Collin, Denton and Williamson;
  221,015 parcels) with value history by tax year and `registry_tx_equity_candidates` with its batch
  form. Texas entity lookups cover the 68,804 Comptroller entities that own a hosted parcel. Tarrant
  County (48439) is not served: none of its parcels, links or IDs are hosted, and
  `registry_coverage` and lookups in the county say why. `registry_coverage` on the hosted API adds
  `hosted` (withheld counties, and entity registries served in part). Hosted equity candidates are
  computed with the SDK's rule, so the hosted answer equals the SDK's for every parameter value.
- `registry_tx_equity_candidates_batch` (`POST /v1/registry/tx_equity_candidates/batch`):
  `registry_tx_equity_candidates` for 1–50 subjects in one call, each with your `id` and its `urn`,
  or `county_fips` and `apn`, and the rule parameters once. Each entry of `results` is that
  subject's answer or its own error (Texas-only and Tarrant checks per subject; a miss carries
  `coverage`); the selection rule and the notice are given once. Candidates per subject only: it
  never runs `calc_tx_unequal_appraisal` or picks comparables. On the hosted API each answered
  subject counts as one registry lookup.
- `rules_tx_property_tax_protest_deadline_batch` (`POST /v1/rules/tx_property_tax_protest_deadline/batch`):
  Texas protest deadlines for 1–200 notices in one call. Each item (`id`, `tax_year`, optional
  `notice_delivered_date`) is answered under `rules.tx.property_tax_protest_deadline@2` exactly as
  the single tool answers it, echoed with its `id`; an item with invalid input carries its own
  `error` and the others are still answered. `summary` counts items per deadline with the earliest
  and latest; the rule, citations and disclaimer appear once. A rules tool, never a registry lookup.
  Formula `rules.tx.property_tax_protest_deadline_batch@1`; shared vectors in
  `spec/vectors/rules/tx_property_tax_protest_deadline_batch.json`.
- `@factlot/tools`: the Texas candidate rule as pure functions (`selectEquityCandidates`,
  `equityReturned`, `assembleTxEquity` and the year, roll, shaping and tier helpers);
  `registryTxEquityCandidates` uses them and its output is unchanged. `hostedWithheldCounties()`
  (TypeScript) and `HOSTED_WITHHELD_COUNTIES` / `hosted_withheld_counties()` in
  `factlot.registry.tx_equity` (Python) list the counties a hosted FactLot service does not serve,
  by 5-digit county FIPS with the reason. Self-hosted use is unchanged;
  `registry_tx_equity_candidates` keeps its Tarrant error.
- Registry pack builder: `--exclude-county` leaves a county out of a hosted pack entirely; a file
  with more than 50,000 entities keeps only those that own a hosted parcel; entity names are indexed
  by 1–3-character grams, so a name search no longer scans every name.
- Registry: Texas appraisal-roll readers. `tx_pacs34` reads the PACS 8.0.34 export layout, maps a
  district's own state-code table to Comptroller categories, leaves out codes the table does not
  list, and stores organisation owners only. County adapters: Andrews (`tx_andrews`, the 2026
  real-property workbook with the district's 2025 state-code table), Bastrop (`tx_bastrop`, by
  parcel-use code), Ector (`tx_ector`, only the commercial and multifamily classifications the file
  states), Midland (`tx_midland_web`; it refuses a file with a birth-date column and does not use
  mineral or personal-property codes for scope) and Orange (`tx_orange`, state codes; it reads no
  owner fields).
- Collector: a download URL's `$limit` or `limit` is recorded as `row_cap` on the manifest, and
  `limit_saturated` tells a row count that reached the cap from a complete extract.
- Registry source records (`docs/registry/quality/audit-2026-11-06/`): quality reviews of Maryland
  SDAT, 57 New York ORPTS counties, MassGIS (no county passes) and six single-county loads; an
  Indiana statewide parcels adapter whose source stays unverified (its licence text grants no right
  to copy or redistribute); terms reviews, with nothing loaded, for 13 Indiana counties and two
  Florida sources (Hillsborough, Miami-Dade).

**Plans, keys and accounts**

- Hosted API: registry lookups are metered. Without a key, 25 a day per IP address (UTC day); Pro
  5,000 and Team 100,000 a month per subscription (calendar month, UTC), shared by its keys. A
  lookup is charged only when answered: `registry_coverage`, coverage misses (a county or system
  that is not loaded), input errors and `RegistryUnavailable` answers are not counted. Over the cap
  a registry call answers 429 `RegistryQuotaExceeded` (an MCP tool error with `isError`), naming
  the cap, the reset time and the plan that lifts it; other tools keep working. Registry responses
  carry `X-FactLot-Registry-Quota-Limit`, `-Remaining` and `-Reset`.
- Hosted API: `/v1/plans` lists each plan's registry lookups and key count, a `quotas` object with
  the counting rules, and `checkout_open`; the API root carries `checkout_open` too.
- Hosted API: agents can buy a key themselves. `POST /v1/billing/checkout` also returns `claim_url`
  and `expires_at`; `GET /v1/billing/claim/<token>` answers 202 while the checkout is unpaid, the
  key once (200, with plan, limits, account and MCP URLs), then 410 with `by` (`agent` or `page`),
  and 404 when unknown or expired. Polling is limited to once every 2 seconds per claim. The API
  root and `/v1/plans` describe the flow in a `checkout` object.
- factlot.com: the page after checkout is a setup guide: the key once with copy buttons, setup for
  Claude Code, Claude Desktop and claude.ai, ChatGPT, Cursor and VS Code, Python and curl, a "Test my
  key" button, and what counts as a lookup. A revisit shows the guide without the key and a link to
  recover access. `GET /v1/onboarding` (`?plan=pro|team`) serves the same guide as JSON, or as
  Markdown with `Accept: text/markdown`.
- Hosted API: Team subscriptions hold up to 5 keys: `POST /v1/billing/keys` adds one (shown once)
  and `DELETE /v1/billing/keys/{id}` revokes one, never the last.
- factlot.com/account: paste a key to see the plan, this month's lookups as a bar, a 30-day chart by
  tool and region, each key and its last use, the renewal date, the masked address Stripe sends
  receipts to, the hosted regions with their source dates, what's new and where to get help; open
  the billing portal to change card or cancel; replace or add keys; see connected apps and
  **Disconnect** them. The account pages share the site's stylesheet.
- Hosted API: `/v1/account` reports `registry_lookups` (used, limit, resets_at), the subscription's
  keys (count, limit, ids, dates and `last_used_at`), `renewal_at` (or `ends_at` for a subscription
  set to cancel), `support`, `changelog`, connected apps (`DELETE /v1/account/connections/{id}`
  disconnects one) and when an inactive record is deleted.
- Hosted API: `account_status` and `account_usage` MCP tools, listed only to callers with a key and
  never counted as lookups, and `GET /v1/account/usage`: charged lookups per UTC day for the last 30
  days (up to 90), by tool and by region prefix.
- factlot.com/account: email recovery for a lost key. Enter the email you paid with; a signed link
  that works once for 15 minutes shows the account and issues a new key (at the plan's key limit it
  replaces the oldest key and says so). The answer is the same whether or not the address has a
  subscription. A welcome email after purchase gives the setup steps and a link to /account (never
  the key). Email sending from factlot.com is not yet set up: until it is, the recovery form says
  so and no welcome email is sent. A self-hosted deployment needs the Email Service binding and the
  `RECOVERY_SIGNING_SECRET` secret.

**Sign-in from Claude and ChatGPT**

- Hosted API: sign in with OAuth 2.1, so Claude (Desktop, claude.ai, mobile) custom connectors and
  ChatGPT developer-mode apps, which cannot send a key header, can connect a paid plan. Add the
  connector `https://api.factlot.com/mcp/signin` and click Connect; a FactLot page shows which app
  is asking and where access goes, and offers **Connect with my key** (the key is pasted once, in a
  POST) and **Continue on the free tier** (an emailed sign-in link follows once email sending is set
  up). A connection is tied to the subscription, not the key: it has the plan's limits and quotas
  exactly as a key does, keeps working when the key is replaced, answers 403 while billing is
  failing, and is revoked when the subscription ends. A free connection gets the free limits (60
  requests a minute, 25 registry lookups a day) counted per connection instead of per address.
  Access tokens last an hour; refresh tokens 30 days, rotated on every refresh. Standards: PKCE
  (S256 only), exact redirect URIs, RFC 8414 metadata at `/.well-known/oauth-authorization-server`,
  RFC 9728 metadata at `/.well-known/oauth-protected-resource/mcp`, dynamic client registration
  (`/register`) and Client ID Metadata Documents, RFC 7009 revocation and RFC 8707 resource
  indicators at `/token`, `iss` on the authorization response; one scope, `mcp`. Tokens are stored
  only as hashes.
- Hosted API: a `401` from `/mcp` carries `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp", scope="mcp"`
  (with `error="invalid_token"` for a rejected key or token). `/mcp` without credentials stays open
  on the free tier; `/mcp/signin` is the same endpoint but answers `401` without credentials, which
  is what starts sign-in in Claude.

**Model-backed tools (Pro and Team)**

- Hosted API: `doc_extract_lease` (`POST /v1/doc/extract_lease`). Send a lease as page text, a PDF
  (base64, at most 10 MB, 200 pages and 400,000 characters of text, read page by page and refused
  as soon as the text passes the cap) or an https URL; a model proposes each term with its quote
  and page, and FactLot returns only what `doc_verify_facts` verifies under `facts`, the rest under
  `needs_review` (`verified: false`) with the failed check, `unextracted`, the page count and the
  model's token use. A fact keeps the model's `section` only when it is a short label written on
  the cited page. A scanned PDF answers `NeedsOcr`. A call counts max(pages with text, characters ÷
  4,000) pages against a monthly allowance (Pro 100, Team 2,000), and has 120 seconds. Nothing is
  stored or logged. See `docs/ingestion-hosted.md`.
- Hosted API: `report_narrative` (`POST /v1/report/narrative`): prose (`summary`, `client_memo` or
  `plain_english`) drafted by a model from one FactLot tool result, or from its input (FactLot
  recomputes the result; required for Texas tools, which otherwise answer 422 `InputRequired`).
  Every number, percentage, money amount, date and citation in the prose is checked against the
  result's values (not its free text or array lengths): at least two significant digits or within
  5%, with sign, percentages only as ratios, dates and ranges read whole, number words, fractions
  and multipliers counted, citations whole and in the code named; sentences that fail are removed
  and listed, advice and valuation wording causes a redraft and is then removed, and Texas tools
  carry the calculator's notice. The label says "figures verified by FactLot" only for a recomputed
  result, and "figures matched against the result you supplied (not recomputed by FactLot)"
  otherwise. 60 seconds a call. Monthly allowance: Pro 50, Team 1,000.
- Both are listed to Pro and Team keys on api.factlot.com; `/v1/plans` lists their allowances under
  `model_tools`. Per subscription, at most 2 model-backed calls run at once and 6 start a minute
  (429 `ModelRateLimited` with `retry_after_seconds`); a failed call is given back for the first 5
  failures of a UTC day, and counted from the 6th. Every request asks Anthropic for US inference; a
  provider 5xx is retried once only with 30 seconds left, and a 400 or 413 is not retried. Every
  other tool runs without a model. A self-hosted deployment turns them on with the
  `ANTHROPIC_API_KEY` secret; without it they are not listed and answer 503 `ModelUnavailable`.

**Reports (deployed, not yet open)**

- Hosted API: reports, **deployed but not yet open**. Until they open, `report_create` is not
  listed, `POST /v1/reports` answers 503 `ReportsUnavailable`, and `/v1/plans` shows
  `reports.available: false`. When open, `report_create` (MCP, every plan) and `POST /v1/reports`
  build a client-ready document by code, with no model: `tx_unequal_appraisal` (PDF evidence
  packet, or the adjustment-grid workbook with live formulas and evidence columns),
  `lease_abstract`, `cam_reconciliation`, `debt_sizing`, `asc842_schedule`, `compare_proposals`,
  `dcf_summary` and `critical_dates` (also as an ICS calendar with a reminder 30 days before each
  notice deadline and window), as XLSX or PDF. Every kind but `lease_abstract` requires the tool's
  `arguments` (400 `ArgumentsRequired` without them): FactLot runs the tool and builds the document
  from that run only; a result sent as `input` is not used, and `result_mismatch` says whether it
  differs. `lease_abstract` also accepts a `doc_abstract_lease` result alone (shape and counts
  checked), and then every page says the values are as supplied by the caller and were not
  recomputed. Caller text (title, prepared-for line, citation locators, comparable ids, adjustment
  labels and reasons) is labelled as supplied by the caller, capped, and refused with 422
  `TextNotAllowed` when it reads as advice or a valuation. One report per request (one
  `report_create` per MCP batch). Size limits: a PDF shows at most 2,000 characters of one text and
  60,000 lines; the Texas PDF takes at most 60 comparables of 10 adjustments (413 `TooLarge` naming
  the workbook, which takes up to 200). A fault on FactLot's side answers 500 `ReportFailed`. The
  answer gives `download_url` (24 hours, `GET /v1/reports/d/<token>`, rate limited), `expires_at`,
  `bytes`, `sha256` and `filename`; `inline: true` adds base64 for files under 1 MiB. Reports a
  month: Free 3 per IP address, Pro 50, Team 1,000 per subscription; input errors are free, a
  report is counted before it is built and given back if the build fails, and over the limit the
  answer is 429 `ReportQuotaExceeded`. `/v1/plans` lists them under `reports`. See
  `docs/reports.md`.
- `@factlot/reports`: the report engine as a private workspace package (`createReport()`),
  Workers-compatible; its one new dependency is `pdf-lib` 1.17.1.

**Trust pages**

- factlot.com: `/status/` (the live health endpoint, what is and is not monitored, the live test
  suite, an incident history that records none since 2026-11-03, how to report a problem),
  `/security/` and `docs/security.md` (hosting, what is stored and not stored, transport, keys,
  secrets, dependencies, disclosure, and what is not in place: no SOC 2), `/sla/` and `docs/sla.md`
  (no service-level agreement today; draft terms of a 99.9% monthly target, a 10% credit under 99.5%
  and support targets, not in force until the Terms refer to them; versioning, deprecation, data
  refresh) and `/assurance/` (vectors, the differential test, the Excel workbooks, the live test
  suite, the verified rule, and what is not proven, with the commands to repeat each check). Every
  size the assurance page quotes from the repository is counted by the site build. The site
  footer, `llms.txt` and `SECURITY.md` link to them.

### Changed

**Texas tools and wording**

- `rules_tx_property_tax_protest_deadline` (`rules.tx.property_tax_protest_deadline@2`):
  **`recommended_file_by` is renamed `conservative_file_by`** (same date: the last business day on
  or before the unadjusted deadline), and its step is labelled "Conservative file-by date". A
  client reading `recommended_file_by` must read `conservative_file_by`. The rollover warning states
  the dates instead of advising ("2026-06-18 is the last business day on or before the unadjusted
  date 2026-06-19; the statutory deadline is 2026-06-22 under §1.06."). Every result has a
  `disclaimer`: information about a statutory deadline computed from the statute text as checked on
  the rule's verification date, not legal or tax advice and not a substitute for the advice of an
  attorney.
- `registry_tx_equity_candidates`: the result's `notice` (the same text in TypeScript and Python)
  and the tool description add that it is not an appraisal or an opinion of value (Tex. Occ. Code
  §1103.003(1)), not legal or tax advice and not a substitute for the advice of an attorney; the
  notice adds that FactLot is software, not a property tax consultant under Texas Occupations Code
  chapter 1152, and does not prepare, file or advise on protests. The description calls the results
  candidates under FactLot's default rule (a design choice, not a legal standard; a person decides
  which, if any, to use) and says Tarrant County is not served by the hosted registry while the
  publisher's terms for AI use are unclear.
- `calc_tx_unequal_appraisal` (values unchanged, `calc.tx_unequal_appraisal@1`): the evidence notice
  is returned once, in `value.disclaimer`, and no longer repeated as `warnings[0]`; the
  large-adjustment warning states the fact ("Total adjustments exceed 25% of the comparable's
  normalized value ...") without advising a second look; the tool description says
  `subject_minus_median_pct` is a fraction of the median (0.1554 is 15.54%).
- Texas pages and plugin skills: the skill `tx-commercial-protest-evidence` is renamed
  `tx-unequal-appraisal-arithmetic`, described as the arithmetic of Tax Code §41.43(b)(3) and
  §42.26(a)(3) on comparables and adjustments the user or their consultant chooses, with the
  filing-deadline rule, candidate parcels from the appraisal roll and a cited workbook. Every Texas
  page and skill now states that FactLot is software, not a property tax consultant under
  Occupations Code chapter 1152, that its outputs are not an appraisal or an opinion of value, and
  that they are not a substitute for the advice of an attorney; the deadline skill and docs say
  "conservative file-by date". The Texas deadline page adds a sentence on the next season's
  deadline (computed by the rule) and a tool-by-tool workflow for consultants, appraisers and
  analysts, and the docs say that Texas counties served by the hosted registry are listed by
  `registry_coverage` and that Tarrant County is not served while the publisher's terms for AI use
  are unclear.
- Excel workbook `examples/reconciliation/tx_unequal_appraisal.py`: the title is "Unequal-appraisal
  arithmetic, tax year <N>" (the year when the input gives one). `build.py tx_unequal_appraisal --input`
  writes the workbook for your data (ReadMe, Reconcile and Grid sheets), and the Grid
  carries the subject id, tax year and each comparable's document ID, locator, as-of date and fact
  ID.

**Registry**

- Registry owner rule (`is_organization`): a person's own name and a generic business word ("SMITH
  JOHN PROPERTIES", "GARCIA JOSE INVESTMENTS", "PATEL RAJESH HOLDINGS": two name words, one of them
  a listed given name, at most one initial or suffix, then a word such as PROPERTIES, HOLDINGS,
  INVESTMENTS, REALTY, ENTERPRISES, RENTALS or CO) is read as a sole proprietor, so the owner's name
  and mailing address are not stored. A legal form, "&"/"AND", "OF", a digit, an ordinal or a place
  or institution word keeps the organisation reading; "... BUSINESS TRUST" now reads as an
  organisation. **Registries built earlier need
  `python -m factlot.registry.maintain <db> --purge-persons`.** The bundled GSA lease comps drop one landlord the rule now reads as a person.
  Shared vectors in `spec/registry/organizations.json`.
- Registry: the Williamson adapter keeps an in-scope improvement that the owner file has no row for,
  without an owner or address.
- `registry_resolve_external`: the example system is `sdat_account` (Maryland), with `hcad_account`
  (Harris CAD) named for where Texas is hosted.

**Hosted API, plans and billing**

- Hosted API: `registry_tx_equity_candidates_batch` checks the batch input as the SDK does, then
  answers each subject as `registry_tx_equity_candidates` does (at most 4 at a time) and assembles
  the batch answer in the SDK's shape, so a large batch no longer runs as one registry request. It
  reserves one registry lookup per subject before it runs and keeps one per answered subject; a
  batch larger than what remains is refused whole (`RegistryQuotaExceeded`, saying how many
  subjects fit) and takes nothing. `account_usage` records each charged subject with its region. A
  subject the registry cannot answer fails the whole call as `RegistryUnavailable`.
- Hosted API: checkout for Pro and Team is open. Checkout asks for agreement to the terms, states
  the monthly renewal, collects a billing address when needed, and accepts tax IDs and promotion
  codes; the key page links to factlot.com/account. A deployment without a live Stripe key answers
  503 `CheckoutClosed`.
- Hosted API: plan changes made in the billing portal (Pro to Team and back) change the key's
  limits; a downgrade from Team to Pro keeps the subscription's oldest key and revokes the others.
  A subscription with paused collection, a fully refunded payment or a disputed payment stops its
  keys; a lapsed key can still open the billing portal and `/v1/account`, while tool calls answer
  403 `SubscriptionInactive`. Inactive key records are deleted 365 days after they become inactive.
- Hosted API: billing and account errors carry `code` and `next` (the URL or exact action that
  fixes them) next to `error` and `message`.
- Site: new terms of service and privacy notice (operator named, Texas law, plans, automatic
  renewal, cancellation and refunds, acceptable use, source rights, the Texas professional
  disclaimers, a retention period for every record, subprocessors, and California and Texas privacy
  rights). The pricing section, README and llms.txt state the Free, Pro, Team, Enterprise and
  registry download licence terms, with registry lookup quotas as hard caps.

**Tools, docs and plugin**

- Tool input: a `null` for a field the input schema names is treated as the field left out, in
  TypeScript and Python alike (shared vectors in `spec/vectors/tools.json`). Some agent frameworks
  (the `crewai-tools` MCP adapter) send `null` for every optional field the model skips, which used
  to fail with "expected number, received null". A required field sent as `null` is reported as
  missing; a misspelled field is still reported even when `null`; open objects (facts, fact
  packages) keep their nulls, since a package's signature covers them.
- MCP server instructions mention the unequal-appraisal calculator, Texas candidate parcels, and
  that `registry_coverage` lists hosted regions and is never metered.
- Claude Code plugin and connector docs: one server name, `factlot`, and a section on using a paid
  key.

### Fixed

**Hosted API and security**

- Hosted API: rejected API keys are rate limited per address before the key store is read; IPv6
  callers are limited per /64; a limiter outage answers 503 `ServiceUnavailable` instead of 500.
- Hosted API: the success page cannot mint two keys for one checkout when loaded twice at once, and
  says when a bank payment failed instead of "processing"; webhook events that arrive out of order
  are skipped, webhook bodies over 1 MB are refused, and a Stripe outage re-checks a key at most
  every 10 minutes.
- `SECURITY.md` no longer says there has been no numbered release. GitHub private vulnerability
  reporting and Dependabot security updates are on for the repository: report privately through
  the Security tab or by email.

**Calculators and document tools (numbers unchanged)**

- `calc_compare_proposals` (`calc.compare_proposals@2`): a tenant-perspective proposal typed
  `gross` with an `expense_psf_annual` now draws a warning that the estimate is the landlord's and
  is not charged to the tenant (an NNN deal typed as gross used to rank first with no warning), and
  an omitted `discount_rate_annual` is named in a warning with the 0.08 default.
- `calc_cam_reconciliation` and `calc_cam_reconciliation_batch` (`calc.cam_reconciliation@2`,
  `calc.cam_reconciliation_batch@1`): expense lines left without a `controllable` flag under a cap
  (treated as controllable), without a `variable` flag under a gross-up (not grossed up), and an
  omitted `gross_up.target_occupancy` (0.95) are named in warnings. Each batch statement carries the
  same warnings a single-tenant call with the same lines would.
- `doc_spread_statement`: a statement row whose quote is shorter than 12 characters ("R&M 310,411")
  is no longer left out of the spread; it is accepted where it appears on the page as whole words.
  A stated total that does not foot now names the lines of its period left out of the spread.

**Registry data and privacy**

- Registry: contact names that are not organisations ("ATTN JANE DOE", "C/O JOHN SMITH") are
  removed from owner and entity mailing addresses at ingest; `python -m factlot.registry.maintain --purge-persons`
  removes them from a file built before. The DC registry sample is re-published as
  `registry-sample-dc-2026-11-07`, built with the current owner rule and without contact names in
  mailing addresses; the README, llms.txt, site and the registry-unavailable message link to it.
- `registry_get`: a parcel record with no improvement facts warns that its values may be for the
  land only, and names the parcels of the same building that carry the improvements (Maryland's 100
  Light St is a land account and an improvement account).
- Registry source rights (review of 2026-11-06). `or-metro-rlis-taxlots`: the licence is Metro's
  RLIS Open Database End User License Agreement (revised February 2023), not ODbL; it prohibits
  sublicensing and does not license the database's individual contents, so the source is gated on
  terms (`verified: false`); its current count is 34,210 parcels from the live layer (as of
  2026-11-02). `wi-statewide-parcels`: the publisher states no licence ("free of charge", "free for
  public consumption"), which does not clearly permit redistribution, so the source is gated on
  terms. `ma-massgis-parcels` stays verified; its record now states that the public-domain data may
  be redistributed free or at reproduction cost and that charging for these facts beyond
  reproduction costs is outside the publisher's statement. Verified registry totals are now
  1,733,923 commercial parcels in 330 counties (19 states and DC) from 40 sources (were 1,953,805,
  405 counties, 21 states, 42 sources); `rights.md`, `coverage.md` and `coverage-counties.json` are
  regenerated.
- Registry source config: the Texas Comptroller franchise-tax source (`tx-comptroller-franchise`)
  records `attribution` "Texas Comptroller of Public Accounts", which its terms ask for and which
  the adapter already stores.
- Tool descriptions and docs: the Harris County example account is `0011440000001` (1000 Louisiana
  St, a commercial parcel the registry holds); the previous example was a residential account the
  registry never holds, so it always came back as a miss.

## [0.4.0] - 2026-11-06

### Added

- `lease_comp_search`: search the 6,994 GSA lease comps (the federal government is the tenant; not market comps for private tenants) offline and on the hosted API, by state, county, city, ZIP, radius, size, commencement, rent and type, with summary statistics and a citation on every answer. The data ship inside `@factlot/tools` and the `factlot` Python package and are rebuilt by `scripts/gen-gsa-lease-comps.py` from the GSA file, checked against the release.
- `doc_predicates`: the lease predicate catalog (JSON Schema, an example, which parts are checked against the quote and how, which always need a person), generated from the checks. It replaces `fact_validate` in the Custom GPT Actions subset.
- Document tools: a person's confirmation `{by, at, note?}` turns a value whose only unverifiable parts are true/false values, enums or summaries into a `human_verified` fact, with the quote-checked parts under `checked` and the rest under `confirmed_by_person`. It never overrides a failed quote, a contradicted number or date, or low confidence; generic labels such as "agent" or "system" are refused, and FactLot does not authenticate the name.
- Document tools: rent schedules written by lease year ("Lease Years 1–5: $34.50") verify: rents and lease years are checked against the table, the commencement date against its own quote, and the step dates derived (`doc.lease_year_dates@1`).
- `calc_critical_dates` (`calc.critical_dates@1`): renewal, termination, expansion and other notice deadlines and windows, in calendar months, with US federal holidays flagged or rolled and `as_of` warnings.
- `calc_reconcile_dcf` and `calc_reconcile_cam` (`@1`): tie FactLot's DCF or batch CAM reconciliation out against another system's export, line by line within a tolerance, with likely causes worded as hypotheses from FactLot's conventions; `python -m factlot.reconcile_files` reads a CSV or XLSX export. Tested on synthetic exports only (`examples/reconciliation/tie-out`); ARGUS and Yardi parity remain untested.
- Docs: `connectors/frameworks/README.md`, tested recipes for LangGraph/LangChain, the OpenAI Agents SDK, CrewAI, the MCP Python and TypeScript SDKs and the Vercel AI SDK (client-side tool filtering, 429 policy, User-Agent, API key), and a rerunnable script under `scripts/e2e/frameworks/` (not part of CI). `docs/reconciliation.md`.
- `calc_tx_unequal_appraisal` (`calc.tx_unequal_appraisal@1`): the Texas unequal-appraisal arithmetic of Tax Code §41.43(b)(3) and §42.26(a)(3). 3–200 comparables chosen by the caller, normalized by improvement or land area or compared whole, adjusted by percentages (summed or compounded), USD amounts and $/SF, each with a reason; the sorted adjusted values, the median (the mean of the two middle values for an even count) and the subject's value minus the median. Warns on mixed value bases, §42.26(d) and the §23.231 limitation, comparables in another county, fewer than 5 comparables, total adjustments over 25% and a comparable identical to the subject. Evidence calculation only: not an appraisal or an opinion of value, not legal or tax advice, and not a substitute for the advice of an attorney; it does not say whether to protest.
- Draft rule pack `tx_protest_evidence_dates` (`rules.tx.protest_evidence_dates@1`, opt-in through `runDraftRule` / `run_draft_rule`, not a tool): the owner's 14-day evidence date before an appraisal review board hearing (§41.43(a-1), (a-3)(3)) with a conservative date rolled back past weekends and Texas legal holidays, and the §41.67(d) requested-information cutoff (an exclusion rule, not a due date). `nonBusinessReason` / `non_business_reason` are exported from the verified deadline rule's calendar.
- `registry_tx_equity_candidates`: candidate comparable parcels for a Texas unequal-appraisal comparison from a local registry, with the selection rule, its effective parameters, the tier each candidate came from, and each source's rights. Candidates are shaped for `calc_tx_unequal_appraisal`; owner names, mailing addresses and ownership facts are never returned. Texas parcels only.
- `registry_get`: a parcel's record carries `value_history`, its market and appraised value by tax year from every snapshot, newest first, each value cited.
- Registry: Texas appraisal-roll adapters record `parcel.neighborhood_code` and `parcel.building_class` (Harris, Dallas, Travis; building class for Collin), and each tax year's roll is its own source, so a preliminary roll for the next year no longer retires the certified year's facts.
- Claude Code plugin skill `tx-commercial-protest-evidence` (twelve skills): evidence arithmetic for a Texas unequal-appraisal protest with the filing deadline, candidate comparables, the median calculation and a cited fact package. It never advises whether to protest or what value to claim, never looks up owners, and opens with the statement that it is not a substitute for the advice of an attorney.
- Excel workbook `examples/reconciliation/tx_unequal_appraisal.py`: the unequal-appraisal adjustment grid with live Excel formulas reconciled to `calc_tx_unequal_appraisal` at zero difference, from synthetic inputs or your own (`build.py tx_unequal_appraisal --input`).
- `llms-install.md`: setup steps an AI coding agent can follow, hosted and local.

### Changed

- The shape check enforces the documented field types of `lease.free_rent`, `lease.renewal_option` and `lease.termination_option`.
- `doc_verify_facts`: `verified` now means every part of the value was found in the quote. Prohibited uses, an exclusive's protected use and carve-outs, and ROFR/ROFO descriptions must be written in the quote; an invented item goes to `needs_review` (check `consistency`). A true/false value, an enum the quote does not word, or a paraphrased summary goes to `needs_review` with the new check `coverage` and a reason naming each part. `free_rent.applies_to: base_rent` and a `natural` breakpoint are checked by their wording.
- `doc_abstract_lease`: results no longer depend on document order. A document without a role is the original only when that is unambiguous (`role_inferred: true`); otherwise an `InputError` asks for `role`. Two or more amendments need `effective_date`; same-day amendments conflict instead of superseding.
- `doc_abstract_lease`: an amendment effective after `as_of` is pending: its values are under `pending` and `pending_facts` with a warning, and it does not control the current abstract. A rent schedule restated from a later date keeps the earlier steps (`carried_forward`).
- `doc_compare`: `lease_not_checked` lists the parts of an extracted lease fact that its quote does not confirm. `fact_package_verify` reports `checks_run`, `checks_not_run` and `values_not_checked`; `valid` is unchanged. `doc_verify_claim` accepts a bare sentence string as the claim.
- `calc_exchange_1031` (`calc.exchange_1031@2`): a property identified after the 45-day deadline no longer counts. It is left out of the identification count, total value, ratio, the three-property, 200% and 95% tests and the received share, and is listed only under `late_identifications`. A property received after the exchange deadline no longer counts as received for the 95% exception (before, any late receipt ended the exception).
- `calc_dcf_pro_forma` (`calc.dcf_pro_forma@2`): blended downtime and free rent are no longer rounded to whole months. The suite is vacant for the whole months, the rollover lease's first month collects the remaining share of rent and recoveries, and free rent abates the fraction of a month. Before, a 0.45-month blended downtime disappeared and a 55% renewal probability gave the same value as 100%. A lease that expires inside the projection always appears in `lease_events`, with a warning when its next lease starts after the forward year; the exit-year warning names rollover downtime.
- Whole-number percents are rejected everywhere: a rate field (including the waterfall's `until_irr` hurdles, which accepted values up to 10) above 1 in absolute value, or `min_dscr` above 10, in any calculator or in `lease_comp_validate` is an input error (HTTP 400) naming the decimal you probably meant ("pass 0.08 for 8%"), instead of computing 800% with a warning. Shares and ratios (`pro_rata_share`, `max_ltv`, `min_debt_yield`, occupancy, `*_pct`) rejected above 1 also say to pass a decimal. This replaces the warning added in 0.3.0.

### Fixed

- Docs: getting-started no longer says REST and OpenAPI always list the registry tools (they are listed only with a registry) and has a hosted-API section, including that Python's default `urllib` user agent is refused at the edge; connectors README tool count and Docker tag; Claude connector steps start from the hosted URL; the site says eleven skills; `document-verification.md` and `ingest.md` list `as_of` as required and describe the stricter checks; the registry-unavailable message links the current DC sample.

## [0.3.0] - 2026-11-04

### Added

- Registry: CMBS loan-level facts from SEC Form ABS-EE (Regulation AB II, EX-102): the many-valued `debt.cmbs_loan` gives, per trust, loan and property, balances, rate, maturity, payment status, servicer and special-servicing dates, workout strategy, NOI, DSCR, occupancy and organisation tenants, on building IDs with a `located_on` link to the parcel (377 registered CMBS trusts; 21,595 facts on 16,701 buildings). No borrower names (the filings carry none) and no watchlist status (not in the SEC data).
- Registry: `entity.parent` and `controls` links from Exhibit 21 of Form 10-K filings to registered entities, matched by exact normalized name and jurisdiction (2,996 links from 109 REITs, retailers and healthcare operators); registrants are `fl:entity:us-sec:<CIK>`. `scripts/registry/sec_edgar.py` reads the declared contact from `FACTLOT_SEC_USER_AGENT`.
- Registry: recorded deeds, mortgages and satisfactions for NYC commercial, industrial and multifamily lots from ACRIS, 2013 to 2026 (`transaction.deed`, `debt.mortgage_recorded`, `debt.mortgage_satisfaction_recorded`, many per parcel, newest first); only organisations among the parties are stored.
- Registry: NYC condominium unit lots inherit zoning and building facts from their PLUTO billing lot (labelled inferred; 99.4% of NYC registry lots now have a zoning district); NYC sales extend back to 2007 (107,090 sales; a standard-library reader handles DOF's legacy `.xls` workbooks).
- Registry: DC parcels get their zoning district's maximum floor-area ratio and height (`zoning.max_far_*`, `zoning.max_far_nonresidential`, `zoning.max_height_ft`, inferred from the Office of Zoning's development standards); building energy benchmarking (`energy.*`) for NYC Local Law 84, DC and Denver; zoning districts for Denver, San Francisco and Minneapolis parcels.
- `doc_spread_statement`: spread a T-12, operating statement or rent-roll summary onto a published chart of accounts (multifamily, commercial, hotel after the USALI summary), with every line cited, footing checks and exceptions.
- `doc_check_use_conflict`: check a proposed use against verified exclusives and prohibited uses with a published use-category vocabulary (66 categories, 2022 NAICS); every hit is a potential conflict for human review.
- Clause-level lease predicates: `lease.prohibited_uses`, `lease.go_dark`, `lease.radius_restriction`, `lease.relocation_right`, `lease.kick_out`; structured `lease.exclusive_use` (carve-outs), `lease.assignment_sublease` (consent standard), `lease.rofr`/`lease.rofo` details and co-tenancy occupancy and named tenants, with numbers and consent wording checked against the quote.
- `fact_package_create` and `fact_package_verify`: canonical (RFC 8785), Merkle-hashed (RFC 6962) fact packages with optional Ed25519 signatures made with the holder's own key; FactLot never holds private keys.
- Self-hosted PDF input: `factlot.read_pdf` and the local MCP tool `doc_read_pdf` (pypdf via `factlot[pdf]`, the OCR hook for scanned pages); `ocr_pages` marks OCR pages in citations. Python extras `pdf` and `signing`. `@factlot/tools` adds `runToolAsync`, `signFactPackage` and `canonicalJson`.
- Lease comps: a `lease.comp` fact shape (rent, escalations, free rent, TI, commissions, term, area, expense basis, who confirmed it, verification) and `lease_comp_validate`, which validates a comp and derives its net effective rent (`calc.net_effective_rent@1`), in both SDKs; `docs/lease-comps.md` describes how firms can trade comps without a central database (rights model, no personal data).
- Registry: `gsa_leases` loads 6,994 federal lease comps from the GSA lease inventory (public domain), keyed to building IDs and linked to parcels, each stating that GSA leases are government-tenant leases; `sec_lease_exhibits` builds comps from SEC Exhibit 10 leases whose values were verified with `doc_verify_facts`.
- `registry_get` takes `as_of` (facts as they stood on a date) and warns when a parcel's area facts are implausible; MCP `fetch` of a registry fact's `fl:document:sha256-…` ID returns the source snapshot's metadata (publisher, URL, dates, licence and rights).
- Operations calculators: `calc_multifamily_rent_roll` (`calc.multifamily_rent_roll@1`: gross potential rent, vacancy, non-revenue units, loss to lease, concessions in weeks, months or dollars amortised over the lease, effective rent income, physical and economic occupancy, expirations by month, floor-plan summaries; a single-lease mode for effective rent after a concession), `calc_capex_recovery` (`calc.capex_recovery@1`: straight-line or level-payment recovery with interest, an optional savings cap, per-tenant split, every assumption echoed with its lease clause) and `calc_cam_reconciliation_batch` (`calc.cam_reconciliation_batch@1`: every tenant in one call, each statement identical to `calc_cam_reconciliation`, with a building reconciliation that explains the unrecovered amount).
- `calc_rent_schedule`, `calc_net_effective_rent` and `calc_compare_proposals` take an optional `unit` (`kw`, `mw`, `unit`, `acre`, `key`, `room`, `space`; default `sf`): labels and warnings follow the unit, numbers are unchanged, and `unit` and `rate_unit` appear only when it is given. Claude Code plugin skill `multifamily-rent-roll`.
- Draft rules packs for NYC Local Law 97 (limit, emissions, $268/tCO2e penalty, 2024–2034), the Washington Clean Buildings Performance Standard (EUI target, Tier 1 test, tier and compliance date) and Boston BERDO 2.0 (emissions standard by building use and year), each citing the official text with a verification checklist. They are drafts, not tools: `runDraftRule(…, { acknowledgeDraft: true })` / `run_draft_rule(…, acknowledge_draft=True)`; every result is marked `status: "draft"` with a DRAFT warning. `scripts/rules/check_draft_tables.py` diffs a draft's tables against official files for the verifying maintainer.
- Valuation calculators: `calc_dcf_pro_forma` (`calc.dcf_pro_forma@1`: property DCF from a rent roll with blended renewal assumptions, recoveries, vacancy, exit cap on forward NOI, value, NPV and unlevered IRR), `calc_direct_cap` (`calc.direct_cap@1`), `calc_amortization_schedule` (`calc.amortization_schedule@1`: partial interest-only, balloon, monthly or quarterly, 30/360 or actual/360 or actual/365, rows that foot to the cent), `calc_equity_waterfall` (`calc.equity_waterfall@1`: pref, return of capital, catch-up, IRR-hurdle promote tiers) and `calc_exchange_1031` (`calc.exchange_1031@1`: deadlines, identification tests, cash and mortgage boot; not tax advice).
- Claude Code plugin skills `cre-valuation` and `exchange-1031`; `cre-loan-sizing` covers amortization schedules.
- Seven Excel reconciliation workbooks in `examples/reconciliation/` (office, industrial, retail, multifamily-adjacent, hotel, lender, ASC 842) from synthetic inputs: live Excel formulas reconciled to FactLot's calculators at zero difference, regenerated by a standard-library script. ARGUS parity is stated as untested.
- Generated `docs/registry/coverage.md` (per state and county: what is loaded, owner names, entity links, zoning, sales, building facts, as-of dates, licence and AI use, and what is queryable today) and `docs/registry/rights.md` (licence, AI use, redistribution and attribution for all 126 reviewed sources), from `scripts/registry/gen_coverage_docs.py`.

### Changed

- Registry owner rule: credit unions, national banks written "N.A.", federal savings banks, government bodies, condominiums and boards of managers, housing development fund corporations, MERS, Fannie Mae and Freddie Mac under their legal names, securitization trusts and foreign GMBH/PLC now read as organisations; a surname that is also an organisation word ("JOHN BANK", "CHURCH, MARY") no longer makes a person an organisation. Registries built earlier need `python -m factlot.registry.maintain <db> --purge-persons`. Shared synthetic vectors in `spec/registry/organizations.json`.
- ID spec 0.3: parcel IDs keep where an APN's separators fall ("12-34" ≠ "1-234"); NYC BBL, Los Angeles AIN, Cook PIN and DC SSL normalize to their zero-padded form ("3-1234-56" = "3012340056"); LEIs must pass their ISO 17442 check digits. Earlier IDs still parse (`normalizeApnV1` / `normalize_apn_v1`), and registry files record the rule they were built with, so published files keep working.
- Registry address search matches whole words: a house number, or a street name with its type; a city name alone no longer matches unrelated streets. Registry messages name counties ("Pinal County, AZ (04021)") from the Census Bureau county FIPS list.
- MCP: input-validation errors return the same JSON error object as REST; `search` returns no results and a note when nothing matches. Calculator steps show rounded numbers in formula text (results unchanged).
- `/openapi-3.0.json` is the curated Custom GPT Actions subset (at most 30 operations); `/openapi.json` (3.1) lists every tool, and `/openapi-3.0.json?operations=all` gives the complete 3.0 document.

## [0.2.0] - 2026-11-04

### Added

- Registry zoning, building and sale facts on parcels. NYC PLUTO adds zoning district, overlays, special districts, maximum floor-area ratios, built FAR, buildings, floors, units and area by use for 116,887 New York City parcels. DC zoning districts (`inferred`, with a confidence, from each lot's polygon sampled against the zoning map) cover 16,648 of 18,077 DC parcels. `transaction.sale` facts come from NYC Department of Finance sales (12,445 sales, 2024 through September 2026) and the DC tax extract (latest sale per parcel), with no party names and arm's length not stated; $0 transfers and prices repeated across several lots are flagged. A parcel can hold many sales, newest first.
- New predicates: `zoning.*`, `parcel.built_far`, `parcel.num_floors`, `parcel.num_buildings`, `parcel.units_*`, `parcel.area_by_use_sf` and others (see `docs/fact-model.md`).
- Document verification: `doc_verify_facts`, `doc_abstract_lease`, `doc_compare` and `doc_verify_claim` (MCP, REST `/v1/doc/*`, every provider format, Python SDK). Your agent extracts each value with a verbatim quote and page; FactLot checks deterministically that the quote is on that page and states the value, and returns cited facts with character spans, review items and rejections with reasons. No model runs and nothing is stored ([guide](docs/document-verification.md)).
- Registry misses now say whether the county, entity registry or crosswalk system is loaded: a `coverage` object comes with empty results and with `registry_get` NotFound, and a malformed URN is a format error. New tool `registry_coverage` lists what a registry file holds.
- ID spec 0.2: `id_building`, a deterministic building ID from county, ZIP and street line (`fl:building:us-11001:20002:208-massachusetts-ave-ne`), shared by every unit at the address; `id_space` accepts it. Registry building roll-up groups condo units and other parcels at one street address under a building with unit and parcel counts, each grouping labelled with how it was inferred (DC or NYC condo lot numbering, or the shared address); `registry_get` and `registry_owned_by` show it.
- Claude Code plugin and marketplace (`/plugin marketplace add factlot/factlot`, then `/plugin install factlot@factlot`): eight CRE skills (loan sizing, lease economics, CAM reconciliation, ASC 842, lease vs own and renewals, investment returns, hotel metrics, Texas protest deadline) that call the hosted FactLot tools and cite formula IDs.
- `examples/` (curl, Python REST, MCP client, offline SDK, Claude API and OpenAI Responses remote MCP) and `npm run test:hosted`, a live end-to-end check of the hosted service: every conformance vector over REST, every MCP tool against REST, every site page and link, and the checkout paths.
- Registry Tier 2 expansion: statewide Vermont, Arkansas and Connecticut (CC0 layer) parcels, 24 Minnesota opt-in counties, Montana apartments and industrial parcels, five more North Carolina counties (Guilford, Forsyth, Cumberland, Johnston, New Hanover) and Garfield County, Utah: 228,453 more commercial parcels in 182 counties, with review records and adapters ([expansion notes](docs/registry/tier2/expansion.md)).
- Registry quality audit (`python -m factlot.registry.audit`): per source and snapshot, parcel and entity counts, field completeness, conflicting and implausible facts, person-like owner names (policy: zero), owner link rate by confidence and rule with the reasons the rest are unlinked, review queue, snapshot age and citation gaps; `--reread` runs each adapter on its archived file and compares counts. `python -m factlot.registry.maintain` re-applies the person rule, re-keys the name index and review queue, relinks and queues fuzzy candidates on a built file. The Tier 1 audit is in `docs/registry/quality/tier1-2026-11-03.md`.

### Changed

- `fact_validate` rejects unknown fields, `valid_from` after `valid_to`, inverted spans, inferred facts without sources, and computed facts with neither a formula nor a source; for Ingest predicates it checks the value's shape and that each source quote states the value. `@factlot/schema` objects are strict, matching the published JSON Schema (`additionalProperties: false`).
- OpenAPI documents omit `registry_*` operations unless the server has a registry loaded, as `/v1/tools` and MCP already do (keeps Custom GPT Actions under 30 operations).
- Ingest verifier: written-form patterns are ASCII-only, as in JavaScript, and a whole-number float year such as 2026.0 is accepted.
- Address search reads "Northwest", "North West" and "N.W." as "NW" (all eight directionals) and ignores a trailing suite, unit, "#" or floor. Older registry files are searched by old and new keys until `python -m factlot.registry.maintain <db> --all` re-keys them.
- ID spec 0.2, suite rule 2: "Suite 1-20" and "Suite 120" no longer share an ID; "Third Floor" equals "3rd Floor"; "Apt 4B" equals "4B". Earlier IDs still parse, and the old rule stays callable.
- `calc.lease_remeasurement_asc842@2`: the amortization schedule foots to the cent. Every row rolls forward exactly, the final period trues up the liability and ROU asset to zero (shown as a step), `total_interest`, `total_amortization` and the new `total_lease_cost` are row sums, and the rounding rule is stated in the steps. Some schedule cells move by cents; headline figures are unchanged.
- `calc.compare_proposals@2`: `area_basis` (rentable or usable, via `usable_sf` or `load_factor`) and per-proposal `operating_expenses` (gross, nnn, base_year, expense_stop with growth), so mixed gross and NNN proposals compare like for like; landlord `downtime_months`; the discounting convention is stated in the steps; warnings when the usable-SF ranking differs and when terms differ by 12 months or more.
- `calc.cam_reconciliation@2`: `admin_fee` (rate, before or after the cap, capped or not, per-line `admin_fee_applies`) and `occupancy` (move-in and move-out prorate share, cap and base-year or stop deduction by days), with order-of-operations warnings for the fee.
- `calc.debt_sizing@3`: optional `stress` table (NOI, rate and value shocks; max loan, binding constraint, LTV, DSCR and debt yield per scenario) and `existing_loan_balance` refinance shortfall. Results without them are unchanged.
- `calc_rent_schedule` and `calc_net_effective_rent` warn when commencement is mid-month (months run from the commencement day, no calendar proration).
- Tool input: a field the tool does not define is now an input error naming the field and the nearest known name (`expenses.0.controlable: unknown field (did you mean "controllable"?)`) instead of being ignored, which silently changed answers. Rate fields above 1 and a `min_dscr` above 10 add a warning that the value looks like a whole-number percent, and a rate rejected as too big says rates are decimals. Date errors name the `YYYY-MM-DD` format.
- `calc.renew_vs_relocate` warns when `relocate.overlap_months` is set but `current_rent_monthly` is 0 or missing (double rent priced at $0); `calc.compare_proposals` warns when proposals commence on different dates; `calc.walt` states its day count (actual days ÷ 365.25) in the steps.
- `/v1/tools` lists registry tools only when a registry is loaded, like MCP `tools/list`, and the registry-unavailable message says how to get a registry instead of naming a server setting. Paid plan text says no hosted registry region is open yet.
- Registry owner-name normalization (`normalize_name`, and its TypeScript mirror `normalizeName`): apostrophes are dropped, what a roll appends to an owner (`ET AL`, a `DBA` trade name, a dangling `&` or `THE`) is removed, `NO 1` reads as `1`, consecutive initials run together, and common abbreviations spell one way (`PPTIES`/`PROPERTIES`, `CTR`/`CENTER`, `STREET`/`ST`). Registry files built before this change need `python -m factlot.registry.maintain registry.db --all` (re-keys the name index in place). `is_organization` reads a spaced `L P` as a partnership only with a number or a property or business word in the name, and a trust named for a person (separate property, revocable, life estate) as a person.
- Entity name search (`registry_search_entities`, `Registry.search_entities`) uses the name keys the file was built with: a file without `name_key_version` 2 in its `meta` table (such as `registry-sample-dc-2026-11-03`) is searched with the earlier keys until `maintain --all` re-keys it. New files record version 2.
- `Registry.ingest_parcels`: re-ingesting a snapshot now replaces the facts an earlier run wrote for it that the adapter no longer yields, and the links derived from a replaced owner; an unchanged file still writes nothing.

### Fixed

- `calc_walt`'s `weight_by` description named `area_sf` and `annual_rent`; it now names the accepted values `area` and `rent`, and the tool description states the day count.
- `calc.debt_sizing`: constraints that allow less than one rounding increment (for example `value: 1`) are an input error instead of a crash on an infinite debt yield.
- Hosted billing: a checkout paid by bank transfer (complete, payment still processing) now says the payment is processing and the page will show the key once it clears, instead of asking the customer to reload in a minute.
- Hosted billing: a key whose subscription Stripe does not know (for example a sandbox purchase re-checked with a live key) now stops working at its next check instead of staying active.
- The hosted OpenAPI documents advertised `http://` server URLs; they now advertise `https://api.factlot.com`.
- The registry parcel total on factlot.com and in `llms.txt` is 1,953,805, not 1,945,117: it had counted 37,292 Tarrant parcels where the full set is 45,976, and Travis gained 4 with supplement 3.
- Colorado entity adapter: the Department's appended status history (`, Delinquent January 1, 2025`) is no longer part of the legal name (1.87 million of 3.13 million names), so owners written as the bare name link.
- New York City adapter: an owner name wrapped across the two 40-character halves of the `OWNER` field is rejoined when the break fell inside a word.
- Mecklenburg adapter: `legalacres` holding square feet (139 parcels) and condominium-unit figures (21) no longer produce areas of billions of square feet.
- `Registry.link_owners` drops pending review candidates for a name that now links.

## [0.1.1] - 2026-11-03

### Added

- Hosted FactLot at `https://api.factlot.com` (`deploy/cloudflare`, a Cloudflare Worker running the unchanged `@factlot/server` handler): remote MCP at `/mcp`, REST and OpenAPI, free with no key at 60 requests a minute per address, and the factlot.com landing page with a pricing section. The MCP Registry entry now lists the remote endpoint.
- Paid hosted plans through Stripe Checkout: Pro ($49 a month, 600 requests a minute) and Team ($599 a month, 3,000 a minute). Keys are `fl_live_` bearer tokens stored only as hashes and shown once; `/v1/billing/checkout` (agents can start checkout and hand the link to their human), `/v1/billing/portal`, `/v1/billing/rotate`, `/v1/plans`, `/v1/account`, and an optional signed webhook.
- `registry-sample-dc-2026-11-03`: a downloadable SQLite registry of 18,077 District of Columbia commercial parcels, 5,513 owning entities and 7,908 cited ownership links (CC BY 4.0) for trying the `registry_*` tools.
- `Registry.purge_person_owners()`: removes owner names that the current person-detection rule reads as natural persons from a registry built under an earlier rule (with their mailing addresses, inferred links and review rows). Run once after upgrading past 0.1.0's tightened `is_organization`.
- Registry Tier 2 review: 61 more counties (the rest of the US top 100 by population), 28 verified with adapters and tests across 15 states, statewide parcel sources for Wisconsin, Utah, North Carolina, New York, Maryland and Massachusetts, the Connecticut entity registry, and a review record and collector config for every source ([index](docs/registry/tier2/README.md)).
- Registry statewide loads (2026-11-03): New York outside the city, Maryland, Wisconsin, Massachusetts outside Boston and 23 more Utah counties loaded in full into the scratch registry, 477,121 more commercial parcels in 177 counties (1,008,126 in 207 counties in all, 436,190 with an organisation owner of record); counts per county in each review record.

## [0.1.0] - 2026-11-03

The first release. Everything below is the work since the repository was created, summarised
from its commit history; nothing was published to npm or PyPI before it.

### Added

- `site/` gained schema.org JSON-LD, Open Graph and Twitter tags, a canonical link, a "For AI agents" section, a hosted-registry early-access call to action, and `site/llms.txt`; `llms.txt` now opens with what FactLot does, when to use it, and how to install it today.
- `site/`: the factlot.com landing page, a static page with no build step, no scripts, and no
  tracking, with deployment notes.
- Customer documents policy (`docs/customer-documents.md`), with controls in code: every ingest report carries a `retention` header (`retain_until`, default 30 days, `--retain-days`), `--redact` / `IngestResult.to_report(redact=True)` persists document text only as the quotes that are evidence, and the server's request log schema is fixed to metadata (`REQUEST_LOG_FIELDS`) with a test that no request body, tool argument, or bearer token reaches a log line.
- `calc.lease_remeasurement_asc842@1`: lessee remeasurement of a lease liability and
  right-of-use asset under ASC 842 (modification, lease-term or purchase-option reassessment,
  contingency resolution, residual value guarantee change; index changes warn that they are not
  a trigger on their own), with the ASC 842-20-35-4 asset adjustment and gain floor and a
  per-period table (operating: straight-line single lease cost; finance: interest plus
  amortization). Steps cite the ASC paragraphs; judgment points (partial termination, discount
  rate updates) are warnings.
- `calc.prepayment_and_defeasance@1`: prepayment premium, total payoff, and cost as a share of
  balance for a fixed-rate loan under yield maintenance (PV-of-payments or rate-differential
  basis, Treasury plus spread, minimum, and an explicit monthly or semiannual discounting
  convention), step-down, flat percentage, or defeasance (replacement securities cost from a flat
  yield or a stepped curve, plus stated costs). Both calculators ship in TypeScript and Python
  with shared vectors and differential-test generators.
- `@factlot/schema` (MIT): the fact data model with provenance and AI-use rights, exported as
  JSON Schema.
- `@factlot/id`: FactLot ID v0.1, deterministic identifiers for parcels, legal entities,
  documents, and spaces, plus minted building, lease, and loan IDs and short IDs.
- `@factlot/calc`: deterministic calculators with step-by-step audit trails and versioned
  formulas: rent schedule, net effective rent, proposal comparison, CAM reconciliation,
  percentage rent, debt sizing, WALT, NPV, and IRR.
- `@factlot/calc` and `factlot`: `calc.lease_vs_own@1` (NPV of leasing versus buying over a
  horizon with financing, residual by value or exit cap, optional after-tax treatment, year-by-year
  tables, and the break-even residual value), `calc.renew_vs_relocate@1` (NPV, discounted effective
  rent, break-even starting rent, and cash-flow tables for renewing in place versus moving, including
  TI net of allowance, moving, downtime, double rent, termination, and disruption costs), and
  `calc.hotel_metrics@1` (occupancy, ADR, RevPAR, TRevPAR, and a USALI-style ladder from departmental
  profit through GOP, management fees, EBITDA, FF&E reserve, and NOI), with conformance vectors and
  differential-test generators; `@factlot/calc` also exports `npvAt`.
- `@factlot/tools` (MIT): one tool catalog (calculators, IDs, fact validation) generating
  native tool definitions for the Claude Messages API, OpenAI Chat Completions and Responses,
  Gemini, Amazon Bedrock Converse, and OpenAPI 3.1 and 3.0; `runTool` returns input errors as
  data. Every input field carries a description, enforced by a test.
- `@factlot/mcp`: a local stdio MCP server over the whole catalog, with `search` and `fetch`
  over a built-in knowledge base and `schema_get`.
- `@factlot/server`: the remote connector, one stateless HTTP service serving Streamable HTTP
  MCP at `/mcp`, REST at `/v1`, and OpenAPI, with optional bearer auth, and a Docker image.
- A Claude Desktop extension build (`npm run build:mcpb`) that bundles the stdio server and
  generates its manifest from the catalog.
- Connector guides for Claude, ChatGPT and OpenAI, Gemini, Microsoft Copilot Studio, Amazon
  Bedrock (including an Agents action-group Lambda with tests), and OpenAI-compatible clients.
- `factlot` Python package: a dependency-free port of the calculators and IDs that loads the
  generated tool definitions and runs every tool, held to the same conformance vectors as the
  TypeScript packages.
- Language-neutral conformance vectors in `spec/vectors` and a TypeScript-versus-Python
  differential test over random inputs.
- Rules packs: versioned rules that cite their statutes and carry a verification status, with
  the first pack, `rules_tx_property_tax_protest_deadline`, verified against the official
  Texas Tax Code and Government Code text.
- The registry: a Python, SQLite-backed store of cited parcel and entity facts (content-addressed
  snapshots, commercial-only scope, no natural-person indexing, owner-to-entity linking,
  retirement of parcels dropped from a source's latest roll), six `registry_*` tools on every
  surface when a registry is configured, a data policy, and a Texas source catalog.
- A polite data collector (`factlot.collector`) that identifies itself, obeys `robots.txt`
  including `Crawl-delay`, rate-limits per host, reads JSON download listings, names archived
  files from `Content-Disposition`, and records every decision in a manifest; a weekly GitHub
  Actions workflow archives verified Texas sources as release assets.
- Adapters for the Harris CAD, Dallas CAD, and Tarrant AD appraisal rolls and the Texas
  Comptroller franchise-tax entity file, run on the real 2026 files (87,717, 59,645, and 37,292
  commercial parcels; 3.27 million registered entities; 73% of organisation owners linked by
  exact name).
- A lease-ingestion prototype (`factlot.ingest`) with deterministic verification of every
  extracted value against a verbatim quote on the cited page, a value-in-quote consistency check
  (numbers, ratios, dates, and party names must appear in the quote), a pluggable OCR step for
  scanned pages with a tesseract backend, and amendment supersession.
- Ingest predicates for percentage rent, co-tenancy, the renewal, termination and expansion
  notice deadlines, the rent commencement date, the operating-expense base year, parking, and
  the guaranty (name only; a value that reads as an address is refused), each with a value shape
  and the same consistency checks as the existing ones.
- An ingest review queue: a candidate whose quote is on the page but whose value is not written
  in it, or whose extractor confidence is below a threshold, waits for a named reviewer instead
  of being dropped or accepted (`review_queue`, `decide`; CLI `--review`, `--accept`,
  `--reject`, `--by`). The queue lives in the CLI's output file; an accepted item becomes an
  `extracted` fact whose provenance names the reviewer and the failed check, a rejected
  (predicate, quote) pair is never queued again, and re-running keeps every decision.
- The README states what FactLot covers today.
- Tier 1 expansion: 47 source reviews across 15 states and DC (`docs/registry/sources/`), one
  collector config per source under `registry/sources/<state>/`, 33 adapters (New York City,
  Los Angeles, San Francisco, Alameda, Riverside, Boston, Philadelphia, Cook County, Fulton,
  Maricopa, King, Hennepin, Mecklenburg, Denver, Wayne, Fairfax, DC, Florida DOR, Travis, Collin,
  and the New York, Colorado, Pennsylvania, DC, Florida, North Carolina, and Virginia entity
  registries), each with a synthetic-fixture test. Parcels keep the publisher's own use code
  (`parcel.local_use_code`). The weekly collector workflow covers every state, loads configs
  recursively, honours `Crawl-delay`, strips explicit default ports from redirect targets, and
  refuses to archive an export API's "pending" placeholder.
- Registry owner resolution beyond exact names: deterministic fuzzy candidates
  (`queue_fuzzy_owner_matches`), a review queue, and `decide_owner_match`; nothing is linked
  without a person's accept, and accepted links carry confidence at most 0.8 and the reviewer.
- `@factlot/server`: named API keys from an environment variable or a JSON file, per-key rate
  limits (429 with `Retry-After`), per-key per-tool usage metering with a jsonl record and an
  admin `GET /v1/usage`, and JSON request logging (`FACTLOT_API_KEYS`, `FACTLOT_API_KEYS_FILE`,
  `FACTLOT_RATE_LIMIT_PER_MINUTE`, `FACTLOT_ADMIN_KEY`, `FACTLOT_USAGE_LOG`, `FACTLOT_LOG`).
- A release process: one shared version, `scripts/release/`, this changelog, a tag-driven
  publish workflow for npm, PyPI, and the `.mcpb`, issue and pull-request templates, CODEOWNERS,
  Dependabot, a code of conduct, and a getting-started guide.
- FactLot Bench: fourteen CRE agent tasks with independently computed ground truth, a runner,
  and a scorer.
- Documentation for agents (`llms.txt`, `AGENTS.md`, `docs/agents.md`), the ID spec, the fact
  model, the registry, rules, and ingestion.

### Changed

- `calc.debt_sizing@2`: the maximum loan is rounded down after reducing it to 15 significant
  digits, so binary noise no longer costs a whole increment (a 57% LTV on $10,000,000 rounded
  to $1,000 returned $5,699,000 instead of $5,700,000). Both SDKs; `reduceNoise` /
  `reduce_noise` added to the core helpers.
- `calc.renew_vs_relocate@2`: warns when a break-even starting rent is negative (one case's
  one-time costs alone exceed the other's NPV), instead of reporting an unachievable rent
  silently.
- `calc.lease_vs_own@2`: warns when the loan exceeds purchase price plus closing costs (negative
  equity at closing).
- Tool descriptions state units, decimal-versus-percent, and periods for every field an agent
  could misread (NPV rate, one-time TI allowances, `current_rent_monthly`, the first escalation
  month, hotel `rooms_out_of_order` as off-market room-nights); Gemini definitions spell out
  exclusive bounds and defaults, which its schema subset drops.
- `calc.irr@2`: on long cash-flow series the NPV near -100% overflows or underflows to infinity
  or NaN, and `calc.irr@1` bracketed those values and reported spurious roots at -99.99%, -99%
  and -98% (with a "multiple IRRs" warning). Brackets with a non-finite end are now skipped. A
  series whose NPV is finite at every grid rate (for example up to 70 periods of flows below
  $10^12) gives the same result as before.

### Security

From the security review of 2026-11-03:

- Tool input limits in both SDKs: nesting depth 32, 200,000 values, 10,000 items per array,
  16 MiB per string, checked before schema validation; per-field caps in the input schemas
  (1,200 IRR cash flows, 10,000 NPV cash flows and WALT leases, 1,200 abated months, ASC 842
  payments, step-down rows and yield-curve points, 1,000 CAM expense lines, lengths on names,
  IDs and registry queries). They refuse only inputs far beyond real use; results within them
  are unchanged.
- Hosted server: per-IP rate limit on every route (`FACTLOT_RATE_LIMIT_PER_IP_PER_MINUTE`), a
  per-IP budget for rejected bearer tokens (`FACTLOT_AUTH_FAILURES_PER_IP_PER_MINUTE`, default
  30), `X-Forwarded-*` trusted only with `FACTLOT_TRUST_PROXY`, a validated Host for the OpenAPI
  `servers` URL, security headers and `Cache-Control: no-store`, 413 from `Content-Length`, MCP
  envelope and batch limits, request/header/keep-alive timeouts, 405 with `Allow`, error
  responses and logs without messages or stacks, and an admin key that must differ from every
  API key. Startup warns when no key is configured (the server is open).
- Collector: no requests to loopback, private, link-local (169.254.169.254) or other non-public
  addresses, including redirect targets and the connected peer; file names from URLs and
  `Content-Disposition` cannot leave the snapshot directory; downloads are capped at 2 GiB and
  pages at 32 MiB.
- Workflows: actions pinned to commit SHAs, explicit least-privilege tokens, no persisted
  checkout credentials, and the `collect.yml` dispatch input no longer interpolated into a shell.
- Docker: base image pinned by digest; documented to run `--read-only` with all capabilities
  dropped.
- Registry errors no longer include the database path.

### Fixed

- Registry privacy: a person's role or initials no longer make an owner name an organisation.
  "SMITH JOHN CO-TRUSTEE", "DOE JANE CO TRS", "GARCIA MARIA L P" and "JOHN SMITH DBA SMITH
  PROPERTIES" were stored with their mailing addresses; they are now treated as natural persons
  ("L.P." with a dot is still a partnership). Re-ingest existing registries to drop them.
- Registry owner linking: a reviewer's accepted match is the only owner link for that name, so
  an exact or standing match loaded later no longer gives the parcel a second owner. A negated
  entity status ("not_in_good_standing", "unregistered") no longer reads as live.
- Ingest review: a rejected candidate stays rejected when a re-run reports it with higher
  extractor confidence or a lower threshold (it had become a fact); two values for one
  (predicate, quote) can no longer both be accepted (the second accept placed nothing); a
  `lease.cam_cap` rate outside (0, 1] is refused like other ratios (5 for 5% passed).
- Ingest ordering and CLI: an undated amendment no longer jumps ahead of dated ones (amendments
  apply in the order given when any is undated); a malformed `--amendment file@date` stops the
  run before any model call; `--accept`/`--reject` on a redacted report keeps it redacted.
- Ingest redaction: a rejected candidate's value is dropped with its quote, since a value
  refused by the shape check can be what the check keeps out (a guarantor's address).
- Python IDs and fact validation now match TypeScript on unusual input: a trailing newline no
  longer passes `parse` or `validate_fact` (re's `$` matched before it), FIPS codes and floor
  numbers accept ASCII digits only, and suite whitespace follows ECMAScript (a leading
  byte-order mark is trimmed). TypeScript IDs are unchanged; new vectors in `spec/vectors`.
- Python raised `ZeroDivisionError` or `decimal.InvalidOperation` where TypeScript returned a
  value or a `CalcInputError`: NPV and IRR on long series, `round_` of values of 1e26 and above,
  and debt sizing with a 0% interest-only loan and a DSCR constraint. Python `run_tool` now
  rejects non-object arguments, and validates the WALT lease `id`, as TypeScript does.
- Python validates registry tool input before opening the registry, matching TypeScript (found
  by the shared vectors).
- When two Texas legal holidays fall on the same date, both SDKs keep the first name.
- Collector: skipped URLs are recorded in the manifest, and network failures are no longer
  reported as `robots.txt` refusals.
- Collector: a download that times out, stops short of its announced length, or loses the
  connection is retried (`retries`, default 2) with a `Range` request where the host honours
  one, and a plain request where it hangs up on `Range` (ArcGIS Hub); a partial file is never
  archived, and a short body on a sized response is no longer archived silently.
- NYC Department of Finance adapter: the published roll has a header row and a trailing tab on
  every line, which the adapter now drops (it read zero rows from the real FY27 file).
- Registry owner linking: an exact name match is linked only to an entity registered or formed
  in the parcel's state, or registered in the state of the owner's mailing address; an exact
  match that exists only in another state is queued for review (`exact_name_other_state`,
  score 0.8) instead of linked. `link_owners()` re-derives exact-match links on every run and
  reports `cross_state` and `queued_for_review` counts. With four state registries loaded,
  Minneapolis and Charlotte owners had been "resolved" to New York, Colorado, Pennsylvania and
  DC entities of the same name.
- Registry owner linking: when several same-name entities are plausible and all but one have
  ended (dissolved, revoked, merged, withdrawn), the one still in existence is linked at
  confidence 0.85 (`linked_by_standing`); an unknown status anywhere leaves the name ambiguous.

[Unreleased]: https://github.com/factlot/factlot/compare/v0.11.0...HEAD
[0.11.0]: https://github.com/factlot/factlot/compare/v0.10.1...v0.11.0
[0.10.1]: https://github.com/factlot/factlot/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/factlot/factlot/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/factlot/factlot/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/factlot/factlot/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/factlot/factlot/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/factlot/factlot/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/factlot/factlot/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/factlot/factlot/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/factlot/factlot/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/factlot/factlot/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/factlot/factlot/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/factlot/factlot/releases/tag/v0.1.0
